const config = require("../../config");
const { default: axios } = require("axios");
const simpleGit = require("simple-git");
const { exec } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { detectPlatform } = require("./utils");
const {
  formatGithubError,
  sanitizeMessage,
  parseAndExtractZip,
  readVersionMetadata,
  writeVersionMetadata,
  applyExtractedSourceWithBackup,
} = require("../../lib/updater");

const LOCAL_ENV_PLATFORMS = new Set(["VPS", "TERMUX", "LINUX", "CODESPACES", "REPLIT", "CODESANDBOX", "AWS"]);
const CLOUD_CONTAINER_PLATFORMS = new Set(["DOCKER", "RAILWAY", "FLY_IO", "DIGITALOCEAN"]);

function sanitizeError(err) {
  return sanitizeMessage(err);
}

function parseGithubSlug(repoUrl) {
  if (!repoUrl || typeof repoUrl !== "string") return null;
  const cleaned = repoUrl.trim().replace(/^git\+/, "").replace(/\.git$/i, "");
  const match = cleaned.match(/github\.com[:/]([^/\s]+\/[^/\s]+)/i);
  return match ? match[1] : null;
}

function compareVersions(latest, current) {
  const toParts = (v) => String(v || "0.0.0").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const a = toParts(latest);
  const b = toParts(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

class appClient {
  constructor(options = {}) {
    this.cwd = options.cwd || path.resolve(__dirname, "../..");
    this.env = options.env || process.env;
    this.fs = options.fs || fs;
    this.exec = options.exec || exec;
    this.http = options.http || axios;
    this.platform = options.platform || detectPlatform(this.env);
    this.git = options.git || simpleGit({ baseDir: this.cwd });
    this.config = options.config || config;

    this.koyeb = options.koyeb || axios.create({
      baseURL: "https://app.koyeb.com/v1",
      timeout: 15000,
      headers: {
        "Content-Type": "application/json;charset=UTF-8",
        Authorization: `Bearer ${this.config.KOYEB_API_KEY || ""}`,
      },
    });

    this.render = options.render || axios.create({
      baseURL: "https://api.render.com/v1",
      timeout: 15000,
      headers: { Authorization: `Bearer ${this.config.RENDER_API_KEY || ""}` },
    });

    this.heroku = options.heroku || axios.create({
      baseURL: `https://api.heroku.com/apps/${this.config.HEROKU_APP_NAME || ""}`,
      timeout: 15000,
      headers: {
        Authorization: `Bearer ${this.config.HEROKU_API_KEY || ""}`,
        Accept: "application/vnd.heroku+json; version=3",
        "Content-Type": "application/json",
      },
    });
  }

  getEnvFilePath() {
    return path.join(this.cwd, "config.env");
  }

  readPackageMeta() {
    try {
      const pkgPath = path.join(this.cwd, "package.json");
      const pkg = JSON.parse(this.fs.readFileSync(pkgPath, "utf8"));
      return {
        version: pkg.version || this.config.VERSION || "4.0.0",
        repoSlug: parseGithubSlug(pkg.repository?.url || pkg.repository),
      };
    } catch {
      return {
        version: this.config.VERSION || "4.0.0",
        repoSlug: null,
      };
    }
  }

  isDirectoryWritable() {
    try {
      this.fs.accessSync(this.cwd, fs.constants.W_OK);
      return true;
    } catch {
      return false;
    }
  }

  hasPm2Supervisor() {
    return this.env.pm_id !== undefined || this.env.PM2_HOME !== undefined;
  }

  async runCommand(cmd, timeoutMs = 180000) {
    return new Promise((resolve, reject) => {
      this.exec(cmd, { cwd: this.cwd, timeout: timeoutMs }, (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr || err.message));
        resolve({ stdout, stderr });
      });
    });
  }

  async getGitBranchAndRemote() {
    let branch = "main";
    try {
      const b = String(await this.git.revparse(["--abbrev-ref", "HEAD"])).trim();
      if (b && b !== "HEAD") branch = b;
    } catch {}

    let remoteName = "origin";
    let repoSlug = null;
    try {
      const remotes = await this.git.getRemotes(true);
      const chosen = remotes.find((r) => r.name === "origin") || remotes[0];
      if (chosen) {
        remoteName = chosen.name;
        repoSlug = parseGithubSlug(chosen.refs?.fetch || chosen.refs?.push);
      }
    } catch {}

    return { branch, remoteName, repoSlug };
  }

  getVersionMeta() {
    return readVersionMetadata(this.cwd, this.fs);
  }

  getGithubHeaders(extra = {}) {
    const headers = {
      "User-Agent": "X-BOT-MD-Updater",
      Accept: "application/vnd.github+json",
      "Cache-Control": "no-cache",
      Pragma: "no-cache",
      ...extra,
    };
    const token = String(this.config.GITHUB_TOKEN || this.env.GITHUB_TOKEN || this.env.GH_TOKEN || "").trim();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  async resolveNonGitTarget(pkgMeta) {
    const meta = this.getVersionMeta();
    const repoSlug =
      parseGithubSlug(this.config.GITHUB_REPO || this.env.GITHUB_REPO) ||
      this.config.GITHUB_REPO ||
      this.env.GITHUB_REPO ||
      meta?.repository ||
      pkgMeta.repoSlug;

    let branch = String(
      this.config.GITHUB_BRANCH ||
        this.env.GITHUB_BRANCH ||
        this.env.UPDATE_BRANCH ||
        ""
    ).trim();

    if (!branch && repoSlug) {
      try {
        const repoRes = await this.http.get(`https://api.github.com/repos/${repoSlug}`, {
          timeout: 10000,
          headers: this.getGithubHeaders(),
        });
        if (repoRes?.data?.default_branch) {
          branch = String(repoRes.data.default_branch).trim();
        }
      } catch (err) {
        // Re-throw fatal auth/not-found/rate-limit errors instead of masking with wrong branch
        if ([401, 403, 404].includes(err?.response?.status)) {
          throw err;
        }
      }
    }

    if (!branch) {
      branch = meta?.branch || "main";
    }

    const currentFullCommit = (
      meta?.commit ||
      this.env.SOURCE_COMMIT ||
      this.env.RENDER_GIT_COMMIT ||
      this.env.KOYEB_GIT_SHA ||
      this.env.RAILWAY_GIT_COMMIT_SHA ||
      this.env.GIT_COMMIT ||
      ""
    )
      .trim()
      .toLowerCase();

    return {
      repoSlug,
      branch,
      currentFullCommit,
      trackingSource: meta?.commit ? "version-meta" : currentFullCommit ? "env-sha" : "untracked",
    };
  }

  async checkForUpdates() {
    const pkgMeta = this.readPackageMeta();
    const currentVersion = pkgMeta.version;

    try {
      const isRepo = await this.git.checkIsRepo().catch(() => false);
      if (isRepo) {
        const { branch, remoteName, repoSlug } = await this.getGitBranchAndRemote();
        await this.git.fetch(remoteName, branch);

        const currentFullCommit = String(await this.git.revparse(["HEAD"])).trim().toLowerCase();
        const latestFullCommit = String(await this.git.revparse([`${remoteName}/${branch}`])).trim().toLowerCase();

        if (!currentFullCommit || !latestFullCommit) {
          return {
            ok: false,
            hasGitRepo: true,
            platform: this.platform,
            currentVersion,
            error: "Unable to resolve local or remote Git commit SHA.",
          };
        }

        const currentCommit = currentFullCommit.slice(0, 7);
        const latestCommit = latestFullCommit.slice(0, 7);
        const commitsEqual = currentFullCommit === latestFullCommit;

        let behindCount = commitsEqual ? 0 : 1;
        if (!commitsEqual) {
          try {
            const rawCount = await this.git.raw(["rev-list", "--count", `${currentFullCommit}..${latestFullCommit}`]);
            const parsedCount = parseInt(String(rawCount).trim(), 10);
            if (!Number.isNaN(parsedCount)) behindCount = parsedCount;
          } catch {}
        }

        let logResult = { total: 0, all: [] };
        if (!commitsEqual && behindCount > 0) {
          try {
            logResult = await this.git.log([`${currentFullCommit}..${latestFullCommit}`]);
          } catch {
            try {
              logResult = await this.git.log([`HEAD..${remoteName}/${branch}`]);
            } catch {
              logResult = { total: 1, all: [{ hash: latestCommit, message: `Update available (${latestCommit})`, date: "" }] };
            }
          }
          if ((!logResult.all || logResult.all.length === 0) && behindCount > 0) {
            try {
              const latestInfo = await this.git.log(["-n", "5", latestFullCommit]);
              logResult = latestInfo;
            } catch {}
          }
        }

        const upToDate = commitsEqual || behindCount === 0;

        let latestVersion = currentVersion;
        if (!upToDate) {
          try {
            const remotePkgRaw = await this.git.show([`${remoteName}/${branch}:package.json`]);
            latestVersion = JSON.parse(remotePkgRaw).version || currentVersion;
          } catch {}
        }

        return {
          ok: true,
          source: "git",
          hasGitRepo: true,
          platform: this.platform,
          upToDate,
          branch,
          remoteName,
          repoSlug: repoSlug || pkgMeta.repoSlug,
          currentVersion,
          latestVersion,
          currentCommit,
          latestCommit,
          currentFullCommit,
          latestFullCommit,
          commits: upToDate ? [] : logResult.all || [],
        };
      }

      // Non-git environment (e.g. Docker containers, Koyeb/Render, or extracted ZIP installs)
      const resolved = await this.resolveNonGitTarget(pkgMeta);
      const slug = resolved.repoSlug;
      const branch = resolved.branch;
      if (!slug) {
        return {
          ok: false,
          hasGitRepo: false,
          platform: this.platform,
          currentVersion,
          error: "No .git repository or GitHub repository URL found to check for updates.",
        };
      }

      const headers = this.getGithubHeaders();
      const [commitsRes, pkgRes] = await Promise.all([
        this.http.get(
          `https://api.github.com/repos/${slug}/commits?sha=${encodeURIComponent(branch)}&per_page=10`,
          { timeout: 10000, headers }
        ),
        this.http
          .get(`https://raw.githubusercontent.com/${slug}/${encodeURIComponent(branch)}/package.json`, {
            timeout: 10000,
            headers,
          })
          .catch(() => null),
      ]);

      const remoteCommits = Array.isArray(commitsRes.data)
        ? commitsRes.data
        : commitsRes.data?.sha
        ? [commitsRes.data]
        : [];

      const latestFullCommit = String(remoteCommits[0]?.sha || "").trim().toLowerCase();
      if (!latestFullCommit) {
        return {
          ok: false,
          hasGitRepo: false,
          platform: this.platform,
          currentVersion,
          branch,
          repoSlug: slug,
          error: "Invalid GitHub API response: latest commit SHA is missing.",
        };
      }

      const currentFullCommit = resolved.currentFullCommit;
      const currentCommit = currentFullCommit ? currentFullCommit.slice(0, 7) : "";
      const latestCommit = latestFullCommit.slice(0, 7);
      const latestVersion = pkgRes?.data?.version || currentVersion;

      // Strictly compare full commit SHAs (never rely on package.json version numbers alone)
      const upToDate = Boolean(
        currentFullCommit &&
          latestFullCommit &&
          currentFullCommit.toLowerCase() === latestFullCommit.toLowerCase()
      );

      let mappedCommits = [];
      if (!upToDate) {
        if (currentFullCommit) {
          try {
            const cmp = await this.http.get(
              `https://api.github.com/repos/${slug}/compare/${encodeURIComponent(currentFullCommit)}...${encodeURIComponent(latestFullCommit)}`,
              { timeout: 10000, headers }
            );
            if (Array.isArray(cmp?.data?.commits) && cmp.data.commits.length > 0) {
              mappedCommits = cmp.data.commits
                .slice()
                .reverse()
                .map((c) => ({
                  hash: (c.sha || "").slice(0, 7),
                  fullHash: c.sha || "",
                  message: String(c.commit?.message || "").split("\n")[0],
                  date: String(c.commit?.author?.date || ""),
                }));
            }
          } catch {}
        }

        if (mappedCommits.length === 0) {
          for (const c of remoteCommits) {
            const sha = String(c.sha || "").toLowerCase();
            if (currentFullCommit && sha === currentFullCommit) break;
            mappedCommits.push({
              hash: sha.slice(0, 7),
              fullHash: sha,
              message: String(c.commit?.message || "").split("\n")[0],
              date: String(c.commit?.author?.date || ""),
            });
          }
        }
      }

      return {
        ok: true,
        source: "github-api",
        hasGitRepo: false,
        trackingSource: resolved.trackingSource,
        platform: this.platform,
        upToDate,
        branch,
        repoSlug: slug,
        currentVersion,
        latestVersion,
        currentCommit,
        latestCommit,
        currentFullCommit,
        latestFullCommit,
        commits: mappedCommits,
      };
    } catch (err) {
      console.error(`[UpdateCheck:${this.platform}] Failed:`, sanitizeError(err));
      const pkgSlug = pkgMeta?.repoSlug || "";
      return {
        ok: false,
        platform: this.platform,
        currentVersion,
        error: formatGithubError(err, pkgSlug),
      };
    }
  }

  async getAppData() {
    switch (this.platform) {
      case "KOYEB": {
        if (!this.config.KOYEB_API_KEY) return false;
        const serviceId = this.env.KOYEB_SERVICE_ID;
        const serviceName = this.config.KOYEB_SERVICE_NAME || this.env.KOYEB_SERVICE_NAME;
        if (!serviceId && !serviceName) return false;
        const response = await this.koyeb.get("/services");
        const services = response?.data?.services || [];
        return (
          services.find((app) => (serviceId && app.id === serviceId) || (serviceName && app.name === serviceName)) ||
          false
        );
      }
      case "RENDER": {
        if (!this.config.RENDER_API_KEY) return false;
        const serviceId = this.env.RENDER_SERVICE_ID;
        const serviceName = this.config.RENDER_APP_NAME || this.env.RENDER_SERVICE_NAME;
        if (!serviceId && !serviceName) return false;
        const response = await this.render.get("/services");
        const services = Array.isArray(response?.data) ? response.data : [];
        const appData = services.find(
          (item) =>
            (serviceId && item.service?.id === serviceId) ||
            (serviceName && item.service?.name === serviceName)
        );
        return appData?.service
          ? {
              id: appData.service.id,
              name: appData.service.name,
              region: appData.service.serviceDetails?.region,
              runtime: appData.service.serviceDetails?.runtime,
            }
          : false;
      }
      default:
        return false;
    }
  }

  async deploymentInfo() {
    try {
      switch (this.platform) {
        case "KOYEB": {
          const app = await this.getAppData();
          if (!app?.id) return false;
          const { data } = await this.koyeb.get(`/deployments?service_id=${encodeURIComponent(app.id)}`);
          return data?.deployments?.[0]?.status || false;
        }
        case "RENDER": {
          const app = await this.getAppData();
          if (!app?.id) return false;
          const { data } = await this.render.get(`/services/${app.id}/deploys?limit=1`);
          return data?.[0]?.deploy?.status || false;
        }
        default:
          return false;
      }
    } catch (err) {
      console.error(`[deploymentInfo:${this.platform}]`, sanitizeError(err));
      return false;
    }
  }

  async applyLocalGitUpdate(checkResult) {
    const isRepo = checkResult?.hasGitRepo ?? (await this.git.checkIsRepo().catch(() => false));
    if (!isRepo) {
      return {
        ok: false,
        updated: false,
        restarting: false,
        platform: this.platform,
        message:
          `*_Automatic update unavailable (${this.platform})_*\n\n` +
          `_This folder is not a Git repository (no .git directory)._\n` +
          `*Manual update:*\n` +
          `1. Clone via \`git clone <repo-url>\`\n` +
          `2. Run \`npm install --legacy-peer-deps\`\n` +
          `3. Restart the bot.`,
      };
    }

    if (!this.isDirectoryWritable()) {
      return {
        ok: false,
        updated: false,
        restarting: false,
        platform: this.platform,
        message:
          `*_Update failed (${this.platform})_*\n\n` +
          `_The bot directory is read-only and cannot modify source files._`,
      };
    }

    const { branch, remoteName } = await this.getGitBranchAndRemote();
    const oldHead = await this.git.revparse(["HEAD"]).catch(() => "");
    let stashed = false;

    try {
      const status = await this.git.status();
      if (status.files && status.files.length > 0) {
        await this.git.stash(["push", "-m", "xbotmd-auto-update"]);
        stashed = true;
      }

      await this.git.pull(remoteName, branch);

      if (stashed) {
        try {
          await this.git.stash(["pop"]);
        } catch (stashErr) {
          console.warn("[Update] Stash pop conflict:", sanitizeError(stashErr));
        }
      }

      let pkgChanged = false;
      if (oldHead) {
        const diffSummary = await this.git.diff(["--name-only", oldHead, "HEAD"]).catch(() => "");
        pkgChanged = diffSummary.split("\n").some((f) => f.trim() === "package.json");
      }

      if (pkgChanged) {
        try {
          await this.runCommand("npm install --legacy-peer-deps --no-audit --no-fund");
        } catch (npmErr) {
          return {
            ok: false,
            updated: true,
            restarting: false,
            platform: this.platform,
            error: sanitizeError(npmErr),
            message:
              `*_Code pulled on ${this.platform}, but dependency installation failed:_*\n` +
              `\`\`\`${sanitizeError(npmErr)}\`\`\`\n` +
              `_Run \`npm install --legacy-peer-deps\` manually and restart the bot._`,
          };
        }
      }

      const newFullHead = String(await this.git.revparse(["HEAD"]).catch(() => "")).trim().toLowerCase();
      const newHead = newFullHead ? newFullHead.slice(0, 7) : "";
      const targetFull = String(checkResult?.latestFullCommit || "").trim().toLowerCase();
      if (targetFull && newFullHead && newFullHead !== targetFull) {
        return {
          ok: false,
          updated: false,
          restarting: false,
          platform: this.platform,
          error: `Post-pull HEAD (${newHead}) does not match expected commit (${targetFull.slice(0, 7)}).`,
          message: `*_Update verification failed on ${this.platform}:_* _Local commit (${newHead}) did not advance to ${targetFull.slice(0, 7)}._`,
        };
      }

      if (newFullHead) {
        const pkgAfter = this.readPackageMeta();
        writeVersionMetadata(
          this.cwd,
          {
            repository: checkResult?.repoSlug || pkgAfter.repoSlug || "",
            branch,
            commit: newFullHead,
            version: pkgAfter.version,
          },
          this.fs
        );
      }

      const managedByPm2 = this.hasPm2Supervisor();

      if (this.platform === "TERMUX" && !managedByPm2) {
        return {
          ok: true,
          updated: true,
          restarting: false,
          platform: this.platform,
          newCommit: newHead,
          newFullCommit: newFullHead,
          message:
            `*_Bot updated successfully on Termux!_* (${newHead || "latest"})\n\n` +
            `_Please restart the bot in Termux to apply changes:_\n` +
            `_Press \`Ctrl+C\`, then run \`npm start\` or \`node index.js\`._`,
        };
      }

      return {
        ok: true,
        updated: true,
        restarting: true,
        platform: this.platform,
        newCommit: newHead,
        newFullCommit: newFullHead,
        message: `*_Bot updated successfully on ${this.platform}!_* (${newHead || "latest"})\n_Restarting bot process..._`,
      };
    } catch (err) {
      if (stashed) {
        try { await this.git.stash(["pop"]); } catch {}
      }
      console.error(`[Update:${this.platform}] Failed:`, sanitizeError(err));
      return {
        ok: false,
        updated: false,
        restarting: false,
        platform: this.platform,
        error: sanitizeError(err),
        message: `*_Update failed on ${this.platform}:_* ${sanitizeError(err)}`,
      };
    }
  }

  async applyZipUpdate(checkResult) {
    if (!this.isDirectoryWritable()) {
      return {
        ok: false,
        updated: false,
        restarting: false,
        platform: this.platform,
        message:
          `*_Update failed (${this.platform})_*\n\n` +
          `_The bot directory is read-only and cannot modify source files._`,
      };
    }

    const pkgMeta = this.readPackageMeta();
    const resolved = await this.resolveNonGitTarget(pkgMeta);
    const slug = checkResult?.repoSlug || resolved.repoSlug;
    const branch = checkResult?.branch || resolved.branch || "main";
    const targetFullCommit = String(checkResult?.latestFullCommit || "").trim().toLowerCase();

    if (!slug || !targetFullCommit) {
      return {
        ok: false,
        updated: false,
        restarting: false,
        platform: this.platform,
        error: "Missing GitHub repository or target commit SHA for ZIP update.",
        message: `*_Update failed on ${this.platform}:_* _Missing repository or target commit SHA._`,
      };
    }

    const tempRoot = this.fs.mkdtempSync(path.join(os.tmpdir(), "xbot-zip-update-"));
    try {
      const zipUrl = `https://api.github.com/repos/${slug}/zipball/${encodeURIComponent(targetFullCommit)}`;
      const fallbackZipUrl = `https://github.com/${slug}/archive/${encodeURIComponent(targetFullCommit)}.zip`;
      const headers = this.getGithubHeaders({ Accept: "application/zip, application/octet-stream, */*" });

      let zipRes;
      try {
        zipRes = await this.http.get(zipUrl, {
          timeout: 60000,
          responseType: "arraybuffer",
          maxRedirects: 5,
          headers,
        });
      } catch (primaryErr) {
        if ([401, 403].includes(primaryErr?.response?.status)) throw primaryErr;
        zipRes = await this.http.get(fallbackZipUrl, {
          timeout: 60000,
          responseType: "arraybuffer",
          maxRedirects: 5,
          headers,
        });
      }

      const zipBuf = Buffer.isBuffer(zipRes?.data)
        ? zipRes.data
        : zipRes?.data instanceof ArrayBuffer || ArrayBuffer.isView(zipRes?.data)
        ? Buffer.from(zipRes.data)
        : null;

      const extractedRoot = parseAndExtractZip(zipBuf, tempRoot, this.fs);
      const applied = applyExtractedSourceWithBackup(extractedRoot, this.cwd, this.fs);

      if (applied.pkgChanged) {
        try {
          await this.runCommand("npm install --legacy-peer-deps --no-audit --no-fund");
        } catch (npmErr) {
          return {
            ok: false,
            updated: false,
            restarting: false,
            platform: this.platform,
            error: sanitizeError(npmErr),
            message:
              `*_Source extracted on ${this.platform}, but dependency installation failed:_*\n` +
              `\`\`\`${sanitizeError(npmErr)}\`\`\`\n` +
              `_Run \`npm install --legacy-peer-deps\` manually and restart the bot._`,
          };
        }
      }

      const pkgAfter = this.readPackageMeta();
      writeVersionMetadata(
        this.cwd,
        {
          repository: slug,
          branch,
          commit: targetFullCommit,
          version: pkgAfter.version,
        },
        this.fs
      );

      const newShort = targetFullCommit.slice(0, 7);
      const managedByPm2 = this.hasPm2Supervisor();
      if (this.platform === "TERMUX" && !managedByPm2) {
        return {
          ok: true,
          updated: true,
          restarting: false,
          platform: this.platform,
          newCommit: newShort,
          newFullCommit: targetFullCommit,
          filesUpdated: applied.filesUpdated,
          message:
            `*_Bot updated successfully on Termux!_* (${newShort})\n\n` +
            `_Applied ${applied.filesUpdated} files while preserving config & session files._\n` +
            `_Press \`Ctrl+C\`, then run \`npm start\` or \`node index.js\`._`,
        };
      }

      return {
        ok: true,
        updated: true,
        restarting: true,
        platform: this.platform,
        newCommit: newShort,
        newFullCommit: targetFullCommit,
        filesUpdated: applied.filesUpdated,
        message:
          `*_Bot updated successfully on ${this.platform}!_* (${newShort})\n` +
          `_Applied ${applied.filesUpdated} files while preserving configuration & session data. Restarting bot process..._`,
      };
    } catch (err) {
      console.error(`[ZipUpdate:${this.platform}] Failed:`, sanitizeError(err));
      const msg = err?.response ? formatGithubError(err, slug, branch) : sanitizeError(err);
      return {
        ok: false,
        updated: false,
        restarting: false,
        platform: this.platform,
        error: msg,
        message: `*_Update failed on ${this.platform}:_* ${msg}`,
      };
    } finally {
      try {
        this.fs.rmSync(tempRoot, { recursive: true, force: true });
      } catch {}
    }
  }

  async restartProcess() {
    if (this.hasPm2Supervisor()) {
      setTimeout(() => process.exit(0), 1000);
      return true;
    }
    try {
      await this.runCommand("pm2 restart X-BOT-MD", 15000);
      return true;
    } catch {
      setTimeout(() => process.exit(0), 1000);
      return true;
    }
  }

  async applyUpdate(checkResult = null) {
    switch (this.platform) {
      case "TERMUX":
      case "VPS":
      case "LINUX":
      case "CODESPACES":
      case "REPLIT":
      case "CODESANDBOX":
      case "AWS": {
        const isRepo = checkResult?.hasGitRepo ?? (await this.git.checkIsRepo().catch(() => false));
        if (isRepo) {
          return await this.applyLocalGitUpdate(checkResult);
        }
        return await this.applyZipUpdate(checkResult);
      }

      case "KOYEB": {
        if (!this.config.KOYEB_API_KEY || (!this.config.KOYEB_SERVICE_NAME && !this.env.KOYEB_SERVICE_NAME && !this.env.KOYEB_SERVICE_ID)) {
          return {
            ok: false,
            updated: false,
            restarting: false,
            platform: "KOYEB",
            message:
              `*_Cloud redeploy required on Koyeb_*\n\n` +
              `_Modifying files inside a running Koyeb container does not persist, and automatic redeploy is not configured (missing \`KOYEB_API_KEY\` or \`KOYEB_SERVICE_NAME\`)._\n\n` +
              `*How to update on Koyeb:*\n` +
              `1. Sync/push the latest commits to your connected GitHub repository.\n` +
              `2. Open Koyeb Dashboard -> your service -> click *Redeploy*.\n` +
              `_(Or set \`KOYEB_API_KEY\` and \`KOYEB_SERVICE_NAME\` to enable one-command redeploys.)_`,
          };
        }
        try {
          const app = await this.getAppData();
          if (!app?.id) {
            return {
              ok: false,
              updated: false,
              restarting: false,
              platform: "KOYEB",
              message:
                `*_Koyeb service not found_*\n\n` +
                `_Verify \`KOYEB_API_KEY\` and \`KOYEB_SERVICE_NAME\`, or trigger *Redeploy* manually in the Koyeb Dashboard._`,
            };
          }
          await this.koyeb.post(`/services/${app.id}/redeploy`, { deployment_group: "prod" });
          return {
            ok: true,
            updated: true,
            restarting: true,
            platform: "KOYEB",
            message:
              `*_Koyeb cloud redeploy triggered!_*\n\n` +
              `_Service \`${app.name}\` is rebuilding from your connected Git repository. Note: if you run a personal fork, ensure your fork is synced with upstream first._`,
          };
        } catch (err) {
          console.error("[Update:KOYEB] Redeploy failed:", sanitizeError(err));
          return {
            ok: false,
            updated: false,
            restarting: false,
            platform: "KOYEB",
            error: sanitizeError(err),
            message: `*_Koyeb redeploy failed:_* ${sanitizeError(err)}\n_Please click *Redeploy* manually in the Koyeb Dashboard._`,
          };
        }
      }

      case "RENDER": {
        if (!this.config.RENDER_API_KEY || (!this.config.RENDER_APP_NAME && !this.env.RENDER_SERVICE_NAME && !this.env.RENDER_SERVICE_ID)) {
          return {
            ok: false,
            updated: false,
            restarting: false,
            platform: "RENDER",
            message:
              `*_Cloud redeploy required on Render_*\n\n` +
              `_Running containers on Render do not persist local file changes, and \`RENDER_API_KEY\` / \`RENDER_APP_NAME\` are not configured._\n\n` +
              `*How to update on Render:*\n` +
              `1. Sync/push the latest commits to your connected GitHub repository.\n` +
              `2. Open Render Dashboard -> *Manual Deploy* -> *Deploy latest commit*.`,
          };
        }
        try {
          const app = await this.getAppData();
          if (!app?.id) {
            return {
              ok: false,
              updated: false,
              restarting: false,
              platform: "RENDER",
              message: `*_Render service not found._* _Verify \`RENDER_API_KEY\` and \`RENDER_APP_NAME\`._`,
            };
          }
          const res = await this.render.post(`/services/${app.id}/deploys`, { clearCache: "do_not_clear" });
          if (res.status >= 200 && res.status < 300) {
            return {
              ok: true,
              updated: true,
              restarting: true,
              platform: "RENDER",
              message: `*_Render deploy triggered for \`${app.name}\`!_*\n_Rebuilding from your connected Git repository..._`,
            };
          }
          throw new Error(`Unexpected status ${res.status}`);
        } catch (err) {
          console.error("[Update:RENDER] Deploy failed:", sanitizeError(err));
          return {
            ok: false,
            updated: false,
            restarting: false,
            platform: "RENDER",
            error: sanitizeError(err),
            message: `*_Render deploy failed:_* ${sanitizeError(err)}`,
          };
        }
      }

      case "HEROKU": {
        if (!this.config.HEROKU_API_KEY || !this.config.HEROKU_APP_NAME) {
          return {
            ok: false,
            updated: false,
            restarting: false,
            platform: "HEROKU",
            message:
              `*_Heroku update unavailable_*\n\n` +
              `_Set \`HEROKU_API_KEY\` and \`HEROKU_APP_NAME\`, or redeploy from your connected GitHub repo in the Heroku Dashboard._`,
          };
        }
        const isRepo = await this.git.checkIsRepo().catch(() => false);
        if (!isRepo) {
          return {
            ok: false,
            updated: false,
            restarting: false,
            platform: "HEROKU",
            message:
              `*_Heroku container redeploy required_*\n\n` +
              `_No \`.git\` directory found inside the running dyno. Sync your GitHub fork and trigger a new deploy from the Heroku Dashboard._`,
          };
        }
        try {
          const { branch, remoteName } = await this.getGitBranchAndRemote();
          const { data: app } = await this.http.get(`https://api.heroku.com/apps/${this.config.HEROKU_APP_NAME}`, {
            headers: {
              Authorization: `Bearer ${this.config.HEROKU_API_KEY}`,
              Accept: "application/vnd.heroku+json; version=3",
            },
          });
          await this.git.fetch(remoteName, branch);
          await this.git.reset(["--hard", `${remoteName}/${branch}`]);
          const gitUrl = app.git_url.replace("https://", `https://api:${this.config.HEROKU_API_KEY}@`);
          try { await this.git.addRemote("heroku", gitUrl); } catch {}
          await this.git.push("heroku", `${branch}:main`, { "--force": null });
          return {
            ok: true,
            updated: true,
            restarting: true,
            platform: "HEROKU",
            message: `*_Heroku update pushed and rebuilding!_*`,
          };
        } catch (err) {
          console.error("[Update:HEROKU] Failed:", sanitizeError(err));
          return {
            ok: false,
            updated: false,
            restarting: false,
            platform: "HEROKU",
            error: sanitizeError(err),
            message: `*_Heroku update failed:_* ${sanitizeError(err)}`,
          };
        }
      }

      default: {
        const isContainer = CLOUD_CONTAINER_PLATFORMS.has(this.platform);
        const isRepo = await this.git.checkIsRepo().catch(() => false);
        if (isRepo && this.isDirectoryWritable() && !isContainer) {
          return await this.applyLocalGitUpdate(checkResult);
        }
        return {
          ok: false,
          updated: false,
          restarting: false,
          platform: this.platform,
          message:
            `*_Automatic in-place update is not supported on ${this.platform}_*\n\n` +
            `_Container/managed environments reset local changes on restart._\n\n` +
            `*How to update:*\n` +
            `1. Pull or sync the latest code in your Git repository.\n` +
            `2. Rebuild/redeploy your ${this.platform} service or container image.`,
        };
      }
    }
  }

  async update() {
    const res = await this.applyUpdate();
    return Boolean(res?.ok);
  }

  async setVar(key, value) {
    if (LOCAL_ENV_PLATFORMS.has(this.platform)) {
      try {
        const envPath = this.getEnvFilePath();
        let envFile = "";
        try {
          envFile = this.fs.readFileSync(envPath, "utf-8");
        } catch {}
        const lines = envFile ? envFile.trim().split("\n") : [];
        let found = false;
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].startsWith(`${key}=`)) {
            lines[i] = `${key}="${value}"`;
            found = true;
            break;
          }
        }
        if (!found) lines.push(`${key}="${value}"`);
        this.fs.writeFileSync(envPath, lines.join("\n"));
        if (key === "SESSION" || key === "SESSION_ID") {
          this.fs.rmSync(path.join(this.cwd, "lib", "session"), { recursive: true, force: true });
        }
        setTimeout(() => process.exit(0), 1000).unref?.();
        return true;
      } catch (e) {
        console.error("Failed to set variable:", e.message);
        return false;
      }
    }

    switch (this.platform) {
      case "KOYEB": {
        const app = await this.getAppData();
        if (!app?.id) return false;
        const fetchDeploymentData = await this.koyeb.get(`/deployments/${app.latest_deployment_id}`);
        const deployedRegion = fetchDeploymentData.data.deployment.definition.env
          .flatMap((item) => item.scopes || [])
          .find((scope) => scope.startsWith("region:"));
        const envVars = fetchDeploymentData.data.deployment.definition.env.map((envVar) =>
          envVar.key === key ? { ...envVar, value } : envVar
        );
        if (!envVars.some((envVar) => envVar.key === key)) {
          envVars.push({ scopes: deployedRegion ? [deployedRegion] : [], key, value });
        }
        const setVariable = await this.koyeb.patch(`/services/${app.id}`, {
          definition: { ...fetchDeploymentData.data.deployment.definition, env: envVars },
        });
        return setVariable.status === 200;
      }

      case "RENDER": {
        const app = await this.getAppData();
        if (!app?.id) return false;
        const getVars = await this.render.get(`/services/${app.id}/env-vars`);
        const envVars = getVars.data.map((env) =>
          env.envVar.key === key ? { ...env.envVar, value } : env.envVar
        );
        if (!envVars.some((envVar) => envVar.key === key)) {
          envVars.push({ key, value });
        }
        const setVariable = await this.render.put(`/services/${app.id}/env-vars`, envVars);
        await this.update();
        return setVariable.status === 200;
      }

      case "HEROKU": {
        if (!this.config.HEROKU_APP_NAME || !this.config.HEROKU_API_KEY) return false;
        try {
          await this.heroku.patch("/config-vars", { [key.toUpperCase()]: value });
          return true;
        } catch (error) {
          console.error("Error setting config var on Heroku:", sanitizeError(error));
          return false;
        }
      }

      default:
        console.log("Unsupported platform.", this.platform);
        return false;
    }
  }

  async deleteVar(key) {
    if (LOCAL_ENV_PLATFORMS.has(this.platform)) {
      try {
        const envPath = this.getEnvFilePath();
        const envFile = this.fs.readFileSync(envPath, "utf-8");
        const lines = envFile.trim().split("\n");
        const newLines = lines.filter((line) => !line.startsWith(`${key}=`));
        if (newLines.length === lines.length) return false;
        this.fs.writeFileSync(envPath, newLines.join("\n"));
        setTimeout(() => process.exit(0), 1000).unref?.();
        return true;
      } catch {
        return false;
      }
    }

    switch (this.platform) {
      case "KOYEB": {
        const app = await this.getAppData();
        if (!app?.id) return false;
        const fetchDeploymentData = await this.koyeb.get(`/deployments/${app.latest_deployment_id}`);
        if (!fetchDeploymentData.data.deployment.definition.env.some((env) => env.key === key)) return false;
        const envVars = fetchDeploymentData.data.deployment.definition.env.filter((envVar) => envVar.key !== key);
        const delVariable = await this.koyeb.patch(`/services/${app.id}`, {
          definition: { ...fetchDeploymentData.data.deployment.definition, env: envVars },
        });
        return delVariable.status === 200;
      }

      case "RENDER": {
        const app = await this.getAppData();
        if (!app?.id) return false;
        const getVars = await this.render.get(`/services/${app.id}/env-vars`);
        if (!getVars.data.some((env) => env.envVar.key === key)) return false;
        const envVars = getVars.data
          .filter((env) => env.envVar.key !== key)
          .map((env) => ({ key: env.envVar.key, value: env.envVar.value }));
        const delVariable = await this.render.put(`/services/${app.id}/env-vars`, envVars);
        await this.update();
        return delVariable.status === 200;
      }

      case "HEROKU": {
        if (!this.config.HEROKU_APP_NAME || !this.config.HEROKU_API_KEY) return false;
        try {
          await this.heroku.patch("/config-vars", { [key.toUpperCase()]: null });
          return true;
        } catch (error) {
          console.error(`Failed to delete ${key} from Heroku:`, sanitizeError(error));
          return false;
        }
      }

      default:
        console.log("Unsupported platform.", this.platform);
        return false;
    }
  }

  async getVars() {
    if (LOCAL_ENV_PLATFORMS.has(this.platform)) {
      try {
        const envFile = this.fs.readFileSync(this.getEnvFilePath(), "utf-8");
        return envFile
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((line) => {
            const eq = line.indexOf("=");
            if (eq === -1) return null;
            const rawKey = line.slice(0, eq);
            let value = line.slice(eq + 1).trim();
            if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
            return { key: rawKey.trim(), value };
          })
          .filter(Boolean);
      } catch {
        return [];
      }
    }

    switch (this.platform) {
      case "KOYEB": {
        const app = await this.getAppData();
        if (!app?.id) return [];
        const fetchDeploymentData = await this.koyeb.get(`/deployments/${app.latest_deployment_id}`);
        return fetchDeploymentData.data.deployment.definition.env.map((item) => ({ key: item.key, value: item.value })) || [];
      }

      case "RENDER": {
        const app = await this.getAppData();
        if (!app?.id) return [];
        const getVars = await this.render.get(`/services/${app.id}/env-vars`);
        return getVars.data.map((env) => ({ key: env.envVar.key, value: env.envVar.value })) || [];
      }

      case "HEROKU": {
        if (!this.config.HEROKU_APP_NAME || !this.config.HEROKU_API_KEY) return [];
        try {
          const { data } = await this.heroku.get("/config-vars");
          return Object.entries(data).map(([key, value]) => ({ key, value }));
        } catch (error) {
          console.error("Failed to fetch Heroku config vars:", sanitizeError(error));
          return [];
        }
      }

      default:
        console.log("Unsupported platform.", this.platform);
        return [];
    }
  }
}

module.exports = appClient;
module.exports.parseGithubSlug = parseGithubSlug;
module.exports.compareVersions = compareVersions;
