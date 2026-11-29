import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import "../commerce/commerce.css";
import "./platform-admin-glass.css";

function Metric({ label, value }) {
  return (
    <div className="platform-metric">
      <span className="platform-metric-label">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export default function AdminPlatformPanel() {
  const { getToken } = useAuth();
  const [overview, setOverview] = useState(null);
  const [promotions, setPromotions] = useState([]);
  const [events, setEvents] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [cache, setCache] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const token = await getToken();
      const [ov, promos, hist, jobList, cacheStats] = await Promise.all([
        shoesAPI.adminPlatformOverview(token),
        shoesAPI.adminPlatformPromotions(token),
        shoesAPI.adminPlatformEvents(token),
        shoesAPI.adminPlatformJobs(token),
        shoesAPI.adminPlatformCache(token),
      ]);
      setOverview(ov);
      setPromotions(promos.promotions || []);
      setEvents(hist.events || []);
      setJobs(jobList.jobs || []);
      setCache(cacheStats);
    } catch (e) {
      setError(e.message);
    }
  }, [getToken]);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function run(action) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const token = await getToken();
      await action(token);
      await load();
      setMessage("Updated.");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-panel commerce-panel platform-panel">
      <h2>Platform systems</h2>
      <p>Transactional events, promotions, Redis cache metrics, and background jobs (PostgreSQL + BullMQ).</p>

      {overview && (
        <div className="platform-metrics">
          <Metric label="Pending events" value={overview.events?.pending ?? 0} />
          <Metric label="Active promos" value={overview.promotions?.active ?? 0} />
          <Metric label="Cache hits" value={overview.cache?.hits ?? 0} />
          <Metric label="Cache misses" value={overview.cache?.misses ?? 0} />
          <Metric label="Redis" value={overview.cache?.redisConnected ? "connected" : "fallback"} />
        </div>
      )}

      <div className="platform-actions">
        <button type="button" disabled={busy} onClick={() => run((t) => shoesAPI.adminPlatformProcessEvents(t, { limit: 40 }))}>
          Process event outbox
        </button>
        <button type="button" disabled={busy} onClick={() => run((t) => shoesAPI.adminPlatformJobTick(t))}>
          Run job tick
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run((t) => shoesAPI.adminPlatformInvalidateCache(t, "all"))}
        >
          Invalidate cache
        </button>
      </div>

      <h3>Promotions</h3>
      <div className="commerce-table">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Kind</th>
              <th>Code</th>
              <th>Discount</th>
              <th>Uses</th>
              <th>Active</th>
            </tr>
          </thead>
          <tbody>
            {promotions.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>{p.kind}</td>
                <td>{p.code || "—"}</td>
                <td>{p.percentOff != null ? `${p.percentOff}%` : p.kind === "bogo" ? `B${p.buyQty}G${p.getQty}` : "auto"}</td>
                <td>
                  {p.usageCount}
                  {p.usageLimit != null ? ` / ${p.usageLimit}` : ""}
                </td>
                <td>{p.active ? "yes" : "no"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Recent events</h3>
      <ul className="platform-list">
        {events.slice(0, 12).map((e) => (
          <li key={`${e.id}-${e.idempotency_key}`}>
            <code>{e.event_type}</code> · {e.aggregate_id} · {e.status}
          </li>
        ))}
      </ul>

      <h3>Background jobs</h3>
      <ul className="platform-list">
        {jobs.slice(0, 10).map((j) => (
          <li key={j.id}>
            {j.queue}/{j.name} · {j.status} · attempts {j.attempts}
          </li>
        ))}
      </ul>

      {cache && (
        <p className="platform-cache-note">
          TTL (seconds): products {cache.ttl?.products}, search {cache.ttl?.search}, recommendations{" "}
          {cache.ttl?.recommendations}
        </p>
      )}

      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}