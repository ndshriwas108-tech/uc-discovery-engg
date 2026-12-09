import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  CheckSquare,
  CloudCog,
  FileSearch,
  KeyRound,
  Menu,
  X,
} from 'lucide-react';
import { CorpusAnalysisView } from './components/CorpusAnalysisView.tsx';
import { CorrectionLogDrawer } from './components/CorrectionLogDrawer.tsx';
import { CsvColumnMapperModal } from './components/CsvColumnMapperModal.tsx';
import type {
  EvaluationImportPayload,
  IntakeImportPayload,
} from './components/CsvColumnMapperModal.tsx';
import { DeploymentGovernanceView } from './components/DeploymentGovernanceView.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ExploratoryComparisonsView } from './components/ExploratoryComparisonsView.tsx';
import { ExportModal } from './components/ExportModal.tsx';
import type { ExportPrivacyMode } from './components/ExportModal.tsx';
import { GoldSetEvaluationView } from './components/GoldSetEvaluationView.tsx';
import { MethodsWalkthroughView } from './components/MethodsWalkthroughView.tsx';
import { SensitiveExportModal } from './components/SensitiveExportModal.tsx';
import type { SensitiveExportKind } from './components/SensitiveExportModal.tsx';
import {
  SYNTHETIC_DEMO_ITEMS,
  SYNTHETIC_GOLD_AI,
  SYNTHETIC_GOLD_HUMAN,
} from './data/syntheticData.ts';
import { batchHasTerminal, pendingResult } from './shared/batch.ts';
import { DEFAULT_PROMPT_VERSION } from './shared/schema.ts';
import type {
  AnalysisRun,
  CorrectionLogEntry,
  EvaluationRow,
  FeedbackItem,
  FrozenEvaluationDataset,
  HumanOverrideFields,
  HumanOverrideRecord,
  IntakeManifest,
  ItemAnalysisResult,
  ProvenanceType,
  ReviewDisposition,
  ServerHealthResponse,
  TokenUsage,
  WorkspaceSnapshotV1,
} from './shared/types.ts';
import {
  computeDualRunComparison,
  computeExploratoryComparisons,
  computeFieldAgreement,
} from './utils/analytics.ts';
import {
  MAX_EXCERPT_CHARS,
  MAX_SESSION_ITEMS,
  downloadFile,
  toCsv,
} from './utils/csv.ts';
import { computeContentFingerprint, redactPiiText } from './utils/pii.ts';
import {
  deleteItemPreservingHistory,
  getEffectiveReviewsForRun,
  hydrateReviewStores,
  recordHumanReview,
  summarizeItemHistory,
} from './utils/reviews.ts';
import type { ReviewsByRun } from './utils/reviews.ts';
import {
  buildFrozenDataset,
  clearLocalDraft,
  loadLocalDraft,
  parseWorkspaceSnapshot,
  saveLocalDraft,
  serializeWorkspaceSnapshot,
} from './utils/storage.ts';

type WorkspaceTab =
  | 'walkthrough'
  | 'corpus'
  | 'comparisons'
  | 'evaluation'
  | 'deployment';

type CsvMapperSession =
  | {
      mode: 'intake';
      title: string;
      fileName: string;
      csvText: string;
      provenance: ProvenanceType;
    }
  | {
      mode: 'evaluation';
      target: 'human' | 'ai' | 'compare_ai';
      title: string;
      fileName: string;
      csvText: string;
    };

const CHUNK_SIZE = 15;

const NAV_ITEMS: ReadonlyArray<{
  id: WorkspaceTab;
  label: string;
  shortTitle: string;
  icon: typeof BookOpen;
}> = [
  {
    id: 'walkthrough',
    label: 'Methods Walkthrough',
    shortTitle: 'Methods Walkthrough',
    icon: BookOpen,
  },
  {
    id: 'corpus',
    label: 'Corpus & Analysis',
    shortTitle: 'Corpus & Analysis',
    icon: FileSearch,
  },
  {
    id: 'comparisons',
    label: 'Exploratory Comparisons',
    shortTitle: 'Exploratory Comparisons',
    icon: BarChart3,
  },
  {
    id: 'evaluation',
    label: 'Gold-Set Evaluation',
    shortTitle: 'Gold-Set Evaluation',
    icon: CheckSquare,
  },
  {
    id: 'deployment',
    label: 'Deployment & Governance',
    shortTitle: 'Deployment & Governance',
    icon: CloudCog,
  },
];

function makeRunId(): string {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:T.Z]/g, '')
    .slice(2, 14);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `RUN-${stamp}-${rand}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() => {
    if (
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('autostart') === '1'
    ) {
      return 'corpus';
    }
    return 'walkthrough';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Server health & allowlist config
  const [serverHealth, setServerHealth] = useState<ServerHealthResponse | null>(
    null
  );
  const [model, setModel] = useState('gemini-3.5-flash-lite');
  const [promptVersion, setPromptVersion] = useState(DEFAULT_PROMPT_VERSION);

  // Optional researcher access token (ONLY shown when server reports authRequired: true; never Gemini API key)
  const [researcherAccessCode, setResearcherAccessCode] = useState('');

  // Corpus session state (browser-local with IndexedDB draft recovery + immutable runs)
  const [items, setItems] = useState<FeedbackItem[]>(() =>
    SYNTHETIC_DEMO_ITEMS.map((it) => ({
      ...it,
      content_hash: it.content_hash || computeContentFingerprint(it.excerpt),
    }))
  );
  const [corpusMode, setCorpusMode] =
    useState<ProvenanceType>('synthetic_demo');
  const [manifests, setManifests] = useState<IntakeManifest[]>([]);
  const [analysisRuns, setAnalysisRuns] = useState<AnalysisRun[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  // Run-scoped reviews keyed by (run_id -> item_id) plus preserved legacy item-keyed reviews with no run_id
  const [reviewsByRun, setReviewsByRun] = useState<ReviewsByRun>({});
  const [legacyOverridesById, setLegacyOverridesById] = useState<
    Record<string, HumanOverrideRecord>
  >({});
  const [correctionLog, setCorrectionLog] = useState<CorrectionLogEntry[]>([]);

  // Separate Immutable Gold-Set Evaluation state
  const [goldHumanDataset, setGoldHumanDataset] =
    useState<FrozenEvaluationDataset | null>(null);
  const [goldAiDataset, setGoldAiDataset] =
    useState<FrozenEvaluationDataset | null>(null);
  const [goldCompareAiDataset, setGoldCompareAiDataset] =
    useState<FrozenEvaluationDataset | null>(null);
  const [evalNotice, setEvalNotice] = useState('');

  // Local draft persistence state
  const [draftHydrated, setDraftHydrated] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);

  // Analysis progress, AbortController & errors
  const [analyzing, setAnalyzing] = useState(false);
  const [batchProgress, setBatchProgress] = useState('');
  const cancelBatchRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [apiError, setApiError] = useState('');
  const [intakeNotice, setIntakeNotice] = useState('');

  // Modals & Drawers
  const [pendingExportFormat, setPendingExportFormat] = useState<
    'csv' | 'json' | null
  >(null);
  const [pendingSensitiveExport, setPendingSensitiveExport] =
    useState<SensitiveExportKind | null>(null);
  const [showCorrectionLogDrawer, setShowCorrectionLogDrawer] = useState(false);
  const [csvMapperSession, setCsvMapperSession] =
    useState<CsvMapperSession | null>(null);

  // Fetch server health
  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data: ServerHealthResponse) => {
        setServerHealth(data);
        if (data.defaultModel) setModel(data.defaultModel);
        if (data.defaultPromptVersion) {
          setPromptVersion(data.defaultPromptVersion);
        }
      })
      .catch(() => {
        setServerHealth({
          ok: false,
          geminiConfigured: false,
          authRequired: false,
          iapRequired: false,
          iapVerificationImplemented: false,
          trustProxyHops: 0,
          defaultModel: 'gemini-3.5-flash-lite',
          allowedModels: ['gemini-3.5-flash-lite'],
          defaultPromptVersion: DEFAULT_PROMPT_VERSION,
          limits: {
            maxBatchItems: 20,
            maxExcerptChars: MAX_EXCERPT_CHARS,
            perInstanceDailyCap: 200,
            instanceCallsToday: 0,
            dailyTokenCap: 500000,
            instanceTokensToday: 0,
            quotaStoreMode: 'in_memory',
            scopeNote:
              'Per-instance safeguards only — not global limits or guaranteed spending caps.',
          },
        });
      });
  }, []);

  // Hydrate browser-local draft from IndexedDB once on mount
  useEffect(() => {
    let active = true;
    loadLocalDraft()
      .then((draft) => {
        if (!active) return;
        if (draft && draft.items.length >= 0) {
          const hydratedReviews = hydrateReviewStores(
            draft.overrides_by_id,
            draft.reviews_by_run
          );
          setItems(draft.items);
          setCorpusMode(draft.corpus_mode);
          setManifests(draft.manifests || []);
          setAnalysisRuns(draft.analysis_runs || []);
          setActiveRunId(draft.active_run_id || null);
          setReviewsByRun(hydratedReviews.reviewsByRun);
          setLegacyOverridesById(hydratedReviews.legacyOverridesById);
          setCorrectionLog(draft.correction_log || []);
          setGoldHumanDataset(draft.gold_human_dataset || null);
          setGoldAiDataset(draft.gold_ai_dataset || null);
          setGoldCompareAiDataset(draft.gold_compare_ai_dataset || null);
          setDraftSavedAt(draft.saved_at || null);
        }
      })
      .finally(() => {
        if (active) setDraftHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Debounced auto-save to IndexedDB after hydration
  useEffect(() => {
    if (!draftHydrated) return;
    const timer = setTimeout(() => {
      const savedAt = new Date().toISOString();
      const snapshot: WorkspaceSnapshotV1 = {
        schema_version: 'repeat-signals-workspace-v2',
        saved_at: savedAt,
        disclaimer:
          'Repeat Signals local browser draft. Independent of Urban Company.',
        corpus_mode: corpusMode,
        items,
        manifests,
        analysis_runs: analysisRuns,
        active_run_id: activeRunId,
        overrides_by_id: legacyOverridesById,
        reviews_by_run: reviewsByRun,
        correction_log: correctionLog,
        gold_human_dataset: goldHumanDataset,
        gold_ai_dataset: goldAiDataset,
        gold_compare_ai_dataset: goldCompareAiDataset,
      };
      saveLocalDraft(snapshot).then((ok) => {
        if (ok) setDraftSavedAt(savedAt);
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [
    draftHydrated,
    corpusMode,
    items,
    manifests,
    analysisRuns,
    activeRunId,
    legacyOverridesById,
    reviewsByRun,
    correctionLog,
    goldHumanDataset,
    goldAiDataset,
    goldCompareAiDataset,
  ]);

  const activeRun = useMemo(
    () => analysisRuns.find((r) => r.run_id === activeRunId) || null,
    [analysisRuns, activeRunId]
  );

  const analysesById = useMemo(
    () => activeRun?.results_by_id ?? {},
    [activeRun]
  );

  // Strictly run-scoped reviews when an AI run is selected; legacy reviews with no run_id are never auto-applied to an AI run
  const effectiveOverridesById = useMemo(
    () =>
      getEffectiveReviewsForRun(
        activeRunId,
        reviewsByRun,
        legacyOverridesById
      ),
    [activeRunId, reviewsByRun, legacyOverridesById]
  );

  const hasSyntheticItems = items.some(
    (it) => it.provenance === 'synthetic_demo'
  );
  const allowedModels = serverHealth?.allowedModels?.length
    ? serverHealth.allowedModels
    : ['gemini-3.5-flash-lite'];

  const comparisonSummary = useMemo(
    () =>
      computeExploratoryComparisons(
        items,
        analysesById,
        effectiveOverridesById
      ),
    [items, analysesById, effectiveOverridesById]
  );

  const evalSummary = useMemo(
    () =>
      computeFieldAgreement(
        goldHumanDataset?.rows ?? [],
        goldAiDataset?.rows ?? []
      ),
    [goldHumanDataset, goldAiDataset]
  );

  const dualRunComparison = useMemo(() => {
    if (!goldHumanDataset || !goldAiDataset || !goldCompareAiDataset) {
      return null;
    }
    return computeDualRunComparison(
      goldHumanDataset.rows,
      goldAiDataset.rows,
      goldCompareAiDataset.rows
    );
  }, [goldHumanDataset, goldAiDataset, goldCompareAiDataset]);

  function selectTab(tab: WorkspaceTab) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  function handleLoadSyntheticDemo() {
    setItems(
      SYNTHETIC_DEMO_ITEMS.map((it) => ({
        ...it,
        content_hash: computeContentFingerprint(it.excerpt),
      }))
    );
    setCorpusMode('synthetic_demo');
    setManifests([]);
    setAnalysisRuns([]);
    setActiveRunId(null);
    setReviewsByRun({});
    setLegacyOverridesById({});
    setCorrectionLog([]);
    setApiError('');
    setIntakeNotice(
      'Loaded 3 SYNTHETIC demo items. Never treat demo items as real customer research.'
    );
  }

  function handleClearForPublicCorpus() {
    setItems([]);
    setCorpusMode('public_corpus');
    setManifests([]);
    setAnalysisRuns([]);
    setActiveRunId(null);
    setReviewsByRun({});
    setLegacyOverridesById({});
    setCorrectionLog([]);
    setApiError('');
    setIntakeNotice(
      'Corpus cleared. Add permitted public excerpts manually or via CSV upload.'
    );
  }

  function handleManualAdd(entry: {
    id: string;
    source_family: string;
    public_url: string;
    publication_date: string;
    access_date: string;
    category: string;
    city: string;
    excerpt: string;
  }): string | null {
    const trimmedExcerpt = entry.excerpt.trim();
    if (!trimmedExcerpt) {
      return 'Excerpt text is required before adding a public item.';
    }
    if (trimmedExcerpt.length > MAX_EXCERPT_CHARS) {
      return `Excerpt exceeds the ${MAX_EXCERPT_CHARS}-character limit.`;
    }

    const baseItems = corpusMode === 'synthetic_demo' ? [] : items;
    if (baseItems.length >= MAX_SESSION_ITEMS) {
      return `Session limit reached (maximum ${MAX_SESSION_ITEMS} items).`;
    }

    const newId =
      entry.id.trim() || `PUB-${String(baseItems.length + 1).padStart(3, '0')}`;
    if (baseItems.some((it) => it.id === newId)) {
      return `Duplicate ID "${newId}" rejected. Choose a unique record ID.`;
    }

    const newItem: FeedbackItem = {
      id: newId,
      provenance: 'public_corpus',
      source_family: entry.source_family.trim() || 'unspecified_public_source',
      public_url: entry.public_url.trim(),
      publication_date: entry.publication_date.trim(),
      access_date: entry.access_date.trim(),
      category: entry.category.trim(),
      city: entry.city.trim(),
      excerpt: trimmedExcerpt,
      content_hash: computeContentFingerprint(trimmedExcerpt),
    };

    if (corpusMode === 'synthetic_demo') {
      setAnalysisRuns([]);
      setActiveRunId(null);
      setReviewsByRun({});
      setLegacyOverridesById({});
      setCorrectionLog([]);
      setManifests([]);
    }
    setCorpusMode('public_corpus');
    setItems([...baseItems, newItem]);
    setApiError('');
    setIntakeNotice(`Added permitted public item "${newId}".`);
    return null;
  }

  function handleOpenIntakeCsvMapper(
    fileName: string,
    csvText: string,
    provenance: ProvenanceType
  ) {
    setCsvMapperSession({
      mode: 'intake',
      title: 'Map CSV Columns — Corpus Intake Dry Run',
      fileName,
      csvText,
      provenance,
    });
  }

  function handleConfirmIntakeCsv(payload: IntakeImportPayload) {
    const provenance =
      csvMapperSession?.mode === 'intake'
        ? csvMapperSession.provenance
        : 'public_corpus';
    setCsvMapperSession(null);
    setApiError('');

    const capped = payload.items.slice(0, MAX_SESSION_ITEMS);
    const manifest: IntakeManifest = {
      manifest_id: `MAN-${Date.now().toString(36).toUpperCase().slice(-6)}`,
      provenance,
      imported_at: new Date().toISOString(),
      source_policy_note: payload.sourcePolicyNote,
      file_name: payload.fileName,
      accepted_count: capped.length,
      skipped_count: payload.skippedRows.length,
      duplicate_excerpt_count: payload.duplicateExcerptIds.length,
      column_mapping: payload.mapping,
    };

    setCorpusMode(provenance);
    setItems(capped);
    setManifests((prev) => [...prev, manifest]);
    setAnalysisRuns([]);
    setActiveRunId(null);
    setReviewsByRun({});
    setLegacyOverridesById({});
    setCorrectionLog([]);

    const notes: string[] = [
      `Imported ${capped.length} ${
        provenance === 'synthetic_demo'
          ? 'self-declared SYNTHETIC test'
          : 'self-declared permitted public'
      } item${capped.length === 1 ? '' : 's'} from ${payload.fileName} (provenance is self-declared, not independently verified).`,
    ];
    if (payload.items.length > MAX_SESSION_ITEMS) {
      notes.push(`Capped at ${MAX_SESSION_ITEMS} session items.`);
    }
    if (payload.skippedRows.length > 0) {
      notes.push(`Skipped ${payload.skippedRows.length} row(s).`);
    }
    if (payload.duplicateExcerptIds.length > 0) {
      notes.push(
        `Detected ${payload.duplicateExcerptIds.length} duplicate excerpt text match(es).`
      );
    }
    if (payload.maskedPiiCount > 0) {
      notes.push(`Masked ${payload.maskedPiiCount} heuristic PII pattern(s) on import.`);
    }
    setIntakeNotice(notes.join(' '));
  }

  function handleMaskItemPii(itemId: string) {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId || it.provenance !== 'public_corpus') return it;
        const { redacted, replacements } = redactPiiText(it.excerpt);
        if (replacements === 0) return it;
        return {
          ...it,
          excerpt: redacted,
          content_hash: computeContentFingerprint(redacted),
        };
      })
    );
    setIntakeNotice(
      `Masked heuristic PII patterns in item "${itemId}". Manual inspection is still required because heuristic checks do not catch all personal information.`
    );
  }

  function handleDeleteItem(itemId: string) {
    const history = summarizeItemHistory(
      itemId,
      analysisRuns,
      reviewsByRun,
      legacyOverridesById,
      correctionLog
    );
    const updated = deleteItemPreservingHistory({
      itemId,
      items,
      reviewsByRun,
      legacyOverridesById,
      correctionLog,
    });
    setItems(updated.items);
    setReviewsByRun(updated.reviewsByRun);
    setLegacyOverridesById(updated.legacyOverridesById);
    if (history.totalHistoricalRecords > 0) {
      setIntakeNotice(
        `Removed "${itemId}" from the active corpus. Preserved ${history.runReviewCount} run-specific review(s), ${history.hasLegacyReview ? 1 : 0} legacy review(s), ${history.aiRunCount} AI run record(s), and ${history.correctionLogCount} correction-log entry(ies) in archived/orphaned history.`
      );
    } else {
      setIntakeNotice(`Removed "${itemId}" from the active corpus.`);
    }
  }

  function updateRunResults(
    runId: string,
    newResults: ItemAnalysisResult[],
    deltaTokens?: TokenUsage,
    attemptedDelta = 0
  ) {
    setAnalysisRuns((prev) =>
      prev.map((run) => {
        if (run.run_id !== runId) return run;
        const nextResults = { ...run.results_by_id };
        for (const r of newResults) {
          nextResults[r.item_id] = r;
        }
        return {
          ...run,
          results_by_id: nextResults,
          attempted_calls: run.attempted_calls + attemptedDelta,
          token_usage: {
            promptTokens:
              run.token_usage.promptTokens + (deltaTokens?.promptTokens || 0),
            outputTokens:
              run.token_usage.outputTokens + (deltaTokens?.outputTokens || 0),
            totalTokens:
              run.token_usage.totalTokens + (deltaTokens?.totalTokens || 0),
          },
        };
      })
    );
  }

  // Every analysis, single-item run, or retry creates a separate immutable run
  // rather than overwriting or automatically merging into an earlier run.
  async function handleAnalyzeItems(targetItems: FeedbackItem[]) {
    if (!targetItems || targetItems.length === 0) return;

    cancelBatchRef.current = false;
    setAnalyzing(true);
    setApiError('');

    const newRun: AnalysisRun = {
      run_id: makeRunId(),
      model,
      prompt_version: promptVersion,
      created_at: new Date().toISOString(),
      provenance: corpusMode,
      results_by_id: {},
      token_usage: { promptTokens: 0, outputTokens: 0, totalTokens: 0 },
      attempted_calls: 0,
    };
    const runId = newRun.run_id;
    setAnalysisRuns((prev) => [...prev, newRun]);
    setActiveRunId(runId);

    const chunks: FeedbackItem[][] = [];
    for (let i = 0; i < targetItems.length; i += CHUNK_SIZE) {
      chunks.push(targetItems.slice(i, i + CHUNK_SIZE));
    }

    let halted = false;
    try {
      for (let idx = 0; idx < chunks.length; idx += 1) {
        if (cancelBatchRef.current) {
          setBatchProgress(
            'Analysis stopped. Completed items were retained in this run; any already in-flight server or Gemini request may still finish and incur API charges.'
          );
          break;
        }

        const controller = new AbortController();
        abortControllerRef.current = controller;

        setBatchProgress(
          chunks.length > 1
            ? `Analyzing batch ${idx + 1} of ${chunks.length} (${chunks[idx].length} items via ${model})...`
            : `Analyzing ${chunks[idx].length} item${
                chunks[idx].length === 1 ? '' : 's'
              } via ${model}...`
        );

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (researcherAccessCode.trim()) {
          headers['X-Researcher-Access'] = researcherAccessCode.trim();
        }

        const res = await fetch('/api/analyze', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            model,
            promptVersion,
            items: chunks[idx],
          }),
        });

        let data: {
          error?: string;
          results?: ItemAnalysisResult[];
          tokenUsage?: TokenUsage;
          instanceUsage?: {
            instanceCallsToday: number;
            perInstanceDailyCap: number;
            instanceTokensToday?: number;
            dailyTokenCap?: number;
            refundedSlots?: number;
          };
        } = {};
        try {
          data = await res.json();
        } catch {
          data = {};
        }

        if (!res.ok) {
          if ([401, 403, 429, 503].includes(res.status)) {
            const pending = chunks
              .slice(idx)
              .flat()
              .map((item) => pendingResult(item.id));
            updateRunResults(runId, pending);
            halted = true;
            setBatchProgress(
              'Batch stopped before these items were attempted. Check the server error before retrying.'
            );
          }
          setApiError(
            data.error ||
              `Server returned HTTP ${res.status}. Existing dataset remains inspectable; no output was fabricated.`
          );
          break;
        }

        const returnedResults = data.results || [];
        const attemptedInChunk = returnedResults.filter(
          (r) => r.code !== 'PENDING_HALTED'
        ).length;
        updateRunResults(runId, returnedResults, data.tokenUsage, attemptedInChunk);

        if (batchHasTerminal(returnedResults)) {
          const pending = chunks
            .slice(idx + 1)
            .flat()
            .map((item) => pendingResult(item.id));
          if (pending.length > 0) {
            updateRunResults(runId, pending);
          }
          halted = true;
          setBatchProgress(
            'Analysis halted after a quota or authentication error. Remaining items are marked unattempted.'
          );
          setApiError(
            'Analysis stopped after a quota or authentication error. Check access and quota before retrying.'
          );
          break;
        }

        if (data.instanceUsage) {
          setServerHealth((prev) =>
            prev
              ? {
                  ...prev,
                  limits: {
                    ...prev.limits,
                    instanceCallsToday: data.instanceUsage!.instanceCallsToday,
                    perInstanceDailyCap:
                      data.instanceUsage!.perInstanceDailyCap,
                    instanceTokensToday:
                      data.instanceUsage!.instanceTokensToday ??
                      prev.limits.instanceTokensToday,
                    dailyTokenCap:
                      data.instanceUsage!.dailyTokenCap ??
                      prev.limits.dailyTokenCap,
                  },
                }
              : prev
          );
        }
      }
    } catch (err: unknown) {
      const isAbort =
        err instanceof DOMException
          ? err.name === 'AbortError'
          : (err as { name?: string })?.name === 'AbortError';
      if (isAbort || cancelBatchRef.current) {
        setBatchProgress(
          'Analysis cancelled by researcher. Completed items were preserved; an already in-flight server or Gemini request may still finish and incur API charges.'
        );
      } else {
        setApiError(
          'Could not reach server /api/analyze endpoint. Dataset remains inspectable; no outputs were fabricated.'
        );
      }
    } finally {
      abortControllerRef.current = null;
      setAnalyzing(false);
      if (!cancelBatchRef.current && !halted) {
        setBatchProgress('');
      }
    }
  }

  function handleStopBatch() {
    cancelBatchRef.current = true;
    setBatchProgress(
      'Stopping analysis... Remaining unstarted items will not be queued, but an in-flight request may still finish and incur charges.'
    );
    abortControllerRef.current?.abort();
  }

  function handleSaveOverride(
    itemId: string,
    corrected: HumanOverrideFields,
    reviewerNote: string,
    options: { disposition: ReviewDisposition; reviewerId: string }
  ) {
    const analysis = analysesById[itemId];
    const aiSnapshot = analysis?.ai_output ?? null;
    const timestamp = new Date().toISOString();

    const changedFields: CorrectionLogEntry['changed_fields'] = [];
    const trackedKeys: Array<keyof HumanOverrideFields> = [
      'primary_theme',
      'secondary_theme',
      'status_90_day',
      'explicitly_supported_category',
      'explicitly_supported_city',
      'uncertainty',
      'evidence_span',
    ];

    for (const key of trackedKeys) {
      const origVal = aiSnapshot
        ? String(aiSnapshot[key] ?? '')
        : '(not_analyzed)';
      const newVal = String(corrected[key] ?? '');
      if (key === 'evidence_span' && !newVal && aiSnapshot) continue;
      if (origVal !== newVal) {
        changedFields.push({
          field: key,
          original_ai: origVal,
          human_override: newVal,
        });
      }
    }

    const updatedStores = recordHumanReview({
      activeRunId,
      itemId,
      record: {
        corrected,
        disposition: options.disposition,
        reviewer_id: options.reviewerId || undefined,
        run_id: activeRunId || undefined,
        reviewer_note: reviewerNote,
        updated_at: timestamp,
      },
      reviewsByRun,
      legacyOverridesById,
    });
    setReviewsByRun(updatedStores.reviewsByRun);
    setLegacyOverridesById(updatedStores.legacyOverridesById);

    setCorrectionLog((prev) => [
      ...prev,
      {
        timestamp,
        item_id: itemId,
        provenance: items.find((x) => x.id === itemId)?.provenance ?? 'unknown',
        disposition: options.disposition,
        reviewer_id: options.reviewerId || undefined,
        run_id: activeRunId || undefined,
        model: analysis?.model,
        prompt_version: analysis?.prompt_version,
        changed_fields: changedFields,
        reviewer_note: reviewerNote,
      },
    ]);
  }

  function handleConfirmAi(itemId: string) {
    const analysis = analysesById[itemId];
    const ai = analysis?.ai_output;
    if (!ai) return;
    handleSaveOverride(
      itemId,
      {
        primary_theme: ai.primary_theme,
        secondary_theme: ai.secondary_theme,
        status_90_day: ai.status_90_day,
        explicitly_supported_category: ai.explicitly_supported_category,
        explicitly_supported_city: ai.explicitly_supported_city,
        uncertainty: ai.uncertainty,
        evidence_span: ai.evidence_span,
      },
      'Confirmed AI classification as accurate.',
      { disposition: 'confirmed_ai', reviewerId: '' }
    );
  }

  function executeResultsExport(options: {
    format: 'csv' | 'json';
    privacyMode: ExportPrivacyMode;
  }) {
    const includeFullDetail = options.privacyMode === 'full';
    const rows = items.map((item) => {
      const a = analysesById[item.id];
      const o = effectiveOverridesById[item.id];
      const ai = a?.ai_output;
      const eff = o?.corrected ?? ai;

      const base: Record<string, unknown> = {
        item_id: item.id,
        provenance: item.provenance,
        content_hash: item.content_hash || computeContentFingerprint(item.excerpt),
        source_family: item.source_family,
      };
      if (includeFullDetail) {
        base.excerpt = item.excerpt;
        base.public_url = item.public_url;
      }

      return {
        ...base,
        publication_date: item.publication_date,
        access_date: item.access_date,
        run_id: activeRunId ?? '',
        model: a?.model ?? '',
        prompt_version: a?.prompt_version ?? '',
        analyzed_at: a?.analyzed_at ?? '',
        validation_status:
          a?.code === 'PENDING_HALTED'
            ? 'not_attempted'
            : a?.validation_status ??
              (a?.ok === false ? 'api_error' : 'not_analyzed'),
        analysis_error_code: a?.code ?? '',
        analysis_error: a?.error ?? '',
        validation_errors: (a?.validation_errors ?? []).join('; '),
        ai_primary_theme: ai?.primary_theme ?? '',
        ai_secondary_theme: ai?.secondary_theme ?? '',
        ai_status_90_day: ai?.status_90_day ?? '',
        ...(includeFullDetail
          ? { ai_evidence_span: ai?.evidence_span ?? '' }
          : {}),
        effective_primary_theme: eff?.primary_theme ?? '',
        effective_secondary_theme: eff?.secondary_theme ?? '',
        effective_status_90_day: eff?.status_90_day ?? '',
        effective_category: eff?.explicitly_supported_category ?? '',
        effective_city: eff?.explicitly_supported_city ?? '',
        review_disposition: o ? o.disposition || 'overridden' : 'unreviewed',
        human_overridden: Boolean(o),
        ...(includeFullDetail
          ? {
              reviewer_id: o?.reviewer_id ?? '',
              reviewer_note: o?.reviewer_note ?? '',
            }
          : {}),
      };
    });

    const suffix = includeFullDetail ? 'full' : 'reduced-detail';
    if (options.format === 'json') {
      downloadFile(
        `repeat-signals-results-${suffix}.json`,
        JSON.stringify(
          {
            exported_at: new Date().toISOString(),
            privacy_mode: options.privacyMode,
            deidentification_notice:
              'Reduced-detail exports omit excerpts, URLs, AI evidence spans, reviewer IDs, and reviewer notes, but are NOT guaranteed to be de-identified.',
            disclaimer:
              'Exploratory public-feedback research output. Independent of Urban Company. Not representative of all users; no population or 90-day repeat-rate claims.',
            corpus_mode: corpusMode,
            active_run_id: activeRunId,
            items: rows,
          },
          null,
          2
        ),
        'application/json'
      );
    } else {
      const cols = Object.keys(rows[0] || { item_id: '' });
      downloadFile(
        `repeat-signals-results-${suffix}.csv`,
        toCsv(cols, rows),
        'text/csv;charset=utf-8'
      );
    }
    setPendingExportFormat(null);
  }

  function performExportCorrectionLog(format: 'csv' | 'json') {
    if (format === 'json') {
      downloadFile(
        'repeat-signals-correction-log.json',
        JSON.stringify(correctionLog, null, 2),
        'application/json'
      );
    } else {
      const flat = correctionLog.map((entry) => ({
        timestamp: entry.timestamp,
        item_id: entry.item_id,
        provenance: entry.provenance,
        disposition: entry.disposition || 'overridden',
        reviewer_id: entry.reviewer_id || '',
        run_id: entry.run_id || '',
        model: entry.model || '',
        prompt_version: entry.prompt_version || '',
        changed_fields: entry.changed_fields
          .map((c) => `${c.field}: ${c.original_ai} -> ${c.human_override}`)
          .join(' | '),
        reviewer_note: entry.reviewer_note,
      }));
      downloadFile(
        'repeat-signals-correction-log.csv',
        toCsv(
          [
            'timestamp',
            'item_id',
            'provenance',
            'disposition',
            'reviewer_id',
            'run_id',
            'model',
            'prompt_version',
            'changed_fields',
            'reviewer_note',
          ],
          flat
        ),
        'text/csv;charset=utf-8'
      );
    }
  }

  function performSaveSnapshot() {
    const serialized = serializeWorkspaceSnapshot({
      corpus_mode: corpusMode,
      items,
      manifests,
      analysis_runs: analysisRuns,
      active_run_id: activeRunId,
      overrides_by_id: legacyOverridesById,
      reviews_by_run: reviewsByRun,
      correction_log: correctionLog,
      gold_human_dataset: goldHumanDataset,
      gold_ai_dataset: goldAiDataset,
      gold_compare_ai_dataset: goldCompareAiDataset,
    });
    downloadFile(
      'repeat-signals-workspace-snapshot.json',
      serialized,
      'application/json'
    );
    setIntakeNotice('Exported portable workspace snapshot JSON.');
  }

  function handleConfirmSensitiveExport() {
    if (!pendingSensitiveExport) return;
    const kind = pendingSensitiveExport;
    setPendingSensitiveExport(null);
    if (kind === 'snapshot') {
      performSaveSnapshot();
    } else if (kind === 'correction_log_csv') {
      performExportCorrectionLog('csv');
    } else if (kind === 'correction_log_json') {
      performExportCorrectionLog('json');
    }
  }

  function handleLoadSnapshot(rawJson: string) {
    const parsed = parseWorkspaceSnapshot(rawJson);
    if (!parsed.ok) {
      setApiError(parsed.error);
      return;
    }
    const snap = parsed.snapshot;
    const hydratedReviews = hydrateReviewStores(
      snap.overrides_by_id,
      snap.reviews_by_run
    );
    setCorpusMode(snap.corpus_mode);
    setItems(snap.items);
    setManifests(snap.manifests);
    setAnalysisRuns(snap.analysis_runs);
    setActiveRunId(snap.active_run_id);
    setReviewsByRun(hydratedReviews.reviewsByRun);
    setLegacyOverridesById(hydratedReviews.legacyOverridesById);
    setCorrectionLog(snap.correction_log);
    setGoldHumanDataset(snap.gold_human_dataset);
    setGoldAiDataset(snap.gold_ai_dataset);
    setGoldCompareAiDataset(snap.gold_compare_ai_dataset);
    setApiError('');
    const restoredRunReviewCount = Object.values(
      hydratedReviews.reviewsByRun
    ).reduce((acc, byItem) => acc + Object.keys(byItem).length, 0);
    const restoredLegacyReviewCount = Object.keys(
      hydratedReviews.legacyOverridesById
    ).length;
    setIntakeNotice(
      `Restored workspace snapshot (${snap.schema_version}: ${snap.items.length} items, ${snap.analysis_runs.length} run(s), ${restoredRunReviewCount} run-linked review(s), ${restoredLegacyReviewCount} legacy review(s), ${snap.correction_log.length} log entries).`
    );
  }

  async function handleWipeLocalDraft() {
    await clearLocalDraft();
    setDraftSavedAt(null);
    setIntakeNotice(
      'Cleared local IndexedDB draft. Current in-memory session remains open until refresh.'
    );
  }

  // Gold-Set Evaluation handlers
  function handleOpenEvalCsvMapper(
    target: 'human' | 'ai' | 'compare_ai',
    fileName: string,
    csvText: string
  ) {
    const title =
      target === 'human'
        ? 'Map CSV Columns — Lock Human Gold Set'
        : target === 'ai'
          ? 'Map CSV Columns — Lock Frozen AI Run A'
          : 'Map CSV Columns — Lock Comparison AI Run B';
    setCsvMapperSession({
      mode: 'evaluation',
      target,
      title,
      fileName,
      csvText,
    });
  }

  function handleConfirmEvaluationCsv(payload: EvaluationImportPayload) {
    if (csvMapperSession?.mode !== 'evaluation') return;
    const target = csvMapperSession.target;
    setCsvMapperSession(null);

    const locked = buildFrozenDataset({
      label: payload.fileName,
      provenance: 'uploaded_gold_csv',
      rows: payload.rows,
      duplicateIds: payload.duplicateIds,
      missingIdCount: payload.missingIdCount,
    });

    if (target === 'human') setGoldHumanDataset(locked);
    else if (target === 'ai') setGoldAiDataset(locked);
    else setGoldCompareAiDataset(locked);

    const parts: string[] = [
      `Locked ${locked.rows.length} unique ${
        target === 'human'
          ? 'human gold-set'
          : target === 'ai'
            ? 'frozen AI Run A'
            : 'comparison AI Run B'
      } row(s) (${locked.dataset_id}).`,
    ];
    if (payload.duplicateIds.length > 0) {
      parts.push(
        `Skipped duplicate IDs without overwriting: ${payload.duplicateIds.join(', ')}.`
      );
    }
    if (payload.missingIdCount > 0) {
      parts.push(`Skipped ${payload.missingIdCount} row(s) missing item_id.`);
    }
    setEvalNotice(parts.join(' '));
  }

  function handleFreezeRunForEval(runId: string, target: 'ai' | 'compare_ai') {
    const run = analysisRuns.find((r) => r.run_id === runId);
    if (!run) return;
    const rows: EvaluationRow[] = Object.values(run.results_by_id)
      .filter((a) => Boolean(a.ai_output))
      .map((a) => {
        const out = a.ai_output!;
        return {
          item_id: a.item_id,
          primary_theme: out.primary_theme,
          secondary_theme: out.secondary_theme,
          status_90_day: out.status_90_day,
          explicitly_supported_category: out.explicitly_supported_category,
          explicitly_supported_city: out.explicitly_supported_city,
          validation_status: a.validation_status,
        };
      });

    const locked = buildFrozenDataset({
      label: `${run.run_id} (${run.model} · ${run.prompt_version})`,
      provenance:
        run.provenance === 'synthetic_demo'
          ? 'synthetic_or_mixed_freeze'
          : 'frozen_public_corpus_ai',
      rows,
    });

    if (target === 'ai') setGoldAiDataset(locked);
    else setGoldCompareAiDataset(locked);

    setEvalNotice(
      `Froze ${rows.length} AI output(s) from ${run.run_id} as ${
        target === 'ai' ? 'Run A' : 'Run B'
      } (${locked.dataset_id}).`
    );
  }

  function handleLoadSyntheticDisagreement() {
    setGoldHumanDataset(
      buildFrozenDataset({
        label: 'Synthetic Gold Human Fixture',
        provenance: 'explicitly_synthetic_example',
        rows: SYNTHETIC_GOLD_HUMAN,
      })
    );
    setGoldAiDataset(
      buildFrozenDataset({
        label: 'Synthetic Frozen AI Fixture',
        provenance: 'explicitly_synthetic_example',
        rows: SYNTHETIC_GOLD_AI,
      })
    );
    setGoldCompareAiDataset(null);
    setEvalNotice(
      'Loaded EXPLICITLY SYNTHETIC disagreement example (4 human rows, 3 AI rows). Never claim synthetic labels are human-labelled research.'
    );
  }

  function handleClearEvaluation() {
    setGoldHumanDataset(null);
    setGoldAiDataset(null);
    setGoldCompareAiDataset(null);
    setEvalNotice('');
  }

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  return (
    <ErrorBoundary onExportEmergencyDraft={performSaveSnapshot}>
      <div className="min-h-screen flex bg-slate-50 text-slate-900">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 bg-white">
          <div className="h-16 px-5 flex items-center border-b border-slate-200">
            <span className="font-bold text-base tracking-tight text-slate-950 whitespace-nowrap">
              Repeat Signals
            </span>
          </div>

          <nav
            aria-label="Primary workspace navigation"
            className="flex-1 p-3 space-y-1"
          >
            {NAV_ITEMS.map((nav) => {
              const Icon = nav.icon;
              const isActive = activeTab === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => selectTab(nav.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                    isActive
                      ? 'bg-blue-50 text-blue-800 font-semibold'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{nav.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1.5 leading-relaxed">
            <p className="font-semibold text-slate-700">
              Independent Exploratory Tool
            </p>
            <p>
              Not affiliated with Urban Company. Browser-local IndexedDB drafts
              only; export snapshots for archival.
            </p>
          </div>
        </aside>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/40"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-50 w-72 max-w-[85vw] bg-white border-r border-slate-200 flex flex-col h-full">
              <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
                <span className="font-bold text-base tracking-tight text-slate-950">
                  Repeat Signals
                </span>
                <button
                  type="button"
                  aria-label="Close navigation menu"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 text-slate-600 hover:text-slate-900 rounded-md cursor-pointer"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <nav
                aria-label="Mobile navigation"
                className="flex-1 p-3 space-y-1"
              >
                {NAV_ITEMS.map((nav) => {
                  const Icon = nav.icon;
                  const isActive = activeTab === nav.id;
                  return (
                    <button
                      key={nav.id}
                      type="button"
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => selectTab(nav.id)}
                      className={`w-full flex items-center gap-3 px-3 py-3 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-blue-50 text-blue-800 font-semibold'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{nav.label}</span>
                    </button>
                  );
                })}
              </nav>
            </aside>
          </div>
        )}

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Contextual Bar */}
          <header className="h-14 lg:h-16 px-4 sm:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md cursor-pointer shrink-0"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </button>

              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="font-semibold text-slate-900 whitespace-nowrap truncate">
                  {activeNav.shortTitle}
                </span>
                <span
                  className="hidden sm:inline text-slate-300 shrink-0"
                  aria-hidden="true"
                >
                  ·
                </span>
                <span
                  className={`hidden sm:inline text-xs font-medium whitespace-nowrap shrink-0 tabular-nums ${
                    hasSyntheticItems ? 'text-violet-800' : 'text-blue-800'
                  }`}
                >
                  {hasSyntheticItems
                    ? `Provenance: Synthetic Demo (${items.length})`
                    : `Provenance: Public Corpus (${items.length})`}
                </span>
              </div>
            </div>

            <div className="shrink-0">
              {activeTab === 'corpus' ? (
                <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                  {serverHealth?.limits
                    ? `Calls: ${serverHealth.limits.instanceCallsToday}/${serverHealth.limits.perInstanceDailyCap} · Tok: ${(
                        serverHealth.limits.instanceTokensToday ?? 0
                      ).toLocaleString()}`
                    : 'Browser-local session'}
                </span>
              ) : activeTab === 'walkthrough' ? (
                <span className="hidden sm:inline text-xs text-slate-500 whitespace-nowrap">
                  Independent · No UC Affiliation
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => selectTab('corpus')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                >
                  <span>Corpus Workspace</span>
                </button>
              )}
            </div>
          </header>

          {/* Scrollable Workspace Canvas */}
          <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto space-y-5">
            {/* Fail-Closed IAP Notice when REQUIRE_IAP=true */}
            {serverHealth?.iapRequired &&
              serverHealth.iapVerificationImplemented === false && (
                <div
                  role="alert"
                  className="max-w-6xl rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950"
                >
                  <strong className="font-semibold">
                    Cloud IAP Fail-Closed Active:
                  </strong>{' '}
                  <code>REQUIRE_IAP=true</code> is enabled, and{' '}
                  <code>/api/analyze</code> currently refuses requests until
                  signed Cloud IAP JWT verification is implemented and tested.
                  Caller-supplied IAP headers are not trusted.
                </div>
              )}

            {/* Optional Researcher Access Gate Bar (only rendered when server sets RESEARCHER_ACCESS_CODE) */}
            {serverHealth?.authRequired && !serverHealth.iapRequired && (
              <div className="max-w-6xl rounded-lg border border-slate-300 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-slate-700">
                  <KeyRound
                    className="w-4 h-4 text-slate-500 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    <strong className="font-semibold text-slate-900">
                      Analysis Endpoint Access Code Active:
                    </strong>{' '}
                    Enter your shared researcher access code to run{' '}
                    <code className="font-mono">POST /api/analyze</code>. This
                    optional code protects only the analysis endpoint, not the
                    entire app.
                  </span>
                </div>
                <input
                  type="password"
                  aria-label="Researcher access code"
                  placeholder="Enter access code..."
                  value={researcherAccessCode}
                  onChange={(e) => setResearcherAccessCode(e.target.value)}
                  className="w-56 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>
            )}

            {apiError && (
              <div
                role="alert"
                className="max-w-6xl rounded-lg border border-red-200 bg-red-50 px-4 py-3 flex items-start justify-between gap-4 text-sm text-red-900"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle
                    className="w-4 h-4 text-red-700 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div>
                    <strong className="font-semibold">
                      Analysis / Workspace Notice:
                    </strong>{' '}
                    {apiError}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss error banner"
                  onClick={() => setApiError('')}
                  className="text-red-700 hover:text-red-900 p-1 rounded cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {activeTab === 'walkthrough' && (
              <MethodsWalkthroughView
                serverHealth={serverHealth}
                hasSyntheticItems={hasSyntheticItems}
                onGoToCorpus={() => selectTab('corpus')}
                onGoToEvaluation={() => selectTab('evaluation')}
              />
            )}

            {activeTab === 'corpus' && (
              <CorpusAnalysisView
                items={items}
                corpusMode={corpusMode}
                manifests={manifests}
                analysisRuns={analysisRuns}
                activeRunId={activeRunId}
                analysesById={analysesById}
                overridesById={effectiveOverridesById}
                reviewsByRun={reviewsByRun}
                legacyOverridesById={legacyOverridesById}
                correctionLog={correctionLog}
                allowedModels={allowedModels}
                model={model}
                promptVersion={promptVersion}
                analyzing={analyzing}
                batchProgress={batchProgress}
                intakeNotice={intakeNotice}
                draftSavedAt={draftSavedAt}
                serverHealth={serverHealth}
                onSelectRun={setActiveRunId}
                onModelChange={setModel}
                onPromptVersionChange={setPromptVersion}
                onAnalyzeItems={handleAnalyzeItems}
                onStopBatch={handleStopBatch}
                onResetSyntheticDemo={handleLoadSyntheticDemo}
                onClearForPublicCorpus={handleClearForPublicCorpus}
                onManualAdd={handleManualAdd}
                onOpenCsvMapper={handleOpenIntakeCsvMapper}
                onSaveOverride={handleSaveOverride}
                onConfirmAi={handleConfirmAi}
                onMaskItemPii={handleMaskItemPii}
                onDeleteItem={handleDeleteItem}
                onExportResults={(fmt) => setPendingExportFormat(fmt)}
                onOpenCorrectionLog={() => setShowCorrectionLogDrawer(true)}
                onSaveSnapshot={() => setPendingSensitiveExport('snapshot')}
                onLoadSnapshot={handleLoadSnapshot}
                onWipeLocalDraft={handleWipeLocalDraft}
              />
            )}

            {activeTab === 'comparisons' && (
              <ExploratoryComparisonsView
                summary={comparisonSummary}
                activeRun={activeRun}
                onGoToCorpus={() => selectTab('corpus')}
              />
            )}

            {activeTab === 'evaluation' && (
              <GoldSetEvaluationView
                humanDataset={goldHumanDataset}
                aiDataset={goldAiDataset}
                compareAiDataset={goldCompareAiDataset}
                evalNotice={evalNotice}
                summary={evalSummary}
                dualRunComparison={dualRunComparison}
                analysisRuns={analysisRuns}
                onOpenEvalCsvMapper={handleOpenEvalCsvMapper}
                onFreezeRunForEval={handleFreezeRunForEval}
                onLoadSyntheticDisagreement={handleLoadSyntheticDisagreement}
                onClearEvaluation={handleClearEvaluation}
                onClearCompareRun={() => setGoldCompareAiDataset(null)}
              />
            )}

            {activeTab === 'deployment' && (
              <DeploymentGovernanceView serverHealth={serverHealth} />
            )}
          </main>
        </div>

        {/* Interactive CSV Column Mapper Modal */}
        {csvMapperSession && (
          <CsvColumnMapperModal
            mode={csvMapperSession.mode}
            title={csvMapperSession.title}
            fileName={csvMapperSession.fileName}
            csvText={csvMapperSession.csvText}
            provenance={
              csvMapperSession.mode === 'intake'
                ? csvMapperSession.provenance
                : undefined
            }
            onCancel={() => setCsvMapperSession(null)}
            onConfirmIntake={handleConfirmIntakeCsv}
            onConfirmEvaluation={handleConfirmEvaluationCsv}
          />
        )}

        {/* Privacy-Conscious Results Export Modal */}
        {pendingExportFormat && (
          <ExportModal
            initialFormat={pendingExportFormat}
            items={items}
            activeRunLabel={
              activeRun
                ? `${activeRun.run_id} (${activeRun.model})`
                : 'No AI run selected'
            }
            onCancel={() => setPendingExportFormat(null)}
            onDownload={executeResultsExport}
          />
        )}

        {/* In-App Correction Log Drawer */}
        {showCorrectionLogDrawer && (
          <CorrectionLogDrawer
            entries={correctionLog}
            activeItemIds={items.map((it) => it.id)}
            onClose={() => setShowCorrectionLogDrawer(false)}
            onExport={(fmt) =>
              setPendingSensitiveExport(
                fmt === 'csv' ? 'correction_log_csv' : 'correction_log_json'
              )
            }
          />
        )}

        {/* Sensitive-Data Warning Modal for Snapshots & Correction Logs */}
        {pendingSensitiveExport && (
          <SensitiveExportModal
            kind={pendingSensitiveExport}
            itemCount={items.length}
            correctionLogCount={correctionLog.length}
            onCancel={() => setPendingSensitiveExport(null)}
            onConfirm={handleConfirmSensitiveExport}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}
