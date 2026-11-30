"use strict";

const { pool } = require("../db");
const { CommerceError, text, transaction } = require("../commerce/common");
const audit = require("../audit/general");
const { publishToUser } = require("../notifications/publish");
const userBlocks = require("../lib/userBlocks");

const PHOTO_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]{40,220000}$/;
const HANDLE_RE = /^[a-z0-9_]{3,24}$/;

let ready = null;

async function tablesReady() {
  if (ready !== null) return ready;
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_community_posts') AS t");
  ready = Boolean(rows[0]?.t);
  return ready;
}

function assertReady() {
  if (!ready && ready !== false) return tablesReady();
  if (!ready) throw new CommerceError("Community is not available yet", 503);
}

function sanitizeImage(image) {
  if (!image) return null;
  const s = String(image).trim();
  if (!PHOTO_RE.test(s)) throw new CommerceError("Invalid image format");
  return s.slice(0, 240000);
}

function normalizeHandle(raw) {
  const h = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    .slice(0, 24);
  if (!HANDLE_RE.test(h)) throw new CommerceError("Handle must be 3–24 characters (a-z, 0-9, _)");
  return h;
}

async function ensureProfile(user) {
  await assertReady();
  const { rows } = await pool.query("SELECT * FROM shoes_community_profiles WHERE user_id = $1", [user.id]);
  if (rows[0]) return mapProfile(rows[0], user);
  const base = normalizeHandle(user.email?.split("@")[0] || `user${user.id}`);
  let handle = base;
  for (let i = 0; i < 8; i++) {
    try {
      const { rows: ins } = await pool.query(
        `INSERT INTO shoes_community_profiles (user_id, handle, display_name, avatar_url)
         VALUES ($1,$2,$3,$4) RETURNING *`,
        [user.id, handle, user.display_name || user.email || "Sneakerhead", user.picture || null]
      );
      return mapProfile(ins[0], user);
    } catch (e) {
      if (e.code !== "23505") throw e;
      handle = `${base}${i + 1}`.slice(0, 24);
    }
  }
  throw new CommerceError("Could not create profile");
}

function mapProfile(row, user) {
  return {
    userId: row.user_id,
    handle: row.handle,
    displayName: row.display_name,
    bio: row.bio || "",
    avatarUrl: row.avatar_url || user?.picture || null,
    followerCount: row.follower_count,
    followingCount: row.following_count,
    postCount: row.post_count,
    isPublic: row.is_public,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

async function getProfileByHandle(handle, viewerId) {
  await assertReady();
  const { rows } = await pool.query(
    `SELECT p.*, u.email FROM shoes_community_profiles p
     JOIN shoes_users u ON u.id = p.user_id
     WHERE lower(p.handle) = lower($1)`,
    [String(handle).slice(0, 24)]
  );
  const row = rows[0];
  if (!row) throw new CommerceError("Profile not found", 404);
  if (!row.is_public && row.user_id !== viewerId) throw new CommerceError("Profile is private", 403);
  const profile = mapProfile(row);
  const { rows: posts } = await pool.query(
    `SELECT id, caption, image_data, like_count, comment_count, created_at
     FROM shoes_community_posts
     WHERE user_id = $1 AND moderation_status = 'visible'
     ORDER BY created_at DESC LIMIT 40`,
    [row.user_id]
  );
  let following = false;
  if (viewerId) {
    const f = await pool.query(
      `SELECT 1 FROM shoes_community_follows WHERE follower_id = $1 AND following_id = $2`,
      [viewerId, row.user_id]
    );
    following = f.rowCount > 0;
  }
  return {
    profile,
    posts: posts.map(mapPostList),
    following,
  };
}

async function updateProfile(user, body) {
  await ensureProfile(user);
  const bio = body.bio != null ? text(body.bio, 500, "bio") : undefined;
  const displayName = body.displayName != null ? text(body.displayName, 80, "display name") : undefined;
  const avatarUrl = body.avatarUrl != null ? text(body.avatarUrl, 500, "avatar") : undefined;
  await pool.query(
    `UPDATE shoes_community_profiles
     SET bio = COALESCE($2, bio),
         display_name = COALESCE($3, display_name),
         avatar_url = COALESCE($4, avatar_url),
         updated_at = NOW()
     WHERE user_id = $1`,
    [user.id, bio ?? null, displayName ?? null, avatarUrl ?? null]
  );
  return ensureProfile(user);
}

function mapPostList(row) {
  return {
    id: String(row.id),
    caption: row.caption,
    hasImage: Boolean(row.image_data),
    imagePreview: row.image_data ? row.image_data.slice(0, 80) + "…" : null,
    likeCount: row.like_count,
    commentCount: row.comment_count,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function mapPost(row, extra = {}) {
  return {
    id: String(row.id),
    userId: row.user_id,
    handle: row.handle,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    caption: row.caption,
    imageData: row.image_data,
    imageAlt: row.image_alt,
    productId: row.product_id,
    likeCount: row.like_count,
    commentCount: row.comment_count,
    bookmarkCount: row.bookmark_count,
    createdAt: new Date(row.created_at).toISOString(),
    ...extra,
  };
}

async function feed({ limit = 20, offset = 0, viewerId }) {
  await assertReady();
  const lim = Math.min(Number(limit) || 20, 50);
  const off = Math.max(0, Number(offset) || 0);
  const { rows } = await pool.query(
    `SELECT p.*, pr.handle, pr.display_name, pr.avatar_url
     FROM shoes_community_posts p
     JOIN shoes_community_profiles pr ON pr.user_id = p.user_id
     WHERE p.moderation_status = 'visible'
     ORDER BY p.created_at DESC
     LIMIT $1 OFFSET $2`,
    [lim, off]
  );
  return enrichPosts(rows, viewerId);
}

async function trending(limit = 12, viewerId) {
  await assertReady();
  const { rows } = await pool.query(
    `SELECT p.*, pr.handle, pr.display_name, pr.avatar_url
     FROM shoes_community_posts p
     JOIN shoes_community_profiles pr ON pr.user_id = p.user_id
     WHERE p.moderation_status = 'visible'
       AND p.created_at > NOW() - INTERVAL '14 days'
     ORDER BY p.like_count DESC, p.created_at DESC
     LIMIT $1`,
    [Math.min(limit, 30)]
  );
  return enrichPosts(rows, viewerId);
}

async function searchPosts(q, limit = 20) {
  await assertReady();
  const term = `%${String(q || "").trim().slice(0, 80)}%`;
  if (term === "%%") return [];
  const { rows } = await pool.query(
    `SELECT p.*, pr.handle, pr.display_name, pr.avatar_url
     FROM shoes_community_posts p
     JOIN shoes_community_profiles pr ON pr.user_id = p.user_id
     WHERE p.moderation_status = 'visible' AND p.caption ILIKE $1
     ORDER BY p.created_at DESC LIMIT $2`,
    [term, Math.min(limit, 40)]
  );
  return rows.map((r) => mapPost(r));
}

async function enrichPosts(rows, viewerId) {
  if (!viewerId || !rows.length) return rows.map((r) => mapPost(r, { liked: false, bookmarked: false }));
  const ids = rows.map((r) => r.id);
  const [likes, bookmarks] = await Promise.all([
    pool.query(`SELECT post_id FROM shoes_community_likes WHERE user_id = $1 AND post_id = ANY($2::bigint[])`, [
      viewerId,
      ids,
    ]),
    pool.query(`SELECT post_id FROM shoes_community_bookmarks WHERE user_id = $1 AND post_id = ANY($2::bigint[])`, [
      viewerId,
      ids,
    ]),
  ]);
  const likeSet = new Set(likes.rows.map((r) => String(r.post_id)));
  const bookSet = new Set(bookmarks.rows.map((r) => String(r.post_id)));
  return rows.map((r) =>
    mapPost(r, { liked: likeSet.has(String(r.id)), bookmarked: bookSet.has(String(r.id)) })
  );
}

async function createPost(user, body) {
  await ensureProfile(user);
  const image = body.image ? sanitizeImage(body.image) : null;
  const captionRaw = typeof body.caption === "string" ? body.caption.trim().slice(0, 2000) : "";
  if (!captionRaw && !image) throw new CommerceError("Add a caption or photo");
  const caption = captionRaw || "";
  const productId = body.productId ? Number(body.productId) : null;
  if (productId && (!Number.isInteger(productId) || productId < 1)) throw new CommerceError("Invalid product");
  if (productId) {
    const { rows } = await pool.query("SELECT id FROM shoes_products WHERE id = $1", [productId]);
    if (!rows[0]) throw new CommerceError("Product not found", 404);
  }
  const { rows } = await pool.query(
    `INSERT INTO shoes_community_posts (user_id, product_id, caption, image_data, image_alt)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [user.id, productId, caption, image, body.imageAlt ? text(body.imageAlt, 200, "alt") : ""]
  );
  await pool.query(`UPDATE shoes_community_profiles SET post_count = post_count + 1, updated_at = NOW() WHERE user_id = $1`, [
    user.id,
  ]);
  await audit.recordAction({
    actorUserId: user.id,
    actorRole: "customer",
    action: "community.post_created",
    entityType: "post",
    entityId: String(rows[0].id),
  });
  const prof = await ensureProfile(user);
  return mapPost({ ...rows[0], handle: prof.handle, display_name: prof.displayName, avatar_url: prof.avatarUrl });
}

async function toggleLike(user, postId) {
  await assertReady();
  const pid = Number(postId);
  const { rows } = await pool.query(`SELECT * FROM shoes_community_posts WHERE id = $1`, [pid]);
  if (!rows[0] || rows[0].moderation_status !== "visible") throw new CommerceError("Post not found", 404);
  let liked = false;
  await transaction(pool, async (db) => {
    const del = await db.query(`DELETE FROM shoes_community_likes WHERE user_id = $1 AND post_id = $2`, [user.id, pid]);
    if (del.rowCount) {
      await db.query(`UPDATE shoes_community_posts SET like_count = GREATEST(0, like_count - 1) WHERE id = $1`, [pid]);
      liked = false;
    } else {
      await db.query(`INSERT INTO shoes_community_likes (user_id, post_id) VALUES ($1,$2)`, [user.id, pid]);
      await db.query(`UPDATE shoes_community_posts SET like_count = like_count + 1 WHERE id = $1`, [pid]);
      liked = true;
    }
  });
  if (liked && rows[0].user_id !== user.id) {
    await publishToUser(rows[0].user_id, {
      action: "created",
      notification: {
        id: `community-like-${postId}-${user.id}`,
        category: "community",
        icon: "spark",
        title: "New like on your post",
        body: "Someone liked your community post.",
        meta: { postId: String(postId) },
        read: false,
        createdAt: new Date().toISOString(),
      },
    });
  }
  return { liked, postId: String(postId) };
}

async function addComment(user, postId, body) {
  await assertReady();
  const pid = Number(postId);
  const commentBody = text(body.body, 1200, "comment");
  const post = await pool.query(`SELECT user_id FROM shoes_community_posts WHERE id = $1 AND moderation_status = 'visible'`, [
    pid,
  ]);
  if (!post.rows[0]) throw new CommerceError("Post not found", 404);
  await userBlocks.assertCanInteract(user.id, post.rows[0].user_id);
  const { rows } = await pool.query(
    `INSERT INTO shoes_community_comments (post_id, user_id, body) VALUES ($1,$2,$3) RETURNING *`,
    [pid, user.id, commentBody]
  );
  await pool.query(`UPDATE shoes_community_posts SET comment_count = comment_count + 1 WHERE id = $1`, [pid]);
  if (post.rows[0].user_id !== user.id) {
    await publishToUser(post.rows[0].user_id, {
      action: "created",
      notification: {
        id: `community-comment-${rows[0].id}`,
        category: "community",
        icon: "bell",
        title: "New comment",
        body: commentBody.slice(0, 120),
        meta: { postId: String(postId) },
        read: false,
        createdAt: new Date().toISOString(),
      },
    });
  }
  const prof = await ensureProfile(user);
  return {
    id: String(rows[0].id),
    body: rows[0].body,
    createdAt: new Date(rows[0].created_at).toISOString(),
    author: { handle: prof.handle, displayName: prof.displayName, avatarUrl: prof.avatarUrl },
  };
}

async function listComments(postId) {
  const { rows } = await pool.query(
    `SELECT c.*, pr.handle, pr.display_name, pr.avatar_url
     FROM shoes_community_comments c
     JOIN shoes_community_profiles pr ON pr.user_id = c.user_id
     WHERE c.post_id = $1 ORDER BY c.created_at ASC LIMIT 100`,
    [Number(postId)]
  );
  return rows.map((r) => ({
    id: String(r.id),
    body: r.body,
    createdAt: new Date(r.created_at).toISOString(),
    author: { handle: r.handle, displayName: r.display_name, avatarUrl: r.avatar_url },
  }));
}

async function toggleBookmark(user, postId) {
  const pid = Number(postId);
  let bookmarked = false;
  await transaction(pool, async (db) => {
    const del = await db.query(`DELETE FROM shoes_community_bookmarks WHERE user_id = $1 AND post_id = $2`, [user.id, pid]);
    if (del.rowCount) {
      await db.query(`UPDATE shoes_community_posts SET bookmark_count = GREATEST(0, bookmark_count - 1) WHERE id = $1`, [pid]);
    } else {
      await db.query(`INSERT INTO shoes_community_bookmarks (user_id, post_id) VALUES ($1,$2)`, [user.id, pid]);
      await db.query(`UPDATE shoes_community_posts SET bookmark_count = bookmark_count + 1 WHERE id = $1`, [pid]);
      bookmarked = true;
    }
  });
  return { bookmarked, postId: String(postId) };
}

async function toggleFollow(follower, handle) {
  const { rows } = await pool.query(`SELECT user_id FROM shoes_community_profiles WHERE lower(handle) = lower($1)`, [
    handle,
  ]);
  const target = rows[0]?.user_id;
  if (!target) throw new CommerceError("Profile not found", 404);
  if (target === follower.id) throw new CommerceError("Cannot follow yourself");
  let following = false;
  await transaction(pool, async (db) => {
    const del = await db.query(`DELETE FROM shoes_community_follows WHERE follower_id = $1 AND following_id = $2`, [
      follower.id,
      target,
    ]);
    if (del.rowCount) {
      await db.query(`UPDATE shoes_community_profiles SET follower_count = GREATEST(0, follower_count - 1) WHERE user_id = $1`, [
        target,
      ]);
      await db.query(
        `UPDATE shoes_community_profiles SET following_count = GREATEST(0, following_count - 1) WHERE user_id = $1`,
        [follower.id]
      );
    } else {
      await db.query(`INSERT INTO shoes_community_follows (follower_id, following_id) VALUES ($1,$2)`, [follower.id, target]);
      await db.query(`UPDATE shoes_community_profiles SET follower_count = follower_count + 1 WHERE user_id = $1`, [target]);
      await db.query(`UPDATE shoes_community_profiles SET following_count = following_count + 1 WHERE user_id = $1`, [
        follower.id,
      ]);
      following = true;
    }
  });
  if (following) {
    await publishToUser(target, {
      action: "created",
      notification: {
        id: `community-follow-${follower.id}`,
        category: "community",
        icon: "spark",
        title: "New follower",
        body: "Someone started following you on SHOES Community.",
        read: false,
        createdAt: new Date().toISOString(),
      },
    });
  }
  return { following, handle };
}

async function reportPost(user, postId, body) {
  const reason = text(body.reason, 200, "reason");
  await pool.query(
    `INSERT INTO shoes_community_reports (post_id, reporter_id, reason, details)
     VALUES ($1,$2,$3,$4)`,
    [Number(postId), user.id, reason, body.details ? text(body.details, 500, "details") : null]
  );
  await audit.recordAction({
    actorUserId: user.id,
    action: "community.report",
    entityType: "post",
    entityId: String(postId),
    severity: "warn",
    meta: { reason },
  });
  return { reported: true };
}

async function adminModerate(admin, postId, body) {
  const status = body.status === "removed" ? "removed" : body.status === "hidden" ? "hidden" : "visible";
  await pool.query(
    `UPDATE shoes_community_posts SET moderation_status = $2, updated_at = NOW() WHERE id = $1`,
    [Number(postId), status]
  );
  await audit.recordAction({
    actorUserId: admin.id,
    actorRole: "admin",
    action: "community.moderate",
    entityType: "post",
    entityId: String(postId),
    meta: { status },
  });
  return { postId: String(postId), status };
}

async function adminReports() {
  const { rows } = await pool.query(
    `SELECT r.*, p.caption, pr.handle
     FROM shoes_community_reports r
     JOIN shoes_community_posts p ON p.id = r.post_id
     JOIN shoes_community_profiles pr ON pr.user_id = p.user_id
     WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 100`
  );
  return rows;
}

module.exports = {
  tablesReady,
  ensureProfile,
  getProfileByHandle,
  updateProfile,
  feed,
  trending,
  searchPosts,
  createPost,
  toggleLike,
  toggleBookmark,
  toggleFollow,
  addComment,
  listComments,
  reportPost,
  adminModerate,
  adminReports,
  normalizeHandle,
};