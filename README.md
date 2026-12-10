# Night Watch

NestJS HTTP service for the Night Watch problem.

## Run locally

```sh
npm install
npm run start:dev
```

`GET /` displays the welcome page. `GET /health` returns `{"status":"ok"}`. Send one event object per `POST /decide` request. Keep the same `session_id` throughout a night; use a new ID to start a separate session.

## Current implementation

The service has per-session in-memory state, request validation, sequence buffering with a gap timeout, duplicate response caching, ruleset updates, ledger/hold/freeze handling, analyst verdicts, and the keyword-table built-in facts and history features.

Rule text compilation follows the constrained language in the rule-language guide. It maps the documented fields, built-in facts, history features, operators, outcomes, and spoken group markers; it is not a general-purpose English parser. Ambiguous bare mixtures of `and` and `or` are rejected rather than guessed. The tests include the official Night 0 rule wording and mappings for every documented fact and history feature.

## Run the checks

```sh
npm run test:backend
npm run test:night0
```

`test:backend` builds the service and runs the behavior and rule-language tests. `test:night0` builds the service, replays the complete `test/fixtures/Night_Watch_Night_0.json` fixture through the backend service, sends the out-of-order wave in its specified order (seq 4 before seq 3), and compares every returned status and response body with the fixture. It does not open a network HTTP connection.

## Before submission

- Run `npm run test:night0` and confirm every Night 0 response matches `body`.
- Exercise out-of-order and duplicate events, invalid requests, funds, holds/verdicts, freezes, and internal transfers.
- Push the final code to GitHub and note the deployed commit hash.
- Deploy one continuously running instance and check its public `/health` and `/decide` URLs.
- Submit the public HTTPS base URL, repository, deployed commit hash, and explanation video using the contest form.

The API keeps state in memory, so keep the instance up for the full evaluation window and avoid running multiple unsynchronized instances.
