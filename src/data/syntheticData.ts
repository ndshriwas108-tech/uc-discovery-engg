import type { EvaluationRow, FeedbackItem } from '../shared/types.ts';

export const SYNTHETIC_DEMO_ITEMS: FeedbackItem[] = [
  {
    id: 'SYNTH-DEMO-01',
    provenance: 'synthetic_demo',
    source_family: 'synthetic_forum_scenario',
    public_url: 'https://example.invalid/synthetic-demo-01',
    publication_date: '2026-01-12',
    access_date: '2026-12-07',
    category: 'Home Cleaning',
    city: '',
    excerpt:
      "Booked a synthetic-demo deep kitchen cleaning on 2026-01-10 because grease buildup was hard to manage before guests arrived. Expected a full cabinet and chimney scrub, but the technician left early saying heavy degreaser wasn't included, so I redid half the work myself and probably won't use the app again.",
  },
  {
    id: 'SYNTH-DEMO-02',
    provenance: 'synthetic_demo',
    source_family: 'synthetic_review_scenario',
    public_url: 'https://example.invalid/synthetic-demo-02',
    publication_date: '2026-03-21',
    access_date: '2026-12-07',
    category: 'Appliance & Plumbing',
    city: 'Bengaluru',
    excerpt:
      'Synthetic demo on HomeServicesApp: my paid AC servicing in Bengaluru was fully completed and closed on 2026-02-02 with good cooling results. Forty-four days later, on 2026-03-18, I placed a new paid order on HomeServicesApp for an unrelated bathroom tap leak (not a free rework), and that plumbing job was completed and invoiced on 2026-03-19.',
  },
  {
    id: 'SYNTH-DEMO-03',
    provenance: 'synthetic_demo',
    source_family: 'synthetic_social_scenario',
    public_url: 'https://example.invalid/synthetic-demo-03',
    publication_date: '2026-04-04',
    access_date: '2026-12-07',
    category: 'Salon at Home',
    city: 'Pune',
    excerpt:
      'Salon appointment in Pune felt rushed and the gel polish chipped after two days, so support scheduled a free touch-up rework visit. Still undecided whether to try another provider next time or book directly with an independent salon.',
  },
];

export const SYNTHETIC_GOLD_HUMAN: EvaluationRow[] = [
  {
    item_id: 'SYNTH-EVAL-01',
    primary_theme: 'pricing_or_transparency',
    secondary_theme: 'switching_or_exit',
    status_90_day: 'not_established',
    explicitly_supported_category: 'Home Cleaning',
    explicitly_supported_city: 'not_stated',
    notes:
      'Synthetic label: Stated intention not to return does not rule out a 90-day completion.',
  },
  {
    item_id: 'SYNTH-EVAL-02',
    primary_theme: 'repeat_booking_driver',
    secondary_theme: 'quality_or_defect',
    status_90_day: 'yes',
    explicitly_supported_category: 'Appliance & Plumbing',
    explicitly_supported_city: 'Bengaluru',
    notes:
      'Synthetic label: Paid completed anchor 2026-02-02 and separate paid completion 2026-03-19 (45 days).',
  },
  {
    item_id: 'SYNTH-EVAL-03',
    primary_theme: 'rework_or_warranty',
    secondary_theme: 'quality_or_defect',
    status_90_day: 'not_established',
    explicitly_supported_category: 'Salon at Home',
    explicitly_supported_city: 'Pune',
    notes:
      'Synthetic label: Free touch-up rework visit is not a qualifying repeat completion.',
  },
  {
    item_id: 'SYNTH-EVAL-04',
    primary_theme: 'scheduling_or_delay',
    secondary_theme: 'none',
    status_90_day: 'not_established',
    explicitly_supported_category: 'not_stated',
    explicitly_supported_city: 'Delhi',
    notes:
      'Synthetic label: Present only in human gold set to illustrate input-availability limitation.',
  },
];

export const SYNTHETIC_GOLD_AI: EvaluationRow[] = [
  {
    item_id: 'SYNTH-EVAL-01',
    primary_theme: 'quality_or_defect',
    secondary_theme: 'pricing_or_transparency',
    status_90_day: 'no',
    explicitly_supported_category: 'Home Cleaning',
    explicitly_supported_city: 'not_stated',
    validation_status: 'validated',
  },
  {
    item_id: 'SYNTH-EVAL-02',
    primary_theme: 'repeat_booking_driver',
    secondary_theme: 'none',
    status_90_day: 'yes',
    explicitly_supported_category: 'Appliance & Plumbing',
    explicitly_supported_city: 'Bengaluru',
    validation_status: 'validated',
  },
  {
    item_id: 'SYNTH-EVAL-03',
    primary_theme: 'quality_or_defect',
    secondary_theme: 'rework_or_warranty',
    status_90_day: 'not_established',
    explicitly_supported_category: 'Salon at Home',
    explicitly_supported_city: 'Pune',
    validation_status: 'validated',
  },
];

export const SAMPLE_PUBLIC_CSV_TEMPLATE = [
  'id,source_family,public_url,excerpt,publication_date,access_date,category,city',
  'PUB-001,public_forum,https://example.invalid/public-post-1,"Replace this placeholder row with a permitted public excerpt stripped of personal identifiers.",2026-05-01,2026-12-07,Appliance Repair,Bengaluru',
].join('\n');
