# web-rtl-lint

[![CI](https://github.com/m7amdelbana/web-rtl-lint/actions/workflows/ci.yml/badge.svg)](https://github.com/m7amdelbana/web-rtl-lint/actions/workflows/ci.yml)
![Node 18.3+](https://img.shields.io/badge/node-18.3%2B-blue)
[![MIT license](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**Catch Arabic localization and right-to-left layout bugs in web apps before your users do.**

![Terminal output listing RTL and localization problems found in the demo project](docs/demo.svg)

- **Layout and translations together:** one command checks your styles, components and translation files
- **Your stack:** React, Next.js, Vue, Svelte, HTML, CSS, SCSS, Less, Tailwind and styled-components
- **Your translations:** JSON or TypeScript files, with ICU (`{name}`) or i18next (`{{name}}`) messages
- **Nothing to set up:** no dependencies and no build, only Node 18.3 or later
- **Safe to run:** it reads your source files and never changes them

[Quick start](#quick-start) · [What it catches](#what-it-catches) · [Pull requests](#check-pull-requests) · [Existing projects](#add-it-to-an-existing-project) · [Rules](#rules) · [Configuration](#configuration) · [Limits](#limits)

## Quick start

Run it without installing anything:

```sh
npx github:m7amdelbana/web-rtl-lint path/to/your/app
```

Or add it to your project:

```sh
npm install --save-dev github:m7amdelbana/web-rtl-lint
npx web-rtl-lint
```

Want to see it work first? Clone this repo and run `node bin/web-rtl-lint.js examples/demo`.

## What it catches

| You wrote | What goes wrong | Use instead |
| --- | --- | --- |
| `margin-left: 12px` | The gap stays on the left when the page mirrors | `margin-inline-start: 12px` |
| `className="pl-4 text-left"` | Same problem, with Tailwind | `className="ps-4 text-start"` |
| `padding: 0 8px 0 16px` | The uneven sides don't swap | `padding-block: 0; padding-inline: 16px 8px` |
| `<ChevronLeft />` | The back arrow points the wrong way in Arabic | `<ChevronLeft className="rtl:-scale-x-100" />` |
| `<html lang="en">` with no `dir` | Nothing mirrors at all | `<html lang={locale} dir={dir}>` |
| `"مرحبا {nmae}"` for `"Hello {name}"` | The name never appears, or the message fails | `"مرحبا {name}"` |
| Only `one` and `other` plurals | Arabic has six forms, so many counts read wrong | All six forms |
| `<button>Edit profile</button>` | Arabic users see English | `<button>{t("edit_profile")}</button>` |

## Check pull requests

Add `.github/workflows/rtl.yml`:

```yaml
name: RTL
on: pull_request
permissions:
  contents: read
jobs:
  rtl:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: m7amdelbana/web-rtl-lint@main
        with:
          baseline: rtl-baseline.json # optional
```

Problems appear as annotations on the files, with a table in the job summary. GitHub limits how many annotations it shows per step, so the log has the full list.

| Input | Default | Meaning |
| --- | --- | --- |
| `path` | `.` | Project folder to check |
| `config` | `.web-rtl-lint.json` in that folder | Config file |
| `baseline` | none | File with known problems to hide |
| `fail-on` | `error` | Fail the job on `error`, `warning` or `never` |

On another CI system, run the command directly. It exits with `0` when the check passes, `1` when it finds problems and `2` when an option or config is wrong.

## Add it to an existing project

An older app can have hundreds of problems. Record them once, commit the file, and you'll only hear about new ones:

```sh
npx web-rtl-lint --write-baseline rtl-baseline.json
npx web-rtl-lint --baseline rtl-baseline.json
```

Moving code within a file doesn't bring old problems back, because the baseline doesn't use line numbers. Run the first command again whenever you've fixed a batch.

## Rules

Errors fail the check by default. Warnings are shown but don't fail it, unless you use `--fail-on warning`.

### Translations

| Rule | Default | What it finds |
| --- | --- | --- |
| `parse-error` | error | A translation file that can't be read |
| `missing-language` | error | A translation file with no version for the target language |
| `missing-key` | error | A key with no translation |
| `placeholder-mismatch` | error | A value the app doesn't pass, such as a misspelled name |
| `invalid-message` | error | Broken braces in a message |
| `plural-other` | error | A plural with no `other` form |
| `plural-forms` | warning | Missing plural forms (Arabic has six) |
| `placeholder-dropped` | warning | A translation that leaves out a value |
| `tag-mismatch` | warning | Different tags, such as a missing `<b>` |
| `extra-key` | warning | A translated key that isn't in the base language |
| `duplicate-key` | warning | A key defined twice in one file |
| `empty-translation` | warning | An empty translation |
| `untranslated` | warning | A translation identical to the base text |
| `hardcoded-text` | warning | Text, labels and toasts in components that aren't localized |

### Layout and icons

| Rule | Default | What it finds |
| --- | --- | --- |
| `missing-dir` | error | A page that never sets its direction |
| `physical-layout` | warning | `left`/`right` where a logical property or class is needed |
| `text-alignment` | warning | Text aligned to a fixed side |
| `unmirrored-icon` | warning | Back and forward icon components that won't flip |
| `forced-ltr` | off | Elements forced to left-to-right |

### Arabic text

| Rule | Default | What it finds |
| --- | --- | --- |
| `arabic-punctuation` | warning | `,` `;` `?` after Arabic text instead of `،` `؛` `؟` |
| `presentation-forms` | warning | Legacy characters such as `ﻻ`, which can break search |
| `bidi-balance` | warning | Bidirectional control characters that are never closed |
| `arabic-tashkeel` | off | Diacritics in Arabic text |
| `arabic-digits` | off | Digits that don't match the style you chose |

### Fewer false alarms

These are left alone on purpose:

- equal left and right values, centered elements and full-width elements, which look the same mirrored
- styles inside `[dir]`, `:dir()`, `[lang]` or `.rtl` selectors, and classes with `rtl:` or `ltr:`
- classes chosen by a check such as `isRTL ? … : …` or `locale === "ar" ? … : …`
- stylesheets in a package that uses `rtlcss`, `postcss-rtlcss` or `stylis-plugin-rtl`, because the build already mirrors them
- declarations marked with `/* rtl:ignore */`
- text in projects that have no translation files

## Configuration

Everything works without a config. To change something, add `.web-rtl-lint.json` to the project folder:

```json
{
  "base": "en",
  "targets": ["ar"],
  "exclude": ["legacy", "*.generated.css", "apps/docs"],
  "ignoreKeys": ["brand.*"],
  "digits": "western",
  "rules": {
    "arabic-digits": "warning",
    "extra-key": "off",
    "physical-layout": "error"
  }
}
```

| Option | Meaning |
| --- | --- |
| `base` | The language your app is written in |
| `targets` | Languages to check, such as `ar`, `he`, `fa` or `ur` |
| `exclude` | Files and folders to skip. A name matches at any depth; a path starts from the project folder |
| `ignoreKeys` | Translation keys to skip |
| `digits` | `western` (123) or `arabic-indic` (١٢٣), used by `arabic-digits` |
| `rules` | Set any rule to `error`, `warning` or `off` |

`node_modules`, build output, tests, stories, config files and minified files are always skipped.

### Where translations are found

A file counts as a translation when its name or folder is a language:

- `locales/ar.json`, `messages/ar.json`, `i18n/ar-EG.json`
- `locales/ar/common.json`
- `i18n/messages.ar.json`
- `i18n/ar.ts`, with the texts in a plain object

Plurals can be ICU messages, i18next keys (`item_one`, `item_other`) or next-international keys (`item#one`, `item#other`).

### Skip one place

```css
.logo { margin-left: 16px; } /* rtl-lint:ignore physical-layout */
```

| Comment | Skips |
| --- | --- |
| `rtl-lint:ignore` | Its own line |
| `rtl-lint:ignore-next-line` | The line after it |
| `rtl-lint:ignore-file` | The whole file |

Add one or more rule names, separated by commas, or leave them out to skip every rule. JSON can't hold comments, so use `ignoreKeys` for those files.

## Command options

| Option | Meaning |
| --- | --- |
| `--format` | `text` (default), `json`, `github` or `sarif` |
| `--only` | Run only these rules, separated by commas |
| `--fail-on` | `error` (default), `warning` or `never` |
| `--config` | Use this config file |
| `--baseline` | Hide the problems recorded in this file |
| `--write-baseline` | Record current problems and exit |
| `--list-rules` | Show every rule |

## Limits

- It reads your code without running it, so classes and texts built from variables are missed.
- Text in plain HTML files isn't checked for localization.
- YAML, PO and XLIFF translations aren't supported, and neither are Astro files.
- It doesn't fix anything for you. For automatic fixes to CSS and Tailwind, see the tools below.

It complements a real check in Arabic in a browser; it doesn't replace one.

## Similar tools

- [rtl-lint](https://www.npmjs.com/package/rtl-lint) and [eslint-plugin-rtl-friendly](https://github.com/AhmedBaset/eslint-plugin-rtl-friendly) find left/right styles and can fix them.
- [i18nlint](https://github.com/didrod205/i18nlint) compares translation files.
- [mobile-rtl-lint](https://github.com/m7amdelbana/mobile-rtl-lint) is the iOS and Android version of this project.

This project checks layout, translations and Arabic text in one run.

## Contributing

Found a false alarm or a bug it missed? [Open an issue](https://github.com/m7amdelbana/web-rtl-lint/issues) with the line of code that caused it. For a code change, please add a test:

```sh
npm test
npm run screenshot # only if the demo output changed
```

## License

[MIT](LICENSE)
