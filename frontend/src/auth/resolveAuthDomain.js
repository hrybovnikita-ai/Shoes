/**
 * Same-origin authDomain on deployed hosts (Firebase Option 3 for Vercel).
 * @see https://firebase.google.com/docs/auth/web/redirect-best-practices
 */
export function resolveAuthDomain({
  hostname = "",
  envAuthDomain = "",
  handlerHost = "",
  emulatorHost = "",
} = {}) {
  if (emulatorHost) return envAuthDomain || handlerHost || "localhost";
  const host = String(hostname || "");
  if (!host || host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost")) {
    return envAuthDomain || handlerHost;
  }
  return host;
}

export function firebaseHandlerHost(projectId = "", override = "") {
  if (override) return override;
  return projectId ? `${projectId}.firebaseapp.com` : "";
}
