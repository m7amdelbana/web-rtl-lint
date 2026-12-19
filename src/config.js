import { readFileSync } from "node:fs";
import { RULES, SEVERITIES } from "./rules.js";

export const FILENAME = ".web-rtl-lint.json";
const DIGITS = ["western", "arabic-indic"];
const isStrings = (value) => Array.isArray(value) && value.every((item) => typeof item === "string");
const OPTIONS = {
  base: [(v) => typeof v === "string", "a string"],
  targets: [isStrings, "a list of strings"],
  exclude: [isStrings, "a list of strings"],
  ignoreKeys: [isStrings, "a list of strings"],
  digits: [(v) => DIGITS.includes(v), DIGITS.join(" or ")],
  rules: [(v) => v !== null && typeof v === "object" && !Array.isArray(v), "an object"],
};

export class ConfigError extends Error {}

export function glob(pattern) {
  const source = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${source}$`, "s");
}

export function createConfig(options = {}) {
  const config = { base: "en", targets: ["ar"], exclude: [], ignoreKeys: [], digits: "western", rules: {}, ...options };
  const keys = config.ignoreKeys.map(glob);
  config.ignoresKey = (key) => keys.some((pattern) => pattern.test(key));
  config.severity = (rule) => (Object.hasOwn(config.rules, rule) ? config.rules[rule] : RULES[rule][0]);
  return config;
}

export function loadConfig(path) {
  let data;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new ConfigError(`${path}: ${error.message}`);
  }
  if (!OPTIONS.rules[0](data)) throw new ConfigError(`${path}: expected a JSON object`);
  const { $schema, ...options } = data;
  for (const [name, value] of Object.entries(options)) {
    if (!Object.hasOwn(OPTIONS, name)) {
      throw new ConfigError(`${path}: unknown option '${name}' (use ${Object.keys(OPTIONS).join(", ")})`);
    }
    if (!OPTIONS[name][0](value)) throw new ConfigError(`${path}: '${name}' must be ${OPTIONS[name][1]}`);
  }
  for (const [rule, severity] of Object.entries(options.rules ?? {})) {
    checkRule(rule);
    if (!SEVERITIES.includes(severity)) {
      throw new ConfigError(`${path}: rule '${rule}' must be ${SEVERITIES.join(", ")}`);
    }
  }
  return createConfig(options);
}

export function checkRule(rule) {
  if (!Object.hasOwn(RULES, rule)) throw new ConfigError(`unknown rule '${rule}' (run with --list-rules)`);
}
