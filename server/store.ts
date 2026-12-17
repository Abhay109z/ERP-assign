import type { TicketPredictionInternal } from './types.ts';

class TicketStore {
  private predictions = new Map<string, TicketPredictionInternal>();
  private orderedIds: string[] = [];

  public save(prediction: TicketPredictionInternal): void {
    if (!this.predictions.has(prediction.ticket_id)) {
      this.orderedIds.unshift(prediction.ticket_id);
    }
    this.predictions.set(prediction.ticket_id, prediction);
  }

  public get(ticketId: string): TicketPredictionInternal | undefined {
    return this.predictions.get(ticketId);
  }

  public list(): TicketPredictionInternal[] {
    return this.orderedIds
      .map((id) => this.predictions.get(id))
      .filter((item): item is TicketPredictionInternal => Boolean(item));
  }

  public updateAssignee(ticketId: string, assignedTo: string | null): TicketPredictionInternal | undefined {
    const existing = this.predictions.get(ticketId);
    if (!existing) return undefined;
    const updated: TicketPredictionInternal = {
      ...existing,
      assigned_to: assignedTo,
    };
    this.predictions.set(ticketId, updated);
    return updated;
  }
}

export const ticketStore = new TicketStore();
