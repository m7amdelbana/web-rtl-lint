import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { glob } from "./config.js";
import { Locales } from "./locales.js";
import { checkSource, setsDirection } from "./source.js";
import { Lines } from "./text.js";

const SKIPPED = new Set(["node_modules", "dist", "build", "out", "coverage", "vendor", "storybook-static", "stories", "__tests__", "__mocks__"]);
const SOURCE = /\.(?:tsx|jsx|ts|js|mjs|vue|svelte|html|css|scss|less)$/;
const NOT_SOURCE = /\.d\.ts$|\.(?:test|spec|stories|story|min|config)\.\w+$/;
const MAX_SIZE = 1_000_000;
const FLIPS_CSS = /"(?:rtlcss|postcss-rtlcss|postcss-rtl|rtlcss-webpack-plugin|stylis-plugin-rtl|stylis-rtl|stylis-rtlcss|@mui\/stylis-plugin-rtl)"\s*:/;
const IGNORE = /rtl-lint:ignore(-next-line|-file)?(?![\w-])[ \t]*([a-z][a-z-]*(?:[ \t]*,[ \t]*[a-z][a-z-]*)*)?/g;

function listFiles(root, config) {
  const patterns = config.exclude.map((pattern) => pattern.replace(/\/$/, "")).map((pattern) => [pattern.includes("/"), glob(pattern)]);
  const excluded = (path, name) => patterns.some(([full, pattern]) => pattern.test(full ? path : name));
  const files = [];
  const walk = (folder) => {
    const entries = readdirSync(join(root, folder), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (excluded(path, entry.name)) continue;
      if (entry.isDirectory()) {
        if (!entry.name.startsWith(".") && !SKIPPED.has(entry.name)) walk(path);
      } else if (entry.isFile()) files.push(path);
    }
  };
  walk("");
  return files;
}

function readIgnores(text) {
  const ignores = new Map();
  if (!text.includes("rtl-lint:ignore")) return ignores;
  text.split("\n").forEach((line, index) => {
    for (const [, scope, rules] of line.matchAll(IGNORE)) {
      const target = { "-file": 0, "-next-line": index + 2 }[scope] ?? index + 1;
      const names = rules ? rules.split(",").map((rule) => rule.trim()) : [];
      ignores.set(target, [...(ignores.get(target) ?? []), names]);
    }
  });
  return ignores;
}

/** Honors rtlcss comments on the same line, or alone on the line before. */
function hasRtlIgnore(text, line) {
  if (!text.includes("rtl:ignore")) return false;
  const lines = text.split("\n");
  return /\brtl:ignore\b/.test(lines[line - 1]) || /^\s*\/\*!?\s*rtl:ignore\s*\*\/\s*$/.test(lines[line - 2] ?? "");
}

/** Returns { findings, scanned } for a project folder. */
export function lint(root, config) {
  const texts = new Map();
  const read = (path) => {
    if (!texts.has(path)) texts.set(path, readFileSync(join(root, path), "utf8"));
    return texts.get(path);
  };
  const files = listFiles(root, config);
  const locales = new Locales(config);
  const translations = new Set();
  for (const path of files) {
    const identity = locales.identify(path);
    if (!identity) continue;
    translations.add(path);
    locales.add(path, read(path), identity);
  }
  const findings = locales.run();
  const sources = files.filter(
    (path) => SOURCE.test(path) && !NOT_SOURCE.test(path) && !translations.has(path) && statSync(join(root, path)).size <= MAX_SIZE,
  );
  const inSources = new Set(sources);
  const flipped = files
    .filter((path) => /(?:^|\/)package\.json$/.test(path) && FLIPS_CSS.test(read(path)))
    .map((path) => path.slice(0, -"package.json".length));
  const context = {
    localized: locales.groups.size > 0,
    helpers: { setsDirection: files.some((path) => SOURCE.test(path) && (inSources.has(path) || /\.config\.\w+$/.test(path)) && setsDirection(read(path))) },
  };
  for (const path of sources) {
    const text = read(path);
    const lines = new Lines(text);
    const seen = new Set();
    for (const { rule, offset, message, subject } of checkSource(text, extname(path), { ...context, flipsCss: flipped.some((folder) => path.startsWith(folder)) })) {
      const identity = `${rule}:${offset}:${subject}`;
      if (!seen.has(identity)) findings.push({ rule, path, line: lines.at(offset), message, subject });
      seen.add(identity);
    }
  }

  const ignores = new Map();
  const kept = findings.filter((finding) => {
    finding.severity = config.severity(finding.rule);
    if (finding.severity === "off") return false;
    if (!ignores.has(finding.path)) ignores.set(finding.path, readIgnores(read(finding.path)));
    if (hasRtlIgnore(read(finding.path), finding.line)) return false;
    const rules = [0, finding.line].flatMap((line) => ignores.get(finding.path).get(line) ?? []);
    return !rules.some((names) => !names.length || names.includes(finding.rule));
  });
  const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  kept.sort((a, b) => order(a.path, b.path) || a.line - b.line || order(a.rule, b.rule) || order(a.message, b.message));
  return { findings: kept, scanned: translations.size + sources.length };
}

export const fingerprint = ({ rule, path, subject }) => `${rule}|${path}|${subject}`;

export function subtractBaseline(findings, accepted) {
  const remaining = new Map();
  for (const item of accepted) remaining.set(item, (remaining.get(item) ?? 0) + 1);
  return findings.filter((finding) => {
    const key = fingerprint(finding);
    const count = remaining.get(key) ?? 0;
    if (count) remaining.set(key, count - 1);
    return !count;
  });
}
