/** Reads JSON and plain JavaScript object literals without running them. */

import { scanCode } from "./jsx.js";

export class ObjectError extends Error {
  constructor(message, offset) {
    super(message);
    this.offset = offset;
  }
}

const ESCAPES = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" };

function unescape(raw) {
  return raw.replace(/\\(?:u\{([0-9a-f]+)\}|u([0-9a-f]{4})|x([0-9a-f]{2})|(\r?\n)|(.))/gi, (_, a, b, c, newline, char) => {
    const hex = a ?? b ?? c;
    if (hex) return String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff));
    return newline ? "" : (ESCAPES[char] ?? char);
  });
}

class Reader {
  constructor(text, start) {
    this.text = text;
    this.i = start;
  }

  skip() {
    const pattern = /(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y;
    pattern.lastIndex = this.i;
    pattern.exec(this.text);
    this.i = pattern.lastIndex;
    return this.text[this.i];
  }

  string() {
    const { text } = this;
    const start = this.i;
    const quote = text[start];
    let i = start + 1;
    let dynamic = false;
    while (text[i] !== quote) {
      if (i >= text.length || (text[i] === "\n" && quote !== "`")) throw new ObjectError("a text is never closed", start);
      if (quote === "`" && text.startsWith("${", i)) dynamic = true;
      i += text[i] === "\\" ? 2 : 1;
    }
    this.i = i + 1;
    return { type: dynamic ? "other" : "string", value: unescape(text.slice(start + 1, i)) };
  }

  /** Skips an expression that isn't a plain literal. */
  other() {
    let depth = 0;
    while (this.i < this.text.length) {
      const char = this.skip();
      if (char === undefined) break;
      if (`"'\``.includes(char)) {
        this.string();
        continue;
      }
      if ("([{".includes(char)) depth += 1;
      else if (")]}".includes(char)) {
        if (!depth) break;
        depth -= 1;
      } else if (char === "," && !depth) break;
      this.i += 1;
    }
    return { type: "other" };
  }

  value() {
    const char = this.skip();
    if (char === "{") return this.object();
    if (char === "[") return this.array();
    if (char !== undefined && `"'\``.includes(char)) {
      const node = this.string();
      if (/[,}\]]/.test(this.skip() ?? ",")) return node;
      const rest = this.i;
      this.other();
      return /^as\s+const\s*$/.test(this.text.slice(rest, this.i)) ? node : { type: "other" };
    }
    return this.other();
  }

  array() {
    const props = [];
    const start = this.i;
    this.i += 1;
    while (this.skip() !== "]") {
      if (this.i >= this.text.length) throw new ObjectError("a '[' is never closed", start);
      const offset = this.i;
      props.push({ key: String(props.length), offset, node: this.value() });
      const next = this.skip();
      if (next === ",") this.i += 1;
      else if (next !== "]") throw new ObjectError("expected ',' or ']'", this.i);
    }
    this.i += 1;
    return { type: "object", props };
  }

  object() {
    const node = { type: "object", props: [], open: false };
    const start = this.i;
    this.i += 1;
    while (this.skip() !== "}") {
      if (this.i >= this.text.length) throw new ObjectError("a '{' is never closed", start);
      const offset = this.i;
      const char = this.text[this.i];
      let key;
      if (char === '"' || char === "'") key = this.string().value;
      else {
        const name = /[\p{L}\p{N}_$]+/uy;
        name.lastIndex = this.i;
        key = name.exec(this.text)?.[0];
        if (key) this.i = name.lastIndex;
      }
      if (key !== undefined && this.skip() === ":") {
        this.i += 1;
        node.props.push({ key, offset, node: this.value() });
      } else if (key === undefined && char !== "." && char !== "[") throw new ObjectError("expected a key", offset);
      else if (char === '"' || char === "'") throw new ObjectError(`expected ':' after "${key}"`, offset);
      else {
        this.other();
        if (key) node.props.push({ key, offset, node: { type: "other" } });
        else node.open = true;
      }
      const next = this.skip();
      if (next === ",") this.i += 1;
      else if (next !== "}") throw new ObjectError("expected ',' or '}'", this.i);
    }
    this.i += 1;
    return node;
  }
}

/** Flattens nested keys into a.b.c entries. `open` lists objects that use a spread. */
function flatten(node, prefix = "", result = { entries: [], open: [] }) {
  if (node.open) result.open.push(prefix);
  for (const { key, offset, node: child } of node.props) {
    if (child.type === "object") flatten(child, `${prefix}${key}.`, result);
    else result.entries.push({ key: prefix + key, offset, value: child.type === "string" ? child.value : null });
  }
  return result;
}

const DEFAULT = /(?:\bexport\s+default|\bmodule\.exports\s*=)\s*(?:[\w$.]+\(\s*)?(?=(\{)|([A-Za-z_$][\w$]*))/;
const variable = (name) => new RegExp(`\\b(?:const|let|var)\\s+${name}(?:\\s*:[^={]+)?\\s*=\\s*(?:[\\w$.]+\\(\\s*)?(?=\\{)`);

/** Finds the default export, or the first object when there is none. */
function findObject(code) {
  const main = DEFAULT.exec(code);
  if (main?.[1]) return main;
  return variable(main ? main[2].replace(/\$/g, "\\$") : "[\\w$]+").exec(code);
}

/** Returns flattened entries, or null when a script has no object to read. */
export function readObject(text, isJson) {
  let start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  if (!isJson) {
    const match = findObject(scanCode(text, { jsx: false }).code);
    if (!match) return null;
    start = match.index + match[0].length;
  }
  const reader = new Reader(text, start);
  const first = reader.skip();
  if (first === undefined) throw new ObjectError("the file is empty", 0);
  if (first !== "{") return null;
  const tree = reader.object();
  if (isJson) {
    if (reader.skip() !== undefined) throw new ObjectError("unexpected text after the last '}'", reader.i);
    try {
      JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch (error) {
      throw new ObjectError(`invalid JSON: ${error.message}`, Number(/position (\d+)/.exec(error.message)?.[1] ?? 0));
    }
  }
  return flatten(tree);
}
