import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeContentFingerprint,
  redactPiiText,
  scanTextForPii,
  summarizeItemsPii,
} from './pii.ts';

test('scanTextForPii detects email, phone, social handle, and order IDs without flagging ISO dates', () => {
  const text =
    'Posted on 2026-05-14 by @rahul_k99: call me at +91 98765 43210 or rahul.k@example.com about booking ORD-992817.';
  const scan = scanTextForPii(text);

  assert.equal(scan.hasPii, true);
  assert.equal(scan.totalMatches, 4);
  const categories = scan.findings.map((f) => f.category).sort();
  assert.deepEqual(categories, [
    'email',
    'order_or_ticket_id',
    'phone',
    'social_handle',
  ]);
});

test('scanTextForPii ignores clean excerpts with ISO dates, ordinary words like invoiced/order on, and prices', () => {
  const clean =
    'On 2026-04-02 I placed a new paid order on HomeServicesApp for a 2-hour AC service in Bengaluru for Rs 599 and that job was completed and invoiced on 2026-04-03.';
  const scan = scanTextForPii(clean);
  assert.equal(scan.hasPii, false);
  assert.equal(scan.totalMatches, 0);
});

test('redactPiiText replaces all detected PII categories cleanly', () => {
  const raw =
    'Contact test.user@example.org or @handle_one, phone 9876543210, ticket TKT-445566.';
  const { redacted, replacements } = redactPiiText(raw);

  assert.equal(replacements, 4);
  assert.match(redacted, /\[REDACTED_EMAIL\]/);
  assert.match(redacted, /\[REDACTED_HANDLE\]/);
  assert.match(redacted, /\[REDACTED_PHONE\]/);
  assert.match(redacted, /\[REDACTED_ORDER_ID\]/);
  assert.equal(scanTextForPii(redacted).hasPii, false);
});

test('summarizeItemsPii aggregates counts across multiple corpus items', () => {
  const summary = summarizeItemsPii([
    { id: 'P1', excerpt: 'Clean feedback without identifiers.' },
    { id: 'P2', excerpt: 'Email user@example.com for order ORD-123456.' },
  ]);

  assert.deepEqual(summary.flaggedItemIds, ['P2']);
  assert.equal(summary.totalMatches, 2);
  assert.equal(summary.categoryCounts.email, 1);
  assert.equal(summary.categoryCounts.order_or_ticket_id, 1);
});

test('computeContentFingerprint is deterministic and whitespace/case normalized', () => {
  const a = computeContentFingerprint('  Great   Service in   Pune! ');
  const b = computeContentFingerprint('great service in pune!');
  const c = computeContentFingerprint('Different text altogether');
  assert.equal(a, b);
  assert.equal(a.length, 16);
  assert.notEqual(a, c);
});
