import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeExploratoryComparisons,
  computeFieldAgreement,
} from './analytics';
import {
  SYNTHETIC_DEMO_ITEMS,
  SYNTHETIC_GOLD_AI,
  SYNTHETIC_GOLD_HUMAN,
} from '../data/syntheticData';
import type {
  FeedbackItem,
  HumanOverrideRecord,
  ItemAnalysisResult,
} from '../shared/types';

test('computeExploratoryComparisons strictly excludes synthetic demo items and unreviewed flagged items', () => {
  const publicItems: FeedbackItem[] = [
    {
      id: 'PUB-1',
      provenance: 'public_corpus',
      source_family: 'reddit',
      public_url: 'https://example.invalid/1',
      publication_date: '2026-05-01',
      access_date: '2026-12-07',
      category: 'Cleaning',
      city: 'Bengaluru',
      excerpt: 'Valid analyzed excerpt',
    },
    {
      id: 'PUB-2',
      provenance: 'public_corpus',
      source_family: 'reddit',
      public_url: '',
      publication_date: '',
      access_date: '',
      category: '',
      city: '',
      excerpt: 'Flagged and unreviewed excerpt',
    },
    {
      id: 'PUB-3',
      provenance: 'public_corpus',
      source_family: 'forum',
      public_url: '',
      publication_date: '',
      access_date: '',
      category: 'Plumbing',
      city: '',
      excerpt: 'Flagged but human overridden excerpt',
    },
  ];

  const analyses: Record<string, ItemAnalysisResult> = {
    'SYNTH-DEMO-01': {
      item_id: 'SYNTH-DEMO-01',
      ok: true,
      validation_status: 'validated',
      ai_output: {
        item_id: 'SYNTH-DEMO-01',
        customer_need_or_trigger: 'x',
        expectation: 'x',
        service_outcome: 'x',
        subsequent_need: 'not_stated',
        choice_of_provider: 'not_stated',
        primary_theme: 'quality_or_defect',
        secondary_theme: 'none',
        explicitly_supported_city: 'Bengaluru',
        explicitly_supported_category: 'Cleaning',
        repeat_behaviour_evidence: 'not_stated',
        status_90_day: 'not_established',
        evidence_span: 'Booked',
        uncertainty: 'demo',
      },
    },
    'PUB-1': {
      item_id: 'PUB-1',
      ok: true,
      validation_status: 'validated',
      ai_output: {
        item_id: 'PUB-1',
        customer_need_or_trigger: 'x',
        expectation: 'x',
        service_outcome: 'x',
        subsequent_need: 'not_stated',
        choice_of_provider: 'not_stated',
        primary_theme: 'pricing_or_transparency',
        secondary_theme: 'none',
        explicitly_supported_city: 'Bengaluru',
        explicitly_supported_category: 'Cleaning',
        repeat_behaviour_evidence: 'not_stated',
        status_90_day: 'not_established',
        evidence_span: 'Valid analyzed excerpt',
        uncertainty: 'none',
      },
    },
    'PUB-2': {
      item_id: 'PUB-2',
      ok: true,
      validation_status: 'flagged_for_review',
      validation_errors: ['evidence_span mismatch'],
      ai_output: {
        item_id: 'PUB-2',
        customer_need_or_trigger: 'x',
        expectation: 'x',
        service_outcome: 'x',
        subsequent_need: 'not_stated',
        choice_of_provider: 'not_stated',
        primary_theme: 'quality_or_defect',
        secondary_theme: 'none',
        explicitly_supported_city: 'Pune',
        explicitly_supported_category: 'Cleaning',
        repeat_behaviour_evidence: 'not_stated',
        status_90_day: 'yes',
        evidence_span: 'not in text',
        uncertainty: 'bad span',
      },
    },
    'PUB-3': {
      item_id: 'PUB-3',
      ok: true,
      validation_status: 'flagged_for_review',
      validation_errors: ['bad span'],
      ai_output: null,
    },
  };

  const overrides: Record<string, HumanOverrideRecord> = {
    'PUB-3': {
      corrected: {
        primary_theme: 'rework_or_warranty',
        secondary_theme: 'none',
        status_90_day: 'not_established',
        explicitly_supported_category: 'Plumbing',
        explicitly_supported_city: 'not_stated',
        uncertainty: 'Reviewed by human',
      },
      reviewer_note: 'Approved after review',
      updated_at: '2026-12-07T00:00:00Z',
    },
  };

  const summary = computeExploratoryComparisons(
    [...SYNTHETIC_DEMO_ITEMS, ...publicItems],
    analyses,
    overrides
  );

  assert.equal(summary.excludedSyntheticCount, 3);
  assert.equal(summary.totalPublicItems, 3);
  assert.equal(summary.includedCount, 2); // PUB-1 + PUB-3
  assert.equal(summary.flaggedUnreviewedCount, 1); // PUB-2 excluded
  assert.equal(summary.statusCounts.yes, 0); // PUB-2's unreviewed 'yes' did not leak in
  assert.equal(summary.statusCounts.not_established, 2);
  assert.equal(summary.byCity.rows.length, 1);
  assert.equal(summary.byCity.rows[0].group, 'Bengaluru');
  assert.equal(summary.byCity.missingCount, 1); // PUB-3 has not_stated city
});

test('computeFieldAgreement computes exact denominators, unmatched IDs, and disagreements on synthetic gold fixture', () => {
  const result = computeFieldAgreement(SYNTHETIC_GOLD_HUMAN, SYNTHETIC_GOLD_AI);

  assert.equal(result.humanCount, 4);
  assert.equal(result.aiCount, 3);
  assert.equal(result.sharedCount, 3);
  assert.deepEqual(result.humanOnlyIds, ['SYNTH-EVAL-04']);
  assert.deepEqual(result.aiOnlyIds, []);

  const status90 = result.fieldStats.find((s) => s.field === 'status_90_day');
  assert.equal(status90?.agreed, 2);
  assert.equal(status90?.comparable, 3);

  const primary = result.fieldStats.find((s) => s.field === 'primary_theme');
  assert.equal(primary?.agreed, 1);
  assert.equal(primary?.comparable, 3);

  assert.equal(result.disagreements.length, 3);
});


test('blank evaluation labels are excluded per field while explicit unknown is comparable', () => {
 const base = {primary_theme:'',secondary_theme:'',status_90_day:'',explicitly_supported_category:'',explicitly_supported_city:'',notes:'',validation_status:''};
 const human = [{...base,item_id:'S1'}, {...base,item_id:'S2',secondary_theme:'none',explicitly_supported_city:'not_stated'}];
 const ai = [{...base,item_id:'S1',secondary_theme:'none',explicitly_supported_city:'not_stated'}, {...base,item_id:'S2',secondary_theme:'none',explicitly_supported_city:'not_stated'}];
 const result = computeFieldAgreement(human, ai);
 for (const field of ['secondary_theme','explicitly_supported_city']) {
   const stat=result.fieldStats.find(s=>s.field===field)!;
   assert.equal(stat.agreed,1); assert.equal(stat.comparable,1); assert.equal(stat.missingInput,1);
 }
 assert.equal(result.disagreements.length,0);
});

test('computeCohenKappa handles perfect agreement, single-class edge case, and small-sample warnings', async () => {
  const { computeCohenKappa, computeDualRunComparison } = await import('./analytics');

  const perfect = computeCohenKappa([
    ['yes', 'yes'],
    ['no', 'no'],
    ['yes', 'yes'],
    ['no', 'no'],
  ]);
  assert.equal(perfect.kappa, 1);
  assert.equal(perfect.smallSampleWarning, true);

  const singleClass = computeCohenKappa([
    ['yes', 'yes'],
    ['yes', 'yes'],
  ]);
  assert.equal(singleClass.kappa, null);
  assert.match(singleClass.label, /single class/);

  const agreement = computeFieldAgreement(SYNTHETIC_GOLD_HUMAN, SYNTHETIC_GOLD_AI);
  assert.equal(agreement.confusionMatrices.status_90_day.totalComparable, 3);
  assert.equal(agreement.confusionMatrices.primary_theme.totalComparable, 3);

  const delta = computeDualRunComparison(
    SYNTHETIC_GOLD_HUMAN,
    SYNTHETIC_GOLD_AI,
    SYNTHETIC_GOLD_HUMAN
  );
  const primaryDelta = delta.find((d) => d.field === 'primary_theme');
  assert.ok(primaryDelta && primaryDelta.deltaAgreed > 0);
});

test('needs_adjudication items are held out of exploratory comparisons until resolved', () => {
  const items: FeedbackItem[] = [
    {
      id: 'PUB-ADJ-1',
      provenance: 'public_corpus',
      source_family: 'reddit',
      public_url: '',
      publication_date: '',
      access_date: '',
      category: 'Cleaning',
      city: 'Pune',
      excerpt: 'Ambiguous post',
    },
  ];
  const overrides: Record<string, HumanOverrideRecord> = {
    'PUB-ADJ-1': {
      corrected: {
        primary_theme: 'other_or_unclear',
        secondary_theme: 'none',
        status_90_day: 'not_established',
        explicitly_supported_category: 'Cleaning',
        explicitly_supported_city: 'Pune',
        uncertainty: 'Needs second reviewer',
      },
      disposition: 'needs_adjudication',
      reviewer_note: 'Escalate',
      updated_at: '2026-12-08T00:00:00Z',
    },
  };
  const summary = computeExploratoryComparisons(items, {}, overrides);
  assert.equal(summary.includedCount, 0);
  assert.equal(summary.adjudicationPendingCount, 1);
});

