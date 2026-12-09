import { ArrowRight, BookOpen, ShieldAlert, Scale, FileJson } from 'lucide-react';
import { SCHEMA_DOCUMENTATION } from '../shared/schema.ts';
import type { ServerHealthResponse } from '../shared/types.ts';

interface MethodsWalkthroughViewProps {
  serverHealth: ServerHealthResponse | null;
  hasSyntheticItems: boolean;
  onGoToCorpus: () => void;
  onGoToEvaluation: () => void;
}

export function MethodsWalkthroughView({
  serverHealth,
  hasSyntheticItems,
  onGoToCorpus,
  onGoToEvaluation,
}: MethodsWalkthroughViewProps) {
  return (
    <div className="space-y-8 max-w-5xl">
      {/* Header summary */}
      <section className="space-y-3">
        <p className="text-sm font-medium text-slate-500">
          Exploratory Research Workbench · Independent of Urban Company
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Repeat Signals — Public Feedback Discovery Engine
        </h1>
        <p className="text-base text-slate-600 max-w-3xl leading-relaxed">
          An exploratory research tool for studying home-service repeat behaviour from
          permitted public feedback excerpts. Independent of Urban Company with no
          official affiliation and no private customer or account data access.
        </p>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={onGoToCorpus}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <span>Open Corpus & Analysis</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onGoToEvaluation}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <span>Open Gold-Set Evaluation</span>
          </button>
        </div>
      </section>

      {/* Provenance & Governance Notices */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-violet-200 bg-violet-50/70 p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-violet-950">
            <BookOpen className="w-4 h-4 text-violet-700 shrink-0" aria-hidden="true" />
            <span>
              {hasSyntheticItems
                ? 'Active Mode: Synthetic Demo (3 Invented Examples)'
                : 'Active Mode: Permitted Public Corpus'}
            </span>
          </div>
          <p className="text-sm text-violet-900/90 leading-relaxed">
            The workspace starts with 3 clearly labelled synthetic, de-identified
            scenarios so a mentor can test live Gemini extraction immediately. Synthetic
            entries are never real research and are strictly excluded from exploratory
            comparisons.
          </p>
        </div>

        <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
            <span>Privacy, API Cost &amp; Browser-Local Draft Notice</span>
          </div>
          <p className="text-sm text-amber-900/90 leading-relaxed">
            Do not enter personal identifiers or private interview notes. Excerpts are
            sent server-side to Google Gemini only after you confirm usage, which may
            incur API charges (and under free-tier terms, submitted data may be used
            by Google to improve products). Work auto-saves locally in browser
            IndexedDB; export snapshots or wipe local drafts from the Corpus view.
          </p>
        </div>
      </div>

      {/* Four-step walkthrough + Methodological limits */}
      <section className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-200">
        <div className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">
              One-Screen Research Workflow
            </h2>
            <ol className="space-y-3 text-sm text-slate-700 list-decimal pl-5 leading-relaxed">
              <li>
                <strong className="text-slate-900">Inspect or Replace Intake:</strong>{' '}
                Start with the 3 synthetic demo items, or replace them via manual entry
                or CSV upload of permitted public excerpts (ID, source family, public
                URL, excerpt, publication date, access date, category, and city if known).
              </li>
              <li>
                <strong className="text-slate-900">Per-Item Gemini Classification:</strong>{' '}
                Each post is classified independently server-side into a 14-field JSON
                record. Output shape, record IDs, controlled labels, and exact substring
                matching of <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">evidence_span</code>{' '}
                are validated without silent repair.
              </li>
              <li>
                <strong className="text-slate-900">Human Review & Audit Trail:</strong>{' '}
                Reviewers can inspect source-linked evidence spans, override any field
                while retaining the original AI output, and export both Results and a
                timestamped Correction Log (CSV/JSON).
              </li>
              <li>
                <strong className="text-slate-900">Separate Gold-Set Evaluation:</strong>{' '}
                Import independent human-labelled gold-set CSVs and frozen AI outputs to
                inspect field-level agreement with explicit denominators and row-level
                disagreements.
              </li>
            </ol>
          </div>

          <div className="space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">
              Methodological Guardrails & Limitations
            </h2>
            <ul className="space-y-3 text-sm text-slate-700 list-disc pl-5 leading-relaxed">
              <li>
                <strong className="text-slate-900">Manual Public Intake Only:</strong>{' '}
                Use permitted public sources only. Never scrape logged-in Urban Company
                pages or apps, and never perform account actions. Links are never fetched
                automatically.
              </li>
              <li>
                <strong className="text-slate-900">Selection Bias & Missing Silent Users:</strong>{' '}
                Public feedback is self-selected; silent satisfied users and silent
                non-returners are missing. Never portray corpus counts, the gold set, or
                synthetic items as representative population statistics or 90-day repeat
                rates.
              </li>
              <li>
                <strong className="text-slate-900">No Cross-Post Inference:</strong> Do
                not infer causality, household identity, or individual histories across
                separate posts. Company statements and synthetic scenarios are not
                customer interviews.
              </li>
              <li>
                <strong className="text-slate-900">Attribution & Minimization:</strong>{' '}
                Preserve public source attribution without publishing reviewer identifiers
                or unnecessary personal data.
              </li>
            </ul>
          </div>
        </div>

        {/* Strict 90-day rules */}
        <div className="p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-900">
              Strict 90-Day Qualifying Completion Rules
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-medium">
                  <th className="py-2.5 pr-4 w-44">Allowed Value</th>
                  <th className="py-2.5 pr-4">Required Evidence Standard</th>
                  <th className="py-2.5">What Does Not Qualify</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                <tr>
                  <td className="py-3 pr-4 font-mono text-xs font-semibold text-emerald-800">
                    yes
                  </td>
                  <td className="py-3 pr-4">
                    Explicit completed eligible anchor service AND a separate qualifying
                    later completion within 90 days following that anchor.
                  </td>
                  <td className="py-3 text-slate-600">
                    Free rework/warranty touch-ups, cancelled bookings, booking attempts,
                    or missing dates.
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-mono text-xs font-semibold text-red-800">
                    no
                  </td>
                  <td className="py-3 pr-4">
                    Explicit evidence ruling out ANY qualifying completion throughout the
                    entire 90-day window.
                  </td>
                  <td className="py-3 text-slate-600">
                    Complaints, stated intentions (&ldquo;will never book again&rdquo;), or
                    using a rival once without ruling out the full 90 days.
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-mono text-xs font-semibold text-slate-800">
                    not_established (default)
                  </td>
                  <td className="py-3 pr-4">
                    Default whenever timing is unknown, window is incomplete, or evidence
                    is ambiguous.
                  </td>
                  <td className="py-3 text-slate-600">
                    Never upgrade to yes/no by guessing household history across posts.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Runtime configuration summary */}
        <div className="px-6 py-4 bg-slate-50/70 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600">
          <span>
            Server Gemini Credentials:{' '}
            <strong className="text-slate-900">
              {serverHealth
                ? serverHealth.geminiConfigured
                  ? 'Configured server-side'
                  : 'Not configured (inspection still works)'
                : 'Checking...'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span>
            Allowlisted Models:{' '}
            <code className="font-mono text-slate-900">
              {(
                serverHealth?.allowedModels || ['gemini-3.5-flash-lite']
              ).join(', ')}
            </code>
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="tabular-nums">
            Per-Instance Call Safeguard (not a global cap):{' '}
            <strong className="font-mono text-slate-900">
              {serverHealth?.limits
                ? `${serverHealth.limits.instanceCallsToday} / ${serverHealth.limits.perInstanceDailyCap}`
                : '—'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="tabular-nums">
            Per-Request Limits: <strong className="text-slate-900">20</strong>{' '}
            items, <strong className="text-slate-900">2,500</strong> chars/excerpt
          </span>
        </div>
      </section>

      {/* Documented 14-field JSON Schema */}
      <details className="rounded-lg border border-slate-200 bg-white">
        <summary className="px-6 py-4 cursor-pointer flex items-center justify-between text-sm font-semibold text-slate-900 select-none">
          <span className="inline-flex items-center gap-2">
            <FileJson className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <span>Documented 14-Field Classification JSON Schema</span>
          </span>
          <span className="text-xs font-normal text-slate-500">Expand reference</span>
        </summary>
        <div className="px-6 pb-6 border-t border-slate-100 overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse mt-3">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-xs font-medium">
                <th className="py-2 pr-4">Field Key</th>
                <th className="py-2 pr-4">Type / Domain</th>
                <th className="py-2">Validation & Grounding Rule</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {SCHEMA_DOCUMENTATION.map((row) => (
                <tr key={row.field}>
                  <td className="py-2.5 pr-4 font-mono text-xs text-slate-900 whitespace-nowrap">
                    {row.field}
                  </td>
                  <td className="py-2.5 pr-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                    {row.type}
                  </td>
                  <td className="py-2.5 text-xs sm:text-sm">{row.rule}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
