const util = require("util");
const config = require("../../../config");
const {
  LOG_RETENTION_MS,
  isDbConnected,
  insertLogBatch,
  getMaxLogSeq,
  queryStoredLogs,
  pruneExpiredLogs,
  syncLogRetentionIndex,
  clearStoredLogs,
} = require("../../database/dashboard");

const RETENTION_MS = LOG_RETENTION_MS || 60 * 60 * 1000; // 1 hour max
const MAX_MEMORY_ENTRIES = 1000;
const DB_BATCH_SIZE = 25;
const DB_FLUSH_INTERVAL_MS = 1500;
const PRUNE_INTERVAL_MS = 5 * 60 * 1000;

const logBuffer = [];
const subscribers = new Set();
let pendingDbBatch = [];
let flushTimer = null;
let flushPromise = null;
let pruneTimer = null;
let ttlIndexSynced = false;
let nextSeq = 1;
let seqSyncedFromDb = false;
let installed = false;

let rawConsole = {
  log: console.log.bind(console),
  info: console.info.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  debug: (console.debug || console.log).bind(console),
};

const SENSITIVE_KEY_PATTERNS = [
  "SESSION_ID",
  "DATABASE_URL",
  "MONGODB_URL",
  "GROQ_API_KEY",
  "HEROKU_API_KEY",
  "KOYEB_API_KEY",
  "RENDER_API_KEY",
  "YT_COOKIE",
  "TGTOKEN",
  "DASHBOARD_PASSWORD",
  "DASHBOARD_SESSION_SECRET",
  "KEEPALIVE_CLIENT_TOKEN",
];

function scrubSecrets(input) {
  let text = String(input || "");

  text = text
    .replace(/(mongodb(?:\+srv)?:\/\/)([^:@\s]+):([^@\s]+)@/gi, "$1***:***@")
    .replace(/(https?:\/\/)([^:@\s]+):([^@\s]+)@/gi, "$1***:***@")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+/gi, "$1***")
    .replace(/\b(gsk_[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{8,}|rnd_[A-Za-z0-9_-]{8,})\b/g, "***SECRET***");

  for (const key of SENSITIVE_KEY_PATTERNS) {
    const val = String(config[key] || process.env[key] || "").trim();
    if (val.length >= 8 && val !== "false" && val !== "true") {
      if (text.includes(val)) {
        text = text.split(val).join("***REDACTED***");
      }
    }
  }

  return text;
}

function pruneExpiredMemoryLogs(now = Date.now()) {
  const cutoffMs = now - RETENTION_MS;
  while (logBuffer.length > 0 && Date.parse(logBuffer[0].timestamp) < cutoffMs) {
    logBuffer.shift();
  }
  while (pendingDbBatch.length > 0 && Date.parse(pendingDbBatch[0].timestamp) < cutoffMs) {
    pendingDbBatch.shift();
  }
}

async function ensureLogRetention() {
  pruneExpiredMemoryLogs();
  if (!isDbConnected()) return false;
  if (!ttlIndexSynced) {
    ttlIndexSynced = await syncLogRetentionIndex().catch(() => false);
  }
  await pruneExpiredLogs().catch(() => 0);
  return true;
}

function startRetentionSweep() {
  if (pruneTimer) return;
  pruneTimer = setInterval(() => {
    ensureLogRetention().catch(() => {});
  }, PRUNE_INTERVAL_MS);
  pruneTimer.unref?.();
}

async function syncSequenceFromDb() {
  if (seqSyncedFromDb || !isDbConnected()) return;
  try {
    if (!ttlIndexSynced) {
      ttlIndexSynced = await syncLogRetentionIndex().catch(() => false);
    }
    const maxSeq = await getMaxLogSeq();
    if (maxSeq >= nextSeq) {
      const offset = maxSeq - nextSeq + 1;
      for (const item of logBuffer) {
        item.seq += offset;
        item.id = item.seq;
      }
      for (const item of pendingDbBatch) {
        if (!logBuffer.includes(item)) {
          item.seq += offset;
          item.id = item.seq;
        }
      }
      nextSeq += offset;
    }
    seqSyncedFromDb = true;
  } catch { }
}

async function flushDbBatch() {
  if (flushPromise) return flushPromise;
  pruneExpiredMemoryLogs();
  if (pendingDbBatch.length === 0 || !isDbConnected()) return;
  flushPromise = (async () => {
    try {
      await syncSequenceFromDb();
      while (pendingDbBatch.length > 0 && isDbConnected()) {
        const batch = pendingDbBatch.splice(0, DB_BATCH_SIZE * 2);
        await insertLogBatch(batch);
      }
    } catch (err) {
      // Write only to raw stderr without re-entering appendLog to prevent feedback loops
      rawConsole.error("[LogManager] Failed to persist log batch:", err?.message || err);
    } finally {
      flushPromise = null;
    }
  })();
  return flushPromise;
}

function scheduleFlush() {
  if (flushTimer || !isDbConnected()) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushDbBatch().catch(() => { });
  }, DB_FLUSH_INTERVAL_MS);
  flushTimer.unref?.();
}

function broadcastEntry(entry) {
  if (subscribers.size === 0) return;
  const payload = `id: ${entry.seq}\nevent: log\ndata: ${JSON.stringify(entry)}\n\n`;
  for (const client of [...subscribers]) {
    try {
      if (client.res.writableEnded || client.res.destroyed) {
        subscribers.delete(client);
        continue;
      }
      // Backpressure guard: drop slow client chunks instead of buffering unbounded RAM or blocking bot
      if (client.res.writableNeedDrain && client.res.writableLength > 512 * 1024) {
        continue;
      }
      client.res.write(payload);
    } catch {
      subscribers.delete(client);
    }
  }
}

function appendLog(level, args, source = "console") {
  const normalizedLevel = ["info", "warn", "error", "debug"].includes(level) ? level : "info";
  const formatted = args
    .map((a) => (typeof a === "string" ? a : util.inspect(a, { depth: 2, breakLength: 120 })))
    .join(" ");
  const cleanMsg = scrubSecrets(formatted);
  if (!cleanMsg.trim()) return null;

  const seq = nextSeq++;
  const entry = {
    id: seq,
    seq,
    timestamp: new Date().toISOString(),
    level: normalizedLevel,
    source,
    message: cleanMsg.length > 2000 ? `${cleanMsg.slice(0, 2000)}... [truncated]` : cleanMsg,
  };

  pruneExpiredMemoryLogs();

  logBuffer.push(entry);
  if (logBuffer.length > MAX_MEMORY_ENTRIES) {
    logBuffer.shift();
  }

  broadcastEntry(entry);

  // Queue logs even while MongoDB is still handshaking at boot (bounded to MAX_MEMORY_ENTRIES)
  if (pendingDbBatch.length >= MAX_MEMORY_ENTRIES) {
    pendingDbBatch.shift();
  }
  pendingDbBatch.push(entry);

  if (isDbConnected()) {
    if (pendingDbBatch.length >= DB_BATCH_SIZE) {
      flushDbBatch().catch(() => {});
    } else {
      scheduleFlush();
    }
  }

  return entry;
}

function installLogInterceptor() {
  if (installed) return;
  installed = true;
  startRetentionSweep();

  rawConsole = {
    log: console.log.bind(console),
    info: console.info.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console),
    debug: (console.debug || console.log).bind(console),
  };

  console.log = (...args) => {
    appendLog("info", args, "console");
    rawConsole.log(...args);
  };
  console.info = (...args) => {
    appendLog("info", args, "console");
    rawConsole.info(...args);
  };
  console.warn = (...args) => {
    appendLog("warn", args, "console");
    rawConsole.warn(...args);
  };
  console.error = (...args) => {
    appendLog("error", args, "console");
    rawConsole.error(...args);
  };
  console.debug = (...args) => {
    appendLog("debug", args, "console");
    rawConsole.debug(...args);
  };
}

// Optional stream adapter for structured loggers (e.g., Pino) without double-printing to console
function createLoggerStream() {
  const LEVEL_MAP = { 10: "debug", 20: "debug", 30: "info", 40: "warn", 50: "error", 60: "error" };
  return {
    write(chunk) {
      try {
        const parsed = JSON.parse(String(chunk));
        const lvl = LEVEL_MAP[parsed.level] || "info";
        const msg = parsed.msg || parsed.message || JSON.stringify(parsed);
        appendLog(lvl, [msg], "logger");
      } catch {
        appendLog("info", [String(chunk).trim()], "logger");
      }
    },
  };
}

async function getLogsHistory({ level = "all", limit = 100, search = "", beforeSeq = null, afterSeq = null } = {}) {
  pruneExpiredMemoryLogs();
  const safeLimit = Math.max(1, Math.min(500, parseInt(limit, 10) || 100));
  const lvl = String(level || "all").toLowerCase();
  const query = String(search || "").trim().toLowerCase();
  const before = beforeSeq ? Number(beforeSeq) : null;
  const after = afterSeq ? Number(afterSeq) : null;

  if (isDbConnected()) {
    try {
      await flushDbBatch();
      const dbEntries = await queryStoredLogs({
        level: lvl,
        search: query,
        beforeSeq: before,
        afterSeq: after,
        limit: safeLimit + 1,
      });
      if (Array.isArray(dbEntries)) {
        const hasMore = dbEntries.length > safeLimit;
        const sliced = hasMore
          ? (after && !before ? dbEntries.slice(0, safeLimit) : dbEntries.slice(1))
          : dbEntries;

        // Merge any newest in-memory logs not yet persisted
        const seen = new Set(sliced.map((e) => e.seq));
        const extraMem = logBuffer.filter((e) => {
          if (seen.has(e.seq)) return false;
          if (lvl !== "all" && e.level !== lvl) return false;
          if (query && !e.message.toLowerCase().includes(query)) return false;
          if (before && !(e.seq < before)) return false;
          if (after && !(e.seq > after)) return false;
          return true;
        });

        const merged = [...sliced, ...extraMem].sort((a, b) => a.seq - b.seq).slice(-safeLimit);
        return {
          entries: merged,
          hasMore,
          oldestSeq: merged[0]?.seq || null,
          newestSeq: merged[merged.length - 1]?.seq || null,
          persistence: "mongodb",
          retentionNote: "Temporary MongoDB log storage (auto-deleted after 1 hour) + 1,000 in-memory ring buffer (max 1 hour).",
        };
      }
    } catch (err) {
      rawConsole.warn("[LogManager] DB query failed, falling back to memory buffer:", err?.message || err);
    }
  }

  let filtered = logBuffer;
  if (lvl !== "all") filtered = filtered.filter((item) => item.level === lvl);
  if (query) filtered = filtered.filter((item) => item.message.toLowerCase().includes(query));
  if (before) filtered = filtered.filter((item) => item.seq < before);
  if (after) filtered = filtered.filter((item) => item.seq > after);

  const hasMore = filtered.length > safeLimit;
  const sliced = after && !before ? filtered.slice(0, safeLimit) : filtered.slice(-safeLimit);

  return {
    entries: sliced,
    hasMore,
    oldestSeq: sliced[0]?.seq || null,
    newestSeq: sliced[sliced.length - 1]?.seq || null,
    persistence: "memory-only",
    retentionNote: "In-memory ring buffer only (up to 1,000 recent entries, max 1 hour, while MongoDB is disconnected).",
  };
}

function getLogs(opts = {}) {
  pruneExpiredMemoryLogs();
  const safeLimit = Math.max(1, Math.min(500, parseInt(opts.limit, 10) || 100));
  const lvl = String(opts.level || "all").toLowerCase();
  const query = String(opts.search || "").trim().toLowerCase();
  let filtered = logBuffer;
  if (lvl !== "all") filtered = filtered.filter((item) => item.level === lvl);
  if (query) filtered = filtered.filter((item) => item.message.toLowerCase().includes(query));
  return filtered.slice(-safeLimit);
}

function addStreamSubscriber(res) {
  const client = { res, createdAt: Date.now() };
  subscribers.add(client);
  return client;
}

function removeStreamSubscriber(client) {
  subscribers.delete(client);
}

function getSubscriberCount() {
  return subscribers.size;
}

async function clearLogs() {
  logBuffer.length = 0;
  pendingDbBatch = [];
  await clearStoredLogs().catch(() => { });
}

module.exports = {
  installLogInterceptor,
  createLoggerStream,
  appendLog,
  scrubSecrets,
  getLogs,
  getLogsHistory,
  flushDbBatch,
  ensureLogRetention,
  pruneExpiredMemoryLogs,
  addStreamSubscriber,
  removeStreamSubscriber,
  getSubscriberCount,
  clearLogs,
};
