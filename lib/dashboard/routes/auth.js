const express = require("express");
const {
  isSetupRequired,
  setupOwnerPassword,
  changeOwnerPassword,
  authenticateOwner,
  signSessionToken,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
} = require("../middleware/authentication");
const { createRateLimiter } = require("../middleware/security");
const { isDbConnected } = require("../../database/dashboard");

function createAuthRouter() {
  const router = express.Router();

  const authRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: "Too many authentication attempts. Please wait 15 minutes.",
  });

  router.get("/status", async (req, res) => {
    const setupRequired = await isSetupRequired();
    res.json({
      ok: true,
      setupRequired,
      authenticated: Boolean(req.authSession),
      csrfToken: req.authSession?.csrfToken || null,
      dbConnected: isDbConnected(),
      envPasswordConfigured: Boolean(process.env.DASHBOARD_PASSWORD),
    });
  });

  router.post("/setup", authRateLimiter, async (req, res) => {
    try {
      const { password } = req.body || {};
      const { persisted } = await setupOwnerPassword(password);
      const session = signSessionToken();
      setSessionCookie(req, res, session.token);

      res.json({
        ok: true,
        authenticated: true,
        csrfToken: session.csrfToken,
        persisted,
        warning: persisted
          ? null
          : "MongoDB is not connected; owner password is stored in memory for this runtime only.",
      });
    } catch (err) {
      res.status(err.status || 400).json({ ok: false, error: err.message });
    }
  });

  router.post("/login", authRateLimiter, async (req, res) => {
    try {
      const setupRequired = await isSetupRequired();
      if (setupRequired) {
        return res.status(400).json({ ok: false, setupRequired: true, error: "Owner password not configured yet. Complete initial setup first." });
      }

      const { password } = req.body || {};
      const valid = await authenticateOwner(password);
      if (!valid) {
        return res.status(401).json({ ok: false, error: "Invalid dashboard password." });
      }

      const session = signSessionToken();
      setSessionCookie(req, res, session.token);

      res.json({
        ok: true,
        authenticated: true,
        csrfToken: session.csrfToken,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: "Authentication failed." });
    }
  });

  router.post("/logout", (req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true, authenticated: false });
  });

  router.post("/password", requireAuth, async (req, res) => {
    try {
      const { currentPassword, newPassword } = req.body || {};
      const { persisted } = await changeOwnerPassword(currentPassword, newPassword);
      const session = signSessionToken();
      setSessionCookie(req, res, session.token);
      res.json({
        ok: true,
        csrfToken: session.csrfToken,
        persisted,
        message: persisted
          ? "Owner password updated and persisted."
          : "Owner password updated in memory (MongoDB disconnected).",
      });
    } catch (err) {
      res.status(err.status || 400).json({ ok: false, error: err.message });
    }
  });

  return router;
}

module.exports = createAuthRouter;
