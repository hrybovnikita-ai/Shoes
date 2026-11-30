export const PRIMARY_NAV = [
  { label: "Home", to: "/" },
  { label: "Shop", to: "/shop" },
  { label: "Categories", to: "/categories" },
  { label: "Community", to: "/community" },
  { label: "Drops", to: "/drops" },
  { label: "Swap", to: "/swap" },
  { label: "About", to: "/about" },
];

export function navItemActive(pathname, to) {
  if (to === "/") return pathname === "/";
  return pathname === to || pathname.startsWith(`${to}/`);
}