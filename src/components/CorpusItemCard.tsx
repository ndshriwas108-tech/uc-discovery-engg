import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  PenLine,
  Play,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  ALLOWED_90_DAY_STATUS,
  ALLOWED_THEMES,
  THEME_LABELS,
} from '../shared/schema.ts';
import type {
  FeedbackItem,
  HumanOverrideFields,
  HumanOverrideRecord,
  ItemAnalysisResult,
  PrimaryTheme,
  ReviewDisposition,
  SecondaryTheme,
  Status90Day,
} from '../shared/types.ts';
import { isSafeHttpUrl } from '../utils/csv.ts';
import { scanTextForPii } from '../utils/pii.ts';

interface CorpusItemCardProps {
  item: FeedbackItem;
  analysis?: ItemAnalysisResult;
  override?: HumanOverrideRecord;
  hasUnlinkedLegacyReview?: boolean;
  analyzing: boolean;
  onAnalyzeOne: (item: FeedbackItem) => void;
  onSaveOverride: (
    itemId: string,
    corrected: HumanOverrideFields,
    reviewerNote: string,
    options: { disposition: ReviewDisposition; reviewerId: string }
  ) => void;
  onConfirmAi: (itemId: string) => void;
  onMaskItemPii?: (itemId: string) => void;
  onDeleteItem?: (itemId: string) => void;
}

function HighlightedExcerpt({
  excerpt,
  span,
}: {
  excerpt: string;
  span?: string;
}) {
  if (!span) {
    return (
      <blockquote className="rounded-md bg-slate-50 border border-slate-200 px-4 py-3 text-sm text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
        {excerpt}
      </blockquote>
    );
  }
  const idx = excerpt.indexOf(span);
  if (idx === -1) {
    return (
      <blockquote className="rounded-md bg-slate-50 border border-slate-200 px-4 py-3 text-sm text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
        {excerpt}
      </blockquote>
    );
  }
  return (
    <blockquote className="rounded-md bg-slate-50 border border-slate-200 px-4 py-3 text-sm text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
      {excerpt.slice(0, idx)}
      <mark
        className="bg-amber-200/80 text-slate-950 px-1 py-0.5 rounded-xs font-medium"
        title="Verified exact character-for-character evidence span"
      >
        {excerpt.slice(idx, idx + span.length)}
      </mark>
      {excerpt.slice(idx + span.length)}
    </blockquote>
  );
}

const CLASSIFICATION_ROWS: ReadonlyArray<{
  field: keyof NonNullable<ItemAnalysisResult['ai_output']>;
  label: string;
}> = [
  { field: 'primary_theme', label: 'Primary Theme' },
  { field: 'secondary_theme', label: 'Secondary Theme' },
  { field: 'status_90_day', label: '90-Day Qualifying Status' },
  { field: 'explicitly_supported_category', label: 'Supported Category' },
  { field: 'explicitly_supported_city', label: 'Supported City' },
  { field: 'customer_need_or_trigger', label: 'Customer Need / Trigger' },
  { field: 'expectation', label: 'Expectation' },
  { field: 'service_outcome', label: 'Service Outcome' },
  { field: 'subsequent_need', label: 'Subsequent Need' },
  { field: 'choice_of_provider', label: 'Choice of Provider' },
  { field: 'repeat_behaviour_evidence', label: 'Repeat-Behaviour Evidence' },
  { field: 'evidence_span', label: 'Exact Evidence Span' },
  { field: 'uncertainty', label: 'Uncertainty & Limits' },
];

export function CorpusItemCard({
  item,
  analysis,
  override,
  hasUnlinkedLegacyReview = false,
  analyzing,
  onAnalyzeOne,
  onSaveOverride,
  onConfirmAi,
  onMaskItemPii,
  onDeleteItem,
}: CorpusItemCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<HumanOverrideFields>({
    primary_theme: 'other_or_unclear',
    secondary_theme: 'none',
    status_90_day: 'not_established',
    explicitly_supported_category: item.category || 'not_stated',
    explicitly_supported_city: item.city || 'not_stated',
    uncertainty: '',
    evidence_span: '',
  });
  const [disposition, setDisposition] =
    useState<ReviewDisposition>('overridden');
  const [reviewerId, setReviewerId] = useState('');
  const [reviewerNote, setReviewerNote] = useState('');

  const aiOut = analysis?.ai_output ?? null;
  const effective = override?.corrected ?? aiOut;
  const piiScan = useMemo(() => scanTextForPii(item.excerpt), [item.excerpt]);

  const activeEvidenceSpan =
    override?.corrected.evidence_span || aiOut?.evidence_span || '';

  const draftSpanTrimmed = (draft.evidence_span || '').trim();
  const draftSpanValid =
    !draftSpanTrimmed || item.excerpt.includes(draftSpanTrimmed);

  function openEditor() {
    const base = override?.corrected ?? aiOut;
    setDraft({
      primary_theme:
        (base?.primary_theme as PrimaryTheme) || 'other_or_unclear',
      secondary_theme: (base?.secondary_theme as SecondaryTheme) || 'none',
      status_90_day: (base?.status_90_day as Status90Day) || 'not_established',
      explicitly_supported_category:
        base?.explicitly_supported_category || item.category || 'not_stated',
      explicitly_supported_city:
        base?.explicitly_supported_city || item.city || 'not_stated',
      uncertainty: base?.uncertainty || '',
      evidence_span: base?.evidence_span || aiOut?.evidence_span || '',
    });
    setDisposition(override?.disposition || 'overridden');
    setReviewerId(override?.reviewer_id || '');
    setReviewerNote(override?.reviewer_note || '');
    setEditing(true);
  }

  function handleSave() {
    onSaveOverride(
      item.id,
      {
        ...draft,
        evidence_span: draft.evidence_span?.trim() || undefined,
      },
      reviewerNote.trim(),
      {
        disposition,
        reviewerId: reviewerId.trim(),
      }
    );
    setEditing(false);
  }

  function formatDisplayValue(field: string, value: string | undefined): string {
    if (!value) return 'not_stated';
    if (field === 'primary_theme' || field === 'secondary_theme') {
      return THEME_LABELS[value] ? `${value} (${THEME_LABELS[value]})` : value;
    }
    return value;
  }

  const overrideDisposition = override?.disposition || 'overridden';

  return (
    <article
      aria-label={`Feedback item ${item.id}`}
      className="rounded-lg border border-slate-200 bg-white overflow-hidden"
    >
      {/* Top item header */}
      <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap sm:flex-nowrap items-start justify-between gap-4">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 className="text-base font-semibold font-mono text-slate-900">
              {item.id}
            </h3>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            {item.provenance === 'synthetic_demo' ? (
              <span className="text-xs font-semibold text-violet-800">
                Synthetic Demo (Invented)
              </span>
            ) : (
              <span className="text-xs font-semibold text-blue-800">
                Permitted Public Corpus
              </span>
            )}

            {analysis?.validation_status === 'validated' && (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Schema & Span Validated</span>
                </span>
              </>
            )}

            {analysis?.validation_status === 'flagged_for_review' && (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Flagged for Review</span>
                </span>
              </>
            )}

            {override && (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span
                  className={`text-xs font-semibold ${
                    overrideDisposition === 'confirmed_ai'
                      ? 'text-emerald-800'
                      : overrideDisposition === 'needs_adjudication'
                        ? 'text-red-800'
                        : 'text-amber-800'
                  }`}
                >
                  {overrideDisposition === 'confirmed_ai'
                    ? 'Human Confirmed AI'
                    : overrideDisposition === 'needs_adjudication'
                      ? 'Needs Adjudication (Held Out)'
                      : 'Human Override Active'}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
            <span>Source: {item.source_family || 'not_stated'}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Published: {item.publication_date || 'not_stated'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Accessed: {item.access_date || 'not_stated'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Metadata Category: {item.category || 'not_stated'}</span>
            <span aria-hidden="true">·</span>
            <span>Metadata City: {item.city || 'not_stated'}</span>
          </div>

          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <span>Public URL:</span>
            {isSafeHttpUrl(item.public_url) ? (
              <a
                href={item.public_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-900 underline underline-offset-2 break-all"
              >
                <span>{item.public_url}</span>
                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
              </a>
            ) : (
              <span className="font-mono text-slate-600">
                {item.public_url || 'not_stated'}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={analyzing}
            onClick={() => onAnalyzeOne(item)}
            aria-label={`Analyze ${item.id}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Analyze Item</span>
          </button>

          {aiOut && overrideDisposition !== 'confirmed_ai' && (
            <button
              type="button"
              onClick={() => onConfirmAi(item.id)}
              aria-label={`Confirm AI output for ${item.id}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Confirm AI</span>
            </button>
          )}

          <button
            type="button"
            onClick={openEditor}
            aria-label={`Review or override ${item.id}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <PenLine className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Review / Override</span>
          </button>

          {item.provenance === 'public_corpus' && onDeleteItem && (
            <button
              type="button"
              disabled={analyzing}
              onClick={() => onDeleteItem(item.id)}
              aria-label={`Remove ${item.id}`}
              className="inline-flex items-center justify-center p-2 text-slate-500 hover:text-red-700 hover:bg-red-50 border border-slate-200 rounded-md transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Excerpt + PII Warning + Errors + Results */}
      <div className="p-5 space-y-4">
        {piiScan.hasPii && (
          <div
            role="status"
            className="rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950"
          >
            <div className="flex items-center gap-2">
              <ShieldAlert
                className="w-4 h-4 text-amber-700 shrink-0"
                aria-hidden="true"
              />
              <span>
                <strong className="font-semibold">
                  Potential PII Detected (Heuristic Only):
                </strong>{' '}
                {piiScan.findings
                  .map((f) => `${f.label} (${f.count})`)
                  .join(' · ')}{' '}
                — pattern checks do not catch all personal information.
              </span>
            </div>
            {item.provenance === 'public_corpus' && onMaskItemPii && (
              <button
                type="button"
                onClick={() => onMaskItemPii(item.id)}
                aria-label={`Mask detected PII in ${item.id}`}
                className="px-2.5 py-1 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100 rounded cursor-pointer"
              >
                Mask PII
              </button>
            )}
          </div>
        )}

        {hasUnlinkedLegacyReview && !override && (
          <div
            role="note"
            className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600"
          >
            An older item-keyed review with no run ID is preserved separately
            and is not automatically applied to this AI run. Save a new review
            below to link one to this run.
          </div>
        )}

        <HighlightedExcerpt excerpt={item.excerpt} span={activeEvidenceSpan} />

        {analysis && !analysis.ok && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
          >
            <strong className="font-semibold">
              Analysis Error ({analysis.code || 'API_ERROR'}):
            </strong>{' '}
            {analysis.error}
          </div>
        )}

        {analysis?.validation_errors &&
          analysis.validation_errors.length > 0 && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 space-y-1.5"
            >
              <p className="font-semibold">
                Validation Flagged (Not Silently Repaired — Excluded from
                Exploratory Comparisons Unless Human-Reviewed):
              </p>
              <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm">
                {analysis.validation_errors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            </div>
          )}

        {effective ? (
          <div className="space-y-2">
            {analysis?.model && (
              <p className="text-xs text-slate-500 font-mono">
                Model: {analysis.model} · Prompt: {analysis.prompt_version} ·
                Analyzed:{' '}
                {analysis.analyzed_at
                  ? new Date(analysis.analyzed_at).toLocaleString()
                  : '—'}
                {analysis.token_usage
                  ? ` · Tokens: ${analysis.token_usage.totalTokens}`
                  : ''}
              </p>
            )}
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3.5 w-52">Field</th>
                    <th className="py-2.5 px-3.5">
                      {override
                        ? overrideDisposition === 'confirmed_ai'
                          ? 'Effective Classification (Human Confirmed)'
                          : overrideDisposition === 'needs_adjudication'
                            ? 'Draft Classification (Needs Adjudication)'
                            : 'Effective Classification (Human Override)'
                        : 'Gemini Structured Output'}
                    </th>
                    {override && aiOut && (
                      <th className="py-2.5 px-3.5 text-slate-500">
                        Retained Original AI Output
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800">
                  {CLASSIFICATION_ROWS.map(({ field, label }) => {
                    const effVal =
                      (
                        effective as unknown as Record<
                          string,
                          string | undefined
                        >
                      )[field] ?? aiOut?.[field];
                    const origVal = aiOut?.[field];
                    const changed = Boolean(
                      override && aiOut && effVal !== origVal
                    );

                    return (
                      <tr
                        key={field}
                        className={changed ? 'bg-amber-50/50' : undefined}
                      >
                        <th className="py-2.5 px-3.5 font-medium text-xs text-slate-600 align-top">
                          {label}
                        </th>
                        <td className="py-2.5 px-3.5 text-sm align-top break-words">
                          {field === 'status_90_day' ? (
                            <span
                              className={`font-mono text-xs font-semibold ${
                                effVal === 'yes'
                                  ? 'text-emerald-800'
                                  : effVal === 'no'
                                    ? 'text-red-800'
                                    : 'text-slate-700'
                              }`}
                            >
                              {effVal || 'not_established'}
                            </span>
                          ) : field === 'evidence_span' ? (
                            <span className="font-mono text-xs bg-amber-100/70 px-1.5 py-0.5 rounded-xs text-slate-900">
                              &ldquo;{effVal || ''}&rdquo;
                            </span>
                          ) : (
                            formatDisplayValue(field, effVal)
                          )}
                        </td>
                        {override && aiOut && (
                          <td className="py-2.5 px-3.5 text-xs text-slate-500 align-top break-words">
                            {formatDisplayValue(field, origVal)}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {(override?.reviewer_note || override?.reviewer_id) && (
              <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3.5 py-2">
                <strong className="font-semibold">
                  Review Record
                  {override.reviewer_id ? ` (${override.reviewer_id})` : ''}:
                </strong>{' '}
                {override.reviewer_note || 'No note provided.'}{' '}
                <span className="text-amber-700/80 font-mono">
                  ({new Date(override.updated_at).toLocaleString()})
                </span>
              </p>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Not yet analyzed. Click{' '}
            <strong className="text-slate-700">Analyze Item</strong> or run a
            batch analysis above, or click{' '}
            <strong className="text-slate-700">Review / Override</strong> to
            record a manual human label.
          </p>
        )}

        {/* Inline Review / Override Editor */}
        {editing && (
          <div className="rounded-md border border-slate-300 bg-slate-50 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-900">
                Human Review & Override — {item.id} (Original AI Output
                Retained)
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor={`ov-disp-${item.id}`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Review Disposition
                </label>
                <select
                  id={`ov-disp-${item.id}`}
                  value={disposition}
                  onChange={(e) =>
                    setDisposition(e.target.value as ReviewDisposition)
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  <option value="overridden">Human Override</option>
                  <option value="confirmed_ai">Confirm AI Classification</option>
                  <option value="needs_adjudication">
                    Needs Adjudication (Hold Out)
                  </option>
                </select>
              </div>

              <div>
                <label
                  htmlFor={`ov-rev-${item.id}`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Reviewer ID / Initials (Optional)
                </label>
                <input
                  id={`ov-rev-${item.id}`}
                  type="text"
                  placeholder="e.g. R1"
                  value={reviewerId}
                  onChange={(e) => setReviewerId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor={`ov-pt-${item.id}`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Primary Theme
                </label>
                <select
                  id={`ov-pt-${item.id}`}
                  value={draft.primary_theme}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      primary_theme: e.target.value as PrimaryTheme,
                    })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  {ALLOWED_THEMES.map((t) => (
                    <option key={t} value={t}>
                      {t} — {THEME_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={`ov-st-${item.id}`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Secondary Theme
                </label>
                <select
                  id={`ov-st-${item.id}`}
                  value={draft.secondary_theme}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      secondary_theme: e.target.value as SecondaryTheme,
                    })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  <option value="none">none — None</option>
                  {ALLOWED_THEMES.map((t) => (
                    <option key={t} value={t}>
                      {t} — {THEME_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={`ov-90-${item.id}`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  90-Day Qualifying Status
                </label>
                <select
                  id={`ov-90-${item.id}`}
                  value={draft.status_90_day}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      status_90_day: e.target.value as Status90Day,
                    })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  {ALLOWED_90_DAY_STATUS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={`ov-cat-${item.id}`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Explicitly Supported Category
                </label>
                <input
                  id={`ov-cat-${item.id}`}
                  type="text"
                  value={draft.explicitly_supported_category}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      explicitly_supported_category: e.target.value,
                    })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor={`ov-city-${item.id}`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Explicitly Supported City
                </label>
                <input
                  id={`ov-city-${item.id}`}
                  type="text"
                  value={draft.explicitly_supported_city}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      explicitly_supported_city: e.target.value,
                    })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor={`ov-unc-${item.id}`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Uncertainty & Limits
                </label>
                <input
                  id={`ov-unc-${item.id}`}
                  type="text"
                  placeholder="Note ambiguities or missing timeframe"
                  value={draft.uncertainty}
                  onChange={(e) =>
                    setDraft({ ...draft, uncertainty: e.target.value })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor={`ov-note-${item.id}`}
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Reviewer Rationale (No Personal Info)
                </label>
                <input
                  id={`ov-note-${item.id}`}
                  type="text"
                  placeholder="Why this label was adjusted or confirmed"
                  value={reviewerNote}
                  onChange={(e) => setReviewerNote(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor={`ov-span-${item.id}`}
                    className="text-xs font-semibold text-slate-700"
                  >
                    Verified Evidence Span (Exact Substring of Excerpt)
                  </label>
                  {draftSpanTrimmed && (
                    <span
                      className={`text-xs font-medium ${
                        draftSpanValid ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {draftSpanValid
                        ? 'Exact substring match verified'
                        : 'Span does not appear verbatim in excerpt'}
                    </span>
                  )}
                </div>
                <input
                  id={`ov-span-${item.id}`}
                  type="text"
                  placeholder="Paste an exact verbatim substring from the excerpt"
                  value={draft.evidence_span || ''}
                  onChange={(e) =>
                    setDraft({ ...draft, evidence_span: e.target.value })
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={!draftSpanValid}
                onClick={handleSave}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                Save Human Review
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
