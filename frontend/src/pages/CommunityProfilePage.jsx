import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { shoesAPI } from "../api";
import { useAuth } from "../auth/AuthContext";
import useDocumentMeta from "../hooks/useDocumentMeta";
import { useToast } from "../components/Toast";
import { formatDate } from "../lib/format";
import "../styles/community-glass.css";

export default function CommunityProfilePage() {
  const { handle } = useParams();
  const { isSignedIn, getToken, user } = useAuth();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = isSignedIn ? await getToken() : null;
      const res = await shoesAPI.communityProfile(handle, token);
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [getToken, handle, isSignedIn]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
    try {
      const token = isSignedIn ? await getToken() : null;
      const res = await shoesAPI.communityProfile(handle, token);
      if (!cancelled) setData(res);
    } catch (err) {
      if (!cancelled) setError(err.message);
    } finally {
      if (!cancelled) setLoading(false);
    }
    })();
    return () => { cancelled = true; };
  }, [getToken, handle, isSignedIn]);

  const profile = data?.profile;

  useDocumentMeta({
    title: profile ? `@${profile.handle}` : "Community profile",
    description: profile?.bio || "SHOES Community profile",
  });

  async function toggleFollow() {
    if (!isSignedIn) {
      navigate("/login");
      return;
    }
    setBusy(true);
    try {
      const token = await getToken();
      const res = await shoesAPI.toggleCommunityFollow(handle, token);
      setData((d) => (d ? { ...d, following: res.following } : d));
      await refresh();
    } catch (err) {
      notify(err.message, { type: "error" });
    } finally {
      setBusy(false);
    }
  }

  if (loading && !profile) {
    return (
      <main className="community-page" id="main-content">
        <p className="muted">Loading profile…</p>
      </main>
    );
  }

  if (error || !profile) {
    return (
      <main className="community-page" id="main-content">
        <p className="account-error" role="alert">
          {error || "Profile not found"}
        </p>
        <Link to="/community">← Back to community</Link>
      </main>
    );
  }

  const isSelf = user?.id && profile.userId === user.id;

  return (
    <main className="community-page" id="main-content">
      <p className="eyebrow" style={{ color: "#b6ff00" }}>
        <Link to="/community">Community</Link> / profile
      </p>
      <motion.header
        className="community-hero"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <motion.div layout layoutId="community-layout-profile-avatar" className="community-post-head">
          {profile.avatarUrl ? (
            <img className="community-avatar" src={profile.avatarUrl} alt="" width={64} height={64} referrerPolicy="no-referrer" />
          ) : (
            <div className="community-avatar fallback" style={{ width: 64, height: 64, fontSize: "1.4rem" }}>
              {profile.displayName.charAt(0)}
            </div>
          )}
          <div>
            <h1 style={{ margin: 0 }}>{profile.displayName}</h1>
            <p className="muted">@{profile.handle}</p>
          </div>
        </motion.div>
        {profile.bio && <p>{profile.bio}</p>}
        <p className="muted small">
          {profile.postCount} posts · {profile.followerCount} followers · {profile.followingCount} following
        </p>
        {!isSelf && (
          <button type="button" onClick={toggleFollow} disabled={busy}>
            {data.following ? "Unfollow" : "Follow"}
          </button>
        )}
        {isSelf && (
          <button type="button" onClick={() => navigate("/account#profile")}>
            Edit account info
          </button>
        )}
      </motion.header>

      <h2>Posts</h2>
      {!data.posts?.length ? (
        <p className="muted">No public posts yet.</p>
      ) : (
        <motion.div layout className="community-layout" style={{ gridTemplateColumns: "1fr" }}>
          {data.posts.map((post) => (
            <motion.article key={post.id} layout layoutId={`profile-post-${post.id}`} className="community-post-card">
              <p className="muted small">{formatDate(post.createdAt)}</p>
              <p>{post.caption}</p>
              {post.hasImage && (
                <Link to="/community" className="muted small">
                  Image post — open community feed
                </Link>
              )}
              <p className="muted small">
                {post.likeCount} likes · {post.commentCount} comments
              </p>
            </motion.article>
          ))}
        </motion.div>
      )}
    </main>
  );
}