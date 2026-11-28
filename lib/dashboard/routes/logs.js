const express = require("express");
const { requireAuth } = require("../middleware/authentication");
const {
  getLogsHistory,
  clearLogs,
  addStreamSubscriber,
  removeStreamSubscriber,
} = require("../services/logManager");

function createLogsRouter() {
  const router = express.Router();

  router.use(requireAuth);

  router.get("/", async (req, res) => {
    try {
      const { level = "all", limit = "100", search = "", beforeSeq = "", afterSeq = "" } = req.query;
      const result = await getLogsHistory({
        level,
        limit,
        search,
        beforeSeq: beforeSeq ? Number(beforeSeq) : null,
        afterSeq: afterSeq ? Number(afterSeq) : null,
      });
      res.json({
        ok: true,
        count: result.entries.length,
        ...result,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || "Failed to load logs." });
    }
  });

  // Server-Sent Events (SSE) live log stream with Last-Event-ID recovery
  router.get("/stream", async (req, res) => {
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no"); // Prevent Koyeb/Render/Nginx proxy buffering
    if (typeof res.flushHeaders === "function") {
      res.flushHeaders();
    }

    const lastEventIdRaw = req.headers["last-event-id"] || req.query.lastEventId || "";
    const lastEventId = parseInt(String(lastEventIdRaw), 10);

    // Register subscriber first so no logs emitted during history backfill are missed
    const client = addStreamSubscriber(res);
    res.write(`event: connected\ndata: ${JSON.stringify({ connected: true, serverTime: Date.now() })}\n\n`);

    if (Number.isFinite(lastEventId) && lastEventId > 0) {
      try {
        const missed = await getLogsHistory({ afterSeq: lastEventId, limit: 500 });
        for (const entry of missed.entries) {
          if (res.writableEnded || res.destroyed) break;
          res.write(`id: ${entry.seq}\nevent: log\ndata: ${JSON.stringify(entry)}\n\n`);
        }
      } catch {}
    }

    const heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        clearInterval(heartbeat);
        removeStreamSubscriber(client);
        return;
      }
      try {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        clearInterval(heartbeat);
        removeStreamSubscriber(client);
      }
    }, 20000);
    heartbeat.unref?.();

    const cleanup = () => {
      clearInterval(heartbeat);
      removeStreamSubscriber(client);
    };

    req.on("close", cleanup);
    res.on("close", cleanup);
  });

  router.delete("/", async (req, res) => {
    await clearLogs();
    res.json({ ok: true, cleared: true });
  });

  return router;
}

module.exports = createLogsRouter;
