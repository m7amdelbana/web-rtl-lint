/** Reads HTML, Vue and Svelte files into the same tags and texts as the JSX scanner. */

const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));

export function scanMarkup(text, kind) {
  const tags = [];
  const texts = [];
  const sections = [];
  const stack = [];
  const expression = kind === "svelte" ? /\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g : /\{\{[\s\S]*?\}\}/g;
  let i = 0;

  function addText(start, end) {
    let position = start;
    const segment = text.slice(start, end);
    for (const match of segment.matchAll(expression)) {
      if (start + match.index > position) texts.push({ start: position, end: start + match.index, parent: stack.at(-1) });
      position = start + match.index + match[0].length;
    }
    if (end > position) texts.push({ start: position, end, parent: stack.at(-1) });
  }

  while (i < text.length) {
    const open = text.indexOf("<", i);
    if (open < 0) {
      addText(i, text.length);
      break;
    }
    if (open > i) addText(i, open);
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
      const pattern = /([^\s=>/"'{}]+)(?:\s*=\s*("[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\}|[^\s>]+))?|[^>]/y;
      pattern.lastIndex = i;
      const match = pattern.exec(text);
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
    if (name === "script" || name === "style") {
      const end = text.slice(i).search(new RegExp(`</${name}\\s*>`));
      const stop = end < 0 ? text.length : i + end;
      sections.push({ type: name, start: i, end: stop, tag });
      i = stop;
    } else if (!selfClosing && !VOID.has(name)) stack.push(tag);
  }
  return { text, tags, texts, sections };
}
