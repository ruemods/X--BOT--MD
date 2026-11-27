const fileType = require('file-type');
const FormData = require('form-data');
const fetch = require('node-fetch');


const MAX_FILE_SIZE_MB = 25; // Maximum file size

async function uploadMedia(buffer) {
  try {
    const type = await fileType.fromBuffer(buffer);

    if (!type) {
      throw new Error("Could not determine file type.");
    }

    const { ext, mime } = type;

    const formData = new FormData();

    formData.append("file", buffer, {
      filename: `file.${ext}`,
      contentType: mime,
    });

    const response = await fetch(
      "https://sparkybox.aswinsparky.qzz.io/api/upload",
      {
        method: "POST",
        body: formData,
        headers: formData.getHeaders(),
      }
    );

    if (!response.ok) {
      throw new Error(
        `Upload failed with status ${response.status}: ${response.statusText}`
      );
    }

    const result = await response.json();

    if (!result.success || !result.data?.url) {
      throw new Error(
        `Unexpected API response: ${JSON.stringify(result)}`
      );
    }

    return result.data.url;
  } catch (error) {
    console.error("Error during media upload:", error);
    throw new Error("Failed to upload media");
  }
}

async function handleMediaUpload(mediaBuffer) {
  try {
    // Check the file size
    const fileSizeMB = mediaBuffer.length / (1024 * 1024);

    if (fileSizeMB > MAX_FILE_SIZE_MB) {
      return `File size exceeds the limit of ${MAX_FILE_SIZE_MB}MB.`;
    }

    const mediaUrl = await uploadMedia(mediaBuffer);

    return mediaUrl;
  } catch (error) {
    console.error("Error handling media upload:", error);
    throw error;
  }
}

function getSha256String(fileSha256) {
  if (!fileSha256) return null;
  if (Buffer.isBuffer(fileSha256)) {
    return fileSha256.toString('base64');
  }
  if (fileSha256 instanceof Uint8Array) {
    return Buffer.from(fileSha256).toString('base64');
  }
  if (fileSha256?.type === 'Buffer' && Array.isArray(fileSha256.data)) {
    return Buffer.from(fileSha256.data).toString('base64');
  }
  if (Array.isArray(fileSha256)) {
    return Buffer.from(fileSha256).toString('base64');
  }
  if (typeof fileSha256 === 'string') {
    return fileSha256;
  }
  return null;
}

module.exports = {
  uploadMedia,
  handleMediaUpload,
  getSha256String
};