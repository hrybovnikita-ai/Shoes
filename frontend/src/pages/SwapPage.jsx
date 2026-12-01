import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeftRight, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import useDocumentMeta from "../hooks/useDocumentMeta";
import { useToast } from "../components/Toast";
import { formatDate } from "../lib/format";
import "../styles/feature-hub.css";

export default function SwapPage({ products = [] }) {
  const { isSignedIn, getToken } = useAuth();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [listings, setListings] = useState([]);
  const [mine, setMine] = useState([]);
  const [offers, setOffers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sizeFilter, setSizeFilter] = useState("");
  const [productId, setProductId] = useState("");
  const [form, setForm] = useState({ productId: "", sizeEu: 42, condition: "like_new", notes: "" });
  const [offerOn, setOfferOn] = useState(null);
  const [offerForm, setOfferForm] = useState({ productId: "", sizeEu: 43, message: "" });
  const [busy, setBusy] = useState("");

  useDocumentMeta({
    title: "Size Swap",
    description: "Peer size swap marketplace on SHOES — demo listings and trade offers with live notifications.",
  });

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const token = isSignedIn ? await getToken() : null;
      const params = {};
      if (sizeFilter) params.sizeEu = sizeFilter;
      if (productId) params.productId = productId;
      const data = await shoesAPI.swapListings(params, token);
      setListings(data.listings || []);
      if (isSignedIn) {
        const [m, o] = await Promise.all([shoesAPI.mySwapListings(token), shoesAPI.mySwapOffers(token)]);
        setMine(m.listings || []);
        setOffers(o.offers || []);
      }
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setLoading(false);
    }
  }, [getToken, isSignedIn, notify, productId, sizeFilter]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
    try {
      const token = isSignedIn ? await getToken() : null;
      const params = {};
      if (sizeFilter) params.sizeEu = sizeFilter;
      if (productId) params.productId = productId;
      const data = await shoesAPI.swapListings(params, token);
      if (!cancelled) setListings(data.listings || []);
      if (isSignedIn) {
        const [m, o] = await Promise.all([shoesAPI.mySwapListings(token), shoesAPI.mySwapOffers(token)]);
        if (!cancelled) setMine(m.listings || []);
        if (!cancelled) setOffers(o.offers || []);
      }
    } catch (err) {
      if (!cancelled) notify(err.message, { type: "error" });
    } finally {
      if (!cancelled) setLoading(false);
    }
    })();
    return () => { cancelled = true; };
  }, [getToken, isSignedIn, notify, productId, sizeFilter]);

  async function createListing(e) {
    e.preventDefault();
    if (!isSignedIn) return navigate("/login");
    setBusy("listing");
    try {
      const token = await getToken();
      await shoesAPI.createSwapListing(
        {
          productId: Number(form.productId),
          sizeEu: Number(form.sizeEu),
          condition: form.condition,
          notes: form.notes,
        },
        token
      );
      notify("Listing published", { type: "success" });
      await refresh();
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setBusy("");
    }
  }

  async function submitOffer(e) {
    e.preventDefault();
    if (!offerOn) return;
    setBusy("offer");
    try {
      const token = await getToken();
      await shoesAPI.createSwapOffer(
        offerOn,
        {
          productId: Number(offerForm.productId),
          sizeEu: Number(offerForm.sizeEu),
          message: offerForm.message,
        },
        token
      );
      notify("Offer sent", { type: "success" });
      setOfferOn(null);
      await refresh();
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setBusy("");
    }
  }

  async function offerAction(id, action) {
    setBusy(id);
    try {
      const token = await getToken();
      await shoesAPI.decideSwapOffer(id, { action }, token);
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
        <p className="eyebrow">SIZE SWAP</p>
        <h1>
          <ArrowLeftRight size={28} aria-hidden="true" style={{ verticalAlign: "middle" }} /> Swap marketplace
        </h1>
        <p className="muted">List the pair and size you have; others offer trades. Demo only — no shipping or payments.</p>
        <Link to="/safety" className="muted small">
          Trust &amp; safety →
        </Link>
      </header>

      <div className="feature-actions" style={{ marginBottom: 16 }}>
        <select value={productId} onChange={(e) => setProductId(e.target.value)} aria-label="Filter product">
          <option value="">All models</option>
          {products.slice(0, 40).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select value={sizeFilter} onChange={(e) => setSizeFilter(e.target.value)} aria-label="Filter EU size">
          <option value="">All EU sizes</option>
          {[40, 41, 42, 43, 44, 45].map((s) => (
            <option key={s} value={s}>
              EU {s}
            </option>
          ))}
        </select>
      </div>

      {isSignedIn && (
        <motion.form className="feature-card" onSubmit={createListing} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <h3>
            <Plus size={18} aria-hidden="true" /> New listing
          </h3>
          <motion.div layout className="feature-form">
            <select required value={form.productId} onChange={(e) => setForm((f) => ({ ...f, productId: e.target.value }))}>
              <option value="">Product…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select value={form.sizeEu} onChange={(e) => setForm((f) => ({ ...f, sizeEu: e.target.value }))}>
              {[40, 41, 42, 43, 44, 45].map((s) => (
                <option key={s} value={s}>
                  EU {s}
                </option>
              ))}
            </select>
            <select value={form.condition} onChange={(e) => setForm((f) => ({ ...f, condition: e.target.value }))}>
              <option value="new">New</option>
              <option value="like_new">Like new</option>
              <option value="worn">Worn</option>
            </select>
            <input placeholder="Notes (optional)" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} maxLength={500} />
            <button type="submit" disabled={busy === "listing"}>
              {busy === "listing" ? "Publishing…" : "Publish listing"}
            </button>
          </motion.div>
        </motion.form>
      )}

      <h2>Browse</h2>
      {loading && !listings.length ? (
        <p className="muted">Loading…</p>
      ) : !listings.length ? (
        <p className="muted">No active listings.</p>
      ) : (
        <AnimatePresence>
          {listings.map((l) => (
            <motion.article
              key={l.id}
              layout
              layoutId={`swap-listing-${l.id}`}
              className="feature-card"
              data-testid="swap-listing"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <strong>{l.productName}</strong>
              <p className="muted small">
                EU {l.sizeEu} · {l.condition} · {l.ownerName} · {formatDate(l.createdAt)}
              </p>
              {l.notes && <p>{l.notes}</p>}
              <p className="muted small">{l.offerCount ?? 0} pending offers</p>
              {isSignedIn && (
                <button type="button" onClick={() => setOfferOn(l.id)}>
                  Make offer
                </button>
              )}
            </motion.article>
          ))}
        </AnimatePresence>
      )}

      {offerOn && (
        <motion.form className="feature-card" onSubmit={submitOffer} initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}>
          <h3>Your offer</h3>
          <motion.div layout className="feature-form">
            <select required value={offerForm.productId} onChange={(e) => setOfferForm((f) => ({ ...f, productId: e.target.value }))}>
              <option value="">Your shoe model…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select value={offerForm.sizeEu} onChange={(e) => setOfferForm((f) => ({ ...f, sizeEu: e.target.value }))}>
              {[40, 41, 42, 43, 44, 45].map((s) => (
                <option key={s} value={s}>
                  EU {s}
                </option>
              ))}
            </select>
            <input placeholder="Message" value={offerForm.message} onChange={(e) => setOfferForm((f) => ({ ...f, message: e.target.value }))} maxLength={500} />
            <div className="feature-actions">
              <button type="submit" disabled={busy === "offer"}>
                Send offer
              </button>
              <button type="button" onClick={() => setOfferOn(null)}>
                Cancel
              </button>
            </div>
          </motion.div>
        </motion.form>
      )}

      {isSignedIn && (mine.length > 0 || offers.length > 0) && (
        <section style={{ marginTop: 28 }}>
          <h2>Your activity</h2>
          {mine.map((l) => (
            <motion.article key={l.id} layout layoutId={`swap-mine-${l.id}`} className="feature-card">
              <strong>Listing · {l.productName}</strong>
              <p className="muted small">
                EU {l.sizeEu} · {l.status}
              </p>
              {l.status === "active" && (
                <button type="button" disabled={!!busy} onClick={async () => {
                  setBusy(l.id);
                  try {
                    const token = await getToken();
                    await shoesAPI.cancelSwapListing(l.id, token);
                    await refresh();
                  } catch (err) {
                    notify(err.message, { type: "error" });
                  } finally {
                    setBusy("");
                  }
                }}>
                  Cancel listing
                </button>
              )}
            </motion.article>
          ))}
          {offers.map((o) => (
            <motion.article key={o.id} layout layoutId={`swap-offer-${o.id}`} className="feature-card">
              <strong>Offer · {o.productName} EU {o.sizeEu}</strong>
              <p className="muted small">
                Status {o.status} · listing #{o.listingId}
              </p>
              <motion.div layout className="feature-actions">
                {o.canAccept && (
                  <>
                    <button type="button" disabled={!!busy} onClick={() => offerAction(o.id, "accept")}>
                      Accept
                    </button>
                    <button type="button" disabled={!!busy} onClick={() => offerAction(o.id, "reject")}>
                      Reject
                    </button>
                  </>
                )}
                {o.canCancel && (
                  <button type="button" disabled={!!busy} onClick={() => offerAction(o.id, "cancel")}>
                    Cancel offer
                  </button>
                )}
              </motion.div>
            </motion.article>
          ))}
        </section>
      )}
    </main>
  );
}