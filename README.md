# PageAudit AI

Audit any SaaS landing page in seconds via a 2-step AI pipeline and ship structured conversion fixes straight to n8n or any JSON webhook.

**Live Demo:** https://pageaudit-ai-five.vercel.app/

---

## Product Purpose & Decisions

Indie SaaS founders need fast, concrete feedback on positioning clarity, value propositions, CTA specificity, and social proof, plus an automation-ready JSON output they can pipe into workflow tools like **n8n**.

Key engineering and product trade-offs documented in [`docs/PRODUCT_DECISION_NOTE.md`](./docs/PRODUCT_DECISION_NOTE.md):
- **2-Step AI Chaining (`extract-structure` -> `conversion-audit`):** Separates objective HTML/copy extraction (`gemini-3.5-flash-lite`) from conversion critique and Hero Rewrites (`gemini-3.5-flash` or `flash-lite`, with automatic `accurate` -> `fast` retry fallback and offline Local Demo Mode).
- **SSRF Defense-in-Depth:** Validates URLs, DNS records, and HTTP redirect hops on both page fetching and outbound webhook dispatch, blocking `localhost`, private/loopback IPv4 & IPv6 ranges, and cloud metadata IPs (`400 SSRF_BLOCKED`).
- **n8n-Ready Webhook Dispatcher:** Sends standardized `pageaudit.completed` JSON payloads with `X-PageAudit-Event`, `X-PageAudit-Delivery-Id`, and optional `X-PageAudit-Secret` (scrubbed from server logs).

---

## Key Features

- **Flexible Input:** Enter a public `http://` or `https://` URL, paste landing page copy, or click **Try Sample SaaS Page** for a zero-friction test.
- **4-Pillar Conversion Scorecard:** Scores `Clarity`, `Value Prop`, `CTA Strength`, and `Trust & Proof` (`0-100`) with verbatim evidence quotes and actionable fixes.
- **2 Hero Rewrite Options:** Generates tailored headline, subheadline, and primary CTA rewrites with 1-click **Copy Rewrite** and **Copy Markdown** export.
- **Per-Step Cost & Token Telemetry:** Tracks model tier, fallback status, input/output tokens, estimated USD cost, and latency for both Step 1 and Step 2.
- **Automation & Audit History:** Dispatch results to any public HTTPS webhook (such as n8n Cloud) or save, reload, and delete runs via `data/audits.json` (Repository Pattern).
- **Production Guardrails:** Sliding-window rate limiting (`10 req/min` on `/api/audit`, `20 req/min` on `/api/webhooks/dispatch`, `60 req/min` on `/api/telemetry`), PII/secret log scrubbing, React Error Boundaries (`error.tsx`, `global-error.tsx`), and Clean Technical Studio Light/Dark UI.

---

## Architecture

```text
Browser (Next.js / Clean Technical Studio UI + Error Boundaries)
   │  POST /api/audit (URL or raw copy; auto | fast | accurate | demo)
   │  POST /api/webhooks/dispatch (n8n / HTTPS JSON webhook + optional secret)
   │  GET, POST /api/audits | DELETE /api/audits/[id]
   │  POST /api/telemetry (sanitized funnel & client error events)
   ▼
Next.js API Routes (Backend)
   ├── SSRF Guard (assertSafePublicUrl + DNS & redirect IP verification)
   ├── Safe HTML Extractor (strips scripts/styles, caps 8k readable copy)
   ├── 2-Step Gemini Pipeline (Step 1 flash-lite -> Step 2 flash / fallback)
   ├── Structured JSON Logger (scrubs secrets, emails, and raw copy)
   └── AuditRepository (JsonFileAuditStore / extensible persistence)
```

---

## n8n Webhook Contract

When connecting PageAudit AI to an **n8n Webhook** trigger node (Method: `POST`), the dispatcher sends:
- **Headers:** `Content-Type: application/json`, `X-PageAudit-Event: pageaudit.completed`, `X-PageAudit-Delivery-Id: evt_...`, and optional `X-PageAudit-Secret`
- **Body (`pageaudit.completed`):** Includes `audit.overallScore`, `audit.scores`, `audit.summary`, `audit.topIssues`, `audit.recommendedHeroRewrite`, and `audit.telemetry`.

> **Note:** Local/private webhook targets such as `http://localhost:5678` are intentionally rejected by the SSRF guard (`400 SSRF_BLOCKED`). Use a public HTTPS webhook URL (such as n8n Cloud or an HTTPS tunnel) when dispatching from the app.

---

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and set your Gemini API key:
   ```bash
   cp .env.example .env.local
   ```
   Variables in `.env.example`:
   - `GEMINI_API_KEY` (Google AI Studio key)
   - `GEMINI_FAST_MODEL=gemini-3.5-flash-lite`
   - `GEMINI_ACCURATE_MODEL=gemini-3.5-flash`
3. Start the local server:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

---

## Verification Commands

- `npm run typecheck` - Run strict TypeScript validation (`tsc --noEmit`)
- `npm test` - Run Vitest unit, SSRF security, pipeline, and API route tests
- `npm run eval:ai` - Run the live 3-case 2-step Gemini prompt eval suite
- `npm run build` - Build production Next.js bundle

---

## Project Docs

- [`docs/PRODUCT_DECISION_NOTE.md`](./docs/PRODUCT_DECISION_NOTE.md) - Architecture decisions, trade-offs, and eval metrics
- [`MINI-SPEC.md`](./MINI-SPEC.md) - Product scope, core flow, and success metrics
- [`DESIGN.md`](./DESIGN.md) - Clean Technical Studio color tokens, contrast, and typography
