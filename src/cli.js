import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parseArgs } from "node:util";
import { checkRule, ConfigError, createConfig, FILENAME, loadConfig } from "./config.js";
import { fingerprint, lint, subtractBaseline } from "./engine.js";
import * as report from "./report.js";
import { RULES } from "./rules.js";

const HELP = `Usage: web-rtl-lint [options] [path]

Find Arabic localization and right-to-left layout problems in web projects.

Options:
  --format <name>          text (default), json, github or sarif
  --only <rules>           run only these rules, separated by commas
  --fail-on <severity>     error (default), warning or never
  --config <file>          config file (default: ${FILENAME} in the project)
  --baseline <file>        hide the problems recorded in this file
  --write-baseline <file>  record current problems and exit
  --list-rules             show every rule and exit
  --version                show the version and exit
  --help                   show this help and exit`;

const string = { type: "string" };
const boolean = { type: "boolean" };
const OPTIONS = {
  format: { ...string, default: "text" },
  only: string,
  "fail-on": { ...string, default: "error" },
  config: string,
  baseline: string,
  "write-baseline": string,
  "list-rules": boolean,
  version: boolean,
  help: { ...boolean, short: "h" },
};

function oneOf(name, value, choices) {
  if (!choices.includes(value)) throw new ConfigError(`--${name} must be ${choices.join(", ")}`);
}

function readConfig(root, options) {
  const path = options.config ?? join(root, FILENAME);
  const config = options.config || existsSync(path) ? loadConfig(path) : createConfig();
  if (!options.only) return config;
  const wanted = options.only.split(",").map((rule) => rule.trim()).filter(Boolean);
  wanted.forEach(checkRule);
  const severity = (rule) => (config.severity(rule) === "off" ? "warning" : config.severity(rule));
  const rules = Object.fromEntries(Object.keys(RULES).map((rule) => [rule, wanted.includes(rule) ? severity(rule) : "off"]));
  return createConfig({ ...config, rules });
}

function readBaseline(path) {
  let findings;
  try {
    ({ findings } = JSON.parse(readFileSync(path, "utf8")));
  } catch (error) {
    throw new ConfigError(`${path}: ${error.message}`);
  }
  if (!Array.isArray(findings)) throw new ConfigError(`${path}: not a baseline file`);
  return findings;
}

function run(argv, print) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (error) {
    throw new ConfigError(error.message);
  }
  const { values: options, positionals } = parsed;
  if (options.help) return print(HELP), 0;
  if (options.version) return print(report.VERSION), 0;
  if (options["list-rules"]) {
    for (const [rule, [severity, meaning]] of Object.entries(RULES)) print(`${rule.padEnd(22)}${severity.padEnd(9)}${meaning}`);
    return 0;
  }
  oneOf("format", options.format, ["text", "json", "github", "sarif"]);
  oneOf("fail-on", options["fail-on"], ["error", "warning", "never"]);
  if (positionals.length > 1) throw new ConfigError("give one project folder");
  const root = positionals[0] ?? ".";
  if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new ConfigError(`'${root}' is not a folder`);

  const config = readConfig(root, options);
  const accepted = options.baseline ? readBaseline(options.baseline) : [];
  const result = lint(root, config);
  const target = options["write-baseline"];
  if (target) {
    try {
      writeFileSync(target, `${JSON.stringify({ findings: result.findings.map(fingerprint).sort() }, null, 1)}\n`);
    } catch (error) {
      throw new ConfigError(error.message);
    }
    print(`Recorded ${result.findings.length} problems in ${target}.`);
    return 0;
  }
  const findings = subtractBaseline(result.findings, accepted);
  const folder = relative(".", root).split(sep).join("/");
  const prefix = folder ? `${folder}/` : "";
  if (options.format === "text") print(report.text(findings, result.scanned, process.stdout.isTTY && !process.env.NO_COLOR));
  else print(report[options.format](findings, result.scanned, prefix));
  if (options.format === "github" && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, report.markdown(findings, result.scanned));
  }
  if (options["fail-on"] === "never") return 0;
  return Number(findings.some((finding) => finding.severity === "error" || options["fail-on"] === "warning"));
}

export function main(argv, { print = console.log, printError = console.error } = {}) {
  try {
    return run(argv, print);
  } catch (error) {
    if (!(error instanceof ConfigError) && !error.syscall) throw error;
    printError(`web-rtl-lint: ${error.message}`);
    return 2;
  }
}
