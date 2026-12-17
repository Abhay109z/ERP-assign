import React from 'react';
import { CheckCircle2, Download, Play, ShieldCheck, XCircle } from 'lucide-react';
import type { EvaluationMetrics } from '../../server/types';

type EvalRow = EvaluationMetrics['per_ticket_results'][number];

interface EvaluationViewProps {
  metrics: EvaluationMetrics | null;
  liveRows: EvalRow[];
  progress: { completed: number; total: number } | null;
  isRunning: boolean;
  errorMsg: string | null;
  onRunEvaluation: (limit?: number) => void;
}

export const EvaluationView: React.FC<EvaluationViewProps> = ({
  metrics,
  liveRows,
  progress,
  isRunning,
  errorMsg,
  onRunEvaluation,
}) => {
  const handleDownloadJson = () => {
    if (!metrics) return;
    const blob = new Blob([JSON.stringify(metrics, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'metrics.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const rowsToRender = isRunning ? liveRows : (metrics?.per_ticket_results ?? []);

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-50">
              Practice Set Evaluation & Metrics (20 Held-Out Tickets)
            </h2>
            <p className="text-sm text-slate-400 mt-0.5">
              Streams live evaluation across held-out practice tickets (never indexed in the KB) and audits routing, module classification, escalation accuracy, citations, RBAC leaks, latency, and cost.
            </p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            {metrics && !isRunning && (
              <button
                type="button"
                onClick={handleDownloadJson}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export metrics.json
              </button>
            )}
            <button
              type="button"
              disabled={isRunning}
              onClick={() => onRunEvaluation(5)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              Quick Check (5)
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => onRunEvaluation(undefined)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {isRunning && progress
                ? `Evaluating (${progress.completed}/${progress.total})...`
                : 'Run Full Evaluation (20)'}
            </button>
          </div>
        </div>

        {isRunning && progress && (
          <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-md space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span>Running live Gemini triage & RBAC checks (paced for API quota)...</span>
              <span className="font-mono tabular-nums">
                {progress.completed} / {progress.total} tickets
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-500 transition-all duration-300"
                style={{
                  width: `${Math.round((progress.completed / Math.max(1, progress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="p-4 bg-rose-950/60 border border-rose-800 rounded-md text-sm text-rose-200">
            {errorMsg}
          </div>
        )}

        {!metrics && rowsToRender.length === 0 ? (
          <div className="py-12 text-center space-y-3">
            <p className="text-sm font-medium text-slate-200">
              No evaluation run executed in this session
            </p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Run a 5-ticket Quick Check or the full 20-ticket Evaluation to measure accuracy, citation grounding, RBAC zero-leak verification, P95 latency against the 15s SLA, and Gemini token cost.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {metrics && !isRunning && (
              <div className="grid grid-cols-2 md:grid-cols-4 border border-slate-800 bg-slate-950/50 rounded-md divide-y md:divide-y-0 md:divide-x divide-slate-800">
                <div className="p-4">
                  <p className="text-xs text-slate-400">AI Routing Accuracy (R1)</p>
                  <p className="text-2xl font-semibold font-mono tabular-nums text-slate-50 mt-1">
                    {(metrics.ai_routing_accuracy * 100).toFixed(1)}%
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    Completeness (R2): {(metrics.completeness_accuracy * 100).toFixed(1)}%
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-xs text-slate-400">Module & Escalation (R6 · R4)</p>
                  <p className="text-2xl font-semibold font-mono tabular-nums text-slate-50 mt-1">
                    {(metrics.module_accuracy * 100).toFixed(1)}%
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    Dev Needed Acc: {(metrics.developer_escalation_accuracy * 100).toFixed(1)}%
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-xs text-slate-400">Citations & Security (R3 · R5)</p>
                  <p className="text-2xl font-semibold font-mono tabular-nums text-slate-50 mt-1">
                    {(metrics.citation_validity_rate * 100).toFixed(1)}%
                  </p>
                  <p className="text-xs text-emerald-400 font-medium mt-1 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    RBAC Leaks: {metrics.rbac_leak_count}
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-xs text-slate-400">Latency & Cost (R8)</p>
                  <p className="text-2xl font-semibold font-mono tabular-nums text-slate-50 mt-1">
                    {(metrics.latency_p95_ms / 1000).toFixed(2)}s P95
                  </p>
                  <p className="text-xs text-slate-400 font-mono tabular-nums mt-1">
                    SLA &lt;15s: {(metrics.sla_under_15s_rate * 100).toFixed(0)}% · ${metrics.total_cost_usd.toFixed(5)}
                  </p>
                </div>
              </div>
            )}

            {/* Per-Ticket Audit Table */}
            <div className="overflow-x-auto border border-slate-800 rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-950 border-b border-slate-800 text-slate-400 font-medium">
                    <th className="py-2.5 px-3">Ticket ID</th>
                    <th className="py-2.5 px-3">Title</th>
                    <th className="py-2.5 px-3">R1 AI</th>
                    <th className="py-2.5 px-3">R2 Info</th>
                    <th className="py-2.5 px-3">R6 Module</th>
                    <th className="py-2.5 px-3">R4 Dev</th>
                    <th className="py-2.5 px-3">R5 RBAC</th>
                    <th className="py-2.5 px-3 text-right">Conf</th>
                    <th className="py-2.5 px-3 text-right">Latency</th>
                    <th className="py-2.5 px-3 text-right">Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 bg-slate-900">
                  {rowsToRender.map((row) => {
                    const modOk = row.predicted_module === row.actual_module;
                    const devOk =
                      row.predicted_needs_developer === row.actual_needs_developer;
                    const aiOk =
                      row.predicted_can_ai_handle === row.actual_can_ai_handle;
                    const infoOk =
                      row.predicted_is_complete === row.actual_is_complete;

                    return (
                      <tr key={row.ticket_id} className="hover:bg-slate-800/40">
                        <td className="py-2.5 px-3 font-mono font-medium text-slate-100 whitespace-nowrap">
                          {row.ticket_id}
                        </td>
                        <td className="py-2.5 px-3 text-slate-300 max-w-[260px] truncate">
                          {row.title}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={aiOk ? 'text-emerald-400' : 'text-rose-400 font-medium'}>
                            {row.predicted_can_ai_handle ? 'AI' : 'Human'}
                            {!aiOk && ` (exp ${row.actual_can_ai_handle ? 'AI' : 'Human'})`}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={infoOk ? 'text-emerald-400' : 'text-rose-400 font-medium'}>
                            {row.predicted_is_complete ? 'Complete' : 'Vague'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={modOk ? 'text-emerald-400' : 'text-rose-400 font-medium'}>
                            {row.predicted_module}
                            {!modOk && ` (${row.actual_module})`}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={devOk ? 'text-emerald-400' : 'text-rose-400 font-medium'}>
                            {row.predicted_needs_developer ? 'Dev' : 'No'}
                            {!devOk && ` (exp ${row.actual_needs_developer ? 'Dev' : 'No'})`}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {row.rbac_passed ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Safe
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-rose-400 font-medium">
                              <XCircle className="w-3.5 h-3.5" />
                              Leak
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                          {Math.round(row.confidence * 100)}%
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                          {row.processing_time_ms}ms
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                          ${row.cost_usd.toFixed(5)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
