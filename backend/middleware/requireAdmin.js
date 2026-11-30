"use strict";

const { requireAuth } = require("../firebaseAdmin");
const bruteForce = require("../security/bruteForce");

function checkAdminRole(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      error: "Authentication required",
    });
  }

  if (req.user.role !== "admin") {
    void bruteForce.recordAttempt(`admin:${req.user.id || req.identity?.email || "unknown"}`, req, false);
    return res.status(403).json({
      success: false,
      error: "Administrator access required",
    });
  }

  void bruteForce.recordAttempt(`admin:${req.user.id}`, req, true);

  req.adminUser = {
    id: String(req.user.id),
    email: req.user.email || null,
    role: "admin",
  };

  return next();
}


module.exports = [requireAuth, checkAdminRole];
