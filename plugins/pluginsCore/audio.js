const fs = require("fs");
const ID3Writer = require("browser-id3-writer");
const config = require("../../config");
const { getBuffer } = require("./utils");
const { ffmpeg, createTmpFile, createFile, execBin, runFfmpeg, removeFiles } = require("./ffmpeg");

async function convertToMp4(buffer) {
  const inputFilePath = await createTmpFile(buffer, "mp3");
  const outputFilePath = await createFile("mp4");
  try {
    await execBin("ffmpeg", [
      "-y",
      "-i",
      inputFilePath,
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-ar",
      "44100",
      "-crf",
      "32",
      "-preset",
      "slow",
      "-shortest",
      outputFilePath,
    ]);
    return await fs.promises.readFile(outputFilePath);
  } finally {
    await removeFiles([inputFilePath, outputFilePath]);
  }
}

async function convertToMp3(buffer) {
  const inputFilePath = await createTmpFile(buffer, "bin");
  const outputFilePath = await createFile("mp3");
  try {
    await execBin("ffmpeg", [
      "-y",
      "-i",
      inputFilePath,
      "-vn",
      "-acodec",
      "libmp3lame",
      "-b:a",
      "128k",
      "-ar",
      "44100",
      "-ac",
      "2",
      outputFilePath,
    ]);
    return await fs.promises.readFile(outputFilePath);
  } finally {
    await removeFiles([inputFilePath, outputFilePath]);
  }
}

async function appendMp3Data(audioBuffer, coverBuffer, options = { title: "X-BOT-MD", artist: "" }) {
  const mp3 = await convertToMp3(audioBuffer);
  const writer = new ID3Writer(mp3);
  writer
    .setFrame("TIT2", options.title || "X-BOT-MD")
    .setFrame("TPE1", [options.artist || ""])
    .setFrame("TALB", " ")
    .setFrame("TYER", 2026);

  if (coverBuffer) {
    try {
      const cover = Buffer.isBuffer(coverBuffer) ? coverBuffer : await getBuffer(coverBuffer);
      writer.setFrame("APIC", {
        type: 3,
        data: cover,
        description: "X-BOT-MD",
      });
    } catch (e) {
      console.warn("Could not attach album cover:", e.message);
    }
  }
  writer.addTag();
  return Buffer.from(writer.arrayBuffer);
}

function parseAudioData(args, defaultData = config.AUDIO_DATA) {
  const fallback = (defaultData || "X-BOT-MD;ASWIN SPARKY;https://files.catbox.moe/ttdne9.jpg")
    .replace(/^["']|["']$/g, "")
    .trim();

  const parseParts = (str) => {
    if (!str) return [];
    const cleaned = str.replace(/^["']|["']$/g, "").trim();
    if (cleaned.includes(";")) return cleaned.split(";").map((s) => s.trim());
    if (cleaned.includes("|") && !cleaned.includes("||")) return cleaned.split("|").map((s) => s.trim());
    if (cleaned.includes(",")) return cleaned.split(",").map((s) => s.trim());
    return [cleaned];
  };

  const defParts = parseParts(fallback);
  const userParts = typeof args === "string" && args.trim().length > 0 ? parseParts(args) : [];

  const title = userParts[0] || defParts[0] || "X-BOT-MD";
  const body = userParts[1] !== undefined && userParts[1] !== "" ? userParts[1] : defParts[1] || "";
  const image =
    userParts[2] !== undefined && userParts[2] !== ""
      ? userParts[2]
      : defParts[2] || "https://files.catbox.moe/ttdne9.jpg";

  return { title, body, image };
}

async function AudioData(audio, info = {}) {
  const defaultMeta = parseAudioData("");
  const title = info.title || defaultMeta.title;
  const body = Array.isArray(info.body) ? info.body : info.body ? [String(info.body)] : defaultMeta.body ? [defaultMeta.body] : [];
  const img = info.image || defaultMeta.image;

  let coverBuf = null;
  if (img) {
    try {
      coverBuf = Buffer.isBuffer(img) ? img : await getBuffer(img);
    } catch (e) {
      console.warn("Could not fetch cover image for AudioData:", e.message);
    }
  }

  const mp3 = Buffer.isBuffer(audio) ? audio : await getBuffer(audio);
  const writer = new ID3Writer(mp3);
  writer.setFrame("TIT2", title).setFrame("TPE1", body);

  if (coverBuf && Buffer.isBuffer(coverBuf) && coverBuf.length > 0) {
    try {
      writer.setFrame("APIC", {
        type: 3,
        data: coverBuf,
        description: "X-BOT-MD",
      });
    } catch (e) {
      console.warn("Could not attach APIC frame:", e.message);
    }
  }
  writer.addTag();
  return Buffer.from(writer.arrayBuffer);
}

async function audioToBlackVideo(audioBuffer) {
  const inputAudio = await createTmpFile(audioBuffer, "mp3");
  const outputVideo = await createFile("mp4");
  try {
    await execBin("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=black:s=720x720:r=25",
      "-i",
      inputAudio,
      "-c:v",
      "libx264",
      "-tune",
      "stillimage",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-pix_fmt",
      "yuv420p",
      "-shortest",
      outputVideo,
    ]);
    return await fs.promises.readFile(outputVideo);
  } finally {
    await removeFiles([inputAudio, outputVideo]);
  }
}

async function applyAudioFilter(buffer, outputOptions, preFilter = null) {
  const inputFilePath = await createTmpFile(buffer, "mp3");
  const outputFilePath = await createFile("mp3");
  try {
    const command = ffmpeg(inputFilePath);
    if (preFilter) command.audioFilter(preFilter);
    command.outputOptions(["-y", ...outputOptions]);
    await runFfmpeg(command, outputFilePath);
    return await fs.promises.readFile(outputFilePath);
  } finally {
    await removeFiles([inputFilePath, outputFilePath]);
  }
}

const audioSlow = (buffer) => applyAudioFilter(buffer, ["-af", "asetrate=44100*0.9"], "atempo=0.5");
const audioSpeed = (buffer) => applyAudioFilter(buffer, ["-af", "asetrate=44100*1.2"], "atempo=0.5");
const audioBass = (buffer, gain = 20) => applyAudioFilter(buffer, ["-af", `bass=g=${parseInt(gain, 10) || 20}`]);
const audioBlow = (buffer) => applyAudioFilter(buffer, ["-af", "acrusher=.1:1:64:0:log"]);
const audioDeep = (buffer) => applyAudioFilter(buffer, ["-af", "atempo=4/4,asetrate=44500*2/3"]);
const audioEarrape = (buffer) => applyAudioFilter(buffer, ["-af", "volume=12"]);
const audioFast = (buffer) => applyAudioFilter(buffer, ["-filter:a", "atempo=1.63,asetrate=44100"]);
const audioFat = (buffer) => applyAudioFilter(buffer, ["-filter:a", "atempo=1.6,asetrate=22100"]);
const audioNightcore = (buffer) => applyAudioFilter(buffer, ["-filter:a", "atempo=1.06,asetrate=44100*1.25"]);
const audioReverse = (buffer) => applyAudioFilter(buffer, ["-filter_complex", "areverse"]);
const audioSquirrel = (buffer) => applyAudioFilter(buffer, ["-filter:a", "atempo=0.5,asetrate=65100"]);

module.exports = {
  convertToMp4,
  convertToMp3,
  appendMp3Data,
  parseAudioData,
  AudioData,
  audioToBlackVideo,
  applyAudioFilter,
  audioSlow,
  audioSpeed,
  audioBass,
  audioBlow,
  audioDeep,
  audioEarrape,
  audioFast,
  audioFat,
  audioNightcore,
  audioReverse,
  audioSquirrel,
};
