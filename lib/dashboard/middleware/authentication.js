const crypto = require("crypto");
const { getAuthRecord, saveAuthRecord, isDbConnected } = require("../../database/dashboard");

const COOKIE_NAME = "xbot_dash_session";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

let cachedAuth = {
  passwordHash: null,
  sessionSecret: process.env.DASHBOARD_SESSION_SECRET || null,
  loadedFromDb: false,
};

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!password || !storedHash || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  const keyBuf = Buffer.from(keyHex, "hex");
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function getSessionSecret() {
  if (!cachedAuth.sessionSecret) {
    cachedAuth.sessionSecret = crypto.randomBytes(32).toString("hex");
  }
  return cachedAuth.sessionSecret;
}

async function ensureAuthLoaded() {
  if (process.env.DASHBOARD_PASSWORD) {
    const envPass = String(process.env.DASHBOARD_PASSWORD).trim();
    if (envPass && (!cachedAuth.passwordHash || cachedAuth.envSource !== envPass)) {
      cachedAuth.passwordHash = hashPassword(envPass);
      cachedAuth.envSource = envPass;
    }
    if (!cachedAuth.sessionSecret && isDbConnected()) {
      const rec = await getAuthRecord().catch(() => null);
      if (rec?.sessionSecret) cachedAuth.sessionSecret = rec.sessionSecret;
    }
    return;
  }

  if (!cachedAuth.loadedFromDb && isDbConnected()) {
    const rec = await getAuthRecord().catch(() => null);
    if (rec?.passwordHash) {
      cachedAuth.passwordHash = rec.passwordHash;
      if (rec.sessionSecret) cachedAuth.sessionSecret = rec.sessionSecret;
    }
    cachedAuth.loadedFromDb = true;
  }
}

async function isSetupRequired() {
  await ensureAuthLoaded();
  return !cachedAuth.passwordHash;
}

async function setupOwnerPassword(password) {
  await ensureAuthLoaded();
  if (cachedAuth.passwordHash) {
    const err = new Error("Dashboard owner password is already configured.");
    err.status = 403;
    throw err;
  }
  if (!password || String(password).length < 8) {
    const err = new Error("Password must be at least 8 characters long.");
    err.status = 400;
    throw err;
  }

  const passwordHash = hashPassword(password);
  const sessionSecret = getSessionSecret();
  cachedAuth.passwordHash = passwordHash;
  cachedAuth.loadedFromDb = true;

  const persisted = await saveAuthRecord({ passwordHash, sessionSecret }).catch(() => false);
  return { persisted };
}

async function changeOwnerPassword(currentPassword, newPassword) {
  await ensureAuthLoaded();
  if (!cachedAuth.passwordHash || !verifyPassword(currentPassword, cachedAuth.passwordHash)) {
    const err = new Error("Current password is incorrect.");
    err.status = 401;
    throw err;
  }
  if (!newPassword || String(newPassword).length < 8) {
    const err = new Error("New password must be at least 8 characters long.");
    err.status = 400;
    throw err;
  }

  const passwordHash = hashPassword(newPassword);
  const sessionSecret = crypto.randomBytes(32).toString("hex");
  cachedAuth.passwordHash = passwordHash;
  cachedAuth.sessionSecret = sessionSecret;
  cachedAuth.envSource = null;

  const persisted = await saveAuthRecord({ passwordHash, sessionSecret }).catch(() => false);
  return { persisted };
}

async function authenticateOwner(password) {
  await ensureAuthLoaded();
  if (!cachedAuth.passwordHash) return false;
  return verifyPassword(password, cachedAuth.passwordHash);
}

function signSessionToken() {
  const secret = getSessionSecret();
  const payload = {
    role: "owner",
    exp: Date.now() + SESSION_TTL_MS,
    csrfToken: crypto.randomBytes(24).toString("hex"),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  return { token: `${encoded}.${sig}`, csrfToken: payload.csrfToken, exp: payload.exp };
}

function verifySessionToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;

  const secret = getSessionSecret();
  const expectedSig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!payload || payload.role !== "owner" || typeof payload.exp !== "number" || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const raw = req.headers?.cookie;
  const out = {};
  if (!raw) return out;
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function isSecureRequest(req) {
  if (req.secure) return true;
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  return proto === "https";
}

function setSessionCookie(req, res, token) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isSecureRequest(req) || process.env.NODE_ENV === "production") {
    // Only force Secure flag when served over HTTPS (allows local http://localhost testing safely)
    if (isSecureRequest(req)) parts.push("Secure");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

async function attachAuthSession(req, res, next) {
  await ensureAuthLoaded();
  const cookies = parseCookies(req);
  const token = cookies[COOKIE_NAME];
  req.authSession = verifySessionToken(token);
  next();
}

function requireAuth(req, res, next) {
  if (!req.authSession) {
    return res.status(401).json({ ok: false, error: "Authentication required." });
  }
  next();
}

function resetAuthForTests() {
  cachedAuth = {
    passwordHash: null,
    sessionSecret: process.env.DASHBOARD_SESSION_SECRET || null,
    loadedFromDb: false,
    envSource: null,
  };
}

module.exports = {
  COOKIE_NAME,
  hashPassword,
  verifyPassword,
  isSetupRequired,
  setupOwnerPassword,
  changeOwnerPassword,
  authenticateOwner,
  signSessionToken,
  verifySessionToken,
  setSessionCookie,
  clearSessionCookie,
  attachAuthSession,
  requireAuth,
  resetAuthForTests,
};
