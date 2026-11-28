const appClient = require("../../../../plugins/pluginsCore/app");
const { detectPlatform } = require("../platformDetector");

class ProviderIntegration {
  constructor(options = {}) {
    this.app = options.app || new appClient(options);
    this.platform = options.platform || this.app.platform || detectPlatform();
  }

  supportsRemoteSync() {
    if (this.platform === "KOYEB") {
      return Boolean(
        this.app.config.KOYEB_API_KEY &&
          (this.app.config.KOYEB_SERVICE_NAME || process.env.KOYEB_SERVICE_NAME || process.env.KOYEB_SERVICE_ID)
      );
    }
    if (this.platform === "RENDER") {
      return Boolean(
        this.app.config.RENDER_API_KEY &&
          (this.app.config.RENDER_APP_NAME || process.env.RENDER_SERVICE_NAME || process.env.RENDER_SERVICE_ID)
      );
    }
    if (this.platform === "HEROKU") {
      return Boolean(this.app.config.HEROKU_API_KEY && this.app.config.HEROKU_APP_NAME);
    }
    if (["VPS", "TERMUX", "LINUX", "CODESPACES", "REPLIT", "CODESANDBOX"].includes(this.platform)) {
      return this.app.isDirectoryWritable();
    }
    return false;
  }

  async syncVariable(key, value) {
    if (!this.supportsRemoteSync()) {
      return {
        synced: false,
        provider: this.platform,
        reason: `Hosting provider env sync is not configured or unsupported on ${this.platform}. Bot setting was saved to persistent bot storage.`,
      };
    }

    try {
      // Avoid triggering immediate process.exit on local config.env writes during API response
      if (["VPS", "TERMUX", "LINUX", "CODESPACES", "REPLIT", "CODESANDBOX"].includes(this.platform)) {
        const fs = require("fs");
        const envPath = this.app.getEnvFilePath();
        let envFile = "";
        try { envFile = fs.readFileSync(envPath, "utf8"); } catch {}
        const lines = envFile ? envFile.trim().split("\n") : [];
        let found = false;
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].startsWith(`${key}=`)) {
            lines[i] = `${key}="${String(value)}"`;
            found = true;
            break;
          }
        }
        if (!found) lines.push(`${key}="${String(value)}"`);
        fs.writeFileSync(envPath, lines.join("\n") + "\n");
        return { synced: true, provider: this.platform, method: "config.env" };
      }

      const ok = await this.app.setVar(key, String(value));
      return {
        synced: Boolean(ok),
        provider: this.platform,
        method: `${this.platform.toLowerCase()}-api`,
        reason: ok ? undefined : `Provider ${this.platform} rejected or failed to confirm env update.`,
      };
    } catch (err) {
      return {
        synced: false,
        provider: this.platform,
        reason: err?.message || "Provider sync failed",
      };
    }
  }

  async deleteVariable(key) {
    if (!this.supportsRemoteSync()) {
      return { synced: false, provider: this.platform };
    }
    try {
      if (["VPS", "TERMUX", "LINUX", "CODESPACES", "REPLIT", "CODESANDBOX"].includes(this.platform)) {
        const fs = require("fs");
        const envPath = this.app.getEnvFilePath();
        if (!fs.existsSync(envPath)) return { synced: false, provider: this.platform };
        const lines = fs.readFileSync(envPath, "utf8").trim().split("\n");
        const filtered = lines.filter((l) => !l.startsWith(`${key}=`));
        if (filtered.length === lines.length) return { synced: false, provider: this.platform };
        fs.writeFileSync(envPath, filtered.join("\n") + (filtered.length ? "\n" : ""));
        return { synced: true, provider: this.platform, method: "config.env" };
      }
      const ok = await this.app.deleteVar(key);
      return { synced: Boolean(ok), provider: this.platform };
    } catch (err) {
      return { synced: false, provider: this.platform, reason: err?.message };
    }
  }
}

module.exports = {
  ProviderIntegration,
};
