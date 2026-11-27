const config = require("../../config");
const { default: axios } = require("axios");
const simpleGit = require("simple-git");
const git = simpleGit();
const { exec } = require("child_process");
const fs = require("fs");
const { detectPlatform } = require("./utils");

class appClient {
  constructor() {
    this.platform = detectPlatform();

    this.koyeb = axios.create({
      baseURL: "https://app.koyeb.com/v1",
      headers: {
        "Content-Type": "application/json;charset=UTF-8",
        Authorization: `Bearer ${config.KOYEB_API_KEY}`,
      },
    });

    this.render = axios.create({
      baseURL: "https://api.render.com/v1",
      headers: { Authorization: `Bearer ${config.RENDER_API_KEY}` },
    });

    this.heroku = axios.create({
      baseURL: `https://api.heroku.com/apps/${config.HEROKU_APP_NAME}`,
      headers: {
        Authorization: `Bearer ${config.HEROKU_API_KEY}`,
        Accept: "application/vnd.heroku+json; version=3",
        "Content-Type": "application/json",
      },
    });
  }

  async getAppData() {
    switch (this.platform) {
      case "KOYEB": {
        const response = await this.koyeb.get("/services");
        return response.data.services.find((app) => app.name === config.KOYEB_SERVICE_NAME) || false;
      }
      case "RENDER": {
        const response = await this.render.get("/services");
        const appData = response.data.find((app) => app.service.name === config.RENDER_APP_NAME);
        return appData
          ? {
              id: appData.service.id,
              name: appData.service.name,
              region: appData.service.serviceDetails.region,
              runtime: appData.service.serviceDetails.runtime,
            }
          : false;
      }
      default:
        console.log("Unsupported platform.", this.platform);
        return false;
    }
  }

  async deploymentInfo() {
    switch (this.platform) {
      case "KOYEB": {
        const app = await this.getAppData();
        const { data } = await this.koyeb.get(`/deployments?service_id/${app.id}`);
        return data.deployments[0]?.status || false;
      }
      case "RENDER":
        return false;
      default:
        console.log("Unsupported platform.", this.platform);
        return false;
    }
  }

  async update() {
    switch (this.platform) {
      case "KOYEB":
        try {
          const app = await this.getAppData();
          await this.koyeb.post(`/services/${app.id}/redeploy`, { deployment_group: "prod" });
          return true;
        } catch (e) {
          console.log("Build failed! " + e.message);
          return false;
        }

      case "RENDER":
        try {
          const app = await this.getAppData();
          const updateStatus = await this.render.post(`/services/${app.id}/deploys`, { option: "clear" });
          return updateStatus.status === 201;
        } catch (e) {
          console.log("Render update failed! " + e.message);
          return false;
        }

      case "VPS":
        try {
          await git.fetch();
          const newCommits = await git.log(["main..origin/main"]);
          if (newCommits.total > 0) {
            await git.stash(["save"]);
            await git.pull("origin", "main");
            await git.stash(["pop"]);
            if (newCommits.latest?.message.includes("package.json")) {
              await new Promise((resolve, reject) => {
                exec("npm install", (err) => (err ? reject(err) : resolve()));
              });
            }
            return true;
          }
          return false;
        } catch (e) {
          console.log("VPS update failed! " + e.message);
          return false;
        }

      case "HEROKU": {
        const commits = await git.log(["main..origin/main"]);
        if (commits.total === 0) return console.log("Bot is up-to-date!");
        const { data: app } = await axios.get(`https://api.heroku.com/apps/${config.HEROKU_APP_NAME}`, {
          headers: {
            Authorization: `Bearer ${config.HEROKU_API_KEY}`,
            Accept: "application/vnd.heroku+json; version=3",
          },
        });
        git.fetch("upstream", "main");
        git.reset("hard", ["FETCH_HEAD"]);
        const gitUrl = app.git_url.replace("https://", "https://api:" + config.HEROKU_API_KEY + "@");
        try {
          await git.addRemote("heroku", gitUrl);
        } catch {}
        await git.push("heroku", "main");
        return true;
      }

      default:
        console.log("Unsupported platform: ", this.platform);
        return false;
    }
  }

  async setVar(key, value) {
    switch (this.platform) {
      case "KOYEB": {
        const app = await this.getAppData();
        const fetchDeploymentData = await this.koyeb.get(`/deployments/${app.latest_deployment_id}`);
        const deployedRegion = fetchDeploymentData.data.deployment.definition.env
          .flatMap((item) => item.scopes)
          .find((scope) => scope.startsWith("region:"));
        const envVars = fetchDeploymentData.data.deployment.definition.env.map((envVar) =>
          envVar.key === key ? { ...envVar, value } : envVar
        );
        if (!envVars.some((envVar) => envVar.key === key)) {
          envVars.push({ scopes: [deployedRegion], key, value });
        }
        const setVariable = await this.koyeb.patch(`/services/${app.id}`, {
          definition: { ...fetchDeploymentData.data.deployment.definition, env: envVars },
        });
        return setVariable.status === 200;
      }

      case "RENDER": {
        const app = await this.getAppData();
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

      case "VPS":
        try {
          let envFile = "";
          try {
            envFile = fs.readFileSync("./config.env", "utf-8");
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
          fs.writeFileSync("./config.env", lines.join("\n"));
          if (key === "SESSION") {
            fs.rmSync("./lib/session", { recursive: true, force: true });
          }
          setTimeout(() => process.exit(0), 1000);
          return true;
        } catch (e) {
          console.error("Failed to set variable:", e.message);
          return false;
        }

      case "HEROKU": {
        if (!config.HEROKU_APP_NAME || !config.HEROKU_API_KEY) return false;
        try {
          await this.heroku.patch("/config-vars", { [key.toUpperCase()]: value });
          return true;
        } catch (error) {
          console.error("Error setting config var on Heroku:", error.message);
          return false;
        }
      }

      default:
        console.log("Unsupported platform.", this.platform);
        return false;
    }
  }

  async deleteVar(key) {
    switch (this.platform) {
      case "KOYEB": {
        const app = await this.getAppData();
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
        const getVars = await this.render.get(`/services/${app.id}/env-vars`);
        if (!getVars.data.some((env) => env.envVar.key === key)) return false;
        const envVars = getVars.data
          .filter((env) => env.envVar.key !== key)
          .map((env) => ({ key: env.envVar.key, value: env.envVar.value }));
        const delVariable = await this.render.put(`/services/${app.id}/env-vars`, envVars);
        await this.update();
        return delVariable.status === 200;
      }

      case "VPS":
        try {
          const envFile = fs.readFileSync("./config.env", "utf-8");
          const lines = envFile.trim().split("\n");
          const newLines = lines.filter((line) => !line.startsWith(`${key}=`));
          if (newLines.length === lines.length) return false;
          fs.writeFileSync("./config.env", newLines.join("\n"));
          setTimeout(() => process.exit(0), 1000);
          return true;
        } catch {
          return false;
        }

      case "HEROKU": {
        if (!config.HEROKU_APP_NAME || !config.HEROKU_API_KEY) return false;
        try {
          await axios.patch(
            `https://api.heroku.com/apps/${config.HEROKU_APP_NAME}/config-vars`,
            { [key.toUpperCase()]: null },
            {
              headers: {
                Authorization: `Bearer ${config.HEROKU_API_KEY}`,
                Accept: "application/vnd.heroku+json; version=3",
                "Content-Type": "application/json",
              },
            }
          );
          return true;
        } catch (error) {
          console.error(`Failed to delete ${key} from Heroku:`, error.message);
          return false;
        }
      }

      default:
        console.log("Unsupported platform.", this.platform);
        return false;
    }
  }

  async getVars() {
    switch (this.platform) {
      case "KOYEB": {
        const app = await this.getAppData();
        const fetchDeploymentData = await this.koyeb.get(`/deployments/${app.latest_deployment_id}`);
        return fetchDeploymentData.data.deployment.definition.env.map((item) => ({ key: item.key, value: item.value })) || [];
      }

      case "RENDER": {
        const app = await this.getAppData();
        const getVars = await this.render.get(`/services/${app.id}/env-vars`);
        return getVars.data.map((env) => ({ key: env.envVar.key, value: env.envVar.value })) || [];
      }

      case "VPS":
        try {
          const envFile = fs.readFileSync("./config.env", "utf-8");
          return envFile
            .trim()
            .split("\n")
            .filter(Boolean)
            .map((line) => {
              const [rawKey, rawValue] = line.split("=");
              let value = rawValue?.trim() || "";
              if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
              return { key: rawKey.trim(), value };
            });
        } catch {
          return [];
        }

      case "HEROKU": {
        if (!config.HEROKU_APP_NAME || !config.HEROKU_API_KEY) return [];
        try {
          const { data } = await axios.get(`https://api.heroku.com/apps/${config.HEROKU_APP_NAME}/config-vars`, {
            headers: {
              Authorization: `Bearer ${config.HEROKU_API_KEY}`,
              Accept: "application/vnd.heroku+json; version=3",
            },
          });
          return Object.entries(data).map(([key, value]) => ({ key, value }));
        } catch (error) {
          console.error("Failed to fetch Heroku config vars:", error.message);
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
