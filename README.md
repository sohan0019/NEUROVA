# Night Watch

Night Watch is a NestJS API for evaluating banking events against a session's active fraud rules. It returns a decision with reason codes, matched rules, and relevant facts.

## Technology stack

- Node.js and TypeScript
- NestJS with the Express HTTP adapter
- In-memory session, account, rules, hold, and event state
- Deterministic rule-language compiler and evaluator
- Render web service deployment

The service does not require a database or external API key. Session data is held in process memory and is cleared if the service restarts.

## Features

- `POST /decide` accepts one event per request.
- `GET /health` reports service health.
- `GET /` serves a welcome page with endpoint information and a live health indicator.
- Session isolation, event validation, ordered processing, gap timeout, and duplicate response handling.
- Rule updates, built-in facts, history features, ledger updates, holds, hold capacity, analyst verdicts, and account freezes.
- English rule text is compiled using the constrained language and keyword table in the official rule-language guide. This is deterministic parsing; it is not a general-purpose English or AI model.

## Requirements

- Node.js 20 or newer
- npm

## Local setup and run

From the project directory:

```sh
npm ci
npm run start:dev
```

The service listens on `http://localhost:3000` by default. Set the `PORT` environment variable to use another port.

For a production build:

```sh
npm run build
npm run start:prod
```

## API usage

### `GET /`

Opens the Night Watch welcome page.

### `GET /health`

Returns:

```json
{"status":"ok"}
```

### `POST /decide`

Send one event object as JSON with `Content-Type: application/json`. Begin a session with `SESSION_START`, then send events with increasing `seq` values and the same `session_id`. The event schemas and a complete sample night are in `test/fixtures/Night_Watch_Night_0.json`.

Example response for a non-money event:

```json
{
  "decision": "ACK",
  "reason_codes": ["NONE"],
  "matched_rules": [],
  "actions": []
}
```

## Tests

```sh
npm run test:backend
npm run test:night0
```

`test:backend` builds the service and runs backend behavior, rule-language, fact mapping, and feature mapping checks. `test:night0` replays the full Night 0 fixture, including its out-of-order wave, and compares each returned status and body with the fixture. The replay calls the backend service in process; it does not make HTTP network requests.

## Deployment

The current hosted service is [https://neurova-6iqm.onrender.com](https://neurova-6iqm.onrender.com). Its health endpoint is [https://neurova-6iqm.onrender.com/health](https://neurova-6iqm.onrender.com/health).

Render build command:

```sh
npm ci && npm run build
```

Render start command:

```sh
npm run start:prod
```

Run one instance because session state is stored in memory. Restarting or scaling to a separate instance does not preserve or share that state.

## AI models and development tools

- **AI assistance during development:** OpenAI ChatGPT/Codex assisted with code drafting, explanations, debugging, and documentation.
- **AI model used by the running service:** None. Runtime rule compilation and evaluation use deterministic TypeScript code; the service does not call an LLM or AI API.
- **Development and delivery tools:** Visual Studio Code, Postman, GitHub, and Render.

## Credits

The Night Watch problem statement, rule-language guide, and Night 0 sample fixture are from the Byte City AI Hackathon materials. Development assistance was provided by OpenAI ChatGPT/Codex.
