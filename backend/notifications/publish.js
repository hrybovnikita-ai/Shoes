"use strict";

const CHANNEL = "shoes:notifications";
let ioRef = null;

function setIo(io) {
  ioRef = io;
}

async function publishToUser(userId, payload) {
  const message = JSON.stringify({
    userId: String(userId),
    at: new Date().toISOString(),
    ...payload,
  });
  try {
    const { redis } = require("../commerce/redis");
    const client = redis();
    if (client?.status === "ready") await client.publish(CHANNEL, message);
  } catch {
    /* Redis optional */
  }
  if (ioRef) {
    ioRef.to(`notifications:${userId}`).emit("notification:update", payload);
  }
}

module.exports = { CHANNEL, setIo, publishToUser };