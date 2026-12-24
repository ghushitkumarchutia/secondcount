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

## Local API

With Docker running, start the database and API from the repository root.

```sh
test -f .env || cp .env.example .env
docker compose up -d --wait mongo
npm run dev:api
```

From a second terminal, check readiness and run the integration suite.

```sh
curl --fail http://127.0.0.1:3000/api/health
npm run test:api
```

MongoDB 9.0.9 uses a named volume and publishes to `127.0.0.1:27017` by default. If that port is occupied, set `MONGODB_HOST_PORT=27018` and `MONGODB_URI=mongodb://127.0.0.1:27018` in `.env` before starting Compose. The Stage 3 checks used this override because a native MongoDB process occupied port 27017.

Express routes through a controller, service and MongoDB model. Each session keeps its baseline and both observations in one document. Saves and phase changes match the current phase and revision in the same write that updates the session. Active responses expose only the SKU and its current-pass quantity. Completed reports include the original observations and calculated outcomes. [MongoDB compound operations](https://www.mongodb.com/docs/drivers/node/current/crud/compound-operations/)

The demo assumes a trusted workstation. Recount membership shows which first-pass observations differed. A creation replay indicates whether the submitted sheet matches the stored baseline.

On December 24, 2026, ESLint, 25 unit tests and 4 HTTP integration tests passed with Express 5.3.0 and MongoDB Node.js driver 8.0.0 against MongoDB Community 9.0.9. The integration suite uses an isolated test database and verifies the exact public fields, saved zero, targeted recount, both completion paths, reopened reports and the recent-list cap and order. The normal dev command served readiness and the recent list with HTTP 200. A direct API process also drained and exited with code 0 on `SIGTERM`. [API integration tests](server/test/sessions.api.test.js)

### Failure and recovery verification

Stage 4 passed ESLint, all 25 unit tests and all 16 HTTP integration tests against MongoDB 9.0.9. The suite checks Host and Origin validation, the body-size and media-type limits, safe error responses, blocked workflow changes, concurrent saves, and creation replays in each phase. The five race and replay tests also passed on three additional runs. [API integration tests](server/test/sessions.api.test.js)

During the local MongoDB stop and restart, readiness, a report read, and a count save returned `503 DATABASE_UNAVAILABLE` with matching request IDs in the headers and bodies. A new API process exited with code 1 and logged `DATABASE_STARTUP_FAILED` while the database was down. The running API recovered when MongoDB restarted on the same named volume. A fresh read confirmed the failed save left the active revision intact. One explicit retry saved zero. Both the zero and the completed report survived a subsequent API restart.

A separate check held a connection in an isolated one-connection MongoDB client. The actual driver pool-wait timeout returned `503 DATABASE_UNAVAILABLE` through the API. After an uncertain write, a fresh session read provides the current quantities and revision for deciding whether to retry.

## Code0 development experience

The reviews ran in the Code0 extension in VS Code with Codex selected as the provider. The Codex app handled implementation and the independent checks recorded below.

| Date and task                                     | Code0 contribution                                                                                                                                                                      | Independent verification                                                                                                                                                                                                                                                                                   | Outcome                                                                                                                                                                          |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-24 · Count rules (Day 1, Stage 2)         | Code0 traced the zero, all-match and return-to-baseline branches in the domain module. It suggested two additional cases for an omitted first count and two explicit zero observations. | Calculated the expected outcomes before adding the tests. An omitted count on a row with zero expected stays at `0/1` and blocks finishing with `PASS_INCOMPLETE`. Two saved zeroes against 5 expected close the recount and confirm `0 − 5 = −5`, which contributes 5 shortage units and 0 surplus units. | Added both regressions and reran the server suite. All 25 tests passed. [Domain regression tests](server/test/sessions.domain.test.js)                                           |
| 2026-12-24 · API response fields (Day 1, Stage 3) | Code0 traced create, read, save and finish through the phase views. It highlighted what recount membership reveals and suggested asserting the exact recount view on a creation replay. | Adapted the exact-response check to a normal reload during recount. With `TAPE` expected at 5, first counted at 3 and recounted at 4, the expected view is revision 7, progress `1/3`, `TAPE` quantity 4 and two untouched quantities of `null`. The replay check belongs to Stage 4.                      | The save and reload both returned that exact active JSON shape. The real MongoDB integration suite passed all 4 tests. [API integration tests](server/test/sessions.api.test.js) |
| 2026-12-24 · MongoDB write conflicts (Day 1, Stage 4) | Code0 traced the MongoDB filter and revision increment. It proposed letting both HTTP requests reach the write with the same snapshot, then choosing which real MongoDB update runs first. | Verified both snapshots, calculated the expected winner and the single revision increment, and read the stored document directly. Repeated the finish-versus-correction test with each operation winning. | Same-SKU and different-SKU races and both finish interleavings each produced one `200` and one `409 STALE_SESSION`. MongoDB retained exactly the winning change. [API integration tests](server/test/sessions.api.test.js) |
