# PageAudit AI - Product Mini-Spec

**One-liner:** Audit any SaaS landing page in seconds via a 2-step AI pipeline and ship structured conversion fixes straight to n8n or any JSON webhook.

---

## 1. Problem Statement
Indie SaaS founders ship landing pages quickly, yet struggle to spot unclear positioning, weak calls to action, and missing proof before running paid campaigns or founder outreach. Hiring CRO consultants is slow and expensive, while pasting raw copy into generic chat prompts produces unstructured advice that cannot trigger downstream workflows.

## 2. Target Users
- Indie SaaS founders launching English-language web or AI software products
- Technical product builders connecting conversion audits into n8n or JSON webhook workflows

## 3. Core User Flow (Under 30 Seconds)
1. **Input:** Paste a public landing page URL, paste raw page copy, or click **Try Sample SaaS Page** (zero-friction Try-First path, plus Local Demo Mode).
2. **Safe Fetch + 2-Step AI Pipeline (`POST /api/audit`):**
   - **SSRF Guard + Extractor:** Safely fetches public HTML (blocking `localhost` and private IP ranges), extracts clean copy, headings, and CTAs.
   - **Step 1 (Page Structure Extractor, `gemini-3.5-flash-lite`):** Produces structured JSON (`headline`, `subheadline`, `targetAudience`, `primaryCta`, `valueProps`, `trustSignals`).
   - **Step 2 (Conversion Auditor & Rewriter, `auto` / `fast` / `accurate`):** Scores 4 conversion pillars (`0-100`: `clarity`, `valueProp`, `ctaStrength`, `trustProof`), identifies prioritized issues with verbatim evidence quotes, and writes 2 Hero Rewrite options.
3. **Automation & Export:** Dispatch a structured JSON payload to n8n or any webhook (`POST /api/webhooks/dispatch`), copy a clean Markdown audit report, or save runs to Audit History.

---

## 4. Scope Separation

### MVP Scope (Build Now)
- Public URL fetch with strict SSRF guard, raw page copy paste, 1-click Sample SaaS Page, and Local Demo Mode
- 2-step Gemini AI pipeline with strict Zod validation, per-step token/cost telemetry, and automatic `accurate` -> `fast` retry fallback
- Generic JSON Webhook dispatcher ready for n8n (`X-PageAudit-Event`, optional `X-PageAudit-Secret`, SSRF guard, delivery latency/status log)
- Copy Markdown report export and audit history storage via Repository Pattern (`data/audits.json` MVP store)
- Rate limiting, PII/secret log scrubbing, error boundaries, unit tests, and Golden Prompt Eval Suite

### Out of Scope / Later (Not Now)
- Headless browser screenshot analysis of rendered layouts
- Recurring cron schedules for weekly page monitoring
- Multi-page site-wide crawling beyond a single landing page URL

---

## 5. Success Metrics & Guardrails
1. **Speed to Value:** First-time visitors complete a 2-step landing page audit in under 30 seconds without creating an account.
2. **Output Reliability:** 100% of Step 1 and Step 2 outputs pass Zod validation (`npm run eval:ai >= 80%`).
3. **Network Safety:** 100% of `localhost` and private/metadata IP targets are rejected before outbound HTTP calls (`SSRF_BLOCKED`).
