/** Reads HTML, Vue and Svelte files into the same tags and texts as the JSX scanner. */

const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));

export function scanMarkup(text, kind) {
  const tags = [];
  const texts = [];
  const sections = [];
  const stack = [];
  let i = 0;

  /** Returns the end of a {…} or {{…}} expression, or the same offset when there isn't one. */
  function expression(start) {
    if (kind !== "svelte") {
      const end = text.startsWith("{{", start) ? text.indexOf("}}", start) : -1;
      return end < 0 ? start : end + 2;
    }
    if (text[start] !== "{") return start;
    const pattern = /[{}]|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
    pattern.lastIndex = start;
    let depth = 0;
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      depth += { "{": 1, "}": -1 }[match[0]] ?? 0;
      if (!depth) return pattern.lastIndex;
    }
    return text.length;
  }

  /** Reads text up to the next tag, leaving expressions out. */
  function readText() {
    let start = i;
    const add = () => i > start && texts.push({ start, end: i, parent: stack.at(-1) });
    while (i < text.length && !(text[i] === "<" && /[A-Za-z!/]/.test(text[i + 1] ?? ""))) {
      const end = expression(i);
      if (end === i) i += 1;
      else {
        add();
        i = end;
        start = i;
      }
    }
    add();
  }

  while (i < text.length) {
    readText();
    if (i >= text.length) break;
    const open = i;
    if (text.startsWith("<!--", open)) {
      const end = text.indexOf("-->", open);
      i = end < 0 ? text.length : end + 3;
      continue;
    }
    const closing = /^<\/([\w.:-]+)[^>]*>/.exec(text.slice(open, open + 200));
    if (closing) {
      const index = stack.findLastIndex((tag) => tag.name === closing[1]);
      if (index >= 0) stack.length = index;
      i = open + closing[0].length;
      continue;
    }
    const name = /^<([A-Za-z][\w.:-]*)/.exec(text.slice(open, open + 120))?.[1];
    if (!name) {
      i = open + 1;
      continue;
    }
    const tag = { name, start: open, attrs: [], parent: stack.at(-1) ?? null };
    i = open + 1 + name.length;
    while (i < text.length && text[i] !== ">") {
      if (kind === "svelte" && text[i] === "{") {
        i = expression(i);
        continue;
      }
      const pattern = /([^\s=>/"'{}]+)(?:\s*=\s*("[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\}|[^\s>]+))?|[^>]/y;
      pattern.lastIndex = i;
      const match = pattern.exec(text);
      if (kind === "svelte" && match[1] && text[i + match[1].length] === "=" && text[i + match[1].length + 1] === "{") {
        const from = i + match[1].length + 1;
        pattern.lastIndex = expression(from);
        match[2] = text.slice(from, pattern.lastIndex);
      }
      if (match[1]) {
        const value = match[2];
        const to = pattern.lastIndex;
        const quoted = /^["']/.test(value ?? "");
        const dynamic = /^[:@#]|^v-|^bind:|^on:/.test(match[1]) || value?.startsWith("{");
        tag.attrs.push({
          name: match[1],
          start: i,
          from: value === undefined ? undefined : to - value.length,
          to,
          value: value === undefined || dynamic ? null : quoted ? value.slice(1, -1) : value,
        });
      }
      i = pattern.lastIndex;
    }
    const selfClosing = text[i - 1] === "/";
    i += 1;
    tag.end = i;
    tags.push(tag);
    const isPug = name === "template" && tag.attrs.some((attr) => attr.name === "lang" && attr.value === "pug");
    if (name === "script" || name === "style" || name === "i18n" || isPug) {
      const end = text.slice(i).search(new RegExp(`</${name}\\s*>`));
      const stop = end < 0 ? text.length : i + end;
      sections.push({ type: name, start: i, end: stop, tag });
      i = stop;
    } else if (!selfClosing && !VOID.has(name)) stack.push(tag);
  }
  return { text, tags, texts, sections };
}
