import fs from 'node:fs';
import path from 'node:path';
import { SAMPLE_SAAS_PAGE, type QualityMode } from '../src/lib/audit-constants';
import {
  getGeminiKeyMode,
  runAuditPipelineWithGemini,
} from '../src/lib/gemini-pipeline';

function loadEnvLocal(): void {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    if (key && !process.env[key]) {
      process.env[key] = val;
    }
  }
}

interface GoldenAuditCase {
  id: string;
  label: string;
  qualityMode: QualityMode;
  pageContent: string;
  minExpectedIssues: number;
  minScore: number;
  maxScore: number;
}

const GOLDEN_AUDIT_CASES: GoldenAuditCase[] = [
  {
    id: 'metricspulse-weak-hero',
    label: 'Indie SaaS with vague headline & weak Submit CTA',
    qualityMode: 'fast',
    pageContent: SAMPLE_SAAS_PAGE,
    minExpectedIssues: 2,
    minScore: 20,
    maxScore: 80,
  },
  {
    id: 'devtools-clear-landing',
    label: 'Developer API monitoring tool with pricing & social proof',
    qualityMode: 'fast',
    pageContent: `PingTrace - Uptime & Latency Alerts for Next.js APIs
Headline: Catch slow API routes before your paying users churn
Subheadline: Lightweight SDK that traces Next.js API endpoints under 2ms overhead and alerts Slack in seconds.
Primary CTA: Start Monitoring Free (No Card Required)
Social Proof: Trusted by 1,240 indie SaaS teams. Average alert speed: 1.8s.
Pricing: Free up to 50k requests/mo, Pro $19/mo.`,
    minExpectedIssues: 1,
    maxScore: 98,
    minScore: 55,
  },
  {
    id: 'billing-b2b-accurate',
    label: 'B2B invoicing tool (accurate Step 2 tier)',
    qualityMode: 'accurate',
    pageContent: `InvoiceDock
Headline: Better Billing Solutions
Subheadline: We empower businesses globally with next-generation cloud invoicing tools.
Primary CTA: Learn More
Features: Automated PDF reminders, multi-currency tax support, CSV sync.`,
    minExpectedIssues: 2,
    minScore: 15,
    maxScore: 78,
  },
];

async function main(): Promise<void> {
  loadEnvLocal();
  const keyMode = getGeminiKeyMode();
  if (keyMode === 'none') {
    console.error('FAILED: GEMINI_API_KEY is missing in .env.local.');
    process.exitCode = 1;
    return;
  }

  console.log(
    `Running PageAudit AI 2-Step Prompt Eval (${GOLDEN_AUDIT_CASES.length} cases, key mode: ${keyMode})\n`,
  );

  let passed = 0;
  let totalTokens = 0;
  let totalCostUsd = 0;
  let totalLatencyMs = 0;

  for (const item of GOLDEN_AUDIT_CASES) {
    try {
      const result = await runAuditPipelineWithGemini({
        pageContent: item.pageContent,
        qualityMode: item.qualityMode,
      });

      const scoreOk =
        result.audit.overallScore >= item.minScore &&
        result.audit.overallScore <= item.maxScore;
      const issuesOk = result.audit.issues.length >= item.minExpectedIssues;
      const rewritesOk = result.audit.heroRewrites.length >= 2;
      const twoStepsOk = result.telemetry.steps.length === 2;
      const casePassed = scoreOk && issuesOk && rewritesOk && twoStepsOk;

      if (casePassed) passed += 1;
      totalTokens += result.telemetry.totalTokens;
      totalCostUsd += result.telemetry.totalCostUsd;
      totalLatencyMs += result.telemetry.totalLatencyMs;

      const stepModels = result.telemetry.steps
        .map((s) => `${s.step}:${s.model}${s.fallbackUsed ? '(fallback)' : ''}`)
        .join(' -> ');

      console.log(
        `[${casePassed ? 'PASS' : 'FAIL'}] ${item.id} (${item.label}) | score=${result.audit.overallScore}/100 | ` +
          `issues=${result.audit.issues.length} | rewrites=${result.audit.heroRewrites.length} | ` +
          `${stepModels} | ${result.telemetry.totalLatencyMs}ms | tokens=${result.telemetry.totalTokens} | ` +
          `cost=$${result.telemetry.totalCostUsd.toFixed(6)}`,
      );
    } catch (error) {
      console.error(`[ERROR] ${item.id}: ${(error as Error).message}`);
      process.exitCode = 1;
    }
  }

  console.log('\n--- PageAudit Eval Scorecard ---');
  console.log(`Cases passed : ${passed}/${GOLDEN_AUDIT_CASES.length}`);
  console.log(`Avg latency  : ${Math.round(totalLatencyMs / GOLDEN_AUDIT_CASES.length)} ms`);
  console.log(`Total tokens : ${totalTokens}`);
  console.log(`Total cost   : $${totalCostUsd.toFixed(6)}`);

  if (passed < 2) {
    process.exitCode = 1;
  }
}

void main();
