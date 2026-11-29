#!/usr/bin/env node
/**
 * Local security scan: npm audit, secret grep, optional OWASP ZAP baseline.
 * Never targets production hosts.
 */
import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const allowedHosts = ["127.0.0.1", "localhost", "shoes.localhost"];
const target = process.env.SHOES_SECURITY_TARGET || "http://127.0.0.1:5000";

function assertLocalTarget(url) {
  const u = new URL(url);
  if (!allowedHosts.some((h) => u.hostname === h || u.hostname.endsWith(".localhost"))) {
    throw new Error(`Refusing security scan against non-local host: ${u.hostname}`);
  }
}

const out = { target, audit: null, secrets: [], zap: null, probes: [] };

assertLocalTarget(target);

try {
  const auditJson = execSync("npm audit --json", { cwd: root, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
  out.audit = JSON.parse(auditJson);
} catch (e) {
  out.audit = {
    error: e.status,
    stdout: e.stdout?.toString?.() || "",
    stderr: e.stderr?.toString?.() || e.message,
  };
}

const secretPatterns = [
  { name: "private_key", re: /BEGIN (RSA |EC )?PRIVATE KEY/ },
  { name: "resend_key", re: /re_[A-Za-z0-9]{20,}/ },
  { name: "clerk_secret", re: /sk_(live|test)_[A-Za-z0-9]+/ },
];

function walk(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const name of fs.readdirSync(dir)) {
    if (name === "node_modules" || name === ".git") continue;
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, acc);
    else if (/\.(js|mjs|cjs|json|sql|env\.example)$/.test(name) && !name.endsWith(".min.js")) acc.push(p);
  }
  return acc;
}

for (const file of walk(root)) {
  if (file.includes(`${path.sep}.env`) && !file.endsWith(".example")) continue;
  const rel = path.relative(root, file);
  if (/[\\/](test|__tests__)[\\/]/.test(rel) || /\.test\.[cm]?js$/.test(rel)) continue;
  const text = fs.readFileSync(file, "utf8");
  for (const { name, re } of secretPatterns) {
    if (re.test(text) && !file.endsWith(".example")) {
      if (name === "clerk_secret" && /sk_test_(dummy|fake|unit)/i.test(text)) continue;
      out.secrets.push({ file: rel, pattern: name });
    }
  }
}

const docker =
  process.env.SHOES_SKIP_ZAP === "1"
    ? { status: 1 }
    : spawnSync("docker", ["version"], { encoding: "utf8" });
if (docker.status === 0) {
  const zap = spawnSync(
    "docker",
    [
      "run",
      "--rm",
      "-t",
      "ghcr.io/zaproxy/zaproxy:stable",
      "zap-baseline.py",
      "-t",
      `${target}/api/health`,
      "-I",
    ],
    { encoding: "utf8", timeout: 300000 }
  );
  out.zap = {
    exitCode: zap.status,
    stdout: (zap.stdout || "").slice(-8000),
    stderr: (zap.stderr || "").slice(-2000),
  };
} else {
  out.zap = { skipped: true, reason: "Docker not available for OWASP ZAP baseline" };
}

const reportDir = path.join(root, "qa", "artifacts");
fs.mkdirSync(reportDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outPath = path.join(reportDir, `security-${stamp}.json`);
fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log(`Security scan written to ${outPath}`);
process.exit(out.secrets.length > 0 ? 1 : 0);