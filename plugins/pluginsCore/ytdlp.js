const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const ytEngine = require("./youtubeEngine");
const ytHelpers = require("./youtube");

const ytmp4Sessions = new Map();

async function getYouTubeQualities(videoUrl) {
  const { args: cookieArgs, cleanup } = await ytEngine.getYtdlpCookieArgs();
  try {
    return await new Promise((resolve, reject) => {
      const args = [
        "--no-playlist",
        "--js-runtimes",
        "node",
        ...cookieArgs,
        "--no-warnings",
        "--dump-json",
        videoUrl,
      ];
      execFile(ytEngine.resolveYtDlpBin(), args, { maxBuffer: 1024 * 1024 * 30 }, (error, stdout, stderr) => {
        if (error) return reject(new Error(stderr || error.message));
        try {
          const info = JSON.parse(stdout);
          const formats = info.formats || [];
          const heights = [
            ...new Set(
              formats
                .filter((f) => f.vcodec && f.vcodec !== "none" && typeof f.height === "number" && f.height >= 144)
                .map((f) => f.height)
            ),
          ].sort((a, b) => b - a);
          const qualities = heights.map((h) => ({ label: `${h}p`, height: h }));
          resolve({
            title: info.title || "YouTube Video",
            duration: info.duration,
            thumbnail: info.thumbnail,
            qualities: qualities.length > 0 ? qualities : [{ label: "720p", height: 720 }, { label: "360p", height: 360 }],
          });
        } catch (parseErr) {
          reject(parseErr);
        }
      });
    });
  } finally {
    await cleanup();
  }
}

async function downloadAndSendVideo({ m, client, videoUrl, quality, title }) {
  await m.reply(`_Downloading *${title || "video"}* in ${quality.label}... Please wait._`);

  let tempDir = null;
  try {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ytmp4-"));
    const outputPath = path.join(tempDir, "%(title)s.%(ext)s");
    const height = quality.height;
    const formatString = `bestvideo[height<=${height}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${height}]+bestaudio/best[height<=${height}]/best`;

    const { args: cookieArgs, cleanup: cleanupCookies } = await ytEngine.getYtdlpCookieArgs();
    const ytArgs = [
      "--no-update",
      "--no-warnings",
      "--no-playlist",
      "--js-runtimes",
      "node",
      ...cookieArgs,
      "-f",
      formatString,
      "--merge-output-format",
      "mp4",
      "-o",
      outputPath,
      videoUrl,
    ];

    try {
      await new Promise((resolve, reject) => {
        execFile(ytEngine.resolveYtDlpBin(), ytArgs, { maxBuffer: 1024 * 1024 * 50 }, (error, stdout, stderr) => {
          if (error) reject(new Error(stderr || error.message));
          else resolve(stdout);
        });
      });
    } finally {
      await cleanupCookies();
    }

    const files = fs.readdirSync(tempDir);
    const videoFile = files.find((f) => f.endsWith(".mp4"));
    if (!videoFile) throw new Error("No MP4 file produced by yt-dlp");

    const videoPath = path.join(tempDir, videoFile);
    const stats = fs.statSync(videoPath);
    const caption = `_*Downloaded (${quality.label}):* ${title || videoFile.replace(/\.mp4$/i, "")}_`;

    if (stats.size > 95 * 1024 * 1024) {
      await client.sendMessage(
        m.jid,
        {
          document: fs.readFileSync(videoPath),
          mimetype: "video/mp4",
          fileName: `${(title || "video").replace(/[^\w\s.-]/gi, "")}_${quality.label}.mp4`,
          caption,
        },
        { quoted: m }
      );
    } else {
      await client.sendMessage(
        m.jid,
        {
          video: fs.readFileSync(videoPath),
          caption,
        },
        { quoted: m }
      );
    }
  } catch (dlpErr) {
    console.error("yt-dlp download failed, trying Innertube/SABR fallback:", dlpErr.message);
    try {
      const ok = await ytHelpers.sendYoutubeVideo(m, videoUrl, quality?.label || "360p", { client });
      if (ok) return;
      throw new Error("Innertube/SABR fallback failed");
    } catch (fallbackErr) {
      await m.reply("_Error downloading video: " + (fallbackErr.message || dlpErr.message) + "_");
    }
  } finally {
    if (tempDir && fs.existsSync(tempDir)) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {}
    }
  }
}

module.exports = {
  ytmp4Sessions,
  getYouTubeQualities,
  downloadAndSendVideo,
};
