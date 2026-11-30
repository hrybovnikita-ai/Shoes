"use strict";

const { pool } = require("../db");
const { CommerceError } = require("../commerce/common");

let ready = null;

async function tableReady() {
  if (ready !== null) return ready;
  const { rows } = await pool.query("SELECT to_regclass('public.shoes_user_blocks') AS t");
  ready = Boolean(rows[0]?.t);
  return ready;
}

async function isBlockedEitherWay(userIdA, userIdB) {
  if (!userIdA || !userIdB || userIdA === userIdB) return false;
  if (!(await tableReady())) return false;
  const { rows } = await pool.query(
    `SELECT 1 FROM shoes_user_blocks
     WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1`,
    [userIdA, userIdB]
  );
  return rows.length > 0;
}

async function assertCanInteract(actorId, targetUserId) {
  if (await isBlockedEitherWay(actorId, targetUserId)) {
    throw new CommerceError("Interaction blocked by safety settings", 403);
  }
}

module.exports = { tableReady, isBlockedEitherWay, assertCanInteract };