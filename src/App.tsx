import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Inbox,
  Menu,
  Plus,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  analyzeTicketRequest,
  assignTicketDeveloper,
  fetchKnowledgeBase,
  fetchLatestEvaluation,
  fetchPracticeTickets,
  fetchTicketForViewer,
  fetchTicketQueue,
  streamEvaluationSuite,
  type ModuleNoteItem,
} from './api';
import { EvaluationView } from './components/EvaluationView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { SecurityView } from './components/SecurityView';
import { TicketWorkbench } from './components/TicketWorkbench';
import type {
  EvaluationMetrics,
  PastTicket,
  PracticeTicket,
  TicketPredictionPublic,
  ViewerContext,
} from '../server/types';

type ActiveView = 'workbench' | 'kb' | 'evaluation' | 'security';
type EvalRow = EvaluationMetrics['per_ticket_results'][number];

const VIEWER_PRESETS: Array<{ label: string; context: ViewerContext }> = [
  { label: 'Support Staff', context: { role: 'support', user: 'support_staff' } },
  { label: 'Client Portal', context: { role: 'client', user: 'client_portal' } },
  { label: 'Developer (dev_alex)', context: { role: 'developer', user: 'dev_alex' } },
  { label: 'Developer (dev_priya)', context: { role: 'developer', user: 'dev_priya' } },
];

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('workbench');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [viewerIdx, setViewerIdx] = useState(0);
  const viewer = VIEWER_PRESETS[viewerIdx].context;

  const [tickets, setTickets] = useState<TicketPredictionPublic[]>([]);
  const [selectedTicket, setSelectedTicket] =
    useState<TicketPredictionPublic | null>(null);
  const [practiceTickets, setPracticeTickets] = useState<PracticeTicket[]>([]);
  const [kbModules, setKbModules] = useState<ModuleNoteItem[]>([]);
  const [kbPastTickets, setKbPastTickets] = useState<PastTicket[]>([]);
  const [highlightedSourceId, setHighlightedSourceId] = useState<string | null>(null);

  const [showComposer, setShowComposer] = useState(true);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [ticketError, setTicketError] = useState<string | null>(null);

  const [metrics, setMetrics] = useState<EvaluationMetrics | null>(null);
  const [liveEvalRows, setLiveEvalRows] = useState<EvalRow[]>([]);
  const [evalProgress, setEvalProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetchKnowledgeBase(),
      fetchPracticeTickets(),
      fetchLatestEvaluation(),
      fetchTicketQueue(VIEWER_PRESETS[0].context),
    ])
      .then(([kb, practice, latestEval, existingQueue]) => {
        setKbModules(kb.modules);
        setKbPastTickets(kb.past_tickets);
        setPracticeTickets(practice);
        if (latestEval) setMetrics(latestEval);
        if (existingQueue.length > 0) {
          setTickets(existingQueue);
        }
      })
      .catch(() => {
        // Initial load errors surface on user interaction
      });
  }, []);

  const refreshQueueForViewer = useCallback(
    async (nextViewer: ViewerContext, keepSelectedId?: string) => {
      try {
        const list = await fetchTicketQueue(nextViewer);
        if (list.length > 0) {
          setTickets(list);
        } else if (tickets.length > 0) {
          const refreshed = await Promise.all(
            tickets.map((t) =>
              fetchTicketForViewer(t.ticket_id, nextViewer).catch(() => t)
            )
          );
          setTickets(refreshed);
        }
        if (keepSelectedId) {
          const updatedSelected = await fetchTicketForViewer(
            keepSelectedId,
            nextViewer
          );
          setSelectedTicket(updatedSelected);
        }
      } catch {
        // Ignore if ticket not found
      }
    },
    [tickets]
  );

  const handleViewerChange = async (idx: number) => {
    setViewerIdx(idx);
    const nextViewer = VIEWER_PRESETS[idx].context;
    await refreshQueueForViewer(nextViewer, selectedTicket?.ticket_id);
  };

  const handleAnalyzeTicket = async (input: {
    ticket_id?: string;
    title: string;
    description: string;
    assigned_to?: string | null;
  }) => {
    setIsAnalyzing(true);
    setAnalyzingId(input.ticket_id ?? 'new');
    setTicketError(null);
    try {
      const result = await analyzeTicketRequest({
        ...input,
        viewer,
      });
      setTickets((prev) => {
        const filtered = prev.filter((t) => t.ticket_id !== result.ticket_id);
        return [result, ...filtered];
      });
      setSelectedTicket(result);
      setShowComposer(false);
    } catch (err) {
      setTicketError(err instanceof Error ? err.message : 'Ticket analysis failed');
    } finally {
      setIsAnalyzing(false);
      setAnalyzingId(null);
    }
  };

  const handleAssignDeveloper = async (
    ticketId: string,
    assignedTo: string | null
  ) => {
    try {
      const updated = await assignTicketDeveloper(ticketId, assignedTo, viewer);
      setTickets((prev) =>
        prev.map((t) => (t.ticket_id === ticketId ? updated : t))
      );
      if (selectedTicket?.ticket_id === ticketId) {
        setSelectedTicket(updated);
      }
    } catch (err) {
      setTicketError(
        err instanceof Error ? err.message : 'Failed to update assignee'
      );
    }
  };

  const handleRunEvaluation = (limit?: number) => {
    setIsEvaluating(true);
    setEvalError(null);
    setLiveEvalRows([]);
    setEvalProgress({ completed: 0, total: limit ?? practiceTickets.length ?? 20 });

    streamEvaluationSuite(limit, {
      onProgress: (completed, total, row) => {
        setEvalProgress({ completed, total });
        setLiveEvalRows((prev) => [...prev, row]);
      },
      onComplete: (result) => {
        setMetrics(result);
        setIsEvaluating(false);
        setEvalProgress(null);
      },
      onError: (msg) => {
        setEvalError(msg);
        setIsEvaluating(false);
        setEvalProgress(null);
      },
    });
  };

  const viewTitles: Record<ActiveView, string> = {
    workbench: 'Ticket Workbench',
    kb: 'Knowledge Base',
    evaluation: 'Evaluation Suite',
    security: 'RBAC & Security',
  };

  const navItems: Array<{
    id: ActiveView;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'workbench', label: 'Ticket Workbench', icon: Inbox },
    { id: 'kb', label: 'Knowledge Base', icon: BookOpen },
    { id: 'evaluation', label: 'Evaluation Suite', icon: BarChart3 },
    { id: 'security', label: 'RBAC & Security', icon: ShieldCheck },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {/* Sidebar (240px desktop) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 bg-slate-900 border-r border-slate-800 flex flex-col justify-between transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="h-14 px-5 flex items-center justify-between border-b border-slate-800">
            <span className="font-display text-base font-bold tracking-tight text-slate-50 whitespace-nowrap">
              Meridian ERP
            </span>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1 text-slate-400 hover:text-slate-100"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveView(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-md transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-500/15 text-blue-300 font-medium'
                      : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Viewer Role Switcher (Simulates --role / --user CLI options for R5 RBAC) */}
        <div className="p-4 border-t border-slate-800 space-y-2">
          <label
            htmlFor="viewer-role-select"
            className="block text-xs font-medium text-slate-400"
          >
            Active Viewer Context (R5)
          </label>
          <select
            id="viewer-role-select"
            value={viewerIdx}
            onChange={(e) => handleViewerChange(Number(e.target.value))}
            className="w-full px-2.5 py-2 text-xs font-medium bg-slate-950 border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
          >
            {VIEWER_PRESETS.map((preset, idx) => (
              <option key={preset.label} value={idx}>
                {preset.label}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 leading-snug">
            Role enforced server-side. Ticket text cannot override permissions.
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar (3-zone contract: Breadcrumb — Context — Primary CTA) */}
        <header className="h-14 bg-slate-900 border-b border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-400 hover:text-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">Support Operations</span>
              <span className="text-slate-600 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-100 whitespace-nowrap">
                {viewTitles[activeView]}
              </span>
            </div>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs text-slate-400 whitespace-nowrap shrink-0">
            <span>Viewing as:</span>
            <span className="font-medium text-slate-100">
              {VIEWER_PRESETS[viewerIdx].label}
            </span>
          </div>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveView('workbench');
                setShowComposer(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              New Ticket
            </button>
          </div>
        </header>

        {/* Viewport Container */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeView === 'workbench' && (
            <TicketWorkbench
              viewer={viewer}
              tickets={tickets}
              practiceTickets={practiceTickets}
              selectedTicket={selectedTicket}
              onSelectTicket={(t) => setSelectedTicket(t)}
              onAnalyzeTicket={handleAnalyzeTicket}
              onAssignDeveloper={handleAssignDeveloper}
              isAnalyzing={isAnalyzing}
              analyzingId={analyzingId}
              errorMsg={ticketError}
              showComposer={showComposer}
              onToggleComposer={setShowComposer}
              onOpenKbSource={(sourceId) => {
                setHighlightedSourceId(sourceId);
                setActiveView('kb');
              }}
            />
          )}

          {activeView === 'kb' && (
            <KnowledgeBaseView
              modules={kbModules}
              pastTickets={kbPastTickets}
              highlightedSourceId={highlightedSourceId}
            />
          )}

          {activeView === 'evaluation' && (
            <EvaluationView
              metrics={metrics}
              liveRows={liveEvalRows}
              progress={evalProgress}
              isRunning={isEvaluating}
              errorMsg={evalError}
              onRunEvaluation={handleRunEvaluation}
            />
          )}

          {activeView === 'security' && <SecurityView />}
        </main>
      </div>
    </div>
  );
}
