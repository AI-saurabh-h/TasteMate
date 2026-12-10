const configKeys = require("./feature-flags.json");

function isFeatureEnabled(name, config = {}) {
  if (!Object.hasOwn(configKeys, name)) {
    return false;
  }

  const key = configKeys[name];
  if (!Object.hasOwn(config, key)) {
    return false;
  }

  const value = config[key];
  return value === true || value === "true";
}

exports.isFeatureEnabled = isFeatureEnabled;
