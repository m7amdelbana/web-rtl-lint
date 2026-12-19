import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createConfig } from "../src/config.js";
import { lint } from "../src/engine.js";

/** Writes a small project, checks it and returns the findings. */
export function withProject(files, use) {
  const root = mkdtempSync(join(tmpdir(), "web-rtl-lint-"));
  try {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), typeof content === "string" ? content : JSON.stringify(content, null, 2));
    }
    return use(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export const findings = (files, options) => withProject(files, (root) => lint(root, createConfig(options)).findings);
export const rules = (files, options) => findings(files, options).map((finding) => finding.rule).sort();
export const pair = (en, ar) => ({ "src/locales/en.json": en, "src/locales/ar.json": ar });
