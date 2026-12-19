import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { draw } from "../docs/make-screenshot.js";
import { RULES } from "../src/rules.js";
import { findings, pair, rules } from "./helpers.js";

const url = (path) => new URL(`../${path}`, import.meta.url);
const readme = readFileSync(url("README.md"), "utf8");

test("the rule tables match the code", () => {
  const rows = [...readme.matchAll(/^\| `([a-z-]+)` \| (error|warning|off) \|/gm)].map((row) => [row[1], row[2]]);
  assert.deepEqual(Object.fromEntries(rows), Object.fromEntries(Object.entries(RULES).map(([rule, [severity]]) => [rule, severity])));
});

test("links inside the page work", () => {
  const headings = [...readme.matchAll(/^#+ (.+)$/gm)].map((match) => match[1].toLowerCase().replace(/[^\w\- ]/g, "").replace(/ /g, "-"));
  for (const [, anchor] of readme.matchAll(/\]\(#([\w-]+)\)/g)) assert.ok(headings.includes(anchor), anchor);
  for (const [, path] of readme.matchAll(/\]\((?!#|https?:)([^)]+)\)/g)) assert.ok(existsSync(url(path)), path);
});

test("the example config works", () => {
  const { rules: severities, ...options } = JSON.parse(/```json\n([^]*?)```/.exec(readme)[1]);
  const style = ".a { left: 4px }";
  const files = { "src/legacy/a.css": style, "src/a.generated.css": style, "apps/docs/a.css": style, "src/a.css": style };
  const found = findings(files, { ...options, rules: severities });
  assert.deepEqual(found.map((f) => [f.path, f.severity]), [["src/a.css", "error"]]);
});

test("the before and after examples are right", () => {
  const translated = pair({ a: "Yes" }, { a: "نعم" });
  const examples = [
    ["a.css", ".a { margin-left: 12px }", ".a { margin-inline-start: 12px }"],
    ["a.css", ".a { padding: 0 8px 0 16px }", ".a { padding-block: 0; padding-inline: 16px 8px }"],
    ["a.jsx", 'x = <p className="pl-4 text-left" />', 'x = <p className="ps-4 text-start" />'],
    ["a.jsx", "x = <ChevronLeft />", 'x = <ChevronLeft className="rtl:-scale-x-100" />'],
    ["a.jsx", 'x = <html lang="en" />', "x = <html lang={locale} dir={dir} />"],
    ["a.jsx", "x = <button>Edit profile</button>", 'x = <button>{t("edit_profile")}</button>'],
  ];
  for (const [path, before, after] of examples) {
    assert.notDeepEqual(rules({ ...translated, [path]: before }), [], before);
    assert.deepEqual(rules({ ...translated, [path]: after }), [], after);
  }
  assert.deepEqual(rules(pair({ a: "Hello {name}" }, { a: "مرحبا {nmae}" })), ["placeholder-mismatch"]);
});

test("the listed translation locations are found", () => {
  for (const path of ["locales/ar.json", "messages/ar.json", "i18n/ar-EG.json", "locales/ar/common.json", "i18n/messages.ar.json"]) {
    const english = path.replace(/ar(-EG)?(?=[./])/, "en");
    assert.deepEqual(rules({ [english]: { a: "Yes", b: "No" }, [path]: { a: "نعم" } }), ["missing-key"], path);
  }
});

test("the screenshot is current", () => assert.equal(readFileSync(url("docs/demo.svg"), "utf8"), draw()));
