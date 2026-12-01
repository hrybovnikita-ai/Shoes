import { motion } from "framer-motion";
import {
  Bookmark,
  Flame,
  Heart,
  MessageCircle,
  Search,
  Share2,
  SendHorizontal,
  Flag,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import useDocumentMeta from "../hooks/useDocumentMeta";
import { useToast } from "../components/Toast";
import { formatDate } from "../lib/format";
import "../styles/community-glass.css";

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function PostAvatar({ url, name }) {
  if (url) {
    return <img className="community-avatar" src={url} alt="" referrerPolicy="no-referrer" width={40} height={40} />;
  }
  return (
    <div className="community-avatar fallback" aria-hidden="true">
      {(name || "S").charAt(0).toUpperCase()}
    </div>
  );
}

export default function CommunityPage() {
  const { isSignedIn, getToken } = useAuth();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [feed, setFeed] = useState([]);
  const [trending, setTrending] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("feed");
  const [caption, setCaption] = useState("");
  const [image, setImage] = useState("");
  const [busy, setBusy] = useState("");
  const [expanded, setExpanded] = useState({});
  const [comments, setComments] = useState({});
  const [draftComment, setDraftComment] = useState({});

  useDocumentMeta({
    title: "Community",
    description: "SHOES Community — share sneaker fits, follow collectors, and discover trending posts.",
  });

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = isSignedIn ? await getToken() : null;
      const [feedRes, trendRes] = await Promise.all([
        shoesAPI.communityFeed({ limit: 24 }, token),
        shoesAPI.communityTrending(10, token),
      ]);
      setFeed(feedRes.posts || []);
      setTrending(trendRes.posts || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [getToken, isSignedIn]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
    try {
      const token = isSignedIn ? await getToken() : null;
      const [feedRes, trendRes] = await Promise.all([
        shoesAPI.communityFeed({ limit: 24 }, token),
        shoesAPI.communityTrending(10, token),
      ]);
      if (!cancelled) setFeed(feedRes.posts || []);
      if (!cancelled) setTrending(trendRes.posts || []);
    } catch (err) {
      if (!cancelled) setError(err.message);
    } finally {
      if (!cancelled) setLoading(false);
    }
    })();
    return () => { cancelled = true; };
  }, [getToken, isSignedIn]);

  async function onSearch(e) {
    e.preventDefault();
    if (!query.trim()) {
      setMode("feed");
      await loadFeed();
      return;
    }
    setBusy("search");
    try {
      const token = isSignedIn ? await getToken() : null;
      const data = await shoesAPI.communitySearch(query, token);
      setFeed(data.posts || []);
      setMode("search");
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setBusy("");
    }
  }

  async function onImage(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 180000) {
      notify("Image must be under 180 KB in this demo", { type: "error" });
      return;
    }
    setImage(await fileToDataUrl(file));
  }

  async function publish(e) {
    e.preventDefault();
    if (!isSignedIn) {
      navigate("/login");
      return;
    }
    if (!caption.trim() && !image) {
      notify("Add a caption or photo", { type: "error" });
      return;
    }
    setBusy("post");
    try {
      const token = await getToken();
      await shoesAPI.createCommunityPost({ caption: caption.trim(), image: image || undefined }, token);
      setCaption("");
      setImage("");
      await loadFeed();
      notify("Post published", { type: "success" });
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setBusy("");
    }
  }

  async function mutatePost(postId, fn) {
    setBusy(postId);
    try {
      const token = await getToken();
      await fn(token);
      await loadFeed();
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setBusy("");
    }
  }

  async function toggleComments(postId) {
    if (expanded[postId]) {
      setExpanded((s) => ({ ...s, [postId]: false }));
      return;
    }
    try {
      const data = await shoesAPI.communityComments(postId);
      setComments((s) => ({ ...s, [postId]: data.comments || [] }));
      setExpanded((s) => ({ ...s, [postId]: true }));
    } catch (err) {
      notify(err.message, { type: "error" });
    }
  }

  async function sharePost(post) {
    const url = `${window.location.origin}/community?post=${post.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "SHOES Community", text: post.caption?.slice(0, 120) || "Sneaker post", url });
      } else {
        await navigator.clipboard.writeText(url);
        notify("Link copied", { type: "success" });
      }
    } catch {
      notify("Could not share", { type: "error" });
    }
  }

  return (
    <main className="community-page" id="main-content">
      <header className="community-hero">
        <p className="eyebrow">SHOES COMMUNITY</p>
        <h1>Share the rotation</h1>
        <p className="muted">
          Post on-feet shots, follow sneakerheads, and bookmark heat. Signed-in members get live notifications when
          someone likes or comments.
        </p>
      </header>

      <form className="community-toolbar" onSubmit={onSearch} role="search">
        <Search size={18} aria-hidden="true" style={{ alignSelf: "center", opacity: 0.7 }} />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search captions…"
          aria-label="Search community"
        />
        <button type="submit" disabled={busy === "search"}>
          {busy === "search" ? "Searching…" : "Search"}
        </button>
        {mode === "search" && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setMode("feed");
              loadFeed();
            }}
          >
            Clear
          </button>
        )}
      </form>

      <div className="community-layout">
        <div>
          {isSignedIn ? (
            <motion.form className="community-composer" onSubmit={publish} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
              <h2 style={{ marginTop: 0, fontSize: "1.05rem" }}>New post</h2>
              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="What are you rocking today?"
                maxLength={2000}
              />
              <label className="muted small">
                Sneaker photo (optional, max 180 KB)
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onImage} />
              </label>
              {image && <img className="community-post-image" src={image} alt="Preview" />}
              <button type="submit" disabled={busy === "post"}>
                <SendHorizontal size={16} aria-hidden="true" /> {busy === "post" ? "Publishing…" : "Publish"}
              </button>
            </motion.form>
          ) : (
            <p className="community-composer muted">
              <Link to="/login">Sign in</Link> to publish posts, like, comment, and follow profiles.
            </p>
          )}

          {error && (
            <p className="account-error" role="alert">
              {error}
            </p>
          )}
          {loading && !feed.length ? (
            <p className="muted">Loading feed…</p>
          ) : !feed.length ? (
            <p className="muted">No posts yet — be the first to share.</p>
          ) : (
            feed.map((post) => (
              <motion.article
                key={post.id}
                className="community-post-card"
                data-testid="community-post"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <motion.div layout layoutId={`community-layout-${post.id}`} className="community-post-head">
                  <Link to={`/community/u/${post.handle}`} onClick={(e) => e.stopPropagation()}>
                    <PostAvatar url={post.avatarUrl} name={post.displayName} />
                  </Link>
                  <div>
                    <Link to={`/community/u/${post.handle}`}>
                      <strong>{post.displayName}</strong>
                    </Link>
                    <div className="muted small">
                      @{post.handle} · {formatDate(post.createdAt)}
                    </div>
                  </div>
                </motion.div>
                {post.caption && <p>{post.caption}</p>}
                {post.imageData && <img className="community-post-image" src={post.imageData} alt={post.imageAlt || "Sneaker post"} loading="lazy" />}
                <motion.div layout className="community-actions">
                  <button
                    type="button"
                    className={post.liked ? "is-on" : ""}
                    disabled={!isSignedIn || busy === post.id}
                    onClick={() => mutatePost(post.id, (t) => shoesAPI.toggleCommunityLike(post.id, t))}
                  >
                    <Heart size={16} aria-hidden="true" /> {post.likeCount}
                  </button>
                  <button type="button" onClick={() => toggleComments(post.id)}>
                    <MessageCircle size={16} aria-hidden="true" /> {post.commentCount}
                  </button>
                  <button
                    type="button"
                    className={post.bookmarked ? "is-on" : ""}
                    disabled={!isSignedIn}
                    onClick={() => mutatePost(post.id, (t) => shoesAPI.toggleCommunityBookmark(post.id, t))}
                  >
                    <Bookmark size={16} aria-hidden="true" />
                  </button>
                  <button type="button" onClick={() => sharePost(post)}>
                    <Share2 size={16} aria-hidden="true" /> Share
                  </button>
                  {isSignedIn && (
                    <button
                      type="button"
                      onClick={() =>
                        mutatePost(post.id, (t) => shoesAPI.reportCommunityPost(post.id, { reason: "inappropriate" }, t))
                      }
                    >
                      <Flag size={16} aria-hidden="true" /> Report
                    </button>
                  )}
                </motion.div>
                {expanded[post.id] && (
                  <motion.div layout className="community-comments">
                    {(comments[post.id] || []).map((c) => (
                      <p key={c.id} className="small">
                        <strong>@{c.author?.handle}</strong> {c.body}
                      </p>
                    ))}
                    {isSignedIn && (
                      <form
                        className="community-comment-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const body = draftComment[post.id]?.trim();
                          if (!body) return;
                          mutatePost(post.id, async (t) => {
                            await shoesAPI.addCommunityComment(post.id, { body }, t);
                            const data = await shoesAPI.communityComments(post.id);
                            setComments((s) => ({ ...s, [post.id]: data.comments || [] }));
                            setDraftComment((s) => ({ ...s, [post.id]: "" }));
                          });
                        }}
                      >
                        <input
                          value={draftComment[post.id] || ""}
                          onChange={(e) => setDraftComment((s) => ({ ...s, [post.id]: e.target.value }))}
                          placeholder="Add a comment…"
                          maxLength={1200}
                        />
                        <button type="submit">Reply</button>
                      </form>
                    )}
                  </motion.div>
                )}
              </motion.article>
            ))
          )}
        </div>

        <aside>
          <div className="community-side-card">
            <h3>
              <Flame size={16} aria-hidden="true" /> Trending
            </h3>
            {trending.length === 0 ? (
              <p className="muted small">No trending posts yet.</p>
            ) : (
              trending.map((p) => (
                <button key={p.id} type="button" className="community-trend-item" style={{ width: "100%", textAlign: "left", background: "none", border: "none", color: "inherit", cursor: "pointer" }} onClick={() => setFeed((f) => [p, ...f.filter((x) => x.id !== p.id)])}>
                  @{p.handle} · {p.likeCount} likes
                  <div className="muted small">{(p.caption || "").slice(0, 72)}</div>
                </button>
              ))
            )}
          </div>
          <div className="community-side-card">
            <h3>Returns center</h3>
            <p className="muted small">Need a size swap? Head to the returns hub for animated tracking.</p>
            <button type="button" onClick={() => navigate("/returns")}>
              Open returns →
            </button>
          </div>
        </aside>
      </div>
    </main>
  );
}