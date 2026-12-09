import type {
  EvaluationRow,
  FeedbackItem,
  ProvenanceType,
} from '../shared/types.ts';
import { computeContentFingerprint } from './pii.ts';

export const MAX_EXCERPT_CHARS = 2500;
export const MAX_SESSION_ITEMS = 100;
export const MAX_CSV_BYTES = 2 * 1024 * 1024; // 2 MB browser safety ceiling

export interface SkippedCsvRow {
  row_number: number;
  id: string;
  reason: string;
}

export interface TargetFieldSpec {
  key: string;
  label: string;
  required: boolean;
  aliases: string[];
}

export const INTAKE_FIELD_SPECS: readonly TargetFieldSpec[] = [
  {
    key: 'id',
    label: 'Item ID',
    required: false,
    aliases: ['id', 'item_id', 'record_id', 'post_id', 'review_id'],
  },
  {
    key: 'excerpt',
    label: 'Excerpt / Feedback Text',
    required: true,
    aliases: [
      'excerpt',
      'text',
      'feedback',
      'post_text',
      'source_text',
      'sanitized_source_excerpt',
      'review_text',
      'comment',
    ],
  },
  {
    key: 'source_family',
    label: 'Source Family',
    required: false,
    aliases: ['source_family', 'source', 'platform', 'channel'],
  },
  {
    key: 'public_url',
    label: 'Public URL',
    required: false,
    aliases: ['public_url', 'url', 'link', 'source_url', 'permalink'],
  },
  {
    key: 'publication_date',
    label: 'Publication Date',
    required: false,
    aliases: ['publication_date', 'pub_date', 'date', 'posted_at', 'created_at'],
  },
  {
    key: 'access_date',
    label: 'Access Date',
    required: false,
    aliases: ['access_date', 'retrieved_date', 'collected_date', 'captured_at'],
  },
  {
    key: 'category',
    label: 'Category (if known)',
    required: false,
    aliases: ['category', 'service_category', 'vertical'],
  },
  {
    key: 'city',
    label: 'City (if known)',
    required: false,
    aliases: ['city', 'location', 'metro'],
  },
  {
    key: 'provenance',
    label: 'Declared Provenance (optional)',
    required: false,
    aliases: ['provenance', 'data_type'],
  },
];

export const EVALUATION_FIELD_SPECS: readonly TargetFieldSpec[] = [
  {
    key: 'item_id',
    label: 'Item ID',
    required: true,
    aliases: ['item_id', 'id', 'record_id'],
  },
  {
    key: 'primary_theme',
    label: 'Primary Theme',
    required: false,
    aliases: [
      'primary_theme',
      'effective_primary_theme',
      'ai_primary_theme',
      'human_primary_theme',
      'theme_primary',
    ],
  },
  {
    key: 'secondary_theme',
    label: 'Secondary Theme',
    required: false,
    aliases: [
      'secondary_theme',
      'effective_secondary_theme',
      'ai_secondary_theme',
      'human_secondary_theme',
      'theme_secondary',
    ],
  },
  {
    key: 'status_90_day',
    label: '90-Day Status',
    required: false,
    aliases: [
      'status_90_day',
      'effective_status_90_day',
      'ai_status_90_day',
      'human_status_90_day',
      'repeat_90_day',
      'qualifying_90_day',
    ],
  },
  {
    key: 'explicitly_supported_category',
    label: 'Supported Category',
    required: false,
    aliases: [
      'explicitly_supported_category',
      'effective_category',
      'category',
      'service_category',
    ],
  },
  {
    key: 'explicitly_supported_city',
    label: 'Supported City',
    required: false,
    aliases: [
      'explicitly_supported_city',
      'effective_city',
      'city',
      'location',
    ],
  },
  {
    key: 'validation_status',
    label: 'Validation Status',
    required: false,
    aliases: ['validation_status', 'status'],
  },
  {
    key: 'notes',
    label: 'Reviewer / Gold Notes',
    required: false,
    aliases: ['notes', 'reviewer_notes', 'reviewer_note', 'adjudication_notes'],
  },
];

export function parseCsv(text: string): {
  headers: string[];
  records: Record<string, string>[];
} {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const clean = String(text || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonEmpty = rows.filter((r) => r.some((cell) => cell.trim() !== ''));
  if (nonEmpty.length === 0) return { headers: [], records: [] };

  const headers = nonEmpty[0].map((h) => h.trim());
  const records = nonEmpty.slice(1).map((cells) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (cells[idx] ?? '').trim();
    });
    return obj;
  });

  return { headers, records };
}

function normKey(key: string): string {
  return String(key || '')
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .trim();
}

function getField(record: Record<string, string>, aliases: string[]): string {
  const map: Record<string, string> = {};
  for (const [k, v] of Object.entries(record)) {
    map[normKey(k)] = v;
  }
  for (const alias of aliases) {
    if (map[alias] !== undefined && map[alias] !== '') {
      return map[alias];
    }
  }
  return '';
}

export function suggestColumnMapping(
  headers: string[],
  mode: 'intake' | 'evaluation'
): Record<string, string> {
  const specs = mode === 'intake' ? INTAKE_FIELD_SPECS : EVALUATION_FIELD_SPECS;
  const normalizedHeaders = headers.map((raw) => ({
    raw,
    norm: normKey(raw),
  }));
  const usedHeaders = new Set<string>();
  const mapping: Record<string, string> = {};

  for (const spec of specs) {
    let matched = '';
    for (const alias of spec.aliases) {
      const found = normalizedHeaders.find(
        (h) => h.norm === alias && !usedHeaders.has(h.raw)
      );
      if (found) {
        matched = found.raw;
        usedHeaders.add(found.raw);
        break;
      }
    }
    mapping[spec.key] = matched;
  }

  return mapping;
}

export function applyColumnMapping(
  records: Record<string, string>[],
  mapping: Record<string, string>
): Record<string, string>[] {
  return records.map((rec) => {
    const mapped: Record<string, string> = {};
    for (const [targetKey, sourceHeader] of Object.entries(mapping)) {
      if (sourceHeader && rec[sourceHeader] !== undefined) {
        mapped[targetKey] = rec[sourceHeader];
      }
    }
    return mapped;
  });
}

export function normalizeIntakeRows(
  records: Record<string, string>[],
  provenance: ProvenanceType
): {
  items: FeedbackItem[];
  errors: string[];
  duplicateIds: string[];
  duplicateExcerptIds: string[];
  skippedRows: SkippedCsvRow[];
} {
  const errors: string[] = [];
  const duplicateIds: string[] = [];
  const duplicateExcerptIds: string[] = [];
  const skippedRows: SkippedCsvRow[] = [];
  const items: FeedbackItem[] = [];
  const seenIds = new Set<string>();
  const seenHashes = new Set<string>();

  records.forEach((rec, index) => {
    const rowNum = index + 2;
    const id =
      getField(rec, ['id', 'item_id', 'record_id']) || `ROW-${index + 1}`;
    const excerpt = getField(rec, [
      'excerpt',
      'text',
      'feedback',
      'post_text',
      'source_text',
      'sanitized_source_excerpt',
    ]);
    const source_family = getField(rec, [
      'source_family',
      'source',
      'platform',
    ]);
    const public_url = getField(rec, [
      'public_url',
      'url',
      'link',
      'source_url',
    ]);
    const publication_date = getField(rec, [
      'publication_date',
      'pub_date',
      'date',
    ]);
    const access_date = getField(rec, ['access_date', 'retrieved_date']);
    const category = getField(rec, ['category', 'service_category']);
    const city = getField(rec, ['city', 'location']);

    const declared = getField(rec, ['provenance']);
    if (declared && declared !== provenance) {
      const reason = `provenance ${declared} conflicts with selected ${provenance}; skipped.`;
      errors.push(`Row ${rowNum} (${id}): ${reason}`);
      skippedRows.push({ row_number: rowNum, id, reason });
      return;
    }
    if (!excerpt) {
      const reason = 'skipped because excerpt is empty.';
      errors.push(`Row ${rowNum} (${id}): ${reason}`);
      skippedRows.push({ row_number: rowNum, id, reason });
      return;
    }
    if (excerpt.length > MAX_EXCERPT_CHARS) {
      const reason = `skipped because excerpt exceeds ${MAX_EXCERPT_CHARS} characters.`;
      errors.push(`Row ${rowNum} (${id}): ${reason}`);
      skippedRows.push({ row_number: rowNum, id, reason });
      return;
    }
    if (seenIds.has(id)) {
      duplicateIds.push(id);
      const reason = `duplicate ID "${id}" rejected.`;
      errors.push(`Row ${rowNum}: ${reason}`);
      skippedRows.push({ row_number: rowNum, id, reason });
      return;
    }
    seenIds.add(id);

    const content_hash = computeContentFingerprint(excerpt);
    if (seenHashes.has(content_hash)) {
      duplicateExcerptIds.push(id);
    } else {
      seenHashes.add(content_hash);
    }

    items.push({
      id,
      provenance,
      source_family: source_family || 'unspecified_public_source',
      public_url,
      publication_date,
      access_date,
      category,
      city,
      excerpt,
      content_hash,
    });
  });

  return {
    items,
    errors,
    duplicateIds: Array.from(new Set(duplicateIds)),
    duplicateExcerptIds: Array.from(new Set(duplicateExcerptIds)),
    skippedRows,
  };
}

export function normalizeEvaluationRows(records: Record<string, string>[]): {
  rows: EvaluationRow[];
  duplicateIds: string[];
  missingIdCount: number;
} {
  const seen = new Set<string>();
  const duplicateIds: string[] = [];
  const rows: EvaluationRow[] = [];
  let missingIdCount = 0;

  for (const rec of records) {
    const item_id = getField(rec, ['item_id', 'id', 'record_id']);
    if (!item_id) {
      missingIdCount += 1;
      continue;
    }
    if (seen.has(item_id)) {
      duplicateIds.push(item_id);
      continue;
    }
    seen.add(item_id);
    rows.push({
      item_id,
      primary_theme: getField(rec, [
        'primary_theme',
        'effective_primary_theme',
        'ai_primary_theme',
      ]),
      secondary_theme: getField(rec, [
        'secondary_theme',
        'effective_secondary_theme',
        'ai_secondary_theme',
      ]),
      status_90_day: getField(rec, [
        'status_90_day',
        'effective_status_90_day',
        'ai_status_90_day',
      ]),
      explicitly_supported_category: getField(rec, [
        'explicitly_supported_category',
        'effective_category',
        'category',
      ]),
      explicitly_supported_city: getField(rec, [
        'explicitly_supported_city',
        'effective_city',
        'city',
      ]),
      validation_status: getField(rec, ['validation_status']),
      notes: getField(rec, ['notes', 'reviewer_notes', 'reviewer_note']),
    });
  }

  return {
    rows,
    duplicateIds: Array.from(new Set(duplicateIds)),
    missingIdCount,
  };
}

export function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  // Full OWASP CSV formula protection: neutralize leading whitespace + =, +, -, @, tab, CR
  // while leaving plain negative numbers (e.g. -12, -3.5) intact.
  if (/^\s*[=+\-@\t\r]/.test(str) && !/^\s*-\d+(\.\d+)?\s*$/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv(
  columns: string[],
  rows: Record<string, unknown>[]
): string {
  const headerLine = columns.map(escapeCsvCell).join(',');
  const bodyLines = rows.map((row) =>
    columns.map((col) => escapeCsvCell(row[col])).join(',')
  );
  return [headerLine, ...bodyLines].join('\n');
}

export function isSafeHttpUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function downloadFile(
  filename: string,
  content: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
