import type {
  AnalysisRun,
  CorrectionLogEntry,
  EvaluationRow,
  FeedbackItem,
  FrozenEvaluationDataset,
  HumanOverrideRecord,
  IntakeManifest,
  WorkspaceSnapshot,
  WorkspaceSnapshotVersion,
} from '../shared/types.ts';
import { computeContentFingerprint } from './pii.ts';
import { hydrateReviewStores } from './reviews.ts';
import type { ReviewsByRun } from './reviews.ts';

const DB_NAME = 'repeat_signals_local_v1';
const STORE_NAME = 'workspace_drafts';
const DRAFT_KEY = 'active_session';

const SUPPORTED_SNAPSHOT_VERSIONS: ReadonlySet<string> = new Set([
  'repeat-signals-workspace-v1',
  'repeat-signals-workspace-v2',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidHumanOverrideRecord(value: unknown): value is HumanOverrideRecord {
  if (!isPlainObject(value)) return false;
  if (!isPlainObject(value.corrected)) return false;
  return true;
}

function isValidFeedbackItem(value: unknown): value is FeedbackItem {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.excerpt === 'string'
  );
}

function isValidAnalysisRun(value: unknown): value is AnalysisRun {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.run_id === 'string' &&
    value.run_id.trim().length > 0 &&
    isPlainObject(value.results_by_id)
  );
}

function isValidCorrectionLogEntry(value: unknown): value is CorrectionLogEntry {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.item_id === 'string' &&
    value.item_id.trim().length > 0 &&
    Array.isArray(value.changed_fields)
  );
}

function validateFlatOverrideMap(
  value: unknown,
  fieldName: string
): { ok: true; map: Record<string, HumanOverrideRecord> } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: true, map: {} };
  }
  if (!isPlainObject(value)) {
    return { ok: false, error: `Snapshot field "${fieldName}" must be an object.` };
  }
  const map: Record<string, HumanOverrideRecord> = {};
  for (const [k, v] of Object.entries(value)) {
    if (!isValidHumanOverrideRecord(v)) {
      return {
        ok: false,
        error: `Snapshot field "${fieldName}" contains an invalid review record for "${k}".`,
      };
    }
    map[k] = v;
  }
  return { ok: true, map };
}

function validateReviewsByRunMap(
  value: unknown,
  fieldName: string
): { ok: true; map: ReviewsByRun } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: true, map: {} };
  }
  if (!isPlainObject(value)) {
    return { ok: false, error: `Snapshot field "${fieldName}" must be an object.` };
  }
  const map: ReviewsByRun = {};
  for (const [outerKey, outerVal] of Object.entries(value)) {
    if (!isPlainObject(outerVal)) {
      return {
        ok: false,
        error: `Snapshot field "${fieldName}" contains an invalid entry for "${outerKey}".`,
      };
    }
    // Support either flat composite-keyed records ("RUN-1::ITEM-1" -> HumanOverrideRecord)
    // or nested maps ("RUN-1" -> { "ITEM-1": HumanOverrideRecord }).
    if (isValidHumanOverrideRecord(outerVal)) {
      const rec = outerVal as HumanOverrideRecord & { item_id?: string };
      const runId =
        typeof rec.run_id === 'string' && rec.run_id.trim()
          ? rec.run_id.trim()
          : outerKey.includes('::')
            ? outerKey.split('::')[0]
            : '';
      const itemId =
        typeof rec.item_id === 'string' && rec.item_id.trim()
          ? rec.item_id.trim()
          : outerKey.includes('::')
            ? outerKey.slice(outerKey.indexOf('::') + 2)
            : '';
      if (!runId || !itemId) {
        return {
          ok: false,
          error: `Snapshot field "${fieldName}" entry "${outerKey}" is missing a run or item identifier.`,
        };
      }
      if (!map[runId]) map[runId] = {};
      const { item_id: _ignored, ...cleanRec } = rec;
      map[runId][itemId] = { ...cleanRec, run_id: runId };
      continue;
    }

    if (!map[outerKey]) map[outerKey] = {};
    for (const [itemId, rec] of Object.entries(outerVal)) {
      if (!isValidHumanOverrideRecord(rec)) {
        return {
          ok: false,
          error: `Snapshot field "${fieldName}.${outerKey}" contains an invalid review record for "${itemId}".`,
        };
      }
      map[outerKey][itemId] = { ...rec, run_id: outerKey };
    }
  }
  return { ok: true, map };
}

export function buildFrozenDataset(params: {
  label: string;
  provenance: FrozenEvaluationDataset['provenance'];
  rows: EvaluationRow[];
  duplicateIds?: string[];
  missingIdCount?: number;
}): FrozenEvaluationDataset {
  const canonical = JSON.stringify(
    params.rows.map((r) => ({
      item_id: r.item_id,
      primary_theme: r.primary_theme,
      secondary_theme: r.secondary_theme,
      status_90_day: r.status_90_day,
      explicitly_supported_category: r.explicitly_supported_category,
      explicitly_supported_city: r.explicitly_supported_city,
    }))
  );
  const checksum = computeContentFingerprint(canonical);
  return {
    dataset_id: `DS-${checksum.slice(0, 8).toUpperCase()}`,
    label: params.label,
    provenance: params.provenance,
    checksum,
    loaded_at: new Date().toISOString(),
    rows: params.rows.map((r) => ({ ...r })),
    duplicateIds: [...(params.duplicateIds || [])],
    missingIdCount: params.missingIdCount || 0,
  };
}

export function serializeWorkspaceSnapshot(
  snapshot: Omit<WorkspaceSnapshot, 'schema_version' | 'saved_at' | 'disclaimer'>
): string {
  const payload: WorkspaceSnapshot = {
    schema_version: 'repeat-signals-workspace-v2',
    saved_at: new Date().toISOString(),
    disclaimer:
      'Repeat Signals local workspace snapshot. Independent of Urban Company. Contains exploratory research data; verify de-identification before sharing.',
    ...snapshot,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseWorkspaceSnapshot(rawJson: string): {
  ok: true;
  snapshot: WorkspaceSnapshot;
} | {
  ok: false;
  error: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Snapshot file is not valid JSON.' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'Snapshot root must be a JSON object.' };
  }

  const schemaVersion = parsed.schema_version;
  if (
    typeof schemaVersion !== 'string' ||
    !SUPPORTED_SNAPSHOT_VERSIONS.has(schemaVersion)
  ) {
    return {
      ok: false,
      error: `Unsupported snapshot schema_version "${String(
        schemaVersion ?? ''
      )}". Expected "repeat-signals-workspace-v1" or "repeat-signals-workspace-v2".`,
    };
  }

  if (!Array.isArray(parsed.items)) {
    return { ok: false, error: 'Snapshot is missing a valid items array.' };
  }
  for (let i = 0; i < parsed.items.length; i += 1) {
    if (!isValidFeedbackItem(parsed.items[i])) {
      return {
        ok: false,
        error: `Snapshot items[${i}] is invalid (expected an object with string id and excerpt).`,
      };
    }
  }

  if (
    parsed.corpus_mode !== undefined &&
    parsed.corpus_mode !== 'synthetic_demo' &&
    parsed.corpus_mode !== 'public_corpus'
  ) {
    return {
      ok: false,
      error: `Snapshot has invalid corpus_mode "${String(parsed.corpus_mode)}".`,
    };
  }

  if (parsed.manifests !== undefined && !Array.isArray(parsed.manifests)) {
    return { ok: false, error: 'Snapshot field "manifests" must be an array.' };
  }

  if (parsed.analysis_runs !== undefined) {
    if (!Array.isArray(parsed.analysis_runs)) {
      return {
        ok: false,
        error: 'Snapshot field "analysis_runs" must be an array.',
      };
    }
    for (let i = 0; i < parsed.analysis_runs.length; i += 1) {
      if (!isValidAnalysisRun(parsed.analysis_runs[i])) {
        return {
          ok: false,
          error: `Snapshot analysis_runs[${i}] is invalid (expected object with string run_id and results_by_id).`,
        };
      }
    }
  }

  if (parsed.correction_log !== undefined) {
    if (!Array.isArray(parsed.correction_log)) {
      return {
        ok: false,
        error: 'Snapshot field "correction_log" must be an array.',
      };
    }
    for (let i = 0; i < parsed.correction_log.length; i += 1) {
      if (!isValidCorrectionLogEntry(parsed.correction_log[i])) {
        return {
          ok: false,
          error: `Snapshot correction_log[${i}] is invalid (expected object with string item_id and changed_fields array).`,
        };
      }
    }
  }

  // Validate and collect flat/legacy review maps (v1 overrides_by_id + v2 legacy_overrides_by_id)
  const overridesCheck = validateFlatOverrideMap(
    parsed.overrides_by_id,
    'overrides_by_id'
  );
  if (!overridesCheck.ok) return overridesCheck;

  const legacyOverridesCheck = validateFlatOverrideMap(
    parsed.legacy_overrides_by_id,
    'legacy_overrides_by_id'
  );
  if (!legacyOverridesCheck.ok) return legacyOverridesCheck;

  // Validate and collect run-scoped review maps across v1 and v2 snapshot variants
  const runMapAliases = [
    'reviews_by_run',
    'overrides_by_run',
    'overrides_by_run_id',
    'run_overrides_by_id',
  ] as const;

  const mergedRunReviews: ReviewsByRun = {};
  for (const fieldName of runMapAliases) {
    const check = validateReviewsByRunMap(parsed[fieldName], fieldName);
    if (!check.ok) return check;
    for (const [runId, byItem] of Object.entries(check.map)) {
      if (!mergedRunReviews[runId]) mergedRunReviews[runId] = {};
      for (const [itemId, rec] of Object.entries(byItem)) {
        mergedRunReviews[runId][itemId] = rec;
      }
    }
  }

  const combinedFlatOverrides: Record<string, HumanOverrideRecord> = {
    ...legacyOverridesCheck.map,
    ...overridesCheck.map,
  };

  const hydrated = hydrateReviewStores(combinedFlatOverrides, mergedRunReviews);

  return {
    ok: true,
    snapshot: {
      schema_version: schemaVersion as WorkspaceSnapshotVersion,
      saved_at: typeof parsed.saved_at === 'string' ? parsed.saved_at : '',
      disclaimer:
        typeof parsed.disclaimer === 'string' ? parsed.disclaimer : '',
      corpus_mode:
        parsed.corpus_mode === 'public_corpus'
          ? 'public_corpus'
          : 'synthetic_demo',
      items: parsed.items as FeedbackItem[],
      manifests: (parsed.manifests as IntakeManifest[] | undefined) ?? [],
      analysis_runs: (parsed.analysis_runs as AnalysisRun[] | undefined) ?? [],
      active_run_id:
        typeof parsed.active_run_id === 'string' ? parsed.active_run_id : null,
      overrides_by_id: hydrated.legacyOverridesById,
      reviews_by_run: hydrated.reviewsByRun,
      correction_log:
        (parsed.correction_log as CorrectionLogEntry[] | undefined) ?? [],
      gold_human_dataset:
        (parsed.gold_human_dataset as FrozenEvaluationDataset | null) ?? null,
      gold_ai_dataset:
        (parsed.gold_ai_dataset as FrozenEvaluationDataset | null) ?? null,
      gold_compare_ai_dataset:
        (parsed.gold_compare_ai_dataset as FrozenEvaluationDataset | null) ??
        null,
    },
  };
}

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLocalDraft(
  snapshot: WorkspaceSnapshot
): Promise<boolean> {
  const db = await openDraftDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(snapshot, DRAFT_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadLocalDraft(): Promise<WorkspaceSnapshot | null> {
  const db = await openDraftDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(DRAFT_KEY);
      req.onsuccess = () => {
        db.close();
        const val = req.result as WorkspaceSnapshot | undefined;
        if (
          val &&
          typeof val.schema_version === 'string' &&
          SUPPORTED_SNAPSHOT_VERSIONS.has(val.schema_version)
        ) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function clearLocalDraft(): Promise<boolean> {
  const db = await openDraftDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(DRAFT_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}
