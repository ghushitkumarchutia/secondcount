# SecondCount

SecondCount is a MERN stock-counting project for small shops. It is designed to guide a blind count of one shelf, send discrepancies through a second count, and produce a saved report and CSV for review against the shop's stock spreadsheet.

## Development verification

Run these checks from the repository root with Node.js 24.24.0 and npm 11.21.3. The `nvm use` command selects the Node version in `.nvmrc`.

```sh
nvm use
npm ci --engine-strict --strict-peer-deps
npm run lint
npm run test:unit
npm run build
```

Verified on macOS ARM64. The strict clean install, ESLint and Vite scaffold build passed. `npm run dev:web` served the page and JSX entry with HTTP 200 on `127.0.0.1:5173`. npm reported a skipped install script for the macOS dependency `fsevents@2.3.3`. [npm install-script policy](https://docs.npmjs.com/cli/v11/commands/npm-install-scripts/)

The server suite passed 25 tests, covering JSON validation, count and recount eligibility, and report calculations. In the five-row sample, `10 − 12 = −2` and `10 − 8 = +2` produce 2 shortage units and 2 surplus units. The report contains 2 matches, 2 confirmed differences and 1 row for manual verification. [Validation tests](server/test/sessions.validation.test.js) · [Count rule tests](server/test/sessions.domain.test.js)

## Code0 development experience

The Code0 extension ran the review in VS Code with Codex selected as the provider. The Codex app implemented Stage 2 and ran the independent checks below.

| Date and task | Code0 contribution | Independent verification | Outcome |
| --- | --- | --- | --- |
| 2026-12-24 · Count rules (Day 1, Stage 2) | Code0 traced the zero, all-match and return-to-baseline branches in the domain module. It suggested two additional cases for an omitted first count and two explicit zero observations. | Calculated the expected outcomes before adding the tests. An omitted count on a row with zero expected stays at `0/1` and blocks finishing with `PASS_INCOMPLETE`. Two saved zeroes against 5 expected close the recount and confirm `0 − 5 = −5`, which contributes 5 shortage units and 0 surplus units. | Added both regressions and reran the server suite. All 25 tests passed. [Domain regression tests](server/test/sessions.domain.test.js) |
