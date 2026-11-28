const fs = require("fs");
const path = require("path");
const { detectPlatform } = require("../../../plugins/pluginsCore/utils");
const config = require("../../../config");

function getPlatformSummary(env = process.env, opts = {}) {
  const platform = detectPlatform(env, opts);
  const cwd = opts.cwd || path.resolve(__dirname, "../../..");
  const hasGitRepo = fs.existsSync(path.join(cwd, ".git"));
  let writableFs = false;
  try {
    fs.accessSync(cwd, fs.constants.W_OK);
    writableFs = true;
  } catch {}

  const persistentContainer = ["VPS", "TERMUX", "LINUX", "CODESPACES", "REPLIT", "CODESANDBOX"].includes(platform);

  const providerIntegration = {
    provider: platform,
    configured: false,
    method: "bot-database",
    instructions: "",
  };

  if (platform === "KOYEB") {
    providerIntegration.configured = Boolean(
      config.KOYEB_API_KEY && (config.KOYEB_SERVICE_NAME || env.KOYEB_SERVICE_NAME || env.KOYEB_SERVICE_ID)
    );
    providerIntegration.method = providerIntegration.configured ? "koyeb-api" : "manual-dashboard";
    providerIntegration.instructions = providerIntegration.configured
      ? "Koyeb API integration active. Service env vars and redeploys can be triggered via API."
      : "Set KOYEB_API_KEY and KOYEB_SERVICE_NAME, or update environment variables in the Koyeb Dashboard -> Service Settings.";
  } else if (platform === "RENDER") {
    providerIntegration.configured = Boolean(
      config.RENDER_API_KEY && (config.RENDER_APP_NAME || env.RENDER_SERVICE_NAME || env.RENDER_SERVICE_ID)
    );
    providerIntegration.method = providerIntegration.configured ? "render-api" : "manual-dashboard";
    providerIntegration.instructions = providerIntegration.configured
      ? "Render API integration active. Environment changes trigger a new service deploy."
      : "Set RENDER_API_KEY and RENDER_APP_NAME, or manage environment variables in the Render Dashboard -> Environment.";
  } else if (platform === "HEROKU") {
    providerIntegration.configured = Boolean(config.HEROKU_API_KEY && config.HEROKU_APP_NAME);
    providerIntegration.method = providerIntegration.configured ? "heroku-api" : "manual-dashboard";
    providerIntegration.instructions = providerIntegration.configured
      ? "Heroku API integration active."
      : "Set HEROKU_API_KEY and HEROKU_APP_NAME, or edit Config Vars in the Heroku Dashboard.";
  } else if (platform === "RAILWAY") {
    providerIntegration.method = "manual-dashboard";
    providerIntegration.instructions =
      "Bot-managed settings persist in MongoDB. To update hosting variables permanently on Railway, edit Variables in your Railway project dashboard.";
  } else if (platform === "DOCKER") {
    providerIntegration.method = "container-env";
    providerIntegration.instructions =
      "Bot-managed settings persist in MongoDB. Hosting container env vars should be updated via docker run / docker-compose.yml and container recreate.";
  } else if (platform === "TERMUX") {
    providerIntegration.configured = writableFs;
    providerIntegration.method = "config-env";
    providerIntegration.instructions =
      "Termux detected. Bot-managed settings persist in MongoDB and local config.env is writable.";
  } else {
    providerIntegration.configured = writableFs;
    providerIntegration.method = "config-env";
    providerIntegration.instructions =
      "Bot-managed settings persist in MongoDB" + (writableFs ? " and local config.env." : ".");
  }

  return {
    platform,
    hasGitRepo,
    writableFs,
    ephemeralFilesystem: !persistentContainer,
    providerIntegration,
  };
}

module.exports = {
  detectPlatform,
  getPlatformSummary,
};
