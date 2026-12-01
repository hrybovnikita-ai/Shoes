import { motion } from "framer-motion";
import { Shield } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import useDocumentMeta from "../hooks/useDocumentMeta";
import { useToast } from "../components/Toast";
import { formatDate } from "../lib/format";
import "../styles/feature-hub.css";

export default function SafetyCenterPage() {
  const { isSignedIn, getToken } = useAuth();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [policy, setPolicy] = useState(null);
  const [stats, setStats] = useState(null);
  const [reports, setReports] = useState([]);
  const [blocks, setBlocks] = useState([]);
  const [form, setForm] = useState({ category: "other", targetId: "", reason: "harassment", details: "" });
  const [appealText, setAppealText] = useState({});
  const [blockUserId, setBlockUserId] = useState("");
  const [busy, setBusy] = useState("");

  useDocumentMeta({
    title: "Trust & Safety",
    description: "SHOES trust center — policies, reports, blocks, and appeals.",
  });

  const refresh = useCallback(async () => {
    try {
      const pol = await shoesAPI.safetyPolicy();
      setPolicy(pol.policy);
      setStats(pol.stats);
      if (isSignedIn) {
        const token = await getToken();
        const [r, b] = await Promise.all([shoesAPI.mySafetyReports(token), shoesAPI.myBlocks(token)]);
        setReports(r.reports || []);
        setBlocks(b.blocks || []);
      }
    } catch (err) {
      notify(err.message, { type: "error" });
    }
  }, [getToken, isSignedIn, notify]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
    try {
      const pol = await shoesAPI.safetyPolicy();
      if (!cancelled) setPolicy(pol.policy);
      if (!cancelled) setStats(pol.stats);
      if (isSignedIn) {
        const token = await getToken();
        const [r, b] = await Promise.all([shoesAPI.mySafetyReports(token), shoesAPI.myBlocks(token)]);
        if (!cancelled) setReports(r.reports || []);
        if (!cancelled) setBlocks(b.blocks || []);
      }
    } catch (err) {
      if (!cancelled) notify(err.message, { type: "error" });
    }
    })();
    return () => { cancelled = true; };
  }, [getToken, isSignedIn, notify]);

  async function submitReport(e) {
    e.preventDefault();
    if (!isSignedIn) return navigate("/login");
    setBusy("report");
    try {
      const token = await getToken();
      await shoesAPI.createSafetyReport(form, token);
      notify("Report submitted", { type: "success" });
      setForm({ category: "other", targetId: "", reason: "harassment", details: "" });
      await refresh();
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setBusy("");
    }
  }

  async function blockUser(e) {
    e.preventDefault();
    if (!blockUserId.trim()) return;
    setBusy("block");
    try {
      const token = await getToken();
      await shoesAPI.blockUser(blockUserId.trim(), token);
      notify("User blocked", { type: "success" });
      setBlockUserId("");
      await refresh();
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setBusy("");
    }
  }

  return (
    <main className="feature-hub" id="main-content">
      <header className="feature-hero">
        <p className="eyebrow" style={{ color: "#9b4dff" }}>
          TRUST &amp; SAFETY
        </p>
        <h1>
          <Shield size={28} aria-hidden="true" style={{ verticalAlign: "middle" }} /> Safety center
        </h1>
        <p className="muted">Transparent policies, your reports, blocks, and appeals — tied to audit and admin review.</p>
        {stats && (
          <motion.p layout className="muted small" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            Open reports (platform): {stats.open_reports} · Blocks: {stats.total_blocks} · Pending appeals: {stats.pending_appeals}
          </motion.p>
        )}
      </header>

      {policy && (
        <motion.section className="feature-card" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
          <h2>Policy</h2>
          <p>{policy.summary}</p>
          <ul className="muted">
            <li>{policy.community}</li>
            <li>{policy.swap}</li>
            <li>{policy.blocks}</li>
            <li>{policy.appeals}</li>
          </ul>
          <Link to="/community">Community guidelines →</Link>
          {" · "}
          <Link to="/swap">Swap rules →</Link>
        </motion.section>
      )}

      {isSignedIn ? (
        <>
          <motion.form className="feature-card" onSubmit={submitReport} layout layoutId="safety-report-form">
            <h2>Report</h2>
            <motion.div layout className="feature-form">
              <select value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
                <option value="user">User</option>
                <option value="community_post">Community post</option>
                <option value="swap_listing">Swap listing</option>
                <option value="other">Other</option>
              </select>
              <input placeholder="Target ID (post id, listing id, user id)" value={form.targetId} onChange={(e) => setForm((f) => ({ ...f, targetId: e.target.value }))} required maxLength={80} />
              <input placeholder="Reason" value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} required maxLength={200} />
              <textarea placeholder="Details" value={form.details} onChange={(e) => setForm((f) => ({ ...f, details: e.target.value }))} rows={3} maxLength={1000} />
              <button type="submit" disabled={busy === "report"}>
                Submit report
              </button>
            </motion.div>
          </motion.form>

          <motion.form className="feature-card" onSubmit={blockUser} layout>
            <h2>Block user</h2>
            <p className="muted small">Blocks swap offers and community comments between you and that account.</p>
            <motion.div layout className="feature-form">
              <input placeholder="User ID to block" value={blockUserId} onChange={(e) => setBlockUserId(e.target.value)} />
              <button type="submit" disabled={busy === "block"}>
                Block
              </button>
            </motion.div>
            {blocks.length > 0 && (
              <ul>
                {blocks.map((b) => (
                  <li key={b.userId} className="muted small">
                    {b.email || b.userId} · {formatDate(b.blockedAt)}
                    <button
                      type="button"
                      style={{ marginLeft: 8 }}
                      onClick={async () => {
                        const token = await getToken();
                        await shoesAPI.unblockUser(b.userId, token);
                        await refresh();
                      }}
                    >
                      Unblock
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </motion.form>

          <h2>Your reports</h2>
          {!reports.length ? (
            <p className="muted">No reports filed.</p>
          ) : (
            reports.map((r) => (
              <motion.article key={r.id} layout layoutId={`safety-report-${r.id}`} className="feature-card">
                <strong>
                  {r.category} · {r.targetId}
                </strong>
                <p className="muted small">
                  {r.status} · appeal {r.appealStatus} · {formatDate(r.createdAt)}
                </p>
                <p>{r.reason}</p>
                {r.adminNote && <p className="muted small">Admin: {r.adminNote}</p>}
                {["none", "rejected"].includes(r.appealStatus) && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const body = appealText[r.id]?.trim();
                      if (!body) return;
                      const token = await getToken();
                      await shoesAPI.appealSafetyReport(r.id, { body }, token);
                      await refresh();
                    }}
                  >
                    <input placeholder="Appeal message" value={appealText[r.id] || ""} onChange={(e) => setAppealText((s) => ({ ...s, [r.id]: e.target.value }))} maxLength={1000} />
                    <button type="submit">Appeal</button>
                  </form>
                )}
              </motion.article>
            ))
          )}
        </>
      ) : (
        <p className="muted">
          <Link to="/login">Sign in</Link> to file reports, manage blocks, and appeal decisions.
        </p>
      )}
    </main>
  );
}