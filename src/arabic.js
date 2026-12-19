export const ARABIC = /[\u0621-\u064A\u0671-\u06D3\uFE70-\uFEFC]/;
const PUNCTUATION = /[\u0621-\u0652\u0671-\u06D3] ?([,;?])(?=\s|$|[\u0621-\u064A])/;
const PRESENTATION = /[\uFB50-\uFD3D\uFD50-\uFDEF\uFE70-\uFEFC]/;
const TASHKEEL = /[\u064B-\u0652\u0670]/;
const BETTER = { ",": "،", ";": "؛", "?": "؟" };
const NOT_TEXT = /\{[^{}]*\}|<[^>]*>|https?:\/\/\S+/g;
const WRONG_DIGITS = {
  western: [/[٠-٩۰-۹]/, "Western digits (0-9)"],
  "arabic-indic": [/[0-9]/, "Arabic-Indic digits (٠-٩)"],
};

/** Returns [rule, message] pairs for one Arabic text. */
export function arabicProblems(text, digits) {
  const problems = [];
  const mark = PUNCTUATION.exec(text)?.[1];
  if (mark) problems.push(["arabic-punctuation", `uses '${mark}' after Arabic text; use '${BETTER[mark]}'`]);
  if (PRESENTATION.test(text)) {
    problems.push([
      "presentation-forms",
      "contains presentation-form characters, which can break search; retype it with normal Arabic letters",
    ]);
  }
  if (TASHKEEL.test(text)) problems.push(["arabic-tashkeel", "contains tashkeel"]);
  const [pattern, wanted] = WRONG_DIGITS[digits];
  if (pattern.test(text.replace(NOT_TEXT, ""))) problems.push(["arabic-digits", `should use ${wanted}`]);
  return problems;
}

export function bidiProblem(text) {
  let embeds = 0;
  let isolates = 0;
  for (const char of text) {
    if ("\u202A\u202B\u202D\u202E".includes(char)) embeds += 1;
    else if ("\u2066\u2067\u2068".includes(char)) isolates += 1;
    else if (char === "\u202C") embeds -= 1;
    else if (char === "\u2069") isolates -= 1;
    if (embeds < 0 || isolates < 0) return "closes a bidi control character that was never opened";
  }
  return embeds || isolates ? "opens a bidi control character and never closes it" : null;
}
