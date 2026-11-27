const { default: axios } = require("axios");
const config = require("../../config");

async function getBuffer(url, options) {
  try {
    options = options || {};
    const res = await axios({
      method: "get",
      url,
      headers: {
        DNT: 1,
        "Upgrade-Insecure-Request": 1,
      },
      ...options,
      responseType: "arraybuffer",
    });
    return res.data;
  } catch (e) {
    console.log(`Error : ${e}`);
    throw e;
  }
}

async function getJson(url, options) {
  try {
    options = options || {};
    const res = await axios({
      method: "GET",
      url,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/95.0.4638.69 Safari/537.36",
      },
      ...options,
    });
    return res.data;
  } catch (err) {
    console.log(`Error : ${err}`);
    throw err;
  }
}

async function extractUrlsFromText(text) {
  if (!text) return [];
  const regexp = /https?:\/\/(www\.)?[-a-zA-Z0-9@:%.\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()'@:%\+.~#?!&//=]*)/gi;
  return text.match(regexp) || [];
}

async function isUrl(url) {
  return new RegExp(
    /https?:\/\/(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_+.~#?&/=]*)/,
    "gi"
  ).test(url);
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i];
}

function formatProcessUptime() {
  const duration = process.uptime();
  const seconds = Math.floor(duration % 60);
  const minutes = Math.floor((duration / 60) % 60);
  const hours = Math.floor((duration / (60 * 60)) % 24);
  const days = Math.floor(duration / (60 * 60 * 24));
  return `${days > 0 ? days + "d " : ""}${hours}h ${minutes}m ${seconds}s`;
}

function helpPrefix() {
  if (config.HANDLERS === "false" || !config.HANDLERS) return "";
  return String(config.HANDLERS).trim()[0] || ".";
}

function escapeRegex(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function removeEmojis(text) {
  if (!text || typeof text !== "string") return "";
  return text
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u200D]/gu, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function formatItalicMessage(text) {
  if (!text || typeof text !== "string") return text;
  const cleaned = removeEmojis(text);
  if (!cleaned) return "";
  if (cleaned.includes("```")) {
    return cleaned;
  }
  return cleaned
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return "";
      if (trimmed.startsWith("_") && trimmed.endsWith("_")) return trimmed;
      if (trimmed.startsWith("• ")) {
        return `• _${trimmed.slice(2).trim()}_`;
      }
      return `_${trimmed}_`;
    })
    .join("\n");
}

function detectPlatform() {
  return process.env.PWD?.includes("userland")
    ? "LINUX"
    : process.env.PITCHER_API_BASE_URL?.includes("codesandbox")
    ? "CODESANDBOX"
    : process.env.REPLIT_USER
    ? "REPLIT"
    : process.env.AWS_REGION
    ? "AWS"
    : process.env.TERMUX_VERSION
    ? "TERMUX"
    : process.env.DYNO
    ? "HEROKU"
    : process.env.KOYEB_APP_ID
    ? "KOYEB"
    : process.env.GITHUB_SERVER_URL
    ? "GITHUB"
    : process.env.RENDER
    ? "RENDER"
    : process.env.RAILWAY_SERVICE_NAME
    ? "RAILWAY"
    : process.env.VERCEL
    ? "VERCEL"
    : process.env.DIGITALOCEAN_APP_NAME
    ? "DIGITALOCEAN"
    : process.env.AZURE_HTTP_FUNCTIONS
    ? "AZURE"
    : process.env.NETLIFY
    ? "NETLIFY"
    : process.env.FLY_IO
    ? "FLY_IO"
    : process.env.CF_PAGES
    ? "CLOUDFLARE"
    : process.env.SPACE_ID
    ? "HUGGINGFACE"
    : "VPS";
}

module.exports = {
  getBuffer,
  getJson,
  extractUrlsFromText,
  isUrl,
  formatBytes,
  formatProcessUptime,
  helpPrefix,
  escapeRegex,
  removeEmojis,
  formatItalicMessage,
  formatItalics: formatItalicMessage,
  detectPlatform,
};
