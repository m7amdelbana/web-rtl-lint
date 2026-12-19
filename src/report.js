import { readFileSync } from "node:fs";
import { RULES } from "./rules.js";

export const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const count = (number, noun) => `${number} ${noun}${number === 1 ? "" : "s"}`;

export function summary(findings, scanned) {
  if (!findings.length) return `No problems in ${count(scanned, "file")}.`;
  const errors = findings.filter((finding) => finding.severity === "error").length;
  return `${count(errors, "error")}, ${count(findings.length - errors, "warning")} in ${count(scanned, "file")} checked.`;
}

export function text(findings, scanned, color = false) {
  const paint = (code, value) => (color ? `\x1b[${code}m${value}\x1b[0m` : value);
  const lines = [];
  let path;
  for (const finding of findings) {
    if (finding.path !== path) {
      if (path !== undefined) lines.push("");
      path = finding.path;
      lines.push(paint("1", path));
    }
    const severity = paint(finding.severity === "error" ? "31" : "33", finding.severity.padEnd(7));
    lines.push(`  ${String(finding.line).padStart(5)}  ${severity}  ${finding.message}  ${paint("2", finding.rule)}`);
  }
  if (lines.length) lines.push("");
  return [...lines, summary(findings, scanned)].join("\n");
}

export function json(findings, scanned) {
  const rows = findings.map(({ rule, severity, path, line, message }) => ({ rule, severity, path, line, message }));
  return JSON.stringify({ filesChecked: scanned, findings: rows }, null, 2);
}

export function github(findings, scanned, prefix = "") {
  const escape = (value) => value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const property = (value) => escape(value).replace(/:/g, "%3A").replace(/,/g, "%2C");
  const ordered = [...findings].sort((a, b) => (a.severity === "error" ? 0 : 1) - (b.severity === "error" ? 0 : 1));
  const lines = ordered.map(
    (f) => `::${f.severity} file=${property(prefix + f.path)},line=${f.line},title=${f.rule}::${escape(f.message)}`,
  );
  return [...lines, summary(findings, scanned)].join("\n");
}

export function markdown(findings, scanned) {
  const lines = ["### web-rtl-lint", "", summary(findings, scanned)];
  if (findings.length) {
    const counts = new Map();
    for (const { rule } of findings) counts.set(rule, (counts.get(rule) ?? 0) + 1);
    lines.push("", "| Rule | Count | Meaning |", "| --- | ---: | --- |");
    for (const [rule, number] of [...counts].sort((a, b) => b[1] - a[1])) lines.push(`| \`${rule}\` | ${number} | ${RULES[rule][1]} |`);
  }
  return `${lines.join("\n")}\n`;
}

export function sarif(findings, scanned, prefix = "") {
  const rules = [...new Set(findings.map((finding) => finding.rule))].sort();
  const driver = { name: "web-rtl-lint", version: VERSION, rules: rules.map((id) => ({ id, shortDescription: { text: RULES[id][1] } })) };
  const results = findings.map((f) => ({
    ruleId: f.rule,
    level: f.severity,
    message: { text: f.message },
    locations: [{ physicalLocation: { artifactLocation: { uri: encodeURI(prefix + f.path) }, region: { startLine: f.line } } }],
  }));
  return JSON.stringify({ $schema: "https://json.schemastore.org/sarif-2.1.0.json", version: "2.1.0", runs: [{ tool: { driver }, results }] }, null, 2);
}
