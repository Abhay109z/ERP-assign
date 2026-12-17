import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { analyzeTicket } from './server/analyzer.ts';
import { runPracticeEvaluation } from './server/evaluator.ts';
import {
  kbIndex,
  loadModuleNotes,
  loadPastTickets,
  loadPracticeTickets,
} from './server/kb.ts';
import { applyTicketAccessControl } from './server/rbac.ts';
import { ticketStore } from './server/store.ts';
import type { EvaluationMetrics, ViewerContext, ViewerRole } from './server/types.ts';

const PORT = 3000;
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

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Knowledge base read endpoints (Module notes + Past tickets; Practice tickets excluded from KB)
  app.get('/api/kb', (_req, res) => {
    res.json({
      modules: loadModuleNotes(),
      past_tickets: loadPastTickets(),
    });
  });

  // Practice tickets metadata list (for running single or batch tests without leaking GT into KB)
  app.get('/api/practice-tickets', (_req, res) => {
    res.json({
      tickets: loadPracticeTickets(),
    });
  });

  // Semantic/BM25 retrieval preview endpoint
  app.get('/api/kb/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({ results: [] });
      return;
    }
    const results = kbIndex.retrieve(q, 6);
    res.json({ results });
  });

  // List analyzed tickets in queue filtered by current ViewerContext
  app.get('/api/tickets', (req, res) => {
    const viewer = parseViewer(req.query.role, req.query.user);
    const items = ticketStore
      .list()
      .map((pred) => applyTicketAccessControl(pred, viewer));
    res.json({ viewer, tickets: items });
  });

  // View a single analyzed ticket with strict server-side RBAC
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
    });
  });

  // Update ticket developer assignment (simulates triage assignment; RBAC recalculates immediately)
  app.patch('/api/tickets/:id/assign', (req, res) => {
    const viewer = parseViewer(req.body?.role ?? req.query.role, req.body?.user ?? req.query.user);
    const assignedTo =
      typeof req.body?.assigned_to === 'string' && req.body.assigned_to.trim().length > 0
        ? req.body.assigned_to.trim()
        : null;
    const updated = ticketStore.updateAssignee(req.params.id, assignedTo);
    if (!updated) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    res.json({
      viewer,
      ticket: applyTicketAccessControl(updated, viewer),
    });
  });

  // Analyze an incoming ticket via server-side Gemini Interactions API + KB retrieval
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
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to analyze support ticket.';
      res.status(500).json({ error: message });
    }
  });

  // Run evaluation on held-out practice tickets (supports optional limit)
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

  // Live SSE streaming evaluation progress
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

  app.set('trust proxy', 1);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer();
