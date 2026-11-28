const config = require("../../../config");
const { maskSecret } = require("../middleware/security");
const {
  isDbConnected,
  loadPersistedSettings,
  savePersistedSetting,
  deletePersistedSetting,
} = require("../../database/dashboard");
const { ProviderIntegration } = require("./providers");

// Explicit allowlist schema: never expose raw arbitrary process.env
const CONFIG_SCHEMA = {
  // Core Identity & Connectivity
  SESSION_ID: {
    label: "WhatsApp Session ID",
    category: "env",
    type: "string",
    secret: true,
    restartRequired: true,
    description: "Linked session identifier from the QR/pairing scanner.",
  },
  DATABASE_URL: {
    label: "MongoDB Database URL",
    category: "env",
    type: "string",
    secret: true,
    restartRequired: true,
    description: "MongoDB Atlas or self-hosted connection URI.",
  },
  SUDO: {
    label: "Owner Numbers (SUDO)",
    aliases: ["OWNER_NUMBER"],
    category: "env",
    type: "string",
    secret: false,
    restartRequired: false,
    validate: (v) => /^[0-9,\s]*$/.test(v) || "Must contain comma-separated phone digits only.",
    description: "Owner/admin WhatsApp numbers (country code, no '+', comma-separated).",
  },
  HANDLERS: {
    label: "Command Prefix",
    aliases: ["PREFIX"],
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: true,
    description: "Command prefix (e.g. '.', '!', '#', or 'false' for prefix-less).",
  },
  WORK_TYPE: {
    label: "Bot Mode",
    aliases: ["MODE"],
    category: "bot",
    type: "enum",
    options: ["public", "private"],
    secret: false,
    restartRequired: false,
    description: "'public' lets everyone use commands; 'private' restricts to owner/sudo.",
  },
  LANGUAGE: {
    label: "Bot Language",
    category: "bot",
    type: "enum",
    options: ["english", "malayalam", "manglish"],
    secret: false,
    restartRequired: true,
    description: "Default response language pack.",
  },
  PORT: {
    label: "HTTP Server Port",
    category: "env",
    type: "number",
    min: 1,
    max: 65535,
    secret: false,
    restartRequired: true,
    description: "Port bound by the Express dashboard and health-check server.",
  },
  TIMEZONE: {
    label: "Timezone",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "IANA timezone (e.g. Asia/Kolkata).",
  },

  // Bot Branding & Metadata
  BOT_INFO: {
    label: "Bot Info Metadata",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Formatted as BotName;OwnerName;ImageOrVideoURL.",
  },
  STICKER_DATA: {
    label: "Sticker Pack Metadata",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Formatted as PackName;AuthorName.",
  },
  AUDIO_DATA: {
    label: "Audio Metadata",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Formatted as Title;Artist;ThumbnailURL.",
  },
  MENU_FONT: {
    label: "Menu Font Style",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Font style preset for bot menus (e.g. tiny, serif_B).",
  },
  PING: {
    label: "Ping Label",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Label prefix returned by the .ping command.",
  },
  ALIVE_DATA: {
    label: "Alive Message Template",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Custom .alive message template.",
  },

  // Automation, Status & Call Protection
  ALWAYS_ONLINE: {
    label: "Always Online",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Keep WhatsApp presence marked online continuously.",
  },
  AUTO_STATUS_VIEW: {
    label: "Auto Status View",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Automatically mark incoming WhatsApp statuses as viewed.",
  },
  STATUS_REACTION: {
    label: "Auto Status Like",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Automatically react to readable incoming statuses.",
  },
  STATUS_REACTION_EMOJI: {
    label: "Status Reaction Emojis",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Comma-separated emojis picked randomly for status reactions.",
  },
  STATUS_REPLY: {
    label: "Auto Status Reply",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Send a text reply after viewing a status.",
  },
  STATUS_REPLY_MSG: {
    label: "Status Reply Message",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Message sent when Auto Status Reply is enabled.",
  },
  REJECT_CALL: {
    label: "Auto Call Reject",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Automatically reject calls from non-allowed users.",
  },
  REJECT_CALL_TXT: {
    label: "Send Call Reject Message",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Send a notice after rejecting a call.",
  },
  REJECT_CALL_MSG: {
    label: "Call Reject Message",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Message sent when rejecting calls.",
  },
  CALL_BLOCK: {
    label: "Auto Block Callers",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Automatically block callers after rejecting their call.",
  },
  ALLOWED_CALLS: {
    label: "Allowed Call Numbers",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    validate: (v) => /^[0-9,\s]*$/.test(v) || "Must contain comma-separated phone digits only.",
    description: "Extra numbers permitted to call without auto-rejection.",
  },
  DISABLE_PM: {
    label: "Disable Bot in PM",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Ignore commands in private direct messages.",
  },
  READ_MESSAGES: {
    label: "Auto Read Messages",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Automatically send read receipts for incoming chats.",
  },
  START_MSG: {
    label: "Startup Notification",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: true,
    description: "Send summary message to owner when WhatsApp connects.",
  },
  LOGS: {
    label: "Console Message Logs",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Log incoming message summaries to console and Log Viewer.",
  },

  // AI Chatbot & Downloaders
  GROQ_API_KEY: {
    label: "Groq AI API Key",
    aliases: ["API_KEY"],
    category: "env",
    type: "string",
    secret: true,
    restartRequired: false,
    description: "API key for Groq LLM chatbot responses.",
  },
  GROQ_MODEL: {
    label: "Groq Model",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Model ID used by Groq AI chatbot.",
  },
  CHATBOT_PRIVATE_ENABLED: {
    label: "Chatbot in Private Chats",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Enable AI auto-reply in DMs.",
  },
  CHATBOT_GROUP_ENABLED: {
    label: "Chatbot in Groups",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Enable AI auto-reply in groups when mentioned/replied.",
  },
  YT_COOKIE: {
    label: "YouTube Cookies",
    category: "env",
    type: "string",
    secret: true,
    restartRequired: false,
    description: "Raw cookie string or path to Netscape cookies.txt for yt-dlp/Innertube.",
  },
  MAX_YT_DURATION: {
    label: "Max YouTube Duration",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Maximum allowed YouTube duration (e.g. 4h, 30m).",
  },
  MAX_YT_SIZE: {
    label: "Max YouTube File Size",
    category: "bot",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Maximum media download size (e.g. 250MB).",
  },
  AUTODL: {
    label: "Auto-DL Media Links",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Automatically download supported media URLs posted in chats.",
  },
  AUTODL_ALL_GROUPS: {
    label: "Auto-DL All Groups",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Enable Auto-DL globally across all groups.",
  },
  AUTODL_ALL_DMS: {
    label: "Auto-DL All DMs",
    category: "bot",
    type: "boolean",
    secret: false,
    restartRequired: false,
    description: "Enable Auto-DL globally across all DMs.",
  },

  // Hosting Provider Integration Keys
  KOYEB_API_KEY: {
    label: "Koyeb API Key",
    category: "env",
    type: "string",
    secret: true,
    restartRequired: false,
    description: "Used for Koyeb cloud env sync and redeploys.",
  },
  KOYEB_SERVICE_NAME: {
    label: "Koyeb Service Name",
    category: "env",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Service name on Koyeb.",
  },
  RENDER_API_KEY: {
    label: "Render API Key",
    category: "env",
    type: "string",
    secret: true,
    restartRequired: false,
    description: "Used for Render cloud env sync and deploys.",
  },
  RENDER_APP_NAME: {
    label: "Render Service Name",
    category: "env",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "Web service name on Render.",
  },
  HEROKU_API_KEY: {
    label: "Heroku API Key",
    category: "env",
    type: "string",
    secret: true,
    restartRequired: false,
    description: "Used for Heroku Config Vars sync.",
  },
  HEROKU_APP_NAME: {
    label: "Heroku App Name",
    category: "env",
    type: "string",
    secret: false,
    restartRequired: false,
    description: "App name on Heroku.",
  },
};

const ALIAS_MAP = {};
for (const [canonical, def] of Object.entries(CONFIG_SCHEMA)) {
  if (Array.isArray(def.aliases)) {
    for (const alias of def.aliases) {
      ALIAS_MAP[alias] = canonical;
    }
  }
}

const pendingRestartKeys = new Set();
let persistedOverrides = {};

function resolveCanonicalKey(rawKey) {
  const upper = String(rawKey || "").trim().toUpperCase();
  return ALIAS_MAP[upper] || upper;
}

function getEffectiveRawValue(key) {
  if (Object.prototype.hasOwnProperty.call(persistedOverrides, key)) {
    return persistedOverrides[key];
  }
  if (config[key] !== undefined && config[key] !== "") {
    return config[key];
  }
  if (process.env[key] !== undefined && process.env[key] !== "") {
    return process.env[key];
  }
  if (config[key] !== undefined) {
    return config[key];
  }
  return "";
}

function coerceAndValidate(key, rawValue) {
  const def = CONFIG_SCHEMA[key];
  if (!def) {
    return { ok: false, error: `Unsupported configuration key '${key}'. Only allowlisted bot variables can be managed.` };
  }

  if (def.type === "boolean") {
    const str = String(rawValue).trim().toLowerCase();
    if (str !== "true" && str !== "false" && typeof rawValue !== "boolean") {
      return { ok: false, error: `${key} must be a boolean ('true' or 'false').` };
    }
    const boolVal = rawValue === true || str === "true";
    return { ok: true, typedValue: boolVal, stringValue: boolVal ? "true" : "false" };
  }

  if (def.type === "number") {
    const num = Number(rawValue);
    if (!Number.isInteger(num) || (def.min !== undefined && num < def.min) || (def.max !== undefined && num > def.max)) {
      return { ok: false, error: `${key} must be an integer between ${def.min ?? 0} and ${def.max ?? 999999}.` };
    }
    return { ok: true, typedValue: num, stringValue: String(num) };
  }

  const strVal = String(rawValue ?? "").trim();
  if (def.type === "enum" && Array.isArray(def.options)) {
    const normalized = strVal.toLowerCase();
    if (!def.options.includes(normalized)) {
      return { ok: false, error: `${key} must be one of: ${def.options.join(", ")}.` };
    }
    return { ok: true, typedValue: normalized, stringValue: normalized };
  }

  if (typeof def.validate === "function") {
    const result = def.validate(strVal);
    if (result !== true) {
      return { ok: false, error: typeof result === "string" ? result : `Invalid value for ${key}.` };
    }
  }

  if (strVal.length > 4096) {
    return { ok: false, error: `${key} exceeds maximum length (4096 characters).` };
  }

  return { ok: true, typedValue: strVal, stringValue: strVal };
}

function applyRuntimeValue(key, typedValue, stringValue) {
  const def = CONFIG_SCHEMA[key];
  if (!def) return;
  process.env[key] = stringValue;
  if (key === "REJECT_CALL_TXT") {
    config[key] = stringValue;
  } else if (def.type === "boolean" || def.type === "number") {
    config[key] = typedValue;
  } else {
    config[key] = stringValue;
  }
}

async function applyPersistedConfigOnBoot() {
  try {
    const loaded = await loadPersistedSettings();
    persistedOverrides = { ...loaded };
    for (const [key, rawVal] of Object.entries(loaded)) {
      if (!CONFIG_SCHEMA[key]) continue;
      const check = coerceAndValidate(key, rawVal);
      if (check.ok) {
        applyRuntimeValue(key, check.typedValue, check.stringValue);
      }
    }
    return Object.keys(loaded).length;
  } catch (err) {
    console.error("[Dashboard] Failed to restore persisted settings:", err.message);
    return 0;
  }
}

function getConfigSnapshot() {
  const items = [];
  for (const [key, def] of Object.entries(CONFIG_SCHEMA)) {
    const raw = getEffectiveRawValue(key);
    const configured = raw !== undefined && raw !== null && String(raw) !== "";
    const displayValue = def.secret ? maskSecret(raw) : (def.type === "boolean" ? String(raw === true || raw === "true") : String(raw));

    items.push({
      key,
      label: def.label,
      aliases: def.aliases || [],
      category: def.category,
      type: def.type,
      options: def.options || null,
      secret: Boolean(def.secret),
      configured,
      value: displayValue,
      persistedInDb: Object.prototype.hasOwnProperty.call(persistedOverrides, key),
      restartRequired: Boolean(def.restartRequired),
      pendingRestart: pendingRestartKeys.has(key),
      description: def.description,
    });
  }

  return {
    items,
    dbConnected: isDbConnected(),
    pendingRestartKeys: [...pendingRestartKeys],
    restartRequired: pendingRestartKeys.size > 0,
  };
}

function revealSecretValue(rawKey) {
  const key = resolveCanonicalKey(rawKey);
  const def = CONFIG_SCHEMA[key];
  if (!def) return { ok: false, error: "Unsupported configuration key." };
  const raw = getEffectiveRawValue(key);
  return { ok: true, key, value: String(raw ?? "") };
}

async function updateConfig(updates = {}, options = {}) {
  if (!updates || typeof updates !== "object" || Array.isArray(updates)) {
    return { ok: false, status: 400, error: "Payload must be an object of key/value pairs." };
  }

  const entries = Object.entries(updates);
  if (entries.length === 0) {
    return { ok: false, status: 400, error: "No configuration updates provided." };
  }

  const validated = [];
  for (const [rawKey, rawVal] of entries) {
    const key = resolveCanonicalKey(rawKey);
    const check = coerceAndValidate(key, rawVal);
    if (!check.ok) {
      return { ok: false, status: 400, error: check.error };
    }
    validated.push({ key, ...check, def: CONFIG_SCHEMA[key] });
  }

  const dbAvailable = isDbConnected();
  const provider = options.provider || new ProviderIntegration();
  const syncProvider = Boolean(options.syncProvider);

  const savedKeys = [];
  const restartKeys = [];
  const providerResults = {};

  for (const item of validated) {
    applyRuntimeValue(item.key, item.typedValue, item.stringValue);
    if (dbAvailable) {
      const ok = await savePersistedSetting(item.key, item.stringValue).catch(() => false);
      if (ok) persistedOverrides[item.key] = item.stringValue;
    }
    if (item.def.restartRequired) {
      pendingRestartKeys.add(item.key);
      restartKeys.push(item.key);
    }
    if (syncProvider) {
      providerResults[item.key] = await provider.syncVariable(item.key, item.stringValue);
    }
    savedKeys.push(item.key);
  }

  return {
    ok: true,
    savedKeys,
    persistedToDb: dbAvailable,
    persistenceNotice: dbAvailable
      ? "Saved to persistent MongoDB storage."
      : "MongoDB is currently disconnected; changes applied in memory only and may reset on restart.",
    restartRequired: restartKeys.length > 0 || pendingRestartKeys.size > 0,
    restartKeys,
    pendingRestartKeys: [...pendingRestartKeys],
    providerResults: syncProvider ? providerResults : undefined,
  };
}

async function removeConfigVariable(rawKey, options = {}) {
  const key = resolveCanonicalKey(rawKey);
  const def = CONFIG_SCHEMA[key];
  if (!def) {
    return { ok: false, status: 400, error: "Unsupported configuration key." };
  }
  if (["SESSION_ID", "SUDO"].includes(key)) {
    return { ok: false, status: 400, error: `${key} is required and cannot be deleted.` };
  }

  delete persistedOverrides[key];
  const deletedFromDb = await deletePersistedSetting(key).catch(() => false);

  if (def.type === "boolean") {
    config[key] = false;
    process.env[key] = "false";
  } else {
    config[key] = "";
    delete process.env[key];
  }

  if (def.restartRequired) pendingRestartKeys.add(key);

  let providerResult;
  if (options.syncProvider) {
    const provider = options.provider || new ProviderIntegration();
    providerResult = await provider.deleteVariable(key);
  }

  return {
    ok: true,
    key,
    deletedFromDb,
    restartRequired: pendingRestartKeys.size > 0,
    pendingRestartKeys: [...pendingRestartKeys],
    providerResult,
  };
}

module.exports = {
  CONFIG_SCHEMA,
  resolveCanonicalKey,
  applyPersistedConfigOnBoot,
  getConfigSnapshot,
  revealSecretValue,
  updateConfig,
  removeConfigVariable,
};
