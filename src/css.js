import { tokenProblems } from "./tailwind.js";
import { blank } from "./text.js";

const SIDE = { left: "start", right: "end" };
const OPPOSITE = { left: "right", right: "left" };
const BOX = /^(margin|padding|scroll-margin|scroll-padding)-(left|right)$/;
const BORDER = /^border-(left|right)(-width|-style|-color)?$/;
const RADIUS = /^border-(top|bottom)-(left|right)-radius$/;
const DIRECTION = /\[(?:data-)?(?:dir|lang|locale)\b|:dir\(|\.(?:is-)?(?:rtl|ltr)\b|:lang\(/i;

export const swapSides = (text) => text.replace(/left|right/g, (side) => OPPOSITE[side]);

export function logicalProperty(name) {
  let match = BOX.exec(name);
  if (match) return `${match[1]}-inline-${SIDE[match[2]]}`;
  match = BORDER.exec(name);
  if (match) return `border-inline-${SIDE[match[1]]}${match[2] ?? ""}`;
  match = RADIUS.exec(name);
  if (match) return `border-${match[1] === "top" ? "start" : "end"}-${SIDE[match[2]]}-radius`;
  return name === "left" || name === "right" ? `inset-inline-${SIDE[name]}` : null;
}

function hidden(css, lineComments) {
  const ranges = [];
  for (const match of css.matchAll(/\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|url\([^)"']*\)|(?<!:)\/\/[^\n]*/g)) {
    if (match[0].startsWith("//") && !lineComments) continue;
    ranges.push([match.index, match.index + match[0].length]);
  }
  return ranges;
}

const parts = (value) => value.replace(/!important/g, "").trim().match(/(?:[^\s(]|\((?:[^()]|\([^()]*\))*\))+/g) ?? [];

function* checkDeclarations(declarations) {
  const values = new Map(declarations.map((item) => [item.name, item.value]));
  const centered = [...values].some(([name, value]) => /^(?:transform|translate)$/.test(name) && /-50%/.test(value));
  for (const { name, value, offset } of declarations) {
    const better = logicalProperty(name);
    if (better) {
      if (values.get(swapSides(name)) === value || values.has(better)) continue;
      if (centered && value === "50%") continue;
      if (BOX.test(name) ? /^0[a-z]*$/.test(value) : value === "auto") continue;
      if (/^(?:left|right)$/.test(name) && value === "0" && /^100(?:%|vw)$/.test(values.get("width"))) continue;
      yield { rule: "physical-layout", offset, message: `use ${better} instead of ${name}`, subject: `${name}: ${value}` };
      continue;
    }
    const side = /^(left|right)\b/.exec(value)?.[1];
    if (name === "text-align" && side) {
      yield { rule: "text-alignment", offset, message: `use text-align: ${SIDE[side]} instead of ${side}`, subject: `${name}: ${value}` };
    } else if ((name === "float" || name === "clear") && side) {
      yield { rule: "physical-layout", offset, message: `use ${name}: inline-${SIDE[side]} instead of ${side}`, subject: `${name}: ${value}` };
    } else if (name === "direction" && value === "ltr") {
      yield { rule: "forced-ltr", offset, message: "this element never mirrors", subject: `${name}: ${value}` };
    } else if (/^(?:margin|padding)$/.test(name)) {
      const sides = parts(value);
      if (sides.length === 4 && sides[1] !== sides[3]) {
        const message = `${name} has different left and right values; use ${name}-block and ${name}-inline`;
        yield { rule: "physical-layout", offset, message, subject: `${name}: ${value}` };
      }
    }
  }
}

/** Yields { rule, offset, message, subject }, with offsets relative to the given text. */
export function* checkCss(css, { lineComments = false } = {}) {
  const text = blank(css, hidden(css, lineComments));
  const stack = [{ declarations: [], scoped: false }];
  let start = 0;

  function* finish(end) {
    const segment = text.slice(start, end);
    const block = stack.at(-1);
    const apply = /^\s*@apply\s/.exec(segment);
    if (apply && !block.scoped) {
      for (const problem of tokenProblems(segment.slice(apply[0].length))) {
        yield { ...problem, offset: start + apply[0].length + problem.offset };
      }
    }
    const match = /^(\s*)([a-zA-Z-]+)\s*:\s*([^]*?)\s*$/.exec(segment);
    if (match) {
      const value = match[3].replace(/\s*!important/, "");
      block.declarations.push({ name: match[2].toLowerCase(), value, offset: start + match[1].length });
    }
  }

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === "#" && text[i + 1] === "{") {
      const end = text.indexOf("}", i);
      i = end < 0 ? text.length : end;
    } else if (char === "{") {
      const scoped = stack.at(-1).scoped || DIRECTION.test(css.slice(start, i));
      stack.push({ declarations: [], scoped });
      start = i + 1;
    } else if (char === ";" || char === "}") {
      yield* finish(i);
      start = i + 1;
      if (char === "}" && stack.length > 1) {
        const block = stack.pop();
        if (!block.scoped) yield* checkDeclarations(block.declarations);
      }
    }
  }
  yield* finish(text.length);
  yield* checkDeclarations(stack[0].declarations);
}
