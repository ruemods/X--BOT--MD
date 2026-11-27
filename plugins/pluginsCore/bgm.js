const fs = require("fs");
const path = require("path");
const axios = require("axios");
const mongoose = require("mongoose");
const { setData, getData, removeData } = require("../../lib/database");
const config = require("../../config.js");

const mediaDir = path.join(__dirname, "../../media");
if (!fs.existsSync(mediaDir)) {
  fs.mkdirSync(mediaDir, { recursive: true });
}

const defaultBgmPath = path.join(mediaDir, "bgm.json");
const customBgmPath = path.join(mediaDir, "bgm_custom.json");
const configPath = path.join(mediaDir, "bgm_config.json");

let defaultBgm = {};
try {
  if (fs.existsSync(defaultBgmPath)) {
    defaultBgm = JSON.parse(fs.readFileSync(defaultBgmPath, "utf8"));
  }
} catch (e) {
  console.error("Failed to load default bgm.json:", e.message);
}

let activeGistUrl = "";
let rawGistUrl = "";
let activeBgm = { ...defaultBgm };
let isUsingCustomGist = false;
let lastFetched = 0;
let isSyncing = false;
let isInitialized = false;
const CACHE_TTL = 60 * 1000;

try {
  if (fs.existsSync(configPath)) {
    const savedConfig = JSON.parse(fs.readFileSync(configPath, "utf8"));
    if (savedConfig?.rawUrl) {
      activeGistUrl = savedConfig.gistUrl || savedConfig.rawUrl;
      rawGistUrl = savedConfig.rawUrl;
      lastFetched = savedConfig.lastSynced || 0;
      isUsingCustomGist = true;
    }
  }
  if (isUsingCustomGist && fs.existsSync(customBgmPath)) {
    activeBgm = JSON.parse(fs.readFileSync(customBgmPath, "utf8"));
  }
} catch (e) {
  console.error("Failed to load cached BGM config:", e.message);
}

function parseGistUrl(urlStr) {
  if (!urlStr || typeof urlStr !== "string") return null;
  const cleanStr = urlStr.replace(/^[<"']+|[>"']+$/g, "").trim();
  try {
    const parsed = new URL(cleanStr);
    const host = parsed.hostname.toLowerCase();

    if (host === "gist.githubusercontent.com") {
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (parts.length >= 2) {
        const user = parts[0];
        const id = parts[1];
        let filename = "";
        if (parts.length >= 5 && parts[2] === "raw") {
          filename = "/" + parts.slice(4).join("/");
        } else if (parts.length === 4 && parts[2] === "raw") {
          if (!/^[0-9a-f]{40}$/i.test(parts[3])) {
            filename = "/" + parts[3];
          }
        }
        return {
          user,
          id,
          rawUrl: `https://gist.githubusercontent.com/${user}/${id}/raw${filename}`,
        };
      }
    } else if (host === "gist.github.com") {
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (parts.length >= 2) {
        const user = parts[0];
        const id = parts[1];
        let filename = "";
        if (parts.length >= 4 && parts[2] === "raw") {
          filename = "/" + parts.slice(3).join("/");
        }
        return {
          user,
          id,
          rawUrl: `https://gist.githubusercontent.com/${user}/${id}/raw${filename}`,
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function parseBgmData(data) {
  let parsed = data;
  if (typeof data === "string") {
    try {
      parsed = JSON.parse(data);
    } catch {
      throw new Error("Invalid JSON format. Please ensure your Gist contains valid JSON.");
    }
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Gist content must be a JSON object or array.");
  }

  const result = {};

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (!item) continue;
      let key = null;
      let url = null;
      if (Array.isArray(item) && item.length >= 2) {
        key = String(item[0]).trim();
        url = String(item[1]).trim();
      } else if (typeof item === "object") {
        key = String(item.keyword || item.trigger || item.name || item.title || item.key || "").trim();
        url = String(item.url || item.link || item.audio || item.mp3 || "").trim();
      }
      if (key && url && /^https?:\/\/\S+/i.test(url)) {
        result[key] = url;
      }
    }
  } else {
    for (const [key, val] of Object.entries(parsed)) {
      const cleanKey = String(key).trim();
      let cleanUrl = "";
      if (typeof val === "string") {
        cleanUrl = val.trim();
      } else if (val && typeof val === "object") {
        cleanUrl = String(val.url || val.link || val.audio || val.mp3 || "").trim();
      }
      if (cleanKey && cleanUrl && /^https?:\/\/\S+/i.test(cleanUrl)) {
        result[cleanKey] = cleanUrl;
      }
    }
  }

  if (Object.keys(result).length === 0) {
    throw new Error('No valid BGM entries found in Gist. Expected format: { "keyword": "https://...audio_url" }');
  }

  return result;
}

async function fetchGistBgm(rawUrl) {
  try {
    const cacheBustUrl = rawUrl + (rawUrl.includes("?") ? "&" : "?") + "t=" + Date.now();
    const response = await axios.get(cacheBustUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        Accept: "application/json, text/plain, */*",
        "Cache-Control": "no-cache, no-store, must-revalidate",
        Pragma: "no-cache",
        Expires: "0",
      },
      timeout: 15000,
      validateStatus: (status) => status >= 200 && status < 300,
    });
    return parseBgmData(response.data);
  } catch (error) {
    if (error.response && error.response.status === 404) {
      throw new Error("Gist not found (HTTP 404). Please ensure the Gist exists and is public.");
    }
    if (error.response && error.response.status === 403) {
      throw new Error("Access forbidden (HTTP 403). GitHub rate limit reached or access denied.");
    }
    if (error.code === "ECONNABORTED" || error.message.includes("timeout")) {
      throw new Error("Connection timed out while fetching from GitHub. Please try again.");
    }
    throw error;
  }
}

async function syncBgmFromGist(force = false) {
  if (!rawGistUrl) return activeBgm;
  if (!force && Date.now() - lastFetched < CACHE_TTL) return activeBgm;
  if (isSyncing) return activeBgm;

  isSyncing = true;
  try {
    const freshData = await fetchGistBgm(rawGistUrl);
    activeBgm = freshData;
    lastFetched = Date.now();
    try {
      fs.writeFileSync(customBgmPath, JSON.stringify(freshData, null, 2), "utf8");
      fs.writeFileSync(
        configPath,
        JSON.stringify({ gistUrl: activeGistUrl, rawUrl: rawGistUrl, lastSynced: lastFetched }, null, 2),
        "utf8"
      );
    } catch (e) {
      console.error("Failed to write BGM cache files:", e.message);
    }
    return activeBgm;
  } catch (error) {
    console.error("Failed to auto-refresh BGM from Gist:", error.message);
    if (force) throw error;
    return activeBgm;
  } finally {
    isSyncing = false;
  }
}

async function ensureInitialized() {
  if (isInitialized) return;
  if (mongoose.connection.readyState !== 1) {
    if (config.BGM_GIST_URL) {
      const envUrl = config.BGM_GIST_URL.trim();
      if (envUrl && (!isUsingCustomGist || envUrl !== activeGistUrl)) {
        const parsed = parseGistUrl(envUrl);
        if (parsed) {
          activeGistUrl = envUrl;
          rawGistUrl = parsed.rawUrl;
          isUsingCustomGist = true;
          await syncBgmFromGist(true);
        }
      }
    }
    return;
  }

  isInitialized = true;
  try {
    const botData = await getData("bot");
    const dbGistUrl = botData?.BGM_GIST_URL?.message || config.BGM_GIST_URL;
    if (dbGistUrl) {
      const cleanDbUrl = dbGistUrl.trim();
      if (cleanDbUrl && (!isUsingCustomGist || cleanDbUrl !== activeGistUrl)) {
        const parsed = parseGistUrl(cleanDbUrl);
        if (parsed) {
          activeGistUrl = cleanDbUrl;
          rawGistUrl = parsed.rawUrl;
          isUsingCustomGist = true;
          await syncBgmFromGist(true);
        }
      }
    }
  } catch (err) {
    console.error("BGM init error:", err.message);
  }
}

async function getActiveBgm(force = false) {
  await ensureInitialized();
  if (isUsingCustomGist && rawGistUrl) {
    if (force) {
      await syncBgmFromGist(true);
    } else if (Date.now() - lastFetched > CACHE_TTL) {
      syncBgmFromGist(false).catch((e) => console.error("Auto-sync BGM error:", e.message));
    }
  }
  return activeBgm;
}

async function setCustomGist(gistUrl, rawUrl, data) {
  activeGistUrl = gistUrl;
  rawGistUrl = rawUrl;
  activeBgm = data;
  isUsingCustomGist = true;
  lastFetched = Date.now();
  config.BGM_GIST_URL = gistUrl;

  if (mongoose.connection.readyState === 1) {
    await setData("bot", gistUrl, "true", "BGM_GIST_URL");
  }

  try {
    fs.writeFileSync(customBgmPath, JSON.stringify(data, null, 2), "utf8");
    fs.writeFileSync(
      configPath,
      JSON.stringify({ gistUrl: activeGistUrl, rawUrl: rawGistUrl, lastSynced: lastFetched }, null, 2),
      "utf8"
    );
  } catch (e) {
    console.error("Failed to write BGM cache files:", e.message);
  }
}

async function resetToDefault() {
  activeGistUrl = "";
  rawGistUrl = "";
  activeBgm = { ...defaultBgm };
  isUsingCustomGist = false;
  lastFetched = 0;
  config.BGM_GIST_URL = "";

  if (mongoose.connection.readyState === 1) {
    await removeData("bot", "BGM_GIST_URL");
  }

  try {
    if (fs.existsSync(configPath)) fs.unlinkSync(configPath);
    if (fs.existsSync(customBgmPath)) fs.unlinkSync(customBgmPath);
  } catch (e) {
    console.error("Failed to delete BGM cache files:", e.message);
  }
}

function getBgmStatus() {
  return {
    activeGistUrl,
    rawGistUrl,
    isUsingCustomGist,
    lastFetched,
    defaultBgmCount: Object.keys(defaultBgm).length,
    activeBgmCount: Object.keys(activeBgm).length,
  };
}

module.exports = {
  parseGistUrl,
  parseBgmData,
  fetchGistBgm,
  syncBgmFromGist,
  ensureInitialized,
  getActiveBgm,
  setCustomGist,
  resetToDefault,
  getBgmStatus,
};
