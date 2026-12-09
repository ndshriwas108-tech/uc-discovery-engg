import { AlertTriangle, Download, X } from 'lucide-react';

export type SensitiveExportKind =
  | 'snapshot'
  | 'correction_log_csv'
  | 'correction_log_json';

interface SensitiveExportModalProps {
  kind: SensitiveExportKind;
  itemCount: number;
  correctionLogCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}

export function SensitiveExportModal({
  kind,
  itemCount,
  correctionLogCount,
  onCancel,
  onConfirm,
}: SensitiveExportModalProps) {
  const isSnapshot = kind === 'snapshot';
  const formatLabel =
    kind === 'snapshot'
      ? 'Workspace Snapshot JSON'
      : kind === 'correction_log_csv'
        ? 'Correction Log CSV'
        : 'Correction Log JSON';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sensitive-export-title"
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className="w-5 h-5 text-amber-700 shrink-0"
              aria-hidden="true"
            />
            <h2
              id="sensitive-export-title"
              className="text-base font-semibold text-slate-900"
            >
              Sensitive-Data Warning — {formatLabel}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close sensitive-data export warning"
            onClick={onCancel}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs sm:text-sm text-slate-700 leading-relaxed">
          <div
            role="alert"
            className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 space-y-1.5"
          >
            <p className="font-semibold">
              {isSnapshot
                ? `This workspace snapshot (${itemCount} item${itemCount === 1 ? '' : 's'}, ${correctionLogCount} log event${correctionLogCount === 1 ? '' : 's'}) includes full unredacted session data:`
                : `This correction log export (${correctionLogCount} audit event${correctionLogCount === 1 ? '' : 's'}) may include sensitive review details:`}
            </p>
            <ul className="list-disc pl-5 space-y-1">
              {isSnapshot ? (
                <>
                  <li>Raw feedback excerpts and source URLs.</li>
                  <li>AI outputs and verbatim evidence spans across all runs.</li>
                  <li>
                    Reviewer IDs, reviewer notes, run-linked reviews, preserved
                    legacy item-keyed reviews, and the full correction log.
                  </li>
                  <li>Any locked gold-set evaluation tables in this session.</li>
                </>
              ) : (
                <>
                  <li>Reviewer IDs and free-text reviewer notes.</li>
                  <li>
                    Recorded before/after field values, including verbatim
                    evidence spans or uncertainty notes.
                  </li>
                </>
              )}
            </ul>
          </div>

          <p className="text-xs text-slate-600">
            Heuristic PII checks only match common patterns and do{' '}
            <strong className="text-slate-800">not</strong> catch all personal
            information. Inspect this file manually and store or share it only
            under your permitted research protocol.
          </p>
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
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Confirm &amp; Download</span>
          </button>
        </div>
      </div>
    </div>
  );
}
