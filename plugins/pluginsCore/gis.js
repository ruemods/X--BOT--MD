const GOOGLE_IMG_REGEX = /\["(\bhttps?:\/\/[^"]+)",(\d+),(\d+)\],null/g;
const BING_IMG_REGEX = /murl&quot;:&quot;(https?:\/\/[^&"]+)&quot;/g;
const DEFAULT_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function decodeBasicEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/\\u0026/g, "&")
    .replace(/\\u003d/g, "=");
}

async function fetchGoogleImages(searchTerm, limit, options = {}) {
  const { query = {}, userAgent = DEFAULT_UA } = options;
  try {
    const body = await fetch(
      `https://www.google.com/search?${new URLSearchParams({
        ...query,
        udm: "2",
        tbm: "isch",
        q: searchTerm,
      })}`,
      { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(15000) }
    ).then((res) => res.text());

    GOOGLE_IMG_REGEX.lastIndex = 0;
    const urls = [];
    let match;
    while ((match = GOOGLE_IMG_REGEX.exec(body))) {
      const candidate = decodeBasicEntities(match[1]);
      if (!urls.includes(candidate)) urls.push(candidate);
      if (limit && urls.length >= limit) break;
    }
    return urls;
  } catch {
    return [];
  }
}

async function fetchBingImages(searchTerm, limit = 10, options = {}) {
  const { userAgent = DEFAULT_UA, page = 0 } = options;
  const fetchCount = Math.max(15, Math.min(35, limit || 15));
  const first = page > 0 ? page * fetchCount + 1 : 1;
  try {
    const body = await fetch(
      `https://www.bing.com/images/async?${new URLSearchParams({
        q: searchTerm,
        first: String(first),
        count: String(fetchCount),
        adlt: "moderate",
      })}`,
      { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(15000) }
    ).then((res) => res.text());

    BING_IMG_REGEX.lastIndex = 0;
    const urls = [];
    let match;
    while ((match = BING_IMG_REGEX.exec(body))) {
      const candidate = decodeBasicEntities(match[1]);
      if (!/lookaside\.fbsbx\.com/i.test(candidate) && !urls.includes(candidate)) {
        urls.push(candidate);
      }
      if (limit && urls.length >= limit) break;
    }
    return urls;
  } catch {
    return [];
  }
}

async function gis(searchTerm, limit = 5, options = {}) {
  if (!searchTerm || typeof searchTerm !== "string") return [];
  if (typeof options !== "object" || options === null) return [];

  const googleUrls = await fetchGoogleImages(searchTerm, limit, options);
  if (googleUrls.length > 0) return googleUrls;

  return await fetchBingImages(searchTerm, limit, options);
}

async function pinterestSearch(searchTerm, limit = 5, options = {}) {
  if (!searchTerm || typeof searchTerm !== "string") return [];
  if (typeof options !== "object" || options === null) return [];

  const query = `pinterest ${searchTerm}`;
  const urls = await gis(query, Math.max(limit * 2, 10), options);
  const pinUrls = urls.filter((u) => u.includes("pinimg.com"));
  return (pinUrls.length ? pinUrls : urls).slice(0, limit);
}

module.exports = { gis, pinterestSearch };
