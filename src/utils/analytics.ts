import type {
  EvaluationRow,
  FeedbackItem,
  HumanOverrideRecord,
  ItemAnalysisResult,
  Status90Day,
} from '../shared/types.ts';

export interface ThemeGroupRow {
  group: string;
  n: number;
  themes: Record<string, number>;
}

export interface DimensionBreakdown {
  rows: ThemeGroupRow[];
  missingCount: number;
}

export interface ExploratoryComparisonSummary {
  totalPublicItems: number;
  excludedSyntheticCount: number;
  includedCount: number;
  humanConfirmedCount: number;
  humanOverriddenCount: number;
  adjudicationPendingCount: number;
  unanalyzedCount: number;
  apiErrorCount: number;
  flaggedUnreviewedCount: number;
  statusCounts: Record<Status90Day, number>;
  bySource: DimensionBreakdown;
  byCategory: DimensionBreakdown;
  byCity: DimensionBreakdown;
}

export function computeExploratoryComparisons(
  items: FeedbackItem[],
  analysesById: Record<string, ItemAnalysisResult>,
  overridesById: Record<string, HumanOverrideRecord>
): ExploratoryComparisonSummary {
  const realItems = items.filter((it) => it.provenance === 'public_corpus');
  const excludedSyntheticCount = items.length - realItems.length;

  let unanalyzedCount = 0;
  let apiErrorCount = 0;
  let flaggedUnreviewedCount = 0;
  let humanConfirmedCount = 0;
  let humanOverriddenCount = 0;
  let adjudicationPendingCount = 0;

  interface EffectiveRecord {
    id: string;
    source_family: string;
    primary_theme: string;
    status_90_day: Status90Day;
    category: string;
    city: string;
  }

  const effectiveRecords: EffectiveRecord[] = [];

  for (const it of realItems) {
    const a = analysesById[it.id];
    const overrideRecord = overridesById[it.id];
    const ov = overrideRecord?.corrected;

    // Items explicitly escalated for adjudication are held out until resolved
    if (overrideRecord?.disposition === 'needs_adjudication') {
      adjudicationPendingCount += 1;
      continue;
    }

    // A human review/override explicitly approves the effective classification
    if (ov) {
      if (overrideRecord.disposition === 'confirmed_ai') {
        humanConfirmedCount += 1;
      } else {
        humanOverriddenCount += 1;
      }
      effectiveRecords.push({
        id: it.id,
        source_family: it.source_family || 'not_stated',
        primary_theme: ov.primary_theme,
        status_90_day: ov.status_90_day,
        category: ov.explicitly_supported_category || 'not_stated',
        city: ov.explicitly_supported_city || 'not_stated',
      });
      continue;
    }

    if (!a) {
      unanalyzedCount += 1;
      continue;
    }
    if (!a.ok) {
      apiErrorCount += 1;
      continue;
    }
    // Strictly exclude unreviewed validation-flagged outputs from research comparisons
    if (a.validation_status !== 'validated' || !a.ai_output) {
      flaggedUnreviewedCount += 1;
      continue;
    }

    effectiveRecords.push({
      id: it.id,
      source_family: it.source_family || 'not_stated',
      primary_theme: a.ai_output.primary_theme,
      status_90_day: a.ai_output.status_90_day,
      category: a.ai_output.explicitly_supported_category || 'not_stated',
      city: a.ai_output.explicitly_supported_city || 'not_stated',
    });
  }

  function groupCounts(
    dimension: 'source_family' | 'category' | 'city'
  ): DimensionBreakdown {
    const groups = new Map<string, ThemeGroupRow>();
    let missingCount = 0;

    for (const rec of effectiveRecords) {
      const val = (rec[dimension] || '').trim();
      const lower = val.toLowerCase();
      if (
        !val ||
        lower === 'not_stated' ||
        lower === 'unspecified_public_source' ||
        lower === 'unknown'
      ) {
        missingCount += 1;
        continue;
      }
      if (!groups.has(val)) {
        groups.set(val, { group: val, n: 0, themes: {} });
      }
      const g = groups.get(val)!;
      g.n += 1;
      g.themes[rec.primary_theme] = (g.themes[rec.primary_theme] || 0) + 1;
    }

    const sortedRows = Array.from(groups.values()).sort(
      (a, b) => b.n - a.n || a.group.localeCompare(b.group)
    );
    return { rows: sortedRows, missingCount };
  }

  const statusCounts: Record<Status90Day, number> = {
    yes: 0,
    no: 0,
    not_established: 0,
  };
  for (const rec of effectiveRecords) {
    statusCounts[rec.status_90_day] = (statusCounts[rec.status_90_day] || 0) + 1;
  }

  return {
    totalPublicItems: realItems.length,
    excludedSyntheticCount,
    includedCount: effectiveRecords.length,
    humanConfirmedCount,
    humanOverriddenCount,
    adjudicationPendingCount,
    unanalyzedCount,
    apiErrorCount,
    flaggedUnreviewedCount,
    statusCounts,
    bySource: groupCounts('source_family'),
    byCategory: groupCounts('category'),
    byCity: groupCounts('city'),
  };
}

export interface CohenKappaResult {
  kappa: number | null;
  label: string;
  smallSampleWarning: boolean;
}

export function computeCohenKappa(
  pairs: ReadonlyArray<[string, string]>
): CohenKappaResult {
  const n = pairs.length;
  if (n === 0) {
    return { kappa: null, label: 'N/A', smallSampleWarning: true };
  }

  let observedAgree = 0;
  const humanCounts = new Map<string, number>();
  const aiCounts = new Map<string, number>();
  const labels = new Set<string>();

  for (const [h, a] of pairs) {
    if (h === a) observedAgree += 1;
    humanCounts.set(h, (humanCounts.get(h) || 0) + 1);
    aiCounts.set(a, (aiCounts.get(a) || 0) + 1);
    labels.add(h);
    labels.add(a);
  }

  const po = observedAgree / n;
  let pe = 0;
  for (const label of labels) {
    pe += ((humanCounts.get(label) || 0) / n) * ((aiCounts.get(label) || 0) / n);
  }

  const smallSampleWarning = n < 30;
  if (Math.abs(1 - pe) < 1e-12) {
    return {
      kappa: null,
      label: po === 1 ? 'N/A (single class)' : 'N/A (zero variance)',
      smallSampleWarning,
    };
  }

  const kappa = (po - pe) / (1 - pe);
  const rounded = Math.round(kappa * 1000) / 1000;
  return {
    kappa: rounded,
    label: `${rounded.toFixed(2)}${smallSampleWarning ? ' (small n)' : ''}`,
    smallSampleWarning,
  };
}

export interface FieldAgreementStat {
  field: string;
  agreed: number;
  comparable: number;
  missingInput: number;
  rateLabel: string;
  kappa: number | null;
  kappaLabel: string;
  smallSampleWarning: boolean;
}

export interface DisagreementRow {
  item_id: string;
  notes: string;
  validation_status: string;
  diffs: Array<{ field: string; human: string; ai: string }>;
}

export interface ConfusionMatrixData {
  field: string;
  labels: string[];
  matrix: Record<string, Record<string, number>>;
  totalComparable: number;
}

export interface GoldSetAgreementSummary {
  humanCount: number;
  aiCount: number;
  humanDuplicateIds: string[];
  aiDuplicateIds: string[];
  sharedCount: number;
  humanOnlyIds: string[];
  aiOnlyIds: string[];
  fieldStats: FieldAgreementStat[];
  disagreements: DisagreementRow[];
  confusionMatrices: {
    primary_theme: ConfusionMatrixData;
    status_90_day: ConfusionMatrixData;
  };
}

function dedupeRows(rows: EvaluationRow[]): {
  map: Map<string, EvaluationRow>;
  duplicateIds: string[];
} {
  const map = new Map<string, EvaluationRow>();
  const duplicateIds = new Set<string>();
  for (const r of rows) {
    if (map.has(r.item_id)) {
      duplicateIds.add(r.item_id);
    } else {
      map.set(r.item_id, r);
    }
  }
  return { map, duplicateIds: Array.from(duplicateIds) };
}

export function computeConfusionMatrix(
  humanMap: Map<string, EvaluationRow>,
  aiMap: Map<string, EvaluationRow>,
  sharedIds: string[],
  field: 'primary_theme' | 'status_90_day'
): ConfusionMatrixData {
  const labelSet = new Set<string>();
  const matrix: Record<string, Record<string, number>> = {};
  let totalComparable = 0;

  for (const id of sharedIds) {
    const h = String(humanMap.get(id)?.[field] ?? '').trim();
    const a = String(aiMap.get(id)?.[field] ?? '').trim();
    if (!h || !a) continue;
    totalComparable += 1;
    labelSet.add(h);
    labelSet.add(a);
    if (!matrix[h]) matrix[h] = {};
    matrix[h][a] = (matrix[h][a] || 0) + 1;
  }

  const labels = Array.from(labelSet).sort((x, y) => x.localeCompare(y));
  return { field, labels, matrix, totalComparable };
}

export function computeFieldAgreement(
  humanRows: EvaluationRow[],
  aiRows: EvaluationRow[]
): GoldSetAgreementSummary {
  const fields: Array<keyof EvaluationRow> = [
    'primary_theme',
    'secondary_theme',
    'status_90_day',
    'explicitly_supported_category',
    'explicitly_supported_city',
  ];

  const humanChecked = dedupeRows(humanRows);
  const aiChecked = dedupeRows(aiRows);

  const humanMap = humanChecked.map;
  const aiMap = aiChecked.map;

  const sharedIds: string[] = [];
  const humanOnlyIds: string[] = [];
  const aiOnlyIds: string[] = [];

  for (const id of humanMap.keys()) {
    if (aiMap.has(id)) sharedIds.push(id);
    else humanOnlyIds.push(id);
  }
  for (const id of aiMap.keys()) {
    if (!humanMap.has(id)) aiOnlyIds.push(id);
  }

  const fieldStats: FieldAgreementStat[] = fields.map((field) => {
    let agreed = 0;
    let comparable = 0;
    let missingInput = 0;
    const pairs: Array<[string, string]> = [];

    for (const id of sharedIds) {
      const h = String(humanMap.get(id)?.[field] ?? '').trim();
      const a = String(aiMap.get(id)?.[field] ?? '').trim();
      if (!h || !a) {
        missingInput += 1;
        continue;
      }
      comparable += 1;
      pairs.push([h, a]);
      if (h === a) agreed += 1;
    }

    const kappaRes = computeCohenKappa(pairs);

    return {
      field,
      agreed,
      comparable,
      missingInput,
      rateLabel:
        comparable > 0
          ? `${agreed} / ${comparable} (${Math.round(
              (agreed / comparable) * 100
            )}%)`
          : '0 / 0 (N/A)',
      kappa: kappaRes.kappa,
      kappaLabel: kappaRes.label,
      smallSampleWarning: kappaRes.smallSampleWarning,
    };
  });

  const disagreements: DisagreementRow[] = [];
  for (const id of sharedIds) {
    const hRow = humanMap.get(id);
    const aRow = aiMap.get(id);
    const diffs: Array<{ field: string; human: string; ai: string }> = [];
    for (const field of fields) {
      const h = String(hRow?.[field] ?? '').trim();
      const a = String(aRow?.[field] ?? '').trim();
      if (h && a && h !== a) {
        diffs.push({ field, human: h, ai: a });
      }
    }
    if (diffs.length > 0) {
      disagreements.push({
        item_id: id,
        notes: hRow?.notes || '',
        validation_status: aRow?.validation_status || '',
        diffs,
      });
    }
  }

  return {
    humanCount: humanMap.size,
    aiCount: aiMap.size,
    humanDuplicateIds: humanChecked.duplicateIds,
    aiDuplicateIds: aiChecked.duplicateIds,
    sharedCount: sharedIds.length,
    humanOnlyIds,
    aiOnlyIds,
    fieldStats,
    disagreements,
    confusionMatrices: {
      primary_theme: computeConfusionMatrix(
        humanMap,
        aiMap,
        sharedIds,
        'primary_theme'
      ),
      status_90_day: computeConfusionMatrix(
        humanMap,
        aiMap,
        sharedIds,
        'status_90_day'
      ),
    },
  };
}

export interface RunDeltaRow {
  field: string;
  runARate: string;
  runBRate: string;
  deltaAgreed: number;
  runAKappa: string;
  runBKappa: string;
}

export function computeDualRunComparison(
  humanRows: EvaluationRow[],
  runARows: EvaluationRow[],
  runBRows: EvaluationRow[]
): RunDeltaRow[] {
  const sumA = computeFieldAgreement(humanRows, runARows);
  const sumB = computeFieldAgreement(humanRows, runBRows);
  return sumA.fieldStats.map((statA, idx) => {
    const statB = sumB.fieldStats[idx];
    return {
      field: statA.field,
      runARate: statA.rateLabel,
      runBRate: statB.rateLabel,
      deltaAgreed: statB.agreed - statA.agreed,
      runAKappa: statA.kappaLabel,
      runBKappa: statB.kappaLabel,
    };
  });
}
