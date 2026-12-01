import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import { formatDate } from "../lib/format";

export default function AdminCommunityPanel() {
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
      const data = await shoesAPI.adminCommunityReports(token);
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
      const data = await shoesAPI.adminCommunityReports(token);
      if (!cancelled) setReports(data.reports || []);
    } catch (err) {
      if (!cancelled) setError(err.message);
    } finally {
      if (!cancelled) setLoading(false);
    }
    })();
    return () => { cancelled = true; };
  }, [getToken]);

  async function moderate(postId, status) {
    setBusy(`${postId}-${status}`);
    try {
      const token = await getToken();
      await shoesAPI.adminModerateCommunityPost(postId, { status }, token);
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
        <h2>Community moderation</h2>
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
        <p className="muted">Loading reports…</p>
      ) : !reports.length ? (
        <p className="muted">No open reports.</p>
      ) : (
        reports.map((r) => (
          <motion.article
            key={r.id}
            className="returns-card-glass"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <strong>Post #{r.post_id}</strong> by @{r.handle}
            <p className="muted small">
              Reported {formatDate(r.created_at)} · {r.reason}
            </p>
            <p>{(r.caption || "").slice(0, 160)}</p>
            <div className="admin-return-actions">
              <button type="button" className="admin-btn" disabled={!!busy} onClick={() => moderate(r.post_id, "hidden")}>
                Hide post
              </button>
              <button type="button" className="admin-btn danger" disabled={!!busy} onClick={() => moderate(r.post_id, "removed")}>
                Remove post
              </button>
              <button type="button" className="admin-btn" disabled={!!busy} onClick={() => moderate(r.post_id, "visible")}>
                Dismiss (keep visible)
              </button>
            </div>
          </motion.article>
        ))
      )}
    </section>
  );
}