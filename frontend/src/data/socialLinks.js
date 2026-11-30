import { SiFacebook, SiInstagram, SiTiktok, SiYoutube } from "react-icons/si";

const DEFINITIONS = [
  {
    id: "instagram",
    label: "Follow SHOES on Instagram",
    Icon: SiInstagram,
    envKey: "VITE_SOCIAL_INSTAGRAM",
  },
  {
    id: "youtube",
    label: "Follow SHOES on YouTube",
    Icon: SiYoutube,
    envKey: "VITE_SOCIAL_YOUTUBE",
  },
  {
    id: "facebook",
    label: "Follow SHOES on Facebook",
    Icon: SiFacebook,
    envKey: "VITE_SOCIAL_FACEBOOK",
  },
  {
    id: "tiktok",
    label: "Follow SHOES on TikTok",
    Icon: SiTiktok,
    envKey: "VITE_SOCIAL_TIKTOK",
  },
];

export function normalizeSocialUrl(raw) {
  if (typeof raw !== "string") return "";
  const value = raw.trim();
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return url.href;
  } catch {
    return "";
  }
}

/** All four networks — href is empty when not configured (no invented profile URLs). */
export function getSocialLinks() {
  return DEFINITIONS.map(({ id, label, Icon, envKey }) => ({
    id,
    label,
    Icon,
    href: normalizeSocialUrl(import.meta.env?.[envKey]),
  }));
}

/** @deprecated Use getSocialLinks — kept for backwards compatibility in tests. */
export function getConfiguredSocialLinks() {
  return getSocialLinks().filter((item) => item.href);
}