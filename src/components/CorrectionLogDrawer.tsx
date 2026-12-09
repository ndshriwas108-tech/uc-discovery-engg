import { useMemo, useState } from 'react';
import { Download, Search, X } from 'lucide-react';
import type {
  CorrectionLogEntry,
  ReviewDisposition,
} from '../shared/types.ts';

interface CorrectionLogDrawerProps {
  entries: CorrectionLogEntry[];
  activeItemIds?: string[];
  onClose: () => void;
  onExport: (format: 'csv' | 'json') => void;
}

const DISPOSITION_LABELS: Record<ReviewDisposition, string> = {
  confirmed_ai: 'Confirmed AI',
  overridden: 'Human Override',
  needs_adjudication: 'Needs Adjudication',
};

export function CorrectionLogDrawer({
  entries,
  activeItemIds,
  onClose,
  onExport,
}: CorrectionLogDrawerProps) {
  const activeItemSet = useMemo(
    () => (activeItemIds ? new Set(activeItemIds) : null),
    [activeItemIds]
  );
  const archivedEntryCount = useMemo(() => {
    if (!activeItemSet) return 0;
    return entries.filter((e) => !activeItemSet.has(e.item_id)).length;
  }, [entries, activeItemSet]);
  const [query, setQuery] = useState('');
  const [dispositionFilter, setDispositionFilter] = useState<
    'all' | ReviewDisposition
  >('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...entries]
      .reverse()
      .filter((entry) => {
        const disp = entry.disposition || 'overridden';
        if (dispositionFilter !== 'all' && disp !== dispositionFilter) {
          return false;
        }
        if (!q) return true;
        return (
          entry.item_id.toLowerCase().includes(q) ||
          (entry.reviewer_id || '').toLowerCase().includes(q) ||
          (entry.reviewer_note || '').toLowerCase().includes(q) ||
          (entry.run_id || '').toLowerCase().includes(q) ||
          entry.changed_fields.some(
            (c) =>
              c.field.toLowerCase().includes(q) ||
              c.original_ai.toLowerCase().includes(q) ||
              c.human_override.toLowerCase().includes(q)
          )
        );
      });
  }, [entries, query, dispositionFilter]);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="correction-log-title"
    >
      <div className="w-full max-w-2xl bg-white h-full border-l border-slate-200 flex flex-col shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2
              id="correction-log-title"
              className="text-base font-semibold text-slate-900"
            >
              Append-Only Correction & Review Log
            </h2>
            <p className="text-xs text-slate-500 tabular-nums mt-0.5">
              {entries.length} recorded audit event
              {entries.length === 1 ? '' : 's'}
              {archivedEntryCount > 0
                ? ` · ${archivedEntryCount} from deleted/archived item${
                    archivedEntryCount === 1 ? '' : 's'
                  }`
                : ''}{' '}
              (original AI outputs and older entries preserved separately;
              exports prompt a sensitive-data warning)
            </p>
          </div>
          <button
            type="button"
            aria-label="Close correction log"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Filter & Export Controls */}
        <div className="px-6 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="relative flex-1 min-w-44">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search correction log"
              placeholder="Search item ID, field, reviewer, note..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
            />
          </div>

          <select
            aria-label="Filter correction log by disposition"
            value={dispositionFilter}
            onChange={(e) =>
              setDispositionFilter(e.target.value as 'all' | ReviewDisposition)
            }
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <option value="all">All Dispositions</option>
            <option value="confirmed_ai">Confirmed AI</option>
            <option value="overridden">Human Override</option>
            <option value="needs_adjudication">Needs Adjudication</option>
          </select>

          <button
            type="button"
            disabled={entries.length === 0}
            onClick={() => onExport('csv')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            disabled={entries.length === 0}
            onClick={() => onExport('json')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>JSON</span>
          </button>
        </div>

        {/* Entries List */}
        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          {filtered.length === 0 ? (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500">
              {entries.length === 0
                ? 'No human review or override events recorded yet.'
                : 'No log entries match your current filter.'}
            </div>
          ) : (
            filtered.map((entry, idx) => {
              const disp = entry.disposition || 'overridden';
              const isOrphaned = Boolean(
                activeItemSet && !activeItemSet.has(entry.item_id)
              );
              return (
                <article
                  key={`${entry.timestamp}-${entry.item_id}-${idx}`}
                  className={`rounded-md border p-4 space-y-2 text-xs ${
                    isOrphaned
                      ? 'border-amber-200 bg-amber-50/30'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-slate-900">
                        {entry.item_id}
                      </span>
                      {isOrphaned && (
                        <span className="px-1.5 py-0.5 text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 rounded">
                          Archived · Source Item Deleted
                        </span>
                      )}
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`font-semibold ${
                          disp === 'confirmed_ai'
                            ? 'text-emerald-800'
                            : disp === 'needs_adjudication'
                              ? 'text-red-800'
                              : 'text-amber-800'
                        }`}
                      >
                        {DISPOSITION_LABELS[disp]}
                      </span>
                      {entry.reviewer_id && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-600">
                            Reviewer: {entry.reviewer_id}
                          </span>
                        </>
                      )}
                    </div>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {new Date(entry.timestamp).toLocaleString()}
                    </span>
                  </div>

                  {(entry.run_id || entry.model) && (
                    <p className="font-mono text-[11px] text-slate-500">
                      Run: {entry.run_id || 'manual'} · Model:{' '}
                      {entry.model || '—'} · Prompt:{' '}
                      {entry.prompt_version || '—'}
                    </p>
                  )}

                  {entry.changed_fields.length > 0 ? (
                    <ul className="space-y-1 bg-slate-50 border border-slate-200 rounded p-2.5 font-mono text-[11px] text-slate-800">
                      {entry.changed_fields.map((c) => (
                        <li key={c.field}>
                          <span className="font-semibold text-slate-900">
                            {c.field}:
                          </span>{' '}
                          <span className="text-slate-500">
                            {c.original_ai || '(empty)'}
                          </span>{' '}
                          →{' '}
                          <span className="text-amber-900 font-semibold">
                            {c.human_override || '(empty)'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-slate-600 italic">
                      Zero field diffs recorded (confirmed existing values or
                      updated disposition/note).
                    </p>
                  )}

                  {entry.reviewer_note && (
                    <p className="text-slate-700">
                      <strong className="font-semibold text-slate-900">
                        Note:
                      </strong>{' '}
                      {entry.reviewer_note}
                    </p>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
