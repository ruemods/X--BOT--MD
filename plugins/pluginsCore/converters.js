const fs = require("fs");
const webp = require("node-webpmux");
const axios = require("axios");
const cheerio = require("cheerio");
const FormData = require("form-data");
const { getBuffer } = require("./utils");
const { createTmpFile, createFile, execBin, removeFiles } = require("./ffmpeg");
const audioHelpers = require("./audio");

async function addStickerMetaData(stickerBuffer, options = {}) {
  try {
    const img = new webp.Image();
    const packName = options.packName || options.packname || "X-BOT-MD";
    const authorName = options.authorName || options.author || "ASWIN SPARKY";
    const json = {
      "sticker-pack-id": "xbot-" + Date.now(),
      "sticker-pack-name": packName,
      "sticker-pack-publisher": authorName,
      emojis: options.categories || ["💖"],
      "android-app-store-link": "https://github.com/Aswin-Sparky/XBOTMD",
      "ios-app-store-link": "https://github.com/Aswin-Sparky/XBOTMD",
    };
    const exifAttr = Buffer.from([
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16,
      0x00, 0x00, 0x00,
    ]);
    const jsonBuffer = Buffer.from(JSON.stringify(json), "utf8");
    const exif = Buffer.concat([exifAttr, jsonBuffer]);
    exif.writeUIntLE(jsonBuffer.length, 14, 4);
    await img.load(stickerBuffer);
    img.exif = exif;
    return await img.save(null);
  } catch (e) {
    console.error("addStickerMetaData error:", e.message);
    return stickerBuffer;
  }
}

async function addExifToWebP(buffer, options = {}) {
  return await addStickerMetaData(buffer, options);
}

async function imageToWebP(buffer, exif = {}) {
  const inputFilePath = await createTmpFile(buffer, "png");
  const outputFilePath = await createFile("webp");

  try {
    await execBin("cwebp", ["-q", "80", "-resize", "512", "512", inputFilePath, "-o", outputFilePath]);
    const result = await fs.promises.readFile(outputFilePath);
    return await addStickerMetaData(result, exif);
  } catch (cwebpErr) {
    try {
      await execBin("ffmpeg", [
        "-y",
        "-i",
        inputFilePath,
        "-vf",
        "scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:-1:-1:color=white@0.0",
        "-vcodec",
        "libwebp",
        outputFilePath,
      ]);
      const result = await fs.promises.readFile(outputFilePath);
      return await addStickerMetaData(result, exif);
    } catch (ffmpegErr) {
      console.error("imageToWebP fallback failed:", ffmpegErr.message);
      throw new Error("Failed to convert image to webp sticker: " + cwebpErr.message);
    }
  } finally {
    await removeFiles([inputFilePath, outputFilePath]);
  }
}

async function videoToWebP(buffer, exif = {}) {
  const inputFilePath = await createTmpFile(buffer, "mp4");
  const gifFilePath = await createFile("gif");
  const outputFilePath = await createFile("webp");

  try {
    await execBin("ffmpeg", [
      "-y",
      "-i",
      inputFilePath,
      "-t",
      "5",
      "-vf",
      "fps=12,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:-1:-1:color=white@0.0",
      gifFilePath,
    ]);
    await execBin("gif2webp", ["-q", "70", gifFilePath, "-o", outputFilePath]);
    const result = await fs.promises.readFile(outputFilePath);
    return await addStickerMetaData(result, exif);
  } catch (gif2webpErr) {
    try {
      await execBin("ffmpeg", [
        "-y",
        "-i",
        inputFilePath,
        "-t",
        "5",
        "-vf",
        "fps=12,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:-1:-1:color=white@0.0",
        "-vcodec",
        "libwebp",
        "-loop",
        "0",
        outputFilePath,
      ]);
      const result = await fs.promises.readFile(outputFilePath);
      return await addStickerMetaData(result, exif);
    } catch (e) {
      console.error("videoToWebP fallback failed:", e.message);
      throw new Error("Failed to convert video to animated sticker: " + gif2webpErr.message);
    }
  } finally {
    await removeFiles([inputFilePath, gifFilePath, outputFilePath]);
  }
}

async function webpToMp4(buffer) {
  const inputFilePath = await createTmpFile(buffer, "webp");
  const outputFilePath = await createFile("mp4");
  try {
    await execBin("ffmpeg", [
      "-y",
      "-i",
      inputFilePath,
      "-vf",
      "pad=ceil(iw/2)*2:ceil(ih/2)*2",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "faststart",
      outputFilePath,
    ]);
    return await fs.promises.readFile(outputFilePath);
  } catch (e) {
    try {
      const form = new FormData();
      form.append("new-image-url", "");
      form.append("new-image", buffer, "image.webp");
      const res = await axios.post("https://ezgif.com/webp-to-mp4", form, {
        headers: form.getHeaders(),
      });
      const $ = cheerio.load(res.data);
      const form2 = new FormData();
      $("form input[name]").each((_, input) => {
        form2.append($(input).attr("name"), $(input).val());
      });
      const actionUrl = $("form").attr("action") || "https://ezgif.com/webp-to-mp4";
      const res2 = await axios.post(
        actionUrl.startsWith("http") ? actionUrl : `https://ezgif.com${actionUrl}`,
        form2,
        { headers: form2.getHeaders() }
      );
      const $2 = cheerio.load(res2.data);
      const videoSrc = $2("div#output > p.outfile > video > source").attr("src");
      if (videoSrc) {
        const fullVideoUrl = videoSrc.startsWith("http") ? videoSrc : `https:${videoSrc}`;
        const vidRes = await axios.get(fullVideoUrl, { responseType: "arraybuffer" });
        return Buffer.from(vidRes.data);
      }
    } catch (ezErr) {
      console.error("Ezgif fallback failed:", ezErr);
    }
    throw e;
  } finally {
    await removeFiles([inputFilePath, outputFilePath]);
  }
}

async function rotateMedia(mediaBuffer, option, ext = "mp4") {
  const inputFilePath = await createTmpFile(mediaBuffer, ext);
  const outputFilePath = await createFile(ext);
  const rmap = {
    left: ["-vf", "transpose=2"],
    right: ["-vf", "transpose=1"],
    vertical: ["-vf", "vflip"],
    horizontal: ["-vf", "hflip"],
  };
  const filterArgs = rmap[option] || ["-vf", "transpose=1"];

  try {
    await execBin("ffmpeg", ["-y", "-i", inputFilePath, ...filterArgs, outputFilePath]);
    return await fs.promises.readFile(outputFilePath);
  } finally {
    await removeFiles([inputFilePath, outputFilePath]);
  }
}

async function trimMedia(mediaBuffer, startTrim, endTrim, ext = "mp4") {
  const inputFilePath = await createTmpFile(mediaBuffer, ext);
  const outputFilePath = await createFile(ext);
  const start = parseFloat(startTrim) || 0;
  const duration = (parseFloat(endTrim) || 5) - start;

  try {
    await execBin("ffmpeg", [
      "-y",
      "-ss",
      String(start),
      "-i",
      inputFilePath,
      "-t",
      String(duration > 0 ? duration : 5),
      outputFilePath,
    ]);
    return await fs.promises.readFile(outputFilePath);
  } finally {
    await removeFiles([inputFilePath, outputFilePath]);
  }
}

module.exports = {
  createTmpFile,
  createFile,
  addExifToWebP,
  addStickerMetaData,
  imageToWebP,
  videoToWebP,
  getBuffer,
  webpToMp4,
  rotateMedia,
  trimMedia,
  ...audioHelpers,
};
