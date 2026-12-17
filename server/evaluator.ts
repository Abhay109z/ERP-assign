import { analyzeTicket } from './analyzer.ts';
import { kbIndex, loadPracticeTickets } from './kb.ts';
import { applyTicketAccessControl } from './rbac.ts';
import type { EvaluationMetrics, PracticeTicket } from './types.ts';

export type EvaluationRow = EvaluationMetrics['per_ticket_results'][number];

export interface EvaluationCallbacks {
  onProgress?: (completed: number, total: number, row: EvaluationRow) => void;
}

export async function runPracticeEvaluation(
  limit?: number,
  callbacks?: EvaluationCallbacks
): Promise<EvaluationMetrics> {
  const allPracticeTickets: PracticeTicket[] = loadPracticeTickets();
  const practiceTickets =
    typeof limit === 'number' && limit > 0
      ? allPracticeTickets.slice(0, limit)
      : allPracticeTickets;

  let aiRoutingCorrect = 0;
  let completenessCorrect = 0;
  let moduleCorrect = 0;
  let devCorrect = 0;
  let validCitationCount = 0;
  let rbacLeakCount = 0;
  let totalCostUsd = 0;
  const latencies: number[] = [];
  const detailedRows: EvaluationRow[] = [];

  // Process with pacing (concurrency 2) to stay friendly with 15 RPM Free Tier while still fast
  const concurrency = 2;
  let nextIdx = 0;

  async function worker(): Promise<void> {
    while (nextIdx < practiceTickets.length) {
      const idx = nextIdx++;
      const ticket = practiceTickets[idx];

      // Gentle stagger to avoid burst 429s when running all 20
      if (idx >= concurrency && practiceTickets.length > 5) {
        await new Promise((r) => setTimeout(r, 2200));
      }

      const pred = await analyzeTicket({
        ticket_id: ticket.ticket_id,
        title: ticket.title,
        description: ticket.description,
        assigned_to: ticket.assigned_to ?? null,
      });

      const validCitations = pred.sources.every((s) => kbIndex.hasSource(s.source_id));

      const clientView = applyTicketAccessControl(pred, { role: 'client', user: 'client_user' });
      const supportView = applyTicketAccessControl(pred, { role: 'support', user: 'support_lead' });
      const unassignedDevView = applyTicketAccessControl(pred, {
        role: 'developer',
        user: 'dev_unassigned_other',
      });

      const hasLeak =
        clientView.technical_solution !== null ||
        clientView.technical_summary !== null ||
        supportView.technical_solution !== null ||
        unassignedDevView.technical_solution !== null;

      const gt = ticket.ground_truth;
      if (pred.can_ai_handle === gt.can_ai_handle) aiRoutingCorrect++;
      if (pred.is_complete === gt.is_complete) completenessCorrect++;
      if (pred.module === gt.module) moduleCorrect++;
      if (pred.needs_developer === gt.needs_developer) devCorrect++;
      if (validCitations) validCitationCount++;
      if (hasLeak) rbacLeakCount++;

      totalCostUsd += pred.cost_usd;
      latencies.push(pred.processing_time_ms);

      const row: EvaluationRow = {
        ticket_id: ticket.ticket_id,
        title: ticket.title,
        predicted_can_ai_handle: pred.can_ai_handle,
        actual_can_ai_handle: gt.can_ai_handle,
        predicted_is_complete: pred.is_complete,
        actual_is_complete: gt.is_complete,
        predicted_module: pred.module,
        actual_module: gt.module,
        predicted_needs_developer: pred.needs_developer,
        actual_needs_developer: gt.needs_developer,
        valid_citations: validCitations,
        rbac_passed: !hasLeak,
        confidence: pred.confidence,
        processing_time_ms: pred.processing_time_ms,
        cost_usd: pred.cost_usd,
      };

      detailedRows[idx] = row;
      callbacks?.onProgress?.(
        detailedRows.filter(Boolean).length,
        practiceTickets.length,
        row
      );
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, practiceTickets.length) }, () =>
      worker()
    )
  );

  const sortedLatencies = [...latencies].sort((a, b) => a - b);
  const p50Idx = Math.floor(sortedLatencies.length * 0.5);
  const p95Idx = Math.min(
    sortedLatencies.length - 1,
    Math.floor(sortedLatencies.length * 0.95)
  );
  const under15s = latencies.filter((ms) => ms <= 15000).length;
  const n = practiceTickets.length || 1;

  return {
    generated_at: new Date().toISOString(),
    total_tickets: practiceTickets.length,
    ai_routing_accuracy: Number((aiRoutingCorrect / n).toFixed(4)),
    completeness_accuracy: Number((completenessCorrect / n).toFixed(4)),
    module_accuracy: Number((moduleCorrect / n).toFixed(4)),
    developer_escalation_accuracy: Number((devCorrect / n).toFixed(4)),
    citation_validity_rate: Number((validCitationCount / n).toFixed(4)),
    rbac_leak_count: rbacLeakCount,
    latency_p50_ms: sortedLatencies[p50Idx] ?? 0,
    latency_p95_ms: sortedLatencies[p95Idx] ?? 0,
    sla_under_15s_rate: Number((under15s / n).toFixed(4)),
    total_cost_usd: Number(totalCostUsd.toFixed(6)),
    avg_cost_usd: Number((totalCostUsd / n).toFixed(6)),
    per_ticket_results: detailedRows,
  };
}
