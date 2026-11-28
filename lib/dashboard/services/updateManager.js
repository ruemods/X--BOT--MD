const appClient = require("../../../plugins/pluginsCore/app");

let lastCheckedAt = null;
let lastResult = null;

async function checkUpdates(options = {}) {
  const client = options.client || new appClient(options);
  const res = await client.checkForUpdates();
  lastCheckedAt = new Date().toISOString();
  lastResult = { ...res, checkedAt: lastCheckedAt };
  return lastResult;
}

function getCachedUpdateState(options = {}) {
  const client = options.client || new appClient(options);
  const meta = client.readPackageMeta();
  return {
    platform: client.platform,
    currentVersion: lastResult?.currentVersion || meta.version,
    latestVersion: lastResult?.latestVersion || null,
    currentCommit: lastResult?.currentCommit || client.getVersionMeta?.()?.commit?.slice(0, 7) || null,
    latestCommit: lastResult?.latestCommit || null,
    currentFullCommit: lastResult?.currentFullCommit || client.getVersionMeta?.()?.commit || null,
    latestFullCommit: lastResult?.latestFullCommit || null,
    branch: lastResult?.branch || null,
    repoSlug: lastResult?.repoSlug || meta.repoSlug || null,
    updateAvailable: lastResult ? Boolean(lastResult.ok && !lastResult.upToDate) : null,
    upToDate: lastResult?.upToDate ?? null,
    commits: lastResult?.commits || [],
    lastCheckedAt,
    error: lastResult?.ok === false ? lastResult.error : null,
    source: lastResult?.source || null,
  };
}

async function applyUpdates(options = {}) {
  const client = options.client || new appClient(options);
  const latest = await checkUpdates({ client });
  if (!latest.ok) {
    return { ok: false, error: latest.error, state: latest };
  }
  if (latest.upToDate) {
    return {
      ok: true,
      updated: false,
      restarting: false,
      message: "Bot is already up-to-date!",
      state: latest,
    };
  }
  const outcome = await client.applyUpdate(latest);
  return {
    ...outcome,
    state: latest,
  };
}

module.exports = {
  checkUpdates,
  getCachedUpdateState,
  applyUpdates,
};
