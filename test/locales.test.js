import assert from "node:assert/strict";
import { test } from "node:test";
import { findings, pair, rules } from "./helpers.js";

const clean = (files, options) => assert.deepEqual(findings(files, options), []);

test("matching files are clean", () => clean(pair({ a: { b: "Hello {name}" } }, { a: { b: "مرحبا {name}" } })));

test("missing and extra keys point at the right line", () => {
  const [extra, missing] = findings(pair({ a: "One", b: { c: "Two" } }, { a: "واحد", d: "ثلاثة" }));
  assert.deepEqual([extra.rule, extra.subject, extra.line], ["extra-key", "d", 3]);
  assert.deepEqual([missing.rule, missing.subject, missing.line], ["missing-key", "b.c", 4]);
});

test("language folders, regions and file suffixes", () => {
  clean({ "locales/en/common.json": { a: "One" }, "locales/ar/common.json": { a: "واحد" } });
  clean({ "i18n/en-US.json": { a: "One" }, "i18n/ar_EG.json": { a: "واحد" } });
  clean({ "i18n/messages.en.json": { a: "One" }, "i18n/messages.ar.json": { a: "واحد" } });
  assert.deepEqual(rules({ "locales/en/common.json": { a: "One" } }), ["missing-language"]);
});

test("unrelated files are not translations", () => clean({ "data/en.json": { a: "One" }, "src/en/page.ts": "export default { a: 'b' }" }));

test("TypeScript objects", () => {
  const en = 'import { nav } from "./nav";\nexport default {\n  nav,\n  a: "It\'s \\u0041", // note\n  b: { "c.d": `Two` },\n} as const;';
  const ar = 'import { nav } from "./nav";\nexport default {\n  nav,\n  a: "هو A",\n  b: { "c.d": "اثنان" as const },\n};';
  clean({ "i18n/en.ts": en, "i18n/ar.ts": ar });
  assert.deepEqual(rules({ "i18n/en.ts": en, "i18n/ar.ts": "export default { nav, b: {} }" }), ["missing-key", "missing-key"]);
  clean({ "i18n/en.ts": en, "i18n/ar.ts": "export default { ...shared }" });
});

test("the default export wins over other objects", () => {
  const en = 'const nav = { a: "One" };\nexport default { nav, b: "Two" };';
  assert.deepEqual(rules({ "i18n/en.ts": en, "i18n/ar.ts": 'const nav = { a: "واحد" };\nexport default { nav };' }), ["missing-key"]);
  const named = (name, body) => `const other = { z: "Zed" };\nconst ${name}: Texts = {${body}};\nexport default ${name};`;
  assert.deepEqual(rules({ "i18n/en.ts": named("en", 'b: "Two"'), "i18n/ar.ts": named("ar", "") }), ["missing-key"]);
  clean({ "i18n/en.ts": en, "i18n/ar.ts": 'export { default } from "./arabic";' });
});

test("empty files", () => {
  assert.deepEqual(rules(pair({ a: "One" }, "")), ["parse-error"]);
  assert.deepEqual(rules(pair({ a: "One" }, "{}")), ["missing-key"]);
});

test("damaged files", () => {
  const [broken] = findings({ "locales/en.json": { a: "One" }, "locales/ar.json": '{\n  "a": "واحد"\n  "b": "اثنان"\n}' });
  assert.deepEqual([broken.rule, broken.line], ["parse-error", 3]);
  assert.deepEqual(rules(pair({ a: "One" }, '{ "a": "واحد", }')), ["parse-error"]);
});

test("duplicate, empty and untranslated texts", () => {
  const ar = '{ "a": "واحد",\n "a": "اثنان", "b": "", "c": "Try again", "d": "PDF" }';
  assert.deepEqual(rules(pair({ a: "One", b: "Two", c: "Try again", d: "PDF" }, ar)), ["duplicate-key", "empty-translation", "untranslated"]);
});

test("placeholders", () => {
  const check = (en, ar) => rules(pair({ a: en }, { a: ar }));
  assert.deepEqual(check("Hi {name}", "أهلا {nmae}"), ["placeholder-mismatch"]);
  assert.deepEqual(check("Hi {name}", "أهلا"), ["placeholder-dropped"]);
  assert.deepEqual(check("Hi {name}", "أهلا {name"), ["invalid-message"]);
  assert.deepEqual(check("Hi {name}", "أهلا }name{"), ["invalid-message"]);
  assert.deepEqual(check("Hi {{name}}", "أهلا {{ name }}"), []);
  assert.deepEqual(check("Hi {{name}}", "أهلا {{user}}"), ["placeholder-mismatch"]);
  assert.deepEqual(check("Hi {{name}}", "أهلا {name}"), ["placeholder-mismatch"]);
  assert.deepEqual(check("Pay {amount, number}", "ادفع {amount, number}"), []);
  assert.deepEqual(check("Read <b>terms</b>", "اقرأ <b>الشروط</b>"), []);
  assert.deepEqual(check("Read <b>terms</b>", "اقرأ الشروط"), ["tag-mismatch"]);
});

test("ICU plurals", () => {
  const en = "{n, plural, one {# day} other {# days}}";
  const check = (ar) => rules(pair({ a: en }, { a: ar }));
  assert.deepEqual(check("{n, plural, zero {لا أيام} one {يوم} two {يومان} few {# أيام} many {# يومًا} other {# يوم}}"), []);
  assert.deepEqual(check("{n, plural, =0 {لا أيام} =1 {يوم} =2 {يومان} few {# أيام} many {# يوما} other {# يوم}}"), []);
  assert.deepEqual(check("{n, plural, one {يوم} other {# يوم}}"), ["plural-forms"]);
  assert.deepEqual(check("{n, plural, zero {لا} one {يوم} two {يومان} few {# أيام} many {# يوما}}"), ["plural-other"]);
});

test("placeholders inside ICU forms", () => {
  const forms = (names) => `{n, plural, ${names.map((name) => `${name} {{user}}`).join(" ")}}`;
  clean(pair({ a: forms(["one", "other"]) }, { a: forms(["zero", "one", "two", "few", "many", "other"]) }));
});

test("plural keys", () => {
  const en = { d_one: "{{count}} day", d_other: "{{count}} days" };
  const all = { d_zero: "لا أيام", d_one: "يوم", d_two: "يومان", d_few: "{{count}} أيام", d_many: "{{count}} يوما", d_other: "{{count}} يوم" };
  clean(pair(en, all));
  assert.deepEqual(rules(pair(en, { d_one: "يوم", d_other: "{{count}} يوم" })), ["plural-forms"]);
  assert.deepEqual(rules(pair(en, {})), ["missing-key"]);
  assert.deepEqual(rules(pair({ "d#one": "{n} day", "d#other": "{n} days" }, { "d#one": "يوم" })), ["plural-forms", "plural-other"]);
  assert.deepEqual(rules(pair({ enter_other: "Enter another" }, { enter_other: "أدخل آخر" })), []);
});

test("Arabic text", () => {
  const check = (ar, options) => rules(pair({ a: "Text" }, { a: ar }), options);
  assert.deepEqual(check("نعم, احفظ"), ["arabic-punctuation"]);
  assert.deepEqual(check("نعم، هل أنت متأكد؟ 1,500"), []);
  assert.deepEqual(check("قيد اﻻنتظار"), ["presentation-forms"]);
  assert.deepEqual(check("محمد ﷺ"), []);
  assert.deepEqual(check("رقم \u2066123"), ["bidi-balance"]);
  assert.deepEqual(check("جارٍ ١٢"), []);
  const on = { "arabic-tashkeel": "warning", "arabic-digits": "error" };
  assert.deepEqual(check("جارٍ ١٢", { rules: on }), ["arabic-digits", "arabic-tashkeel"]);
});

test("ignored keys", () => clean(pair({ brand_a: "Yes", a: "Yes" }, { brand_b: "نعم,", a: "نعم" }), { ignoreKeys: ["brand_*"] }));
