import assert from "node:assert/strict";
import { chmodSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { main } from "../src/cli.js";
import { findings, pair, rules, withProject } from "./helpers.js";

const project = pair({ a: "Yes", b: "No" }, { a: "نعم," });

function run(root, ...options) {
  const output = [];
  const errors = [];
  const code = main([root, ...options], { print: (line) => output.push(line), printError: (line) => errors.push(line) });
  return { code, output: output.join("\n"), errors: errors.join("\n") };
}

test("exit codes", () =>
  withProject(project, (root) => {
    assert.equal(run(root).code, 1);
    assert.equal(run(root, "--fail-on", "never").code, 0);
    assert.equal(run(root, "--only", "arabic-punctuation").code, 0);
    assert.equal(run(root, "--only", "arabic-punctuation", "--fail-on", "warning").code, 1);
    for (const wrong of [["--only", "nope"], ["--nope"], ["--format", "xml"], ["--fail-on", "x"], ["--config", "absent.json"], ["--baseline", "absent.json"]]) {
      assert.equal(run(root, ...wrong).code, 2, wrong.join(" "));
    }
    assert.equal(run(join(root, "absent")).code, 2);
  }));

test("formats", () =>
  withProject({ ...project, "my app/a.css": ".a { left: 4px }" }, (root) => {
    assert.equal(JSON.parse(run(root, "--format", "json").output).findings.length, 3);
    assert.match(run(root, "--format", "sarif").output, /my%20app\/a\.css/);
    assert.match(run(root, "--format", "github").output, /^::error file=.*title=missing-key::/);
    assert.match(run(root).output, /1 error, 2 warnings in 3 files checked\.$/);
  }));

test("a baseline hides only known problems", () =>
  withProject(project, (root) => {
    const baseline = join(root, "baseline.json");
    assert.equal(run(root, "--write-baseline", baseline).code, 0);
    assert.equal(run(root, "--baseline", baseline, "--fail-on", "warning").code, 0);
    writeFileSync(join(root, "src/locales/en.json"), '{\n\n"a": "Yes", "b": "No", "c": "New" }');
    const { code, output } = run(root, "--baseline", baseline);
    assert.equal(code, 1);
    assert.match(output, /'c'/);
    assert.doesNotMatch(output, /'b'/);
    assert.equal(run(root, "--write-baseline", join(root, "absent/b.json")).code, 2);
  }));

test("config file", () => {
  const check = (config, pattern) =>
    withProject({ ...project, ".web-rtl-lint.json": config }, (root) => {
      const result = run(root);
      assert.match(result.errors, pattern);
      return result.code;
    });
  assert.equal(check({ rules: { "missing-key": "off" } }, /^$/), 0);
  assert.equal(check({ rulez: {} }, /rulez/), 2);
  assert.equal(check({ rules: { nope: "off" } }, /nope/), 2);
  assert.equal(check({ digits: "roman" }, /digits/), 2);
  assert.equal(check("[", /web-rtl-lint\.json/), 2);
});

test("ignore comments", () => {
  assert.deepEqual(rules({ "a.css": ".a { left: 4px; } /* rtl-lint:ignore */\n.b { left: 4px; }" }), ["physical-layout"]);
  assert.deepEqual(rules({ "a.css": "/* rtl-lint:ignore-next-line physical-layout */\n.a { left: 4px; }" }), []);
  assert.deepEqual(rules({ "a.css": "/* rtl-lint:ignore-file text-alignment, physical-layout */\n\n.a { left: 4px; }" }), []);
  assert.deepEqual(rules({ "a.css": ".a { left: 4px; } /* rtl-lint:ignore text-alignment */" }), ["physical-layout"]);
});

test("skipped and excluded files", () => {
  const style = ".a { left: 4px }";
  assert.deepEqual(findings({ "node_modules/a.css": style, "dist/a.css": style, "a.min.css": style, "src/stories/a.css": style }), []);
  assert.deepEqual(findings({ "src/legacy/a.css": style }, { exclude: ["legacy"] }), []);
  assert.deepEqual(findings({ "src/legacy/a.css": style }, { exclude: ["src/legacy/"] }), []);
  assert.equal(findings({ "src/legacy/a.css": style }, { exclude: ["lega"] }).length, 1);
});

test("unreadable files give a clear error", { skip: process.getuid?.() === 0 || process.platform === "win32" }, () =>
  withProject(project, (root) => {
    chmodSync(join(root, "src/locales/ar.json"), 0);
    const { code, errors } = run(root);
    assert.equal(code, 2);
    assert.match(errors, /ar\.json/);
  }));

test("broken links are skipped", () =>
  withProject(project, (root) => {
    symlinkSync("/nowhere/at/all.css", join(root, "gone.css"));
    assert.equal(run(root).code, 1);
  }));
