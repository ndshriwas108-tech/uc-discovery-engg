import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFrozenDataset,
  clearLocalDraft,
  loadLocalDraft,
  parseWorkspaceSnapshot,
  saveLocalDraft,
  serializeWorkspaceSnapshot,
} from './storage.ts';
import {
  SYNTHETIC_DEMO_ITEMS,
  SYNTHETIC_GOLD_AI,
  SYNTHETIC_GOLD_HUMAN,
} from '../data/syntheticData.ts';
import type { CorrectionLogEntry, HumanOverrideRecord } from '../shared/types.ts';

function sampleReview(
  theme: HumanOverrideRecord['corrected']['primary_theme'],
  runId?: string,
  note = 'verified'
): HumanOverrideRecord {
  return {
    corrected: {
      primary_theme: theme,
      secondary_theme: 'none',
      status_90_day: 'yes',
      explicitly_supported_category: 'AC Repair',
      explicitly_supported_city: 'Bengaluru',
      uncertainty: 'none',
    },
    disposition: 'overridden',
    run_id: runId,
    reviewer_note: note,
    updated_at: '2026-12-08T00:00:00Z',
  };
}

function sampleCorrection(
  itemId: string,
  runId?: string
): CorrectionLogEntry {
  return {
    timestamp: '2026-12-08T00:05:00Z',
    item_id: itemId,
    provenance: 'public_corpus',
    disposition: 'overridden',
    run_id: runId,
    model: 'gemini-3.5-flash-lite',
    prompt_version: 'v1.0-strict-grounded',
    changed_fields: [
      {
        field: 'primary_theme',
        original_ai: 'other_or_unclear',
        human_override: 'repeat_booking_driver',
      },
    ],
    reviewer_note: 'Explicit repeat booking mention.',
  };
}

test('buildFrozenDataset creates deterministic checksum and clones rows immutably', () => {
  const sourceRows = SYNTHETIC_GOLD_HUMAN.map((r) => ({ ...r }));
  const ds1 = buildFrozenDataset({
    label: 'Gold V1',
    provenance: 'explicitly_synthetic_example',
    rows: sourceRows,
  });
  const ds2 = buildFrozenDataset({
    label: 'Gold V1',
    provenance: 'explicitly_synthetic_example',
    rows: SYNTHETIC_GOLD_HUMAN,
  });

  assert.equal(ds1.checksum, ds2.checksum);
  assert.equal(ds1.dataset_id, ds2.dataset_id);
  assert.match(ds1.dataset_id, /^DS-[0-9A-F]{8}$/);

  // Mutating original input array must not mutate frozen dataset
  sourceRows[0].primary_theme = 'other_or_unclear';
  assert.notEqual(ds1.rows[0].primary_theme, 'other_or_unclear');
});

test('workspace snapshot round-trips v2 format cleanly with run reviews, legacy reviews, and correction log', () => {
  const human = buildFrozenDataset({
    label: 'Human',
    provenance: 'explicitly_synthetic_example',
    rows: SYNTHETIC_GOLD_HUMAN,
  });
  const ai = buildFrozenDataset({
    label: 'AI',
    provenance: 'explicitly_synthetic_example',
    rows: SYNTHETIC_GOLD_AI,
  });

  const json = serializeWorkspaceSnapshot({
    corpus_mode: 'synthetic_demo',
    items: SYNTHETIC_DEMO_ITEMS,
    manifests: [],
    analysis_runs: [],
    active_run_id: 'RUN-TEST-1',
    overrides_by_id: {
      'SYNTH-DEMO-02': sampleReview('pricing_or_transparency', undefined, 'legacy manual'),
    },
    reviews_by_run: {
      'RUN-TEST-1': {
        'SYNTH-DEMO-01': sampleReview('repeat_booking_driver', 'RUN-TEST-1', 'run linked'),
      },
    },
    correction_log: [sampleCorrection('SYNTH-DEMO-01', 'RUN-TEST-1')],
    gold_human_dataset: human,
    gold_ai_dataset: ai,
    gold_compare_ai_dataset: null,
  });

  const parsed = parseWorkspaceSnapshot(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.snapshot.schema_version, 'repeat-signals-workspace-v2');
    assert.equal(parsed.snapshot.items.length, 3);
    assert.equal(parsed.snapshot.gold_human_dataset?.dataset_id, human.dataset_id);
    assert.equal(
      parsed.snapshot.reviews_by_run?.['RUN-TEST-1']?.['SYNTH-DEMO-01']?.run_id,
      'RUN-TEST-1'
    );
    assert.equal(
      parsed.snapshot.overrides_by_id['SYNTH-DEMO-02']?.reviewer_note,
      'legacy manual'
    );
    assert.equal(parsed.snapshot.correction_log.length, 1);
    assert.equal(parsed.snapshot.correction_log[0].run_id, 'RUN-TEST-1');
  }
});

test('v1 snapshot import preserves legacy item-keyed reviews, run-linked reviews, and correction log', () => {
  const v1Payload = {
    schema_version: 'repeat-signals-workspace-v1',
    saved_at: '2026-12-01T10:00:00Z',
    disclaimer: 'v1 snapshot',
    corpus_mode: 'public_corpus',
    items: [
      {
        id: 'PUB-101',
        provenance: 'public_corpus',
        source_family: 'public_forum',
        public_url: '',
        publication_date: '2026-11-01',
        access_date: '2026-12-01',
        category: 'AC Repair',
        city: 'Bengaluru',
        excerpt: 'Booked AC service twice and both visits were punctual.',
      },
    ],
    manifests: [],
    analysis_runs: [
      {
        run_id: 'RUN-V1-001',
        model: 'gemini-3.5-flash-lite',
        prompt_version: 'v1.0-strict-grounded',
        created_at: '2026-12-01T10:01:00Z',
        provenance: 'public_corpus',
        results_by_id: {},
        token_usage: { promptTokens: 0, outputTokens: 0, totalTokens: 0 },
        attempted_calls: 0,
      },
    ],
    active_run_id: 'RUN-V1-001',
    overrides_by_id: {
      'PUB-LEGACY': sampleReview('pricing_or_transparency', undefined, 'unlinked v1 review'),
      'PUB-101': sampleReview('repeat_booking_driver', 'RUN-V1-001', 'tagged v1 run review'),
    },
    correction_log: [
      sampleCorrection('PUB-LEGACY', undefined),
      sampleCorrection('PUB-101', 'RUN-V1-001'),
    ],
    gold_human_dataset: null,
    gold_ai_dataset: null,
    gold_compare_ai_dataset: null,
  };

  const parsed = parseWorkspaceSnapshot(JSON.stringify(v1Payload));
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.snapshot.schema_version, 'repeat-signals-workspace-v1');
    assert.equal(parsed.snapshot.items.length, 1);
    assert.equal(
      parsed.snapshot.overrides_by_id['PUB-LEGACY']?.reviewer_note,
      'unlinked v1 review'
    );
    assert.equal(
      parsed.snapshot.reviews_by_run?.['RUN-V1-001']?.['PUB-101']?.reviewer_note,
      'tagged v1 run review'
    );
    assert.equal(parsed.snapshot.correction_log.length, 2);
  }
});

test('v2 snapshot import supports nested reviews_by_run, overrides_by_run_id, legacy_overrides_by_id, and correction_log', () => {
  const v2Payload = {
    schema_version: 'repeat-signals-workspace-v2',
    saved_at: '2026-12-05T12:00:00Z',
    disclaimer: 'v2 snapshot from reviewed app',
    corpus_mode: 'public_corpus',
    items: [
      {
        id: 'PUB-201',
        provenance: 'public_corpus',
        source_family: 'public_forum',
        public_url: '',
        publication_date: '2026-11-15',
        access_date: '2026-12-05',
        category: 'Home Cleaning',
        city: 'Mumbai',
        excerpt: 'Rebooked home cleaning within 30 days because the crew was thorough.',
      },
    ],
    manifests: [],
    analysis_runs: [
      {
        run_id: 'RUN-V2-A',
        model: 'gemini-3.5-flash-lite',
        prompt_version: 'v1.0-strict-grounded',
        created_at: '2026-12-05T12:01:00Z',
        provenance: 'public_corpus',
        results_by_id: {},
        token_usage: { promptTokens: 0, outputTokens: 0, totalTokens: 0 },
        attempted_calls: 0,
      },
      {
        run_id: 'RUN-V2-B',
        model: 'gemini-3.5-flash-lite',
        prompt_version: 'v1.1-trigger-focused',
        created_at: '2026-12-05T12:10:00Z',
        provenance: 'public_corpus',
        results_by_id: {},
        token_usage: { promptTokens: 0, outputTokens: 0, totalTokens: 0 },
        attempted_calls: 0,
      },
    ],
    active_run_id: 'RUN-V2-B',
    legacy_overrides_by_id: {
      'PUB-201': sampleReview('quality_or_defect', undefined, 'older unlinked review'),
    },
    reviews_by_run: {
      'RUN-V2-A': {
        'PUB-201': sampleReview('repeat_booking_driver', 'RUN-V2-A', 'run A review'),
      },
    },
    overrides_by_run_id: {
      'RUN-V2-B::PUB-201': {
        ...sampleReview('scheduling_or_delay', 'RUN-V2-B', 'run B composite review'),
        item_id: 'PUB-201',
      },
    },
    correction_log: [
      sampleCorrection('PUB-201', 'RUN-V2-A'),
      sampleCorrection('PUB-201', 'RUN-V2-B'),
    ],
    gold_human_dataset: null,
    gold_ai_dataset: null,
    gold_compare_ai_dataset: null,
  };

  const parsed = parseWorkspaceSnapshot(JSON.stringify(v2Payload));
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.snapshot.schema_version, 'repeat-signals-workspace-v2');
    assert.equal(
      parsed.snapshot.overrides_by_id['PUB-201']?.reviewer_note,
      'older unlinked review'
    );
    assert.equal(
      parsed.snapshot.reviews_by_run?.['RUN-V2-A']?.['PUB-201']?.reviewer_note,
      'run A review'
    );
    assert.equal(
      parsed.snapshot.reviews_by_run?.['RUN-V2-B']?.['PUB-201']?.reviewer_note,
      'run B composite review'
    );
    assert.equal(parsed.snapshot.correction_log.length, 2);
  }
});

test('invalid or unsupported snapshots are rejected with clear errors', () => {
  const badJson = parseWorkspaceSnapshot('{not-json');
  assert.equal(badJson.ok, false);

  const badVersion = parseWorkspaceSnapshot(
    JSON.stringify({ schema_version: 'repeat-signals-workspace-v99', items: [] })
  );
  assert.equal(badVersion.ok, false);
  if (!badVersion.ok) {
    assert.match(badVersion.error, /repeat-signals-workspace-v1/);
    assert.match(badVersion.error, /repeat-signals-workspace-v2/);
  }

  const badItems = parseWorkspaceSnapshot(
    JSON.stringify({
      schema_version: 'repeat-signals-workspace-v2',
      items: [{ id: '', excerpt: 'missing id' }],
    })
  );
  assert.equal(badItems.ok, false);

  const badCorrectionLog = parseWorkspaceSnapshot(
    JSON.stringify({
      schema_version: 'repeat-signals-workspace-v2',
      items: [],
      correction_log: 'not-an-array',
    })
  );
  assert.equal(badCorrectionLog.ok, false);

  const badReviewsMap = parseWorkspaceSnapshot(
    JSON.stringify({
      schema_version: 'repeat-signals-workspace-v2',
      items: [],
      reviews_by_run: { 'RUN-1': { 'ITEM-1': { not_corrected: true } } },
    })
  );
  assert.equal(badReviewsMap.ok, false);
});

test('IndexedDB helpers fall back gracefully in Node runtime without indexedDB', async () => {
  assert.equal(await loadLocalDraft(), null);
  assert.equal(await clearLocalDraft(), false);
  const saved = await saveLocalDraft({
    schema_version: 'repeat-signals-workspace-v2',
    saved_at: new Date().toISOString(),
    disclaimer: 'test',
    corpus_mode: 'synthetic_demo',
    items: [],
    manifests: [],
    analysis_runs: [],
    active_run_id: null,
    overrides_by_id: {},
    reviews_by_run: {},
    correction_log: [],
    gold_human_dataset: null,
    gold_ai_dataset: null,
    gold_compare_ai_dataset: null,
  });
  assert.equal(saved, false);
});
