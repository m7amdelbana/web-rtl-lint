/** Finds translation files and compares each target language with the base language. */

import { ARABIC, arabicProblems, bidiProblem } from "./arabic.js";
import { analyze, compareMessages } from "./messages.js";
import { ObjectError, readObject } from "./objects.js";
import { Lines } from "./text.js";

const FOLDER = /(?:^|\/)_?(?:locales?|i18n|langs?|languages?|messages|translations?|intl|l10n)(?:\/|$)/i;
const PLURAL_KEY = /^(.+?)([_#])(zero|one|two|few|many|other)$/;
const NUMBER_WORD = /(?:^|[^a-z])(?:zero|one|two|single|1|2)(?:[^a-z]|$)/;
const ALL = ["zero", "one", "two", "few", "many", "other"];

const matches = (language, wanted) => language === wanted || language.startsWith(`${wanted}-`);

export function pluralForms(language) {
  try {
    const used = new Intl.PluralRules(language).resolvedOptions().pluralCategories;
    return ALL.filter((category) => used.includes(category));
  } catch {
    return ["other"];
  }
}

export class Locales {
  constructor(config) {
    this.config = config;
    this.findings = [];
    this.groups = new Map();
    this.languages = [config.base, ...config.targets];
  }

  /** Returns { group, language } when the path names one of the checked languages. */
  identify(path) {
    if (!/\.(?:json|ts|js|mjs|cjs)$/.test(path) || /\.d\.ts$/.test(path)) return null;
    const segments = path.split("/");
    const name = segments.at(-1);
    const stem = name.replace(/\.\w+$/, "");
    const find = (text) => {
      const language = text.replace("_", "-");
      return /^[a-z]{2,3}(?:-\w{2,4})?$/.test(language) && this.languages.some((wanted) => matches(language, wanted)) ? language : null;
    };
    let position = segments.length - 1;
    let language = find(stem) ?? find(stem.split(".").at(-1));
    if (language) segments[position] = name.replace(stem.split(".").at(-1), "*");
    else {
      position = segments.slice(0, -1).findLastIndex((segment) => find(segment));
      if (position < 0) return null;
      language = find(segments[position]);
      segments[position] = "*";
    }
    const known = FOLDER.test(path);
    if (!known && (!path.endsWith(".json") || position !== segments.length - 1)) return null;
    return { group: segments.join("/"), language, known };
  }

  add(path, text, { group, language, known }) {
    const lines = new Lines(text);
    const save = (table) => {
      if (!this.groups.has(group)) this.groups.set(group, { known, languages: new Map() });
      this.groups.get(group).languages.set(language, { path, ...table });
    };
    let table;
    try {
      table = readObject(text, path.endsWith(".json"));
    } catch (error) {
      if (!(error instanceof ObjectError)) throw error;
      if (known) this.findings.push({ rule: "parse-error", path, line: lines.at(error.offset), message: error.message, subject: error.message });
      save({ entries: [], open: [""] });
      return;
    }
    if (!table) {
      if (known) save({ entries: [], open: [""] });
      return;
    }
    const entries = table.entries.map((entry) => ({ ...entry, path, line: lines.at(entry.offset) }));
    save({ entries, open: table.open });
  }

  run() {
    for (const { known, languages } of this.groups.values()) {
      const base = languages.get(this.config.base) ?? [...languages].find(([name]) => matches(name, this.config.base))?.[1];
      if (!known && languages.size < 2) continue;
      for (const table of languages.values()) this.checkTable(table);
      if (!base) continue;
      for (const wanted of this.config.targets) {
        const targets = [...languages].filter(([name]) => matches(name, wanted)).map(([, table]) => table);
        if (targets.length) targets.forEach((target) => this.compare(base, target, wanted));
        else if (base.entries.length) {
          const count = `${base.entries.length} key${base.entries.length === 1 ? "" : "s"}`;
          this.findings.push({ rule: "missing-language", path: base.path, line: 1, message: `no '${wanted}' version of this file (${count})`, subject: wanted });
        }
      }
    }
    return this.findings;
  }

  report(rule, entry, message) {
    this.findings.push({ rule, path: entry.path, line: entry.line, message: `'${entry.key}' ${message}`, subject: entry.key });
  }

  checkTable({ entries }) {
    const seen = new Map();
    for (const entry of entries) {
      if (this.config.ignoresKey(entry.key)) continue;
      const first = seen.get(entry.key);
      if (first) {
        const detail = first.value === entry.value ? "" : " with a different value";
        this.report("duplicate-key", entry, `is already defined on line ${first.line}${detail}`);
      }
      seen.set(entry.key, entry);
      if (!entry.value) continue;
      const bidi = bidiProblem(entry.value);
      if (bidi) this.report("bidi-balance", entry, bidi);
      if (ARABIC.test(entry.value)) {
        for (const [rule, message] of arabicProblems(entry.value, this.config.digits)) this.report(rule, entry, message);
      }
    }
  }

  compare(base, target, language) {
    const { config } = this;
    const visible = (table) => new Map(table.entries.filter((entry) => !config.ignoresKey(entry.key)).map((entry) => [entry.key, entry]));
    const source = visible(base);
    const found = visible(target);
    const families = pluralFamilies(source);
    const openIn = (table, key) => table.open.some((prefix) => key.startsWith(prefix));
    const family = (key) => {
      const match = PLURAL_KEY.exec(key);
      return match && families.has(match[1] + match[2]) ? match[1] + match[2] : null;
    };

    for (const [name, sample] of families) this.checkKeyFamily(name, sample, found, language, openIn(target, name));
    for (const [key, entry] of source) {
      if (!found.has(key) && !family(key) && !openIn(target, key)) this.report("missing-key", entry, `has no '${language}' translation`);
    }
    for (const [key, entry] of found) {
      const name = family(key);
      const original = source.get(key) ?? (name && source.get(`${name}other`));
      if (!original) {
        if (!openIn(base, key)) this.report("extra-key", entry, `exists in '${language}' but not in the base language`);
        continue;
      }
      if (original.value !== null && entry.value !== null) this.compareEntry(original, entry, Boolean(name), language);
    }
  }

  checkKeyFamily(name, sample, found, language, open) {
    const present = ALL.filter((category) => found.has(name + category));
    const label = name.slice(0, -1);
    if (!present.length) {
      if (!open && !found.has(label)) this.report("missing-key", { ...sample, key: label }, `has no '${language}' translation`);
      return;
    }
    const entry = { ...found.get(name + present[0]), key: label };
    const missing = pluralForms(language).filter((category) => !present.includes(category));
    if (missing.includes("other")) this.report("plural-other", entry, "has no 'other' form");
    const rest = missing.filter((category) => category !== "other");
    if (rest.length) this.report("plural-forms", entry, `is missing plural forms: ${rest.join(", ")}`);
  }

  compareEntry(base, target, isPlural, language) {
    if (!target.value.trim()) {
      if (base.value.trim() && !target.value) this.report("empty-translation", target, "is empty");
      return;
    }
    if (target.value === base.value && isPhrase(base.value)) this.report("untranslated", target, "is the same as the base text");
    const mayOmit = isPlural ? /(?:zero|one|two)$/.test(target.key) : NUMBER_WORD.test(target.key.replace(/([a-z])(?=[A-Z])/g, "$1_").toLowerCase());
    const [problem] = compareMessages(base.value, target.value, { mayOmit });
    if (problem) this.report(problem[0], target, problem[1]);
    if (problem?.[0] === "invalid-message") return;
    for (const { name, forms, onlyOther } of analyze(target.value).plurals) {
      if (!forms.has("other")) this.report("plural-other", target, `plural '${name}' has no 'other' form`);
      const missing = pluralForms(language).filter((category) => category !== "other" && !forms.has(category));
      if (missing.length && !onlyOther) this.report("plural-forms", target, `plural '${name}' is missing forms: ${missing.join(", ")}`);
    }
  }
}

/** Keys such as items_one and items_other. A lone 'enter_other' is an ordinary key. */
function pluralFamilies(entries) {
  const families = new Map();
  for (const [key, entry] of entries) {
    const match = PLURAL_KEY.exec(key);
    if (match?.[3] !== "other") continue;
    const name = match[1] + match[2];
    const siblings = ALL.filter((category) => category !== "other" && entries.has(name + category));
    if (siblings.length || /\{\{?\s*count\b/.test(entry.value ?? "")) families.set(name, entry);
  }
  return families;
}

function isPhrase(text) {
  const words = text.replace(/\{[^{}]*\}|<[^>]*>|https?:\/\/\S+|\S+@\S+/g, " ").match(/[A-Za-z]{2,}/g) ?? [];
  return words.length > 1 && !ARABIC.test(text);
}
