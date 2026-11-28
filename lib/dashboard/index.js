const { installLogInterceptor, flushDbBatch, ensureLogRetention } = require("./services/logManager");
const { applyPersistedConfigOnBoot } = require("./services/configManager");
const createDashboardRouter = require("./routes/dashboard");

const runtimeState = {
  startedAt: new Date(Date.now() - Math.floor(process.uptime() * 1000)).toISOString(),
  whatsappConnected: false,
  whatsappUser: null,
  pluginsCount: 0,
};

function attachDashboard(app) {
  installLogInterceptor();
  app.set("trust proxy", 1);
  app.use(createDashboardRouter(runtimeState));
  return runtimeState;
}

function updateDashboardRuntime(patch = {}) {
  Object.assign(runtimeState, patch);
}

module.exports = {
  attachDashboard,
  updateDashboardRuntime,
  applyPersistedConfigOnBoot,
  flushLogs: flushDbBatch,
  ensureLogRetention,
  runtimeState,
};
