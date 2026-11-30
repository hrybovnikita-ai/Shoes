export const OPEN_SUPPORT_EVENT = "shoes:open-support";

export function openLiveSupport() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_SUPPORT_EVENT));
}
