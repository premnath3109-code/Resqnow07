import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  Eye,
  HeartPulse,
  ListChecks,
  Loader2,
  Send,
  ShieldAlert,
  Sparkles,
  Truck,
} from 'lucide-react';
import type {
  AgentStepOutput,
  GeorefMetrics,
  GeoreferencedDetection,
  PrioritySector,
  ResourceDeployment,
} from '../types/disaster';

interface AgentPipelineViewProps {
  agentSteps: AgentStepOutput[];
  executiveBrief: string;
  prioritySectors: PrioritySector[];
  deployments: ResourceDeployment[];
  detections: GeoreferencedDetection[];
  georefMetrics: GeorefMetrics;
  isAnalyzing: boolean;
  analysisError: string | null;
  onRunAnalysis: (customFocus?: string) => void;
  onAskAgents: (question: string) => Promise<string>;
}

const AGENT_THEMES = [
  {
    friendlyTitle: '1. Photo Spotter AI',
    icon: Eye,
    cardHeader: 'bg-sky-50 border-sky-200 text-sky-800',
    accentText: 'text-sky-700',
  },
  {
    friendlyTitle: '2. Damage Checker AI',
    icon: ShieldAlert,
    cardHeader: 'bg-rose-50 border-rose-200 text-rose-800',
    accentText: 'text-rose-700',
  },
  {
    friendlyTitle: '3. Map & Road Finder AI',
    icon: Compass,
    cardHeader: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    accentText: 'text-emerald-700',
  },
  {
    friendlyTitle: '4. Urgency Ranker AI',
    icon: ListChecks,
    cardHeader: 'bg-amber-50 border-amber-200 text-amber-800',
    accentText: 'text-amber-700',
  },
  {
    friendlyTitle: '5. Rescue Planner AI',
    icon: HeartPulse,
    cardHeader: 'bg-violet-50 border-violet-200 text-violet-800',
    accentText: 'text-violet-700',
  },
];

const QUICK_QUESTIONS = [
  'Which road is safest for rescue trucks right now?',
  'Who needs help most urgently and where are they?',
  'Are our GPS pins accurate within 10 meters?',
];

export const AgentPipelineView: React.FC<AgentPipelineViewProps> = ({
  agentSteps,
  executiveBrief,
  prioritySectors,
  deployments,
  georefMetrics,
  isAnalyzing,
  analysisError,
  onRunAnalysis,
  onAskAgents,
}) => {
  const [customFocus, setCustomFocus] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);

  const handleAsk = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed) return;
    setQuestion(trimmed);
    setIsAsking(true);
    setQueryError(null);
    try {
      const res = await onAskAgents(trimmed);
      setAnswer(res);
    } catch (err: any) {
      setQueryError(err?.message || 'Could not reach AI team.');
    } finally {
      setIsAsking(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Friendly Summary Banner */}
      <div className="bg-gradient-to-r from-blue-50 via-indigo-50 to-sky-50 border border-blue-200 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="max-w-3xl">
            <h2 className="text-base font-bold text-slate-900">
              AI Rescue Summary — What 5 AI Agents Found Together
            </h2>
            <p className="text-sm text-slate-700 mt-1.5 leading-relaxed">
              {executiveBrief}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <label htmlFor="custom-focus-input" className="sr-only">
              Optional analysis focus
            </label>
            <input
              id="custom-focus-input"
              type="text"
              value={customFocus}
              onChange={(e) => setCustomFocus(e.target.value)}
              placeholder="Optional focus (e.g. check bridge)"
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 w-full sm:w-64"
            />
            <button
              type="button"
              disabled={isAnalyzing}
              aria-busy={isAnalyzing}
              onClick={() => onRunAnalysis(customFocus)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Running 5 AI Agents...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Re-Run AI Team</span>
                </>
              )}
            </button>
          </div>
        </div>

        {analysisError && (
          <div
            role="alert"
            className="mt-4 p-3 rounded-lg border border-rose-300 bg-rose-50 text-xs text-rose-800 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{analysisError}</span>
          </div>
        )}
      </div>

      {/* 5 Colour-Coded AI Agent Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
        {agentSteps.map((step, index) => {
          const theme = AGENT_THEMES[index % AGENT_THEMES.length];
          const Icon = theme.icon;
          return (
            <div
              key={step.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 ${theme.cardHeader}`}>
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="text-xs font-bold truncate">
                      {theme.friendlyTitle}
                    </span>
                  </div>
                  <span className="text-xs font-mono font-semibold tabular-nums shrink-0 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    {step.confidencePct}%
                  </span>
                </div>

                <div className="p-3.5">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {step.roleSummary}
                  </p>

                  <ul className="mt-3 pt-3 border-t border-slate-100 space-y-2 text-xs text-slate-800 leading-relaxed">
                    {step.findings.map((finding, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className={`font-bold mt-0.5 ${theme.accentText}`}>•</span>
                        <span>{finding}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600">
                <span>{step.status === 'running' ? 'Working...' : 'Completed'}</span>
                <span>{step.durationMs} ms</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Rescue Team Plan & Interactive Question Box */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Where Rescue Teams Should Go (Step-by-Step)
              </h3>
              <p className="text-xs text-slate-600">
                Each assignment explains why that team, transport type, and path was chosen
              </p>
            </div>
            <span className="text-xs font-mono font-semibold tabular-nums text-blue-700">
              {deployments.length} Teams Assigned
            </span>
          </div>

          <div className="space-y-3">
            {deployments.map((dep) => {
              const modeStyle =
                dep.transportMode === 'Water'
                  ? 'bg-sky-50 border-sky-200 text-sky-800'
                  : dep.transportMode === 'Air'
                  ? 'bg-violet-50 border-violet-200 text-violet-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800';
              return (
                <div
                  key={dep.id}
                  className="bg-slate-50 border border-slate-200 rounded-lg p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-md bg-blue-100 text-blue-700 flex items-center justify-center">
                        <Truck className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-sm font-bold text-slate-900">
                          {dep.unitName}
                        </span>
                        <span className="text-xs text-slate-500 ml-1.5">
                          · {dep.resourceType}
                        </span>
                      </div>
                    </div>
                    <div className={`text-xs font-semibold px-2.5 py-1 rounded-md border font-mono tabular-nums ${modeStyle}`}>
                      By {dep.transportMode} · {dep.routeDistanceM}m · {dep.etaMinutes} min away
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-700 bg-white border border-slate-200 rounded-md px-3 py-2">
                    <span className="text-slate-500">Starts at:</span>
                    <span className="font-semibold text-slate-900">{dep.originName}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-blue-600" />
                    <span className="text-slate-500">Goes to:</span>
                    <span className="font-semibold text-rose-700">{dep.targetSectorName}</span>
                  </div>

                  <p className="mt-2 text-xs text-slate-600 leading-relaxed">
                    <strong className="text-slate-800">Why: </strong>
                    {dep.rationale}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="xl:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <h3 className="text-sm font-bold text-slate-900 mb-3">
              Highest-Risk Areas Ranked by AI
            </h3>
            <div className="space-y-2.5">
              {prioritySectors.map((sec, idx) => (
                <div
                  key={sec.id}
                  className="bg-slate-50 border border-slate-200 rounded-lg p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      #{idx + 1} {sec.name}
                    </span>
                    <span className="text-xs font-mono font-bold tabular-nums text-rose-700">
                      Urgency {sec.urgencyScore}/100
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1">
                    {sec.severity} Risk · ~{sec.estimatedAffectedPeople} people · {sec.accessCondition}
                  </div>
                  <p className="text-xs text-slate-700 mt-1.5 leading-relaxed">
                    {sec.rationale}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between mb-1.5">
              <h3 className="text-sm font-bold text-slate-900">
                Ask the AI Rescue Team a Question
              </h3>
              <span className="text-xs font-mono tabular-nums text-emerald-700 font-semibold">
                {georefMetrics.meanPositionalErrorM.toFixed(1)}m GPS accuracy
              </span>
            </div>
            <p className="text-xs text-slate-600 mb-3">
              Ask anything in plain English about safe roads, trapped people, or rescue plans.
            </p>

            <div className="flex flex-wrap gap-1.5 mb-3">
              {QUICK_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => handleAsk(q)}
                  className="text-left text-xs px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50/70 text-blue-800 hover:bg-blue-100 transition-colors font-medium"
                >
                  {q}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAsk(question);
              }}
              className="flex items-center gap-2"
            >
              <label htmlFor="ask-ai-input" className="sr-only">
                Ask the AI rescue team a question
              </label>
              <input
                id="ask-ai-input"
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Type your question here..."
                className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={isAsking || !question.trim()}
                aria-busy={isAsking}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isAsking ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Ask AI</span>
              </button>
            </form>

            {queryError && (
              <div
                role="alert"
                className="mt-3 p-2.5 rounded-lg border border-rose-300 bg-rose-50 text-xs text-rose-800"
              >
                {queryError}
              </div>
            )}

            {answer && (
              <div
                role="status"
                aria-live="polite"
                className="mt-3 p-3.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs text-slate-800 leading-relaxed whitespace-pre-wrap"
              >
                {answer}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
