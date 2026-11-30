import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import "./platform-admin-glass.css";

export default function AdminSystemsPanel() {
  const { getToken } = useAuth();
  const [monitoring, setMonitoring] = useState(null);
  const [fraud, setFraud] = useState([]);
  const [audit, setAudit] = useState({ rows: [], total: 0 });
  const [backups, setBackups] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const token = await getToken();
      const [mon, fr, au, bk] = await Promise.all([
        shoesAPI.adminSystemsMonitoring(token),
        shoesAPI.adminFraudCases(token, { status: "open", limit: 30 }),
        shoesAPI.adminAuditLog(token, { limit: 40 }),
        shoesAPI.adminBackups(token),
      ]);
      setMonitoring(mon);
      setFraud(fr.cases || []);
      setAudit(au);
      setBackups(bk.backups || []);
    } catch (e) {
      setError(e.message);
    }
  }, [getToken]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function run(action) {
    setBusy(true);
    setMessage("");
    try {
      const token = await getToken();
      await action(token);
      setMessage("Done.");
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const readiness = monitoring?.readiness;

  return (
    <motion.section className="platform-admin-panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <h2>Advanced systems</h2>
      <p className="muted">Health probes, fraud queue, audit log, cache and backups.</p>
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={load}>
            Retry
          </button>
        </p>
      )}
      {message && <p role="status">{message}</p>}

      {readiness && (
        <div className="platform-admin-grid">
          <div className="platform-glass-card">
            <span>Readiness</span>
            <strong>{readiness.ready ? "Ready" : "Degraded"}</strong>
          </div>
          <div className="platform-glass-card">
            <span>DB latency</span>
            <strong>{readiness.database?.latencyMs ?? "—"} ms</strong>
          </div>
          <div className="platform-glass-card">
            <span>Redis</span>
            <strong>{readiness.redis?.connected ? "Connected" : readiness.redis?.configured ? "Down" : "Memory"}</strong>
          </div>
          <div className="platform-glass-card">
            <span>Socket.IO</span>
            <strong>{readiness.socket?.ready ? "Up" : "Off"}</strong>
          </div>
        </div>
      )}

      <motion.div className="platform-glass-card" style={{ marginTop: 16 }}>
        <h3>Actions</h3>
        <div className="platform-actions-row">
          <button type="button" disabled={busy} onClick={() => run((t) => shoesAPI.adminRunBackup(t))}>
            Run backup
          </button>
          <button type="button" disabled={busy} onClick={() => run((t) => shoesAPI.adminVerifyBackup(t))}>
            Verify latest
          </button>
          <button type="button" disabled={busy} onClick={() => run((t) => shoesAPI.adminInvalidateCache(t, "all"))}>
            Purge cache
          </button>
          <button type="button" disabled={busy} onClick={() => run((t) => shoesAPI.adminAuditExport(t))}>
            Export audit CSV
          </button>
        </div>
      </motion.div>

      <h3>Open fraud reviews ({fraud.length})</h3>
      <div className="platform-table-wrap">
        <table className="platform-table">
          <thead>
            <tr>
              <th>Score</th>
              <th>Order</th>
              <th>Flags</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {fraud.map((c) => (
              <tr key={c.id}>
                <td>{c.riskScore}</td>
                <td>{c.orderId || "—"}</td>
                <td>{(c.flags || []).map((f) => f.code).join(", ")}</td>
                <td>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      run((token) => shoesAPI.adminReviewFraud(token, c.id, { status: "dismissed", notes: "Reviewed in dashboard" }))
                    }
                  >
                    Dismiss
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Recent audit ({audit.total})</h3>
      <div className="platform-table-wrap">
        <table className="platform-table">
          <thead>
            <tr>
              <th>Action</th>
              <th>Role</th>
              <th>Severity</th>
              <th>When</th>
            </tr>
          </thead>
          <tbody>
            {(audit.rows || []).slice(0, 15).map((r) => (
              <tr key={r.id}>
                <td>{r.action}</td>
                <td>{r.actorRole || "—"}</td>
                <td>{r.severity}</td>
                <td>{new Date(r.createdAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Backups</h3>
      <ul className="commerce-list">
        {backups.map((b) => (
          <li key={b.id}>
            {b.status} · {b.objectKey || "—"} · {b.sizeBytes ? `${Math.round(b.sizeBytes / 1024)} KB` : "—"}
          </li>
        ))}
      </ul>
    </motion.section>
  );
}