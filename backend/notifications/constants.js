"use strict";

const CATEGORIES = ["order", "payment", "price", "arrival", "promo", "gift", "security"];

const DEFAULT_PREFS = Object.fromEntries(
  CATEGORIES.map((cat) => [
    cat,
    {
      inApp: true,
      email: cat === "arrival" || cat === "promo" ? false : true,
    },
  ])
);

const ICON_BY_CATEGORY = {
  order: "package",
  payment: "wallet",
  price: "tag",
  arrival: "spark",
  promo: "tag",
  gift: "gift",
  security: "shield",
};

module.exports = { CATEGORIES, DEFAULT_PREFS, ICON_BY_CATEGORY };