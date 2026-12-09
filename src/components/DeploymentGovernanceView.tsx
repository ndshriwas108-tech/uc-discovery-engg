import { Cloud, Lock, ShieldCheck, Terminal } from 'lucide-react';
import type { ServerHealthResponse } from '../shared/types.ts';

interface DeploymentGovernanceViewProps {
  serverHealth: ServerHealthResponse | null;
}

export function DeploymentGovernanceView({
  serverHealth,
}: DeploymentGovernanceViewProps) {
  return (
    <div className="space-y-6 max-w-5xl">
      <div className="space-y-1">
        <h2 className="text-xl font-bold text-slate-900">
          Cloud Run Deployment, Security & Incognito Verification
        </h2>
        <p className="text-sm text-slate-600">
          Operational reference for running Repeat Signals with server-side
          Gemini credentials, per-instance safeguards, and container packaging.
          Security, public accessibility, and production readiness must be
          verified separately before any shared deployment.
        </p>
      </div>

      {/* Live Non-Secret Server Guardrail Readout */}
      {serverHealth && (
        <section
          aria-label="Active server guardrail configuration"
          className="rounded-lg border border-slate-200 bg-white grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
        >
          <div className="p-4 space-y-1">
            <p className="text-xs text-slate-500">Daily Call Guard</p>
            <p className="text-base font-semibold font-mono tabular-nums text-slate-900">
              {serverHealth.limits.instanceCallsToday} /{' '}
              {serverHealth.limits.perInstanceDailyCap}
            </p>
          </div>
          <div className="p-4 space-y-1">
            <p className="text-xs text-slate-500">Daily Token Guard</p>
            <p className="text-base font-semibold font-mono tabular-nums text-slate-900">
              {(serverHealth.limits.instanceTokensToday ?? 0).toLocaleString()} /{' '}
              {(serverHealth.limits.dailyTokenCap ?? 500000).toLocaleString()}
            </p>
          </div>
          <div className="p-4 space-y-1">
            <p className="text-xs text-slate-500">Quota Store</p>
            <p className="text-base font-semibold font-mono text-slate-900">
              {serverHealth.limits.quotaStoreMode || 'in_memory'}
            </p>
          </div>
          <div className="p-4 space-y-1">
            <p className="text-xs text-slate-500">Trust Proxy Hops</p>
            <p className="text-base font-semibold font-mono tabular-nums text-slate-900">
              {serverHealth.trustProxyHops ?? 0}
            </p>
          </div>
          <div className="p-4 space-y-1">
            <p className="text-xs text-slate-500">Researcher Gate</p>
            <p className="text-base font-semibold font-mono text-slate-900">
              {serverHealth.authRequired ? 'Enabled' : 'Open Local'}
            </p>
          </div>
          <div className="p-4 space-y-1">
            <p className="text-xs text-slate-500">Readiness Probe</p>
            <p className="text-base font-semibold font-mono text-slate-900">
              /api/ready
            </p>
          </div>
        </section>
      )}

      {/* Security & Privacy Architecture */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-slate-700" aria-hidden="true" />
          <h3 className="text-base font-semibold text-slate-900">
            Built-In Security, Privacy & Reliability Controls
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm text-slate-700 leading-relaxed">
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong className="text-slate-900">Server-Side Secret Only:</strong>{' '}
              <code className="font-mono text-xs">GEMINI_API_KEY</code> is read
              strictly on the Express server from environment secrets—never
              embedded in browser JavaScript,{' '}
              <code className="font-mono text-xs">/api/health</code>, or
              exported CSV/JSON files.
            </li>
            <li>
              <strong className="text-slate-900">
                Optional Analysis Endpoint Access Code &amp; IAP Fail-Closed:
              </strong>{' '}
              Set{' '}
              <code className="font-mono text-xs">RESEARCHER_ACCESS_CODE</code>{' '}
              to gate{' '}
              <code className="font-mono text-xs">POST /api/analyze</code> via
              timing-safe comparison. This optional code protects{' '}
              <strong className="text-slate-900">
                only the analysis endpoint
              </strong>
              —not the frontend UI, static assets,{' '}
              <code className="font-mono text-xs">/api/health</code>, or{' '}
              <code className="font-mono text-xs">/api/ready</code>. Setting{' '}
              <code className="font-mono text-xs">REQUIRE_IAP=true</code> fails
              closed (HTTP 503) until signed Cloud IAP JWT verification is
              implemented and tested; caller-supplied IAP identity headers are
              never trusted as proof of authentication.
            </li>
            <li>
              <strong className="text-slate-900">Model Allowlist, Retries &amp; Timeouts:</strong>{' '}
              The server rejects any model not listed in{' '}
              <code className="font-mono text-xs">ALLOWED_MODELS</code> (currently{' '}
              <code className="font-mono text-xs">
                {(
                  serverHealth?.allowedModels || ['gemini-3.5-flash-lite']
                ).join(', ')}
              </code>
              , subject to server configuration and actual account availability)
              with HTTP 400, enforces per-item timeouts (
              <code className="font-mono text-xs">GEMINI_TIMEOUT_MS</code>),
              counts application-level retries against the per-instance call
              guard, and refunds slots only for unattempted items.
            </li>
            <li>
              <strong className="text-slate-900">Untrusted Data Isolation:</strong>{' '}
              Excerpts and URLs are delimited inside{' '}
              <code className="font-mono text-xs">&lt;untrusted_feedback_item&gt;</code>{' '}
              and never executed as instructions or fetched automatically by the
              server.
            </li>
          </ul>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <strong className="text-slate-900">Zero Raw-Text Server Logging:</strong>{' '}
              Server logs record only metadata (batch count, model ID, refunded
              slots, token totals, HTTP status)—never raw excerpts, URLs, or
              credentials.
            </li>
            <li>
              <strong className="text-slate-900">
                Configurable Proxy Hops &amp; Security Headers:
              </strong>{' '}
              Express sets <code className="font-mono text-xs">trust proxy</code>{' '}
              from integer <code className="font-mono text-xs">TRUST_PROXY_HOPS</code>{' '}
              (<code className="font-mono text-xs">0</code> locally,{' '}
              <code className="font-mono text-xs">1</code> on Cloud Run) to
              prevent spoofed rate-limit headers, and attaches{' '}
              <code className="font-mono text-xs">X-Content-Type-Options</code>,{' '}
              <code className="font-mono text-xs">Referrer-Policy</code>,{' '}
              <code className="font-mono text-xs">Permissions-Policy</code>, and
              production <code className="font-mono text-xs">Content-Security-Policy</code>.
            </li>
            <li>
              <strong className="text-slate-900">
                Reduced-Detail Default Exports &amp; Heuristic PII Checks:
              </strong>{' '}
              Default results exports omit raw excerpts, URLs, AI evidence
              spans, reviewer IDs, and reviewer notes unless full detail is
              explicitly selected, though reduced-detail exports are not
              guaranteed to be de-identified. Client-side heuristic PII checks
              only match common patterns and do not catch all personal
              information.
            </li>
            <li>
              <strong className="text-slate-900">OWASP CSV Formula Escaping:</strong>{' '}
              Exported CSV cells neutralize leading formula triggers (
              <code className="font-mono text-xs">=, +, -, @, tab, CR</code>) so
              spreadsheets cannot execute injected formulas.
            </li>
          </ul>
        </div>
      </section>

      {/* Cloud Run Deployment Steps */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Cloud className="w-4 h-4 text-slate-700" aria-hidden="true" />
          <h3 className="text-base font-semibold text-slate-900">
            Google Cloud Run Deployment Instructions
          </h3>
        </div>

        <div className="space-y-4 text-sm text-slate-700">
          <div className="space-y-2">
            <p className="font-semibold text-slate-900">
              1. Store Secrets in Secret Manager (Never in Source Code)
            </p>
            <pre className="rounded-md bg-slate-900 text-slate-100 p-4 text-xs font-mono overflow-x-auto leading-relaxed">
{`printf '%s' "YOUR_GEMINI_API_KEY" | \\
  gcloud secrets create gemini-api-key --data-file=-

# Optional: shared researcher gate secret
printf '%s' "YOUR_RESEARCHER_ACCESS_CODE" | \\
  gcloud secrets create researcher-access-code --data-file=-

# Grant the Cloud Run runtime service account roles/secretmanager.secretAccessor
# on these secrets before deploying.`}
            </pre>
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-slate-900">
              2. Configure Project Quotas in Google Cloud Console
            </p>
            <p className="text-slate-600 leading-relaxed">
              Local call and token limits in this server are{' '}
              <strong className="text-slate-900">
                per-instance safeguards only—not global limits or guaranteed
                spending caps
              </strong>
              . In{' '}
              <strong>
                Google Cloud Console → APIs &amp; Services → Generative Language
                API → Quotas
              </strong>
              , configure project-level requests-per-minute and requests-per-day
              limits alongside Billing Budget alerts.
            </p>
          </div>

          <div className="space-y-2">
            <p className="font-semibold text-slate-900">
              3. Example Cloud Run Deployment Using Included Dockerfile (Verify
              Separately)
            </p>
            <p className="text-xs text-slate-500">
              A multi-stage <code className="font-mono">Dockerfile</code> (Node
              22, non-root <code className="font-mono">node</code> user,{' '}
              <code className="font-mono">TRUST_PROXY_HOPS=1</code>) is included
              in this repository; build and verify the container separately
              before production use. Keep{' '}
              <code className="font-mono">--max-instances 1</code> if relying on
              the default in-memory <code className="font-mono">QuotaStore</code>.
            </p>
            <pre className="rounded-md bg-slate-900 text-slate-100 p-4 text-xs font-mono overflow-x-auto leading-relaxed">
{`gcloud run deploy repeat-signals \\
  --source . \\
  --region us-central1 \\
  --no-allow-unauthenticated \\
  --set-secrets GEMINI_API_KEY=gemini-api-key:latest \\
  --set-env-vars ALLOWED_MODELS=gemini-3.5-flash-lite,GEMINI_MODEL=gemini-3.5-flash-lite,MAX_INSTANCE_CALLS_PER_DAY=200,MAX_INSTANCE_TOKENS_PER_DAY=500000,RATE_LIMIT_MAX_REQUESTS=20,TRUST_PROXY_HOPS=1 \\
  --max-instances 1 \\
  --memory 512Mi`}
            </pre>
            <p className="text-xs text-slate-500 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                Mounting <code className="font-mono">RESEARCHER_ACCESS_CODE</code>{' '}
                protects only <code className="font-mono">POST /api/analyze</code>,
                not the entire app. Do not set{' '}
                <code className="font-mono">REQUIRE_IAP=true</code> until signed
                Cloud IAP JWT verification is implemented and tested (it fails
                closed). Never expose private interview notes or customer records
                on a public URL.
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* Incognito Verification Checklist */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-slate-700" aria-hidden="true" />
          <h3 className="text-base font-semibold text-slate-900">
            Incognito Browser Acceptance & Public Access Verification
          </h3>
        </div>
        <ol className="list-decimal pl-5 space-y-2.5 text-sm text-slate-700 leading-relaxed">
          <li>
            Open a fresh <strong>Incognito / Private browser window</strong>{' '}
            (signed out of Google) and visit your Cloud Run URL. Verify{' '}
            <code className="font-mono text-xs">/api/ready</code> returns HTTP
            200 and the Methods Walkthrough loads with the independence
            statement.
          </li>
          <li>
            Navigate to <strong>Corpus & Analysis</strong>, confirm the{' '}
            <code className="font-mono text-xs">SYNTHETIC DEMO ACTIVE</code>{' '}
            banner and 3 synthetic items (
            <code className="font-mono text-xs">SYNTH-DEMO-01..03</code>).
          </li>
          <li>
            Verify CSV Column Mapper dry-run diagnostics, PII heuristic warning,
            and redacted-by-default export modal before sending real requests.
          </li>
          <li>
            Open Browser DevTools → Network & Sources and confirm{' '}
            <code className="font-mono text-xs">GEMINI_API_KEY</code> never
            appears in client bundles,{' '}
            <code className="font-mono text-xs">/api/health</code>, or exported
            CSV/JSON files.
          </li>
          <li>
            Record a human confirmation and override, verify the original AI
            output remains visible side-by-side, inspect the in-app Correction
            Log drawer, and confirm local draft persistence across reload.
          </li>
          <li>
            Open <strong>Gold-Set Evaluation</strong>, load the explicitly
            synthetic disagreement example, and confirm dataset lock checksums,
            field-level denominators, Cohen&apos;s kappa small-sample warnings,
            and confusion matrices display cleanly.
          </li>
        </ol>
      </section>
    </div>
  );
}
