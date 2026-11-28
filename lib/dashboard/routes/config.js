const express = require("express");
const { requireAuth } = require("../middleware/authentication");
const {
  getConfigSnapshot,
  revealSecretValue,
  updateConfig,
  removeConfigVariable,
} = require("../services/configManager");
const { getPlatformSummary } = require("../services/platformDetector");

function createConfigRouter() {
  const router = express.Router();

  router.use(requireAuth);

  router.get("/", (req, res) => {
    const snapshot = getConfigSnapshot();
    const platform = getPlatformSummary();
    res.json({
      ok: true,
      ...snapshot,
      platform,
    });
  });

  router.post("/reveal", (req, res) => {
    const { key } = req.body || {};
    if (!key) {
      return res.status(400).json({ ok: false, error: "Key is required." });
    }
    const result = revealSecretValue(key);
    if (!result.ok) {
      return res.status(400).json(result);
    }
    res.json(result);
  });

  router.put("/", async (req, res) => {
    try {
      const { updates, syncProvider } = req.body || {};
      const payload = updates && typeof updates === "object" ? updates : req.body;
      const result = await updateConfig(payload, { syncProvider: Boolean(syncProvider) });
      if (!result.ok) {
        return res.status(result.status || 400).json(result);
      }
      res.json({
        ...result,
        snapshot: getConfigSnapshot(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || "Failed to update configuration." });
    }
  });

  router.delete("/:key", async (req, res) => {
    try {
      const syncProvider = req.query.syncProvider === "true";
      const result = await removeConfigVariable(req.params.key, { syncProvider });
      if (!result.ok) {
        return res.status(result.status || 400).json(result);
      }
      res.json({
        ...result,
        snapshot: getConfigSnapshot(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || "Failed to delete variable." });
    }
  });

  return router;
}

module.exports = createConfigRouter;
