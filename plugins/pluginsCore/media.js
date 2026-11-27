const fs = require("fs");
const path = require("path");
const os = require("os");
const { ffmpeg, createTmpFile, createFile, removeFiles, runFfmpeg } = require("./ffmpeg");

function unwrapMediaMessage(rawMsg) {
  let msg = rawMsg;
  while (
    msg?.viewOnceMessage?.message ||
    msg?.viewOnceMessageV2?.message ||
    msg?.viewOnceMessageV2Extension?.message ||
    msg?.ephemeralMessage?.message ||
    msg?.documentWithCaptionMessage?.message
  ) {
    msg =
      msg.viewOnceMessage?.message ||
      msg.viewOnceMessageV2?.message ||
      msg.viewOnceMessageV2Extension?.message ||
      msg.ephemeralMessage?.message ||
      msg.documentWithCaptionMessage?.message;
  }
  return msg;
}

function detectMediaKind(m) {
  const target = m.quoted || m;
  const msg = unwrapMediaMessage(target?.message);
  const docMime = msg?.documentMessage?.mimetype || "";
  return {
    target,
    msg,
    isAudio: Boolean(msg?.audioMessage || (msg?.documentMessage && docMime.startsWith("audio"))),
    isVideo: Boolean(msg?.videoMessage || (msg?.documentMessage && docMime.startsWith("video"))),
    isImage: Boolean(msg?.imageMessage || (msg?.documentMessage && docMime.startsWith("image"))),
    isSticker: Boolean(msg?.stickerMessage),
  };
}

async function downloadTargetMedia(m, targetOverride = null) {
  const target = targetOverride || m.quoted || m;
  const buf = target?.download ? await target.download() : await m.download();
  if (!buf) throw new Error("Could not download media");
  return buf;
}

function getToolTempDir(folderName) {
  const dir = path.join(os.tmpdir(), folderName);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function mixAudioAndVideo(videoPath, audioPath, outputPath) {
  const command = ffmpeg()
    .input(videoPath)
    .input(audioPath)
    .outputOptions(["-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-shortest", "-y"]);
  await runFfmpeg(command, outputPath);
  return await fs.promises.readFile(outputPath);
}

async function mergeVideos(video1Path, video2Path, outputPath, tempDir) {
  const listFile = path.join(tempDir, `list_${Date.now()}.txt`);
  fs.writeFileSync(listFile, `file '${video1Path}'\nfile '${video2Path}'\n`);
  try {
    try {
      const concatCmd = ffmpeg()
        .input(listFile)
        .inputOptions(["-f", "concat", "-safe", "0"])
        .outputOptions(["-c", "copy", "-y"]);
      await runFfmpeg(concatCmd, outputPath);
    } catch {
      await new Promise((resolve, reject) => {
        ffmpeg()
          .input(video1Path)
          .input(video2Path)
          .mergeToFile(outputPath, tempDir)
          .on("end", () => resolve(true))
          .on("error", reject);
      });
    }
    return await fs.promises.readFile(outputPath);
  } finally {
    await removeFiles([listFile]);
  }
}

async function interpolateSlowmoVideo(mediaBuffer) {
  const inputPath = await createTmpFile(mediaBuffer, "mp4");
  const outputPath = await createFile("mp4");
  try {
    const command = ffmpeg(inputPath)
      .videoFilters(["minterpolate=fps=120", "setpts=4*PTS"])
      .noAudio()
      .format("mp4")
      .outputOptions(["-y"]);
    await runFfmpeg(command, outputPath);
    return await fs.promises.readFile(outputPath);
  } finally {
    await removeFiles([inputPath, outputPath]);
  }
}

async function interpolateVideoFps(mediaBuffer, fps = 60) {
  const inputPath = await createTmpFile(mediaBuffer, "mp4");
  const outputPath = await createFile("mp4");
  try {
    const command = ffmpeg(inputPath)
      .videoFilters(`minterpolate=fps=${fps}:mi_mode=mci:mc_mode=aobmc:vsbmc=1`)
      .format("mp4")
      .outputOptions(["-y"]);
    await runFfmpeg(command, outputPath);
    return await fs.promises.readFile(outputPath);
  } finally {
    await removeFiles([inputPath, outputPath]);
  }
}

module.exports = {
  unwrapMediaMessage,
  detectMediaKind,
  downloadTargetMedia,
  getToolTempDir,
  mixAudioAndVideo,
  mergeVideos,
  interpolateSlowmoVideo,
  interpolateVideoFps,
};
