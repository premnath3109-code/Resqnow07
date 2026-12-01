import React, { useCallback, useMemo, useState } from 'react';
import {
  Crosshair,
  Layers,
  MapPin,
  Navigation,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import { findAccessibleRoute } from '../lib/georef';
import { GoogleDisasterMap, type GoogleMapTypeId } from './GoogleDisasterMap';
import type {
  CameraTelemetry,
  GeorefMetrics,
  GeoreferencedDetection,
  MapNode,
  PrioritySector,
  ResourceDeployment,
  RoadEdge,
  RoadStatus,
  ScenarioDefinition,
} from '../types/disaster';

interface CommandMapViewProps {
  scenario: ScenarioDefinition;
  telemetry: CameraTelemetry;
  detections: GeoreferencedDetection[];
  georefMetrics: GeorefMetrics;
  nodes: MapNode[];
  edges: RoadEdge[];
  prioritySectors: PrioritySector[];
  deployments: ResourceDeployment[];
  selectedDetectionId: string | null;
  onSelectDetection: (id: string | null) => void;
  onCycleEdgeStatus: (edgeId: string) => void;
}

const ROAD_LABELS: Record<RoadStatus, { label: string; colorClass: string }> = {
  open: { label: 'Safe & Open', colorClass: 'text-emerald-700' },
  degraded: { label: 'Muddy / 4x4 Only', colorClass: 'text-amber-700' },
  submerged: { label: 'Flooded Water', colorClass: 'text-sky-700' },
  blocked: { label: 'Blocked Road', colorClass: 'text-rose-700' },
};

export const CommandMapView: React.FC<CommandMapViewProps> = ({
  scenario,
  telemetry,
  detections,
  georefMetrics,
  nodes,
  edges,
  prioritySectors,
  deployments,
  selectedDetectionId,
  onSelectDetection,
  onCycleEdgeStatus,
}) => {
  const [mapTypeId, setMapTypeId] = useState<GoogleMapTypeId>('hybrid');
  const [overlayBlendPct, setOverlayBlendPct] = useState<number>(0);
  const [showFootprint, setShowFootprint] = useState<boolean>(true);
  const [showRoadGraph, setShowRoadGraph] = useState<boolean>(true);
  const [showErrorVectors, setShowErrorVectors] = useState<boolean>(true);
  const [showRoutes, setShowRoutes] = useState<boolean>(true);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [lastUpdatedEdgeId, setLastUpdatedEdgeId] = useState<string | null>(null);
  const [selectedSectorId, setSelectedSectorId] = useState<string | null>(null);

  const liveRoutes = useMemo(() => {
    return deployments.map((dep) => {
      if (dep.transportMode === 'Air' || dep.transportMode === 'Water') {
        const start = nodes.find((n) => n.id === dep.originNodeId);
        const end =
          nodes.find((n) => n.kind === 'sector') ||
          nodes.find((n) => n.id === dep.routeNodeIds[dep.routeNodeIds.length - 1]);
        return {
          deployment: dep,
          reachable: true,
          pathNodeIds: start && end ? [start.id, end.id] : dep.routeNodeIds,
          totalDistanceM: dep.routeDistanceM,
          usesDegradedRoad: false,
        };
      }
      const targetId = dep.routeNodeIds[dep.routeNodeIds.length - 1];
      const res = findAccessibleRoute(nodes, edges, dep.originNodeId, targetId, true);
      return {
        deployment: dep,
        ...res,
      };
    });
  }, [deployments, nodes, edges]);

  const selectedDetection = useMemo(
    () => detections.find((d) => d.id === selectedDetectionId) || null,
    [detections, selectedDetectionId]
  );

  const lastUpdatedEdge = useMemo(
    () => edges.find((e) => e.id === lastUpdatedEdgeId) || null,
    [edges, lastUpdatedEdgeId]
  );

  const selectedSector = useMemo(
    () => prioritySectors.find((s) => s.id === selectedSectorId) || prioritySectors[0] || null,
    [prioritySectors, selectedSectorId]
  );

  const handleEdgeClick = useCallback(
    (edgeId: string) => {
      setLastUpdatedEdgeId(edgeId);
      onCycleEdgeStatus(edgeId);
    },
    [onCycleEdgeStatus]
  );

  return (
    <div className="flex flex-col lg:flex-row gap-4 min-h-[680px]">
      {/* Left Rail: Accuracy Gauge, Google Map Layers, Urgent Areas */}
      <aside
        aria-label="GPS accuracy, map layers, and urgent areas"
        className="w-full lg:w-[325px] shrink-0 bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-5"
      >
        <div>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-semibold tracking-wide uppercase text-slate-600">
              GPS Pinpoint Accuracy
            </h2>
            <span
              className={`text-xs font-semibold ${
                georefMetrics.meetsIsroTarget ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {georefMetrics.meetsIsroTarget ? '● Within 10m Goal' : '▲ Needs Adjustment'}
            </span>
          </div>

          <div className="bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200/80 rounded-lg p-3.5">
            <div className="flex items-baseline justify-between">
              <div>
                <div className="text-xs text-slate-600">Average Pin Error</div>
                <div className="text-2xl font-mono font-bold tabular-nums text-blue-900 mt-0.5">
                  {georefMetrics.meanPositionalErrorM.toFixed(1)}
                  <span className="text-xs font-sans font-normal text-slate-600 ml-1">meters</span>
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-600">Safety Goal</div>
                <div className="text-sm font-mono font-semibold tabular-nums text-emerald-700 mt-1">
                  Under 10.0 m
                </div>
              </div>
            </div>

            <div
              role="progressbar"
              aria-label="Average GPS pin error in meters"
              aria-valuemin={0}
              aria-valuemax={15}
              aria-valuenow={Number(georefMetrics.meanPositionalErrorM.toFixed(1))}
              aria-valuetext={`${georefMetrics.meanPositionalErrorM.toFixed(1)} meters off target`}
              className="mt-3 h-2 w-full bg-white rounded-full overflow-hidden border border-blue-100"
            >
              <div
                className={`h-full transition-all duration-200 rounded-full ${
                  georefMetrics.meetsIsroTarget
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                    : 'bg-rose-500'
                }`}
                style={{
                  width: `${Math.min(100, (georefMetrics.meanPositionalErrorM / 15) * 100)}%`,
                }}
              />
            </div>

            <p className="mt-2.5 text-[11px] text-slate-600 leading-relaxed">
              Shows how close drone AI pins match real ground coordinates ({georefMetrics.within10mCount} of {georefMetrics.totalEvaluated} pins pass).
            </p>
          </div>
        </div>

        {/* Google Maps Style & Layer Controls */}
        <div className="border-t border-slate-200 pt-4">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-6 h-6 rounded-md bg-sky-100 text-sky-700 flex items-center justify-center" aria-hidden="true">
              <Layers className="w-3.5 h-3.5" />
            </div>
            <h2 className="text-xs font-semibold tracking-wide uppercase text-slate-600">
              Google Maps View
            </h2>
          </div>

          <div
            role="group"
            aria-label="Google Maps display style"
            className="grid grid-cols-4 gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg mb-3"
          >
            {(
              [
                { id: 'hybrid', label: 'Hybrid' },
                { id: 'satellite', label: 'Satellite' },
                { id: 'roadmap', label: 'Streets' },
                { id: 'terrain', label: 'Terrain' },
              ] as Array<{ id: GoogleMapTypeId; label: string }>
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                aria-pressed={mapTypeId === mode.id}
                onClick={() => setMapTypeId(mode.id)}
                className={`px-1.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mapTypeId === mode.id
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <div className="mb-3">
            <div className="flex items-center justify-between text-xs text-slate-600 mb-1.5">
              <label htmlFor="overlay-blend-slider">Disaster Photo Overlay</label>
              <span className="font-mono font-semibold tabular-nums text-blue-700">
                {overlayBlendPct}%
              </span>
            </div>
            <input
              id="overlay-blend-slider"
              type="range"
              min={0}
              max={90}
              value={overlayBlendPct}
              aria-valuetext={`${overlayBlendPct}% overlay opacity`}
              onChange={(e) => setOverlayBlendPct(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div className="space-y-2 text-xs">
            {[
              { label: 'Show Drone Camera Area', checked: showFootprint, toggle: setShowFootprint },
              { label: 'Show Road Conditions', checked: showRoadGraph, toggle: setShowRoadGraph },
              { label: 'Show GPS Accuracy Lines', checked: showErrorVectors, toggle: setShowErrorVectors },
              { label: 'Show Rescue Team Routes', checked: showRoutes, toggle: setShowRoutes },
            ].map((item) => (
              <label
                key={item.label}
                className="flex items-center justify-between py-1 text-slate-700 cursor-pointer hover:text-slate-950"
              >
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(e) => item.toggle(e.target.checked)}
                  className="accent-blue-600 w-4 h-4 rounded cursor-pointer"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Urgent Areas List */}
        <div className="border-t border-slate-200 pt-4 flex-1">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-6 h-6 rounded-md bg-rose-100 text-rose-700 flex items-center justify-center" aria-hidden="true">
              <ShieldAlert className="w-3.5 h-3.5" />
            </div>
            <h2 className="text-xs font-semibold tracking-wide uppercase text-slate-600">
              Where Help Is Needed First
            </h2>
          </div>

          <div className="space-y-2">
            {prioritySectors.map((sec, idx) => {
              const isSelected = selectedSector?.id === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedSectorId(sec.id);
                    onSelectDetection(null);
                    setLastUpdatedEdgeId(null);
                  }}
                  className={`w-full text-left p-3 rounded-lg border transition-colors ${
                    isSelected
                      ? 'bg-rose-50/70 border-rose-300'
                      : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      #{idx + 1} {sec.name}
                    </span>
                    <span className="text-xs font-mono font-semibold tabular-nums text-rose-700 shrink-0">
                      Urgency {sec.urgencyScore}/100
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1 flex items-center gap-1.5">
                    <span
                      className={`font-semibold ${
                        sec.severity === 'Critical'
                          ? 'text-rose-700'
                          : sec.severity === 'Severe'
                          ? 'text-amber-700'
                          : 'text-blue-700'
                      }`}
                    >
                      {sec.severity} Risk
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">~{sec.estimatedAffectedPeople} people</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Center Live Google Map Stage */}
      <section
        aria-label="Live Google Maps disaster view and legend"
        className="flex-1 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
      >
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/80">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <h2 className="font-semibold text-slate-900">Live Google Maps View</h2>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className="text-slate-600">
              Click any pin for AI details or tap any coloured road line to test road blockages
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-700">
            <Crosshair className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
            {cursorCoords ? (
              <span>
                {cursorCoords.lat.toFixed(5)}° N, {cursorCoords.lng.toFixed(5)}° E
              </span>
            ) : (
              <span>
                {telemetry.gnssLat.toFixed(5)}° N, {telemetry.gnssLon.toFixed(5)}° E
              </span>
            )}
          </div>
        </div>

        <div className="flex-1 relative">
          <GoogleDisasterMap
            scenario={scenario}
            telemetry={telemetry}
            detections={detections}
            nodes={nodes}
            edges={edges}
            liveRoutes={liveRoutes}
            mapTypeId={mapTypeId}
            overlayBlendPct={overlayBlendPct}
            showFootprint={showFootprint}
            showRoadGraph={showRoadGraph}
            showErrorVectors={showErrorVectors}
            showRoutes={showRoutes}
            selectedDetectionId={selectedDetectionId}
            onSelectDetection={onSelectDetection}
            onCycleEdgeStatus={handleEdgeClick}
            onHoverCoords={setCursorCoords}
          />
        </div>

        {/* Clean Bottom Map Key */}
        <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700">
          <div className="flex flex-wrap items-center gap-4 font-medium">
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="w-3.5 h-1 bg-emerald-500 rounded inline-block" /> Safe Road
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="w-3.5 h-1 bg-amber-500 rounded inline-block" /> Muddy (4x4)
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="w-3.5 h-1 bg-rose-500 rounded inline-block" /> Blocked
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="w-3.5 h-1 bg-sky-500 rounded inline-block" /> Flooded
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="w-3.5 h-1 bg-yellow-400 rounded inline-block" /> Rescue Route
            </span>
          </div>
          <span className="text-[11px] text-slate-600">
            Pins: H = Hospital · R = Rescue Base · P = Helipad · S = Shelter
          </span>
        </div>

        {/* Keyboard-Accessible Road Blockage Controls */}
        <details className="border-t border-slate-200 bg-white px-4 py-2 text-xs">
          <summary className="cursor-pointer font-semibold text-slate-700 hover:text-blue-700 py-1 select-none">
            Road Condition Controls ({edges.length} segments — cycle status with keyboard or click)
          </summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 pb-1">
            {edges.map((edge) => {
              const info = ROAD_LABELS[edge.status];
              return (
                <button
                  key={edge.id}
                  type="button"
                  onClick={() => handleEdgeClick(edge.id)}
                  aria-label={`Cycle ${edge.name} road condition, currently ${info.label}`}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-left transition-colors"
                >
                  <span className="font-medium text-slate-800 truncate">{edge.name}</span>
                  <span className={`font-semibold shrink-0 ${info.colorClass}`}>{info.label}</span>
                </button>
              );
            })}
          </div>
        </details>
      </section>

      {/* Right Rail: Plain-English Details & Rescue Dispatch */}
      <aside
        aria-label="Selected area or pin details and rescue teams"
        className="w-full lg:w-[325px] shrink-0 bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-4"
      >
        <div aria-live="polite">
        {selectedDetection ? (
          <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-3.5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-mono font-semibold text-blue-700">
                {selectedDetection.id}
              </span>
              <button
                type="button"
                onClick={() => onSelectDetection(null)}
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Show Overview
              </button>
            </div>
            <h3 className="text-base font-bold text-slate-900">
              {selectedDetection.objectClass}
            </h3>
            <p className="text-xs text-slate-700 mt-1 leading-relaxed">
              {selectedDetection.notes}
            </p>

            <div className="mt-3 space-y-2 text-xs border-t border-blue-200/80 pt-3 tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-600">Condition</span>
                <span className="font-semibold text-slate-900">{selectedDetection.damageLevel}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">AI Certainty</span>
                <span className="font-mono font-semibold text-slate-900">
                  {(selectedDetection.confidence * 100).toFixed(0)}%
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">GPS Location</span>
                <span className="font-mono text-slate-900">
                  {selectedDetection.estimatedLat.toFixed(5)}°, {selectedDetection.estimatedLon.toFixed(5)}°
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Pin Accuracy</span>
                <span
                  className={`font-mono font-semibold ${
                    selectedDetection.positionalErrorM <= 10 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {selectedDetection.positionalErrorM.toFixed(1)} m off
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Closest Help</span>
                <span className="text-slate-900 font-medium text-right">
                  {selectedDetection.nearestFacilityName} ({selectedDetection.nearestFacilityDistM}m)
                </span>
              </div>
            </div>
          </div>
        ) : lastUpdatedEdge ? (
          <div className="bg-amber-50/80 border border-amber-200 rounded-lg p-3.5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-mono font-semibold text-amber-800">
                Road Update
              </span>
              <button
                type="button"
                onClick={() => setLastUpdatedEdgeId(null)}
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Done
              </button>
            </div>
            <h3 className="text-base font-bold text-slate-900">{lastUpdatedEdge.name}</h3>
            <p className="text-xs text-slate-700 mt-1 leading-relaxed">
              Road changed to{' '}
              <strong className={ROAD_LABELS[lastUpdatedEdge.status].colorClass}>
                {ROAD_LABELS[lastUpdatedEdge.status].label}
              </strong>
              . Rescue routes below recalculated automatically!
            </p>
            <div className="mt-3 space-y-1.5 text-xs border-t border-amber-200 pt-2.5 tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-600">Road Length</span>
                <span className="font-mono font-semibold text-slate-900">{lastUpdatedEdge.lengthM} m</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Condition</span>
                <span className="font-medium text-slate-900">{lastUpdatedEdge.surface}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
            <div className="flex items-center gap-2 mb-1.5">
              <MapPin className="w-4 h-4 text-rose-600" />
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Area Focus
              </h2>
            </div>
            {selectedSector && (
              <>
                <h3 className="text-sm font-bold text-slate-900">{selectedSector.name}</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {selectedSector.rationale}
                </p>
                <div className="mt-2.5 text-xs text-slate-800 bg-white border border-slate-200 rounded p-2.5">
                  <span className="text-[11px] font-semibold text-slate-600 block mb-0.5">
                    How Teams Can Reach It
                  </span>
                  {selectedSector.accessCondition}
                </div>
              </>
            )}
          </div>
        )}
        </div>

        {/* Active Rescue Dispatches */}
        <div className="border-t border-slate-200 pt-4 flex-1">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-6 h-6 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center" aria-hidden="true">
              <Navigation className="w-3.5 h-3.5" />
            </div>
            <h2 className="text-xs font-semibold tracking-wide uppercase text-slate-600">
              Recommended Rescue Teams
            </h2>
          </div>

          <div className="space-y-2.5">
            {liveRoutes.map((r) => (
              <div
                key={r.deployment.id}
                className="bg-slate-50 border border-slate-200 rounded-lg p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Truck className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {r.deployment.unitName}
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-indigo-700 shrink-0">
                    By {r.deployment.transportMode}
                  </span>
                </div>

                <div className="mt-1 text-[11px] text-slate-600">
                  From {r.deployment.originName} → {r.deployment.targetSectorName}
                </div>

                <div className="mt-2 pt-2 border-t border-slate-200 flex items-center justify-between text-[11px] font-mono tabular-nums">
                  {r.reachable ? (
                    <>
                      <span
                        className={
                          r.usesDegradedRoad
                            ? 'text-amber-700 font-semibold'
                            : 'text-emerald-700 font-semibold'
                        }
                      >
                        {r.usesDegradedRoad ? '● Passable (4x4)' : '● Road Clear'}
                      </span>
                      <span className="text-slate-700 font-semibold">
                        {r.totalDistanceM}m · {r.deployment.etaMinutes} min
                      </span>
                    </>
                  ) : (
                    <span className="text-rose-700 font-semibold">
                      ✖ Blocked — Use Boat or Heli
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
};
