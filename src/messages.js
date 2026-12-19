const ICU_BLOCK = /\{\s*\w+\s*,\s*(?:plural|select|selectordinal)\s*,/;
const EXACT = { "=0": "zero", "=1": "one", "=2": "two" };

class MessageError extends Error {}

/** Reads ICU MessageFormat, which also covers plain {name} placeholders. */
function parseIcu(text) {
  const names = new Set();
  const plurals = [];
  let i = 0;

  const space = () => {
    while (/\s/.test(text[i] ?? "")) i += 1;
  };
  const word = () => {
    space();
    const start = i;
    while (i < text.length && !/[\s,{}]/.test(text[i])) i += 1;
    return text.slice(start, i);
  };

  function message(nested) {
    while (i < text.length) {
      const char = text[i];
      if (char === "'" && /[{}]/.test(text[i + 1] ?? "")) {
        const end = text.indexOf("'", i + 1);
        i = end < 0 ? text.length : end + 1;
      } else if (char === "{") {
        i += 1;
        argument();
      } else if (char === "}") {
        if (nested) return;
        throw new MessageError("has a '}' with no '{' before it");
      } else i += 1;
    }
    if (nested) throw new MessageError("has a '{' that is never closed");
  }

  function argument() {
    const name = word();
    space();
    if (text[i] === "}") {
      i += 1;
      if (!name) throw new MessageError("has empty braces");
      names.add(name);
      return;
    }
    if (text[i] !== ",") {
      throw new MessageError(i < text.length ? "has text inside a placeholder" : "has a '{' that is never closed");
    }
    names.add(name);
    i += 1;
    const type = word();
    if (!["plural", "select", "selectordinal"].includes(type)) {
      let depth = 1;
      while (i < text.length && depth) depth += { "{": 1, "}": -1 }[text[i++]] ?? 0;
      if (depth) throw new MessageError("has a '{' that is never closed");
      return;
    }
    space();
    if (text[i] === ",") i += 1;
    const forms = new Set();
    for (;;) {
      const category = word();
      space();
      if (text[i] === "}") {
        i += 1;
        break;
      }
      if (category.startsWith("offset:")) continue;
      if (text[i] !== "{") throw new MessageError(`has a broken '${type}' block`);
      i += 1;
      message(true);
      i += 1;
      forms.add(EXACT[category] ?? category);
    }
    if (type === "plural") plurals.push({ name, forms });
    if (type !== "plural" && !forms.has("other")) plurals.push({ name, forms, onlyOther: true });
  }

  message(false);
  return { names, plurals };
}

/** Returns { style, names, plurals, error } for one message. */
export function analyze(text, style = !ICU_BLOCK.test(text) && text.includes("{{") ? "i18next" : "icu") {
  if (style === "i18next") {
    const names = new Set([...text.matchAll(/\{\{-?\s*([\w.[\]$-]+)[^{}]*\}\}/g)].map((match) => match[1]));
    return { style, names, plurals: [] };
  }
  try {
    return { style, ...parseIcu(text) };
  } catch (error) {
    if (!(error instanceof MessageError)) throw error;
    return { style, names: new Set(), plurals: [], error: error.message };
  }
}

const tags = (text) => new Set([...text.matchAll(/<\/?([A-Za-z][\w-]*|\d+)(?:\s[^<>]*)?\/?>/g)].map((match) => match[1]));

/** Returns [rule, message] pairs for one translation. */
export function compareMessages(base, target, { mayOmit = false } = {}) {
  const source = analyze(base);
  if (source.error) return [];
  const found = analyze(target, source.names.size ? source.style : undefined);
  if (found.error) return [["invalid-message", found.error]];
  const problems = [];
  const show = (name) => (source.style === "i18next" ? `{{${name}}}` : `{${name}}`);
  const unknown = [...found.names].filter((name) => !source.names.has(name));
  const dropped = [...source.names].filter((name) => !found.names.has(name));
  if (unknown.length) {
    const hint = dropped.length ? `; the base text has ${dropped.map(show).join(", ")}` : ", which the base text doesn't have";
    problems.push(["placeholder-mismatch", `uses ${unknown.map(show).join(", ")}${hint}`]);
  } else if (dropped.length) {
    const [name] = dropped;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (source.style === "i18next" && new RegExp(`\\{+\\s*${escaped}|${escaped}\\s*\\{\\{`).test(target)) {
      problems.push(["placeholder-mismatch", `has broken braces around '${name}'; use ${show(name)}`]);
    } else if (!mayOmit) problems.push(["placeholder-dropped", `leaves out ${dropped.map(show).join(", ")}`]);
  }
  const [wanted, used] = [tags(base), tags(target)];
  const different = [...wanted].filter((t) => !used.has(t)).concat([...used].filter((t) => !wanted.has(t)));
  if (different.length) {
    const list = different.map((t) => `<${t}>`).join(", ");
    problems.push(["tag-mismatch", `doesn't have the same tags as the base text: ${list}`]);
  }
  return problems;
}
