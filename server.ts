import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Express, Request, Response, NextFunction } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import {
  countUnattemptedSlots,
  isRetryableTransientError,
  isTerminalModelError,
  pendingResult,
} from './src/shared/batch.ts';
import {
  ALLOWED_90_DAY_STATUS,
  ALLOWED_SECONDARY_THEMES,
  ALLOWED_THEMES,
  DEFAULT_PROMPT_VERSION,
  buildItemPrompt,
  buildSystemInstruction,
  sanitizePromptVersion,
  validateClassification,
} from './src/shared/schema.ts';
import type {
  FeedbackItem,
  ItemAnalysisResult,
  ServerHealthResponse,
  TokenUsage,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, 'dist');

export const MAX_BATCH_ITEMS = 20;
export const MAX_EXCERPT_CHARS = 2500;

export const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  required: [
    'item_id',
    'customer_need_or_trigger',
    'expectation',
    'service_outcome',
    'subsequent_need',
    'choice_of_provider',
    'primary_theme',
    'secondary_theme',
    'explicitly_supported_city',
    'explicitly_supported_category',
    'repeat_behaviour_evidence',
    'status_90_day',
    'evidence_span',
    'uncertainty',
  ],
  properties: {
    item_id: { type: Type.STRING },
    customer_need_or_trigger: { type: Type.STRING },
    expectation: { type: Type.STRING },
    service_outcome: { type: Type.STRING },
    subsequent_need: { type: Type.STRING },
    choice_of_provider: { type: Type.STRING },
    primary_theme: { type: Type.STRING, enum: [...ALLOWED_THEMES] },
    secondary_theme: { type: Type.STRING, enum: [...ALLOWED_SECONDARY_THEMES] },
    explicitly_supported_city: { type: Type.STRING },
    explicitly_supported_category: { type: Type.STRING },
    repeat_behaviour_evidence: { type: Type.STRING },
    status_90_day: { type: Type.STRING, enum: [...ALLOWED_90_DAY_STATUS] },
    evidence_span: { type: Type.STRING },
    uncertainty: { type: Type.STRING },
  },
};

export interface MinimalGeminiResponse {
  text?: string | null;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

export interface MinimalGeminiClient {
  models: {
    generateContent: (params: {
      model: string;
      contents: string;
      config?: Record<string, unknown>;
    }) => Promise<MinimalGeminiResponse>;
  };
}

export interface QuotaSnapshot {
  instanceCallsToday: number;
  instanceTokensToday: number;
  mode: 'in_memory' | 'external';
}

export interface QuotaStore {
  readonly mode: 'in_memory' | 'external';
  checkAndRecordIp(
    ip: string,
    nowMs: number,
    windowMs: number,
    maxRequests: number
  ): { allowed: boolean; remaining: number };
  reserveCalls(
    count: number,
    dailyCallCap: number
  ): { allowed: boolean; instanceCallsToday: number };
  refundCalls(count: number): number;
  recordTokens(tokens: number): number;
  getSnapshot(): QuotaSnapshot;
}

export class InMemoryQuotaStore implements QuotaStore {
  readonly mode: 'in_memory' | 'external' = 'in_memory';
  private ipHits: Map<string, number[]> = new Map();
  private counterDay: string;
  private instanceCallsToday = 0;
  private instanceTokensToday = 0;
  private getDay: () => string;

  constructor(getDay?: () => string) {
    this.getDay = getDay || (() => new Date().toISOString().slice(0, 10));
    this.counterDay = this.getDay();
  }

  private rolloverIfNeeded(): void {
    const today = this.getDay();
    if (today !== this.counterDay) {
      this.counterDay = today;
      this.instanceCallsToday = 0;
      this.instanceTokensToday = 0;
    }
  }

  checkAndRecordIp(
    ip: string,
    nowMs: number,
    windowMs: number,
    maxRequests: number
  ): { allowed: boolean; remaining: number } {
    const hits = (this.ipHits.get(ip) || []).filter(
      (ts) => nowMs - ts < windowMs
    );
    if (hits.length >= maxRequests) {
      this.ipHits.set(ip, hits);
      return { allowed: false, remaining: 0 };
    }
    hits.push(nowMs);
    this.ipHits.set(ip, hits);
    return { allowed: true, remaining: Math.max(0, maxRequests - hits.length) };
  }

  reserveCalls(
    count: number,
    dailyCallCap: number
  ): { allowed: boolean; instanceCallsToday: number } {
    this.rolloverIfNeeded();
    if (this.instanceCallsToday + count > dailyCallCap) {
      return { allowed: false, instanceCallsToday: this.instanceCallsToday };
    }
    this.instanceCallsToday += count;
    return { allowed: true, instanceCallsToday: this.instanceCallsToday };
  }

  refundCalls(count: number): number {
    this.rolloverIfNeeded();
    if (count > 0) {
      this.instanceCallsToday = Math.max(0, this.instanceCallsToday - count);
    }
    return this.instanceCallsToday;
  }

  recordTokens(tokens: number): number {
    this.rolloverIfNeeded();
    if (Number.isFinite(tokens) && tokens > 0) {
      this.instanceTokensToday += Math.round(tokens);
    }
    return this.instanceTokensToday;
  }

  getSnapshot(): QuotaSnapshot {
    this.rolloverIfNeeded();
    return {
      instanceCallsToday: this.instanceCallsToday,
      instanceTokensToday: this.instanceTokensToday,
      mode: this.mode,
    };
  }
}

export interface ServerLogger {
  info: (payload: Record<string, unknown>) => void;
  error: (payload: Record<string, unknown>) => void;
}

export interface CreateAppOptions {
  env?: Record<string, string | undefined>;
  quotaStore?: QuotaStore;
  createGeminiClient?: (apiKey: string) => MinimalGeminiClient;
  logger?: ServerLogger;
  maxTransientRetries?: number;
  retryBaseDelayMs?: number;
}

function timingSafeMatch(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided).digest();
  const hashB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function defaultCreateGeminiClient(apiKey: string): MinimalGeminiClient {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseNonNegativeInt(
  raw: string | undefined,
  fallback: number
): number {
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.floor(parsed);
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.floor(parsed);
}

async function sleep(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error(
            `Gemini API request timed out after ${timeoutMs}ms`
          ) as Error & { code?: number };
          timeoutErr.code = 504;
          reject(timeoutErr);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function extractTokenUsage(
  response: MinimalGeminiResponse
): TokenUsage | undefined {
  const meta = response?.usageMetadata;
  if (!meta) return undefined;
  const promptTokens = Number(meta.promptTokenCount || 0);
  const outputTokens = Number(meta.candidatesTokenCount || 0);
  const totalTokens = Number(
    meta.totalTokenCount || promptTokens + outputTokens
  );
  if (promptTokens === 0 && outputTokens === 0 && totalTokens === 0) {
    return undefined;
  }
  return {
    promptTokens,
    outputTokens,
    totalTokens,
  };
}

export function createApp(options: CreateAppOptions = {}): Express {
  const env = options.env || process.env;
  const quotaStore = options.quotaStore || new InMemoryQuotaStore();
  const makeGeminiClient =
    options.createGeminiClient || defaultCreateGeminiClient;
  const logger: ServerLogger = options.logger || {
    info: (payload) => console.log(JSON.stringify(payload)),
    error: (payload) => console.error(JSON.stringify(payload)),
  };

  const allowedModels = (env.ALLOWED_MODELS || 'gemini-3.5-flash-lite')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);

  const defaultModel =
    env.GEMINI_MODEL && allowedModels.includes(env.GEMINI_MODEL)
      ? env.GEMINI_MODEL
      : allowedModels[0] || 'gemini-3.5-flash-lite';

  const maxInstanceCallsPerDay = parsePositiveInt(
    env.MAX_INSTANCE_CALLS_PER_DAY,
    200
  );
  const maxInstanceTokensPerDay = parsePositiveInt(
    env.MAX_INSTANCE_TOKENS_PER_DAY,
    500000
  );
  const rateLimitMaxRequests = parsePositiveInt(
    env.RATE_LIMIT_MAX_REQUESTS,
    20
  );
  const rateLimitWindowMs = parsePositiveInt(
    env.RATE_LIMIT_WINDOW_MS,
    10 * 60 * 1000
  );
  const geminiTimeoutMs = parsePositiveInt(env.GEMINI_TIMEOUT_MS, 25000);
  const trustProxyHops = parseNonNegativeInt(env.TRUST_PROXY_HOPS, 0);
  const researcherAccessCode = (env.RESEARCHER_ACCESS_CODE || '').trim();
  const requireIap = env.REQUIRE_IAP === 'true';
  const authRequired = Boolean(researcherAccessCode) || requireIap;
  const isProduction = env.NODE_ENV === 'production';
  const maxTransientRetries =
    options.maxTransientRetries !== undefined
      ? Math.max(0, options.maxTransientRetries)
      : 2;
  const retryBaseDelayMs =
    options.retryBaseDelayMs !== undefined
      ? Math.max(0, options.retryBaseDelayMs)
      : 350;

  const app = express();
  app.set('trust proxy', trustProxyHops);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()'
    );
    if (isProduction) {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'"
      );
    }
    next();
  });

  function rateLimitMiddleware(
    req: Request,
    res: Response,
    next: NextFunction
  ): void {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const check = quotaStore.checkAndRecordIp(
      ip,
      Date.now(),
      rateLimitWindowMs,
      rateLimitMaxRequests
    );
    if (!check.allowed) {
      res.status(429).json({
        error:
          'Per-instance rate limit exceeded. Wait a few minutes before running another batch.',
        code: 'RATE_LIMITED',
      });
      return;
    }
    next();
  }

  function researcherAuthMiddleware(
    req: Request,
    res: Response,
    next: NextFunction
  ): void {
    if (requireIap) {
      // Fail closed: never trust caller-supplied IAP identity headers as proof of authentication
      // until cryptographic IAP JWT signature & audience verification is implemented and tested.
      res.status(503).json({
        error:
          'REQUIRE_IAP=true fails closed because signed Cloud IAP JWT verification is not yet implemented and verified in this server. Caller-supplied IAP headers are not trusted.',
        code: 'IAP_VERIFICATION_NOT_IMPLEMENTED',
      });
      return;
    }

    if (researcherAccessCode) {
      const authHeader = req.header('Authorization') || '';
      const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      const customHeader = (req.header('X-Researcher-Access') || '').trim();
      const provided = bearerToken || customHeader;

      if (!provided || !timingSafeMatch(provided, researcherAccessCode)) {
        res.status(401).json({
          error:
            'Valid researcher access code required for POST /api/analyze.',
          code: 'AUTH_REQUIRED',
        });
        return;
      }
    }

    next();
  }

  app.get('/api/health', (_req: Request, res: Response) => {
    const snap = quotaStore.getSnapshot();
    const payload: ServerHealthResponse = {
      ok: true,
      geminiConfigured: Boolean(env.GEMINI_API_KEY),
      authRequired,
      iapRequired: requireIap,
      iapVerificationImplemented: false,
      trustProxyHops,
      defaultModel,
      allowedModels,
      defaultPromptVersion: DEFAULT_PROMPT_VERSION,
      limits: {
        maxBatchItems: MAX_BATCH_ITEMS,
        maxExcerptChars: MAX_EXCERPT_CHARS,
        perInstanceDailyCap: maxInstanceCallsPerDay,
        instanceCallsToday: snap.instanceCallsToday,
        dailyTokenCap: maxInstanceTokensPerDay,
        instanceTokensToday: snap.instanceTokensToday,
        quotaStoreMode: snap.mode,
        scopeNote:
          'Per-instance safeguards only — not global limits or guaranteed spending caps. Configure quotas separately in Google Cloud Generative Language API Quotas.',
      },
    };
    res.json(payload);
  });

  app.get('/api/ready', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      ready: true,
      geminiConfigured: Boolean(env.GEMINI_API_KEY),
      authRequired,
      iapRequired: requireIap,
      iapVerificationImplemented: false,
    });
  });

  app.post(
    '/api/analyze',
    researcherAuthMiddleware,
    rateLimitMiddleware,
    async (req: Request, res: Response) => {
      const apiKey = env.GEMINI_API_KEY;
      if (!apiKey) {
        res.status(503).json({
          error:
            'Gemini API credentials are not configured on the server (GEMINI_API_KEY missing). The dataset remains inspectable locally without fabricated outputs.',
          code: 'MISSING_API_KEY',
        });
        return;
      }

      const body = (req.body || {}) as {
        items?: unknown;
        model?: unknown;
        promptVersion?: unknown;
      };

      if (!Array.isArray(body.items) || body.items.length === 0) {
        res.status(400).json({
          error: 'Request must include a non-empty array of items.',
          code: 'INVALID_PAYLOAD',
        });
        return;
      }

      if (body.items.length > MAX_BATCH_ITEMS) {
        res.status(400).json({
          error: `Server per-request batch limit is ${MAX_BATCH_ITEMS} items.`,
          code: 'BATCH_LIMIT_EXCEEDED',
        });
        return;
      }

      const requestedModel =
        typeof body.model === 'string' && body.model.trim()
          ? body.model.trim()
          : defaultModel;

      if (!allowedModels.includes(requestedModel)) {
        res.status(400).json({
          error: `Model "${requestedModel}" is not on the server allowlist (${allowedModels.join(
            ', '
          )}).`,
          code: 'MODEL_NOT_ALLOWED',
        });
        return;
      }

      const promptVersion = sanitizePromptVersion(body.promptVersion);
      const items: FeedbackItem[] = [];

      for (const rawItem of body.items) {
        if (!rawItem || typeof rawItem !== 'object') {
          res.status(400).json({
            error: 'Each item must be a valid object.',
            code: 'INVALID_ITEM',
          });
          return;
        }
        const rec = rawItem as Record<string, unknown>;
        const id = typeof rec.id === 'string' ? rec.id.trim() : '';
        const excerpt = typeof rec.excerpt === 'string' ? rec.excerpt : '';

        if (!id) {
          res.status(400).json({
            error: 'Every item must have a non-empty string id.',
            code: 'INVALID_ITEM_ID',
          });
          return;
        }
        if (excerpt.trim().length === 0) {
          res.status(400).json({
            error: `Item "${id}" has an empty excerpt.`,
            code: 'EMPTY_EXCERPT',
          });
          return;
        }
        if (excerpt.length > MAX_EXCERPT_CHARS) {
          res.status(400).json({
            error: `Item "${id}" exceeds maximum excerpt length (${MAX_EXCERPT_CHARS} characters).`,
            code: 'EXCERPT_TOO_LONG',
          });
          return;
        }

        items.push({
          id,
          provenance:
            rec.provenance === 'synthetic_demo'
              ? 'synthetic_demo'
              : 'public_corpus',
          source_family:
            typeof rec.source_family === 'string'
              ? rec.source_family.slice(0, 120)
              : '',
          public_url:
            typeof rec.public_url === 'string'
              ? rec.public_url.slice(0, 500)
              : '',
          publication_date:
            typeof rec.publication_date === 'string'
              ? rec.publication_date.slice(0, 40)
              : '',
          access_date:
            typeof rec.access_date === 'string'
              ? rec.access_date.slice(0, 40)
              : '',
          category:
            typeof rec.category === 'string' ? rec.category.slice(0, 120) : '',
          city: typeof rec.city === 'string' ? rec.city.slice(0, 120) : '',
          excerpt,
        });
      }

      const preSnap = quotaStore.getSnapshot();
      if (preSnap.instanceTokensToday >= maxInstanceTokensPerDay) {
        res.status(429).json({
          error: `Per-instance daily token budget reached (${preSnap.instanceTokensToday}/${maxInstanceTokensPerDay} tokens). Existing data remains inspectable without fabricated outputs.`,
          code: 'TOKEN_CAP_EXCEEDED',
        });
        return;
      }

      // Synchronous slot reservation prevents concurrent over-allocation on this instance
      const reservation = quotaStore.reserveCalls(
        items.length,
        maxInstanceCallsPerDay
      );
      if (!reservation.allowed) {
        res.status(429).json({
          error: `Per-instance daily call guard reached (${reservation.instanceCallsToday}/${maxInstanceCallsPerDay}). Existing data remains inspectable without fabricated outputs.`,
          code: 'INSTANCE_CAP_EXCEEDED',
        });
        return;
      }

      let clientDisconnected = false;
      res.on('close', () => {
        if (!res.writableEnded) {
          clientDisconnected = true;
        }
      });

      const ai = makeGeminiClient(apiKey);
      const systemInstruction = buildSystemInstruction(promptVersion);
      const results: ItemAnalysisResult[] = [];
      const batchTokenUsage: TokenUsage = {
        promptTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
      };

      // Classify each item separately so posts never contaminate each other
      for (const [itemIndex, item] of items.entries()) {
        if (clientDisconnected) {
          results.push(
            ...items.slice(itemIndex).map((rem) => pendingResult(rem.id))
          );
          break;
        }

        if (
          quotaStore.getSnapshot().instanceTokensToday >=
          maxInstanceTokensPerDay
        ) {
          results.push({
            item_id: item.id,
            ok: false,
            code: 'QUOTA_OR_RATE_LIMIT',
            error:
              'Per-instance daily token budget reached mid-batch. Remaining items were halted cleanly without fabricated outputs.',
          });
          results.push(
            ...items.slice(itemIndex + 1).map((rem) => pendingResult(rem.id))
          );
          break;
        }

        let attempt = 0;
        let lastErr: unknown = null;
        let completed = false;
        let retryCapHit = false;

        while (attempt <= maxTransientRetries) {
          try {
            const response = await withTimeout(
              ai.models.generateContent({
                model: requestedModel,
                contents: buildItemPrompt(item),
                config: {
                  systemInstruction,
                  responseMimeType: 'application/json',
                  responseSchema: RESPONSE_SCHEMA,
                },
              }),
              geminiTimeoutMs
            );

            const rawText = response.text ?? '';
            const validation = validateClassification(item, rawText);
            const usage = extractTokenUsage(response);

            if (usage) {
              batchTokenUsage.promptTokens += usage.promptTokens;
              batchTokenUsage.outputTokens += usage.outputTokens;
              batchTokenUsage.totalTokens += usage.totalTokens;
              quotaStore.recordTokens(usage.totalTokens);
            }

            results.push({
              item_id: item.id,
              ok: true,
              model: requestedModel,
              prompt_version: promptVersion,
              analyzed_at: new Date().toISOString(),
              validation_status: validation.validation_status,
              validation_errors: validation.validation_errors,
              ai_output: validation.parsed,
              token_usage: usage,
              raw_output_preview: validation.parsed
                ? undefined
                : rawText.slice(0, 400),
            });
            completed = true;
            break;
          } catch (err: unknown) {
            lastErr = err;
            if (
              attempt < maxTransientRetries &&
              isRetryableTransientError(err) &&
              !clientDisconnected
            ) {
              // Count application-level retries against the per-instance call guard
              const retrySlot = quotaStore.reserveCalls(
                1,
                maxInstanceCallsPerDay
              );
              if (!retrySlot.allowed) {
                retryCapHit = true;
                break;
              }
              attempt += 1;
              await sleep(retryBaseDelayMs * attempt);
              continue;
            }
            break;
          }
        }

        if (!completed && lastErr !== null) {
          const errorObj = lastErr as {
            status?: number | string;
            code?: number | string;
            message?: string;
          };
          const status = errorObj?.status || errorObj?.code || 500;
          const lowerMsg = String(errorObj?.message || '').toLowerCase();
          const isQuota =
            retryCapHit ||
            status === 429 ||
            lowerMsg.includes('quota') ||
            lowerMsg.includes('resource_exhausted');
          const isAuth =
            !retryCapHit &&
            (status === 403 ||
              status === 401 ||
              lowerMsg.includes('permission_denied') ||
              lowerMsg.includes('api_key_invalid'));
          const isTimeout =
            !retryCapHit &&
            (status === 504 ||
              lowerMsg.includes('timed out') ||
              lowerMsg.includes('timeout'));

          // Log metadata only — never log raw excerpt text, URLs, or credentials
          logger.error({
            event: 'gemini_item_error',
            model: requestedModel,
            status: String(status),
            attempts: attempt + 1,
            retryCapHit,
            isQuota,
            isAuth,
            isTimeout,
          });

          results.push({
            item_id: item.id,
            ok: false,
            code: retryCapHit
              ? 'QUOTA_OR_RATE_LIMIT'
              : isQuota
                ? 'QUOTA_OR_RATE_LIMIT'
                : isAuth
                  ? 'API_KEY_ERROR'
                  : isTimeout
                    ? 'GEMINI_TIMEOUT'
                    : 'GEMINI_API_ERROR',
            error: retryCapHit
              ? 'Per-instance daily call guard reached while attempting a transient retry. Remaining items were halted cleanly without fabricated outputs.'
              : isQuota
                ? 'Gemini API quota or rate limit hit. Existing items remain inspectable; no output was fabricated.'
                : isAuth
                  ? 'Gemini API authentication failed on server. Check server credentials; no output was fabricated.'
                  : isTimeout
                    ? `Gemini API timed out after ${Math.round(geminiTimeoutMs / 1000)}s. Existing items remain inspectable; no output was fabricated.`
                    : `Gemini API call failed (status ${String(
                        status
                      )}). Existing items remain inspectable; no output was fabricated.`,
          });

          if (retryCapHit || isTerminalModelError(lastErr)) {
            results.push(
              ...items.slice(itemIndex + 1).map((rem) => pendingResult(rem.id))
            );
            break;
          }
        }
      }

      // Refund any reserved call slots that were never attempted (PENDING_HALTED)
      const refundedSlots = countUnattemptedSlots(items.length, results);
      quotaStore.refundCalls(refundedSlots);
      const postSnap = quotaStore.getSnapshot();

      logger.info({
        event: 'analyze_batch_complete',
        itemCount: items.length,
        attemptedCount: items.length - refundedSlots,
        refundedSlots,
        model: requestedModel,
        promptVersion,
        instanceCallsToday: postSnap.instanceCallsToday,
        instanceTokensToday: postSnap.instanceTokensToday,
        batchTotalTokens: batchTokenUsage.totalTokens,
      });

      if (!res.writableEnded) {
        res.json({
          model: requestedModel,
          prompt_version: promptVersion,
          tokenUsage: batchTokenUsage,
          instanceUsage: {
            instanceCallsToday: postSnap.instanceCallsToday,
            perInstanceDailyCap: maxInstanceCallsPerDay,
            instanceTokensToday: postSnap.instanceTokensToday,
            dailyTokenCap: maxInstanceTokensPerDay,
            refundedSlots,
          },
          results,
        });
      }
    }
  );

  // Express JSON parse & payload error handler — always return structured JSON
  app.use(
    (
      err: unknown,
      req: Request,
      res: Response,
      next: NextFunction
    ): void => {
      if (!err) {
        next();
        return;
      }
      const typedErr = err as {
        type?: string;
        status?: number;
        statusCode?: number;
      };
      if (typedErr.type === 'entity.too.large' || typedErr.status === 413) {
        res.status(413).json({
          error: 'Request payload exceeds the 256kb server limit.',
          code: 'PAYLOAD_TOO_LARGE',
        });
        return;
      }
      if (
        err instanceof SyntaxError &&
        (typedErr.status === 400 || typedErr.type === 'entity.parse.failed')
      ) {
        res.status(400).json({
          error: 'Malformed JSON request body.',
          code: 'INVALID_JSON',
        });
        return;
      }
      if (req.path.startsWith('/api/')) {
        logger.error({
          event: 'unhandled_api_error',
          path: req.path,
          status: typedErr.status || typedErr.statusCode || 500,
        });
        res.status(typedErr.status || typedErr.statusCode || 500).json({
          error: 'Unexpected server error while processing API request.',
          code: 'INTERNAL_SERVER_ERROR',
        });
        return;
      }
      next(err);
    }
  );

  return app;
}

async function startServer(): Promise<void> {
  const port = parsePositiveInt(process.env.PORT, 3000);
  const app = createApp();

  // Vite middleware in development; static bundle in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'), (err) => {
        if (err) {
          res
            .status(404)
            .send('Frontend build not found. Run "npm run build" first.');
        }
      });
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(
      `Repeat Signals server listening on http://0.0.0.0:${port} (env: ${
        process.env.NODE_ENV || 'development'
      })`
    );
  });
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === __filename) {
  startServer().catch((err) => {
    console.error('Failed to start Repeat Signals server:', err);
    process.exit(1);
  });
}
