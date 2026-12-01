import { motion } from "framer-motion";
import { Calendar, Bell } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import useDocumentMeta from "../hooks/useDocumentMeta";
import { useToast } from "../components/Toast";
import { formatDate } from "../lib/format";
import "../styles/feature-hub.css";

function useCountdown(targetIso) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return useMemo(() => {
    const diff = new Date(targetIso).getTime() - now;
    if (diff <= 0) return null;
    const s = Math.floor(diff / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${h}h ${m}m ${sec}s`;
  }, [now, targetIso]);
}

function DropCard({ drop, isSignedIn, onToggle, busy }) {
  const targetIso = drop.status === "live" ? drop.endsAt : drop.startsAt;
  const cd = useCountdown(targetIso);
  const countdown = drop.status === "ended" ? null : cd;

  return (
    <motion.article
      layout
      layoutId={`drop-${drop.id}`}
      className={`feature-card ${drop.status === "live" ? "live" : ""}`}
      data-testid="drop-card"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ scale: 1.01 }}
    >
      {drop.productImage && (
        <img src={drop.productImage} alt="" style={{ width: "100%", maxHeight: 160, objectFit: "cover", borderRadius: 14 }} loading="lazy" />
      )}
      <span className={`feature-pill ${drop.status}`}>{drop.status}</span>
      <h3>{drop.title}</h3>
      <p className="muted small">{drop.productName}</p>
      {drop.blurb && <p>{drop.blurb}</p>}
      <p className="muted small">
        {formatDate(drop.startsAt)} → {formatDate(drop.endsAt)}
      </p>
      {countdown && (
        <motion.p className="countdown" animate={{ opacity: [0.7, 1, 0.7] }} transition={{ repeat: Infinity, duration: 2 }}>
          {drop.status === "scheduled" ? "Starts in " : "Ends in "}
          {countdown}
        </motion.p>
      )}
      <p className="muted small">{drop.waitlistCount ?? 0} on waitlist</p>
      <div className="feature-actions">
        <Link to={`/product/${drop.productId}`}>View product</Link>
        {isSignedIn && drop.status !== "ended" && (
          <button type="button" disabled={busy === drop.id} onClick={() => onToggle(drop)}>
            <Bell size={14} aria-hidden="true" /> {drop.onWaitlist ? "Leave waitlist" : "Join waitlist"}
          </button>
        )}
      </div>
    </motion.article>
  );
}

export default function DropsPage() {
  const { isSignedIn, getToken } = useAuth();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [drops, setDrops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");

  useDocumentMeta({
    title: "Drop Calendar",
    description: "Upcoming and live sneaker drops on SHOES with waitlist notifications.",
  });

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const token = isSignedIn ? await getToken() : null;
      const data = await shoesAPI.dropsCalendar({}, token);
      setDrops(data.drops || []);
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setLoading(false);
    }
  }, [getToken, isSignedIn, notify]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
    try {
      const token = isSignedIn ? await getToken() : null;
      const data = await shoesAPI.dropsCalendar({}, token);
      if (!cancelled) setDrops(data.drops || []);
    } catch (err) {
      if (!cancelled) notify(err.message, { type: "error" });
    } finally {
      if (!cancelled) setLoading(false);
    }
    })();
    return () => { cancelled = true; };
  }, [getToken, isSignedIn, notify]);

  async function toggleWaitlist(drop) {
    if (!isSignedIn) return navigate("/login");
    setBusy(drop.id);
    try {
      const token = await getToken();
      if (drop.onWaitlist) {
        await shoesAPI.leaveDropWaitlist(drop.id, token);
        notify("Left waitlist", { type: "success" });
      } else {
        await shoesAPI.joinDropWaitlist(drop.id, token);
        notify("On the waitlist — we'll ping you when it's live", { type: "success" });
      }
      await refresh();
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setBusy("");
    }
  }

  const live = drops.filter((d) => d.status === "live");
  const upcoming = drops.filter((d) => d.status === "scheduled");
  const ended = drops.filter((d) => d.status === "ended");

  return (
    <main className="feature-hub" id="main-content">
      <header className="feature-hero">
        <p className="eyebrow">DROP CALENDAR</p>
        <h1>
          <Calendar size={28} aria-hidden="true" style={{ verticalAlign: "middle" }} /> Releases
        </h1>
        <p className="muted">RSVP on the waitlist for Socket + in-app alerts when a window opens (demo).</p>
      </header>

      {loading && !drops.length ? (
        <p className="muted">Loading calendar…</p>
      ) : (
        <>
          {live.length > 0 && (
            <>
              <h2>Live now</h2>
              <div className="feature-grid two">
                {live.map((d) => (
                  <DropCard key={d.id} drop={d} isSignedIn={isSignedIn} onToggle={toggleWaitlist} busy={busy} />
                ))}
              </div>
            </>
          )}
          {upcoming.length > 0 && (
            <>
              <h2>Upcoming</h2>
              <div className="feature-grid two">
                {upcoming.map((d) => (
                  <DropCard key={d.id} drop={d} isSignedIn={isSignedIn} onToggle={toggleWaitlist} busy={busy} />
                ))}
              </div>
            </>
          )}
          {ended.length > 0 && (
            <>
              <h2>Past</h2>
              <div className="feature-grid two">
                {ended.map((d) => (
                  <DropCard key={d.id} drop={d} isSignedIn={isSignedIn} onToggle={toggleWaitlist} busy={busy} />
                ))}
              </div>
            </>
          )}
          {!drops.length && <p className="muted">No drops scheduled yet.</p>}
        </>
      )}
    </main>
  );
}