const express = require("express");
const { requireAuth } = require("../middleware/authentication");
const keepalive = require("../../keepalive");

function createCronJobsRouter() {
  const router = express.Router();

  router.use(requireAuth);

  router.get("/", async (req, res) => {
    try {
      const configured = keepalive.isKeepAliveConfigured();
      const jobs = await keepalive.getJobs();

      res.json({
        ok: true,
        jobs,
        scheduler: {
          active: true,
          configured,
          mode: "centralized-api",
          note: "Scheduled health pings are managed exclusively by the centralized Keep-Alive service.",
        },
        serverTime: Date.now(),
      });
    } catch (err) {
      console.error("[CronJobs] Failed to load centralized jobs:", err?.message || err);
      res.status(err?.statusCode || 502).json({
        ok: false,
        error: err?.message || "Failed to load cron jobs from Keep-Alive service.",
        scheduler: {
          active: false,
          configured: keepalive.isKeepAliveConfigured(),
          mode: "centralized-api",
          note: err?.message || "Centralized Keep-Alive service is unavailable.",
        },
      });
    }
  });

  router.post("/", async (req, res) => {
    try {
      const { url, intervalMinutes = 1 } = req.body || {};
      const job = await keepalive.addJob(url, intervalMinutes);
      res.status(201).json({
        ok: true,
        job,
        message: `Registered keep-alive job for ${job.url}`,
      });
    } catch (err) {
      res.status(err?.statusCode || 400).json({
        ok: false,
        error: err?.message || "Failed to register keep-alive job.",
      });
    }
  });

  router.patch("/:id", async (req, res) => {
    try {
      const { enabled, intervalMinutes } = req.body || {};
      const updates = {};
      if (enabled !== undefined) updates.enabled = enabled;
      if (intervalMinutes !== undefined) updates.intervalMinutes = intervalMinutes;

      const job = await keepalive.updateJob(req.params.id, updates);
      res.json({
        ok: true,
        job,
      });
    } catch (err) {
      res.status(err?.statusCode || 400).json({
        ok: false,
        error: err?.message || "Failed to update keep-alive job.",
      });
    }
  });

  router.delete("/:id", async (req, res) => {
    try {
      await keepalive.deleteJob(req.params.id);
      res.json({
        ok: true,
        deleted: true,
      });
    } catch (err) {
      res.status(err?.statusCode || 400).json({
        ok: false,
        error: err?.message || "Failed to delete keep-alive job.",
      });
    }
  });

  router.get("/:id/history", async (req, res) => {
    try {
      const id = keepalive.validateJobId(req.params.id);
      const history = await keepalive.getJobHistory(id);
      res.json({
        ok: true,
        id,
        history,
      });
    } catch (err) {
      res.status(err?.statusCode || 400).json({
        ok: false,
        error: err?.message || "Failed to retrieve job execution history.",
      });
    }
  });

  return router;
}

module.exports = createCronJobsRouter;
