import React, { useEffect, useState } from 'react';
import { BookOpen, Search } from 'lucide-react';
import { searchKnowledgeBase, type ModuleNoteItem } from '../api';
import type { PastTicket, RetrievedSource } from '../../server/types';

interface KnowledgeBaseViewProps {
  modules: ModuleNoteItem[];
  pastTickets: PastTicket[];
  highlightedSourceId: string | null;
}

export const KnowledgeBaseView: React.FC<KnowledgeBaseViewProps> = ({
  modules,
  pastTickets,
  highlightedSourceId,
}) => {
  const [activeTab, setActiveTab] = useState<'modules' | 'tickets' | 'retrieval'>('modules');
  const [selectedModule, setSelectedModule] = useState<string>('module:finance');
  const [ticketFilter, setTicketFilter] = useState<string>('all');
  const [ticketSearch, setTicketSearch] = useState('');
  const [retrievalQuery, setRetrievalQuery] = useState('');
  const [retrievalResults, setRetrievalResults] = useState<RetrievedSource[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    if (!highlightedSourceId) return;
    if (highlightedSourceId.startsWith('module:')) {
      setActiveTab('modules');
      setSelectedModule(highlightedSourceId);
    } else if (highlightedSourceId.startsWith('KB-')) {
      setActiveTab('tickets');
      setTicketSearch(highlightedSourceId);
      setTicketFilter('all');
    }
  }, [highlightedSourceId]);

  const handleRunRetrieval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retrievalQuery.trim()) return;
    setIsSearching(true);
    try {
      const results = await searchKnowledgeBase(retrievalQuery);
      setRetrievalResults(results);
    } finally {
      setIsSearching(false);
    }
  };

  const currentModuleNote =
    modules.find((m) => m.source_id === selectedModule) ?? modules[0];

  const filteredTickets = pastTickets.filter((t) => {
    if (ticketFilter !== 'all' && t.module !== ticketFilter) return false;
    const q = ticketSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      t.ticket_id.toLowerCase().includes(q) ||
      t.title.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q) ||
      t.solution.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-lg p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-50">
              ERP Support Knowledge Base
            </h2>
            <p className="text-sm text-slate-400 mt-0.5">
              Indexed corpus of {modules.length} module notes and {pastTickets.length} verified historical tickets. Practice tickets are strictly excluded.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-md shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('modules')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTab === 'modules'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Module Notes ({modules.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('tickets')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTab === 'tickets'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Past Tickets ({pastTickets.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('retrieval')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTab === 'retrieval'
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              BM25 Retrieval Tester
            </button>
          </div>
        </div>

        {activeTab === 'modules' && (
          <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6 pt-5">
            <div className="space-y-1">
              {modules.map((mod) => (
                <button
                  key={mod.source_id}
                  type="button"
                  onClick={() => setSelectedModule(mod.source_id)}
                  className={`w-full text-left px-3 py-2.5 rounded-md text-sm transition-colors flex items-center justify-between ${
                    selectedModule === mod.source_id
                      ? 'bg-blue-500/15 text-blue-300 font-medium'
                      : 'text-slate-300 hover:bg-slate-800/60'
                  }`}
                >
                  <span className="capitalize">{mod.module.replace('_', ' ')}</span>
                  <span className="text-xs font-mono text-slate-500">{mod.source_id}</span>
                </button>
              ))}
            </div>
            {currentModuleNote && (
              <div className="border border-slate-800 rounded-md p-5 bg-slate-950/60">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
                  <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-blue-400" />
                    {currentModuleNote.title}
                  </h3>
                  <span className="text-xs font-mono text-slate-400">
                    {currentModuleNote.source_id}
                  </span>
                </div>
                <pre className="text-xs sm:text-sm font-sans text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {currentModuleNote.content}
                </pre>
              </div>
            )}
          </div>
        )}

        {activeTab === 'tickets' && (
          <div className="pt-5 space-y-4">
            <div className="flex flex-col sm:flex-row gap-3 justify-between">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={ticketSearch}
                  onChange={(e) => setTicketSearch(e.target.value)}
                  placeholder="Search KB tickets by ID, error text, or solution..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-950 border border-slate-700 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>
              <select
                value={ticketFilter}
                onChange={(e) => setTicketFilter(e.target.value)}
                className="px-3 py-2 text-sm bg-slate-950 border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              >
                <option value="all">All Modules</option>
                <option value="finance">Finance</option>
                <option value="inventory">Inventory</option>
                <option value="sales">Sales</option>
                <option value="procurement">Procurement</option>
                <option value="hr_payroll">HR & Payroll</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div className="divide-y divide-slate-800 border border-slate-800 rounded-md">
              {filteredTickets.map((t) => (
                <div
                  key={t.ticket_id}
                  className={`p-4 space-y-2 ${
                    highlightedSourceId === t.ticket_id ? 'bg-blue-500/10' : 'bg-slate-950/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-slate-100">
                        {t.ticket_id}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{t.module.replace('_', ' ')}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {!t.can_ai_handle
                          ? 'Human Handoff'
                          : t.needs_developer
                            ? 'Developer Fix'
                            : 'Config / Support'}
                      </span>
                    </div>
                    {t.assigned_to && (
                      <span className="font-mono">Assignee: {t.assigned_to}</span>
                    )}
                  </div>
                  <h4 className="text-sm font-semibold text-slate-100">{t.title}</h4>
                  <p className="text-xs text-slate-400">{t.description}</p>
                  <div className="pt-1 text-xs text-slate-300">
                    <span className="font-semibold text-slate-100">Public Solution: </span>
                    {t.solution}
                  </div>
                  {t.technical_solution && (
                    <div className="p-2.5 bg-slate-950 border border-slate-800 text-slate-200 rounded text-xs font-mono">
                      <span className="text-slate-400">Private Technical Fix: </span>
                      {t.technical_solution}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'retrieval' && (
          <div className="pt-5 space-y-4">
            <form onSubmit={handleRunRetrieval} className="flex gap-3">
              <input
                type="text"
                value={retrievalQuery}
                onChange={(e) => setRetrievalQuery(e.target.value)}
                placeholder="Test BM25 retriever (e.g. 'SQL deadlock 1213 warehouse pick' or 'posting period closed')"
                className="flex-1 px-3.5 py-2 text-sm bg-slate-950 border border-slate-700 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={isSearching}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
              >
                {isSearching ? 'Searching...' : 'Search Index'}
              </button>
            </form>

            {retrievalResults.length > 0 && (
              <div className="divide-y divide-slate-800 border border-slate-800 rounded-md bg-slate-950/50">
                {retrievalResults.map((res) => (
                  <div key={res.source_id} className="p-4 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-blue-400">
                        {res.source_id} · {res.source_type}
                      </span>
                      <span className="font-mono tabular-nums text-slate-400">
                        Score: {res.score.toFixed(3)}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-slate-100">{res.title}</p>
                    <p className="text-xs text-slate-400">{res.snippet}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
