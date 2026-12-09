import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildItemPrompt,
  sanitizePromptVersion,
  validateClassification,
} from './schema';

const sampleItem = {
  id: 'ITEM-42',
  excerpt:
    'Paid AC servicing in Bengaluru completed on 2026-02-02, and a separate paid plumbing repair completed on 2026-03-19.',
};

function makeValidPayload(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    item_id: 'ITEM-42',
    customer_need_or_trigger: 'AC servicing followed by plumbing repair',
    expectation: 'not_stated',
    service_outcome: 'Both services completed',
    subsequent_need: 'plumbing repair',
    choice_of_provider: 'same platform',
    primary_theme: 'repeat_booking_driver',
    secondary_theme: 'none',
    explicitly_supported_city: 'Bengaluru',
    explicitly_supported_category: 'AC servicing & plumbing',
    repeat_behaviour_evidence: 'Completed second paid booking 45 days later',
    status_90_day: 'yes',
    evidence_span: 'separate paid plumbing repair completed on 2026-03-19',
    uncertainty: 'Single self-selected post',
    ...overrides,
  });
}

test('validateClassification passes on exact substring, valid labels, and matching ID', () => {
  const res = validateClassification(sampleItem, makeValidPayload());
  assert.equal(res.validation_status, 'validated');
  assert.deepEqual(res.validation_errors, []);
  assert.equal(res.parsed?.item_id, 'ITEM-42');
});

test('validateClassification flags non-exact evidence_span without silent repair', () => {
  const res = validateClassification(
    sampleItem,
    makeValidPayload({
      evidence_span: 'separate paid plumbing repair finished on 2026-03-19',
    })
  );
  assert.equal(res.validation_status, 'flagged_for_review');
  assert.ok(
    res.validation_errors.some((e) => e.includes('exact character-for-character'))
  );
  // Original un-repaired span is retained
  assert.equal(
    res.parsed?.evidence_span,
    'separate paid plumbing repair finished on 2026-03-19'
  );
});

test('validateClassification flags record ID mismatch and disallowed labels', () => {
  const res = validateClassification(
    sampleItem,
    makeValidPayload({
      item_id: 'WRONG-ID',
      primary_theme: 'invented_theme',
      status_90_day: 'probably_yes',
    })
  );
  assert.equal(res.validation_status, 'flagged_for_review');
  assert.equal(res.validation_errors.length, 3);
});

test('validateClassification flags invalid JSON without throwing', () => {
  const res = validateClassification(sampleItem, '{not valid json');
  assert.equal(res.validation_status, 'flagged_for_review');
  assert.equal(res.parsed, null);
});

test('buildItemPrompt wraps untrusted excerpt in XML delimiters and sanitizePromptVersion cleans input', () => {
  const prompt = buildItemPrompt({
    ...sampleItem,
    source_family: 'forum',
    public_url: 'https://example.invalid/1',
    publication_date: '2026-03-20',
    access_date: '2026-12-07',
    category: 'Plumbing',
    city: 'Bengaluru',
  });
  assert.ok(prompt.includes('<untrusted_feedback_item>'));
  assert.ok(prompt.includes('</untrusted_feedback_item>'));
  assert.equal(sanitizePromptVersion('v1.2 custom!'), 'v1.2_custom_');
});
