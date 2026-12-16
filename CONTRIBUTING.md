# Contributing

Issues and pull requests are welcome — in English or Chinese (欢迎用中文或英文提 issue / PR).

## Before opening a PR

- Run `npm test` and `npm run check`; CI must stay green.
- Keep the bundle dependency-free: the host plugin should only import Node
  built-ins and relative project files.
- The extraction helpers in `lib/extract.js` are pure functions. Add a test in
  `test/extract.test.mjs` for every new extraction or filtering rule.
- Host-facing behavior must stay fail-safe: a failed image download or
  attachment must never break the original `web_fetch` result.
- Do not add code that reads user credentials, stores local absolute paths, or
  sends conversation content anywhere.

## Design notes

- Prefer small, testable helpers over new host-plugin dependencies.
- New UI strings need both `locale/en.json` and `locale/zh.json` entries.
- Changes to the skill text should also be reflected in the READMEs when they
  change user-facing behavior.
- For image-source heuristics, keep false positives (showing a logo or an ad) in
  mind: only add narrow, documented rules with tests.

## Reporting bugs

Please include the DSH version (`0.3.0-rc.2` etc.), the URL you fetched if it is
safe to share, and what you expected to see. Do not post credentials or private
page content in an issue.
