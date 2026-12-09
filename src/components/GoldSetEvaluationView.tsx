import { useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Download,
  FlaskConical,
  GitCompare,
  Lock,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AnalysisRun,
  FrozenEvaluationDataset,
} from '../shared/types.ts';
import type {
  ConfusionMatrixData,
  GoldSetAgreementSummary,
  RunDeltaRow,
} from '../utils/analytics.ts';
import { MAX_CSV_BYTES, downloadFile, toCsv } from '../utils/csv.ts';

interface GoldSetEvaluationViewProps {
  humanDataset: FrozenEvaluationDataset | null;
  aiDataset: FrozenEvaluationDataset | null;
  compareAiDataset: FrozenEvaluationDataset | null;
  evalNotice: string;
  summary: GoldSetAgreementSummary;
  dualRunComparison: RunDeltaRow[] | null;
  analysisRuns: AnalysisRun[];
  onOpenEvalCsvMapper: (
    target: 'human' | 'ai' | 'compare_ai',
    fileName: string,
    csvText: string
  ) => void;
  onFreezeRunForEval: (runId: string, target: 'ai' | 'compare_ai') => void;
  onLoadSyntheticDisagreement: () => void;
  onClearEvaluation: () => void;
  onClearCompareRun: () => void;
}

function ConfusionMatrixTable({ data }: { data: ConfusionMatrixData }) {
  if (data.labels.length === 0) {
    return (
      <p className="text-xs text-slate-500">
        No comparable rows for {data.field} yet.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-xs font-semibold font-mono text-slate-800">
          {data.field} (Human rows × Frozen AI columns)
        </h4>
        <span className="text-xs font-mono text-slate-500 tabular-nums">
          n = {data.totalComparable}
        </span>
      </div>
      <div className="overflow-x-auto border border-slate-200 rounded-md">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-mono">
              <th className="py-2 px-3 border-r border-slate-200">
                Human \ AI
              </th>
              {data.labels.map((col) => (
                <th key={col} className="py-2 px-3 text-right whitespace-nowrap">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono">
            {data.labels.map((rowLabel) => (
              <tr key={rowLabel}>
                <th className="py-2 px-3 font-semibold text-slate-800 bg-slate-50/50 border-r border-slate-200 whitespace-nowrap">
                  {rowLabel}
                </th>
                {data.labels.map((colLabel) => {
                  const count = data.matrix[rowLabel]?.[colLabel] || 0;
                  const isDiag = rowLabel === colLabel;
                  return (
                    <td
                      key={colLabel}
                      className={`py-2 px-3 text-right tabular-nums ${
                        count > 0
                          ? isDiag
                            ? 'bg-emerald-50 text-emerald-900 font-semibold'
                            : 'bg-red-50 text-red-900 font-semibold'
                          : 'text-slate-400'
                      }`}
                    >
                      {count}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function GoldSetEvaluationView({
  humanDataset,
  aiDataset,
  compareAiDataset,
  evalNotice,
  summary,
  dualRunComparison,
  analysisRuns,
  onOpenEvalCsvMapper,
  onFreezeRunForEval,
  onLoadSyntheticDisagreement,
  onClearEvaluation,
  onClearCompareRun,
}: GoldSetEvaluationViewProps) {
  const [selectedFreezeRunId, setSelectedFreezeRunId] = useState<string>('');
  const [showMatrices, setShowMatrices] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const availableRuns = analysisRuns.filter((run) =>
    Object.values(run.results_by_id).some((r) => Boolean(r.ai_output))
  );
  const effectiveRunId =
    selectedFreezeRunId &&
    availableRuns.some((r) => r.run_id === selectedFreezeRunId)
      ? selectedFreezeRunId
      : availableRuns[availableRuns.length - 1]?.run_id || '';

  const isSyntheticExample =
    humanDataset?.provenance === 'explicitly_synthetic_example' ||
    aiDataset?.provenance === 'explicitly_synthetic_example';

  async function handleFile(
    target: 'human' | 'ai' | 'compare_ai',
    e: ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_CSV_BYTES) {
      setUploadError(
        `Evaluation CSV exceeds the ${Math.round(
          MAX_CSV_BYTES / (1024 * 1024)
        )} MB browser safety ceiling.`
      );
      e.target.value = '';
      return;
    }
    setUploadError('');
    const text = await file.text();
    onOpenEvalCsvMapper(target, file.name, text);
    e.target.value = '';
  }

  function handleExportEvaluationReport(format: 'csv' | 'json') {
    if (format === 'json') {
      downloadFile(
        'repeat-signals-evaluation-report.json',
        JSON.stringify(
          {
            exported_at: new Date().toISOString(),
            disclaimer:
              'Field-level gold-set agreement report (zero raw excerpts). No single overall accuracy headline claimed.',
            human_dataset: humanDataset
              ? {
                  dataset_id: humanDataset.dataset_id,
                  label: humanDataset.label,
                  provenance: humanDataset.provenance,
                  checksum: humanDataset.checksum,
                  loaded_at: humanDataset.loaded_at,
                  row_count: humanDataset.rows.length,
                }
              : null,
            ai_dataset: aiDataset
              ? {
                  dataset_id: aiDataset.dataset_id,
                  label: aiDataset.label,
                  provenance: aiDataset.provenance,
                  checksum: aiDataset.checksum,
                  loaded_at: aiDataset.loaded_at,
                  row_count: aiDataset.rows.length,
                }
              : null,
            summary,
            dual_run_comparison: dualRunComparison,
          },
          null,
          2
        ),
        'application/json'
      );
      return;
    }

    const rows = summary.fieldStats.map((stat) => ({
      field: stat.field,
      agreed: stat.agreed,
      comparable: stat.comparable,
      missing_input: stat.missingInput,
      exact_agreement: stat.rateLabel,
      cohens_kappa: stat.kappaLabel,
      small_sample_warning: stat.smallSampleWarning ? 'yes' : 'no',
      human_dataset_id: humanDataset?.dataset_id || '',
      ai_dataset_id: aiDataset?.dataset_id || '',
    }));

    downloadFile(
      'repeat-signals-evaluation-report.csv',
      toCsv(
        [
          'field',
          'agreed',
          'comparable',
          'missing_input',
          'exact_agreement',
          'cohens_kappa',
          'small_sample_warning',
          'human_dataset_id',
          'ai_dataset_id',
        ],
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
            Gold-Set Evaluation (Immutable Locked Datasets)
          </h2>
          <p className="text-sm text-slate-600">
            Compare an independent locked human gold-set CSV against frozen AI
            outputs with field-level denominators, Cohen&apos;s kappa, confusion
            matrices, dual-run comparisons, and row-level disagreements.
          </p>
        </div>

        {(summary.humanCount > 0 || summary.aiCount > 0) && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleExportEvaluationReport('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Report CSV</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportEvaluationReport('json')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Report JSON</span>
            </button>
          </div>
        )}
      </div>

      {/* Methodological Guardrails */}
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
            Evaluation Scope & Aggregation Guardrails
          </p>
          <p className="text-amber-900/90 leading-relaxed">
            Agreement is reported per field using exact shared denominators (
            <code className="font-mono text-xs">agreed / comparable</code>) and
            Cohen&apos;s kappa (flagged when <code className="font-mono text-xs">n &lt; 30</code>).
            No single &ldquo;overall accuracy&rdquo; headline is claimed. Blank
            cells are unlabelled and excluded from that field&apos;s
            denominator; explicit &ldquo;none&rdquo; and &ldquo;not_stated&rdquo;
            are valid labels. Frozen human and AI datasets are locked by
            checksum and never modified during evaluation.
          </p>
        </div>
      </div>

      {/* Explicit Synthetic Fixture Warning */}
      {isSyntheticExample && (
        <div
          role="status"
          className="rounded-lg border border-violet-300 bg-violet-50 px-5 py-3.5 text-sm text-violet-950"
        >
          <strong className="font-semibold">
            EXPLICITLY SYNTHETIC DISAGREEMENT EXAMPLE:
          </strong>{' '}
          The loaded human and AI rows are invented demonstration fixtures
          created to show how disagreements, Cohen&apos;s kappa, and
          missing-input denominators render. Never claim synthetic labels are
          human-labelled research.
        </div>
      )}

      {/* Upload & Freeze Controls */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-5">
        {uploadError && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800"
          >
            {uploadError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="gold-human-csv"
              className="block text-xs font-semibold text-slate-700"
            >
              1. Independent Human Gold-Set CSV
            </label>
            <label
              htmlFor="gold-human-csv"
              className="flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium text-slate-700 bg-slate-50 border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer transition-colors"
            >
              <Upload className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <span>Map Human Labels CSV</span>
            </label>
            <input
              id="gold-human-csv"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => handleFile('human', e)}
              className="sr-only"
            />
            <p className="text-xs text-slate-500">
              Opens interactive column mapper; locks by checksum without
              mutating labels.
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="gold-ai-csv"
              className="block text-xs font-semibold text-slate-700"
            >
              2. Primary Frozen AI Outputs CSV
            </label>
            <label
              htmlFor="gold-ai-csv"
              className="flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium text-slate-700 bg-slate-50 border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer transition-colors"
            >
              <Upload className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <span>Map Frozen AI CSV</span>
            </label>
            <input
              id="gold-ai-csv"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => handleFile('ai', e)}
              className="sr-only"
            />
            <p className="text-xs text-slate-500">
              Accepts exported Results CSV or frozen AI label CSVs keyed by{' '}
              <code className="font-mono">item_id</code>.
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="gold-compare-csv"
              className="block text-xs font-semibold text-slate-700"
            >
              3. Optional Second Frozen AI Run CSV
            </label>
            <label
              htmlFor="gold-compare-csv"
              className="flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium text-slate-700 bg-slate-50 border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer transition-colors"
            >
              <GitCompare
                className="w-4 h-4 text-slate-500"
                aria-hidden="true"
              />
              <span>Map Run B for Delta</span>
            </label>
            <input
              id="gold-compare-csv"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => handleFile('compare_ai', e)}
              className="sr-only"
            />
            <p className="text-xs text-slate-500">
              Compare two prompts or models against the exact same locked human
              gold set.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onLoadSyntheticDisagreement}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <FlaskConical className="w-4 h-4" aria-hidden="true" />
            <span>Load Synthetic Disagreement Example</span>
          </button>

          {availableRuns.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select corpus AI run to freeze"
                value={effectiveRunId}
                onChange={(e) => setSelectedFreezeRunId(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                {availableRuns.map((run) => (
                  <option key={run.run_id} value={run.run_id}>
                    {run.run_id} · {run.model} · {run.prompt_version}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!effectiveRunId}
                onClick={() => onFreezeRunForEval(effectiveRunId, 'ai')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                <span>Freeze as Run A</span>
              </button>
              {aiDataset && (
                <button
                  type="button"
                  disabled={!effectiveRunId}
                  onClick={() =>
                    onFreezeRunForEval(effectiveRunId, 'compare_ai')
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer"
                >
                  <GitCompare
                    className="w-3.5 h-3.5 text-slate-500"
                    aria-hidden="true"
                  />
                  <span>Freeze as Run B</span>
                </button>
              )}
            </div>
          )}

          {(summary.humanCount > 0 || summary.aiCount > 0) && (
            <button
              type="button"
              onClick={onClearEvaluation}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <span>Clear Evaluation</span>
            </button>
          )}
        </div>

        {/* Locked Dataset Checksums */}
        {(humanDataset || aiDataset || compareAiDataset) && (
          <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-mono text-slate-700 space-y-1">
            {humanDataset && (
              <p>
                <strong className="text-slate-900">Locked Human Gold:</strong>{' '}
                {humanDataset.dataset_id} · {humanDataset.label} ·{' '}
                {humanDataset.rows.length} rows · sha-fnv:
                {humanDataset.checksum.slice(0, 12)}
              </p>
            )}
            {aiDataset && (
              <p>
                <strong className="text-slate-900">Locked AI Run A:</strong>{' '}
                {aiDataset.dataset_id} · {aiDataset.label} ·{' '}
                {aiDataset.rows.length} rows · sha-fnv:
                {aiDataset.checksum.slice(0, 12)}
              </p>
            )}
            {compareAiDataset && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p>
                  <strong className="text-slate-900">Locked AI Run B:</strong>{' '}
                  {compareAiDataset.dataset_id} · {compareAiDataset.label} ·{' '}
                  {compareAiDataset.rows.length} rows · sha-fnv:
                  {compareAiDataset.checksum.slice(0, 12)}
                </p>
                <button
                  type="button"
                  onClick={onClearCompareRun}
                  className="text-xs text-slate-600 underline hover:text-slate-900 cursor-pointer font-sans"
                >
                  Remove Run B
                </button>
              </div>
            )}
          </div>
        )}

        {evalNotice && (
          <div
            role="status"
            className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2"
          >
            {evalNotice}
          </div>
        )}
      </section>

      {summary.humanCount === 0 && summary.aiCount === 0 ? (
        <section className="rounded-lg border border-slate-200 bg-white p-8 text-center space-y-2">
          <h3 className="text-base font-semibold text-slate-900">
            No Evaluation Files Loaded
          </h3>
          <p className="text-sm text-slate-600 max-w-lg mx-auto">
            Upload independent human gold-set and frozen AI CSVs above, freeze a
            corpus AI run, or load the explicitly synthetic disagreement example
            to inspect denominators, Cohen&apos;s kappa, and confusion matrices.
          </p>
        </section>
      ) : (
        <>
          {/* Duplicate ID Safeguard */}
          {(summary.humanDuplicateIds.length > 0 ||
            summary.aiDuplicateIds.length > 0) && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
            >
              <strong className="font-semibold">
                Duplicate IDs Detected (Not Silently Overwritten):
              </strong>{' '}
              Human duplicates:{' '}
              <code className="font-mono">
                {summary.humanDuplicateIds.join(', ') || 'none'}
              </code>{' '}
              · AI duplicates:{' '}
              <code className="font-mono">
                {summary.aiDuplicateIds.join(', ') || 'none'}
              </code>
            </div>
          )}

          {/* Input Availability Metrics */}
          <section
            aria-label="Input availability summary"
            className="rounded-lg border border-slate-200 bg-white grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
          >
            <div className="p-4 space-y-1">
              <p className="text-xs text-slate-500">Unique Human Rows</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                {summary.humanCount}
              </p>
            </div>
            <div className="p-4 space-y-1">
              <p className="text-xs text-slate-500">Unique Frozen AI Rows</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                {summary.aiCount}
              </p>
            </div>
            <div className="p-4 space-y-1">
              <p className="text-xs text-slate-500">Matched Shared IDs</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-blue-800">
                {summary.sharedCount}
              </p>
            </div>
            <div className="p-4 space-y-1">
              <p className="text-xs text-slate-500">Human-Only (Unmatched)</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                {summary.humanOnlyIds.length}
              </p>
            </div>
            <div className="p-4 space-y-1">
              <p className="text-xs text-slate-500">AI-Only (Unmatched)</p>
              <p className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                {summary.aiOnlyIds.length}
              </p>
            </div>
          </section>

          {(summary.humanOnlyIds.length > 0 || summary.aiOnlyIds.length > 0) && (
            <div className="rounded-lg border border-slate-200 bg-white px-5 py-3.5 text-xs text-slate-600 space-y-1">
              <p className="font-semibold text-slate-800">
                Input-Availability Limitations (Excluded from Shared Agreement
                Denominators)
              </p>
              <p>
                Human-only IDs:{' '}
                <code className="font-mono text-slate-900">
                  {summary.humanOnlyIds.join(', ') || 'none'}
                </code>{' '}
                · AI-only IDs:{' '}
                <code className="font-mono text-slate-900">
                  {summary.aiOnlyIds.join(', ') || 'none'}
                </code>
              </p>
            </div>
          )}

          {/* Field-level agreement + Cohen's Kappa table */}
          <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                Field-Level Exact Agreement & Cohen&apos;s Kappa
              </h3>
              <span className="text-xs text-slate-500">
                κ marked &ldquo;small n&rdquo; when comparable items &lt; 30
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-5">Classification Field</th>
                    <th className="py-2.5 px-4 text-right">
                      Exact Agreement (Agreed / Comparable)
                    </th>
                    <th className="py-2.5 px-4 text-right">Cohen&apos;s κ</th>
                    <th className="py-2.5 px-5 text-right">
                      Missing Inputs in Shared IDs
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800">
                  {summary.fieldStats.map((stat) => (
                    <tr key={stat.field}>
                      <td className="py-3 px-5 font-mono text-xs font-medium text-slate-900">
                        {stat.field}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        {stat.rateLabel}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {stat.kappaLabel}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums text-slate-500">
                        {stat.missingInput}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Dual-Run Comparison Delta Table */}
          {dualRunComparison && compareAiDataset && (
            <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h3 className="text-base font-semibold text-slate-900">
                  Dual-Run Comparison Against Locked Human Gold Set
                </h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  Run A ({aiDataset?.dataset_id}) vs Run B (
                  {compareAiDataset.dataset_id})
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-5">Field</th>
                      <th className="py-2.5 px-4 text-right">Run A Rate (κ)</th>
                      <th className="py-2.5 px-4 text-right">Run B Rate (κ)</th>
                      <th className="py-2.5 px-5 text-right">
                        Δ Agreed (B − A)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-800 font-mono text-xs">
                    {dualRunComparison.map((row) => (
                      <tr key={row.field}>
                        <td className="py-3 px-5 font-medium text-slate-900">
                          {row.field}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {row.runARate} · κ {row.runAKappa}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {row.runBRate} · κ {row.runBKappa}
                        </td>
                        <td
                          className={`py-3 px-5 text-right font-semibold tabular-nums ${
                            row.deltaAgreed > 0
                              ? 'text-emerald-800'
                              : row.deltaAgreed < 0
                                ? 'text-red-800'
                                : 'text-slate-500'
                          }`}
                        >
                          {row.deltaAgreed > 0
                            ? `+${row.deltaAgreed}`
                            : row.deltaAgreed}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Collapsible Confusion Matrices */}
          <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <button
              type="button"
              aria-expanded={showMatrices}
              onClick={() => setShowMatrices((prev) => !prev)}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Confusion Matrices (primary_theme & status_90_day)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Inspect exact class-by-class drift between locked human labels
                  and frozen AI outputs.
                </p>
              </div>
              {showMatrices ? (
                <ChevronUp
                  className="w-4 h-4 text-slate-500 shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <ChevronDown
                  className="w-4 h-4 text-slate-500 shrink-0"
                  aria-hidden="true"
                />
              )}
            </button>

            {showMatrices && (
              <div className="px-5 pb-5 pt-2 border-t border-slate-100 space-y-5">
                <ConfusionMatrixTable
                  data={summary.confusionMatrices.primary_theme}
                />
                <ConfusionMatrixTable
                  data={summary.confusionMatrices.status_90_day}
                />
              </div>
            )}
          </section>

          {/* Row-level disagreements */}
          <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                Row-Level Disagreements
              </h3>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {summary.disagreements.length} disagreeing item
                {summary.disagreements.length === 1 ? '' : 's'} of{' '}
                {summary.sharedCount} matched
              </span>
            </div>

            {summary.disagreements.length === 0 ? (
              <div className="p-5 text-sm text-slate-500">
                No field-level disagreements among the matched shared items.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-5 w-40">Item ID</th>
                      <th className="py-2.5 px-4">
                        Disagreeing Fields (Human vs Frozen AI)
                      </th>
                      <th className="py-2.5 px-5">Gold-Set Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-800">
                    {summary.disagreements.map((row) => (
                      <tr key={row.item_id}>
                        <td className="py-3 px-5 font-mono text-xs font-semibold text-slate-900 align-top">
                          {row.item_id}
                        </td>
                        <td className="py-3 px-4 align-top space-y-1">
                          {row.diffs.map((d) => (
                            <div
                              key={d.field}
                              className="text-xs leading-relaxed"
                            >
                              <span className="font-mono font-semibold text-slate-900">
                                {d.field}:
                              </span>{' '}
                              <span className="text-emerald-800 font-medium">
                                Human=&ldquo;{d.human}&rdquo;
                              </span>{' '}
                              <span className="text-slate-400">vs</span>{' '}
                              <span className="text-red-800 font-medium">
                                AI=&ldquo;{d.ai}&rdquo;
                              </span>
                            </div>
                          ))}
                        </td>
                        <td className="py-3 px-5 text-xs text-slate-600 align-top">
                          {row.notes || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
