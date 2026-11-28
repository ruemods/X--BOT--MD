const express = require("express");
const { requireAuth } = require("../middleware/authentication");
const { checkUpdates, getCachedUpdateState, applyUpdates } = require("../services/updateManager");
const { getPlatformSummary } = require("../services/platformDetector");

function createUpdatesRouter() {
  const router = express.Router();

  router.use(requireAuth);

  router.get("/", async (req, res) => {
    try {
      if (req.query.refresh === "1") {
        await checkUpdates();
      }
      res.json({
        ok: true,
        update: getCachedUpdateState(),
        platform: getPlatformSummary(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || "Failed to inspect updates." });
    }
  });

  router.post("/check", async (req, res) => {
    try {
      const checked = await checkUpdates();
      res.json({
        ok: true,
        update: getCachedUpdateState(),
        checkResult: checked,
        platform: getPlatformSummary(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || "Failed to check for updates." });
    }
  });

  router.post("/apply", async (req, res) => {
    try {
      const outcome = await applyUpdates();
      res.json({
        ok: Boolean(outcome.ok),
        outcome,
        update: getCachedUpdateState(),
        platform: getPlatformSummary(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || "Failed to apply update." });
    }
  });

  return router;
}

module.exports = createUpdatesRouter;
