"use strict";

const router = require("express").Router();
const { rateLimit } = require("../lib/rateLimit");
const { getDailyRotation } = require("./service");

const read = rateLimit({ name: "daily-rotation", windowMs: 60_000, max: 120 });

router.get("/catalog/daily-rotation", read, async (req, res, next) => {
  try {
    const data = await getDailyRotation();
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;