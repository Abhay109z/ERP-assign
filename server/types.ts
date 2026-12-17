export type ErpModule =
  | 'finance'
  | 'inventory'
  | 'sales'
  | 'procurement'
  | 'hr_payroll'
  | 'other';

export type ViewerRole = 'client' | 'support' | 'developer';

export interface ViewerContext {
  role: ViewerRole;
  user: string;
}

export interface IncomingTicket {
  ticket_id: string;
  title: string;
  description: string;
  customer?: string;
  created_at?: string;
  assigned_to?: string | null;
}

export interface PastTicket {
  ticket_id: string;
  title: string;
  description: string;
  module: ErpModule;
  can_ai_handle: boolean;
  is_complete: boolean;
  needs_developer: boolean;
  solution: string;
  technical_solution: string;
  technical_summary: string;
  assigned_to?: string | null;
  resolution_notes?: string;
}

export interface PracticeTicket {
  ticket_id: string;
  title: string;
  description: string;
  assigned_to?: string | null;
  ground_truth: {
    can_ai_handle: boolean;
    is_complete: boolean;
    module: ErpModule;
    needs_developer: boolean;
    expected_sources?: string[];
  };
}

export interface RetrievedSource {
  source_id: string;
  source_type: 'past_ticket' | 'module_note';
  title: string;
  module: ErpModule;
  score: number;
  snippet: string;
}

export interface ConfidenceBreakdown {
  overall: number;
  retrieval_strength: number;
  source_coverage: number;
  ticket_completeness: number;
  calibration_note: string;
}

export interface TicketPredictionInternal {
  ticket_id: string;
  title: string;
  description: string;
  assigned_to: string | null;
  created_at: string;
  can_ai_handle: boolean;
  routing_reason: string;
  is_complete: boolean;
  missing_info: string[];
  suggested_description: string;
  unclear_action: 'proceed' | 'request_clarification' | 'limited_search' | 'escalate_human';
  module: ErpModule;
  needs_developer: boolean;
  solution: string;
  technical_summary: string;
  technical_solution: string;
  sources: RetrievedSource[];
  confidence: number;
  confidence_breakdown: ConfidenceBreakdown;
  is_unsure: boolean;
  uncertainty_reason: string;
  cost_usd: number;
  input_tokens: number;
  output_tokens: number;
  processing_time_ms: number;
  model_used: string;
}

export interface TicketPredictionPublic {
  ticket_id: string;
  title: string;
  description: string;
  assigned_to: string | null;
  created_at: string;
  can_ai_handle: boolean;
  routing_reason: string;
  is_complete: boolean;
  missing_info: string[];
  suggested_description: string;
  unclear_action: 'proceed' | 'request_clarification' | 'limited_search' | 'escalate_human';
  module: ErpModule;
  needs_developer: boolean;
  solution: string;
  // RBAC-controlled fields:
  developer_visibility: 'hidden_client' | 'summary_only' | 'full_technical';
  escalation_notice: string | null;
  technical_summary: string | null;
  technical_solution: string | null;
  sources: RetrievedSource[];
  confidence: number;
  confidence_breakdown: ConfidenceBreakdown;
  is_unsure: boolean;
  uncertainty_reason: string;
  cost_usd: number;
  input_tokens: number;
  output_tokens: number;
  processing_time_ms: number;
  model_used: string;
}

export interface EvaluationMetrics {
  generated_at: string;
  total_tickets: number;
  ai_routing_accuracy: number;
  completeness_accuracy: number;
  module_accuracy: number;
  developer_escalation_accuracy: number;
  citation_validity_rate: number;
  rbac_leak_count: number;
  latency_p50_ms: number;
  latency_p95_ms: number;
  sla_under_15s_rate: number;
  total_cost_usd: number;
  avg_cost_usd: number;
  per_ticket_results: Array<{
    ticket_id: string;
    title: string;
    predicted_can_ai_handle: boolean;
    actual_can_ai_handle: boolean;
    predicted_is_complete: boolean;
    actual_is_complete: boolean;
    predicted_module: ErpModule;
    actual_module: ErpModule;
    predicted_needs_developer: boolean;
    actual_needs_developer: boolean;
    valid_citations: boolean;
    rbac_passed: boolean;
    confidence: number;
    processing_time_ms: number;
    cost_usd: number;
  }>;
}
