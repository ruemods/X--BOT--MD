const axios = require("axios");
const path = require("path");

async function fetchPluginCode(rawUrl) {
  const url = (rawUrl || "").trim();
  if (!url) return null;

  const axiosOpts = {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      Accept: "*/*",
    },
    timeout: 15000,
    maxRedirects: 10,
  };

  const gistMatch = url.match(/gist\.github(?:usercontent)?\.com\/(?:[^\/]+\/)?([a-f0-9]{20,40})/i);
  if (gistMatch) {
    const gistId = gistMatch[1];
    try {
      const apiRes = await axios.get(`https://api.github.com/gists/${gistId}`, axiosOpts);
      const files = apiRes.data?.files;
      if (files && typeof files === "object") {
        const jsKey = Object.keys(files).find((k) => k.endsWith(".js")) || Object.keys(files)[0];
        const targetFile = files[jsKey];
        if (targetFile) {
          if (!targetFile.truncated && targetFile.content) return targetFile.content;
          if (targetFile.raw_url) {
            const rawRes = await axios.get(targetFile.raw_url, axiosOpts);
            if (rawRes.data && (typeof rawRes.data !== "string" || !rawRes.data.trim().startsWith("<"))) {
              return typeof rawRes.data === "string" ? rawRes.data : JSON.stringify(rawRes.data, null, 2);
            }
          }
        }
      }
    } catch {}

    try {
      let gistRawUrl = url;
      if (!gistRawUrl.includes("/raw")) gistRawUrl = gistRawUrl.replace(/\/?$/, "/raw");
      gistRawUrl = gistRawUrl.replace("gist.githubusercontent.com", "gist.github.com");
      const rawRes = await axios.get(gistRawUrl, axiosOpts);
      if (rawRes.data && (typeof rawRes.data !== "string" || !rawRes.data.trim().startsWith("<"))) {
        return typeof rawRes.data === "string" ? rawRes.data : JSON.stringify(rawRes.data, null, 2);
      }
    } catch {}
  }

  if (url.includes("pastebin.com")) {
    let pbUrl = url;
    if (!pbUrl.includes("/raw/")) pbUrl = pbUrl.replace("pastebin.com/", "pastebin.com/raw/");
    try {
      const pbRes = await axios.get(pbUrl, axiosOpts);
      if (pbRes.data && typeof pbRes.data === "string" && !pbRes.data.trim().startsWith("<")) {
        return pbRes.data;
      }
    } catch {}
  }

  const ghBlobMatch = url.match(/^https?:\/\/github\.com\/([^\/]+)\/([^\/]+)\/(?:blob|raw)\/(?:refs\/heads\/)?([^\/]+)\/(.+)$/i);
  if (ghBlobMatch) {
    const [, owner, repo, branch, filePath] = ghBlobMatch;
    const rawGhUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
    try {
      const ghRes = await axios.get(rawGhUrl, axiosOpts);
      if (ghRes.data && (typeof ghRes.data !== "string" || !ghRes.data.trim().startsWith("<"))) {
        return typeof ghRes.data === "string" ? ghRes.data : JSON.stringify(ghRes.data, null, 2);
      }
    } catch {}
  }

  if (url.includes("raw.githubusercontent.com")) {
    try {
      const ghRes = await axios.get(url, axiosOpts);
      if (ghRes.data && (typeof ghRes.data !== "string" || !ghRes.data.trim().startsWith("<"))) {
        return typeof ghRes.data === "string" ? ghRes.data : JSON.stringify(ghRes.data, null, 2);
      }
    } catch {}
  }

  try {
    const res = await axios.get(url, axiosOpts);
    if (res.status === 200 && res.data) {
      const content = typeof res.data === "string" ? res.data : JSON.stringify(res.data, null, 2);
      if (!content.trim().startsWith("<")) return content;

      const rawBlobMatch = content.match(/"rawBlobUrl":"([^"]+)"/);
      if (rawBlobMatch) {
        let rUrl = rawBlobMatch[1].replace(/\\u0026/g, "&");
        if (rUrl.startsWith("/")) rUrl = "https://github.com" + rUrl;
        const rRes = await axios.get(rUrl, axiosOpts);
        if (rRes.data && (typeof rRes.data !== "string" || !rRes.data.trim().startsWith("<"))) {
          return typeof rRes.data === "string" ? rRes.data : JSON.stringify(rRes.data, null, 2);
        }
      }

      const embMatch = content.match(/<script type="application\/json" data-target="react-app\.embeddedData">([\s\S]*?)<\/script>/);
      if (embMatch) {
        try {
          const parsed = JSON.parse(embMatch[1]);
          const rawLines = parsed?.payload?.blob?.rawLines;
          if (Array.isArray(rawLines) && rawLines.length) return rawLines.join("\n");
        } catch {}
      }

      const rawHrefMatch = content.match(/href="([^"]*\/raw(?:\/[^"]*)?)"/);
      if (rawHrefMatch) {
        let rUrl = rawHrefMatch[1];
        if (rUrl.startsWith("/")) rUrl = new URL(url).origin + rUrl;
        const rRes = await axios.get(rUrl, axiosOpts);
        if (rRes.data && (typeof rRes.data !== "string" || !rRes.data.trim().startsWith("<"))) {
          return typeof rRes.data === "string" ? rRes.data : JSON.stringify(rRes.data, null, 2);
        }
      }

      const codeBlockMatch = content.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i) || content.match(/<code[^>]*>([\s\S]*?)<\/code>/i);
      if (codeBlockMatch) {
        const extracted = codeBlockMatch[1]
          .replace(/<[^>]+>/g, "")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&amp;/g, "&")
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'");
        if (
          extracted.includes("pattern") ||
          extracted.includes("Sparky") ||
          extracted.includes("System") ||
          extracted.includes("Function")
        ) {
          return extracted;
        }
      }
    }
  } catch {}

  return null;
}

function extractPluginName(data, url) {
  const patternMatch = data.match(/(?:pattern|name)\s*:\s*["']([^"'\s\(\?\:\,\/]+)/i);
  if (patternMatch && patternMatch[1]) {
    const clean = patternMatch[1].replace(/[^a-zA-Z0-9_-]/g, "");
    if (clean) return clean;
  }

  try {
    const pathname = new URL(url).pathname;
    const base = path.basename(pathname);
    if (base && base.endsWith(".js") && base.length > 3) {
      const clean = base.replace(/\.js$/, "").replace(/[^a-zA-Z0-9_-]/g, "");
      if (clean) return clean;
    }
  } catch {}

  return `plugin_${Date.now()}`;
}

module.exports = {
  fetchPluginCode,
  extractPluginName,
};
