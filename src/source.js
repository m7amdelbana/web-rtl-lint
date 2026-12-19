/** Finds RTL problems and unlocalized text in components, pages and styles. */

import { checkCss, logicalProperty, swapSides } from "./css.js";
import { scanCode } from "./jsx.js";
import { scanMarkup } from "./markup.js";
import { tokenProblems } from "./tailwind.js";
import { shorten } from "./text.js";

const WORD = /\p{L}{2,}/u;
const NOT_TEXT = /^\s*(?:(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+)\s*$/;
const ENTITY = /&(?:#\d+|#x[\da-f]+|\w+);/gi;
const CLASS_NAMES = /^(?:class|className|\w+ClassName|:class|v-bind:class|classNames)$/;
const CLASS_HELPERS = /\b(?:cn|clsx|cx|classNames|classnames|twMerge|twJoin|cva|tv)\s*\(/g;
const TEXT_ATTRIBUTES = new Set(["placeholder", "title", "alt", "label", "aria-label", "aria-description"]);
const RAW_TAGS = new Set(["code", "pre", "kbd", "samp", "script", "style", "Trans"]);
const ICON = /^(?:[A-Z][a-z]{1,2})?(?:Io)?(?:Outline|Solid|Regular)?(?:Chevrons?|Arrow|Caret|Angles?|LongArrow|Keyboard(?:Double)?Arrow)(?:Circle|Alt)?(?:Left|Right|Back|Forward)(?!Right|Left|Up|Down)/;
const DIRECTION_CHECK = /rtl|\bdir\b|isArabic|["']ar["']/i;
const IDENTIFIER = /^\s*[a-z\d]+(?:[-_][a-z\d]+)+\s*$/i;
const CSS_TAG = /(?:\b(?:css|keyframes|createGlobalStyle)|\bstyled\s*(?:\.\w+|\([^()]*\))(?:\.\w+\([^()]*\))*(?:<[^<>]*>)?)\s*$/;
const STYLE_KEY = /\b((?:margin|padding|scrollMargin|scrollPadding)(?:Left|Right)|border(?:Left|Right)(?:Width|Style|Color)?|border(?:Top|Bottom)(?:Left|Right)Radius)\s*:/g;

const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const camel = (name) => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());

function* classProblems(source, strings) {
  for (const item of strings) {
    for (const problem of tokenProblems(item.raw)) yield { ...problem, offset: item.start + 1 + problem.offset };
  }
}

function* tagProblems(text, tags, { localized, helpers }) {
  for (const tag of tags) {
    const source = text.slice(tag.start, tag.end);
    if (ICON.test(tag.name)) {
      let handled = DIRECTION_CHECK.test(source) || DIRECTION_CHECK.test(text.slice(Math.max(0, tag.start - 150), tag.start));
      for (let parent = tag.parent; parent && !handled; parent = parent.parent) {
        const opening = text.slice(parent.start, parent.end);
        handled = DIRECTION_CHECK.test(opening) && /rotate|scale|flip/i.test(opening);
      }
      if (!handled) {
        const message = `icon <${tag.name}> doesn't mirror; flip it in RTL, for example with rtl:-scale-x-100`;
        yield { rule: "unmirrored-icon", offset: tag.start, message, subject: tag.name };
      }
    }
    const direction = tag.attrs.find((attr) => /^(?::|v-bind:)?dir$/.test(attr.name));
    if (tag.name === "html" || tag.name === "Html") {
      if (!helpers.setsDirection && (!direction || direction.value === "ltr") && !tag.attrs.some((attr) => attr.name === "...")) {
        const message = direction ? 'dir="ltr" is fixed; set it from the language' : `<${tag.name}> has no dir; set it from the language`;
        yield { rule: "missing-dir", offset: tag.start, message, subject: "html" };
      }
    } else if (direction?.value === "ltr") {
      yield { rule: "forced-ltr", offset: direction.start, message: `<${tag.name}> never mirrors`, subject: tag.name };
    }
    if (!localized || RAW_TAGS.has(tag.name)) continue;
    for (const attr of tag.attrs) {
      if (attr.value && TEXT_ATTRIBUTES.has(attr.name) && isText(attr.value)) {
        const message = `${attr.name} "${shorten(attr.value)}" isn't localized`;
        yield { rule: "hardcoded-text", offset: attr.start, message, subject: shorten(attr.value) };
      }
    }
  }
}

const isText = (value) => WORD.test(value.replace(ENTITY, " ")) && !NOT_TEXT.test(value) && !IDENTIFIER.test(value);

function* textProblems(text, texts) {
  for (const item of texts) {
    const value = text.slice(item.start, item.end);
    if (!isText(value)) continue;
    let raw = false;
    for (let tag = item.parent; tag && !raw; tag = tag.parent) raw = RAW_TAGS.has(tag.name);
    if (raw) continue;
    const shown = shorten(value.replace(ENTITY, " "));
    yield { rule: "hardcoded-text", offset: item.start + value.search(/\S/), message: `"${shown}" isn't localized`, subject: shown };
  }
}

/** The text between the braces around an offset. */
function enclosingObject(code, offset) {
  let depth = 0;
  let start = offset;
  while (start > 0 && !(code[start] === "{" && depth === 0)) {
    start -= 1;
    if (code[start] === "}") depth += 1;
    else if (code[start] === "{" && depth) depth -= 1;
    else if (code[start] === "{") break;
  }
  depth = 0;
  let end = offset;
  while (end < code.length && !(code[end] === "}" && depth === 0)) {
    if (code[end] === "{") depth += 1;
    else if (code[end] === "}") depth -= 1;
    end += 1;
  }
  return [start, end];
}

function* styleProblems(scan) {
  const { text, code, tags } = scan;
  const styles = tags.flatMap((tag) => tag.attrs.filter((attr) => attr.name === "style" && attr.from !== undefined));
  const keys = [...code.matchAll(STYLE_KEY)].map((match) => ({ name: match[1], offset: match.index }));
  for (const style of styles) {
    for (const match of code.slice(style.from, style.to).matchAll(/(?<![\w.?]\s*)\b(left|right)\s*:/g)) {
      keys.push({ name: match[1], offset: style.from + match.index });
    }
  }
  const value = (offset) => /:\s*([^,}\n]*)/.exec(text.slice(offset))?.[1].trim();
  for (const { name, offset } of keys) {
    const [start, end] = enclosingObject(code, offset);
    const opposite = camel(swapSides(kebab(name)));
    const twin = new RegExp(`\\b${opposite}\\s*:`).exec(code.slice(start, end));
    const current = value(offset);
    if (/^(?:string|number|boolean|undefined)\b/.test(current ?? "")) continue;
    if (twin && value(start + twin.index) === current) continue;
    if (current?.includes("50%") && /-50%/.test(text.slice(start, end))) continue;
    if (DIRECTION_CHECK.test(current ?? "")) continue;
    const better = camel(logicalProperty(kebab(name)));
    yield { rule: "physical-layout", offset, message: `use ${better} instead of ${name}`, subject: `${name}: ${shorten(current ?? "")}` };
  }
  for (const match of text.matchAll(/\btextAlign\s*:\s*(["'])(left|right)\1/g)) {
    if (!code.startsWith("textAlign", match.index)) continue;
    const better = match[2] === "left" ? "start" : "end";
    const message = `use textAlign: "${better}" instead of "${match[2]}"`;
    yield { rule: "text-alignment", offset: match.index, message, subject: match[0] };
  }
}

/** True for a class list picked by a check such as `isRTL ? "right-4" : "left-4"`. */
function isDirectionChoice({ text }, item) {
  if (item.attribute || !/[?:&]\s*$/.test(text.slice(Math.max(0, item.start - 20), item.start))) return false;
  return DIRECTION_CHECK.test(text.slice(Math.max(0, item.start - 160), item.start));
}

function* scriptProblems(text, context) {
  const scan = scanCode(text, { jsx: context.jsx });
  const inClass = new Set();
  const ranges = scan.tags.flatMap((tag) => tag.attrs.filter((attr) => CLASS_NAMES.test(attr.name) && attr.to).map((attr) => [attr.from, attr.to]));
  for (const match of scan.code.matchAll(CLASS_HELPERS)) {
    let depth = 1;
    let end = match.index + match[0].length;
    while (end < scan.code.length && depth) depth += { "(": 1, ")": -1 }[scan.code[end++]] ?? 0;
    ranges.push([match.index, end]);
  }
  for (const item of scan.strings) {
    if (isDirectionChoice(scan, item)) continue;
    if (ranges.some(([from, to]) => item.start >= from && item.end <= to)) inClass.add(item);
  }
  yield* classProblems(text, inClass);
  yield* tagProblems(text, scan.tags, context);
  yield* styleProblems(scan);
  for (const item of scan.strings) {
    if (!context.flipsCss && item.quote === "`" && CSS_TAG.test(scan.code.slice(Math.max(0, item.start - 120), item.start))) {
      for (const problem of checkCss(item.raw, { lineComments: true })) yield { ...problem, offset: item.start + 1 + problem.offset };
    }
  }
  if (!context.localized) return;
  yield* textProblems(text, scan.texts);
  for (const item of scan.strings) {
    if (!item.dynamic && isText(item.raw) && /\btoast(?:\.\w+)?\(\s*$/.test(scan.code.slice(Math.max(0, item.start - 40), item.start))) {
      yield { rule: "hardcoded-text", offset: item.start, message: `"${shorten(item.raw)}" isn't localized`, subject: shorten(item.raw) };
    }
  }
}

function* markupProblems(text, kind, context) {
  const scan = scanMarkup(text, kind);
  const strings = [];
  for (const attr of scan.tags.flatMap((tag) => tag.attrs)) {
    if (!CLASS_NAMES.test(attr.name) || attr.from === undefined) continue;
    if (attr.value !== null) {
      const raw = attr.value.replace(/\{[^{}]*\}/g, (hole) => " ".repeat(hole.length));
      strings.push({ start: attr.to - attr.value.length - 2, raw });
    } else {
      for (const match of text.slice(attr.from + 1, attr.to - 1).matchAll(/(["'`])((?:(?!\1)[^])*)\1/g)) {
        strings.push({ start: attr.from + 1 + match.index, raw: match[2] });
      }
    }
  }
  yield* classProblems(text, strings);
  yield* tagProblems(text, scan.tags, { ...context, localized: context.localized && kind !== "html" });
  if (context.localized && kind !== "html") yield* textProblems(text, scan.texts);
  for (const attr of scan.tags.flatMap((tag) => tag.attrs)) {
    if (attr.name === "style" && attr.value) {
      const start = attr.to - attr.value.length - 1;
      for (const problem of checkCss(attr.value)) yield { ...problem, offset: start + problem.offset };
    }
  }
  for (const section of scan.sections) {
    const body = text.slice(section.start, section.end);
    if (section.type !== "script" && section.type !== "style") continue;
    const type = section.tag.attrs.find((attr) => attr.name === "type")?.value ?? "";
    if (section.type === "script" && type && !/javascript|module|typescript/.test(type)) continue;
    const problems =
      section.type === "style"
        ? checkCss(body, { lineComments: section.tag.attrs.some((attr) => attr.name === "lang") })
        : scriptProblems(body, { ...context, jsx: false });
    for (const problem of problems) yield { ...problem, offset: section.start + problem.offset };
  }
}

const SETS_DIRECTION = /\.dir\s*=(?!=)|setAttribute\(\s*["'`]dir["'`]|\bhtmlAttrs\b[^]{0,200}\bdir\b|["'`]html["'`]\s*\)\s*\.attr\(\s*["'`]dir/;
export const setsDirection = (text) => SETS_DIRECTION.test(text);

/** With `flipsCss`, a build plugin such as rtlcss already mirrors stylesheets. */
export function checkSource(text, extension, context) {
  if (/^\.(?:css|scss|less)$/.test(extension)) return context.flipsCss ? [] : [...checkCss(text, { lineComments: extension !== ".css" })];
  if (/^\.(?:html|vue|svelte)$/.test(extension)) return [...markupProblems(text, extension.slice(1), context)];
  return [...scriptProblems(text, { ...context, jsx: extension !== ".ts" })];
}
