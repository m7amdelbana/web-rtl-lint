import assert from "node:assert/strict";
import { test } from "node:test";
import { scanCode } from "../src/jsx.js";
import { findings, pair, rules } from "./helpers.js";

const translated = pair({ a: "Yes" }, { a: "نعم" });
const css = (text) => rules({ "a.css": text });
const jsx = (text, options) => rules({ ...translated, "a.tsx": text }, options);
const classes = (value) => jsx(`const a = <div className="${value}" />;`);

test("physical CSS", () => {
  const [found] = findings({ "a.css": ".a {\n  margin-left: 8px;\n}" });
  assert.deepEqual([found.rule, found.line, found.message], ["physical-layout", 2, "use margin-inline-start instead of margin-left"]);
  assert.deepEqual(css(".a { border-top-left-radius: 4px; float: right; text-align: left }"), ["physical-layout", "physical-layout", "text-alignment"]);
  assert.deepEqual(css(".a { padding: 0 8px 0 16px }"), ["physical-layout"]);
  assert.deepEqual(css("@media print { .a { .b & { left: 4px } } }"), ["physical-layout"]);
});

test("CSS that looks the same mirrored", () => {
  assert.deepEqual(css(".a { left: 0; right: 0; padding: 0 8px; margin-left: 0 }"), []);
  assert.deepEqual(css(".a { left: 50%; transform: translateX(-50%) }"), []);
  assert.deepEqual(css(".a { left: 0; width: 100% }"), []);
  assert.deepEqual(css(".a { margin-inline-start: 8px; text-align: start }"), []);
});

test("CSS that already handles direction", () => {
  assert.deepEqual(css('[dir="rtl"] .a { margin-left: 8px } .a:dir(ltr) { left: 4px } .rtl { .b { left: 4px } } [lang="ar"] .c { left: 4px } .d:not([data-lang="ar"]) { left: 4px }'), []);
  assert.deepEqual(css("/* margin-left: 8px; */ .a { background: url(left:4px;) }"), []);
  assert.deepEqual(css(".a { margin-left: 8px; /* rtl:ignore */ }"), []);
  assert.deepEqual(css(".a {\n  /* rtl:ignore */\n  margin-left: 8px;\n  left: 4px;\n}"), ["physical-layout"]);
  const styles = { "web/a.css": ".a { left: 4px }" };
  assert.deepEqual(rules({ ...styles, "web/package.json": { devDependencies: { rtlcss: "4" } } }), []);
  assert.deepEqual(rules({ ...styles, "other/package.json": { devDependencies: { rtlcss: "4" } } }), ["physical-layout"]);
});

test("SCSS, @apply and CSS in JavaScript", () => {
  assert.deepEqual(rules({ "a.scss": "// left: 4px;\n.a-#{$b} { &:hover { right: 4px; } }" }), ["physical-layout"]);
  assert.deepEqual(css(".a { @apply ml-4 mt-2; }"), ["physical-layout"]);
  assert.deepEqual(jsx("const A = styled.div`\n  margin-left: ${gap}px;\n  color: red;\n`;"), ["physical-layout"]);
  assert.deepEqual(jsx("const A = styled(B).attrs({})<Props>`left: 4px;`; const q = sql`left: 4px;`;"), ["physical-layout"]);
});

test("Tailwind classes", () => {
  const [found] = findings({ "a.tsx": 'const a = <div className="flex md:hover:-ml-2!" />;' });
  assert.equal(found.message, "use md:hover:-ms-2! instead of md:hover:-ml-2!");
  assert.deepEqual(classes("text-left rounded-tl-lg border-r pr-[12px]"), ["physical-layout", "physical-layout", "physical-layout", "text-alignment"]);
  assert.deepEqual(classes("left-0 right-0 pl-4 pr-4 border-l border-r ms-2 left-panel"), []);
  assert.deepEqual(classes("left-1/2 -translate-x-1/2"), []);
  assert.deepEqual(classes("left-0 w-full ml-0 right-auto"), []);
  assert.deepEqual(classes("ltr:left-3 rtl:right-3"), []);
  assert.deepEqual(classes("data-[side=left]:border-l"), []);
  assert.deepEqual(classes("ml-2 rtl:mr-2 rtl:ml-0"), []);
});

test("class helpers and expressions", () => {
  assert.deepEqual(jsx('const a = cn("ml-2", open && "pl-4"); const b = "ml-2";'), ["physical-layout", "physical-layout"]);
  assert.deepEqual(jsx("const a = <p className={`ml-2 ${open ? 'pr-2' : ''}`} />;"), ["physical-layout", "physical-layout"]);
  assert.deepEqual(jsx('const a = <p className={isRTL ? "mr-2" : "ml-2"} />;'), []);
  assert.deepEqual(jsx("const a = <p className={`x ${locale === 'ar' ? 'mr-2' : 'ml-2'}`} />;"), []);
});

test("inline styles", () => {
  assert.deepEqual(jsx("const a = <p style={{ marginLeft: 8, left: 4 }} />;"), ["physical-layout", "physical-layout"]);
  assert.deepEqual(jsx("const a = <p style={{ marginLeft: 8, marginRight: 8, left: 0, right: 0 }} />;"), []);
  assert.deepEqual(jsx('const s = { textAlign: "left" }; interface A { marginLeft: number } const r = { left: 4 };'), ["text-alignment"]);
});

test("hardcoded text", () => {
  assert.deepEqual(jsx('const a = <p title="Close menu">Hello {name} <b>{"Bye now"}</b></p>;'), ["hardcoded-text", "hardcoded-text", "hardcoded-text"]);
  assert.deepEqual(jsx('const a = <p title={t("x")} id="Main">{t("y")} &nbsp; - 12 <code>npm i</code></p>;'), []);
  assert.deepEqual(jsx('toast.success("Saved it"); log("Saved it");'), ["hardcoded-text"]);
  assert.deepEqual(rules({ "a.tsx": "const a = <p>Hello there</p>;" }), []);
});

test("code that only looks like JSX", () => {
  const code = "const f = <T,>(x: T) => x; type A = { g: <T>(x: T) => void }; if (a < b && c > d) { e(); } const r = /<p>Hello there/;";
  assert.deepEqual(jsx(code), []);
  assert.deepEqual(scanCode(code).tags, []);
  assert.equal(scanCode(code).code.length, code.length);
});

test("expressions in Vue and Svelte", () => {
  const clean = (files) => assert.deepEqual(rules({ ...translated, ...files }), []);
  clean({ "A.vue": '<template><p>{{ a < b ? "Yes ok" : "No way" }}</p></template>' });
  clean({ "A.vue": '<template lang="pug">\np Hello there\n</template>\n<i18n>{"en": {"a": "Hello there"}}</i18n>' });
  clean({ "A.svelte": '{#if a < b}<p>{$t("a")}</p>{/if}' });
  clean({ "A.svelte": '<button on:click={() => { if (a > b) { c({ d: { e: "}" } }) } }}>{$t("a")}</button>' });
  assert.deepEqual(rules({ ...translated, "A.svelte": '<button on:click={() => a > b} class="ml-2">1 < 2 Hello</button>' }), ["hardcoded-text", "physical-layout"]);
});

test("broken JSX doesn't hang", () => {
  const start = Date.now();
  scanCode("x = " + "<a b={".repeat(200));
  assert.ok(Date.now() - start < 1000);
});

test("icons", () => {
  assert.deepEqual(jsx("const a = <p><ChevronLeft /><FiArrowRight /><MdArrowBack /></p>;"), ["unmirrored-icon", "unmirrored-icon", "unmirrored-icon"]);
  assert.deepEqual(jsx('const a = <p><ArrowUp /><ArrowLeftRight /><ChevronLeft className="rtl:rotate-180" /></p>;'), []);
  assert.deepEqual(jsx('const a = <span className="rtl:-scale-x-100"><ChevronLeft /></span>;'), []);
  assert.deepEqual(jsx("const a = isRTL ? <ChevronRight /> : <ChevronLeft />;"), []);
});

test("page direction", () => {
  assert.deepEqual(rules({ "index.html": '<!doctype html>\n<html lang="en"></html>' }), ["missing-dir"]);
  assert.deepEqual(rules({ "index.html": '<html dir="rtl"></html>' }), []);
  assert.deepEqual(rules({ "index.html": "<html></html>", "src/main.ts": "document.documentElement.dir = dir;" }), []);
  assert.deepEqual(jsx("const a = <html lang={l}><body /></html>;"), ["missing-dir"]);
  assert.deepEqual(jsx("const a = <html lang={l} dir={d}><body /></html>;"), []);
  assert.deepEqual(rules({ "nuxt.config.ts": 'export default { app: { head: { htmlAttrs: { dir: "rtl" } } } }', "index.html": "<html></html>" }), []);
  assert.deepEqual(rules({ "pages/_document.jsx": 'x = <Html lang="en"><Head /></Html>;' }), ["missing-dir"]);
  assert.deepEqual(jsx('const a = <p dir="ltr" />;'), []);
  assert.deepEqual(jsx('const a = <p dir="ltr" />;', { rules: { "forced-ltr": "warning" } }), ["forced-ltr"]);
});

test("Vue and Svelte", () => {
  const vue = `<template>
  <p class="ml-2" :class="{ 'pr-2': open }" title="Close menu">{{ t("a") }} Hello there</p>
</template>
<script setup lang="ts">
const a = "Not shown";
</script>
<style lang="scss" scoped>
.a { left: 4px; }
</style>`;
  const found = findings({ ...translated, "A.vue": vue });
  assert.deepEqual(found.map((f) => [f.rule, f.line]), [
    ["hardcoded-text", 2], ["hardcoded-text", 2], ["physical-layout", 2], ["physical-layout", 2], ["physical-layout", 8],
  ]);
  assert.deepEqual(rules({ ...translated, "A.svelte": '<p class="ml-2 {open}">{#if a}{$t("a")}{/if}</p><ChevronLeft />' }), ["physical-layout", "unmirrored-icon"]);
});

test("column positions inside attributes give the right line", () => {
  const [found] = findings({ "index.html": '<p\n  id="a"\n  class="flex\n    ml-4"\n  style="color: red;\n    left: 4px"></p>' }).filter((f) => f.message.includes("ms-4"));
  assert.equal(found.line, 4);
});
