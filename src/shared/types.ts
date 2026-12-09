export type ProvenanceType = 'synthetic_demo' | 'public_corpus';

export type Status90Day = 'yes' | 'no' | 'not_established';

export type PrimaryTheme =
  | 'quality_or_defect'
  | 'pricing_or_transparency'
  | 'scheduling_or_delay'
  | 'provider_conduct_or_trust'
  | 'repeat_booking_driver'
  | 'switching_or_exit'
  | 'rework_or_warranty'
  | 'platform_support_or_dispute'
  | 'other_or_unclear';

export type SecondaryTheme = 'none' | PrimaryTheme;

export type ReviewDisposition =
  | 'confirmed_ai'
  | 'overridden'
  | 'needs_adjudication';

export interface TokenUsage {
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface FeedbackItem {
  id: string;
  provenance: ProvenanceType;
  source_family: string;
  public_url: string;
  publication_date: string;
  access_date: string;
  category: string;
  city: string;
  excerpt: string;
  content_hash?: string;
}

export interface IntakeManifest {
  manifest_id: string;
  provenance: ProvenanceType;
  imported_at: string;
  source_policy_note: string;
  file_name?: string;
  accepted_count: number;
  skipped_count: number;
  duplicate_excerpt_count: number;
  column_mapping?: Record<string, string>;
}

export interface ClassificationOutput {
  item_id: string;
  customer_need_or_trigger: string;
  expectation: string;
  service_outcome: string;
  subsequent_need: string;
  choice_of_provider: string;
  primary_theme: PrimaryTheme;
  secondary_theme: SecondaryTheme;
  explicitly_supported_city: string;
  explicitly_supported_category: string;
  repeat_behaviour_evidence: string;
  status_90_day: Status90Day;
  evidence_span: string;
  uncertainty: string;
}

export type ValidationStatus = 'validated' | 'flagged_for_review';

export interface ItemAnalysisResult {
  item_id: string;
  ok: boolean;
  model?: string;
  prompt_version?: string;
  analyzed_at?: string;
  validation_status?: ValidationStatus;
  validation_errors?: string[];
  ai_output?: ClassificationOutput | null;
  raw_output_preview?: string;
  token_usage?: TokenUsage;
  code?: string;
  error?: string;
}

export interface AnalysisRun {
  run_id: string;
  model: string;
  prompt_version: string;
  created_at: string;
  provenance: ProvenanceType;
  results_by_id: Record<string, ItemAnalysisResult>;
  token_usage: TokenUsage;
  attempted_calls: number;
}

export interface HumanOverrideFields {
  primary_theme: PrimaryTheme;
  secondary_theme: SecondaryTheme;
  status_90_day: Status90Day;
  explicitly_supported_category: string;
  explicitly_supported_city: string;
  uncertainty: string;
  evidence_span?: string;
}

export interface HumanOverrideRecord {
  corrected: HumanOverrideFields;
  disposition?: ReviewDisposition;
  reviewer_id?: string;
  run_id?: string;
  reviewer_note: string;
  updated_at: string;
  source_item_archived?: boolean;
  source_item_archived_at?: string;
}

export interface FieldChangeEntry {
  field: string;
  original_ai: string;
  human_override: string;
}

export interface CorrectionLogEntry {
  timestamp: string;
  item_id: string;
  provenance: ProvenanceType | 'unknown';
  disposition?: ReviewDisposition;
  reviewer_id?: string;
  run_id?: string;
  model?: string;
  prompt_version?: string;
  changed_fields: FieldChangeEntry[];
  reviewer_note: string;
}

export interface EvaluationRow {
  item_id: string;
  primary_theme: string;
  secondary_theme: string;
  status_90_day: string;
  explicitly_supported_category: string;
  explicitly_supported_city: string;
  validation_status?: string;
  notes?: string;
}

export interface FrozenEvaluationDataset {
  dataset_id: string;
  label: string;
  provenance:
    | ProvenanceType
    | 'uploaded_gold_csv'
    | 'explicitly_synthetic_example'
    | 'frozen_public_corpus_ai'
    | 'synthetic_or_mixed_freeze';
  checksum: string;
  loaded_at: string;
  rows: EvaluationRow[];
  duplicateIds: string[];
  missingIdCount: number;
}

export type WorkspaceSnapshotVersion =
  | 'repeat-signals-workspace-v1'
  | 'repeat-signals-workspace-v2';

export interface WorkspaceSnapshot {
  schema_version: WorkspaceSnapshotVersion;
  saved_at: string;
  disclaimer: string;
  corpus_mode: ProvenanceType;
  items: FeedbackItem[];
  manifests: IntakeManifest[];
  analysis_runs: AnalysisRun[];
  active_run_id: string | null;
  overrides_by_id: Record<string, HumanOverrideRecord>;
  reviews_by_run?: Record<string, Record<string, HumanOverrideRecord>>;
  correction_log: CorrectionLogEntry[];
  gold_human_dataset: FrozenEvaluationDataset | null;
  gold_ai_dataset: FrozenEvaluationDataset | null;
  gold_compare_ai_dataset: FrozenEvaluationDataset | null;
}

export type WorkspaceSnapshotV1 = WorkspaceSnapshot;

export interface ServerHealthResponse {
  ok: boolean;
  geminiConfigured: boolean;
  authRequired?: boolean;
  iapRequired?: boolean;
  iapVerificationImplemented?: boolean;
  trustProxyHops?: number;
  defaultModel: string;
  allowedModels: string[];
  defaultPromptVersion: string;
  limits: {
    maxBatchItems: number;
    maxExcerptChars: number;
    perInstanceDailyCap: number;
    instanceCallsToday: number;
    dailyTokenCap?: number;
    instanceTokensToday?: number;
    quotaStoreMode?: 'in_memory' | 'external';
    scopeNote: string;
  };
}
