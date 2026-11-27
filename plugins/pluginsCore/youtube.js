const fs = require("fs");
const path = require("path");

let youtube;
try {
  youtube = require("youtube-sr").default || require("youtube-sr");
} catch (_) {}

const config = require("../../config");
const engine = require("./youtubeEngine");
const { ffmpeg, getTempSubdir, uniqueTempPath, runFfmpeg, removeFiles } = require("./ffmpeg");
const { formatBytes } = require("./utils");
const { isPublicHttpUrl } = require("./validation");
const {
  trackBotMessage,
  isBotSentMessage,
  setReplySession,
  getReplySession,
  hasReplySession,
  deleteReplySession,
  runInChatQueue,
  getClient,
  sendTextMessage,
  editTextMessage,
  statusReporter,
} = require("./messageHelpers");

const VIDEO_SIZE_LIMIT = 150 * 1024 * 1024;
const DEFAULT_MAX_DURATION_MIN = 240;
const DEFAULT_MAX_SIZE_MB = 2000;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
]);

const tempDir = () => getTempSubdir();
const stamp = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function parseSize(size) {
  if (typeof size === "number") return size > 0 ? size : 0;
  const match = String(size ?? "").match(/([\d.]+)\s*(KB|MB|GB)?/i);
  if (!match) return 0;
  const value = parseFloat(match[1]);
  const unit = (match[2] || "").toUpperCase();
  if (unit === "KB") return value * 1024;
  if (unit === "MB") return value * 1024 * 1024;
  if (unit === "GB") return value * 1024 * 1024 * 1024;
  return value;
}

function parseDurationMinutes(raw, fallbackMin) {
  const str = String(raw ?? "").trim();
  if (!str) return fallbackMin;
  const match = str.match(/^([\d.]+)\s*(h|m|s)?$/i);
  if (!match) return fallbackMin;
  const val = parseFloat(match[1]);
  if (!(val > 0)) return fallbackMin;
  const unit = (match[2] || "m").toLowerCase();
  if (unit === "h") return Math.round(val * 60);
  if (unit === "s") return Math.max(1, Math.ceil(val / 60));
  return Math.round(val);
}

function parseMaxSizeBytes(raw, fallbackMb) {
  const str = String(raw ?? "").trim();
  if (!str) return fallbackMb * 1024 * 1024;
  if (/(KB|MB|GB)/i.test(str)) {
    const parsed = parseSize(str);
    return parsed > 0 ? parsed : fallbackMb * 1024 * 1024;
  }
  const num = parseFloat(str);
  return num > 0 ? num * 1024 * 1024 : fallbackMb * 1024 * 1024;
}

function youtubeUrlFrom(text) {
  const raw = String(text ?? "").match(/\bhttps?:\/\/\S+/i)?.[0];
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw.replace(/[)\]\.,!?>]*$/, ""));
  } catch (_) {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;
  const [first, second] = url.pathname.split("/").filter(Boolean);
  let id = null;
  if (host.endsWith("youtu.be")) id = first;
  else if (first === "watch") id = url.searchParams.get("v");
  else if (["shorts", "live", "embed", "v"].includes(first)) id = second;
  return /^[\w-]{11}$/.test(id || "") ? `https://www.youtube.com/watch?v=${id}` : null;
}

function videoIdOf(url) {
  return String(url ?? "").match(/[?&]v=([\w-]{11})/)?.[1] ?? null;
}

function idFrom(input) {
  const text = String(input ?? "").trim();
  if (/^[\w-]{11}$/.test(text)) return text;
  const id = videoIdOf(youtubeUrlFrom(text) || text);
  if (!id) throw new Error("Not a YouTube video link");
  return id;
}

function durationSeconds(info) {
  for (const value of [info?.lengthSeconds, info?.durationSeconds, info?.duration]) {
    if (typeof value === "number" && value > 0) return value;
    if (typeof value === "string" && /^\d+(:\d+){0,2}$/.test(value.trim())) {
      return value.trim().split(":").reduce((total, part) => total * 60 + Number(part), 0);
    }
  }
  return null;
}

function limitError(message) {
  const error = new Error(message);
  error.code = "YT_LIMIT";
  return error;
}

function assertWithinLimits(info, formats = []) {
  const maxMinutes = parseDurationMinutes(config.MAX_YT_DURATION, DEFAULT_MAX_DURATION_MIN);
  const maxBytes = parseMaxSizeBytes(config.MAX_YT_SIZE, DEFAULT_MAX_SIZE_MB);
  const maxMb = Math.round(maxBytes / (1024 * 1024));
  const seconds = durationSeconds(info);
  if (seconds && seconds > maxMinutes * 60) {
    throw limitError(`Video is too long (${Math.ceil(seconds / 60)} min). The limit is ${maxMinutes} min.`);
  }
  const size = formats.reduce((total, f) => total + parseSize(f?.size), 0);
  if (size > maxBytes) {
    throw limitError(`Video is too big (${formatBytes(size)}). The limit is ${maxMb} MB.`);
  }
}

function isRestrictedVideo(info) {
  return Boolean(info?.isRestricted);
}

const heightOf = (quality) => parseInt(String(quality || "").match(/(\d+)p/)?.[1] || 0, 10);

async function getVideoInfo(url) {
  const videoId = idFrom(url);
  const info = await engine.getInfo(videoId);
  const { pickVideo, pickAudio, labelOf } = engine._internals;

  const labels = [...new Set(info.formats.filter((f) => f.hasVideo).map(labelOf).filter(Boolean))];
  const formats = labels
    .sort((a, b) => heightOf(b) - heightOf(a))
    .map((quality) => ({ type: "video", quality, size: pickVideo(info.formats, quality)?.size || 0, hasAudio: false }));
  const audio = pickAudio(info.formats);
  if (audio) formats.push({ type: "audio", quality: audio.audioQuality, size: audio.size, hasAudio: true });

  return {
    videoId,
    title: info.title,
    lengthSeconds: info.duration || null,
    views: info.views,
    isLive: info.isLive,
    thumbnail: info.thumbnail,
    channel: { name: info.author },
    formats,
  };
}

function muxTracks(dl, output) {
  const command = ffmpeg()
    .input(dl.videoPath)
    .input(dl.audioPath)
    .outputOptions(["-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-movflags", "+faststart"]);
  return runFfmpeg(command, output);
}

async function downloadVideo(url, quality = "360p") {
  if (!ffmpeg) throw new Error("ffmpeg is required to download videos");
  const info = await getVideoInfo(url);
  const target = /p$/i.test(String(quality)) ? String(quality).toLowerCase() : `${quality}p`;
  const videos = info.formats.filter((f) => f.type === "video");
  assertWithinLimits(info, [
    videos.find((f) => f.quality === target) || videos.at(-1),
    info.formats.find((f) => f.type === "audio"),
  ]);

  const dl = await engine.download(info.videoId, "video", target);
  if (dl.preMuxed && dl.videoPath) {
    return { path: dl.videoPath, title: info.title, quality: dl.quality || target, playable: true };
  }
  const output = path.join(tempDir(), `video_${stamp()}.mp4`);
  try {
    await muxTracks(dl, output);
  } catch (err) {
    await fs.promises.unlink(output).catch(() => {});
    throw err;
  } finally {
    await Promise.all([dl.videoPath, dl.audioPath].map((f) => fs.promises.unlink(f).catch(() => {})));
  }
  return { path: output, title: info.title, quality: dl.quality || target, playable: Boolean(dl.videoMime?.includes("avc1")) };
}

async function downloadAudio(url, { best = false, onInfo } = {}) {
  const info = await getVideoInfo(url);
  assertWithinLimits(info, [info.formats.find((f) => f.type === "audio")]);
  if (onInfo) await onInfo(info);
  const dl = await engine.download(info.videoId, "audio", undefined, { bestAudio: best });
  return { path: dl.audioPath, title: info.title, info };
}

async function searchYoutube(query, limit = 10) {
  try {
    const innertubeResults = await engine.search(query, limit);
    if (innertubeResults && innertubeResults.length) {
      return innertubeResults;
    }
  } catch (err) {
    console.error("Innertube search failed, trying youtube-sr:", err.message);
  }
  if (youtube) {
    try {
      const results = await youtube.search(query, { limit, type: "video" });
      if (results?.length) {
        return results.map((video) => ({
          id: video.id,
          title: video.title,
          url: video.url,
          duration: video.durationFormatted,
          thumbnail: video.thumbnail?.url,
          views: video.views,
          uploadedAt: video.uploadedAt,
          channel: {
            name: video.channel?.name,
            url: video.channel?.url,
          },
        }));
      }
    } catch (err) {
      console.error("youtube-sr search failed:", err.message);
    }
  }
  return [];
}

function qualityOptions(info) {
  const videoFormats = (info.formats || [])
    .filter((f) => f.type === "video" && f.quality)
    .sort((a, b) => parseInt(b.quality.match(/(\d+)/)?.[1] || 0, 10) - parseInt(a.quality.match(/(\d+)/)?.[1] || 0, 10));
  const qualities = [...new Set(videoFormats.map((f) => f.quality))];
  if (!qualities.length) return null;
  const audioFormat = (info.formats || []).find((f) => f.type === "audio");
  const audioSize = parseSize(audioFormat?.size);
  const options = qualities.map((quality) => {
    const videoSize = parseSize(videoFormats.find((f) => f.quality === quality).size);
    return { quality, size: videoSize && audioSize ? videoSize + audioSize : 0 };
  });
  if (audioFormat) options.push({ audio: true, size: audioSize || 0 });
  return options;
}

function qualityMenuText(info, videoId) {
  const options = qualityOptions(info);
  if (!options) return null;
  let text = `_*Select Video Quality*_\n\n_*${info.title}*_\n\n(${videoId})\n\n`;
  options.forEach((o, index) => {
    const label = o.audio ? "Audio Only" : o.quality;
    text += `*${index + 1}.* _*${label}*_${o.size ? ` ~ _${formatBytes(o.size)}_` : ""}\n`;
  });
  return `${text}\n_Reply with a number to download_`;
}

async function fetchCover(thumbnail, files) {
  try {
    if (!(await isPublicHttpUrl(thumbnail))) return null;
    const res = await fetch(thumbnail, { signal: AbortSignal.timeout(10000) });
    if (!res.ok || !String(res.headers.get("content-type")).startsWith("image/")) return null;
    const data = Buffer.from(await res.arrayBuffer());
    if (!data.length || data.length > 5 * 1024 * 1024) return null;
    const file = uniqueTempPath("yt_cover.jpg");
    files.push(file);
    await fs.promises.writeFile(file, data);
    return file;
  } catch (_) {
    return null;
  }
}

async function tagAudio(input, tags, files, { keepOpus = false } = {}) {
  const aac = !input.endsWith(".webm");
  if (!aac && keepOpus && ffmpeg) {
    const output = uniqueTempPath("yt_audio.opus");
    files.push(output);
    const command = ffmpeg(input).outputOption("-map", "0:a").outputOption("-c:a", "copy");
    for (const key of ["title", "artist", "album"]) {
      if (tags?.[key]) command.outputOption("-metadata", `${key}=${tags[key]}`);
    }
    try {
      await runFfmpeg(command, output);
      return { path: output, ext: "opus", mimetype: "audio/ogg; codecs=opus" };
    } catch (err) {
      console.error("opus remux failed:", err.message);
    }
  }
  const original = aac
    ? { path: input, ext: "m4a", mimetype: "audio/mp4" }
    : { path: input, ext: "webm", mimetype: "audio/webm" };
  if (!ffmpeg) return original;
  const result = aac ? { ext: "m4a", mimetype: "audio/mp4" } : { ext: "mp3", mimetype: "audio/mpeg" };
  const cover = tags?.thumbnail ? await fetchCover(tags.thumbnail, files) : null;
  for (const withCover of cover ? [true, false] : [false]) {
    const output = uniqueTempPath(`yt_audio.${result.ext}`);
    files.push(output);
    const command = ffmpeg(input).outputOption("-map", "0:a");
    if (aac) command.outputOption("-c:a", "copy");
    else command.outputOption("-c:a", "libmp3lame").outputOption("-q:a", "2").outputOption("-id3v2_version", "3");
    if (withCover) {
      command.input(cover).outputOption("-map", "1:v");
      if (aac) command.outputOption("-c:v", "copy").outputOption("-disposition:v:0", "attached_pic");
      else {
        command
          .outputOption("-c:v", "mjpeg")
          .outputOption("-metadata:s:v", "title=Album cover")
          .outputOption("-metadata:s:v", "comment=Cover (front)");
      }
    }
    if (aac) command.outputOption("-movflags", "+faststart");
    for (const key of ["title", "artist", "album"]) {
      if (tags?.[key]) command.outputOption("-metadata", `${key}=${tags[key]}`);
    }
    try {
      await runFfmpeg(command, output);
      return { path: output, ...result };
    } catch (err) {
      console.error("audio tagging failed:", err.message);
    }
  }
  return original;
}

function failureText(error) {
  if (!error) return "_Download failed!_";
  if (error.code === "YT_LIMIT") return `_${error.message}_`;
  if (error.code === "YT_IP_BLOCKED") {
    return "_YouTube is blocking this server's IP address right now (HTTP 403). This is often temporary, so try again later. If it keeps happening, this host's IP is likely flagged, and a VPS or another host avoids it._";
  }
  if (error.code === "YT_LOGIN_REQUIRED") {
    return "_YouTube is asking this server to sign in. The owner can fix this with the *ytlogin* command._";
  }
  const message = error.primary || error.message || "";
  if (/LOGIN_REQUIRED|not a bot/i.test(message)) return "_YouTube refused the download (sign-in check). Try *ytlogin* again later._";
  if (/AGE_CHECK_REQUIRED|AGE_VERIFICATION_REQUIRED|confirm your age/i.test(message)) return "_This video is age-restricted._";
  if (/needs to be reloaded/i.test(message)) return "_YouTube rejected the request. Try again later._";
  if (/private video|video unavailable|has been removed|ERROR \(/i.test(message)) return "_This video is unavailable._";
  return "_Download failed!_";
}

const safeFileName = (title) => String(title || "audio").replace(/[\\/:*?"<>|\r\n]+/g, "_").trim().slice(0, 100) || "audio";

async function sendYoutubeAudio(m, url, { asDocument = false, best = false, meta = {}, status = null, client: explicitClient = null } = {}) {
  const client = getClient(m, explicitClient);
  const say = statusReporter(m, status, client);
  const files = [];
  try {
    if (!status) await say("_Fetching info..._");
    const result = await downloadAudio(url, {
      best,
      onInfo: (info) => say(`_Downloading *${info.title}*..._`),
    });
    files.push(result.path);
    const tags = {
      title: meta.title || result.title,
      artist: meta.artist || result.info?.channel?.name,
      album: meta.album,
      thumbnail: meta.thumbnail || result.info?.thumbnail,
    };
    const audio = await tagAudio(result.path, tags, files, { keepOpus: best });
    await say("_Sending audio..._");
    if (!client || typeof client.sendMessage !== "function") {
      throw new Error("WhatsApp client unavailable for media upload");
    }
    const stream = fs.createReadStream(audio.path);
    stream.on("error", () => {});
    try {
      if (asDocument) {
        trackBotMessage(
          await client.sendMessage(
            m.jid,
            {
              document: { stream },
              fileName: `${safeFileName(tags.title)}.${audio.ext}`,
              mimetype: audio.mimetype,
              caption: `_*${tags.title}*_`,
            },
            { quoted: m }
          )
        );
      } else {
        trackBotMessage(
          await client.sendMessage(
            m.jid,
            {
              audio: { stream },
              mimetype: audio.mimetype,
            },
            { quoted: m }
          )
        );
      }
    } finally {
      stream.destroy();
    }
    await say("_Download complete!_");
    return true;
  } catch (error) {
    console.error("YouTube audio error:", error.message);
    await say(failureText(error));
    return false;
  } finally {
    await removeFiles(files);
  }
}

async function sendYoutubeVideo(m, url, quality = "360p", { status = null, client: explicitClient = null } = {}) {
  const client = getClient(m, explicitClient);
  const say = statusReporter(m, status, client);
  const files = [];
  try {
    await say(`_Downloading video at *${quality}*..._`);
    const result = await downloadVideo(url, quality);
    files.push(result.path);
    quality = result.quality || quality;
    await say("_Uploading video..._");
    if (!client || typeof client.sendMessage !== "function") {
      throw new Error("WhatsApp client unavailable for media upload");
    }
    const { size } = await fs.promises.stat(result.path);
    const stream = fs.createReadStream(result.path);
    stream.on("error", () => {});
    try {
      if (size > VIDEO_SIZE_LIMIT || !result.playable) {
        trackBotMessage(
          await client.sendMessage(
            m.jid,
            {
              document: { stream },
              fileName: `${safeFileName(result.title)}.mp4`,
              mimetype: "video/mp4",
              caption: `_*${result.title}*_\n\n_File size: ${formatBytes(size)}_\n_Quality: ${quality}_`,
            },
            { quoted: m }
          )
        );
      } else {
        trackBotMessage(
          await client.sendMessage(
            m.jid,
            {
              video: { stream },
              caption: `_*${result.title}*_\n\n_Quality: ${quality}_`,
            },
            { quoted: m }
          )
        );
      }
    } finally {
      stream.destroy();
    }
    await say("_Download complete!_");
    return true;
  } catch (error) {
    console.error("YouTube video error:", error.message);
    await say(failureText(error));
    return false;
  } finally {
    await removeFiles(files);
  }
}

module.exports = {
  VIDEO_SIZE_LIMIT,
  downloadVideo,
  downloadAudio,
  isRestrictedVideo,
  searchYoutube,
  getVideoInfo,
  sendYoutubeAudio,
  sendYoutubeVideo,
  youtubeUrlFrom,
  videoIdOf,
  idFrom,
  assertWithinLimits,
  qualityMenuText,
  qualityOptions,
  formatBytes,
  parseSize,
  failureText,
  tagAudio,
  fetchCover,
  isPublicHttpUrl,
  runInChatQueue,
  setReplySession,
  getReplySession,
  hasReplySession,
  deleteReplySession,
  trackBotMessage,
  isBotSentMessage,
  sendTextMessage,
  editTextMessage,
  uniqueTempPath,
  getTempSubdir,
  runFfmpeg,
};
