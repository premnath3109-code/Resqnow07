import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { Loader2, Sparkles } from 'lucide-react';
import { AgentPipelineView } from './components/AgentPipelineView';
import { CommandMapView } from './components/CommandMapView';
import { DetectionLedgerView } from './components/DetectionLedgerView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { UavSensorView } from './components/UavSensorView';
import { DISASTER_SCENARIOS } from './data/scenarios';
import {
  ROAD_STATUS_CYCLE,
  VALID_OBJECT_CLASSES,
  VALID_SEVERITIES,
  WORKSPACE_TABS,
  type WorkspaceTab,
} from './lib/constants';
import {
  evaluateGeorefAccuracy,
  findAccessibleRoute,
  georeferenceDetections,
} from './lib/georef';
import type {
  AgentStageId,
  AgentStepOutput,
  CameraTelemetry,
  DamageSeverity,
  ObjectClass,
  PrioritySector,
  RawDetection,
  ResourceDeployment,
  RoadEdge,
} from './types/disaster';

interface ApiDetectionPayload {
  objectClass?: string;
  damageLevel?: string;
  confidence?: number;
  bboxNorm?: { ymin?: number; xmin?: number; ymax?: number; xmax?: number };
  notes?: string;
}

interface ApiAgentStepPayload {
  id?: string;
  agentName?: string;
  roleSummary?: string;
  confidencePct?: number;
  findings?: unknown[];
}

interface ApiPrioritySectorPayload {
  name?: string;
  urgencyScore?: number;
  severity?: string;
  estimatedAffectedPeople?: number;
  accessCondition?: string;
  rationale?: string;
  primaryHazards?: unknown[];
}

interface ApiResourceRecPayload {
  unitName?: string;
  resourceType?: ResourceDeployment['resourceType'];
  originNodeId?: string;
  targetSectorName?: string;
  transportMode?: string;
  etaMinutes?: number;
  rationale?: string;
}

interface ApiAnalyzeResponse {
  error?: string;
  executiveBrief?: string;
  detections?: ApiDetectionPayload[];
  agentSteps?: ApiAgentStepPayload[];
  prioritySectors?: ApiPrioritySectorPayload[];
  resourceRecommendations?: ApiResourceRecPayload[];
}

interface ApiQueryResponse {
  error?: string;
  answer?: string;
}

const VALID_STAGE_IDS: readonly AgentStageId[] = [
  'vision',
  'damage',
  'spatial',
  'priority',
  'response',
];

const VALID_RESOURCE_TYPES: ReadonlySet<ResourceDeployment['resourceType']> = new Set([
  'NDRF Rescue Boat',
  'USAR Heavy Team',
  'Mobile Trauma Unit',
  'Helicopter Airlift',
  'Water & Ration Convoy',
]);

async function readJsonSafely<T>(resp: Response): Promise<T> {
  const contentType = resp.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(`Unexpected response from server (${resp.status}).`);
  }
  return (await resp.json()) as T;
}

const GOOGLE_MAPS_API_KEY =
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('map');
  const [scenarioId, setScenarioId] = useState<string>(DISASTER_SCENARIOS[0].id);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState<boolean>(false);

  const analyzeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const onQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuota);
      analyzeAbortRef.current?.abort();
    };
  }, []);

  const baseScenario = useMemo(
    () => DISASTER_SCENARIOS.find((s) => s.id === scenarioId) ?? DISASTER_SCENARIOS[0],
    [scenarioId]
  );

  const [telemetry, setTelemetry] = useState<CameraTelemetry>(baseScenario.telemetry);
  const [rawDetections, setRawDetections] = useState<RawDetection[]>(
    baseScenario.baselineDetections
  );
  const [edges, setEdges] = useState<RoadEdge[]>(baseScenario.edges);
  const [prioritySectors, setPrioritySectors] = useState<PrioritySector[]>(
    baseScenario.prioritySectors
  );
  const [deployments, setDeployments] = useState<ResourceDeployment[]>(
    baseScenario.resourceDeployments
  );
  const [agentSteps, setAgentSteps] = useState<AgentStepOutput[]>(
    baseScenario.agentSteps
  );
  const [executiveBrief, setExecutiveBrief] = useState<string>(
    baseScenario.executiveBrief
  );

  const [selectedDetectionId, setSelectedDetectionId] = useState<string | null>(null);
  const [customImageDataUrl, setCustomImageDataUrl] = useState<string | null>(null);
  const [customImageMime, setCustomImageMime] = useState<string>('image/jpeg');
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const handleSwitchScenario = useCallback((nextId: string) => {
    const found = DISASTER_SCENARIOS.find((s) => s.id === nextId);
    if (!found) return;
    analyzeAbortRef.current?.abort();
    analyzeAbortRef.current = null;
    setIsAnalyzing(false);
    setScenarioId(nextId);
    setTelemetry(found.telemetry);
    setRawDetections(found.baselineDetections);
    setEdges(found.edges);
    setPrioritySectors(found.prioritySectors);
    setDeployments(found.resourceDeployments);
    setAgentSteps(found.agentSteps);
    setExecutiveBrief(found.executiveBrief);
    setSelectedDetectionId(null);
    setCustomImageDataUrl(null);
    setAnalysisError(null);
  }, []);

  const georefDetections = useMemo(
    () => georeferenceDetections(rawDetections, telemetry, baseScenario.nodes),
    [rawDetections, telemetry, baseScenario.nodes]
  );

  const georefMetrics = useMemo(
    () => evaluateGeorefAccuracy(georefDetections),
    [georefDetections]
  );

  const handleCycleEdgeStatus = useCallback((edgeId: string) => {
    setEdges((prev) =>
      prev.map((edge) => {
        if (edge.id !== edgeId) return edge;
        const idx = ROAD_STATUS_CYCLE.indexOf(edge.status);
        const nextStatus = ROAD_STATUS_CYCLE[(idx + 1) % ROAD_STATUS_CYCLE.length];
        return { ...edge, status: nextStatus };
      })
    );
  }, []);

  const runLiveAgentAnalysis = useCallback(
    async (
      customFocus?: string,
      overrideImage?: { dataUrl: string; mimeType: string }
    ) => {
      analyzeAbortRef.current?.abort();
      const controller = new AbortController();
      analyzeAbortRef.current = controller;

      setIsAnalyzing(true);
      setAnalysisError(null);
      setAgentSteps((prev) =>
        prev.map((step) => ({ ...step, status: 'running' as const }))
      );

      const startedAt = performance.now();

      try {
        const imgData = overrideImage?.dataUrl ?? customImageDataUrl;
        const imgMime = overrideImage?.mimeType ?? customImageMime;

        const resp = await fetch('/api/agents/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            scenarioName: baseScenario.name,
            disasterType: baseScenario.disasterType,
            telemetry,
            nodes: baseScenario.nodes,
            edges,
            imageBase64: imgData ?? undefined,
            mimeType: imgData ? imgMime : undefined,
            scenarioImagePath: imgData ? undefined : baseScenario.uavImage,
            customPrompt: customFocus,
          }),
        });

        const payload = await readJsonSafely<ApiAnalyzeResponse>(resp);
        if (!resp.ok) {
          throw new Error(payload?.error || `Server error (${resp.status})`);
        }
        if (controller.signal.aborted) return;

        const elapsed = Math.round(performance.now() - startedAt);
        const nowIso = new Date().toISOString();

        if (Array.isArray(payload.detections) && payload.detections.length > 0) {
          const mappedDetections: RawDetection[] = payload.detections.map((d, idx) => {
            const matchedBaseline = baseScenario.baselineDetections[idx];
            const objClass: ObjectClass = VALID_OBJECT_CLASSES.includes(
              d.objectClass as ObjectClass
            )
              ? (d.objectClass as ObjectClass)
              : 'Damaged Building';
            const severity: DamageSeverity = VALID_SEVERITIES.includes(
              d.damageLevel as DamageSeverity
            )
              ? (d.damageLevel as DamageSeverity)
              : 'Moderate';
            return {
              id: `AI-DET-${String(idx + 1).padStart(2, '0')}`,
              objectClass: objClass,
              damageLevel: severity,
              confidence: Math.min(0.99, Math.max(0.5, Number(d.confidence) || 0.85)),
              bboxNorm: {
                ymin: Math.min(0.95, Math.max(0, Number(d.bboxNorm?.ymin) || 0.2)),
                xmin: Math.min(0.95, Math.max(0, Number(d.bboxNorm?.xmin) || 0.2)),
                ymax: Math.min(1, Math.max(0.05, Number(d.bboxNorm?.ymax) || 0.4)),
                xmax: Math.min(1, Math.max(0.05, Number(d.bboxNorm?.xmax) || 0.4)),
              },
              groundTruthLat: matchedBaseline?.groundTruthLat,
              groundTruthLon: matchedBaseline?.groundTruthLon,
              timestampUtc: nowIso,
              sensorSource: imgData ? 'Uploaded Photo + AI Vision' : 'Drone + AI Vision',
              notes: String(d.notes || 'Spotted automatically by AI Image Spotter.'),
            };
          });
          setRawDetections(mappedDetections);
        }

        if (Array.isArray(payload.agentSteps) && payload.agentSteps.length > 0) {
          setAgentSteps(
            payload.agentSteps.map((s, idx) => {
              const stageId: AgentStageId = VALID_STAGE_IDS.includes(
                s.id as AgentStageId
              )
                ? (s.id as AgentStageId)
                : VALID_STAGE_IDS[idx] ?? 'vision';
              return {
                id: stageId,
                agentName: String(s.agentName || `Agent 0${idx + 1}`),
                roleSummary: String(s.roleSummary || ''),
                status: 'completed',
                durationMs: Math.round(
                  elapsed / Math.max(1, payload.agentSteps?.length ?? 1)
                ),
                confidencePct: Math.min(
                  99,
                  Math.max(60, Math.round(Number(s.confidencePct) || 92))
                ),
                findings: Array.isArray(s.findings) ? s.findings.map(String) : [],
              };
            })
          );
        }

        if (Array.isArray(payload.prioritySectors) && payload.prioritySectors.length > 0) {
          const fallbackNode =
            baseScenario.nodes.find((n) => n.kind === 'sector') ||
            baseScenario.nodes[0];
          setPrioritySectors(
            payload.prioritySectors.map((sec, idx) => ({
              id: `AI-SEC-${idx + 1}`,
              name: String(sec.name || `Priority Area ${idx + 1}`),
              lat: fallbackNode?.lat ?? telemetry.gnssLat,
              lon: fallbackNode?.lon ?? telemetry.gnssLon,
              urgencyScore: Math.min(
                100,
                Math.max(10, Math.round(Number(sec.urgencyScore) || 85))
              ),
              severity: VALID_SEVERITIES.includes(sec.severity as DamageSeverity)
                ? (sec.severity as DamageSeverity)
                : 'Severe',
              estimatedAffectedPeople: Math.max(
                1,
                Number(sec.estimatedAffectedPeople) || 12
              ),
              accessCondition: String(sec.accessCondition || 'Checked on road map'),
              rationale: String(sec.rationale || ''),
              primaryHazards: Array.isArray(sec.primaryHazards)
                ? sec.primaryHazards.map(String)
                : [],
            }))
          );
        }

        if (
          Array.isArray(payload.resourceRecommendations) &&
          payload.resourceRecommendations.length > 0
        ) {
          const sectorNode =
            baseScenario.nodes.find((n) => n.kind === 'sector') || baseScenario.nodes[0];
          setDeployments(
            payload.resourceRecommendations.map((rec, idx) => {
              const originNode =
                baseScenario.nodes.find((n) => n.id === rec.originNodeId) ||
                baseScenario.nodes.find((n) => n.kind !== 'intersection') ||
                baseScenario.nodes[0];
              const route = findAccessibleRoute(
                baseScenario.nodes,
                edges,
                originNode.id,
                sectorNode.id,
                true
              );
              const mode =
                rec.transportMode === 'Water' || rec.transportMode === 'Air'
                  ? rec.transportMode
                  : 'Road';
              const resourceType =
                rec.resourceType && VALID_RESOURCE_TYPES.has(rec.resourceType)
                  ? rec.resourceType
                  : 'Mobile Trauma Unit';
              return {
                id: `AI-DEP-${idx + 1}`,
                unitName: String(rec.unitName || `Rescue Team ${idx + 1}`),
                resourceType,
                originNodeId: originNode.id,
                originName: originNode.name,
                targetSectorId: sectorNode.id,
                targetSectorName: String(rec.targetSectorName || sectorNode.name),
                transportMode: mode,
                routeNodeIds: route.reachable
                  ? route.pathNodeIds
                  : [originNode.id, sectorNode.id],
                routeDistanceM: route.reachable ? route.totalDistanceM : 450,
                etaMinutes: Math.max(2, Number(rec.etaMinutes) || 8),
                rationale: String(rec.rationale || ''),
              };
            })
          );
        }

        if (payload.executiveBrief) {
          setExecutiveBrief(String(payload.executiveBrief));
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        const message = err instanceof Error ? err.message : 'AI assessment failed.';
        setAnalysisError(message);
        setAgentSteps((prev) =>
          prev.map((step) => ({ ...step, status: 'completed' as const }))
        );
      } finally {
        if (analyzeAbortRef.current === controller) {
          analyzeAbortRef.current = null;
          setIsAnalyzing(false);
        }
      }
    },
    [baseScenario, customImageDataUrl, customImageMime, edges, telemetry]
  );

  const handleAskAgents = useCallback(
    async (question: string): Promise<string> => {
      const resp = await fetch('/api/agents/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          contextSummary: {
            scenario: baseScenario.name,
            disasterType: baseScenario.disasterType,
            georefMetrics,
            telemetry,
            detections: georefDetections.map((d) => ({
              id: d.id,
              class: d.objectClass,
              damage: d.damageLevel,
              lat: Number(d.estimatedLat.toFixed(6)),
              lon: Number(d.estimatedLon.toFixed(6)),
              errorM: d.positionalErrorM,
              nearestFacility: `${d.nearestFacilityName} (${d.nearestFacilityDistM}m)`,
            })),
            roadSegments: edges.map((e) => ({
              id: e.id,
              name: e.name,
              status: e.status,
              lengthM: e.lengthM,
            })),
            deployments,
          },
        }),
      });
      const data = await readJsonSafely<ApiQueryResponse>(resp);
      if (!resp.ok) {
        throw new Error(data?.error || 'Could not reach AI advisor.');
      }
      return data.answer || 'No response generated.';
    },
    [baseScenario, deployments, edges, georefDetections, georefMetrics, telemetry]
  );

  const handleUploadCustomImage = useCallback(
    (dataUrl: string, mimeType: string) => {
      setCustomImageDataUrl(dataUrl);
      setCustomImageMime(mimeType);
      runLiveAgentAnalysis(
        'Inspect uploaded disaster image for people, vehicles, damaged buildings, and blocked roads.',
        { dataUrl, mimeType }
      );
    },
    [runLiveAgentAnalysis]
  );

  return (
    <APIProvider
      apiKey={GOOGLE_MAPS_API_KEY}
      libraries={['marker', 'maps', 'geometry']}
      language="en"
      region="IN"
    >
      <div className="min-h-screen bg-[#F4F7FB] text-slate-900 flex flex-col">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:bg-blue-700 focus:text-white focus:px-4 focus:py-2 focus:rounded-lg focus:text-sm focus:font-semibold focus:shadow-lg"
        >
          Skip to main content
        </a>

        {mapsQuotaExceeded && (
          <div
            role="alert"
            className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm"
          >
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        {/* Clean 3-Zone Top Navigation Bar */}
        <header className="border-b border-slate-200 bg-white px-6 py-3.5 flex items-center justify-between gap-8">
          <h1 className="text-xl font-bold tracking-tight text-blue-700 whitespace-nowrap shrink-0">
            <a
              href="#main-content"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('map');
              }}
              className="hover:text-blue-800 rounded"
            >
              resQnow
            </a>
          </h1>

          <nav
            aria-label="Primary workspace navigation"
            role="tablist"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {WORKSPACE_TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={activeTab === item.id}
                aria-controls={`panel-${item.id}`}
                onClick={() => setActiveTab(item.id)}
                className={`py-1.5 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  activeTab === item.id
                    ? 'text-blue-700 border-blue-600 font-semibold'
                    : 'text-slate-600 border-transparent hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              disabled={isAnalyzing}
              aria-busy={isAnalyzing}
              onClick={() => {
                runLiveAgentAnalysis();
                setActiveTab('agents');
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:from-blue-700 hover:to-indigo-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Analyzing Scene...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Analyze with AI</span>
                </>
              )}
            </button>
          </div>
        </header>

        {/* Mobile Navigation Tabs */}
        <nav
          aria-label="Mobile workspace navigation"
          role="tablist"
          className="md:hidden border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto bg-white"
        >
          {WORKSPACE_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activeTab === item.id}
              aria-controls={`panel-${item.id}`}
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                activeTab === item.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-700 bg-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Disaster Scenario Switcher & Plain-Language Summary Strip */}
        <div className="border-b border-slate-200 bg-white/80 px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span id="scenario-switcher-label" className="text-xs font-medium text-slate-600 mr-1">
              Choose Disaster Area:
            </span>
            <div
              role="group"
              aria-labelledby="scenario-switcher-label"
              className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg"
            >
              {DISASTER_SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  aria-pressed={scenarioId === sc.id}
                  onClick={() => handleSwitchScenario(sc.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    scenarioId === sc.id
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sc.id === 'flood-chennai'
                    ? 'Chennai Cyclone Flood (Adyar)'
                    : 'Chennai Building Collapse (Guindy)'}
                </button>
              ))}
            </div>
          </div>

          <div
            aria-live="polite"
            className="flex flex-wrap items-center gap-2 text-xs text-slate-700 tabular-nums"
          >
            <span className="font-medium text-slate-900">{baseScenario.disasterType}</span>
            <span aria-hidden="true">·</span>
            <span>{georefDetections.length} objects spotted</span>
            <span aria-hidden="true">·</span>
            <span
              className={`font-semibold ${
                georefMetrics.meetsIsroTarget ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              GPS Accuracy: {georefMetrics.meanPositionalErrorM.toFixed(1)}m off (
              {georefMetrics.meetsIsroTarget ? 'Meets 10m Goal' : 'Over 10m Limit'})
            </span>
          </div>
        </div>

        {/* Main Content Workspace */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto focus:outline-none"
        >
          <ErrorBoundary>
            {activeTab === 'map' && (
              <div id="panel-map" role="tabpanel" aria-label="Rescue Map">
                <CommandMapView
                  scenario={baseScenario}
                  telemetry={telemetry}
                  detections={georefDetections}
                  georefMetrics={georefMetrics}
                  nodes={baseScenario.nodes}
                  edges={edges}
                  prioritySectors={prioritySectors}
                  deployments={deployments}
                  selectedDetectionId={selectedDetectionId}
                  onSelectDetection={setSelectedDetectionId}
                  onCycleEdgeStatus={handleCycleEdgeStatus}
                />
              </div>
            )}

            {activeTab === 'uav' && (
              <div id="panel-uav" role="tabpanel" aria-label="Drone and Satellite">
                <UavSensorView
                  scenario={baseScenario}
                  telemetry={telemetry}
                  defaultTelemetry={baseScenario.telemetry}
                  detections={georefDetections}
                  georefMetrics={georefMetrics}
                  customImageUrl={customImageDataUrl}
                  selectedDetectionId={selectedDetectionId}
                  onSelectDetection={setSelectedDetectionId}
                  onUpdateTelemetry={setTelemetry}
                  onUploadCustomImage={handleUploadCustomImage}
                />
              </div>
            )}

            {activeTab === 'agents' && (
              <div id="panel-agents" role="tabpanel" aria-label="AI Team Plan">
                <AgentPipelineView
                  agentSteps={agentSteps}
                  executiveBrief={executiveBrief}
                  prioritySectors={prioritySectors}
                  deployments={deployments}
                  detections={georefDetections}
                  georefMetrics={georefMetrics}
                  isAnalyzing={isAnalyzing}
                  analysisError={analysisError}
                  onRunAnalysis={(focus) => runLiveAgentAnalysis(focus)}
                  onAskAgents={handleAskAgents}
                />
              </div>
            )}

            {activeTab === 'ledger' && (
              <div id="panel-ledger" role="tabpanel" aria-label="Saved Records">
                <DetectionLedgerView
                  scenarioName={baseScenario.name}
                  detections={georefDetections}
                  georefMetrics={georefMetrics}
                  selectedDetectionId={selectedDetectionId}
                  onSelectDetection={(id) => {
                    setSelectedDetectionId(id);
                    setActiveTab('map');
                  }}
                />
              </div>
            )}
          </ErrorBoundary>
        </main>
      </div>
    </APIProvider>
  );
}
