import express from 'express';
import { analyzeTicket } from './analyzer.ts';
import { runPracticeEvaluation } from './evaluator.ts';
import {
  kbIndex,
  loadModuleNotes,
  loadPastTickets,
  loadPracticeTickets,
} from './kb.ts';
import {
  applyTicketAccessControl,
  sealPrediction,
  unsealPrediction,
} from './rbac.ts';
import { ticketStore } from './store.ts';
import type { EvaluationMetrics, ViewerContext, ViewerRole } from './types.ts';

let lastEvaluation: EvaluationMetrics | null = null;

function parseViewer(rawRole: unknown, rawUser: unknown): ViewerContext {
  const roleStr = typeof rawRole === 'string' ? rawRole.trim().toLowerCase() : 'support';
  const role: ViewerRole =
    roleStr === 'client' || roleStr === 'developer' || roleStr === 'support'
      ? roleStr
      : 'support';
  const user =
    typeof rawUser === 'string' && rawUser.trim().length > 0
      ? rawUser.trim()
      : role === 'developer'
        ? 'dev_alex'
        : role === 'client'
          ? 'client_portal'
          : 'support_staff';
  return { role, user };
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/kb', (_req, res) => {
    res.json({
      modules: loadModuleNotes(),
      past_tickets: loadPastTickets(),
    });
  });

  app.get('/api/practice-tickets', (_req, res) => {
    res.json({
      tickets: loadPracticeTickets(),
    });
  });

  app.get('/api/kb/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({ results: [] });
      return;
    }
    const results = kbIndex.retrieve(q, 6);
    res.json({ results });
  });

  app.get('/api/tickets', (req, res) => {
    const viewer = parseViewer(req.query.role, req.query.user);
    const items = ticketStore
      .list()
      .map((pred) => applyTicketAccessControl(pred, viewer));
    res.json({ viewer, tickets: items });
  });

  app.get('/api/tickets/:id', (req, res) => {
    const viewer = parseViewer(req.query.role, req.query.user);
    const pred = ticketStore.get(req.params.id);
    if (!pred) {
      res.status(404).json({ error: 'Ticket not found in analyzed queue.' });
      return;
    }
    res.json({
      viewer,
      ticket: applyTicketAccessControl(pred, viewer),
      sealed_token: sealPrediction(pred),
    });
  });

  // Stateless RBAC view endpoint (supports serverless runtimes via server-sealed token)
  app.post('/api/tickets/view', (req, res) => {
    const viewer = parseViewer(req.body?.role, req.body?.user);
    const ticketId = typeof req.body?.ticket_id === 'string' ? req.body.ticket_id : '';
    const sealedToken =
      typeof req.body?.sealed_token === 'string' ? req.body.sealed_token : '';

    let pred = ticketId ? ticketStore.get(ticketId) : undefined;
    if (!pred && sealedToken) {
      pred = unsealPrediction(sealedToken) ?? undefined;
    }

    if (!pred) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }

    res.json({
      viewer,
      ticket: applyTicketAccessControl(pred, viewer),
      sealed_token: sealPrediction(pred),
    });
  });

  app.patch('/api/tickets/:id/assign', (req, res) => {
    const viewer = parseViewer(
      req.body?.role ?? req.query.role,
      req.body?.user ?? req.query.user
    );
    const assignedTo =
      typeof req.body?.assigned_to === 'string' && req.body.assigned_to.trim().length > 0
        ? req.body.assigned_to.trim()
        : null;

    let updated = ticketStore.updateAssignee(req.params.id, assignedTo);
    if (!updated && typeof req.body?.sealed_token === 'string') {
      const unsealed = unsealPrediction(req.body.sealed_token);
      if (unsealed && unsealed.ticket_id === req.params.id) {
        updated = { ...unsealed, assigned_to: assignedTo };
        ticketStore.save(updated);
      }
    }

    if (!updated) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    res.json({
      viewer,
      ticket: applyTicketAccessControl(updated, viewer),
      sealed_token: sealPrediction(updated),
    });
  });

  app.post('/api/tickets/analyze', async (req, res) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const ticketId =
        typeof req.body?.ticket_id === 'string' && req.body.ticket_id.trim().length > 0
          ? req.body.ticket_id.trim()
          : `TKT-${Date.now().toString().slice(-5)}`;
      const assignedTo =
        typeof req.body?.assigned_to === 'string' && req.body.assigned_to.trim().length > 0
          ? req.body.assigned_to.trim()
          : null;

      if (!title && !description) {
        res.status(400).json({ error: 'Please provide a ticket title or description.' });
        return;
      }

      const viewer = parseViewer(req.body?.role, req.body?.user);

      const internalPrediction = await analyzeTicket({
        ticket_id: ticketId,
        title: title || description.slice(0, 60),
        description: description || title,
        assigned_to: assignedTo,
      });

      ticketStore.save(internalPrediction);

      res.json({
        viewer,
        ticket: applyTicketAccessControl(internalPrediction, viewer),
        sealed_token: sealPrediction(internalPrediction),
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to analyze support ticket.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/evaluate', async (req, res) => {
    try {
      const limit =
        typeof req.body?.limit === 'number' && req.body.limit > 0
          ? req.body.limit
          : undefined;
      const metrics = await runPracticeEvaluation(limit);
      lastEvaluation = metrics;
      res.json({ metrics });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Evaluation run failed.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/evaluate/stream', async (req, res) => {
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : undefined;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const metrics = await runPracticeEvaluation(limit, {
        onProgress: (completed, total, row) => {
          sendEvent('progress', { completed, total, row });
        },
      });
      lastEvaluation = metrics;
      sendEvent('complete', { metrics });
      res.end();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Evaluation run failed.';
      sendEvent('error', { error: message });
      res.end();
    }
  });

  app.get('/api/evaluate/latest', (_req, res) => {
    res.json({ metrics: lastEvaluation });
  });

  return app;
}
