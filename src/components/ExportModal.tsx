import { useMemo, useState } from 'react';
import { AlertTriangle, Download, ShieldCheck, X } from 'lucide-react';
import type { FeedbackItem } from '../shared/types.ts';
import { summarizeItemsPii } from '../utils/pii.ts';

export type ExportPrivacyMode = 'redacted' | 'full';

interface ExportModalProps {
  initialFormat: 'csv' | 'json';
  items: FeedbackItem[];
  activeRunLabel: string;
  onCancel: () => void;
  onDownload: (options: {
    format: 'csv' | 'json';
    privacyMode: ExportPrivacyMode;
  }) => void;
}

export function ExportModal({
  initialFormat,
  items,
  activeRunLabel,
  onCancel,
  onDownload,
}: ExportModalProps) {
  const [format, setFormat] = useState<'csv' | 'json'>(initialFormat);
  const [privacyMode, setPrivacyMode] = useState<ExportPrivacyMode>('redacted');

  const piiSummary = useMemo(() => summarizeItemsPii(items), [items]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2
              id="export-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              Privacy-Conscious Results Export
            </h2>
            <p className="text-xs text-slate-500 font-mono mt-0.5">
              {items.length} item{items.length === 1 ? '' : 's'} · {activeRunLabel}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close export modal"
            onClick={onCancel}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Privacy Mode Selection */}
          <fieldset className="space-y-2.5">
            <legend className="text-xs font-semibold text-slate-700">
              1. Export Detail Level (Reduced-Detail Default)
            </legend>

            <label
              className={`block rounded-md border p-3.5 cursor-pointer transition-colors ${
                privacyMode === 'redacted'
                  ? 'border-blue-600 bg-blue-50/40'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <input
                  type="radio"
                  name="export-privacy"
                  value="redacted"
                  checked={privacyMode === 'redacted'}
                  onChange={() => setPrivacyMode('redacted')}
                  className="mt-0.5"
                />
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                    <ShieldCheck
                      className="w-4 h-4 text-emerald-700"
                      aria-hidden="true"
                    />
                    <span>Reduced-Detail Research Export (Default)</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Omits raw <code className="font-mono">excerpt</code> text,{' '}
                    <code className="font-mono">public_url</code> links,{' '}
                    <code className="font-mono">ai_evidence_span</code>,{' '}
                    <code className="font-mono">reviewer_id</code>, and{' '}
                    <code className="font-mono">reviewer_note</code>. Retains{' '}
                    <code className="font-mono">item_id</code>,{' '}
                    <code className="font-mono">content_hash</code>, provenance,
                    run metadata, structured labels, and validation flags.
                  </p>
                </div>
              </div>
            </label>

            <label
              className={`block rounded-md border p-3.5 cursor-pointer transition-colors ${
                privacyMode === 'full'
                  ? 'border-amber-600 bg-amber-50/40'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <input
                  type="radio"
                  name="export-privacy"
                  value="full"
                  checked={privacyMode === 'full'}
                  onChange={() => setPrivacyMode('full')}
                  className="mt-0.5"
                />
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                    <AlertTriangle
                      className="w-4 h-4 text-amber-700"
                      aria-hidden="true"
                    />
                    <span>
                      Full Detail Export (Explicit Choice — Includes Excerpts,
                      URLs, Evidence Spans &amp; Reviewer Notes)
                    </span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Includes raw <code className="font-mono">excerpt</code>,{' '}
                    <code className="font-mono">public_url</code>,{' '}
                    <code className="font-mono">ai_evidence_span</code>,{' '}
                    <code className="font-mono">reviewer_id</code>, and{' '}
                    <code className="font-mono">reviewer_note</code>. Only
                    select this explicitly for permitted material handled under
                    your research protocol.
                  </p>
                </div>
              </div>
            </label>
          </fieldset>

          {privacyMode === 'redacted' && (
            <div
              role="note"
              className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 leading-relaxed"
            >
              <strong className="font-semibold text-slate-900">
                Not Guaranteed to Be De-Identified:
              </strong>{' '}
              Reduced-detail exports omit excerpts, URLs, evidence spans,
              reviewer IDs, and notes, but remaining metadata, IDs, or
              structured fields may still be identifying. Inspect the file
              before sharing.
            </div>
          )}

          {privacyMode === 'full' && piiSummary.totalMatches > 0 && (
            <div
              role="alert"
              className="rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
            >
              <strong className="font-semibold">
                Potential Identifier Warning:
              </strong>{' '}
              {piiSummary.flaggedItemIds.length} item(s) match heuristic email,
              phone, @handle, or order ID patterns. Heuristic detection does not
              catch all personal information (such as names, street addresses,
              or free-text identifiers).
            </div>
          )}

          {privacyMode === 'full' && piiSummary.totalMatches === 0 && (
            <div
              role="note"
              className="rounded-md border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950"
            >
              <strong className="font-semibold">Manual Review Required:</strong>{' '}
              Heuristic PII checks found no pattern matches, but heuristic
              detection does not catch all personal information (such as names,
              addresses, or indirect identifiers).
            </div>
          )}

          {/* File Format Selection */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-slate-700">
              2. File Format
            </legend>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
                <input
                  type="radio"
                  name="export-format"
                  value="csv"
                  checked={format === 'csv'}
                  onChange={() => setFormat('csv')}
                />
                <span>CSV (Spreadsheet-safe formula escaping)</span>
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
                <input
                  type="radio"
                  name="export-format"
                  value="json"
                  checked={format === 'json'}
                  onChange={() => setFormat('json')}
                />
                <span>JSON</span>
              </label>
            </div>
          </fieldset>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onDownload({ format, privacyMode })}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>
              Download {privacyMode === 'redacted' ? 'Redacted' : 'Full'}{' '}
              {format.toUpperCase()}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
