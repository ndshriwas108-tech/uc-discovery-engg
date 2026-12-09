export type PiiCategory =
  | 'email'
  | 'phone'
  | 'social_handle'
  | 'order_or_ticket_id';

export interface PiiFinding {
  category: PiiCategory;
  label: string;
  count: number;
  samples: string[];
}

export interface PiiScanResult {
  hasPii: boolean;
  totalMatches: number;
  findings: PiiFinding[];
}

const PII_PATTERNS: ReadonlyArray<{
  category: PiiCategory;
  label: string;
  regex: RegExp;
  replacement: string;
}> = [
  {
    category: 'email',
    label: 'Email address',
    regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    replacement: '[REDACTED_EMAIL]',
  },
  {
    category: 'phone',
    label: 'Phone number',
    // Matches international (+91 98765 43210, +1-555-123-4567) or 10-digit mobile numbers
    // while avoiding ISO dates (YYYY-MM-DD) and plain 4-digit years
    regex:
      /(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}|\b[6-9]\d{9}\b|\b\d{5}[\s.-]\d{5}\b)/g,
    replacement: '[REDACTED_PHONE]',
  },
  {
    category: 'social_handle',
    label: 'Social handle',
    // Standalone @username (not preceded by email local part or word char)
    regex: /(^|[\s(])@([A-Za-z0-9_]{3,30})\b/g,
    replacement: '$1[REDACTED_HANDLE]',
  },
  {
    category: 'order_or_ticket_id',
    label: 'Order / Booking ID',
    // Requires at least one digit so plain English words ("invoiced", "order on") never false-positive
    regex:
      /\b(?:(?:ORD|ORDER|BOOKING|BKG|TKT|TICKET|INV|INVOICE|UC)(?:[-_#:]\s*|\s+#?)(?=[A-Z0-9-]*\d)[A-Z0-9-]{4,18}|(?:ORD|BKG|TKT|INV|UC)\d{4,18})\b/gi,
    replacement: '[REDACTED_ORDER_ID]',
  },
];

export function scanTextForPii(text: string): PiiScanResult {
  const input = String(text || '');
  if (!input.trim()) {
    return { hasPii: false, totalMatches: 0, findings: [] };
  }

  const findings: PiiFinding[] = [];
  let totalMatches = 0;

  for (const rule of PII_PATTERNS) {
    const matches = input.match(rule.regex);
    if (matches && matches.length > 0) {
      const cleanedSamples = Array.from(
        new Set(matches.map((m) => m.trim()))
      ).slice(0, 3);
      findings.push({
        category: rule.category,
        label: rule.label,
        count: matches.length,
        samples: cleanedSamples,
      });
      totalMatches += matches.length;
    }
  }

  return {
    hasPii: totalMatches > 0,
    totalMatches,
    findings,
  };
}

export function redactPiiText(text: string): {
  redacted: string;
  replacements: number;
} {
  let output = String(text || '');
  let replacements = 0;

  for (const rule of PII_PATTERNS) {
    const matches = output.match(rule.regex);
    if (matches && matches.length > 0) {
      replacements += matches.length;
      output = output.replace(rule.regex, rule.replacement);
    }
  }

  return { redacted: output, replacements };
}

export function summarizeItemsPii(
  items: ReadonlyArray<{ id: string; excerpt: string }>
): {
  flaggedItemIds: string[];
  totalMatches: number;
  categoryCounts: Record<PiiCategory, number>;
} {
  const flaggedItemIds: string[] = [];
  let totalMatches = 0;
  const categoryCounts: Record<PiiCategory, number> = {
    email: 0,
    phone: 0,
    social_handle: 0,
    order_or_ticket_id: 0,
  };

  for (const item of items) {
    const scan = scanTextForPii(item.excerpt);
    if (scan.hasPii) {
      flaggedItemIds.push(item.id);
      totalMatches += scan.totalMatches;
      for (const f of scan.findings) {
        categoryCounts[f.category] += f.count;
      }
    }
  }

  return { flaggedItemIds, totalMatches, categoryCounts };
}

/**
 * Deterministic 64-bit hex fingerprint (dual 32-bit FNV-1a) for fast synchronous
 * content deduplication and dataset lock checksums across browser & Node runtimes.
 */
export function computeContentFingerprint(input: string): string {
  const normalized = String(input || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i += 1) {
    const c = normalized.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + ((i & 0xff) << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`;
}
