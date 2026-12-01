/// <reference types="google.maps" />
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiIsLoaded,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
  APILoadingStatus,
} from '@vis.gl/react-google-maps';
import { computeCameraGroundFootprint } from '../lib/georef';
import type {
  CameraTelemetry,
  GeoreferencedDetection,
  MapNode,
  ResourceDeployment,
  RoadEdge,
  RoadStatus,
  ScenarioDefinition,
} from '../types/disaster';

export type GoogleMapTypeId = 'hybrid' | 'satellite' | 'roadmap' | 'terrain';

interface LiveRouteItem {
  deployment: ResourceDeployment;
  reachable: boolean;
  pathNodeIds: string[];
  totalDistanceM: number;
  usesDegradedRoad: boolean;
}

interface GoogleDisasterMapProps {
  scenario: ScenarioDefinition;
  telemetry: CameraTelemetry;
  detections: GeoreferencedDetection[];
  nodes: MapNode[];
  edges: RoadEdge[];
  liveRoutes: LiveRouteItem[];
  mapTypeId: GoogleMapTypeId;
  overlayBlendPct: number;
  showFootprint: boolean;
  showRoadGraph: boolean;
  showErrorVectors: boolean;
  showRoutes: boolean;
  selectedDetectionId: string | null;
  onSelectDetection: (id: string | null) => void;
  onCycleEdgeStatus: (edgeId: string) => void;
  onHoverCoords: (coords: { lat: number; lng: number } | null) => void;
}

const ROAD_COLORS: Record<RoadStatus, { stroke: string; dashed: boolean }> = {
  open: { stroke: '#10B981', dashed: false },
  degraded: { stroke: '#F59E0B', dashed: true },
  submerged: { stroke: '#0EA5E9', dashed: true },
  blocked: { stroke: '#EF4444', dashed: true },
};

const NODE_PIN_STYLE: Record<
  MapNode['kind'],
  { bg: string; border: string; glyph: string; label: string }
> = {
  hospital: { bg: '#10B981', border: '#047857', glyph: 'H', label: 'Hospital' },
  ndrf_depot: { bg: '#2563EB', border: '#1D4ED8', glyph: 'R', label: 'Rescue Base' },
  helipad: { bg: '#7C3AED', border: '#5B21B6', glyph: 'P', label: 'Helipad' },
  relief_camp: { bg: '#D97706', border: '#B45309', glyph: 'S', label: 'Shelter' },
  sector: { bg: '#E11D48', border: '#9F1239', glyph: '!', label: 'Danger Zone' },
  intersection: { bg: '#475569', border: '#334155', glyph: '•', label: 'Junction' },
};

function DetectionMarkerWithInfo({
  det,
  isSelected,
  onSelect,
}: {
  det: GeoreferencedDetection;
  isSelected: boolean;
  onSelect: (id: string) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  const color =
    det.damageLevel === 'Critical'
      ? '#E11D48'
      : det.damageLevel === 'Severe'
      ? '#D97706'
      : det.damageLevel === 'Intact'
      ? '#059669'
      : '#0284C7';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: det.estimatedLat, lng: det.estimatedLon }}
        title={`${det.objectClass} (${det.damageLevel})`}
        zIndex={isSelected ? 1000 : 500}
        onClick={() => onSelect(det.id)}
      >
        <div
          className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-semibold shadow-md transition-transform ${
            isSelected
              ? 'scale-110 ring-2 ring-white bg-slate-900 text-white border-white'
              : 'bg-white text-slate-900 border-slate-300 hover:scale-105'
          }`}
        >
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: color }}
          />
          <span className="whitespace-nowrap">{det.objectClass}</span>
        </div>
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow
          anchor={marker}
          pixelOffset={[0, -6]}
          onCloseClick={() => onSelect('')}
        >
          <div className="p-1 max-w-[230px] text-slate-900">
            <div className="text-xs font-bold text-slate-900">{det.objectClass}</div>
            <div className="text-[11px] text-slate-600 mt-0.5">{det.notes}</div>
            <div className="mt-1.5 pt-1.5 border-t border-slate-200 text-[11px] font-mono text-slate-700 space-y-0.5">
              <div>
                Condition: <strong>{det.damageLevel}</strong> · {(det.confidence * 100).toFixed(0)}% sure
              </div>
              <div>
                GPS Error: <strong>{det.positionalErrorM.toFixed(1)} m</strong>
              </div>
              <div>Closest Help: {det.nearestFacilityName}</div>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function VectorAndOverlayManager({
  scenario,
  telemetry,
  detections,
  nodes,
  edges,
  liveRoutes,
  overlayBlendPct,
  showFootprint,
  showRoadGraph,
  showErrorVectors,
  showRoutes,
  onCycleEdgeStatus,
  onHoverCoords,
}: {
  scenario: ScenarioDefinition;
  telemetry: CameraTelemetry;
  detections: GeoreferencedDetection[];
  nodes: MapNode[];
  edges: RoadEdge[];
  liveRoutes: LiveRouteItem[];
  overlayBlendPct: number;
  showFootprint: boolean;
  showRoadGraph: boolean;
  showErrorVectors: boolean;
  showRoutes: boolean;
  onCycleEdgeStatus: (edgeId: string) => void;
  onHoverCoords: (coords: { lat: number; lng: number } | null) => void;
}) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  const nodeById = useMemo(() => {
    const record: Record<string, MapNode> = {};
    for (const n of nodes) record[n.id] = n;
    return record;
  }, [nodes]);

  // Re-center Google Map smoothly whenever the user switches disaster scenarios
  useEffect(() => {
    if (!map) return;
    const centerLat = (scenario.bounds.minLat + scenario.bounds.maxLat) / 2;
    const centerLng = (scenario.bounds.minLon + scenario.bounds.maxLon) / 2;
    map.panTo({ lat: centerLat, lng: centerLng });
    map.setZoom(16);
  }, [map, scenario.id, scenario.bounds]);

  // Live pointer coordinate tracking throttled to animation frames
  useEffect(() => {
    if (!map) return;
    let rafId: number | null = null;
    let pendingCoords: { lat: number; lng: number } | null = null;

    const moveListener = map.addListener(
      'mousemove',
      (e: google.maps.MapMouseEvent) => {
        if (!e.latLng) return;
        pendingCoords = { lat: e.latLng.lat(), lng: e.latLng.lng() };
        if (rafId === null) {
          rafId = window.requestAnimationFrame(() => {
            rafId = null;
            if (pendingCoords) onHoverCoords(pendingCoords);
          });
        }
      }
    );
    const outListener = map.addListener('mouseout', () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      pendingCoords = null;
      onHoverCoords(null);
    });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      moveListener.remove();
      outListener.remove();
    };
  }, [map, onHoverCoords]);

  // Optional Post-Disaster Satellite GroundOverlay on top of Google Maps
  useEffect(() => {
    if (!map || !mapsLib || overlayBlendPct <= 0) return;
    const bounds = {
      north: scenario.bounds.maxLat,
      south: scenario.bounds.minLat,
      east: scenario.bounds.maxLon,
      west: scenario.bounds.minLon,
    };
    const overlay = new mapsLib.GroundOverlay(scenario.postSatelliteImage, bounds, {
      opacity: overlayBlendPct / 100,
      clickable: false,
    });
    overlay.setMap(map);
    return () => {
      overlay.setMap(null);
    };
  }, [map, mapsLib, scenario.postSatelliteImage, scenario.bounds, overlayBlendPct]);

  // Drone Ground Camera Footprint Polygon
  useEffect(() => {
    if (!map || !mapsLib || !showFootprint) return;
    const footprint = computeCameraGroundFootprint(telemetry).map((pt) => ({
      lat: pt.lat,
      lng: pt.lon,
    }));
    const polygon = new mapsLib.Polygon({
      paths: footprint,
      strokeColor: '#0284C7',
      strokeOpacity: 0.9,
      strokeWeight: 2,
      fillColor: '#38BDF8',
      fillOpacity: 0.14,
      clickable: false,
    });
    polygon.setMap(map);
    return () => {
      polygon.setMap(null);
    };
  }, [map, mapsLib, telemetry, showFootprint]);

  // Clickable Road Segments (Polylines)
  useEffect(() => {
    if (!map || !mapsLib || !showRoadGraph) return;

    const polylines: google.maps.Polyline[] = [];
    for (const edge of edges) {
      const from = nodeById[edge.from];
      const to = nodeById[edge.to];
      if (!from || !to) continue;
      const cfg = ROAD_COLORS[edge.status];
      const line = new mapsLib.Polyline({
        path: [
          { lat: from.lat, lng: from.lon },
          { lat: to.lat, lng: to.lon },
        ],
        strokeColor: cfg.stroke,
        strokeOpacity: cfg.dashed ? 0.45 : 0.95,
        strokeWeight: 6,
        clickable: true,
        zIndex: 20,
        icons: cfg.dashed
          ? [
              {
                icon: {
                  path: 'M 0,-1 0,1',
                  strokeOpacity: 1,
                  strokeColor: cfg.stroke,
                  scale: 3.5,
                },
                offset: '0',
                repeat: '14px',
              },
            ]
          : undefined,
      });
      line.addListener('click', () => {
        onCycleEdgeStatus(edge.id);
      });
      line.setMap(map);
      polylines.push(line);
    }

    return () => {
      for (const l of polylines) l.setMap(null);
    };
  }, [map, mapsLib, nodeById, edges, showRoadGraph, onCycleEdgeStatus]);

  // Active Rescue Dispatch Route Polylines
  useEffect(() => {
    if (!map || !mapsLib || !showRoutes) return;

    const lines: google.maps.Polyline[] = [];
    for (const r of liveRoutes) {
      if (!r.reachable || r.pathNodeIds.length < 2) continue;
      const path = r.pathNodeIds
        .map((id) => nodeById[id])
        .filter(Boolean)
        .map((n) => ({ lat: n.lat, lng: n.lon }));
      if (path.length < 2) continue;

      const color =
        r.deployment.transportMode === 'Water'
          ? '#0284C7'
          : r.deployment.transportMode === 'Air'
          ? '#9333EA'
          : '#EAB308';

      const line = new mapsLib.Polyline({
        path,
        strokeColor: color,
        strokeOpacity: 0.95,
        strokeWeight: 5,
        zIndex: 40,
        clickable: false,
        icons: [
          {
            icon: {
              path: 'M 0,-1 0,1',
              strokeOpacity: 1,
              strokeColor: '#FFFFFF',
              scale: 2,
            },
            offset: '0',
            repeat: '24px',
          },
        ],
      });
      line.setMap(map);
      lines.push(line);
    }

    return () => {
      for (const l of lines) l.setMap(null);
    };
  }, [map, mapsLib, nodeById, liveRoutes, showRoutes]);

  // GPS Error Vectors (Estimated Pin -> Surveyed Ground Truth)
  useEffect(() => {
    if (!map || !mapsLib || !showErrorVectors) return;
    const lines: google.maps.Polyline[] = [];
    for (const det of detections) {
      if (det.groundTruthLat === undefined || det.groundTruthLon === undefined) {
        continue;
      }
      const line = new mapsLib.Polyline({
        path: [
          { lat: det.estimatedLat, lng: det.estimatedLon },
          { lat: det.groundTruthLat, lng: det.groundTruthLon },
        ],
        strokeColor: '#FFFFFF',
        strokeOpacity: 0.9,
        strokeWeight: 2,
        zIndex: 35,
        clickable: false,
      });
      line.setMap(map);
      lines.push(line);
    }
    return () => {
      for (const l of lines) l.setMap(null);
    };
  }, [map, mapsLib, detections, showErrorVectors]);

  return null;
}

export const GoogleDisasterMap: React.FC<GoogleDisasterMapProps> = React.memo(function GoogleDisasterMap({
  scenario,
  telemetry,
  detections,
  nodes,
  edges,
  liveRoutes,
  mapTypeId,
  overlayBlendPct,
  showFootprint,
  showRoadGraph,
  showErrorVectors,
  showRoutes,
  selectedDetectionId,
  onSelectDetection,
  onCycleEdgeStatus,
  onHoverCoords,
}) {
  const isLoaded = useApiIsLoaded();
  const status = useApiLoadingStatus();
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const initialCenter = useMemo(
    () => ({
      lat: (scenario.bounds.minLat + scenario.bounds.maxLat) / 2,
      lng: (scenario.bounds.minLon + scenario.bounds.maxLon) / 2,
    }),
    [scenario.bounds]
  );

  const handleSelectDet = useCallback(
    (id: string) => {
      onSelectDetection(id ? id : null);
      if (id) setSelectedNodeId(null);
    },
    [onSelectDetection]
  );

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div
        role="alert"
        className="w-full h-[540px] lg:h-[600px] bg-slate-100 flex flex-col items-center justify-center p-6 text-center"
      >
        <div className="text-sm font-bold text-slate-900">
          Google Maps could not load
        </div>
        <p className="text-xs text-slate-600 mt-1 max-w-md">
          Please verify that your Google Maps API key is active in Secrets and allows Maps JavaScript API requests.
        </p>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label={`Interactive Google Map of ${scenario.name}`}
      className="relative w-full h-[540px] lg:h-[600px] bg-slate-200"
    >
      {!isLoaded && (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 z-10 flex items-center justify-center bg-slate-100/90 text-xs font-medium text-slate-700"
        >
          Loading interactive Google Map...
        </div>
      )}

      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={initialCenter}
        defaultZoom={16}
        mapTypeId={mapTypeId}
        gestureHandling="greedy"
        streetViewControl={true}
        fullscreenControl={true}
        mapTypeControl={false}
        zoomControl={true}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <VectorAndOverlayManager
          scenario={scenario}
          telemetry={telemetry}
          detections={detections}
          nodes={nodes}
          edges={edges}
          liveRoutes={liveRoutes}
          overlayBlendPct={overlayBlendPct}
          showFootprint={showFootprint}
          showRoadGraph={showRoadGraph}
          showErrorVectors={showErrorVectors}
          showRoutes={showRoutes}
          onCycleEdgeStatus={onCycleEdgeStatus}
          onHoverCoords={onHoverCoords}
        />

        {/* Facility & Landmark Markers (Hospitals, Rescue Bases, Helipads, Shelters) */}
        {nodes
          .filter((n) => n.kind !== 'intersection')
          .map((node) => {
            const cfg = NODE_PIN_STYLE[node.kind];
            return (
              <FacilityMarker
                key={node.id}
                node={node}
                cfg={cfg}
                isOpen={selectedNodeId === node.id}
                onOpen={() => {
                  setSelectedNodeId(node.id);
                  onSelectDetection(null);
                }}
                onClose={() => setSelectedNodeId(null)}
              />
            );
          })}

        {/* AI Detected Object Markers */}
        {detections.map((det) => (
          <DetectionMarkerWithInfo
            key={det.id}
            det={det}
            isSelected={selectedDetectionId === det.id}
            onSelect={handleSelectDet}
          />
        ))}
      </GoogleMap>
    </div>
  );
});

function FacilityMarker({
  node,
  cfg,
  isOpen,
  onOpen,
  onClose,
}: {
  node: MapNode;
  cfg: { bg: string; border: string; glyph: string; label: string };
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: node.lat, lng: node.lon }}
        title={`${cfg.label}: ${node.name}`}
        zIndex={300}
        onClick={onOpen}
      >
        <Pin
          background={cfg.bg}
          borderColor={cfg.border}
          glyphColor="#FFFFFF"
          glyphText={cfg.glyph}
        />
      </AdvancedMarker>

      {isOpen && marker && (
        <InfoWindow anchor={marker} pixelOffset={[0, -4]} onCloseClick={onClose}>
          <div className="p-1 max-w-[210px] text-slate-900">
            <div className="text-[11px] font-semibold text-blue-700">{cfg.label}</div>
            <div className="text-xs font-bold mt-0.5">{node.name}</div>
            {node.capacity && (
              <div className="text-[11px] text-slate-600 mt-1">{node.capacity}</div>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
}
