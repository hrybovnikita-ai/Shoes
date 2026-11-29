import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import "./platform-admin-glass.css";

export default function AdminSecurityPanel() {
  const { getToken } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      setData(await shoesAPI.getAdminSecurity(token));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    const t = setTimeout(() => {
      void refresh();
    }, 0);
    return () => clearTimeout(t);
  }, [refresh]);

  if (loading) return <p role="status">Loading security dashboard…</p>;
  if (error) {
    return (
      <div className="platform-admin-panel" role="alert">
        <p>{error}</p>
        <button type="button" onClick={refresh}>
          Retry
        </button>
      </div>
    );
  }

  const summary = data?.summary || {};

  return (
    <motion.div className="platform-admin-panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="platform-admin-grid">
        <div className="platform-glass-card">
          <span>Events</span>
          <strong>{summary.total ?? 0}</strong>
        </div>
        <div className="platform-glass-card">
          <span>High severity</span>
          <strong>{summary.high ?? 0}</strong>
        </div>
        <div className="platform-glass-card">
          <span>Last 24h</span>
          <strong>{summary.last24h ?? 0}</strong>
        </div>
      </div>

      <h3>Audit log</h3>
      <div className="platform-table-wrap">
        <table className="platform-table">
          <thead>
            <tr>
              <th>Event</th>
              <th>Severity</th>
              <th>IP</th>
              <th>When</th>
            </tr>
          </thead>
          <tbody>
            {(data?.events || []).map((e) => (
              <tr key={e.id}>
                <td>{e.eventType}</td>
                <td data-severity={e.severity}>{e.severity}</td>
                <td>{e.ip || "—"}</td>
                <td>{new Date(e.createdAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </motion.div>
  );
}