const config = require("../config");

const VV_WRAPPERS = [
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
];
const MEDIA_TYPES = ["imageMessage", "videoMessage", "audioMessage", "documentMessage"];
const TEXT_TYPES = ["extendedTextMessage", "conversation"];

const CHROME_VALUES = new Set(["chrome", "web", "browser"]);

/**
 * Returns true when the bot should identify as an Android companion.
 * Browser companions (Chrome/Web/Desktop) do not receive view-once media from WhatsApp.
 */
function isAndroidBrowser() {
  return !CHROME_VALUES.has(String(config.WA_BROWSER || "").trim().toLowerCase());
}

/**
 * Selects the Baileys socket browser tuple:
 * - Unlinked sessions link as Chrome so QR/pairing succeeds.
 * - Linked sessions connect as Android (unless WA_BROWSER=chrome) to receive view-once media.
 */
function getSocketBrowser(isLinked) {
  if (!isLinked) return ["X-BOT-MD", "Chrome", "1.0.0"];
  return isAndroidBrowser() ? ["13", "Android", ""] : ["X-BOT-MD", "Chrome", "1.0.0"];
}

/**
 * Revives serialized Buffer objects ({ type: "Buffer", data: [...] }) back into real Node Buffers.
 * JSON serialization turns Buffer/Uint8Array media keys into plain objects which Baileys encodes as 0 bytes.
 */
function reviveBuffers(value) {
  if (Array.isArray(value)) return value.map(reviveBuffers);
  if (!value || typeof value !== "object" || Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return value;
  }
  if (value.type === "Buffer") {
    if (Array.isArray(value.data)) return Buffer.from(value.data);
    if (typeof value.data === "string") return Buffer.from(value.data, "base64");
  }
  const out = {};
  for (const k of Object.keys(value)) {
    out[k] = reviveBuffers(value[k]);
  }
  return out;
}

/**
 * Unwraps ephemeral/document wrappers around a WhatsApp message payload and returns
 * a clean (non-view-once) copy if it is a view-once message, or null otherwise.
 */
function extractViewOnce(message) {
  if (!message || typeof message !== "object") return null;

  let root = message;
  for (let i = 0; i < 3; i++) {
    if (root.ephemeralMessage?.message) {
      root = root.ephemeralMessage.message;
    } else if (root.documentWithCaptionMessage?.message && !VV_WRAPPERS.some((k) => root[k])) {
      root = root.documentWithCaptionMessage.message;
    } else {
      break;
    }
  }

  const wrapperKey = VV_WRAPPERS.find((key) => root[key]?.message);
  const inner = wrapperKey ? root[wrapperKey].message : root;
  if (!inner || typeof inner !== "object") return null;

  const type = [...MEDIA_TYPES, ...TEXT_TYPES].find((t) => inner[t] !== undefined && inner[t] !== null);
  if (!type) return null;

  if (typeof inner[type] === "string") {
    return wrapperKey
      ? { type, isText: true, text: inner[type], message: { [type]: inner[type] } }
      : null;
  }

  if (!wrapperKey && !inner[type]?.viewOnce) return null;

  const node = { ...inner[type] };
  delete node.viewOnce;
  const isText = TEXT_TYPES.includes(type);
  return {
    type,
    isText,
    text: isText ? node.text || "" : undefined,
    message: { ...inner, [type]: node },
  };
}

/**
 * Checks whether an extracted view-once object still carries usable content:
 * text present, or media credentials (mediaKey / url / directPath) needed to download/forward.
 */
function hasViewOnceContent(vv) {
  if (!vv) return false;
  if (vv.isText) return Boolean(vv.text);
  const node = vv.message?.[vv.type];
  return Boolean(node && (node.mediaKey || node.url || node.directPath));
}

module.exports = {
  VV_WRAPPERS,
  MEDIA_TYPES,
  TEXT_TYPES,
  isAndroidBrowser,
  getSocketBrowser,
  reviveBuffers,
  extractViewOnce,
  hasViewOnceContent,
};
