import { AlertTriangle, Download } from 'lucide-react';
import { ALLOWED_90_DAY_STATUS, THEME_LABELS } from '../shared/schema.ts';
import type { AnalysisRun } from '../shared/types.ts';
import type {
  DimensionBreakdown,
  ExploratoryComparisonSummary,
} from '../utils/analytics.ts';
import { downloadFile, toCsv } from '../utils/csv.ts';

interface ExploratoryComparisonsViewProps {
  summary: ExploratoryComparisonSummary;
  activeRun: AnalysisRun | null;
  onGoToCorpus: () => void;
}

function DimensionTable({
  title,
  breakdown,
  denominator,
}: {
  title: string;
  breakdown: DimensionBreakdown;
  denominator: number;
}) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500 tabular-nums">
          Missing / not_stated excluded from grouping:{' '}
          <strong className="font-mono text-slate-800">
            {breakdown.missingCount} / {denominator}
          </strong>
        </p>
      </div>

      {breakdown.rows.length === 0 ? (
        <div className="p-5 text-sm text-slate-500">
          No items with an explicitly stated value for this dimension yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-5">Explicitly Stated Group</th>
                <th className="py-2.5 px-4 text-right w-32">Observed n</th>
                <th className="py-2.5 px-5">Primary Theme Counts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {breakdown.rows.map((row) => (
                <tr key={row.group}>
                  <td className="py-3 px-5 font-medium text-slate-900">
                    {row.group}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                    {row.n}
                  </td>
                  <td className="py-3 px-5 text-xs sm:text-sm text-slate-700">
                    {Object.entries(row.themes)
                      .sort((a, b) => b[1] - a[1])
                      .map(
                        ([theme, count]) =>
                          `${THEME_LABELS[theme] || theme} (${count})`
                      )
                      .join(' · ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function ExploratoryComparisonsView({
  summary,
  activeRun,
  onGoToCorpus,
}: ExploratoryComparisonsViewProps) {
  function handleExportSummary(format: 'csv' | 'json') {
    const disclaimer =
      'Exploratory aggregate counts from imported public excerpts only (zero raw excerpts or URLs). Independent of Urban Company; not population statistics or 90-day repeat rates.';

    if (format === 'json') {
      downloadFile(
        'repeat-signals-exploratory-summary.json',
        JSON.stringify(
          {
            exported_at: new Date().toISOString(),
            disclaimer,
            active_run: activeRun
              ? {
                  run_id: activeRun.run_id,
                  model: activeRun.model,
                  prompt_version: activeRun.prompt_version,
                }
              : null,
            summary,
          },
          null,
          2
        ),
        'application/json'
      );
      return;
    }

    const rows: Record<string, unknown>[] = [];
    for (const status of ALLOWED_90_DAY_STATUS) {
      rows.push({
        dimension: 'status_90_day',
        group: status,
        observed_n: summary.statusCounts[status] || 0,
        denominator: summary.includedCount,
        theme_breakdown: '',
      });
    }
    const pushBreakdown = (label: string, bd: DimensionBreakdown) => {
      for (const r of bd.rows) {
        rows.push({
          dimension: label,
          group: r.group,
          observed_n: r.n,
          denominator: summary.includedCount,
          theme_breakdown: Object.entries(r.themes)
            .sort((a, b) => b[1] - a[1])
            .map(([t, c]) => `${t}:${c}`)
            .join(' | '),
        });
      }
    };
    pushBreakdown('source_family', summary.bySource);
    pushBreakdown('category', summary.byCategory);
    pushBreakdown('city', summary.byCity);

    downloadFile(
      'repeat-signals-exploratory-summary.csv',
      toCsv(
        ['dimension', 'group', 'observed_n', 'denominator', 'theme_breakdown'],
        rows
      ),
      'text/csv;charset=utf-8'
    );
  }

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-slate-900">
            Exploratory Theme Comparisons (Validated Public Corpus Only)
          </h2>
          <p className="text-sm text-slate-600">
            Observed counts grouped by source family, category, and city only
            where explicitly stated. Synthetic demo entries, unreviewed
            validation-flagged outputs, and items held out for adjudication are
            strictly excluded.
          </p>
          {activeRun && (
            <p className="text-xs font-mono text-slate-500">
              Active Run: {activeRun.run_id} · Model: {activeRun.model} ·
              Prompt: {activeRun.prompt_version}
            </p>
          )}
        </div>

        {summary.includedCount > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleExportSummary('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export Summary CSV</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportSummary('json')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export Summary JSON</span>
            </button>
          </div>
        )}
      </div>

      {/* Mandatory Sampling Bias & No Population Claim Warning */}
      <div
        role="note"
        className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 flex items-start gap-3 text-sm text-amber-950"
      >
        <AlertTriangle
          className="w-4 h-4 text-amber-700 shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <div className="space-y-1">
          <p className="font-semibold">
            Sampling Bias & Interpretation Warning — Not Population or Repeat
            Rates
          </p>
          <p className="text-amber-900/90 leading-relaxed">
            Public feedback is self-selected; silent satisfied users and silent
            non-returners are missing. Observed counts below describe only the
            imported public excerpts that passed validation (or were
            human-reviewed) and must never be presented as market statistics,
            causal estimates, or 90-day repeat rates.
          </p>
        </div>
      </div>

      {/* Observed Denominators Strip */}
      <section
        aria-label="Observed corpus denominators"
        className="rounded-lg border border-slate-200 bg-white grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
      >
        {[
          ['Total Public Items', summary.totalPublicItems],
          ['Included (Validated / Reviewed)', summary.includedCount],
          ['Human Confirmed / Overridden', `${summary.humanConfirmedCount} / ${summary.humanOverriddenCount}`],
          ['Held Out (Adjudication)', summary.adjudicationPendingCount],
          ['Excluded (Flagged)', summary.flaggedUnreviewedCount],
          ['Unanalyzed / Errors', `${summary.unanalyzedCount} / ${summary.apiErrorCount}`],
          ['Excluded Synthetic', summary.excludedSyntheticCount],
        ].map(([label, val]) => (
          <div key={String(label)} className="p-4 space-y-1">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="text-xl font-semibold font-mono tabular-nums text-slate-900">
              {val}
            </p>
          </div>
        ))}
      </section>

      {summary.totalPublicItems === 0 ? (
        <section className="rounded-lg border border-slate-200 bg-white p-8 text-center space-y-3">
          <h3 className="text-base font-semibold text-slate-900">
            No Public Research Corpus Loaded
          </h3>
          <p className="text-sm text-slate-600 max-w-xl mx-auto">
            {summary.excludedSyntheticCount > 0
              ? `${summary.excludedSyntheticCount} synthetic demo item(s) are currently loaded and intentionally excluded from research comparisons. Replace the demo with permitted public excerpts and run Analyze to view observed breakdowns.`
              : 'Import a permitted public CSV or add manual excerpts in Corpus & Analysis and run Analyze to populate observed counts.'}
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={onGoToCorpus}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors cursor-pointer"
            >
              Go to Corpus & Analysis
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* 90-day observed distribution */}
          <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                90-Day Qualifying Status Distribution (Observed Included Items
                Only)
              </h3>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                Denominator: n = {summary.includedCount}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-5">90-Day Status Label</th>
                    <th className="py-2.5 px-4 text-right w-36">
                      Observed Count
                    </th>
                    <th className="py-2.5 px-5 text-right w-40">
                      Observed Denominator
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800">
                  {ALLOWED_90_DAY_STATUS.map((status) => (
                    <tr key={status}>
                      <td className="py-3 px-5 font-mono text-xs font-semibold text-slate-900">
                        {status}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {summary.statusCounts[status] || 0}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums text-slate-500">
                        {summary.includedCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Grouped Theme Comparisons */}
          <DimensionTable
            title="Primary Themes by Source Family (Explicitly Stated)"
            breakdown={summary.bySource}
            denominator={summary.includedCount}
          />
          <DimensionTable
            title="Primary Themes by Category (Explicitly Supported)"
            breakdown={summary.byCategory}
            denominator={summary.includedCount}
          />
          <DimensionTable
            title="Primary Themes by City (Explicitly Supported)"
            breakdown={summary.byCity}
            denominator={summary.includedCount}
          />
        </>
      )}
    </div>
  );
}
