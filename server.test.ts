import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import {
  InMemoryQuotaStore,
  createApp,
} from './server.ts';
import type {
  CreateAppOptions,
  MinimalGeminiResponse,
} from './server.ts';

async function withServer<T>(
  options: CreateAppOptions,
  fn: (baseUrl: string) => Promise<T>
): Promise<T> {
  const app = createApp({
    retryBaseDelayMs: 1,
    ...options,
  });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

function makeValidOutput(itemId: string, span: string): string {
  return JSON.stringify({
    item_id: itemId,
    customer_need_or_trigger: 'Needed AC repair',
    expectation: 'Timely visit',
    service_outcome: 'Completed cleanly',
    subsequent_need: 'Booked cleaning 30 days later',
    choice_of_provider: 'Same platform',
    primary_theme: 'repeat_booking_driver',
    secondary_theme: 'none',
    explicitly_supported_city: 'Bengaluru',
    explicitly_supported_category: 'AC Repair',
    repeat_behaviour_evidence: span,
    status_90_day: 'yes',
    evidence_span: span,
    uncertainty: 'None',
  });
}

test('health & ready endpoints return guardrail config and security headers without leaking secrets', async () => {
  await withServer(
    {
      env: {
        GEMINI_API_KEY: 'SUPER_SECRET_TEST_KEY_999',
        ALLOWED_MODELS: 'gemini-4-hydrogen,gemini-3.1-flash-lite',
        TRUST_PROXY_HOPS: '1',
        MAX_INSTANCE_CALLS_PER_DAY: '50',
        MAX_INSTANCE_TOKENS_PER_DAY: '10000',
        RESEARCHER_ACCESS_CODE: 'secret-pass',
        NODE_ENV: 'production',
      },
    },
    async (baseUrl) => {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(healthRes.headers.get('referrer-policy'), 'no-referrer');
      assert.ok(healthRes.headers.get('content-security-policy'));

      const rawText = await healthRes.text();
      assert.equal(rawText.includes('SUPER_SECRET_TEST_KEY_999'), false);
      assert.equal(rawText.includes('secret-pass'), false);

      const health = JSON.parse(rawText);
      assert.equal(health.geminiConfigured, true);
      assert.equal(health.authRequired, true);
      assert.equal(health.trustProxyHops, 1);
      assert.equal(health.limits.dailyTokenCap, 10000);

      const readyRes = await fetch(`${baseUrl}/api/ready`);
      assert.equal(readyRes.status, 200);
      const ready = await readyRes.json();
      assert.equal(ready.ready, true);
    }
  );
});

test('POST /api/analyze enforces 503 missing key, 400 malformed JSON, model allowlist, and excerpt/batch bounds', async () => {
  await withServer(
    {
      env: {
        GEMINI_API_KEY: '',
        ALLOWED_MODELS: 'gemini-4-hydrogen',
      },
    },
    async (baseUrl) => {
      const res503 = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ id: 'A1', excerpt: 'hello' }] }),
      });
      assert.equal(res503.status, 503);
      const data503 = await res503.json();
      assert.equal(data503.code, 'MISSING_API_KEY');
    }
  );

  await withServer(
    {
      env: {
        GEMINI_API_KEY: 'FAKE_KEY',
        ALLOWED_MODELS: 'gemini-4-hydrogen',
      },
    },
    async (baseUrl) => {
      const badJson = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalid-json',
      });
      assert.equal(badJson.status, 400);
      assert.equal((await badJson.json()).code, 'INVALID_JSON');

      const badModel = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'unapproved-model',
          items: [{ id: 'A1', excerpt: 'hello' }],
        }),
      });
      assert.equal(badModel.status, 400);
      assert.equal((await badModel.json()).code, 'MODEL_NOT_ALLOWED');

      const longExcerpt = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gemini-4-hydrogen',
          items: [{ id: 'A1', excerpt: 'a'.repeat(2501) }],
        }),
      });
      assert.equal(longExcerpt.status, 400);
      assert.equal((await longExcerpt.json()).code, 'EXCERPT_TOO_LONG');

      const bigBatch = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gemini-4-hydrogen',
          items: Array.from({ length: 21 }, (_, idx) => ({
            id: `I-${idx}`,
            excerpt: 'ok',
          })),
        }),
      });
      assert.equal(bigBatch.status, 400);
      assert.equal((await bigBatch.json()).code, 'BATCH_LIMIT_EXCEEDED');
    }
  );
});

test('optional researcher access gate blocks unauthorized requests and permits matching token', async () => {
  await withServer(
    {
      env: {
        GEMINI_API_KEY: 'FAKE_KEY',
        RESEARCHER_ACCESS_CODE: 'research-team-2026',
      },
      createGeminiClient: () => ({
        models: {
          generateContent: async (): Promise<MinimalGeminiResponse> => ({
            text: makeValidOutput('P1', 'booked again'),
            usageMetadata: {
              promptTokenCount: 100,
              candidatesTokenCount: 50,
              totalTokenCount: 150,
            },
          }),
        },
      }),
    },
    async (baseUrl) => {
      const denied = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [{ id: 'P1', excerpt: 'I booked again within 30 days' }],
        }),
      });
      assert.equal(denied.status, 401);
      assert.equal((await denied.json()).code, 'AUTH_REQUIRED');

      const wrong = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Researcher-Access': 'wrong-code',
        },
        body: JSON.stringify({
          items: [{ id: 'P1', excerpt: 'I booked again within 30 days' }],
        }),
      });
      assert.equal(wrong.status, 401);

      const ok = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Researcher-Access': 'research-team-2026',
        },
        body: JSON.stringify({
          items: [{ id: 'P1', excerpt: 'I booked again within 30 days' }],
        }),
      });
      assert.equal(ok.status, 200);
      const payload = await ok.json();
      assert.equal(payload.results[0].ok, true);
      assert.equal(payload.tokenUsage.totalTokens, 150);
    }
  );
});

test('transient 503 retries once and succeeds; terminal 429 halts batch, refunds unattempted slots, and never logs excerpts', async () => {
  const logs: Record<string, unknown>[] = [];
  const quotaStore = new InMemoryQuotaStore();
  let callNum = 0;

  await withServer(
    {
      env: {
        GEMINI_API_KEY: 'FAKE_KEY',
        MAX_INSTANCE_CALLS_PER_DAY: '10',
      },
      quotaStore,
      logger: {
        info: (p) => logs.push(p),
        error: (p) => logs.push(p),
      },
      createGeminiClient: () => ({
        models: {
          generateContent: async (): Promise<MinimalGeminiResponse> => {
            callNum += 1;
            // Item 1: fails once with transient 503, succeeds on retry
            if (callNum === 1) {
              const err = new Error('Temporarily unavailable') as Error & {
                status?: number;
              };
              err.status = 503;
              throw err;
            }
            if (callNum === 2) {
              return {
                text: makeValidOutput('P1', 'UNIQUE_SENSITIVE_EXCERPT_ONE'),
                usageMetadata: {
                  promptTokenCount: 120,
                  candidatesTokenCount: 80,
                  totalTokenCount: 200,
                },
              };
            }
            // Item 2: terminal 429 quota error -> Item 3 must be PENDING_HALTED and refunded
            const quotaErr = new Error('RESOURCE_EXHAUSTED quota') as Error & {
              status?: number;
            };
            quotaErr.status = 429;
            throw quotaErr;
          },
        },
      }),
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            {
              id: 'P1',
              excerpt: 'UNIQUE_SENSITIVE_EXCERPT_ONE',
              public_url: 'https://example.invalid/secret-path',
            },
            { id: 'P2', excerpt: 'UNIQUE_SENSITIVE_EXCERPT_TWO' },
            { id: 'P3', excerpt: 'UNIQUE_SENSITIVE_EXCERPT_THREE' },
          ],
        }),
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.results.length, 3);
      assert.equal(data.results[0].ok, true);
      assert.equal(data.results[1].ok, false);
      assert.equal(data.results[1].code, 'QUOTA_OR_RATE_LIMIT');
      assert.equal(data.results[2].code, 'PENDING_HALTED');

      // 3 initial slots reserved + 1 transient retry slot reserved - 1 unattempted (P3) refunded => instanceCallsToday === 3
      assert.equal(data.instanceUsage.refundedSlots, 1);
      assert.equal(data.instanceUsage.instanceCallsToday, 3);
      assert.equal(data.instanceUsage.instanceTokensToday, 200);

      // Verify strictly metadata-only logging (no excerpt text or URLs)
      const serializedLogs = JSON.stringify(logs);
      assert.equal(serializedLogs.includes('UNIQUE_SENSITIVE_EXCERPT'), false);
      assert.equal(serializedLogs.includes('secret-path'), false);
    }
  );
});

test('daily token budget cap blocks subsequent batches once exceeded', async () => {
  const quotaStore = new InMemoryQuotaStore();
  quotaStore.recordTokens(500);

  await withServer(
    {
      env: {
        GEMINI_API_KEY: 'FAKE_KEY',
        MAX_INSTANCE_TOKENS_PER_DAY: '500',
      },
      quotaStore,
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [{ id: 'P1', excerpt: 'Should be blocked by token cap' }],
        }),
      });
      assert.equal(res.status, 429);
      assert.equal((await res.json()).code, 'TOKEN_CAP_EXCEEDED');
    }
  );
});

test('REQUIRE_IAP=true fails closed even when caller supplies X-Goog-Authenticated-User-Email header', async () => {
  await withServer(
    {
      env: {
        GEMINI_API_KEY: 'FAKE_KEY',
        REQUIRE_IAP: 'true',
      },
    },
    async (baseUrl) => {
      const health = await (await fetch(`${baseUrl}/api/health`)).json();
      assert.equal(health.defaultModel, 'gemini-3.5-flash-lite');
      assert.equal(health.iapRequired, true);
      assert.equal(health.iapVerificationImplemented, false);

      const spoofed = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Authenticated-User-Email': 'accounts.google.com:attacker@example.com',
        },
        body: JSON.stringify({
          items: [{ id: 'P1', excerpt: 'Spoofed IAP header must be rejected' }],
        }),
      });
      assert.equal(spoofed.status, 503);
      const body = await spoofed.json();
      assert.equal(body.code, 'IAP_VERIFICATION_NOT_IMPLEMENTED');
    }
  );
});

test('transient retry stops cleanly if per-instance daily call guard has no remaining slots', async () => {
  const quotaStore = new InMemoryQuotaStore();
  let calls = 0;

  await withServer(
    {
      env: {
        GEMINI_API_KEY: 'FAKE_KEY',
        MAX_INSTANCE_CALLS_PER_DAY: '2',
      },
      quotaStore,
      createGeminiClient: () => ({
        models: {
          generateContent: async (): Promise<MinimalGeminiResponse> => {
            calls += 1;
            const err = new Error('Temporary 503') as Error & { status?: number };
            err.status = 503;
            throw err;
          },
        },
      }),
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            { id: 'P1', excerpt: 'First item hits 503' },
            { id: 'P2', excerpt: 'Second item halted unattempted' },
          ],
        }),
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(calls, 1);
      assert.equal(data.results[0].ok, false);
      assert.equal(data.results[0].code, 'QUOTA_OR_RATE_LIMIT');
      assert.equal(data.results[1].code, 'PENDING_HALTED');
      assert.equal(data.instanceUsage.refundedSlots, 1);
      assert.equal(data.instanceUsage.instanceCallsToday, 1);
    }
  );
});
