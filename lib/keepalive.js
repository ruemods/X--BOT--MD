const axios = require("axios");

const KEEPALIVE_SERVICE_URL = "https://corn-job-5qeo.onrender.com";
// Configure an issued x-client-token here (or via KEEPALIVE_CLIENT_TOKEN env var). Never put ADMIN_API_KEY here.
const KEEPALIVE_CLIENT_TOKEN = "ZKQk7n2byGKw9l6HSp_zTd0urNxkgXw3blvXCcQKUq0";
const ALLOWED_INTERVAL_MINUTES = [1, 2];
const DEFAULT_TIMEOUT_MS = 10000;
const MAX_URL_LENGTH = 2048;

function createKeepAliveError(message, statusCode = 500, code = "ERR_KEEPALIVE") {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function sanitizeMessage(text, secretToken = "") {
  let out = String(text || "").trim();
  for (const secret of [secretToken, KEEPALIVE_CLIENT_TOKEN]) {
    if (secret && out.includes(secret)) {
      out = out.split(secret).join("***REDACTED***");
    }
  }
  return out.slice(0, 300);
}

function getServiceConfig() {
  const rawEnvUrl = process.env.KEEPALIVE_SERVICE_URL;
  const serviceUrlRaw = String(
    rawEnvUrl === undefined ? KEEPALIVE_SERVICE_URL : rawEnvUrl
  ).trim();
  const rawEnvToken = process.env.KEEPALIVE_CLIENT_TOKEN;
  const clientToken = String(
    rawEnvToken === undefined ? KEEPALIVE_CLIENT_TOKEN : rawEnvToken
  ).trim();

  if (!serviceUrlRaw) {
    throw createKeepAliveError(
      "KEEPALIVE_SERVICE_URL is not configured on the X-BOT-MD server.",
      503,
      "ERR_KEEPALIVE_NOT_CONFIGURED"
    );
  }

  let parsedBase;
  try {
    parsedBase = new URL(serviceUrlRaw);
  } catch {
    throw createKeepAliveError(
      "KEEPALIVE_SERVICE_URL is invalid.",
      503,
      "ERR_KEEPALIVE_INVALID_CONFIG"
    );
  }

  if (parsedBase.protocol !== "http:" && parsedBase.protocol !== "https:") {
    throw createKeepAliveError(
      "KEEPALIVE_SERVICE_URL must use HTTP or HTTPS.",
      503,
      "ERR_KEEPALIVE_INVALID_CONFIG"
    );
  }

  if (!clientToken) {
    throw createKeepAliveError(
      "KEEPALIVE_CLIENT_TOKEN is not configured on the X-BOT-MD server.",
      503,
      "ERR_KEEPALIVE_NOT_CONFIGURED"
    );
  }

  return {
    baseUrl: parsedBase.toString().replace(/\/+$/, ""),
    clientToken,
  };
}

function isKeepAliveConfigured() {
  try {
    getServiceConfig();
    return true;
  } catch {
    return false;
  }
}

function validateJobUrl(rawUrl) {
  if (typeof rawUrl !== "string") {
    throw createKeepAliveError("Target URL must be a string.", 400, "ERR_INVALID_URL");
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) {
    throw createKeepAliveError("Target URL is required and must be under 2048 characters.", 400, "ERR_INVALID_URL");
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw createKeepAliveError("Invalid URL format. Include http:// or https://.", 400, "ERR_INVALID_URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw createKeepAliveError("Unsupported URL protocol. Only HTTP and HTTPS URLs are allowed.", 400, "ERR_UNSUPPORTED_PROTOCOL");
  }

  if (parsed.username || parsed.password) {
    throw createKeepAliveError("Embedded credentials in URLs are not permitted.", 400, "ERR_INVALID_URL");
  }

  if (!parsed.hostname) {
    throw createKeepAliveError("URL hostname is required.", 400, "ERR_INVALID_URL");
  }

  parsed.hash = "";
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  parsed.pathname = cleanPath || "/";
  const normalized = parsed.toString();
  return parsed.pathname === "/" && !parsed.search ? normalized.replace(/\/$/, "") : normalized;
}

function validateIntervalMinutes(rawInterval) {
  const num = Number(rawInterval);
  if (!Number.isInteger(num) || !ALLOWED_INTERVAL_MINUTES.includes(num)) {
    throw createKeepAliveError("Interval must be 1 minute or 2 minutes.", 400, "ERR_INVALID_INTERVAL");
  }
  return num;
}

function validateJobId(rawId) {
  const id = String(rawId || "").trim();
  if (!id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    throw createKeepAliveError("Invalid cron job ID.", 400, "ERR_INVALID_JOB_ID");
  }
  return id;
}

function toIsoOrNull(val) {
  if (val === undefined || val === null || val === "") return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function normalizeHistoryEntry(raw = {}) {
  if (!raw || typeof raw !== "object") return null;
  const httpStatusRaw =
    raw.httpStatus ?? raw.lastStatus ?? raw.statusCode ?? raw.status_code ?? (typeof raw.status === "number" ? raw.status : null);
  const statusNum = httpStatusRaw !== null && httpStatusRaw !== undefined ? Number(httpStatusRaw) : null;
  const httpStatus = Number.isFinite(statusNum) ? statusNum : null;

  let success = null;
  if (typeof raw.success === "boolean") success = raw.success;
  else if (typeof raw.lastOk === "boolean") success = raw.lastOk;
  else if (typeof raw.ok === "boolean") success = raw.ok;
  else if (typeof raw.healthy === "boolean") success = raw.healthy;
  else if (typeof raw.status === "string") {
    const s = raw.status.toLowerCase();
    if (["ok", "success", "healthy", "up"].includes(s)) success = true;
    else if (["fail", "failed", "error", "unhealthy", "down"].includes(s)) success = false;
  } else if (httpStatus !== null) {
    success = httpStatus >= 200 && httpStatus < 400;
  }

  const responseMsRaw = raw.responseMs ?? raw.durationMs ?? raw.latencyMs ?? raw.duration ?? null;
  const responseMs =
    responseMsRaw !== null && responseMsRaw !== undefined && Number.isFinite(Number(responseMsRaw))
      ? Number(responseMsRaw)
      : null;

  return {
    id: raw.id || raw._id || raw.jobId || null,
    timestamp: toIsoOrNull(
      raw.lastRunAt || raw.executedAt || raw.checkedAt || raw.pingedAt || raw.timestamp || raw.createdAt || raw.time
    ),
    httpStatus,
    success,
    responseMs,
    error: sanitizeMessage(raw.lastError || raw.error || raw.errorMessage || raw.message || ""),
  };
}

function normalizeJob(raw = {}, historyEntries = null) {
  if (!raw || typeof raw !== "object") {
    throw createKeepAliveError("Malformed job object returned by Keep-Alive service.", 502, "ERR_MALFORMED_RESPONSE");
  }

  const id = raw.id || raw._id || raw.jobId;
  const url = raw.url || raw.targetUrl || "";
  if (!id || !url) {
    throw createKeepAliveError("Malformed job payload missing id or url.", 502, "ERR_MALFORMED_RESPONSE");
  }

  const intervalRaw = raw.intervalMinutes ?? raw.interval ?? raw.interval_minutes ?? 1;
  const intervalMinutes = Number(intervalRaw) === 2 ? 2 : 1;

  const enabled =
    typeof raw.enabled === "boolean"
      ? raw.enabled
      : typeof raw.active === "boolean"
      ? raw.active
      : String(raw.status || "").toLowerCase() !== "disabled";

  const latestHist = Array.isArray(historyEntries) && historyEntries.length > 0
    ? normalizeHistoryEntry(historyEntries[0])
    : null;

  const rawLastStatus =
    raw.lastHttpStatus ??
    raw.lastStatus ??
    raw.last_status ??
    raw.httpStatus ??
    raw.statusCode ??
    latestHist?.httpStatus ??
    null;
  const parsedStatus = rawLastStatus !== null && rawLastStatus !== undefined ? Number(rawLastStatus) : null;
  const lastHttpStatus = Number.isFinite(parsedStatus) ? parsedStatus : null;

  const lastPingAt =
    toIsoOrNull(
      raw.lastPingAt ||
        raw.lastExecutedAt ||
        raw.lastRunAt ||
        raw.lastCheckedAt ||
        raw.lastCheckAt ||
        raw.last_ping_at
    ) ||
    latestHist?.timestamp ||
    null;

  let lastSuccess = null;
  if (typeof raw.lastOk === "boolean") lastSuccess = raw.lastOk;
  else if (typeof raw.lastSuccess === "boolean") lastSuccess = raw.lastSuccess;
  else if (typeof raw.ok === "boolean") lastSuccess = raw.ok;
  else if (typeof raw.healthy === "boolean") lastSuccess = raw.healthy;
  else if (latestHist && typeof latestHist.success === "boolean") lastSuccess = latestHist.success;
  else if (lastHttpStatus !== null && lastHttpStatus > 0) lastSuccess = lastHttpStatus >= 200 && lastHttpStatus < 400;
  else if (lastHttpStatus === 0) lastSuccess = false;

  const lastSuccessAt =
    toIsoOrNull(raw.lastSuccessAt || raw.last_success_at) ||
    (lastSuccess === true ? lastPingAt : null);

  const lastError = sanitizeMessage(
    raw.lastError || raw.last_error || raw.errorMessage || raw.error || latestHist?.error || ""
  );

  const serverNextPingAt = toIsoOrNull(
    raw.nextPingAt || raw.nextRunAt || raw.nextExecutionAt || raw.nextCheckAt || raw.next_ping_at
  );

  let nextPingAt = serverNextPingAt;
  let nextPingEstimated = false;
  if (enabled && !nextPingAt && lastPingAt) {
    nextPingAt = new Date(new Date(lastPingAt).getTime() + intervalMinutes * 60 * 1000).toISOString();
    nextPingEstimated = true;
  }
  if (!enabled) {
    nextPingAt = null;
    nextPingEstimated = false;
  }

  let connectionStatus = "pending";
  if (!enabled) connectionStatus = "disabled";
  else if (lastSuccess === true) connectionStatus = "online";
  else if (lastSuccess === false || lastError) connectionStatus = "error";

  const rawLatency = raw.lastResponseMs ?? raw.responseMs ?? raw.durationMs ?? raw.latencyMs ?? latestHist?.responseMs ?? null;
  const lastResponseMs =
    rawLatency !== null && rawLatency !== undefined && Number.isFinite(Number(rawLatency)) ? Number(rawLatency) : null;

  return {
    id: String(id),
    url: String(url),
    intervalMinutes,
    enabled,
    lastPingAt,
    lastSuccessAt,
    lastHttpStatus,
    lastSuccess,
    lastResponseMs,
    lastError,
    nextPingAt,
    nextPingEstimated,
    connectionStatus,
    createdAt: toIsoOrNull(raw.createdAt),
    updatedAt: toIsoOrNull(raw.updatedAt),
  };
}

function extractErrorMessage(payload, fallback, clientToken) {
  if (payload && typeof payload === "object") {
    const raw = payload.error || payload.message || payload.detail;
    if (raw) return sanitizeMessage(raw, clientToken);
  }
  return sanitizeMessage(fallback, clientToken);
}

async function requestCentralApi(method, apiPath, body = undefined, options = {}) {
  const { baseUrl, clientToken } = getServiceConfig();
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS);
  const url = `${baseUrl}${apiPath.startsWith("/") ? apiPath : `/${apiPath}`}`;

  let response;
  try {
    response = await axios({
      method,
      url,
      timeout: timeoutMs,
      data: body,
      headers: {
        "x-client-token": clientToken,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      validateStatus: () => true,
    });
  } catch (err) {
    const isTimeout =
      err?.code === "ECONNABORTED" ||
      err?.code === "ETIMEDOUT" ||
      /timeout/i.test(err?.message || "");
    if (isTimeout) {
      throw createKeepAliveError(
        "Centralized Keep-Alive service request timed out. Please try again.",
        504,
        "ERR_KEEPALIVE_TIMEOUT"
      );
    }
    throw createKeepAliveError(
      "Centralized Keep-Alive service cannot currently be reached.",
      503,
      "ERR_KEEPALIVE_UNREACHABLE"
    );
  }

  const status = response.status;
  const payload = response.data;

  if (status >= 200 && status < 300) {
    if (payload === null || typeof payload !== "object") {
      throw createKeepAliveError(
        "Malformed JSON response received from the centralized Keep-Alive service.",
        502,
        "ERR_MALFORMED_RESPONSE"
      );
    }
    return payload;
  }

  // Remap upstream 401/403 so browser dashboard does not confuse server token failure with dashboard session expiry
  if (status === 401 || status === 403) {
    throw createKeepAliveError(
      "Centralized Keep-Alive service rejected this installation's client token.",
      502,
      "ERR_KEEPALIVE_UNAUTHORIZED"
    );
  }

  if (status === 400 || status === 404 || status === 409 || status === 422 || status === 429) {
    throw createKeepAliveError(
      extractErrorMessage(payload, `Keep-Alive request rejected (HTTP ${status}).`, clientToken),
      status,
      `ERR_KEEPALIVE_HTTP_${status}`
    );
  }

  throw createKeepAliveError(
    extractErrorMessage(payload, `Centralized Keep-Alive service error (HTTP ${status}).`, clientToken),
    502,
    "ERR_KEEPALIVE_UPSTREAM"
  );
}

async function getJobs(options = {}) {
  const payload = await requestCentralApi("GET", "/api/jobs", undefined, options);
  const rawList = Array.isArray(payload)
    ? payload
    : Array.isArray(payload.jobs)
    ? payload.jobs
    : Array.isArray(payload.data)
    ? payload.data
    : Array.isArray(payload.items)
    ? payload.items
    : null;

  if (!rawList) {
    throw createKeepAliveError(
      "Unexpected job list structure from centralized Keep-Alive service.",
      502,
      "ERR_MALFORMED_RESPONSE"
    );
  }

  return rawList.map((item) => normalizeJob(item));
}

async function addJob(url, intervalMinutes = 1, options = {}) {
  const validUrl = validateJobUrl(url);
  const validInterval = validateIntervalMinutes(intervalMinutes);
  const payload = await requestCentralApi(
    "POST",
    "/api/jobs",
    { url: validUrl, intervalMinutes: validInterval },
    options
  );
  const rawJob = payload.job || payload.data || payload;
  return normalizeJob(rawJob);
}

async function updateJob(id, updates = {}, options = {}) {
  const validId = validateJobId(id);
  if (!updates || typeof updates !== "object" || Array.isArray(updates)) {
    throw createKeepAliveError("Update payload must be an object.", 400, "ERR_INVALID_UPDATE");
  }

  const body = {};
  if (updates.enabled !== undefined) {
    if (typeof updates.enabled !== "boolean") {
      throw createKeepAliveError("enabled must be a boolean.", 400, "ERR_INVALID_UPDATE");
    }
    body.enabled = updates.enabled;
  }
  if (updates.intervalMinutes !== undefined) {
    body.intervalMinutes = validateIntervalMinutes(updates.intervalMinutes);
  }

  if (Object.keys(body).length === 0) {
    throw createKeepAliveError("No valid job fields provided to update.", 400, "ERR_INVALID_UPDATE");
  }

  const payload = await requestCentralApi(
    "PATCH",
    `/api/jobs/${encodeURIComponent(validId)}`,
    body,
    options
  );
  const rawJob = payload.job || payload.data || payload;
  return normalizeJob(rawJob);
}

async function deleteJob(id, options = {}) {
  const validId = validateJobId(id);
  await requestCentralApi("DELETE", `/api/jobs/${encodeURIComponent(validId)}`, undefined, options);
  return { deleted: true, id: validId };
}

async function getJobHistory(id, options = {}) {
  const validId = validateJobId(id);
  const payload = await requestCentralApi(
    "GET",
    `/api/jobs/${encodeURIComponent(validId)}/history`,
    undefined,
    options
  );

  // Centralized Render server returns a summary object { jobId, lastRunAt, lastStatus, lastOk, lastError }
  if (payload && !Array.isArray(payload) && typeof payload === "object" && "jobId" in payload) {
    if (payload.lastRunAt === null && payload.lastStatus === null && !payload.lastError) {
      return [];
    }
    const entry = normalizeHistoryEntry(payload);
    return entry ? [entry] : [];
  }

  const rawEntries = Array.isArray(payload)
    ? payload
    : Array.isArray(payload.history)
    ? payload.history
    : Array.isArray(payload.entries)
    ? payload.entries
    : Array.isArray(payload.logs)
    ? payload.logs
    : Array.isArray(payload.items)
    ? payload.items
    : Array.isArray(payload.data)
    ? payload.data
    : null;

  if (!rawEntries) {
    throw createKeepAliveError(
      "Unexpected history payload from centralized Keep-Alive service.",
      502,
      "ERR_MALFORMED_RESPONSE"
    );
  }

  return rawEntries
    .map(normalizeHistoryEntry)
    .filter(Boolean)
    .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
}

module.exports = {
  ALLOWED_INTERVAL_MINUTES,
  DEFAULT_TIMEOUT_MS,
  isKeepAliveConfigured,
  validateJobUrl,
  validateIntervalMinutes,
  validateJobId,
  normalizeJob,
  normalizeHistoryEntry,
  getJobs,
  addJob,
  updateJob,
  deleteJob,
  getJobHistory,
};
