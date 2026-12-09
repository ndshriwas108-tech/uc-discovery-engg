import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, ShieldAlert, X } from 'lucide-react';
import type {
  EvaluationRow,
  FeedbackItem,
  ProvenanceType,
} from '../shared/types.ts';
import {
  EVALUATION_FIELD_SPECS,
  INTAKE_FIELD_SPECS,
  MAX_SESSION_ITEMS,
  applyColumnMapping,
  downloadFile,
  normalizeEvaluationRows,
  normalizeIntakeRows,
  parseCsv,
  suggestColumnMapping,
  toCsv,
} from '../utils/csv.ts';
import type { SkippedCsvRow } from '../utils/csv.ts';
import {
  computeContentFingerprint,
  redactPiiText,
  summarizeItemsPii,
} from '../utils/pii.ts';

export interface IntakeImportPayload {
  items: FeedbackItem[];
  errors: string[];
  duplicateIds: string[];
  duplicateExcerptIds: string[];
  skippedRows: SkippedCsvRow[];
  mapping: Record<string, string>;
  sourcePolicyNote: string;
  maskedPiiCount: number;
  fileName: string;
}

export interface EvaluationImportPayload {
  rows: EvaluationRow[];
  duplicateIds: string[];
  missingIdCount: number;
  mapping: Record<string, string>;
  fileName: string;
}

interface CsvColumnMapperModalProps {
  mode: 'intake' | 'evaluation';
  title: string;
  fileName: string;
  csvText: string;
  provenance?: ProvenanceType;
  onCancel: () => void;
  onConfirmIntake?: (payload: IntakeImportPayload) => void;
  onConfirmEvaluation?: (payload: EvaluationImportPayload) => void;
}

export function CsvColumnMapperModal({
  mode,
  title,
  fileName,
  csvText,
  provenance = 'public_corpus',
  onCancel,
  onConfirmIntake,
  onConfirmEvaluation,
}: CsvColumnMapperModalProps) {
  const parsed = useMemo(() => parseCsv(csvText), [csvText]);
  const specs =
    mode === 'intake' ? INTAKE_FIELD_SPECS : EVALUATION_FIELD_SPECS;

  const [mapping, setMapping] = useState<Record<string, string>>(() =>
    suggestColumnMapping(parsed.headers, mode)
  );
  const [sourcePolicyNote, setSourcePolicyNote] = useState('');
  const [maskPiiOnImport, setMaskPiiOnImport] = useState(false);

  const mappedRecords = useMemo(
    () => applyColumnMapping(parsed.records, mapping),
    [parsed.records, mapping]
  );

  const intakeDryRun = useMemo(() => {
    if (mode !== 'intake') return null;
    const base = normalizeIntakeRows(mappedRecords, provenance);
    const pii = summarizeItemsPii(base.items);
    return { ...base, pii };
  }, [mode, mappedRecords, provenance]);

  const evalDryRun = useMemo(() => {
    if (mode !== 'evaluation') return null;
    return normalizeEvaluationRows(mappedRecords);
  }, [mode, mappedRecords]);

  const previewRows = useMemo(() => {
    if (mode === 'intake' && intakeDryRun) {
      return intakeDryRun.items.slice(0, 5);
    }
    if (mode === 'evaluation' && evalDryRun) {
      return evalDryRun.rows.slice(0, 5);
    }
    return [];
  }, [mode, intakeDryRun, evalDryRun]);

  const missingRequired = specs.some(
    (s) => s.required && !mapping[s.key]
  );

  const canImport =
    !missingRequired &&
    (mode === 'intake'
      ? Boolean(intakeDryRun && intakeDryRun.items.length > 0)
      : Boolean(evalDryRun && evalDryRun.rows.length > 0));

  function handleDownloadSkipped() {
    if (!intakeDryRun || intakeDryRun.skippedRows.length === 0) return;
    const csv = toCsv(
      ['row_number', 'id', 'reason'],
      intakeDryRun.skippedRows.map((r) => ({
        row_number: r.row_number,
        id: r.id,
        reason: r.reason,
      }))
    );
    downloadFile(
      'repeat-signals-skipped-rows.csv',
      csv,
      'text/csv;charset=utf-8'
    );
  }

  function handleConfirm() {
    if (mode === 'intake' && intakeDryRun && onConfirmIntake) {
      let maskedPiiCount = 0;
      const finalItems = intakeDryRun.items.map((it) => {
        if (!maskPiiOnImport) return it;
        const { redacted, replacements } = redactPiiText(it.excerpt);
        if (replacements > 0) {
          maskedPiiCount += replacements;
          return {
            ...it,
            excerpt: redacted,
            content_hash: computeContentFingerprint(redacted),
          };
        }
        return it;
      });
      onConfirmIntake({
        items: finalItems,
        errors: intakeDryRun.errors,
        duplicateIds: intakeDryRun.duplicateIds,
        duplicateExcerptIds: intakeDryRun.duplicateExcerptIds,
        skippedRows: intakeDryRun.skippedRows,
        mapping,
        sourcePolicyNote: sourcePolicyNote.trim(),
        maskedPiiCount,
        fileName,
      });
      return;
    }

    if (mode === 'evaluation' && evalDryRun && onConfirmEvaluation) {
      onConfirmEvaluation({
        rows: evalDryRun.rows,
        duplicateIds: evalDryRun.duplicateIds,
        missingIdCount: evalDryRun.missingIdCount,
        mapping,
        fileName,
      });
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-mapper-title"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-0.5 min-w-0">
            <h2
              id="csv-mapper-title"
              className="text-base font-semibold text-slate-900"
            >
              {title}
            </h2>
            <p className="text-xs text-slate-500 font-mono truncate">
              File: {fileName} · {parsed.headers.length} columns ·{' '}
              {parsed.records.length} raw row
              {parsed.records.length === 1 ? '' : 's'}
              {mode === 'intake'
                ? ` · Self-Declared Provenance: ${provenance} (not independently verified)`
                : ''}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close CSV column mapper"
            onClick={onCancel}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {parsed.headers.length === 0 ? (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
            >
              No CSV headers or rows were detected in this file.
            </div>
          ) : (
            <>
              {/* Column Mapping Grid */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    1. Map CSV Columns to Schema Fields
                  </h3>
                  <span className="text-xs text-slate-500">
                    Auto-matched known aliases; adjust any column manually.
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {specs.map((spec) => (
                    <div key={spec.key}>
                      <label
                        htmlFor={`csv-map-${spec.key}`}
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        {spec.label}
                        {spec.required && (
                          <span className="text-red-700 ml-1">*</span>
                        )}
                      </label>
                      <select
                        id={`csv-map-${spec.key}`}
                        value={mapping[spec.key] || ''}
                        onChange={(e) =>
                          setMapping((prev) => ({
                            ...prev,
                            [spec.key]: e.target.value,
                          }))
                        }
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                      >
                        <option value="">(Not mapped)</option>
                        {parsed.headers.map((header) => (
                          <option key={header} value={header}>
                            {header}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              {/* Intake Source Policy & Dry-Run Diagnostics */}
              {mode === 'intake' && intakeDryRun && (
                <div className="space-y-4">
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <p className="text-xs text-slate-500">Accepted Rows</p>
                      <p className="text-lg font-semibold font-mono tabular-nums text-emerald-800">
                        {Math.min(intakeDryRun.items.length, MAX_SESSION_ITEMS)}
                        {intakeDryRun.items.length > MAX_SESSION_ITEMS && (
                          <span className="text-xs text-slate-500 font-normal">
                            {' '}
                            / {intakeDryRun.items.length} (capped)
                          </span>
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Skipped Rows</p>
                      <p className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                        {intakeDryRun.skippedRows.length}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Duplicate IDs</p>
                      <p className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                        {intakeDryRun.duplicateIds.length}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">
                        Duplicate Excerpt Text
                      </p>
                      <p className="text-lg font-semibold font-mono tabular-nums text-amber-800">
                        {intakeDryRun.duplicateExcerptIds.length}
                      </p>
                    </div>
                  </div>

                  {intakeDryRun.skippedRows.length > 0 && (
                    <div className="rounded-md border border-amber-200 bg-amber-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                      <div className="flex items-start gap-2">
                        <AlertTriangle
                          className="w-4 h-4 text-amber-700 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <div>
                          <p className="font-semibold">
                            {intakeDryRun.skippedRows.length} row(s) will be
                            skipped during import.
                          </p>
                          <p className="text-amber-900/90 mt-0.5">
                            {intakeDryRun.errors.slice(0, 2).join(' ')}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleDownloadSkipped}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-50 rounded-md cursor-pointer shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Download Skipped Rows CSV</span>
                      </button>
                    </div>
                  )}

                  {intakeDryRun.pii.totalMatches > 0 && (
                    <div
                      role="alert"
                      className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 space-y-2.5 text-xs text-amber-950"
                    >
                      <div className="flex items-start gap-2">
                        <ShieldAlert
                          className="w-4 h-4 text-amber-700 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <div className="space-y-1">
                          <p className="font-semibold">
                            Potential Identifiers Detected (Heuristic Only) in{' '}
                            {intakeDryRun.pii.flaggedItemIds.length} Row(s) (
                            {intakeDryRun.pii.totalMatches} match
                            {intakeDryRun.pii.totalMatches === 1 ? '' : 'es'})
                          </p>
                          <p className="text-amber-900/90">
                            Emails: {intakeDryRun.pii.categoryCounts.email} ·
                            Phones: {intakeDryRun.pii.categoryCounts.phone} ·
                            Handles:{' '}
                            {intakeDryRun.pii.categoryCounts.social_handle} ·
                            Order/Ticket IDs:{' '}
                            {intakeDryRun.pii.categoryCounts.order_or_ticket_id}
                          </p>
                          <p className="text-amber-900/90">
                            Heuristic pattern checks do not catch all personal
                            information (such as names, street addresses, or
                            free-text identifiers).
                          </p>
                        </div>
                      </div>
                      <label className="inline-flex items-center gap-2 font-medium text-slate-900 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={maskPiiOnImport}
                          onChange={(e) => setMaskPiiOnImport(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        <span>
                          Mask detected emails, phone numbers, @handles, and
                          order IDs on import
                        </span>
                      </label>
                    </div>
                  )}

                  {intakeDryRun.pii.totalMatches === 0 && (
                    <p className="text-xs text-slate-500">
                      Heuristic PII checks found no email, phone, @handle, or
                      order ID matches, but heuristic detection does not catch
                      all personal information. Review excerpts manually before
                      analysis.
                    </p>
                  )}

                  <div>
                    <label
                      htmlFor="csv-source-policy-note"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Source Provenance / Permission Note (Recorded in Intake
                      Manifest)
                    </label>
                    <input
                      id="csv-source-policy-note"
                      type="text"
                      placeholder="e.g. Public subreddit export collected manually under academic review; no private customer records."
                      value={sourcePolicyNote}
                      onChange={(e) => setSourcePolicyNote(e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
                    />
                  </div>
                </div>
              )}

              {/* Evaluation Dry-Run Diagnostics */}
              {mode === 'evaluation' && evalDryRun && (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-4 grid grid-cols-3 gap-3">
                  <div>
                    <p className="text-xs text-slate-500">Unique Mapped Rows</p>
                    <p className="text-lg font-semibold font-mono tabular-nums text-emerald-800">
                      {evalDryRun.rows.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">
                      Duplicate IDs Skipped
                    </p>
                    <p className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                      {evalDryRun.duplicateIds.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Missing Item IDs</p>
                    <p className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                      {evalDryRun.missingIdCount}
                    </p>
                  </div>
                </div>
              )}

              {/* 5-Row Preview Table */}
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  2. Mapped Preview (First {previewRows.length} Valid Row
                  {previewRows.length === 1 ? '' : 's'})
                </h3>
                {previewRows.length === 0 ? (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3.5 py-2.5">
                    No valid rows match the current mapping. Map the required
                    column ({mode === 'intake' ? 'Excerpt' : 'Item ID'}) above.
                  </p>
                ) : mode === 'intake' ? (
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="py-2 px-3">ID</th>
                          <th className="py-2 px-3">Source</th>
                          <th className="py-2 px-3">Category / City</th>
                          <th className="py-2 px-3">Excerpt Preview</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-800">
                        {(previewRows as FeedbackItem[]).map((row) => (
                          <tr key={row.id}>
                            <td className="py-2 px-3 font-mono font-semibold whitespace-nowrap">
                              {row.id}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              {row.source_family}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap text-slate-600">
                              {row.category || '—'} · {row.city || '—'}
                            </td>
                            <td className="py-2 px-3 max-w-md truncate">
                              {maskPiiOnImport
                                ? redactPiiText(row.excerpt).redacted
                                : row.excerpt}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="py-2 px-3">item_id</th>
                          <th className="py-2 px-3">primary_theme</th>
                          <th className="py-2 px-3">secondary_theme</th>
                          <th className="py-2 px-3">status_90_day</th>
                          <th className="py-2 px-3">category / city</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-800">
                        {(previewRows as EvaluationRow[]).map((row) => (
                          <tr key={row.item_id}>
                            <td className="py-2 px-3 font-mono font-semibold whitespace-nowrap">
                              {row.item_id}
                            </td>
                            <td className="py-2 px-3 font-mono">
                              {row.primary_theme || '—'}
                            </td>
                            <td className="py-2 px-3 font-mono">
                              {row.secondary_theme || '—'}
                            </td>
                            <td className="py-2 px-3 font-mono">
                              {row.status_90_day || '—'}
                            </td>
                            <td className="py-2 px-3 text-slate-600">
                              {row.explicitly_supported_category || '—'} ·{' '}
                              {row.explicitly_supported_city || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>
              Original CSV stays local in browser; nothing is sent to Gemini
              until you run Analyze.
            </span>
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canImport}
              onClick={handleConfirm}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              {mode === 'intake'
                ? `Confirm Import (${Math.min(
                    intakeDryRun?.items.length || 0,
                    MAX_SESSION_ITEMS
                  )})`
                : `Confirm Lock (${evalDryRun?.rows.length || 0} Rows)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
