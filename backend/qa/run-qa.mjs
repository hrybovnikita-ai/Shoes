#!/usr/bin/env node
/**
 * Orchestrates QA categories and writes qa/REPORT.md with real command output.
 */
import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const backendRoot = path.resolve(import.meta.dirname, "..");
const reportPath = path.join(backendRoot, "qa", "REPORT.md");
const artifacts = path.join(backendRoot, "qa", "artifacts");
fs.mkdirSync(artifacts, { recursive: true });

function run(cmd, opts = {}) {
  try {
    return { ok: true, output: execSync(cmd, { cwd: backendRoot, encoding: "utf8", ...opts }) };
  } catch (e) {
    return { ok: false, output: `${e.stdout || ""}${e.stderr || ""}${e.message}` };
  }
}

function has(cmd) {
  const r = spawnSync(cmd, ["--version"], { shell: true, encoding: "utf8" });
  return r.status === 0;
}

const sections = [];

sections.push({ title: "Environment", body: run("node -v").output + run("npm -v").output });

const coverage = run("npm run test:coverage");
sections.push({
  title: "1. API + unit tests (with c8 coverage)",
  ok: coverage.ok,
  body: coverage.output.slice(-12000),
});

const matrix = run("node --test --test-concurrency=1 test/api-matrix.test.js test/db-integrity.test.js test/security-probes.test.js");
sections.push({
  title: "1b. Advanced API matrix / DB integrity / Security probes",
  ok: matrix.ok,
  body: matrix.output.slice(-8000),
});

let k6Body = "";
if (has("k6")) {
  const k6 = run(
    `k6 run qa/k6/smoke.js -e SHOES_API_BASE=http://127.0.0.1:${process.env.PORT || 5000}/api -e K6_STAGE_1=100 -e K6_STAGE_2=500 -e K6_STAGE_3=1000`,
    { timeout: 600000, env: { ...process.env, PATH: `${process.env["ProgramFiles"] || "C:\\Program Files"}\\k6;${process.env.PATH || ""}` } }
  );
  k6Body = k6.output.slice(-10000);
  sections.push({ title: "2. k6 load test (reduced local ramp)", ok: k6.ok, body: k6Body });
} else {
  sections.push({
    title: "2. k6 load test",
    ok: false,
    body: "k6 not installed. Install from https://k6.io/docs/get-started/installation/ then run: npm run qa:load",
  });
}

const sec = run("node qa/security/scan.mjs", { env: { ...process.env, SHOES_SECURITY_TARGET: "http://127.0.0.1:5000" } });
sections.push({ title: "3. Security scan (audit + secrets + optional ZAP)", ok: sec.ok, body: sec.output });

const frontendRoot = path.resolve(backendRoot, "../frontend");
const lint = run("npm run lint", { cwd: frontendRoot });
const build = run("npm run build", { cwd: frontendRoot });
sections.push({
  title: "4. Frontend lint + production build",
  ok: lint.ok && build.ok,
  body: `${lint.output}\n${build.output}`.slice(-6000),
});

const issues = sections.filter((s) => !s.ok);
const md = [
  `# SHOES QA Report`,
  ``,
  `Generated: ${new Date().toISOString()}`,
  ``,
  `| Category | Status |`,
  `|----------|--------|`,
  ...sections.map((s) => `| ${s.title} | ${s.ok ? "PASS" : "FAIL / SKIPPED"} |`),
  ``,
  `## Remaining issues`,
  issues.length ? issues.map((i) => `- ${i.title}`).join("\n") : `- None from automated runner (see section details).`,
  ``,
  ...sections.flatMap((s) => [`## ${s.title}`, "", "```", s.body.trim() || "(no output)", "```", ""]),
].join("\n");

fs.writeFileSync(reportPath, md);
console.log(`Wrote ${reportPath}`);
process.exit(issues.length ? 1 : 0);