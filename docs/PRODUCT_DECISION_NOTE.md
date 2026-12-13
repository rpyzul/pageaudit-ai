# PageAudit AI: Product & Architecture Decision Note

**Live URL:** https://pageaudit-ai-five.vercel.app/  
**Owner Role:** AI Product Builder & Product Manager  
**Scope:** Two-step SaaS landing page conversion audit workflow with SSRF-protected URL fetching and n8n JSON webhook dispatch.

---

## 1. Context & Target User

Indie SaaS founders ship landing pages rapidly, yet struggle to diagnose vague positioning, generic CTA buttons, and missing social proof before investing in outreach or paid acquisition.

PageAudit AI delivers an actionable conversion audit in under 30 seconds without requiring sign-up, while enforcing strict network security boundaries (SSRF guard), predictable AI unit costs across model tiers, and clean JSON webhook automation compatible with tools such as n8n.

---

## 2. Five Key Product & Architecture Decisions

### Decision 1: 2-Step AI Chaining (`extract-structure` -> `conversion-audit`) Instead of a Single Prompt
- **Choice:** Split AI processing into Step 1 (`extract-structure`, extracting factual page elements into strict Zod JSON) followed by Step 2 (`conversion-audit`, scoring 4 conversion pillars and writing 2 Hero Rewrites grounded in Step 1's output).
- **Rationale:** Separating factual extraction from subjective critique prevents the auditor model from inventing trust signals or pricing claims that do not exist on the page, and lets each step use the cheapest model suitable for its role.
- **Trade-off / Rejected Alternative:** Using one giant prompt is simpler to wire initially but mixes parsing and judgment, obscures token attribution per stage, and makes prompt regressions harder to isolate.
- **Verification Evidence:** Running the live 3-case eval (`npm run eval:ai`) passed 3/3 cases: weak-copy SaaS (`38/100`, `4` issues) and buzzword-heavy B2B billing (`31/100`, `4` issues) scored sharply lower than a specific dev-tool page with social proof (`88/100`, `3` issues), with `2` Hero Rewrites per case.

### Decision 2: SSRF Defense-in-Depth on Both Page Fetching and Webhook Dispatch
- **Choice:** Validate every outbound URL (both target landing page fetches and outbound webhook dispatches) through `assertSafePublicUrl`, rejecting non-HTTP(S) protocols, embedded URL credentials, `localhost`, `.local`/`.internal` hostnames, loopback/private/link-local/metadata IPv4 and IPv6 literals, and DNS resolutions pointing to private networks. Manual redirect hops re-run `assertSafePublicUrl` on every `Location` header, and webhook dispatch forbids redirects (`redirect: 'error'`).
- **Rationale:** Any app that accepts user-supplied URLs and performs server-side `fetch()` is exposed to Server-Side Request Forgery (SSRF) against local databases or cloud metadata services.
- **Trade-off / Rejected Alternative:** Basic string checks on `localhost` fail against `127.0.0.1`, `::1`, `::ffff:127.0.0.1`, DNS rebinding to `10.x`, or `302` redirects pointing internally.
- **Verification Evidence:** Vitest security tests verify 10+ blocked SSRF vectors (including DNS resolving to `10.20.30.40`), confirm `POST /api/audit` returns `400 SSRF_BLOCKED` on `http://127.0.0.1:8080`, and confirm `POST /api/webhooks/dispatch` returns `400 SSRF_BLOCKED` on `http://localhost:5678/webhook-test/pageaudit`.

### Decision 3: Tiered Model Routing (`fast` Step 1 + `auto`/`accurate` Step 2) & Schema Guardrails
- **Choice:** Always run Step 1 structure extraction on `gemini-3.5-flash-lite`, route Step 2 via user-selectable `auto` / `fast` / `accurate` (`gemini-3.5-flash` with automatic one-retry fallback to `flash-lite` on `404`/`429`/`503`), plus offline Local Demo Mode (`$0.0000`). Normalize empty `evidenceQuote` strings when an element (such as social proof) is absent on the page (`evidenceQuote` defaults to `'Missing on page'`), caught during real `eval:ai` testing.
- **Rationale:** Paying frontier reasoning cost for structural extraction wastes budget, while forcing empty strings to throw `502` on missing-element critiques would fail valid audits.
- **Trade-off / Rejected Alternative:** Sending both steps to `gemini-3.5-flash` increases cost roughly 5x per run (`$0.001734` accurate Step 2 vs `$0.000351` fast Step 2).
- **Verification Evidence:** Live `npm run eval:ai` scorecard:
  - **Cases passed:** `3/3`
  - **Step 1 + Step 2 Fast mode:** `2786-3209 ms`, `1300-1339` tokens, `$0.000351-$0.000355` per 2-step audit
  - **Step 1 Fast + Step 2 Accurate (`gemini-3.5-flash`):** `11040 ms`, `2662` tokens, `$0.001734`
  - **Total 3-case eval cost:** `$0.002440` (`5301` tokens, `5678 ms` avg latency)

### Decision 4: n8n-Ready Generic JSON Webhook Contract
- **Choice:** Dispatch standardized JSON envelopes (`event: "pageaudit.completed"`, `version: "1.0"`, scores, top 3 issues, recommended rewrite, telemetry) with `X-PageAudit-Event`, `X-PageAudit-Delivery-Id`, and optional `X-PageAudit-Secret` headers, plus one-click Copy JSON and Copy Markdown export.
- **Rationale:** Decouples conversion intelligence from downstream workflow tools so founders can connect any public n8n Webhook node, Slack automation, or CRM endpoint without custom OAuth apps per integration.
- **Trade-off / Rejected Alternative:** Building dedicated Slack/Notion/HubSpot OAuth integrations upfront bloats MVP scope and credential maintenance.
- **Verification Evidence:** Vitest verifies public n8n webhook header delivery (`X-PageAudit-Event`, `X-PageAudit-Secret`) and proves secrets are stripped before structured logging.

### Decision 5: Self-Hosted Typography, Privacy-First Telemetry & Error Boundaries
- **Choice:** Bundle `@fontsource/plus-jakarta-sans` and `@fontsource/jetbrains-mono` locally, add `POST /api/telemetry` (`60 req/min` IP limit), scrub PII/secrets in `sanitizeLogProps` (stripping `email`, `apiKey`, `webhookSecret`, `rawText`, `html` while keeping `totalTokens`), wrap UI in `error.tsx` / `global-error.tsx` + `ErrorMonitor`, and render Vercel Web Analytics only when `VERCEL=1`.
- **Rationale:** Prevents Vercel Google Font build issues, protects user secrets/copy from appearing in logs, and keeps local production runs free of `/_vercel/insights/script.js` 404 console errors.

---

## 3. Success Metrics & Guardrails

| Dimension | Metric | Guardrail / Observed Baseline |
| :--- | :--- | :--- |
| Activation / TTV | First 2-step audit without signup | Under 30s via Try Sample SaaS Page or URL |
| Pipeline Reliability | Zod schema compliance & eval pass rate | `3/3` live cases passed; `0` schema failures |
| Unit Economics | Cost per 2-step audit | `$0.00035` (`fast`) to `$0.00173` (`accurate`) |
| Security / SSRF | Internal network & localhost blocking | 100% blocked with `400 SSRF_BLOCKED` |
| Observability | Log privacy & crash recovery | Zero raw copy/secrets logged; route/global Error Boundaries |

---

## 4. Out of Scope / Next Milestones

- Visual screenshot layout audit using headless browser rendering.
- Recurring weekly diff audits triggered on a cron schedule.
- Multi-user Supabase Auth and persistent team workspaces if expanding beyond single-workspace demo deployment.
