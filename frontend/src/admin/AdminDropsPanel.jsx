import { useCallback, useEffect, useState } from "react";
import { shoesAPI } from "../api";
import { formatDate } from "../lib/format";

export default function AdminDropsPanel() {
  const [drops, setDrops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await shoesAPI.dropsCalendar({});
      setDrops(data.drops || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
    try {
      const data = await shoesAPI.dropsCalendar({});
      if (!cancelled) setDrops(data.drops || []);
    } catch (err) {
      if (!cancelled) setError(err.message);
    } finally {
      if (!cancelled) setLoading(false);
    }
    })();
    return () => { cancelled = true; };
  }, []);

  return (
    <section className="admin-panel returns-panel-glass">
      <div className="panel-head">
        <h2>Drop calendar</h2>
        <button type="button" className="admin-btn" onClick={refresh} disabled={loading}>
          Refresh
        </button>
      </div>
      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
      <p className="muted small">Drops flip live/ended on platform cron (`/api/cron/platform`). Seed data ships in migration 019.</p>
      {loading && !drops.length ? (
        <p className="muted">Loading…</p>
      ) : (
        drops.map((d) => (
          <article key={d.id} className="returns-card-glass">
            <strong>{d.title}</strong>
            <p className="muted small">
              {d.status} · {d.slug} · waitlist {d.waitlistCount}
            </p>
            <p className="muted small">
              {formatDate(d.startsAt)} → {formatDate(d.endsAt)}
            </p>
          </article>
        ))
      )}
    </section>
  );
}