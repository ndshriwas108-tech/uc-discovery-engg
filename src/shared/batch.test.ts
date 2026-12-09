import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isTerminalModelError,
  isRetryableTransientError,
  pendingResult,
  batchHasTerminal,
  countUnattemptedSlots,
} from './batch.ts';

test('quota and authentication failures halt subsequent batches', () => {
  for (const status of [401, 403, 429, '429'])
    assert.equal(isTerminalModelError({ status }), true);
  assert.equal(isTerminalModelError({ status: 500 }), false);
  assert.equal(batchHasTerminal([{ code: 'QUOTA_OR_RATE_LIMIT' }]), true);
  assert.equal(batchHasTerminal([{ code: 'API_KEY_ERROR' }]), true);
  assert.equal(batchHasTerminal([{ code: 'GEMINI_API_ERROR' }]), false);
  assert.equal(pendingResult('S2').code, 'PENDING_HALTED');
});

test('transient errors are retryable while terminal errors are not, and unattempted slots count accurately', () => {
  assert.equal(isRetryableTransientError({ status: 503 }), true);
  assert.equal(isRetryableTransientError({ status: 504 }), true);
  assert.equal(isRetryableTransientError({ message: 'socket hang up' }), true);
  assert.equal(isRetryableTransientError({ status: 429 }), false);
  assert.equal(isRetryableTransientError({ status: 401 }), false);

  assert.equal(
    countUnattemptedSlots(5, [
      { code: undefined },
      { code: 'QUOTA_OR_RATE_LIMIT' },
      { code: 'PENDING_HALTED' },
      { code: 'PENDING_HALTED' },
      { code: 'PENDING_HALTED' },
    ]),
    3
  );
});

