import { getAnalyticsSession } from "./lib/analyticsSession";
import { searchHeaders } from "./lib/searchDevice";

const API_URL = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

// ========================================
// AUTHENTICATION
// ========================================

function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function csrfHeader() {
  if (typeof document === "undefined") return {};
  const match = document.cookie.match(/(?:^|; )shoes_csrf=([^;]+)/);
  return match ? { "x-shoes-csrf": decodeURIComponent(match[1]) } : {};
}

// ========================================
// UNIVERSAL API REQUEST
// ========================================

// Supports Firebase and Clerk tokens.
async function request(path, { token, headers, signal, ...options } = {}) {
  let response;

  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      signal,
      headers: {
        Accept: "application/json",
        ...searchHeaders(),
        "x-shoes-session": getAnalyticsSession(),
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...authHeaders(token),
        ...csrfHeader(),
        ...headers,
      },
    });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw err;
    }

    throw new ApiError(
      "Cannot reach the SHOES server. Check your connection and try again.",
      0,
    );
  }

  let data;

  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const fallback =
      response.status === 401
        ? "Please sign in again."
        : response.status === 403
          ? "You do not have permission to access this resource."
          : response.status === 429
            ? "Too many requests. Please wait a moment."
            : response.status === 404
              ? "Not found."
              : response.status === 502 || response.status === 503
                ? "The SHOES API is temporarily unavailable. Start the backend on port 5000, then try again."
                : `Request failed (${response.status})`;

    throw new ApiError(
      data?.message || data?.error || fallback,
      response.status,
      data,
    );
  }

  return data ?? {};
}

// ========================================
// PDF DOWNLOAD
// ========================================

async function download(path, { token, receiptToken } = {}) {
  let response;

  try {
    response = await fetch(`${API_URL}${path}`, {
      headers: {
        ...authHeaders(token),
        ...(receiptToken ? { "x-receipt-token": receiptToken } : {}),
      },
    });
  } catch {
    throw new ApiError("Cannot reach the SHOES server.", 0);
  }

  if (!response.ok) {
    let message = "Failed to download the PDF receipt";

    try {
      const data = await response.json();

      message = data?.message || data?.error || message;
    } catch {
      // Non-JSON response.
    }

    throw new ApiError(message, response.status);
  }

  return response.blob();
}

// ========================================
// UTILITIES
// ========================================

const json = (body) => JSON.stringify(body);
const enc = encodeURIComponent;

// ========================================
// SHOES API
// ========================================

export const shoesAPI = {
  search: (params, opts) => request(`/search?${new URLSearchParams(params)}`, opts),
  searchSuggest: (params, opts) => request(`/search/suggest?${new URLSearchParams(params)}`, opts),
  searchInsights: (opts) => request("/search/insights", opts),
  recordSearch: (q, opts = {}) =>
    request("/search/events", { method: "POST", body: json({ q }), ...opts }),
  getReturns: (token) => request("/me/returns", { token }),
  getReturn: (id, token) => request(`/me/returns/${enc(id)}`, { token }),
  returnEligibility: (orderId, token) => request(`/me/orders/${enc(orderId)}/return-eligibility`, { token }),
  createReturn: (body, token) => request("/me/returns", { method: "POST", body: json(body), token }),
  cancelReturn: (id, token) => request(`/me/returns/${enc(id)}/cancel`, { method: "POST", token }),
  adminReturns: (token) => request("/admin/returns", { token }),
  adminReturnAction: (id, body, token) =>
    request(`/admin/returns/${enc(id)}`, { method: "PATCH", body: json(body), token }),
  communityFeed: (params = {}, token) =>
    request(`/community/feed?${new URLSearchParams(params)}`, { token }),
  communityTrending: (limit = 12, token) =>
    request(`/community/trending?${new URLSearchParams({ limit: String(limit) })}`, { token }),
  communitySearch: (q, token) =>
    request(`/community/search?${new URLSearchParams({ q })}`, { token }),
  communityProfile: (handle, token) => request(`/community/profiles/${enc(handle)}`, { token }),
  communityComments: (postId) => request(`/community/posts/${enc(postId)}/comments`),
  communityMyProfile: (token) => request("/me/community/profile", { token }),
  updateCommunityProfile: (body, token) =>
    request("/me/community/profile", { method: "PUT", body: json(body), token }),
  createCommunityPost: (body, token) =>
    request("/community/posts", { method: "POST", body: json(body), token }),
  toggleCommunityLike: (postId, token) =>
    request(`/community/posts/${enc(postId)}/like`, { method: "POST", token }),
  toggleCommunityBookmark: (postId, token) =>
    request(`/community/posts/${enc(postId)}/bookmark`, { method: "POST", token }),
  addCommunityComment: (postId, body, token) =>
    request(`/community/posts/${enc(postId)}/comments`, { method: "POST", body: json(body), token }),
  toggleCommunityFollow: (handle, token) =>
    request(`/community/profiles/${enc(handle)}/follow`, { method: "POST", token }),
  reportCommunityPost: (postId, body, token) =>
    request(`/community/posts/${enc(postId)}/report`, { method: "POST", body: json(body), token }),
  adminCommunityReports: (token) => request("/admin/community/reports", { token }),
  adminModerateCommunityPost: (postId, body, token) =>
    request(`/admin/community/posts/${enc(postId)}`, { method: "PATCH", body: json(body), token }),
  swapListings: (params = {}, token) => request(`/swap/listings?${new URLSearchParams(params)}`, { token }),
  mySwapListings: (token) => request("/me/swap/listings", { token }),
  mySwapOffers: (token) => request("/me/swap/offers", { token }),
  createSwapListing: (body, token) => request("/me/swap/listings", { method: "POST", body: json(body), token }),
  cancelSwapListing: (id, token) => request(`/me/swap/listings/${enc(id)}/cancel`, { method: "POST", token }),
  createSwapOffer: (listingId, body, token) =>
    request(`/me/swap/listings/${enc(listingId)}/offers`, { method: "POST", body: json(body), token }),
  decideSwapOffer: (id, body, token) =>
    request(`/me/swap/offers/${enc(id)}`, { method: "PATCH", body: json(body), token }),
  dropsCalendar: (params = {}, token) => request(`/drops?${new URLSearchParams(params)}`, { token }),
  getDrop: (slugOrId, token) => request(`/drops/${enc(slugOrId)}`, { token }),
  myDropWaitlist: (token) => request("/me/drops/waitlist", { token }),
  joinDropWaitlist: (id, token) => request(`/me/drops/${enc(id)}/waitlist`, { method: "POST", token }),
  leaveDropWaitlist: (id, token) => request(`/me/drops/${enc(id)}/waitlist`, { method: "DELETE", token }),
  adminUpsertDrop: (body, token) =>
    body.id
      ? request(`/admin/drops/${enc(body.id)}`, { method: "PUT", body: json(body), token })
      : request("/admin/drops", { method: "POST", body: json(body), token }),
  safetyPolicy: () => request("/safety/policy"),
  mySafetyReports: (token) => request("/me/safety/reports", { token }),
  createSafetyReport: (body, token) => request("/me/safety/reports", { method: "POST", body: json(body), token }),
  appealSafetyReport: (id, body, token) =>
    request(`/me/safety/reports/${enc(id)}/appeal`, { method: "POST", body: json(body), token }),
  myBlocks: (token) => request("/me/safety/blocks", { token }),
  blockUser: (userId, token) => request(`/me/safety/blocks/${enc(userId)}`, { method: "POST", token }),
  unblockUser: (userId, token) => request(`/me/safety/blocks/${enc(userId)}`, { method: "DELETE", token }),
  adminSafetyReports: (token) => request("/admin/safety/reports", { token }),
  adminResolveSafetyReport: (id, body, token) =>
    request(`/admin/safety/reports/${enc(id)}`, { method: "PATCH", body: json(body), token }),
  inventory: (id, opts) => request(`/products/${enc(id)}/inventory`, opts),
  sizeGuide: (brand) => request(`/size-guide?${new URLSearchParams({brand})}`),
  getSizes: (token) => request('/me/sizes', {token}),
  saveSize: (body, token) => request('/me/sizes', {method:'PUT', body:json(body), token}),
  prices: (id, opts) => request(`/products/${enc(id)}/prices`, opts),
  priceAlerts: (token) => request('/me/price-alerts', {token}),
  watchPrice: (id,targetPrice,token) => request(`/me/price-alerts/${enc(id)}`, {method:'PUT',body:json({targetPrice}),token}),
  unwatchPrice: (id,token) => request(`/me/price-alerts/${enc(id)}`, {method:'DELETE',token}),
  reserve: (key,items,token) => request('/reservations', {method:'POST',body:json({key,items}),token}),
  releaseReservation: (key,token) => request(`/reservations/${enc(key)}`, {method:'DELETE',token}),
  adminInventory: (token) => request('/admin/inventory',{token}),
  saveInventory: (id,body,token) => request(`/admin/inventory/${enc(id)}`,{method:'PUT',body:json(body),token}),
  setPrice: (id,body,token) => request(`/admin/products/${enc(id)}/price`,{method:'PUT',body:json(body),token}),
  saveChart: (brand,body,token) => request(`/admin/size-charts/${enc(brand)}`,{method:'PUT',body:json(body),token}),
  customizerProduct: (id, opts) => request(`/products/${enc(id)}/customizer`, opts),
  customizerQuote: (body, opts) => request('/customizer/quote', { method: 'POST', body: json(body), ...opts }),
  getDesigns: (token) => request('/me/designs', { token }),
  saveDesign: (body, token) => request('/me/designs', { method: 'POST', body: json(body), token }),
  updateDesign: (id, body, token) => request(`/me/designs/${enc(id)}`, { method: 'PUT', body: json(body), token }),
  deleteDesign: (id, token) => request(`/me/designs/${enc(id)}`, { method: 'DELETE', token }),
  getOrderTracking: (id, { token, receiptToken } = {}) =>
    request(`/orders/${enc(id)}/tracking`, {
      token,
      headers: receiptToken ? { 'x-receipt-token': receiptToken } : {},
    }),
  updateFulfillment: (id, body, token) =>
    request(`/admin/orders/${enc(id)}/fulfillment`, { method: 'PATCH', body: json(body), token }),
  sizeGuideRecommend: (brand, footCm) =>
    request(`/size-guide?${new URLSearchParams({ brand, footCm: String(footCm) })}`),
  supportStatus: () => request('/support/status'),
  supportOpenThread: (body, token) =>
    request('/support/threads', { method: 'POST', body: body ? json(body) : undefined, token }),
  supportCurrentThread: (token) => request('/support/threads/current', { token }),
  supportMessages: (id, { token, guestToken } = {}) =>
    request(`/support/threads/${enc(id)}/messages`, {
      token,
      headers: guestToken ? { 'x-support-token': guestToken } : {},
    }),
  supportSend: (id, body, { token, guestToken } = {}) =>
    request(`/support/threads/${enc(id)}/messages`, {
      method: 'POST',
      body: json({ ...body, guestToken: guestToken || body?.guestToken }),
      token,
      headers: guestToken ? { 'x-support-token': guestToken } : {},
    }),
  supportMarkRead: (id, { token, guestToken } = {}) =>
    request(`/support/threads/${enc(id)}/read`, {
      method: 'POST',
      token,
      headers: guestToken ? { 'x-support-token': guestToken } : {},
    }),
  supportSummary: (token) => request('/me/support/summary', { token }),
  adminSupportSummary: (token) => request('/admin/support/summary', { token }),
  adminSupportThreads: (token, status = 'open') =>
    request(`/admin/support/threads?${new URLSearchParams({ status })}`, { token }),
  adminSupportMessages: (id, token) => request(`/admin/support/threads/${enc(id)}/messages`, { token }),
  adminSupportSend: (id, body, token) =>
    request(`/admin/support/threads/${enc(id)}/messages`, { method: 'POST', body: json(body), token }),
  adminSupportRead: (id, token) =>
    request(`/admin/support/threads/${enc(id)}/read`, { method: 'POST', token }),
  adminSupportPresence: (online, token) =>
    request('/admin/support/presence', { method: 'PUT', body: json({ online }), token }),
  adminSupportClose: (id, token) =>
    request(`/admin/support/threads/${enc(id)}`, { method: 'PATCH', body: json({ status: 'closed' }), token }),
  // ========================================
  // GENERAL
  // ========================================

  getConfig: (opts) => request("/config", opts),

  getHealth: () => request("/health"),

  getStats: () => request("/stats"),

  // ========================================
  // ADMIN DASHBOARD
  // ========================================

  // Verify current administrator.
  getAdminMe: (token) =>
    request("/admin/me", {
      token,
    }),

  // Real PostgreSQL statistics.
  getAdminStats: (token) =>
    request("/admin/stats", {
      token,
    }),

  // Get orders.
  getAdminOrders: (token, opts = {}) =>
    request("/admin/orders", {
      ...opts,
      token,
    }),

  // Get users.
  getAdminUsers: (token, opts = {}) =>
    request("/admin/users", {
      ...opts,
      token,
    }),

  // Check Admin API health.
  getAdminHealth: (token) =>
    request("/admin/health", {
      token,
    }),

  // ========================================
  // PRODUCTS
  // ========================================

  getDailyRotation: (opts) => request("/catalog/daily-rotation", opts),

  getProducts: (opts) => request("/products", opts),

  getProduct: (id, opts) => request(`/products/${enc(id)}`, opts),

  getRelated: (id, opts) => request(`/products/${enc(id)}/related`, opts),

  getReviews: (id, opts) => request(`/products/${enc(id)}/reviews`, opts),

  createReview: (id, review, token) =>
    request(`/products/${enc(id)}/reviews`, {
      method: "POST",
      body: json(review),
      token,
    }),

  // ========================================
  // SHOPPING CART
  // ========================================

  quote: (items, promoCode, opts = {}) => {
    const { giftCardCode, ...rest } = opts;
    return request("/cart/quote", {
      method: "POST",
      body: json({
        items,
        promoCode,
        ...(giftCardCode ? { giftCardCode } : {}),
      }),
      ...rest,
    });
  },

  trackAnalytics: (event) => {
    try {
      return Promise.resolve(
        request("/events/analytics", { method: "POST", body: json(event) }),
      ).catch(() => ({ success: false, recorded: false }));
    } catch {
      return Promise.resolve({ success: false, recorded: false });
    }
  },
  getSalesAnalytics: (filters,token,opts={}) => request(`/admin/analytics?${new URLSearchParams(filters)}`,{token,...opts}),
  exportSalesAnalytics: async (filters,token) => {
    const response = await fetch(`${API_URL}/admin/analytics/export?${new URLSearchParams(filters)}`,{headers:authHeaders(token)});
    if (!response.ok) throw new ApiError('Could not export analytics',response.status);
    return response.blob();
  },
  getTrendingProducts: (opts={}) => request(`/recommendations/trending?limit=${opts.limit || 8}`,opts),

  recordProductView: (productId, token, opts) =>
    request("/events/product-view", {
      method: "POST",
      body: json({ productId }),
      token,
      ...opts,
    }),

  getRecommendationsForYou: (opts = {}) =>
    request(`/recommendations/for-you?limit=${opts.limit || 12}`, opts),

  getSimilarProducts: (productId, opts = {}) =>
    request(`/recommendations/similar/${enc(productId)}?limit=${opts.limit || 8}`, opts),

  getGiftCards: (token) => request("/me/gift-cards", { token }),

  purchaseGiftCard: (amountCents, token, extra = {}) =>
    request("/me/gift-cards/purchase", {
      method: "POST",
      body: json({ amountCents, ...extra }),
      token,
    }),

  lookupGiftCard: (code, token) =>
    request("/me/gift-cards/lookup", {
      method: "POST",
      body: json({ code }),
      token,
    }),

  getNotifications: (token, params = {}) => {
    const qs = new URLSearchParams();
    if (params.limit) qs.set("limit", String(params.limit));
    if (params.category) qs.set("category", params.category);
    if (params.unread) qs.set("unread", "1");
    if (params.since) qs.set("since", params.since);
    const q = qs.toString();
    return request(`/me/notifications${q ? `?${q}` : ""}`, { token });
  },

  getNotificationUnreadCount: (token) => request("/me/notifications/unread-count", { token }),

  markNotificationRead: (id, token) =>
    request(`/me/notifications/${enc(id)}/read`, { method: "PATCH", token }),

  markAllNotificationsRead: (token) =>
    request("/me/notifications/mark-all-read", { method: "POST", token }),

  deleteNotification: (id, token) =>
    request(`/me/notifications/${enc(id)}`, { method: "DELETE", token }),

  getNotificationPreferences: (token) => request("/me/notification-preferences", { token }),

  updateNotificationPreferences: (preferences, token) =>
    request("/me/notification-preferences", {
      method: "PUT",
      body: json({ preferences }),
      token,
    }),

  getDevices: (token) => request("/me/devices", { token }),

  revokeDevice: (deviceId, token) =>
    request(`/me/devices/${enc(deviceId)}/revoke`, { method: "POST", token }),

  getAdminWarehouse: (token) => request("/admin/warehouse/overview", { token }),

  patchWarehouseVariant: (variantId, body, token) =>
    request(`/admin/warehouse/variants/${enc(variantId)}`, {
      method: "PATCH",
      body: json(body),
      token,
    }),

  getAdminSecurity: (token) => request("/admin/security/overview", { token }),

  adminPlatformOverview: (token) => request("/admin/platform/overview", { token }),
  adminPlatformEvents: (token, params = {}) =>
    request(`/admin/platform/events/history?limit=${params.limit || 40}`, { token }),
  adminPlatformPromotions: (token) => request("/admin/platform/promotions", { token }),
  adminPlatformCache: (token) => request("/admin/platform/cache", { token }),
  adminPlatformJobs: (token) => request("/admin/platform/jobs", { token }),
  adminPlatformProcessEvents: (token, body) =>
    request("/admin/platform/events/process", { method: "POST", body: json(body), token }),
  adminPlatformJobTick: (token) => request("/admin/platform/jobs/tick", { method: "POST", token }),
  adminPlatformInvalidateCache: (token, scope = "all") =>
    request("/admin/platform/cache/invalidate", { method: "POST", body: json({ scope }), token }),

  adminSystemsMonitoring: (token) => request("/admin/systems/monitoring", { token }),
  adminFraudCases: (token, params = {}) =>
    request(`/admin/systems/fraud?${new URLSearchParams(params)}`, { token }),
  adminReviewFraud: (id, body, token) =>
    request(`/admin/systems/fraud/${enc(id)}`, { method: "PATCH", body: json(body), token }),
  adminAuditLog: (token, params = {}) =>
    request(`/admin/systems/audit?${new URLSearchParams(params)}`, { token }),
  adminAuditExport: async (token) => {
    const response = await fetch(`${API_URL}/admin/systems/audit/export`, { headers: authHeaders(token) });
    if (!response.ok) throw new ApiError("Could not export audit log", response.status);
    const blob = await response.blob();
    saveBlob(blob, "shoes-audit.csv");
    return { success: true };
  },
  adminBackups: (token) => request("/admin/systems/backups", { token }),
  adminRunBackup: (token) => request("/admin/systems/backups/run", { method: "POST", token }),
  adminVerifyBackup: (token) => request("/admin/systems/backups/verify", { method: "POST", token }),
  adminInvalidateCache: (token, scope = "all") =>
    request("/admin/systems/cache/invalidate", { method: "POST", body: json({ scope }), token }),

  getLoyalty: (token) => request("/me/loyalty", { token }),
  redeemLoyaltyPoints: (token, points) =>
    request("/me/loyalty/redeem", { method: "POST", body: json({ points }), token }),

  // ========================================
  // ORDERS
  // ========================================

  createOrder: (payload, token) =>
    request("/orders", {
      method: "POST",
      body: json(payload),
      token,
    }),

  getReceipt: (id, receiptToken, token) =>
    request(`/orders/${enc(id)}`, {
      token,
      headers: receiptToken ? { "x-receipt-token": receiptToken } : {},
    }),

  downloadReceipt: (id, { receiptToken, token } = {}) => {
    if (!id || (!receiptToken && !token)) {
      throw new ApiError("Order ID and receipt access are required", 400);
    }

    return download(`/orders/${enc(id)}/receipt`, {
      receiptToken,
      token,
    });
  },

  cancelOrder: (id, { receiptToken, token } = {}) =>
    request(`/orders/${enc(id)}/cancel`, {
      method: "PATCH",
      token,
      headers: receiptToken ? { "x-receipt-token": receiptToken } : {},
    }),

  // ========================================
  // USER ACCOUNT
  // ========================================

  getMe: (token) =>
    request("/me", {
      token,
    }),

  getMyOrders: (token, opts) =>
    request("/me/orders", {
      token,
      ...opts,
    }),

  // ========================================
  // FAVORITES
  // ========================================

  getFavorites: (token) =>
    request("/me/favorites", {
      token,
    }),

  mergeFavorites: (productIds, token) =>
    request("/me/favorites", {
      method: "PUT",
      body: json({
        productIds,
      }),
      token,
    }),

  addFavorite: (id, token) =>
    request(`/me/favorites/${enc(id)}`, {
      method: "POST",
      token,
    }),

  removeFavorite: (id, token) =>
    request(`/me/favorites/${enc(id)}`, {
      method: "DELETE",
      token,
    }),

  // ========================================
  // CART (account sync)
  // ========================================

  getCart: (token) =>
    request("/me/cart", {
      token,
    }),

  mergeCart: (items, token) =>
    request("/me/cart/merge", {
      method: "POST",
      body: json({
        items,
      }),
      token,
    }),

  putCart: (items, token) =>
    request("/me/cart", {
      method: "PUT",
      body: json({
        items,
      }),
      token,
    }),

  // ========================================
  // IDENTITY LINKING
  // ========================================

  linkIdentity: (otherToken, token) =>
    request("/me/link-identity", {
      method: "POST",
      body: json({
        token: otherToken,
      }),
      token,
    }),

  // ========================================
  // ORDER CLAIMS
  // ========================================

  requestOrderClaim: (orderId, token) =>
    request("/me/orders/claim/request", {
      method: "POST",
      body: json({
        orderId,
      }),
      token,
    }),

  confirmOrderClaim: (orderId, code, token) =>
    request("/me/orders/claim/confirm", {
      method: "POST",
      body: json({
        orderId,
        code,
      }),
      token,
    }),

  // ========================================
  // NEWSLETTER
  // ========================================

  subscribeNewsletter: (email) =>
    request("/newsletter", {
      method: "POST",
      body: json({
        email,
      }),
    }),
};

// ========================================
// FILE DOWNLOAD UTILITY
// ========================================

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");

  a.href = url;
  a.download = filename;

  document.body.appendChild(a);
  a.click();
  a.remove();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
