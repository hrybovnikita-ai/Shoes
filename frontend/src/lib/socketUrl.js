/** Socket.IO origin: prod explicit URL, dev uses same host as the Vite app (proxy to :5000). */
export function socketUrl() {
  if (import.meta.env.VITE_SOCKET_URL) {
    return import.meta.env.VITE_SOCKET_URL;
  }
  const fromApi = import.meta.env.VITE_API_URL?.replace(/\/api\/?$/, "");
  if (fromApi && !fromApi.startsWith("/")) {
    return fromApi;
  }
  if (import.meta.env.DEV && typeof window !== "undefined") {
    return window.location.origin;
  }
  if (import.meta.env.DEV) {
    return "http://127.0.0.1:5000";
  }
  return typeof window !== "undefined" ? window.location.origin : "";
}