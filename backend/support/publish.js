"use strict";

const CHANNEL = "shoes:support";
let ioRef = null;

function setIo(io) {
  ioRef = io;
}

async function publishSupport(payload) {
  const message = JSON.stringify({ at: new Date().toISOString(), ...payload });
  try {
    const { redis } = require("../commerce/redis");
    const client = redis();
    if (client?.status === "ready") await client.publish(CHANNEL, message);
  } catch {
    /* Redis optional */
  }
  if (!ioRef) return;
  if (payload.threadId) {
    ioRef.to(`support:${payload.threadId}`).emit("support:update", payload);
  }
  if (payload.type === "presence" || payload.message || payload.status) {
    ioRef.to("support:admins").emit("support:update", payload);
  }
}

module.exports = { CHANNEL, setIo, publishSupport };