const express = require("express");
const os = require("os");
const mongoose = require("mongoose");
const config = require("../../../config");
const { requireAuth } = require("../middleware/authentication");
const { getPlatformSummary, detectPlatform } = require("../services/platformDetector");
const appClient = require("../../../plugins/pluginsCore/app");

function createStatusRouter(runtimeState = {}) {
  const router = express.Router();

  // Public status endpoint (preserves backward compatibility with legacy '/' JSON)
  router.get("/status", (req, res) => {
    const waConnected = Boolean(runtimeState.whatsappConnected);
    const startedAtIso = runtimeState.startedAt || new Date(Date.now() - process.uptime() * 1000).toISOString();
    res.json({
      status: waConnected ? "Active" : "Starting",
      bot: "X-BOT-MD",
      version: config.VERSION || "4.0.0",
      mode: config.WORK_TYPE || "public",
      uptime: Math.floor(process.uptime()),
      connected: waConnected,
      platform: detectPlatform(),
      startedAt: startedAtIso,
      startedAtMs: Date.parse(startedAtIso),
      serverTime: Date.now(),
      timestamp: Date.now(),
    });
  });

  // Protected detailed system metrics endpoint
  router.get("/system", requireAuth, (req, res) => {
    const mem = process.memoryUsage();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const cpus = os.cpus() || [];
    const loadAvg = os.loadavg ? os.loadavg() : [0, 0, 0];
    const cpuUsagePct =
      cpus.length > 0 ? Math.min(100, Math.round((loadAvg[0] / cpus.length) * 100)) : null;
    const startedAtIso = runtimeState.startedAt || new Date(Date.now() - process.uptime() * 1000).toISOString();

    res.json({
      ok: true,
      serverTime: Date.now(),
      bot: {
        name: "X-BOT-MD",
        version: config.VERSION || "4.0.0",
        mode: config.WORK_TYPE || "public",
        prefix: config.HANDLERS === "false" ? "(none)" : config.HANDLERS || ".",
        whatsappStatus: runtimeState.whatsappConnected ? "Online" : "Offline",
        whatsappUser: runtimeState.whatsappUser || null,
        uptimeSeconds: Math.floor(process.uptime()),
        startedAt: startedAtIso,
        startedAtMs: Date.parse(startedAtIso),
        lastRestartAt: startedAtIso,
        pluginsLoaded: runtimeState.pluginsCount || 0,
        databaseStatus: mongoose.connection?.readyState === 1 ? "connected" : "disconnected",
      },
      platform: getPlatformSummary(),
      system: {
        nodeVersion: process.version,
        osPlatform: os.platform(),
        osRelease: os.release(),
        osType: os.type(),
        arch: os.arch(),
        hostname: os.hostname(),
        cpuCount: cpus.length,
        cpuModel: cpus[0]?.model || "Unknown",
        loadAverage: loadAvg.map((v) => Number(v.toFixed(2))),
        cpuUsagePercent: cpuUsagePct,
        processMemory: {
          rss: mem.rss,
          heapTotal: mem.heapTotal,
          heapUsed: mem.heapUsed,
          external: mem.external,
        },
        systemMemory: {
          total: totalMem,
          free: freeMem,
          used: totalMem - freeMem,
        },
      },
    });
  });

  router.post("/system/restart", requireAuth, async (req, res) => {
    const client = new appClient();
    res.json({
      ok: true,
      message: "Bot restart initiated.",
      platform: client.platform,
    });
    setTimeout(() => {
      client.restartProcess().catch(() => process.exit(0));
    }, 300);
  });

  return router;
}

module.exports = createStatusRouter;
