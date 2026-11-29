"use strict";

const jobs = require("./service");
const log = require("../lib/logger");

async function platformCron(req, res) {
  const secret = process.env.SHOES_CRON_SECRET;
  const auth = req.get("authorization") || "";
  if (!secret || auth !== `Bearer ${secret}`) {
    return res.status(401).json({ success: false, message: "Unauthorized cron" });
  }
  try {
    const result = await jobs.tick();
    log.info("cron.platform_tick", { events: result.events?.processed, jobs: result.jobs?.processed });
    return res.json({ success: true, ...result });
  } catch (err) {
    log.error("cron.platform_failed", { error: err?.message });
    return res.status(500).json({ success: false, message: "Cron tick failed" });
  }
}

module.exports = { platformCron };