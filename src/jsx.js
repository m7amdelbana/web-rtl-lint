/** A small scanner that separates code, strings, comments and JSX. */

import { blank } from "./text.js";

const KEYWORDS = new Set(["return", "default", "case", "else", "do", "yield", "await", "typeof", "in", "of", "new", "void"]);
const PAIRS = { "}": "{", ")": "(" };

class Scanner {
  constructor(text, jsx) {
    this.text = text;
    this.jsx = jsx;
    this.strings = [];
    this.comments = [];
    this.tags = [];
    this.texts = [];
    this.last = "";
    this.notTags = new Set();
  }

  startsExpression() {
    return this.last === "" || KEYWORDS.has(this.last) || (this.last.length === 1 && "(,{}[;:?&|=!>+-*~^%<".includes(this.last));
  }

  comment(i) {
    const { text } = this;
    if (text[i] !== "/" || (text[i + 1] !== "/" && text[i + 1] !== "*")) return i;
    const line = text[i + 1] === "/";
    const end = text.indexOf(line ? "\n" : "*/", i + 2);
    const stop = end < 0 ? text.length : end + (line ? 0 : 2);
    this.comments.push([i, stop]);
    return stop;
  }

  string(start) {
    const { text } = this;
    const quote = text[start];
    const holes = [];
    let i = start + 1;
    const index = this.strings.length;
    this.strings.push(null);
    while (i < text.length && text[i] !== quote) {
      if (text[i] === "\\") i += 2;
      else if (text[i] === "\n" && quote !== "`") break;
      else if (quote === "`" && text.startsWith("${", i)) {
        const from = i;
        i = this.code(i + 2, "}");
        holes.push([from - start - 1, i - start - 1]);
      } else i += 1;
    }
    const end = Math.min(i + 1, text.length);
    this.strings[index] = { start, end, quote, raw: blank(text.slice(start + 1, i), holes), dynamic: holes.length > 0 };
    return end;
  }

  regex(start) {
    let inClass = false;
    for (let i = start + 1; i < this.text.length && this.text[i] !== "\n"; i += 1) {
      const char = this.text[i];
      if (char === "\\") i += 1;
      else if (char === "[") inClass = true;
      else if (char === "]") inClass = false;
      else if (char === "/" && !inClass) {
        this.comments.push([start, i + 1]);
        return i + 1;
      }
    }
    return start + 1;
  }

  code(i, close) {
    const { text } = this;
    const open = PAIRS[close];
    let depth = 0;
    this.last = open ?? "";
    while (i < text.length) {
      const char = text[i];
      if (/\s/.test(char)) {
        i += 1;
        continue;
      }
      const next = this.comment(i);
      if (next !== i) {
        i = next;
      } else if (`"'\``.includes(char)) {
        i = this.string(i);
        this.last = ")";
      } else if (char === "/" && this.startsExpression()) {
        i = this.regex(i);
        this.last = ")";
      } else if (char === "<" && this.jsx && /[A-Za-z>]/.test(text[i + 1] ?? "") && this.startsExpression()) {
        const end = this.attempt(i);
        this.last = end < 0 ? "<" : ")";
        i = end < 0 ? i + 1 : end;
      } else if (/[\p{L}\p{N}_$]/u.test(char)) {
        const word = /[\p{L}\p{N}_$]+/uy;
        word.lastIndex = i;
        this.last = word.exec(text)[0];
        if (this.last.length === 1) this.last = "id";
        i = word.lastIndex;
      } else {
        i += 1;
        if (char === close && depth-- === 0) return i;
        if (char === open) depth += 1;
        this.last = char;
      }
    }
    return i;
  }

  /** Generics such as `<T>(x: T) => x` look like tags, so undo everything if no closing tag follows. */
  attempt(i) {
    if (this.notTags.has(i)) return -1;
    const lists = [this.strings, this.comments, this.tags, this.texts];
    const sizes = lists.map((list) => list.length);
    const end = this.element(i, null);
    if (end < 0) {
      this.notTags.add(i);
      lists.forEach((list, index) => list.splice(sizes[index]));
    }
    return end;
  }

  element(start, parent) {
    const { text } = this;
    const name = /^[A-Za-z][\w.:-]*/.exec(text.slice(start + 1, start + 120))?.[0] ?? "";
    const tag = { name, start, attrs: [], parent };
    this.tags.push(tag);
    let i = start + 1 + name.length;
    for (;;) {
      while (/\s/.test(text[i] ?? "")) i += 1;
      const afterComment = this.comment(i);
      if (afterComment !== i) {
        i = afterComment;
        continue;
      }
      if (text.startsWith("/>", i)) {
        tag.end = i + 2;
        return tag.end;
      }
      if (text[i] === ">") break;
      if (text[i] === "{") {
        const end = this.code(i + 1, "}");
        tag.attrs.push({ name: "...", start: i, from: i, to: end });
        i = end;
        continue;
      }
      const attribute = /^[A-Za-z_][\w:.-]*/.exec(text.slice(i, i + 120))?.[0];
      if (!attribute) return -1;
      const attr = { name: attribute, start: i, value: null };
      i += attribute.length;
      while (/\s/.test(text[i] ?? "")) i += 1;
      if (text[i] === "=") {
        i += 1;
        while (/\s/.test(text[i] ?? "")) i += 1;
        attr.from = i;
        if (text[i] === "{") i = this.code(i + 1, "}");
        else if (text[i] === '"' || text[i] === "'") {
          const end = text.indexOf(text[i], i + 1);
          if (end < 0) return -1;
          attr.value = text.slice(i + 1, end);
          this.strings.push({ start: i, end: end + 1, quote: text[i], raw: attr.value, dynamic: false, attribute: true });
          i = end + 1;
        } else return -1;
        attr.to = i;
      }
      tag.attrs.push(attr);
    }
    i += 1;
    tag.end = i;
    return this.children(i, tag);
  }

  children(i, tag) {
    const { text } = this;
    while (i < text.length) {
      const stop = text.slice(i).search(/[<{]/);
      if (stop < 0) return -1;
      if (stop) this.texts.push({ start: i, end: i + stop, parent: tag });
      i += stop;
      if (text[i] === "{") {
        const before = this.strings.length;
        const end = this.code(i + 1, "}");
        const only = this.strings[before];
        if (only && !only.dynamic && text.slice(i + 1, only.start).trim() === "" && text.slice(only.end, end - 1).trim() === "") {
          this.texts.push({ start: only.start + 1, end: only.end - 1, parent: tag, inString: true });
        }
        i = end;
      } else if (text[i + 1] === "/") {
        const closing = /^<\/\s*([\w.:-]*)\s*>/.exec(text.slice(i, i + 160));
        return closing && closing[1] === tag.name ? i + closing[0].length : -1;
      } else {
        i = this.element(i, tag);
        if (i < 0) return -1;
      }
    }
    return -1;
  }
}

/** `code` has the same offsets as the input, with comments, strings and JSX text blanked. */
export function scanCode(text, { jsx = true } = {}) {
  const scanner = new Scanner(text, jsx);
  scanner.code(0);
  const { strings, comments, tags, texts } = scanner;
  const hidden = [...comments, ...strings.map((s) => [s.start, s.end]), ...texts.map((t) => [t.start, t.end])];
  return { text, strings, tags, texts, comments, code: blank(text, hidden) };
}
