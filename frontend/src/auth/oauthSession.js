/** Persist intended post-OAuth destination across full-page Google redirects. */
export const OAUTH_REDIRECT_KEY = "shoes.oauth.redirect";
export const OAUTH_PENDING_KEY = "shoes.oauth.pending";

export function rememberOAuthRedirect(destination = "/account") {
  try {
    const path =
      typeof destination === "string" &&
      destination.startsWith("/") &&
      !destination.startsWith("//") &&
      !/^\/(login|register)/.test(destination)
        ? destination
        : "/account";
    sessionStorage.setItem(OAUTH_REDIRECT_KEY, path);
    sessionStorage.setItem(OAUTH_PENDING_KEY, "1");
  } catch {
    /* private mode */
  }
}

export function takeOAuthRedirect() {
  try {
    const path = sessionStorage.getItem(OAUTH_REDIRECT_KEY) || "/account";
    sessionStorage.removeItem(OAUTH_REDIRECT_KEY);
    sessionStorage.removeItem(OAUTH_PENDING_KEY);
    return path;
  } catch {
    return "/account";
  }
}

export function clearOAuthPending() {
  try {
    sessionStorage.removeItem(OAUTH_PENDING_KEY);
    sessionStorage.removeItem(OAUTH_REDIRECT_KEY);
  } catch {
    /* ignore */
  }
}

export function hasOAuthPending() {
  try {
    return sessionStorage.getItem(OAUTH_PENDING_KEY) === "1";
  } catch {
    return false;
  }
}
