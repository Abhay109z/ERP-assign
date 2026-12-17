import type {
  EvaluationMetrics,
  PastTicket,
  PracticeTicket,
  RetrievedSource,
  TicketPredictionPublic,
  ViewerContext,
} from '../server/types';

export interface ModuleNoteItem {
  source_id: string;
  module: string;
  title: string;
  content: string;
}

export async function fetchKnowledgeBase(): Promise<{
  modules: ModuleNoteItem[];
  past_tickets: PastTicket[];
}> {
  const res = await fetch('/api/kb');
  if (!res.ok) throw new Error('Failed to load knowledge base');
  return res.json();
}

export async function fetchPracticeTickets(): Promise<PracticeTicket[]> {
  const res = await fetch('/api/practice-tickets');
  if (!res.ok) throw new Error('Failed to load practice tickets');
  const data = await res.json();
  return data.tickets;
}

export async function searchKnowledgeBase(query: string): Promise<RetrievedSource[]> {
  const res = await fetch(`/api/kb/search?q=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error('Knowledge base search failed');
  const data = await res.json();
  return data.results;
}

const sealedTokens = new Map<string, string>();

export async function fetchTicketQueue(
  viewer: ViewerContext
): Promise<TicketPredictionPublic[]> {
  const params = new URLSearchParams({
    role: viewer.role,
    user: viewer.user,
  });
  const res = await fetch(`/api/tickets?${params.toString()}`);
  if (!res.ok) throw new Error('Failed to load ticket queue');
  const data = await res.json();
  return data.tickets;
}

export async function fetchTicketForViewer(
  ticketId: string,
  viewer: ViewerContext
): Promise<TicketPredictionPublic> {
  const sealed = sealedTokens.get(ticketId);
  const res = await fetch('/api/tickets/view', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ticket_id: ticketId,
      sealed_token: sealed,
      role: viewer.role,
      user: viewer.user,
    }),
  });
  if (!res.ok) throw new Error('Failed to load ticket');
  const data = await res.json();
  if (data.sealed_token) {
    sealedTokens.set(ticketId, data.sealed_token);
  }
  return data.ticket;
}

export async function analyzeTicketRequest(payload: {
  ticket_id?: string;
  title: string;
  description: string;
  assigned_to?: string | null;
  viewer: ViewerContext;
}): Promise<TicketPredictionPublic> {
  const res = await fetch('/api/tickets/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ticket_id: payload.ticket_id,
      title: payload.title,
      description: payload.description,
      assigned_to: payload.assigned_to ?? null,
      role: payload.viewer.role,
      user: payload.viewer.user,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Ticket analysis failed');
  }
  if (data.sealed_token && data.ticket?.ticket_id) {
    sealedTokens.set(data.ticket.ticket_id, data.sealed_token);
  }
  return data.ticket;
}

export async function assignTicketDeveloper(
  ticketId: string,
  assignedTo: string | null,
  viewer: ViewerContext
): Promise<TicketPredictionPublic> {
  const res = await fetch(`/api/tickets/${encodeURIComponent(ticketId)}/assign`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      assigned_to: assignedTo,
      sealed_token: sealedTokens.get(ticketId),
      role: viewer.role,
      user: viewer.user,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to update assignment');
  }
  if (data.sealed_token) {
    sealedTokens.set(ticketId, data.sealed_token);
  }
  return data.ticket;
}

export async function runEvaluationSuite(limit?: number): Promise<EvaluationMetrics> {
  const res = await fetch('/api/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ limit }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Evaluation failed');
  }
  return data.metrics;
}

export function streamEvaluationSuite(
  limit: number | undefined,
  handlers: {
    onProgress: (completed: number, total: number, row: EvaluationMetrics['per_ticket_results'][number]) => void;
    onComplete: (metrics: EvaluationMetrics) => void;
    onError: (message: string) => void;
  }
): () => void {
  const url = limit
    ? `/api/evaluate/stream?limit=${encodeURIComponent(String(limit))}`
    : '/api/evaluate/stream';
  const es = new EventSource(url);

  es.addEventListener('progress', (e) => {
    const payload = JSON.parse((e as MessageEvent).data);
    handlers.onProgress(payload.completed, payload.total, payload.row);
  });

  es.addEventListener('complete', (e) => {
    const payload = JSON.parse((e as MessageEvent).data);
    es.close();
    handlers.onComplete(payload.metrics);
  });

  es.addEventListener('error', (e) => {
    let message = 'Evaluation stream interrupted.';
    if ((e as MessageEvent).data) {
      try {
        const parsed = JSON.parse((e as MessageEvent).data);
        if (parsed.error) message = parsed.error;
      } catch {
        // default message
      }
    }
    es.close();
    handlers.onError(message);
  });

  return () => es.close();
}

export async function fetchLatestEvaluation(): Promise<EvaluationMetrics | null> {
  const res = await fetch('/api/evaluate/latest');
  if (!res.ok) return null;
  const data = await res.json();
  return data.metrics;
}
