import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import { formatDate } from "../lib/format";

export default function AdminSafetyPanel() {
  const { getToken } = useAuth();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      const data = await shoesAPI.adminSafetyReports(token);
      setReports(data.reports || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
    try {
      const token = await getToken();
      const data = await shoesAPI.adminSafetyReports(token);
      if (!cancelled) setReports(data.reports || []);
    } catch (err) {
      if (!cancelled) setError(err.message);
    } finally {
      if (!cancelled) setLoading(false);
    }
    })();
    return () => { cancelled = true; };
  }, [getToken]);

  async function resolve(id, status, appealStatus) {
    setBusy(id);
    try {
      const token = await getToken();
      await shoesAPI.adminResolveSafetyReport(id, { status, appealStatus }, token);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="admin-panel returns-panel-glass">
      <div className="panel-head">
        <h2>Trust &amp; safety queue</h2>
        <button type="button" className="admin-btn" onClick={refresh} disabled={loading}>
          Refresh
        </button>
      </div>
      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
      {loading && !reports.length ? (
        <p className="muted">Loading…</p>
      ) : !reports.length ? (
        <p className="muted">No safety reports.</p>
      ) : (
        reports.map((r) => (
          <motion.article key={r.id} className="returns-card-glass" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
            <strong>
              #{r.id} {r.category} · {r.targetId}
            </strong>
            <p className="muted small">
              {r.reporterEmail} · {r.status} · appeal {r.appealStatus} · {formatDate(r.createdAt)}
            </p>
            <p>{r.reason}</p>
            {r.appealBody && <p className="muted small">Appeal: {r.appealBody}</p>}
            <div className="admin-return-actions">
              <button type="button" className="admin-btn" disabled={!!busy} onClick={() => resolve(r.id, "reviewing", r.appealStatus)}>
                Review
              </button>
              <button type="button" className="admin-btn" disabled={!!busy} onClick={() => resolve(r.id, "action_taken", r.appealStatus)}>
                Action taken
              </button>
              <button type="button" className="admin-btn danger" disabled={!!busy} onClick={() => resolve(r.id, "dismissed", "rejected")}>
                Dismiss
              </button>
              {r.appealStatus === "pending" && (
                <button type="button" className="admin-btn" disabled={!!busy} onClick={() => resolve(r.id, r.status, "approved")}>
                  Approve appeal
                </button>
              )}
            </div>
          </motion.article>
        ))
      )}
    </section>
  );
}