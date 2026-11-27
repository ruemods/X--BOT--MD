const fs = require("fs");
const os = require("os");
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

function isDockerEnvironment(env = process.env, existsFn = fs.existsSync, readFn = fs.readFileSync) {
  if (env.DOCKER === "true" || env.CONTAINER === "docker") return true;
  try {
    if (existsFn("/.dockerenv")) return true;
    if (existsFn("/proc/1/cgroup")) {
      const cgroup = readFn("/proc/1/cgroup", "utf8");
      if (/docker|containerd|kubepods|lxc/i.test(cgroup)) return true;
    }
  } catch {}
  return false;
}

function isTermuxEnvironment(env = process.env, existsFn = fs.existsSync, platform = os.platform()) {
  if (env.TERMUX_VERSION || env.TERMUX_APP_PID || env.TERMUX__USER_ID) return true;
  if (env.PREFIX && String(env.PREFIX).includes("com.termux")) return true;
  if (platform === "android") return true;
  try {
    if (existsFn("/data/data/com.termux/files/usr")) return true;
  } catch {}
  return false;
}

function detectPlatform(env = process.env, opts = {}) {
  const existsFn = opts.existsSync || fs.existsSync;
  const readFn = opts.readFileSync || fs.readFileSync;
  const osPlatform = opts.osPlatform || os.platform();

  if (env.DYNO) return "HEROKU";
  if (env.KOYEB_APP_ID || env.KOYEB_SERVICE_ID || env.KOYEB_PUBLIC_DOMAIN) return "KOYEB";
  if (env.RENDER || env.RENDER_SERVICE_ID) return "RENDER";
  if (env.RAILWAY_SERVICE_NAME || env.RAILWAY_ENVIRONMENT || env.RAILWAY_PROJECT_ID) return "RAILWAY";
  if (env.FLY_APP_NAME || env.FLY_IO) return "FLY_IO";
  if (env.DIGITALOCEAN_APP_NAME) return "DIGITALOCEAN";
  if (env.VERCEL) return "VERCEL";
  if (env.NETLIFY) return "NETLIFY";
  if (env.CF_PAGES) return "CLOUDFLARE";
  if (env.SPACE_ID) return "HUGGINGFACE";
  if (env.AZURE_HTTP_FUNCTIONS) return "AZURE";
  if (env.REPLIT_USER || env.REPL_ID) return "REPLIT";
  if (env.PITCHER_API_BASE_URL?.includes("codesandbox") || env.CODESANDBOX_HOST) return "CODESANDBOX";
  if (env.CODESPACES === "true" || env.GITHUB_CODESPACE_TOKEN) return "CODESPACES";
  if (env.GITHUB_SERVER_URL && env.GITHUB_ACTIONS) return "GITHUB";
  if (isTermuxEnvironment(env, existsFn, osPlatform)) return "TERMUX";
  if (env.PWD?.includes("userland")) return "LINUX";
  if (env.AWS_REGION && !existsFn("/.dockerenv")) return "AWS";
  if (isDockerEnvironment(env, existsFn, readFn)) return "DOCKER";
  if (env.AWS_REGION) return "AWS";
  return "VPS";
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
