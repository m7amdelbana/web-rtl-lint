const SIDE = { l: "s", r: "e" };
const CORNER = { tl: "ss", tr: "se", bl: "es", br: "ee" };
const MIRROR = { l: "r", r: "l", left: "right", right: "left", tl: "tr", tr: "tl", bl: "br", br: "bl" };
const VALUE = String.raw`(?:\d+(?:\.\d+)?(?:\/\d+)?|auto|full|px|\[[^\]]+\]|\([^)]+\))`;

const UTILITIES = [
  [new RegExp(`^((?:scroll-)?[mp])(l|r)(-${VALUE})$`), (m) => [`${m[1]}${SIDE[m[2]]}${m[3]}`, `${m[1]}${MIRROR[m[2]]}${m[3]}`]],
  [new RegExp(`^()(left|right)(-${VALUE})$`), (m) => [`${m[2] === "left" ? "start" : "end"}${m[3]}`, `${MIRROR[m[2]]}${m[3]}`]],
  [/^()(left|right)()$/, () => null],
  [/^(text-)(left|right)()$/, (m) => [`text-${m[2] === "left" ? "start" : "end"}`, null], "text-alignment"],
  [/^(float-|clear-)(left|right)()$/, (m) => [`${m[1]}${m[2] === "left" ? "start" : "end"}`, null]],
  [/^(rounded-)(l|r)(-.+)?$/, (m) => [`rounded-${SIDE[m[2]]}${m[3] ?? ""}`, `rounded-${MIRROR[m[2]]}${m[3] ?? ""}`]],
  [/^(rounded-)(tl|tr|bl|br)(-.+)?$/, (m) => [`rounded-${CORNER[m[2]]}${m[3] ?? ""}`, `rounded-${MIRROR[m[2]]}${m[3] ?? ""}`]],
  [/^(border-)(l|r)(-.+)?$/, (m) => [`border-${SIDE[m[2]]}${m[3] ?? ""}`, `border-${MIRROR[m[2]]}${m[3] ?? ""}`]],
];

function split(token) {
  let depth = 0;
  let last = -1;
  for (let i = 0; i < token.length; i += 1) {
    if ("[(".includes(token[i])) depth += 1;
    else if ("])".includes(token[i])) depth -= 1;
    else if (token[i] === ":" && !depth) last = i;
  }
  const [, marks, name, important] = /^([!-]*)(.*?)(!?)$/.exec(token.slice(last + 1));
  return { variants: token.slice(0, last + 1), marks, name, important };
}

function read(name) {
  for (const [pattern, build, rule = "physical-layout"] of UTILITIES) {
    const match = pattern.exec(name);
    const result = match && build(match);
    if (result) return { rule, logical: result[0], opposite: result[1], family: match[1] };
  }
  return null;
}

const DIRECTION = /(?:^|:)(?:rtl|ltr|group-rtl|\[(?:&:)?(?:\[dir|:dir))/;

/** Yields { rule, offset, message, subject } for one class list. */
export function* tokenProblems(classes) {
  const tokens = [...classes.matchAll(/\S+/g)].map((match) => ({ offset: match.index, text: match[0], ...split(match[0]) }));
  const names = new Set(tokens.map((token) => token.variants + token.marks + token.name));
  const handled = new Set();
  for (const token of tokens) {
    if (DIRECTION.test(token.variants)) handled.add(read(token.name)?.family);
  }
  for (const token of tokens) {
    const found = read(token.name);
    if (!found || DIRECTION.test(token.variants) || /=(?:left|right)\]/.test(token.variants) || handled.has(found.family)) continue;
    const prefix = token.variants + token.marks;
    if (found.opposite && names.has(prefix + found.opposite)) continue;
    if (/^(?:left|right)-auto$|^[mp][lr]-0$/.test(token.name)) continue;
    if (/^(?:left|right)-0$/.test(token.name) && ["w-full", "size-full", "w-screen"].some((width) => names.has(token.variants + width))) continue;
    const half = /^(left|right)-(?:1\/2|\[50%\])$/.exec(token.name);
    if (half && tokens.some((other) => /^translate-x-(?:1\/2|\[-?50%\])$/.test(other.name))) continue;
    yield {
      rule: found.rule,
      offset: token.offset,
      message: `use ${prefix}${found.logical}${token.important} instead of ${token.text}`,
      subject: token.text,
    };
  }
}
