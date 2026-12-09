export function isTerminalModelError(err: unknown): boolean {
  const e = err as {
    status?: number | string;
    code?: number | string;
    message?: string;
  };
  const status = String(e?.status ?? e?.code ?? '');
  const message = String(e?.message ?? '').toLowerCase();
  return (
    ['401', '403', '429'].includes(status) ||
    /quota|resource_exhausted|permission_denied|api_key_invalid|unauthenticated/.test(
      message
    )
  );
}

export function isRetryableTransientError(err: unknown): boolean {
  if (isTerminalModelError(err)) return false;
  const e = err as {
    status?: number | string;
    code?: number | string;
    name?: string;
    message?: string;
  };
  const status = String(e?.status ?? e?.code ?? '');
  const message = String(e?.message ?? '').toLowerCase();
  const name = String(e?.name ?? '').toLowerCase();
  return (
    ['500', '502', '503', '504', '408'].includes(status) ||
    name === 'aborterror' ||
    /timeout|timed out|econnreset|etimedout|socket hang up|temporarily unavailable|internal error|overloaded/.test(
      message
    )
  );
}

export function pendingResult(item_id: string) {
  return {
    item_id,
    ok: false,
    code: 'PENDING_HALTED',
    error:
      'Not attempted because the batch was halted. Check the batch error before retrying.',
  };
}

export function batchHasTerminal(results: { code?: string }[]) {
  return results.some((x) =>
    ['QUOTA_OR_RATE_LIMIT', 'API_KEY_ERROR', 'PENDING_HALTED'].includes(
      x.code || ''
    )
  );
}

/**
 * Counts how many reserved slots were never attempted (marked PENDING_HALTED)
 * so the server can refund unattempted slots without under-counting real calls.
 */
export function countUnattemptedSlots(
  reservedCount: number,
  results: Array<{ code?: string }>
): number {
  const pendingCount = results.filter(
    (r) => r.code === 'PENDING_HALTED'
  ).length;
  const missingCount = Math.max(0, reservedCount - results.length);
  return Math.min(reservedCount, pendingCount + missingCount);
}
