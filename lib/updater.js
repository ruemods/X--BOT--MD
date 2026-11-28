const fs = require("fs");
const path = require("path");
const os = require("os");
const zlib = require("zlib");
const crypto = require("crypto");

const VERSION_META_FILENAME = ".xbot-version.json";

const PROTECTED_EXACT_PATHS = new Set([
  ".env",
  ".git",
  ".gitignore",
  ".xbot-version.json",
  "config.env",
  "cookies.txt",
  "yt_cookies.txt",
  "creds.json",
  "chatMemory.json",
  "chatMemory.json.tmp",
  "node_modules",
]);

const PROTECTED_PREFIXES = [
  ".git/",
  "node_modules/",
  "lib/session/",
  "session/",
  "media/",
  "temp_",
];

const PROTECTED_EXTENSIONS = [".db", ".sqlite", ".sqlite3", ".log", ".tmp"];

function isProtectedRelativePath(relPath) {
  const clean = String(relPath || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (!clean) return false;
  if (PROTECTED_EXACT_PATHS.has(clean)) return true;
  if (clean.startsWith(".env.")) return true;
  if (PROTECTED_PREFIXES.some((p) => clean === p.replace(/\/$/, "") || clean.startsWith(p))) return true;
  if (PROTECTED_EXTENSIONS.some((ext) => clean.endsWith(ext))) return true;
  return false;
}

function sanitizeMessage(err) {
  const msg = String(err?.response?.data?.message || err?.message || err || "Unknown error");
  return msg
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+/gi, "$1***")
    .replace(/(token\s+)[A-Za-z0-9._~+/-]+/gi, "$1***")
    .replace(/(https?:\/\/)[^:@\s]+:[^@\s]+@/gi, "$1***:***@");
}

function formatGithubError(err, slug = "", branch = "") {
  const status = err?.response?.status;
  const ghMsg = String(err?.response?.data?.message || "");
  const headers = err?.response?.headers || {};

  if (status === 404) {
    const target = slug ? `${slug}${branch ? `@${branch}` : ""}` : "configured repository";
    return `GitHub repository or branch not found (${target}). Verify repository owner, name, and branch.`;
  }
  if (status === 401) {
    return "GitHub authentication failed. Verify GITHUB_TOKEN.";
  }
  if (status === 403) {
    if (headers["x-ratelimit-remaining"] === "0" || /rate limit/i.test(ghMsg)) {
      return "GitHub API rate limit exceeded. Wait before retrying or configure GITHUB_TOKEN.";
    }
    return "GitHub access denied (private repository or insufficient permissions). Set GITHUB_TOKEN if needed.";
  }
  if (status && status >= 500) {
    return `GitHub service error (HTTP ${status}). Please try again later.`;
  }
  if (err?.code === "ECONNABORTED" || err?.code === "ETIMEDOUT" || /timeout/i.test(err?.message || "")) {
    return "Unable to check for updates: GitHub request timed out.";
  }
  if (["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH"].includes(err?.code)) {
    return "Unable to check for updates. GitHub could not be reached. Please try again later.";
  }
  return `Unable to check for updates from GitHub (${sanitizeMessage(err)}).`;
}

// Built-in Node >=22.2 zlib.crc32 with table fallback for older runtimes
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(buf) {
  if (typeof zlib.crc32 === "function") {
    return zlib.crc32(buf) >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Pure-Node ZIP reader & safe extractor (validates PK headers, Zip-Slip paths, compression & CRC32).
 */
function parseAndExtractZip(buffer, destDir, fsImpl = fs) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error("Downloaded archive is empty or not a valid ZIP file.");
  }
  if (buffer.readUInt16LE(0) !== 0x4b50) {
    throw new Error("Downloaded archive is corrupted (invalid ZIP header signature).");
  }

  // Locate End of Central Directory (PK\x05\x06) scanning backward up to 65557 bytes
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let pos = buffer.length - 22; pos >= minOffset; pos--) {
    if (buffer.readUInt32LE(pos) === 0x06054b50) {
      const commentLen = buffer.readUInt16LE(pos + 20);
      if (pos + 22 + commentLen === buffer.length) {
        eocdOffset = pos;
        break;
      }
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Corrupted ZIP archive: missing End of Central Directory record.");
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (cdOffset + cdSize > eocdOffset || totalEntries === 0) {
    throw new Error("Corrupted ZIP archive: invalid Central Directory bounds.");
  }

  const rootAbs = path.resolve(destDir);
  let cursor = cdOffset;
  let extractedFiles = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error("Corrupted ZIP archive: malformed Central Directory entry.");
    }

    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const externalAttrs = buffer.readUInt32LE(cursor + 38);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const entryName = buffer.slice(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;

    // Skip GitHub pax global header entry if present
    if (entryName === "pax_global_header") continue;

    // Normalize POSIX path and prevent Zip-Slip traversal
    const normalizedPosix = path.posix.normalize(entryName.replace(/\\/g, "/"));
    if (
      !normalizedPosix ||
      normalizedPosix.startsWith("/") ||
      normalizedPosix === ".." ||
      normalizedPosix.startsWith("../")
    ) {
      throw new Error(`Unsafe archive entry path blocked: ${entryName}`);
    }

    // Reject POSIX symlinks inside update ZIP
    const unixMode = (externalAttrs >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      continue;
    }

    const targetPath = path.resolve(rootAbs, normalizedPosix);
    if (targetPath !== rootAbs && !targetPath.startsWith(`${rootAbs}${path.sep}`)) {
      throw new Error(`Unsafe extraction target blocked: ${entryName}`);
    }

    if (entryName.endsWith("/")) {
      fsImpl.mkdirSync(targetPath, { recursive: true });
      continue;
    }

    if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Corrupted ZIP local header for entry: ${entryName}`);
    }

    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > buffer.length) {
      throw new Error(`Corrupted ZIP entry (truncated data): ${entryName}`);
    }

    const compressedSlice = buffer.subarray(dataStart, dataEnd);
    let content;
    if (method === 0) {
      content = Buffer.from(compressedSlice);
    } else if (method === 8) {
      content = zlib.inflateRawSync(compressedSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for ${entryName}`);
    }

    if (content.length !== uncompressedSize) {
      throw new Error(`Corrupted ZIP entry size mismatch for ${entryName}`);
    }
    if (computeCrc32(content) !== expectedCrc) {
      throw new Error(`Corrupted ZIP entry CRC32 checksum mismatch for ${entryName}`);
    }

    fsImpl.mkdirSync(path.dirname(targetPath), { recursive: true });
    fsImpl.writeFileSync(targetPath, content);
    extractedFiles++;
  }

  if (extractedFiles === 0) {
    throw new Error("ZIP archive contained no extractable files.");
  }

  // Locate extracted repository root (GitHub archives contain one top-level <repo>-<ref> folder)
  const topEntries = fsImpl.readdirSync(rootAbs, { withFileTypes: true });
  const topDirs = topEntries.filter((d) => d.isDirectory());
  if (topEntries.length === 1 && topDirs.length === 1) {
    return path.join(rootAbs, topDirs[0].name);
  }
  return rootAbs;
}

function readVersionMetadata(cwd, fsImpl = fs) {
  const metaPath = path.join(cwd, VERSION_META_FILENAME);
  try {
    if (!fsImpl.existsSync(metaPath)) return null;
    const data = JSON.parse(fsImpl.readFileSync(metaPath, "utf8"));
    if (!data || typeof data !== "object") return null;
    const commit = typeof data.commit === "string" ? data.commit.trim().toLowerCase() : "";
    return {
      repository: typeof data.repository === "string" ? data.repository.trim() : "",
      branch: typeof data.branch === "string" ? data.branch.trim() : "",
      commit,
      version: typeof data.version === "string" ? data.version.trim() : "",
      updatedAt: data.updatedAt || null,
    };
  } catch {
    return null;
  }
}

function writeVersionMetadata(cwd, meta, fsImpl = fs) {
  const metaPath = path.join(cwd, VERSION_META_FILENAME);
  const tmpPath = path.join(cwd, `${VERSION_META_FILENAME}.tmp`);
  const payload = JSON.stringify(
    {
      repository: meta.repository,
      branch: meta.branch,
      commit: String(meta.commit || "").trim().toLowerCase(),
      version: meta.version || "",
      updatedAt: meta.updatedAt || new Date().toISOString(),
    },
    null,
    2
  );
  fsImpl.writeFileSync(tmpPath, payload + "\n", "utf8");
  fsImpl.renameSync(tmpPath, metaPath);
}

function collectFilesRecursive(rootDir, fsImpl = fs, prefix = "") {
  const out = [];
  const entries = fsImpl.readdirSync(path.join(rootDir, prefix), { withFileTypes: true });
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (isProtectedRelativePath(rel)) continue;
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursive(rootDir, fsImpl, rel));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function verifyExtractedProject(sourceRoot, fsImpl = fs) {
  for (const reqPath of ["package.json", "index.js", "plugins"]) {
    if (!fsImpl.existsSync(path.join(sourceRoot, reqPath))) {
      throw new Error(`Invalid update archive structure: missing '${reqPath}'.`);
    }
  }
}

/**
 * Safely copies verified extracted files over `targetDir` with backup & full rollback on error.
 */
function applyExtractedSourceWithBackup(sourceRoot, targetDir, fsImpl = fs) {
  verifyExtractedProject(sourceRoot, fsImpl);

  const relativeFiles = collectFilesRecursive(sourceRoot, fsImpl);
  if (relativeFiles.length === 0) {
    throw new Error("Update package contains no replaceable project files.");
  }

  let pkgChanged = false;
  const oldPkgPath = path.join(targetDir, "package.json");
  const newPkgPath = path.join(sourceRoot, "package.json");
  try {
    const oldPkg = fsImpl.existsSync(oldPkgPath) ? fsImpl.readFileSync(oldPkgPath, "utf8") : "";
    const newPkg = fsImpl.readFileSync(newPkgPath, "utf8");
    pkgChanged = oldPkg !== newPkg;
  } catch {
    pkgChanged = true;
  }

  const backupDir = fsImpl.mkdtempSync(path.join(os.tmpdir(), "xbot-backup-"));
  const backedUpFiles = [];
  const createdFiles = [];
  const expectedHashes = new Map();

  try {
    // Phase 1: Backup originals and write new contents
    for (const rel of relativeFiles) {
      const srcPath = path.join(sourceRoot, rel);
      const dstPath = path.join(targetDir, rel);
      const srcBuf = fsImpl.readFileSync(srcPath);
      expectedHashes.set(rel, sha256Buffer(srcBuf));

      if (fsImpl.existsSync(dstPath)) {
        const bkpPath = path.join(backupDir, rel);
        fsImpl.mkdirSync(path.dirname(bkpPath), { recursive: true });
        fsImpl.copyFileSync(dstPath, bkpPath);
        backedUpFiles.push(rel);
      } else {
        createdFiles.push(rel);
      }

      fsImpl.mkdirSync(path.dirname(dstPath), { recursive: true });
      fsImpl.writeFileSync(dstPath, srcBuf);
    }

    // Phase 2: Verify replaced files byte-for-byte
    for (const [rel, expectedHash] of expectedHashes.entries()) {
      const dstPath = path.join(targetDir, rel);
      const writtenHash = sha256Buffer(fsImpl.readFileSync(dstPath));
      if (writtenHash !== expectedHash) {
        throw new Error(`Post-write verification failed for '${rel}'.`);
      }
    }

    return {
      filesUpdated: relativeFiles.length,
      pkgChanged,
    };
  } catch (err) {
    // Rollback on any failure
    for (const rel of createdFiles) {
      try {
        fsImpl.rmSync(path.join(targetDir, rel), { force: true });
      } catch {}
    }
    for (const rel of backedUpFiles) {
      try {
        const bkpPath = path.join(backupDir, rel);
        const dstPath = path.join(targetDir, rel);
        fsImpl.mkdirSync(path.dirname(dstPath), { recursive: true });
        fsImpl.copyFileSync(bkpPath, dstPath);
      } catch {}
    }
    throw err;
  } finally {
    try {
      fsImpl.rmSync(backupDir, { recursive: true, force: true });
    } catch {}
  }
}

module.exports = {
  VERSION_META_FILENAME,
  isProtectedRelativePath,
  sanitizeMessage,
  formatGithubError,
  computeCrc32,
  parseAndExtractZip,
  readVersionMetadata,
  writeVersionMetadata,
  verifyExtractedProject,
  applyExtractedSourceWithBackup,
};
