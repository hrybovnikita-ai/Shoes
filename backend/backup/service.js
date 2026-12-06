"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { pool } = require("../db");
const log = require("../lib/logger");

const execFileAsync = promisify(execFile);

const RETENTION_DAYS = Number(process.env.BACKUP_RETENTION_DAYS || 14);

let ready = null;

async function tableReady() {
  if (ready !== null) return ready;
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_backup_runs') AS t");
  ready = Boolean(rows[0]?.t);
  return ready;
}

function backupDir() {
  return process.env.BACKUP_DIR || path.join(process.cwd(), "backups");
}

function pgDumpPath() {
  return process.env.PG_DUMP_PATH || "pg_dump";
}

async function createBackupRun() {
  if (!(await tableReady())) return { skipped: true, reason: "no_table" };
  const dir = backupDir();
  await fs.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(dir, `shoes-${stamp}.sql`);
  const { rows } = await pool.query(
    `INSERT INTO shoes_backup_runs (status, storage_kind, object_key) VALUES ('running','local',$1) RETURNING id`,
    [path.basename(file)]
  );
  const runId = rows[0].id;
  const conn = process.env.DATABASE_URL;
  if (!conn) {
    await pool.query(`UPDATE shoes_backup_runs SET status='failed', error_message=$2, completed_at=NOW() WHERE id=$1`, [
      runId,
      "DATABASE_URL not set",
    ]);
    return { id: runId, status: "failed" };
  }
  try {
    await execFileAsync(pgDumpPath, ["--dbname", conn, "--no-owner", "--format=plain", "--file", file], {
      timeout: 600_000,
    });
    const buf = await fs.readFile(file);
    const checksum = crypto.createHash("sha256").update(buf).digest("hex");
    const retention = new Date(Date.now() + RETENTION_DAYS * 864e5);
    await pool.query(
      `UPDATE shoes_backup_runs
          SET status='completed', size_bytes=$2, checksum_sha256=$3, retention_until=$4, completed_at=NOW(),
              meta = $5
        WHERE id = $1`,
      [runId, buf.length, checksum, retention, JSON.stringify({ path: file })]
    );
    log.info("backup.completed", { runId, bytes: buf.length });
    return { id: runId, status: "completed", file, checksum, bytes: buf.length };
  } catch (err) {
    await pool.query(`UPDATE shoes_backup_runs SET status='failed', error_message=$2, completed_at=NOW() WHERE id=$1`, [
      runId,
      String(err.message || err).slice(0, 500),
    ]);
    log.error("backup.failed", { runId, error: err.message });
    return { id: runId, status: "failed", error: err.message };
  }
}

async function verifyLatest() {
  const { rows } = await pool.query(
    `SELECT * FROM shoes_backup_runs WHERE status='completed' ORDER BY created_at DESC LIMIT 1`
  );
  const row = rows[0];
  if (!row) return { ok: false, reason: "no_backup" };
  const meta = row.meta || {};
  const file = meta.path;
  if (!file) return { ok: false, reason: "no_path" };
  try {
    const buf = await fs.readFile(file);
    const checksum = crypto.createHash("sha256").update(buf).digest("hex");
    const ok = checksum === row.checksum_sha256;
    if (ok) {
      await pool.query(`UPDATE shoes_backup_runs SET status='verified', verified_at=NOW() WHERE id=$1`, [row.id]);
    }
    return { ok, checksum, expected: row.checksum_sha256 };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function listRuns(limit = 20) {
  if (!(await tableReady())) return [];
  const { rows } = await pool.query(
    `SELECT id, status, storage_kind, object_key, size_bytes, checksum_sha256,
            retention_until, verified_at, error_message, created_at, completed_at
     FROM shoes_backup_runs ORDER BY created_at DESC LIMIT $1`,
    [Math.min(limit, 100)]
  );
  return rows.map((r) => ({
    id: String(r.id),
    status: r.status,
    objectKey: r.object_key,
    sizeBytes: r.size_bytes,
    checksum: r.checksum_sha256,
    retentionUntil: r.retention_until ? new Date(r.retention_until).toISOString() : null,
    verifiedAt: r.verified_at ? new Date(r.verified_at).toISOString() : null,
    error: r.error_message,
    createdAt: new Date(r.created_at).toISOString(),
    completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
  }));
}

async function purgeExpired() {
  const dir = backupDir();
  const { rows } = await pool.query(
    `SELECT id, meta FROM shoes_backup_runs
     WHERE retention_until IS NOT NULL AND retention_until < NOW() AND status IN ('completed','verified')`
  );
  let removed = 0;
  for (const r of rows) {
    const file = r.meta?.path;
    if (file) {
      try {
        await fs.unlink(file);
        removed += 1;
      } catch {
        /* ignore */
      }
    }
    await pool.query(`UPDATE shoes_backup_runs SET meta = meta || '{"purged":true}'::jsonb WHERE id=$1`, [r.id]);
  }
  return { purged: removed, dir };
}

/**
 * Non-destructive recovery readiness check: verifies a dump file exists,
 * matches the recorded checksum, and looks like a PostgreSQL plain SQL dump.
 * Does NOT restore or mutate the live database.
 */
async function validateRecoveryArtifact(runId) {
  const { rows } = await pool.query(`SELECT * FROM shoes_backup_runs WHERE id = $1`, [runId]);
  const row = rows[0];
  if (!row) return { ok: false, reason: "not_found" };
  const file = row.meta?.path;
  if (!file) return { ok: false, reason: "no_path", id: String(row.id) };
  try {
    const buf = await fs.readFile(file);
    const checksum = crypto.createHash("sha256").update(buf).digest("hex");
    if (row.checksum_sha256 && checksum !== row.checksum_sha256) {
      return { ok: false, reason: "checksum_mismatch", id: String(row.id) };
    }
    const head = buf.subarray(0, Math.min(buf.length, 4096)).toString("utf8");
    const looksLikeDump =
      /PostgreSQL database dump/i.test(head) ||
      /CREATE TABLE/i.test(head) ||
      /SET statement_timeout/i.test(head);
    if (!looksLikeDump) return { ok: false, reason: "not_sql_dump", id: String(row.id) };
    return {
      ok: true,
      id: String(row.id),
      bytes: buf.length,
      checksum,
      recoveryHint:
        "Restore only onto a disposable Neon branch with psql/pg_restore — never against production in-place.",
    };
  } catch (err) {
    return { ok: false, reason: "read_failed", error: err.message, id: String(row.id) };
  }
}

module.exports = {
  createBackupRun,
  verifyLatest,
  listRuns,
  purgeExpired,
  validateRecoveryArtifact,
  tableReady,
  backupDir,
};