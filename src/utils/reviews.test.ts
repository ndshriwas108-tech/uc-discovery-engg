import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteItemPreservingHistory,
  getEffectiveReviewsForRun,
  getOrphanedHistoricalReviews,
  hydrateReviewStores,
  recordHumanReview,
  summarizeItemHistory,
} from './reviews.ts';
import { computeExploratoryComparisons } from './analytics.ts';
import type {
  AnalysisRun,
  CorrectionLogEntry,
  FeedbackItem,
  HumanOverrideRecord,
} from '../shared/types.ts';

function makeReview(
  theme: HumanOverrideRecord['corrected']['primary_theme'],
  runId?: string,
  note = 'note'
): HumanOverrideRecord {
  return {
    corrected: {
      primary_theme: theme,
      secondary_theme: 'none',
      status_90_day: 'not_established',
      explicitly_supported_category: 'Cleaning',
      explicitly_supported_city: 'Bengaluru',
      uncertainty: 'none',
    },
    disposition: 'overridden',
    run_id: runId,
    reviewer_note: note,
    updated_at: '2026-12-08T00:00:00Z',
  };
}

function makeItem(id: string): FeedbackItem {
  return {
    id,
    provenance: 'public_corpus',
    source_family: 'public_forum',
    public_url: '',
    publication_date: '2026-11-01',
    access_date: '2026-12-08',
    category: 'Cleaning',
    city: 'Bengaluru',
    excerpt: `Public feedback excerpt for ${id}.`,
  };
}

test('legacy reviews with no run_id are preserved and never auto-applied to an AI run', () => {
  const legacy = {
    'ITEM-1': makeReview('pricing_or_transparency', undefined),
    'ITEM-2': makeReview('quality_or_defect', 'RUN-A'),
  };

  const hydrated = hydrateReviewStores(legacy, undefined);
  assert.ok(hydrated.legacyOverridesById['ITEM-1']);
  assert.equal(hydrated.legacyOverridesById['ITEM-2'], undefined);
  assert.equal(
    hydrated.reviewsByRun['RUN-A']?.['ITEM-2']?.corrected.primary_theme,
    'quality_or_defect'
  );

  // When RUN-A is active, ITEM-1's legacy unlinked review MUST NOT apply
  const forRunA = getEffectiveReviewsForRun(
    'RUN-A',
    hydrated.reviewsByRun,
    hydrated.legacyOverridesById
  );
  assert.equal(forRunA['ITEM-1'], undefined);
  assert.equal(forRunA['ITEM-2']?.corrected.primary_theme, 'quality_or_defect');

  // When RUN-B is active, neither RUN-A's review nor legacy ITEM-1 applies
  const forRunB = getEffectiveReviewsForRun(
    'RUN-B',
    hydrated.reviewsByRun,
    hydrated.legacyOverridesById
  );
  assert.equal(forRunB['ITEM-1'], undefined);
  assert.equal(forRunB['ITEM-2'], undefined);

  // When no AI run is active, legacy unlinked review remains inspectable
  const forManual = getEffectiveReviewsForRun(
    null,
    hydrated.reviewsByRun,
    hydrated.legacyOverridesById
  );
  assert.equal(
    forManual['ITEM-1']?.corrected.primary_theme,
    'pricing_or_transparency'
  );
});

test('saving a review on a new run links to that run and preserves earlier runs and legacy reviews', () => {
  const legacyOverridesById = {
    'ITEM-1': makeReview('pricing_or_transparency', undefined),
  };
  const step1 = recordHumanReview({
    activeRunId: 'RUN-1',
    itemId: 'ITEM-1',
    record: makeReview('quality_or_defect'),
    reviewsByRun: {},
    legacyOverridesById,
  });

  const step2 = recordHumanReview({
    activeRunId: 'RUN-2',
    itemId: 'ITEM-1',
    record: makeReview('scheduling_or_delay'),
    reviewsByRun: step1.reviewsByRun,
    legacyOverridesById: step1.legacyOverridesById,
  });

  assert.equal(
    step2.reviewsByRun['RUN-1']['ITEM-1'].corrected.primary_theme,
    'quality_or_defect'
  );
  assert.equal(step2.reviewsByRun['RUN-1']['ITEM-1'].run_id, 'RUN-1');
  assert.equal(
    step2.reviewsByRun['RUN-2']['ITEM-1'].corrected.primary_theme,
    'scheduling_or_delay'
  );
  assert.equal(step2.reviewsByRun['RUN-2']['ITEM-1'].run_id, 'RUN-2');
  assert.equal(
    step2.legacyOverridesById['ITEM-1'].corrected.primary_theme,
    'pricing_or_transparency'
  );
});

test('deleting an item preserves run-specific reviews, legacy reviews, and correction history in archived state', () => {
  const items = [makeItem('PUB-1'), makeItem('PUB-2')];
  const reviewsByRun = {
    'RUN-1': {
      'PUB-1': makeReview('quality_or_defect', 'RUN-1', 'run 1 review'),
      'PUB-2': makeReview('repeat_booking_driver', 'RUN-1', 'still active'),
    },
    'RUN-2': {
      'PUB-1': makeReview('scheduling_or_delay', 'RUN-2', 'run 2 review'),
    },
  };
  const legacyOverridesById = {
    'PUB-1': makeReview('pricing_or_transparency', undefined, 'legacy review'),
  };
  const analysisRuns: AnalysisRun[] = [
    {
      run_id: 'RUN-1',
      model: 'gemini-3.5-flash-lite',
      prompt_version: 'v1.0-strict-grounded',
      created_at: '2026-12-08T00:00:00Z',
      provenance: 'public_corpus',
      results_by_id: {
        'PUB-1': { item_id: 'PUB-1', ok: true, validation_status: 'validated' },
      },
      token_usage: { promptTokens: 10, outputTokens: 10, totalTokens: 20 },
      attempted_calls: 1,
    },
  ];
  const correctionLog: CorrectionLogEntry[] = [
    {
      timestamp: '2026-12-08T00:10:00Z',
      item_id: 'PUB-1',
      provenance: 'public_corpus',
      disposition: 'overridden',
      run_id: 'RUN-1',
      changed_fields: [
        {
          field: 'primary_theme',
          original_ai: 'other_or_unclear',
          human_override: 'quality_or_defect',
        },
      ],
      reviewer_note: 'run 1 audit note',
    },
    {
      timestamp: '2026-12-08T00:20:00Z',
      item_id: 'PUB-1',
      provenance: 'public_corpus',
      disposition: 'overridden',
      run_id: 'RUN-2',
      changed_fields: [],
      reviewer_note: 'run 2 audit note',
    },
  ];

  // Summary accurately counts all historical records prior to deletion
  const summary = summarizeItemHistory(
    'PUB-1',
    analysisRuns,
    reviewsByRun,
    legacyOverridesById,
    correctionLog
  );
  assert.equal(summary.runReviewCount, 2);
  assert.equal(summary.hasLegacyReview, true);
  assert.equal(summary.aiRunCount, 1);
  assert.equal(summary.correctionLogCount, 2);
  assert.equal(summary.totalHistoricalRecords, 6);

  // Deleting PUB-1 removes it from active items but preserves every review and correction log entry
  const afterDelete = deleteItemPreservingHistory({
    itemId: 'PUB-1',
    items,
    reviewsByRun,
    legacyOverridesById,
    correctionLog,
    archivedAt: '2026-12-08T01:00:00Z',
  });

  assert.deepEqual(
    afterDelete.items.map((it) => it.id),
    ['PUB-2']
  );

  // Run-specific reviews for PUB-1 remain intact and marked archived
  assert.equal(
    afterDelete.reviewsByRun['RUN-1']['PUB-1'].corrected.primary_theme,
    'quality_or_defect'
  );
  assert.equal(
    afterDelete.reviewsByRun['RUN-1']['PUB-1'].source_item_archived,
    true
  );
  assert.equal(
    afterDelete.reviewsByRun['RUN-1']['PUB-1'].source_item_archived_at,
    '2026-12-08T01:00:00Z'
  );
  assert.equal(
    afterDelete.reviewsByRun['RUN-2']['PUB-1'].corrected.primary_theme,
    'scheduling_or_delay'
  );
  assert.equal(
    afterDelete.reviewsByRun['RUN-2']['PUB-1'].source_item_archived,
    true
  );

  // Active item PUB-2 review is unaffected
  assert.equal(
    afterDelete.reviewsByRun['RUN-1']['PUB-2'].source_item_archived,
    undefined
  );

  // Legacy unlinked review for PUB-1 remains intact and marked archived
  assert.equal(
    afterDelete.legacyOverridesById['PUB-1'].reviewer_note,
    'legacy review'
  );
  assert.equal(
    afterDelete.legacyOverridesById['PUB-1'].source_item_archived,
    true
  );

  // Append-only correction log is completely untouched
  assert.equal(afterDelete.correctionLog.length, 2);
  assert.equal(afterDelete.correctionLog[0].item_id, 'PUB-1');
  assert.equal(afterDelete.correctionLog[1].run_id, 'RUN-2');

  // Orphaned/archived helper surfaces all 3 preserved reviews for PUB-1 and excludes active PUB-2
  const orphaned = getOrphanedHistoricalReviews(
    afterDelete.items,
    afterDelete.reviewsByRun,
    afterDelete.legacyOverridesById
  );
  assert.equal(orphaned.length, 3);
  assert.ok(orphaned.every((entry) => entry.itemId === 'PUB-1'));
  assert.deepEqual(
    orphaned.map((e) => e.runId).sort(),
    ['RUN-1', 'RUN-2', null].sort()
  );

  // Active exploratory comparisons exclude deleted PUB-1 while counting remaining active items
  const effectiveRun1 = getEffectiveReviewsForRun(
    'RUN-1',
    afterDelete.reviewsByRun,
    afterDelete.legacyOverridesById
  );
  const comparisons = computeExploratoryComparisons(
    afterDelete.items,
    analysisRuns[0].results_by_id,
    effectiveRun1
  );
  assert.equal(comparisons.totalPublicItems, 1);
  assert.equal(comparisons.includedCount, 1);
});
