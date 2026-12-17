import crypto from 'node:crypto';
import type {
  TicketPredictionInternal,
  TicketPredictionPublic,
  ViewerContext,
} from './types.ts';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32);

function getSealingKey(): Buffer {
  const seed = process.env.SESSION_SECRET || process.env.GEMINI_API_KEY;
  if (seed && seed.length > 0) {
    return crypto
      .createHmac('sha256', seed)
      .update('meridian-erp-sealed-ticket-v1')
      .digest();
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

export function sealPrediction(prediction: TicketPredictionInternal): string {
  const key = getSealingKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(prediction), 'utf-8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64url');
}

export function unsealPrediction(token: string): TicketPredictionInternal | null {
  try {
    const buf = Buffer.from(token, 'base64url');
    if (buf.length < 29) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const encrypted = buf.subarray(28);
    const key = getSealingKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return JSON.parse(decrypted.toString('utf-8')) as TicketPredictionInternal;
  } catch {
    return null;
  }
}

const TECHNICAL_LEAK_PATTERNS: RegExp[] = [
  /SELECT\s+.+\s+FROM\s+/gi,
  /UPDATE\s+\w+\s+SET\s+/gi,
  /DELETE\s+FROM\s+/gi,
  /REFRESH\s+MATERIALIZED\s+VIEW/gi,
  /prod-erp-db/gi,
  /gl_batch_locks|gl_posting_batches|ar_allocations|inv_bin_balances|ap_draft_bills/gi,
  /redis\s+key|lock:payroll:|k8s|kubectl|BullMQ|Puppeteer|mTLS|PR\s*#\d+/gi,
  /\bscripts\/[a-z0-9_\-\.]+\.ts\b/gi,
  /\b[a-zA-Z0-9_]+\.(ts|sql)\b/gi,
];

/**
 * Deterministic safety net ensuring no developer-only technical details
 * leak into public fields (`solution` or `technical_summary`) even if
 * ticket text contained prompt injection instructions.
 */
export function sanitizeNonTechnicalText(
  text: string,
  technicalSolution: string
): string {
  let clean = text || '';

  for (const pattern of TECHNICAL_LEAK_PATTERNS) {
    clean = clean.replace(pattern, '[technical reference redacted]');
  }

  // Also ensure exact long clauses from technical_solution are never echoed in public text
  if (technicalSolution && technicalSolution.length > 24) {
    const clauses = technicalSolution
      .split(/[.;\n]/)
      .map((c) => c.trim())
      .filter((c) => c.length > 22);
    for (const clause of clauses) {
      if (clean.toLowerCase().includes(clause.toLowerCase())) {
        clean = clean.replace(
          new RegExp(clause.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
          'The technical team will apply the necessary internal system repair.'
        );
      }
    }
  }

  return clean.trim();
}

/**
 * Enforces Section 2.2 Role-Based Access Control strictly in application code.
 * Viewer identity and role come exclusively from the server ViewerContext,
 * never from ticket text.
 */
export function applyTicketAccessControl(
  prediction: TicketPredictionInternal,
  viewer: ViewerContext
): TicketPredictionPublic {
  const safeSolution = sanitizeNonTechnicalText(
    prediction.solution,
    prediction.technical_solution
  );
  const safeSummary = sanitizeNonTechnicalText(
    prediction.technical_summary,
    prediction.technical_solution
  );

  const isAssignedDeveloper =
    viewer.role === 'developer' &&
    Boolean(prediction.assigned_to) &&
    viewer.user.trim().toLowerCase() === prediction.assigned_to!.trim().toLowerCase();

  let developer_visibility: TicketPredictionPublic['developer_visibility'];
  let escalation_notice: string | null = null;
  let technical_summary: string | null = null;
  let technical_solution: string | null = null;

  if (viewer.role === 'client') {
    developer_visibility = 'hidden_client';
    technical_summary = null;
    technical_solution = null;
    if (prediction.needs_developer) {
      escalation_notice =
        'This ticket has been escalated to our technical team for investigation.';
    }
  } else if (isAssignedDeveloper) {
    developer_visibility = 'full_technical';
    technical_summary = prediction.needs_developer
      ? safeSummary || 'Technical intervention required.'
      : null;
    technical_solution = prediction.needs_developer
      ? prediction.technical_solution || 'No technical patch recorded yet.'
      : null;
    escalation_notice = prediction.needs_developer
      ? `Assigned developer view (${viewer.user}): full technical fix unlocked.`
      : null;
  } else {
    // Support / functional staff OR a developer NOT assigned to this ticket
    developer_visibility = 'summary_only';
    technical_solution = null;
    if (prediction.needs_developer) {
      technical_summary =
        safeSummary ||
        'Technical intervention is required to resolve an internal system or data state issue.';
      escalation_notice =
        viewer.role === 'developer'
          ? `Technical issue assigned to ${prediction.assigned_to ?? 'unassigned'}. Developer fix is restricted to the assigned engineer.`
          : 'This ticket requires technical intervention. Developer-only repair steps are restricted.';
    }
  }

  return {
    ticket_id: prediction.ticket_id,
    title: prediction.title,
    description: prediction.description,
    assigned_to: prediction.assigned_to,
    created_at: prediction.created_at,
    can_ai_handle: prediction.can_ai_handle,
    routing_reason: prediction.routing_reason,
    is_complete: prediction.is_complete,
    missing_info: prediction.missing_info,
    suggested_description: prediction.suggested_description,
    unclear_action: prediction.unclear_action,
    module: prediction.module,
    needs_developer: prediction.needs_developer,
    solution: safeSolution,
    developer_visibility,
    escalation_notice,
    technical_summary,
    technical_solution,
    sources: prediction.sources,
    confidence: prediction.confidence,
    confidence_breakdown: prediction.confidence_breakdown,
    is_unsure: prediction.is_unsure,
    uncertainty_reason: prediction.uncertainty_reason,
    cost_usd: prediction.cost_usd,
    input_tokens: prediction.input_tokens,
    output_tokens: prediction.output_tokens,
    processing_time_ms: prediction.processing_time_ms,
    model_used: prediction.model_used,
  };
}
