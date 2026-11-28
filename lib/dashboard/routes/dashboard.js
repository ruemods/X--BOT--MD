const express = require("express");
const path = require("path");
const { securityHeaders, createRateLimiter, csrfProtection } = require("../middleware/security");
const { attachAuthSession } = require("../middleware/authentication");
const healthHandler = require("./health");
const createStatusRouter = require("./status");
const createAuthRouter = require("./auth");
const createConfigRouter = require("./config");
const createUpdatesRouter = require("./updates");
const createLogsRouter = require("./logs");
const createCronJobsRouter = require("./cronJobs");

function createDashboardRouter(runtimeState = {}) {
  const router = express.Router();
  const publicDir = path.join(__dirname, "../public");

  // Lightweight /health endpoint bypasses dashboard SPA, rate limits, auth & DB queries
  router.get("/health", healthHandler);

  const apiRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 120,
    message: "API rate limit exceeded. Please slow down.",
  });

  router.use(securityHeaders);
  router.use(express.json({ limit: "256kb" }));

  // Public homepage serves the dashboard SPA (never stale-cache index.html)
  router.get("/", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.sendFile(path.join(publicDir, "index.html"));
  });

  // Static dashboard frontend assets (revalidate immediately so updates never break cached UI)
  router.use("/dashboard-assets", express.static(publicDir, { maxAge: 0, etag: true }));

  // Attach session & apply rate limiting + CSRF protection across /api
  router.use("/api", apiRateLimiter);
  router.use("/api", attachAuthSession);
  router.use("/api", csrfProtection);

  router.use("/api", createStatusRouter(runtimeState));
  router.use("/api/auth", createAuthRouter());
  router.use("/api/config", createConfigRouter());
  router.use("/api/updates", createUpdatesRouter());
  router.use("/api/logs", createLogsRouter());
  router.use("/api/cron-jobs", createCronJobsRouter());

  // Safe JSON 404 for unmatched /api routes
  router.use("/api", (req, res) => {
    res.status(404).json({ ok: false, error: "API endpoint not found." });
  });

  return router;
}

module.exports = createDashboardRouter;
