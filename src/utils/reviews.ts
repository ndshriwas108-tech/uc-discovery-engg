import type {
  AnalysisRun,
  CorrectionLogEntry,
  FeedbackItem,
  HumanOverrideRecord,
} from '../shared/types.ts';

export type ReviewsByRun = Record<string, Record<string, HumanOverrideRecord>>;

export interface HydratedReviewStores {
  reviewsByRun: ReviewsByRun;
  legacyOverridesById: Record<string, HumanOverrideRecord>;
}

export interface ItemHistorySummary {
  runReviewCount: number;
  hasLegacyReview: boolean;
  aiRunCount: number;
  correctionLogCount: number;
  totalHistoricalRecords: number;
}

export interface ArchivedReviewEntry {
  itemId: string;
  runId: string | null;
  record: HumanOverrideRecord;
}

type RawRecordWithOptionalItemId = HumanOverrideRecord & {
  item_id?: string;
};

function resolveItemIdForRecord(
  rawKey: string,
  linkedRunId: string,
  rec: RawRecordWithOptionalItemId
): string {
  if (typeof rec.item_id === 'string' && rec.item_id.trim()) {
    return rec.item_id.trim();
  }
  if (linkedRunId) {
    for (const sep of ['::', '|', '/']) {
      const prefix = `${linkedRunId}${sep}`;
      if (rawKey.startsWith(prefix) && rawKey.length > prefix.length) {
        return rawKey.slice(prefix.length);
      }
    }
  }
  return rawKey;
}

/**
 * Separates loaded review state into:
 * - run-scoped reviews keyed by (run_id, item_id)
 * - legacy item-keyed reviews that have no run_id
 *
 * Preserves older item-keyed reviews without automatically binding them to any AI run.
 */
export function hydrateReviewStores(
  rawOverridesById?: Record<string, HumanOverrideRecord> | null,
  rawReviewsByRun?: ReviewsByRun | null
): HydratedReviewStores {
  const reviewsByRun: ReviewsByRun = {};
  const legacyOverridesById: Record<string, HumanOverrideRecord> = {};

  if (rawReviewsByRun && typeof rawReviewsByRun === 'object') {
    for (const [runKey, byItem] of Object.entries(rawReviewsByRun)) {
      if (!runKey || !byItem || typeof byItem !== 'object' || Array.isArray(byItem)) {
        continue;
      }
      // Support flat composite-key maps (e.g., "RUN-1::ITEM-1" -> HumanOverrideRecord)
      if ('corrected' in byItem && typeof (byItem as { corrected?: unknown }).corrected === 'object') {
        const rec = byItem as unknown as RawRecordWithOptionalItemId;
        const linkedRunId =
          typeof rec.run_id === 'string' && rec.run_id.trim()
            ? rec.run_id.trim()
            : runKey.includes('::')
              ? runKey.split('::')[0]
              : runKey;
        const itemId = resolveItemIdForRecord(runKey, linkedRunId, rec);
        if (linkedRunId && itemId) {
          if (!reviewsByRun[linkedRunId]) reviewsByRun[linkedRunId] = {};
          const { item_id: _ignored, ...cleanRec } = rec;
          reviewsByRun[linkedRunId][itemId] = { ...cleanRec, run_id: linkedRunId };
        }
        continue;
      }

      if (!reviewsByRun[runKey]) {
        reviewsByRun[runKey] = {};
      }
      for (const [itemId, rec] of Object.entries(byItem)) {
        if (!rec || typeof rec !== 'object') continue;
        const { item_id: _ignored, ...cleanRec } = rec as RawRecordWithOptionalItemId;
        reviewsByRun[runKey][itemId] = { ...cleanRec, run_id: runKey };
      }
    }
  }

  if (rawOverridesById && typeof rawOverridesById === 'object') {
    for (const [rawKey, rec] of Object.entries(rawOverridesById)) {
      if (!rec || typeof rec !== 'object') continue;
      const typedRec = rec as RawRecordWithOptionalItemId;
      const linkedRunId =
        typeof typedRec.run_id === 'string' && typedRec.run_id.trim()
          ? typedRec.run_id.trim()
          : '';
      const { item_id: _ignored, ...cleanRec } = typedRec;
      if (linkedRunId) {
        const itemId = resolveItemIdForRecord(rawKey, linkedRunId, typedRec);
        if (!reviewsByRun[linkedRunId]) {
          reviewsByRun[linkedRunId] = {};
        }
        if (!reviewsByRun[linkedRunId][itemId]) {
          reviewsByRun[linkedRunId][itemId] = { ...cleanRec, run_id: linkedRunId };
        }
      } else {
        const itemId =
          typeof typedRec.item_id === 'string' && typedRec.item_id.trim()
            ? typedRec.item_id.trim()
            : rawKey;
        legacyOverridesById[itemId] = { ...cleanRec, run_id: undefined };
      }
    }
  }

  return { reviewsByRun, legacyOverridesById };
}

/**
 * Returns reviews applicable to the active AI run.
 * - When an AI run is selected, ONLY reviews explicitly linked to that run ID apply.
 *   Legacy item-keyed reviews with no run_id are NEVER automatically applied to an AI run.
 * - When no AI run is selected, returns the unlinked/manual item-keyed reviews.
 */
export function getEffectiveReviewsForRun(
  activeRunId: string | null,
  reviewsByRun: ReviewsByRun,
  legacyOverridesById: Record<string, HumanOverrideRecord>
): Record<string, HumanOverrideRecord> {
  if (activeRunId) {
    return reviewsByRun[activeRunId] ? { ...reviewsByRun[activeRunId] } : {};
  }
  return { ...legacyOverridesById };
}

/**
 * Records a human review without overwriting reviews from other runs or older item-keyed reviews.
 */
export function recordHumanReview(params: {
  activeRunId: string | null;
  itemId: string;
  record: HumanOverrideRecord;
  reviewsByRun: ReviewsByRun;
  legacyOverridesById: Record<string, HumanOverrideRecord>;
}): HydratedReviewStores {
  const { activeRunId, itemId, record, reviewsByRun, legacyOverridesById } =
    params;

  if (activeRunId) {
    const existingRunReviews = reviewsByRun[activeRunId] || {};
    return {
      reviewsByRun: {
        ...reviewsByRun,
        [activeRunId]: {
          ...existingRunReviews,
          [itemId]: {
            ...record,
            run_id: activeRunId,
            source_item_archived: false,
            source_item_archived_at: undefined,
          },
        },
      },
      legacyOverridesById,
    };
  }

  return {
    reviewsByRun,
    legacyOverridesById: {
      ...legacyOverridesById,
      [itemId]: {
        ...record,
        run_id: undefined,
        source_item_archived: false,
        source_item_archived_at: undefined,
      },
    },
  };
}

/**
 * Counts preserved historical records associated with an item before removal
 * so the confirmation dialog can clearly disclose what stays archived.
 */
export function summarizeItemHistory(
  itemId: string,
  analysisRuns: AnalysisRun[],
  reviewsByRun: ReviewsByRun,
  legacyOverridesById: Record<string, HumanOverrideRecord>,
  correctionLog: CorrectionLogEntry[]
): ItemHistorySummary {
  let runReviewCount = 0;
  for (const byItem of Object.values(reviewsByRun)) {
    if (byItem && byItem[itemId]) {
      runReviewCount += 1;
    }
  }
  const hasLegacyReview = Boolean(legacyOverridesById[itemId]);
  let aiRunCount = 0;
  for (const run of analysisRuns) {
    if (run.results_by_id && run.results_by_id[itemId]) {
      aiRunCount += 1;
    }
  }
  const correctionLogCount = correctionLog.filter(
    (entry) => entry.item_id === itemId
  ).length;

  return {
    runReviewCount,
    hasLegacyReview,
    aiRunCount,
    correctionLogCount,
    totalHistoricalRecords:
      runReviewCount +
      (hasLegacyReview ? 1 : 0) +
      aiRunCount +
      correctionLogCount,
  };
}

/**
 * Removes an item from the active corpus list while preserving all run-specific
 * reviews, legacy unlinked reviews, and append-only correction history in an
 * explicitly archived/orphaned state.
 */
export function deleteItemPreservingHistory(params: {
  itemId: string;
  items: FeedbackItem[];
  reviewsByRun: ReviewsByRun;
  legacyOverridesById: Record<string, HumanOverrideRecord>;
  correctionLog: CorrectionLogEntry[];
  archivedAt?: string;
}): {
  items: FeedbackItem[];
  reviewsByRun: ReviewsByRun;
  legacyOverridesById: Record<string, HumanOverrideRecord>;
  correctionLog: CorrectionLogEntry[];
} {
  const {
    itemId,
    items,
    reviewsByRun,
    legacyOverridesById,
    correctionLog,
    archivedAt = new Date().toISOString(),
  } = params;

  const nextItems = items.filter((it) => it.id !== itemId);

  const nextReviewsByRun: ReviewsByRun = {};
  for (const [runId, byItem] of Object.entries(reviewsByRun)) {
    if (byItem[itemId]) {
      nextReviewsByRun[runId] = {
        ...byItem,
        [itemId]: {
          ...byItem[itemId],
          source_item_archived: true,
          source_item_archived_at:
            byItem[itemId].source_item_archived_at || archivedAt,
        },
      };
    } else {
      nextReviewsByRun[runId] = byItem;
    }
  }

  const nextLegacyOverridesById = legacyOverridesById[itemId]
    ? {
        ...legacyOverridesById,
        [itemId]: {
          ...legacyOverridesById[itemId],
          source_item_archived: true,
          source_item_archived_at:
            legacyOverridesById[itemId].source_item_archived_at || archivedAt,
        },
      }
    : legacyOverridesById;

  return {
    items: nextItems,
    reviewsByRun: nextReviewsByRun,
    legacyOverridesById: nextLegacyOverridesById,
    correctionLog,
  };
}

/**
 * Returns all saved human reviews whose source item is no longer active
 * in the current corpus list, sorted most-recently updated first.
 */
export function getOrphanedHistoricalReviews(
  activeItems: FeedbackItem[],
  reviewsByRun: ReviewsByRun,
  legacyOverridesById: Record<string, HumanOverrideRecord>
): ArchivedReviewEntry[] {
  const activeIds = new Set(activeItems.map((it) => it.id));
  const archived: ArchivedReviewEntry[] = [];

  for (const [runId, byItem] of Object.entries(reviewsByRun)) {
    if (!byItem) continue;
    for (const [itemId, record] of Object.entries(byItem)) {
      if (!activeIds.has(itemId)) {
        archived.push({ itemId, runId, record });
      }
    }
  }

  for (const [itemId, record] of Object.entries(legacyOverridesById)) {
    if (!activeIds.has(itemId)) {
      archived.push({ itemId, runId: null, record });
    }
  }

  return archived.sort((a, b) =>
    (b.record.updated_at || '').localeCompare(a.record.updated_at || '')
  );
}
