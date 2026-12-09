import { useEffect, useMemo, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  FilePlus2,
  FolderDown,
  FolderUp,
  Layers,
  List,
  Play,
  RotateCcw,
  Search,
  ShieldAlert,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { SAMPLE_PUBLIC_CSV_TEMPLATE } from '../data/syntheticData.ts';
import type {
  AnalysisRun,
  CorrectionLogEntry,
  FeedbackItem,
  HumanOverrideFields,
  HumanOverrideRecord,
  IntakeManifest,
  ItemAnalysisResult,
  ProvenanceType,
  ReviewDisposition,
  ServerHealthResponse,
} from '../shared/types.ts';
import {
  MAX_CSV_BYTES,
  MAX_EXCERPT_CHARS,
  MAX_SESSION_ITEMS,
  downloadFile,
} from '../utils/csv.ts';
import { redactPiiText, scanTextForPii } from '../utils/pii.ts';
import {
  getOrphanedHistoricalReviews,
  summarizeItemHistory,
} from '../utils/reviews.ts';
import type { ReviewsByRun } from '../utils/reviews.ts';
import { CorpusItemCard } from './CorpusItemCard.tsx';

type ItemFilter =
  | 'all'
  | 'validated'
  | 'flagged'
  | 'confirmed'
  | 'overridden'
  | 'adjudication'
  | 'unanalyzed';

interface CorpusAnalysisViewProps {
  items: FeedbackItem[];
  corpusMode: ProvenanceType;
  manifests: IntakeManifest[];
  analysisRuns: AnalysisRun[];
  activeRunId: string | null;
  analysesById: Record<string, ItemAnalysisResult>;
  overridesById: Record<string, HumanOverrideRecord>;
  reviewsByRun: ReviewsByRun;
  legacyOverridesById: Record<string, HumanOverrideRecord>;
  correctionLog: CorrectionLogEntry[];
  allowedModels: string[];
  model: string;
  promptVersion: string;
  analyzing: boolean;
  batchProgress: string;
  intakeNotice: string;
  draftSavedAt: string | null;
  serverHealth: ServerHealthResponse | null;
  onSelectRun: (runId: string) => void;
  onModelChange: (model: string) => void;
  onPromptVersionChange: (version: string) => void;
  onAnalyzeItems: (target: FeedbackItem[]) => void;
  onStopBatch: () => void;
  onResetSyntheticDemo: () => void;
  onClearForPublicCorpus: () => void;
  onManualAdd: (entry: {
    id: string;
    source_family: string;
    public_url: string;
    publication_date: string;
    access_date: string;
    category: string;
    city: string;
    excerpt: string;
  }) => string | null;
  onOpenCsvMapper: (
    fileName: string,
    csvText: string,
    provenance: ProvenanceType
  ) => void;
  onSaveOverride: (
    itemId: string,
    corrected: HumanOverrideFields,
    reviewerNote: string,
    options: { disposition: ReviewDisposition; reviewerId: string }
  ) => void;
  onConfirmAi: (itemId: string) => void;
  onMaskItemPii: (itemId: string) => void;
  onDeleteItem: (itemId: string) => void;
  onExportResults: (format: 'csv' | 'json') => void;
  onOpenCorrectionLog: () => void;
  onSaveSnapshot: () => void;
  onLoadSnapshot: (rawJson: string) => void;
  onWipeLocalDraft: () => void;
}

export function CorpusAnalysisView({
  items,
  corpusMode,
  manifests,
  analysisRuns,
  activeRunId,
  analysesById,
  overridesById,
  reviewsByRun,
  legacyOverridesById,
  correctionLog,
  allowedModels,
  model,
  promptVersion,
  analyzing,
  batchProgress,
  intakeNotice,
  draftSavedAt,
  serverHealth,
  onSelectRun,
  onModelChange,
  onPromptVersionChange,
  onAnalyzeItems,
  onStopBatch,
  onResetSyntheticDemo,
  onClearForPublicCorpus,
  onManualAdd,
  onOpenCsvMapper,
  onSaveOverride,
  onConfirmAi,
  onMaskItemPii,
  onDeleteItem,
  onExportResults,
  onOpenCorrectionLog,
  onSaveSnapshot,
  onLoadSnapshot,
  onWipeLocalDraft,
}: CorpusAnalysisViewProps) {
  const [csvProvenance, setCsvProvenance] = useState<ProvenanceType | ''>('');
  const [csvError, setCsvError] = useState('');
  const [filter, setFilter] = useState<ItemFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'queue'>('list');
  const [queueIndex, setQueueIndex] = useState(0);
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualError, setManualError] = useState('');
  const [pendingBatch, setPendingBatch] = useState<{
    items: FeedbackItem[];
    label: string;
  } | null>(null);
  const [pendingDeleteItem, setPendingDeleteItem] =
    useState<FeedbackItem | null>(null);

  const [manualForm, setManualForm] = useState({
    id: '',
    source_family: '',
    public_url: '',
    publication_date: '',
    access_date: new Date().toISOString().slice(0, 10),
    category: '',
    city: '',
    excerpt: '',
  });

  const hasSyntheticItems = items.some(
    (it) => it.provenance === 'synthetic_demo'
  );

  const manualPiiScan = useMemo(
    () => scanTextForPii(manualForm.excerpt),
    [manualForm.excerpt]
  );

  const unanalyzedItems = useMemo(
    () => items.filter((it) => !analysesById[it.id]),
    [items, analysesById]
  );

  const failedOrHaltedItems = useMemo(
    () => items.filter((it) => analysesById[it.id] && !analysesById[it.id].ok),
    [items, analysesById]
  );

  const counts = useMemo(() => {
    let validated = 0;
    let flagged = 0;
    let confirmed = 0;
    let overridden = 0;
    let adjudication = 0;
    let unanalyzed = 0;

    for (const it of items) {
      const a = analysesById[it.id];
      const o = overridesById[it.id];
      if (o) {
        const disp = o.disposition || 'overridden';
        if (disp === 'confirmed_ai') confirmed += 1;
        else if (disp === 'needs_adjudication') adjudication += 1;
        else overridden += 1;
      }
      if (!a) {
        unanalyzed += 1;
      } else if (a.validation_status === 'validated') {
        validated += 1;
      } else {
        flagged += 1;
      }
    }
    return {
      total: items.length,
      validated,
      flagged,
      confirmed,
      overridden,
      adjudication,
      unanalyzed,
    };
  }, [items, analysesById, overridesById]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      const a = analysesById[it.id];
      const o = overridesById[it.id];
      const disp = o?.disposition || (o ? 'overridden' : null);

      if (filter === 'validated' && a?.validation_status !== 'validated') {
        return false;
      }
      if (
        filter === 'flagged' &&
        !(a && (a.validation_status === 'flagged_for_review' || !a.ok))
      ) {
        return false;
      }
      if (filter === 'confirmed' && disp !== 'confirmed_ai') return false;
      if (filter === 'overridden' && disp !== 'overridden') return false;
      if (filter === 'adjudication' && disp !== 'needs_adjudication') {
        return false;
      }
      if (filter === 'unanalyzed' && a) return false;

      if (!q) return true;
      return (
        it.id.toLowerCase().includes(q) ||
        it.excerpt.toLowerCase().includes(q) ||
        it.source_family.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        it.city.toLowerCase().includes(q)
      );
    });
  }, [items, analysesById, overridesById, filter, searchQuery]);

  useEffect(() => {
    if (queueIndex >= filteredItems.length && filteredItems.length > 0) {
      setQueueIndex(filteredItems.length - 1);
    }
  }, [filteredItems.length, queueIndex]);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!csvProvenance) {
      setCsvError('Choose CSV provenance before importing.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_CSV_BYTES) {
      setCsvError(
        `CSV file exceeds the ${Math.round(
          MAX_CSV_BYTES / (1024 * 1024)
        )} MB browser safety ceiling. Split or trim the file before uploading.`
      );
      e.target.value = '';
      return;
    }
    const text = await file.text();
    setCsvError('');
    onOpenCsvMapper(file.name, text, csvProvenance);
    e.target.value = '';
  }

  async function handleSnapshotFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onLoadSnapshot(text);
    e.target.value = '';
  }

  // Always require explicit usage confirmation before starting any analysis, including single-item runs
  function requestAnalysis(target: FeedbackItem[], label: string) {
    if (target.length === 0) return;
    setPendingBatch({ items: target, label });
  }

  function handleConfirmPendingBatch() {
    if (!pendingBatch) return;
    const batch = pendingBatch;
    setPendingBatch(null);
    onAnalyzeItems(batch.items);
  }

  function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    setManualError('');
    const err = onManualAdd(manualForm);
    if (err) {
      setManualError(err);
      return;
    }
    setManualForm({
      id: '',
      source_family: '',
      public_url: '',
      publication_date: '',
      access_date: new Date().toISOString().slice(0, 10),
      category: '',
      city: '',
      excerpt: '',
    });
    setShowManualForm(false);
  }

  const latestManifest =
    manifests.length > 0 ? manifests[manifests.length - 1] : null;

  const orphanedReviews = useMemo(
    () =>
      getOrphanedHistoricalReviews(items, reviewsByRun, legacyOverridesById),
    [items, reviewsByRun, legacyOverridesById]
  );

  const pendingDeleteHistory = useMemo(() => {
    if (!pendingDeleteItem) return null;
    return summarizeItemHistory(
      pendingDeleteItem.id,
      analysisRuns,
      reviewsByRun,
      legacyOverridesById,
      correctionLog
    );
  }, [
    pendingDeleteItem,
    analysisRuns,
    reviewsByRun,
    legacyOverridesById,
    correctionLog,
  ]);

  function handleConfirmDeleteItem() {
    if (!pendingDeleteItem) return;
    const id = pendingDeleteItem.id;
    setPendingDeleteItem(null);
    onDeleteItem(id);
  }

  const remainingCalls = serverHealth?.limits
    ? Math.max(
        0,
        serverHealth.limits.perInstanceDailyCap -
          serverHealth.limits.instanceCallsToday
      )
    : null;

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Unmistakable Synthetic Demo Banner */}
      {hasSyntheticItems && (
        <div
          role="status"
          className="rounded-lg border border-violet-300 bg-violet-50 px-5 py-3.5 text-sm text-violet-950"
        >
          <strong className="font-semibold">SYNTHETIC DEMO ACTIVE:</strong>{' '}
          Synthetic items are invented, de-identified examples for testing live
          Gemini classification and mentor walkthroughs. They are never real
          customer feedback and are automatically excluded from real research
          comparisons.
        </div>
      )}

      {/* Model Config + Intake + Run Switcher + Exports Toolbar */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Model Configuration, Intake & Immutable Runs
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Each item is classified separately server-side. Corpora over 15
              items are chunked sequentially with immediate stop control
              (session max {MAX_SESSION_ITEMS} items).
            </p>
          </div>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            Mode:{' '}
            {corpusMode === 'synthetic_demo'
              ? 'Synthetic Demo'
              : 'Public Corpus'}{' '}
            · {counts.total} item{counts.total === 1 ? '' : 's'}
            {draftSavedAt
              ? ` · Draft saved ${new Date(draftSavedAt).toLocaleTimeString()}`
              : ''}
          </div>
        </div>

        <p className="text-xs text-amber-900 bg-amber-50/70 border border-amber-200 rounded-md px-3.5 py-2 leading-relaxed">
          <strong className="font-semibold">
            Privacy, Cost & Local Draft Notice:
          </strong>{' '}
          Do not enter personal information or private interview notes. Excerpts
          are sent server-side to Google Gemini only when you trigger Analyze.
          Drafts auto-save locally in your browser (IndexedDB); use Save
          Snapshot or Wipe Local Draft below to control local data.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="model-select"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Allowlisted Gemini Model (Server-Enforced)
            </label>
            <select
              id="model-select"
              value={model}
              onChange={(e) => onModelChange(e.target.value)}
              disabled={analyzing}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60"
            >
              {allowedModels.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 mt-1">
              Default model is subject to server configuration and actual
              account availability.
            </p>
          </div>

          <div>
            <label
              htmlFor="prompt-version-input"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Prompt Version (Editable)
            </label>
            <input
              id="prompt-version-input"
              type="text"
              list="prompt-version-presets"
              value={promptVersion}
              onChange={(e) => onPromptVersionChange(e.target.value)}
              disabled={analyzing}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60"
            />
            <datalist id="prompt-version-presets">
              <option value="v1.0-strict-grounded" />
              <option value="v1.1-trigger-focused" />
            </datalist>
          </div>

          <div className="space-y-2">
            <div>
              <label
                htmlFor="csv-provenance-select"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Upload CSV — Select Provenance First
              </label>
              <select
                id="csv-provenance-select"
                aria-label="CSV provenance"
                value={csvProvenance}
                onChange={(e) => {
                  setCsvProvenance(e.target.value as ProvenanceType | '');
                  if (e.target.value) setCsvError('');
                }}
                disabled={analyzing}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60"
              >
                <option value="">Choose data type...</option>
                <option value="synthetic_demo">Synthetic test data</option>
                <option value="public_corpus">
                  Verified-permitted public feedback
                </option>
              </select>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Provenance is self-declared and not independently verified. Opens
              dry-run column mapper &amp; heuristic PII check (max{' '}
              {Math.round(MAX_CSV_BYTES / (1024 * 1024))} MB); conflicting
              provenance rows are rejected.
            </p>
            {csvError && (
              <p
                role="alert"
                className="rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800"
              >
                {csvError}
              </p>
            )}
            <div className="flex items-center gap-2">
              <label
                htmlFor="csv-intake"
                className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium text-slate-700 bg-slate-50 border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer transition-colors whitespace-nowrap"
              >
                <Upload
                  className="w-4 h-4 text-slate-500"
                  aria-hidden="true"
                />
                <span>Choose CSV File</span>
              </label>
              <input
                id="csv-intake"
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileChange}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() =>
                  downloadFile(
                    'repeat-signals-public-intake-template.csv',
                    SAMPLE_PUBLIC_CSV_TEMPLATE,
                    'text/csv;charset=utf-8'
                  )
                }
                className="px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                Template
              </button>
            </div>
          </div>
        </div>

        {/* Active Frozen Run Selector */}
        {analysisRuns.length > 0 && (
          <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <Layers className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <label htmlFor="active-run-select">
                Active Immutable AI Run ({analysisRuns.length} saved):
              </label>
            </div>
            <select
              id="active-run-select"
              value={activeRunId || ''}
              onChange={(e) => onSelectRun(e.target.value)}
              disabled={analyzing}
              className="flex-1 min-w-64 max-w-xl rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              {[...analysisRuns].reverse().map((run) => {
                const count = Object.keys(run.results_by_id).length;
                return (
                  <option key={run.run_id} value={run.run_id}>
                    {run.run_id} · {run.model} · {run.prompt_version} · {count}{' '}
                    items · {run.token_usage.totalTokens.toLocaleString()} tok
                  </option>
                );
              })}
            </select>
          </div>
        )}

        {/* Primary & Secondary Action Row */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
          {unanalyzedItems.length > 0 &&
          unanalyzedItems.length < items.length ? (
            <button
              type="button"
              disabled={analyzing}
              onClick={() =>
                requestAnalysis(
                  unanalyzedItems,
                  `Analyze Unanalyzed — New Run (${unanalyzedItems.length})`
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>
                {analyzing
                  ? 'Analyzing via Gemini...'
                  : `Analyze Unanalyzed — New Run (${unanalyzedItems.length})`}
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={analyzing || items.length === 0}
              onClick={() =>
                requestAnalysis(
                  items,
                  `Analyze All — New Run (${items.length})`
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>
                {analyzing
                  ? 'Analyzing via Gemini...'
                  : `Analyze All (${items.length})`}
              </span>
            </button>
          )}

          {failedOrHaltedItems.length > 0 && !analyzing && (
            <button
              type="button"
              onClick={() =>
                requestAnalysis(
                  failedOrHaltedItems,
                  `Retry Failed / Halted — Separate Run (${failedOrHaltedItems.length})`
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                Retry Failed / Halted in New Run ({failedOrHaltedItems.length})
              </span>
            </button>
          )}

          {unanalyzedItems.length > 0 &&
            unanalyzedItems.length < items.length &&
            items.length > 0 &&
            !analyzing && (
              <button
                type="button"
                onClick={() =>
                  requestAnalysis(
                    items,
                    `Analyze All — New Run (${items.length})`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Layers className="w-4 h-4 text-slate-500" aria-hidden="true" />
                <span>Analyze All ({items.length})</span>
              </button>
            )}

          {analyzing && (
            <button
              type="button"
              onClick={onStopBatch}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Stop Analysis</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowManualForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <FilePlus2 className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <span>
              {showManualForm ? 'Hide Manual Entry' : 'Add Manual Excerpt'}
            </span>
          </button>

          <button
            type="button"
            disabled={analyzing}
            onClick={onResetSyntheticDemo}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <RotateCcw className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <span>Load 3 Synthetic Demo Items</span>
          </button>

          <button
            type="button"
            disabled={analyzing}
            onClick={onClearForPublicCorpus}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <Trash2 className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <span>Clear Corpus</span>
          </button>
        </div>

        {/* Pre-Run Usage Confirmation Dialog (Applies to Single-Item & Batch Runs) */}
        {pendingBatch && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-usage-title"
          >
            <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h3
                  id="confirm-usage-title"
                  className="text-base font-semibold text-slate-900"
                >
                  Confirm API Usage — {pendingBatch.label}
                </h3>
                <p className="text-xs font-mono text-slate-600 mt-1">
                  Model: {model} · Prompt: {promptVersion} · Initial API calls:{' '}
                  {pendingBatch.items.length}
                  {remainingCalls !== null
                    ? ` (${remainingCalls} calls remaining in per-instance daily guard)`
                    : ''}
                </p>
              </div>
              <div className="p-6 space-y-3 text-xs text-slate-700 leading-relaxed">
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>
                    <strong className="text-slate-900">Separate Run:</strong>{' '}
                    Every analysis or retry creates a separate immutable run and
                    does not overwrite or automatically merge results into an
                    earlier run.
                  </li>
                  <li>
                    <strong className="text-slate-900">
                      Per-Instance Safeguards Only:
                    </strong>{' '}
                    Local call and token limits (including application-level
                    retries) are per-instance safeguards, not global limits or
                    guaranteed spending caps.
                  </li>
                  <li>
                    <strong className="text-slate-900">
                      Cancellation &amp; In-Flight Charges:
                    </strong>{' '}
                    Stopping a run prevents remaining unstarted items from being
                    queued, but an already in-flight request may still finish or
                    incur charges.
                  </li>
                  <li>
                    <strong className="text-slate-900">
                      Model Availability:
                    </strong>{' '}
                    Selected model usage is subject to server configuration and
                    actual Google account availability.
                  </li>
                </ul>
              </div>
              <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setPendingBatch(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPendingBatch}
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  Confirm &amp; Run ({pendingBatch.items.length})
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Exports, Audit Log & Portable Snapshot Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => onExportResults('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export Results (CSV / JSON)</span>
            </button>
            <button
              type="button"
              onClick={onOpenCorrectionLog}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="tabular-nums">
                Correction Log ({correctionLog.length})
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSaveSnapshot}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Save Snapshot</span>
            </button>

            <label
              htmlFor="workspace-snapshot-load"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderUp className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Load Snapshot</span>
            </label>
            <input
              id="workspace-snapshot-load"
              type="file"
              accept=".json,application/json"
              onChange={handleSnapshotFileChange}
              className="sr-only"
            />

            <button
              type="button"
              onClick={onWipeLocalDraft}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:text-red-700 hover:border-red-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Wipe Local Draft</span>
            </button>
          </div>
        </div>

        {batchProgress && (
          <div
            role="status"
            className="text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-md px-3.5 py-2"
          >
            {batchProgress}
          </div>
        )}

        {intakeNotice && (
          <div
            role="status"
            className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2"
          >
            {intakeNotice}
          </div>
        )}

        {latestManifest && (
          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2 font-mono">
            Latest Intake Manifest {latestManifest.manifest_id} (
            {latestManifest.file_name || 'csv'}): accepted{' '}
            {latestManifest.accepted_count} · skipped{' '}
            {latestManifest.skipped_count} · duplicate text{' '}
            {latestManifest.duplicate_excerpt_count}
            {latestManifest.source_policy_note
              ? ` · Policy: ${latestManifest.source_policy_note}`
              : ''}
          </div>
        )}
      </section>

      {/* Manual Public Excerpt Form */}
      {showManualForm && (
        <section
          aria-label="Manual Public Excerpt Entry"
          className="rounded-lg border border-slate-200 bg-white p-5 space-y-4"
        >
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Manual Public Excerpt Entry
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Permitted public sources only. Strip names, phone numbers,
              addresses, and order IDs. Adding a public excerpt replaces any
              active synthetic demo items.
            </p>
          </div>

          {manualError && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
            >
              {manualError}
            </div>
          )}

          <form onSubmit={handleManualSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label
                  htmlFor="m-id"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Item ID (optional)
                </label>
                <input
                  id="m-id"
                  type="text"
                  placeholder="e.g. PUB-001"
                  value={manualForm.id}
                  onChange={(e) =>
                    setManualForm({ ...manualForm, id: e.target.value })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="m-source"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Source Family
                </label>
                <input
                  id="m-source"
                  type="text"
                  placeholder="e.g. public_reddit_post"
                  value={manualForm.source_family}
                  onChange={(e) =>
                    setManualForm({
                      ...manualForm,
                      source_family: e.target.value,
                    })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="m-url"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Public URL (not auto-fetched)
                </label>
                <input
                  id="m-url"
                  type="url"
                  placeholder="https://..."
                  value={manualForm.public_url}
                  onChange={(e) =>
                    setManualForm({ ...manualForm, public_url: e.target.value })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="m-pubdate"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Publication Date
                </label>
                <input
                  id="m-pubdate"
                  type="date"
                  value={manualForm.publication_date}
                  onChange={(e) =>
                    setManualForm({
                      ...manualForm,
                      publication_date: e.target.value,
                    })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="m-accdate"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Access Date
                </label>
                <input
                  id="m-accdate"
                  type="date"
                  value={manualForm.access_date}
                  onChange={(e) =>
                    setManualForm({
                      ...manualForm,
                      access_date: e.target.value,
                    })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="m-cat"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Category (if known)
                </label>
                <input
                  id="m-cat"
                  type="text"
                  placeholder="e.g. Home Cleaning"
                  value={manualForm.category}
                  onChange={(e) =>
                    setManualForm({ ...manualForm, category: e.target.value })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="m-city"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  City (if known)
                </label>
                <input
                  id="m-city"
                  type="text"
                  placeholder="e.g. Bengaluru"
                  value={manualForm.city}
                  onChange={(e) =>
                    setManualForm({ ...manualForm, city: e.target.value })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="m-excerpt"
                  className="text-xs font-semibold text-slate-700"
                >
                  Public Excerpt (Required · Strip Personal Information)
                </label>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {manualForm.excerpt.length} / {MAX_EXCERPT_CHARS}
                </span>
              </div>
              <textarea
                id="m-excerpt"
                rows={4}
                maxLength={MAX_EXCERPT_CHARS}
                placeholder="Paste a permitted public excerpt here without personal identifiers..."
                value={manualForm.excerpt}
                onChange={(e) =>
                  setManualForm({ ...manualForm, excerpt: e.target.value })
                }
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
              />
            </div>

            {manualPiiScan.hasPii && (
              <div
                role="alert"
                className="rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950"
              >
                <div className="flex items-center gap-2">
                  <ShieldAlert
                    className="w-4 h-4 text-amber-700 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    Potential identifiers detected (heuristic only):{' '}
                    {manualPiiScan.findings
                      .map((f) => `${f.label} (${f.count})`)
                      .join(' · ')}{' '}
                    — heuristic detection does not catch all personal
                    information.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setManualForm((prev) => ({
                      ...prev,
                      excerpt: redactPiiText(prev.excerpt).redacted,
                    }))
                  }
                  className="px-2.5 py-1 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded cursor-pointer"
                >
                  Mask PII in Draft
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                Add Public Excerpt
              </button>
              <button
                type="button"
                onClick={() => {
                  setManualError('');
                  setShowManualForm(false);
                }}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Filter, View Mode & Search Bar */}
      {items.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Filter items by status"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg"
          >
            {(
              [
                ['all', `All (${counts.total})`],
                ['validated', `Validated (${counts.validated})`],
                ['flagged', `Flagged / Error (${counts.flagged})`],
                ['confirmed', `Confirmed (${counts.confirmed})`],
                ['overridden', `Overridden (${counts.overridden})`],
                ['adjudication', `Adjudication (${counts.adjudication})`],
                ['unanalyzed', `Unanalyzed (${counts.unanalyzed})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setFilter(key);
                  setQueueIndex(0);
                }}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                  filter === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div
              role="group"
              aria-label="View layout"
              className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg shrink-0"
            >
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                <span>List</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('queue');
                  setQueueIndex(0);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  viewMode === 'queue'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Review Queue</span>
              </button>
            </div>

            <div className="relative flex-1 sm:w-56">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search corpus items"
                placeholder="Search ID, text, city..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setQueueIndex(0);
                }}
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-blue-600"
              />
            </div>
          </div>
        </div>
      )}

      {/* Corpus List / Review Queue / Empty State */}
      {items.length === 0 ? (
        <section className="rounded-lg border border-slate-200 bg-white p-8 text-center space-y-3">
          <h3 className="text-base font-semibold text-slate-900">
            No Excerpts Loaded
          </h3>
          <p className="text-sm text-slate-600 max-w-lg mx-auto">
            Upload a permitted public CSV (opens interactive column mapper), add
            an excerpt manually, or reload the 3 synthetic demo items.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowManualForm(true)}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors cursor-pointer"
            >
              Add First Public Excerpt
            </button>
            <button
              type="button"
              onClick={onResetSyntheticDemo}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
            >
              Load 3 Synthetic Demo Items
            </button>
          </div>
        </section>
      ) : filteredItems.length === 0 ? (
        <section className="rounded-lg border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
          No items match the current filter or search query.
        </section>
      ) : viewMode === 'queue' ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-xs font-semibold text-slate-700 font-mono tabular-nums">
              Review Queue · Item {queueIndex + 1} of {filteredItems.length} (
              {filteredItems[queueIndex]?.id})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={queueIndex === 0}
                onClick={() => setQueueIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-40 rounded-md cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={queueIndex >= filteredItems.length - 1}
                onClick={() =>
                  setQueueIndex((i) => Math.min(filteredItems.length - 1, i + 1))
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-40 rounded-md cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {filteredItems[queueIndex] && (
            <CorpusItemCard
              key={filteredItems[queueIndex].id}
              item={filteredItems[queueIndex]}
              analysis={analysesById[filteredItems[queueIndex].id]}
              override={overridesById[filteredItems[queueIndex].id]}
              hasUnlinkedLegacyReview={Boolean(
                activeRunId && legacyOverridesById[filteredItems[queueIndex].id]
              )}
              analyzing={analyzing}
              onAnalyzeOne={(target) =>
                requestAnalysis([target], `Analyze Item (${target.id})`)
              }
              onSaveOverride={onSaveOverride}
              onConfirmAi={onConfirmAi}
              onMaskItemPii={onMaskItemPii}
              onDeleteItem={() =>
                setPendingDeleteItem(filteredItems[queueIndex])
              }
            />
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredItems.map((item) => (
            <CorpusItemCard
              key={item.id}
              item={item}
              analysis={analysesById[item.id]}
              override={overridesById[item.id]}
              hasUnlinkedLegacyReview={Boolean(
                activeRunId && legacyOverridesById[item.id]
              )}
              analyzing={analyzing}
              onAnalyzeOne={(target) =>
                requestAnalysis([target], `Analyze Item (${target.id})`)
              }
              onSaveOverride={onSaveOverride}
              onConfirmAi={onConfirmAi}
              onMaskItemPii={onMaskItemPii}
              onDeleteItem={() => setPendingDeleteItem(item)}
            />
          ))}
        </div>
      )}

      {/* Archived / Orphaned Review History for Deleted Source Items */}
      {orphanedReviews.length > 0 && (
        <section
          aria-label="Archived or orphaned review history"
          className="rounded-lg border border-amber-300 bg-amber-50/40 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Archived / Orphaned Review History ({orphanedReviews.length})
              </h3>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                These saved human reviews belong to source items that are no
                longer in the active corpus. They are preserved here and in
                snapshots/correction logs for auditability, and are excluded
                from active exploratory comparisons.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenCorrectionLog}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer shrink-0"
            >
              <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
              <span>View Full Correction Log</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {orphanedReviews.map((entry) => {
              const disp = entry.record.disposition || 'overridden';
              return (
                <article
                  key={`${entry.runId ?? 'legacy'}::${entry.itemId}`}
                  className="rounded-md border border-amber-200 bg-white p-4 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-slate-900">
                        {entry.itemId}
                      </span>
                      <span className="px-2 py-0.5 text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 rounded">
                        Archived · Source Item Deleted
                      </span>
                      <span className="font-mono text-[11px] text-slate-600">
                        {entry.runId
                          ? `Run: ${entry.runId}`
                          : 'Legacy unlinked review (no run_id)'}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-semibold text-slate-800">
                        {disp === 'confirmed_ai'
                          ? 'Confirmed AI'
                          : disp === 'needs_adjudication'
                            ? 'Needs Adjudication'
                            : 'Human Override'}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      Updated:{' '}
                      {entry.record.updated_at
                        ? new Date(entry.record.updated_at).toLocaleString()
                        : '—'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded p-2.5">
                    <div>
                      <span className="text-slate-500">primary_theme:</span>{' '}
                      <span className="font-semibold text-slate-900">
                        {entry.record.corrected.primary_theme}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">secondary_theme:</span>{' '}
                      <span className="font-semibold text-slate-900">
                        {entry.record.corrected.secondary_theme}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">status_90_day:</span>{' '}
                      <span className="font-semibold text-slate-900">
                        {entry.record.corrected.status_90_day}
                      </span>
                    </div>
                  </div>

                  {entry.record.reviewer_note && (
                    <p className="text-slate-700">
                      <strong className="font-semibold text-slate-900">
                        Reviewer Note:
                      </strong>{' '}
                      {entry.record.reviewer_note}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Confirm Item Deletion Dialog (Explains Archival of Review & Correction History) */}
      {pendingDeleteItem && pendingDeleteHistory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-item-title"
        >
          <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3
                id="confirm-delete-item-title"
                className="text-base font-semibold text-slate-900"
              >
                Remove Item {pendingDeleteItem.id} from Active Corpus?
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Review the effect of removing this item before confirming.
              </p>
            </div>
            <div className="p-6 space-y-3 text-xs text-slate-700 leading-relaxed">
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong className="text-slate-900">Active corpus:</strong> The
                  source excerpt for{' '}
                  <code className="font-mono">{pendingDeleteItem.id}</code> will
                  be removed from the active list and excluded from active
                  exploratory comparisons.
                </li>
                <li>
                  <strong className="text-slate-900">
                    Historical records preserved:
                  </strong>{' '}
                  Saved run-specific human reviews, legacy item-keyed reviews,
                  AI run records, and correction-log history are{' '}
                  <strong className="text-slate-900">not deleted</strong>. They
                  remain preserved in a clearly labeled{' '}
                  <strong className="text-slate-900">
                    archived / orphaned
                  </strong>{' '}
                  state.
                </li>
              </ul>

              <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-[11px] text-slate-800 space-y-1">
                <div>
                  Preserved run-specific reviews:{' '}
                  <strong>{pendingDeleteHistory.runReviewCount}</strong>
                </div>
                <div>
                  Preserved legacy unlinked reviews:{' '}
                  <strong>
                    {pendingDeleteHistory.hasLegacyReview ? 1 : 0}
                  </strong>
                </div>
                <div>
                  Preserved AI run records:{' '}
                  <strong>{pendingDeleteHistory.aiRunCount}</strong>
                </div>
                <div>
                  Preserved correction-log entries:{' '}
                  <strong>{pendingDeleteHistory.correctionLogCount}</strong>
                </div>
              </div>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPendingDeleteItem(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteItem}
                className="px-4 py-2 text-sm font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
              >
                Confirm &amp; Remove Item
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
