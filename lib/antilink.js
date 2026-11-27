const { transformData } = require("./database");

const urlPattern = /(?:(http|https):\/\/)?(?:[\w-]+\.)+([\w.@?^=%&:\/~+#-]*[\w@?^=%&\/~+#-])?\b/gi;
const emailPattern = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/;
const numberPattern = /^[0-9]/;

function normalizeUrl(url) {
  return url.replace(/\./g, 'dot').replace(/\//g, 'slash').replace(/:/g, 'colon');
}

function isUrlAllowed(urls, allowedPatterns = [], disallowedPatterns = []) {
  let allowed = 0;
  let disallowed = 0;

  urls.forEach((url) => {
    const normalizedUrl = normalizeUrl(url);
    if (allowedPatterns.some((p) => new RegExp(normalizeUrl(p), 'iu').test(normalizedUrl))) {
      allowed++;
    }
    if (disallowedPatterns.some((p) => new RegExp(normalizeUrl(p), 'iu').test(normalizedUrl))) {
      disallowed++;
    }
  });

  return disallowedPatterns.length ? (disallowed > 0 && allowed === 0) : (disallowed > 0 || urls.length !== allowed);
}

const isAntiLink = async (messageText, jid) => {
  if (!messageText) return false;
  const rawUrls = (messageText.match(urlPattern) || []).filter((url) => !numberPattern.test(url) && !emailPattern.test(url));
  if (!rawUrls.length) return false;

  const antilink = await transformData(jid, "antilink");
  if (!antilink || !antilink.enabled) return false;

  const { action, allowedUrls } = antilink;
  if (!allowedUrls || allowedUrls === 'null') return action || "null";

  const allowedPatterns = allowedUrls.split(',').map((p) => p.trim()).filter((p) => !p.startsWith('!'));
  const disallowedPatterns = allowedUrls.split(',').map((p) => p.trim()).filter((p) => p.startsWith('!')).map((p) => p.slice(1));

  const violates = isUrlAllowed(rawUrls, allowedPatterns, disallowedPatterns);
  return violates ? (action || "null") : false;
};

module.exports = { isAntiLink };

