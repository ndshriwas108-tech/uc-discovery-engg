# Repeat Signals — research prototype

Independent research application. This local audit copy has not been deployed or connected to a live AI key. Public feedback is self-selected; results are not a population-level repeat rate.

## Setup

Use Node.js 22 or newer (required by @google/genai). `package-lock.json` records the npm dependencies. From this directory:

```sh
npm ci
npm run lint
npm test
npm run build
```

For local AI testing, create a local `.env` file based on `.env.example`; set `GEMINI_API_KEY` to your key and never commit, upload or share this file. `dotenv/config` loads `.env`, not `.env.local` by default. For deployments set server-side environment variables through the hosting provider instead.

For development, run `npm run dev`. For a production-mode local run, build first, then run `NODE_ENV=production npm start`. The start command uses `tsx`, so install development dependencies in this configuration; do not prune them without replacing the runtime with compiled JavaScript.

## Security and deployment warnings

Per-IP and daily limits are in-memory and per instance: they reset and do not establish a global cap. `trust proxy: true` must be configured for the actual proxy topology before public deployment. Establish a shared or platform firewall limiter, verified API quotas and appropriate abuse protections. Never send private interview notes or personal information to an AI provider without an appropriate consent and data-handling basis. Check the provider's actual terms.

A production deployment, public accessibility, real Gemini requests, rate limits across instances and security acceptance have not been tested in this audit copy. Do not represent tests as evidence of population behavior or of a retention lift.
