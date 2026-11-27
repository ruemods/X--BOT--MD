const dns = require("node:dns").promises;
const net = require("node:net");
const config = require("../../config");
const { commands } = require("../../lib/plugins");

function isPrivateV4(address) {
  const [a, b] = address.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

function isPrivateAddress(address) {
  if (net.isIPv4(address)) return isPrivateV4(address);
  const v6 = address.toLowerCase().split("%")[0];
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateV4(mapped[1]);
  const hex = v6.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return isPrivateV4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  return (
    v6 === "::" ||
    v6 === "::1" ||
    /^f[cd]/.test(v6) ||
    /^fe[89ab]/.test(v6) ||
    v6.startsWith("ff")
  );
}

async function isPublicHttpUrl(urlString) {
  let url;
  try {
    url = new URL(urlString);
  } catch (_) {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost")) return false;
  if (net.isIP(host)) return !isPrivateAddress(host);
  try {
    const addresses = await dns.lookup(host, { all: true });
    return addresses.length > 0 && addresses.every((a) => !isPrivateAddress(a.address));
  } catch (_) {
    return false;
  }
}

function isBotCommand(text) {
  if (!text || typeof text !== "string") return false;
  const clean = text.trim();

  const handlers = (config.HANDLERS || ".").trim();
  if (handlers !== "false") {
    const prefixes = handlers.split("");
    if (prefixes.some((p) => clean.startsWith(p))) {
      return true;
    }
  }

  return commands.some((c) => c.name && c.name instanceof RegExp && c.name.test(clean));
}

module.exports = {
  isPrivateV4,
  isPrivateAddress,
  isPublicHttpUrl,
  isBotCommand,
};
