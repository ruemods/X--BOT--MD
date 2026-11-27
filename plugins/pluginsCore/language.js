const config = require("../../config");
const { existsSync, readFileSync } = require("fs");
const path = require("path");

const langDir = path.join(__dirname, "language");
const configuredPath = path.join(langDir, `${config.LANGUAGE}.json`);
const fallbackPath = path.join(langDir, "english.json");

const json = existsSync(configuredPath)
  ? JSON.parse(readFileSync(configuredPath, "utf8"))
  : JSON.parse(readFileSync(fallbackPath, "utf8"));

function getString(file) {
  return json.STRINGS[file];
}

module.exports = {
  language: json,
  getString,
};
