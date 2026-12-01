import type {
  CameraTelemetry,
  GeorefMetrics,
  GeoreferencedDetection,
  MapNode,
  NormalizedBBox,
  RawDetection,
  RoadEdge,
} from '../types/disaster';

const DEG_TO_RAD = Math.PI / 180;
const METERS_PER_DEG_LAT = 111320;

export function haversineDistanceM(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const r = 6371000;
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG_TO_RAD) *
      Math.cos(lat2 * DEG_TO_RAD) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Projects a normalized image coordinate (nx, ny in [0, 1]) onto the ground plane
 * using the pinhole camera intrinsic matrix and 3D Euler orientation (yaw, pitch, roll).
 */
export function projectImagePointToGround(
  nx: number,
  ny: number,
  telemetry: CameraTelemetry
): { lat: number; lon: number; dEastM: number; dNorthM: number } {
  const focal =
    Number.isFinite(telemetry.focalLengthMm) && telemetry.focalLengthMm > 1
      ? telemetry.focalLengthMm
      : 24;
  const xCam = ((nx - 0.5) * telemetry.sensorWidthMm) / focal;
  const yCam = ((0.5 - ny) * telemetry.sensorHeightMm) / focal;
  const zCam = -1;

  // Pitch: forward tilt from nadir (0 = straight down, 45 = oblique forward)
  const p = telemetry.pitchDeg * DEG_TO_RAD;
  const yPitch = yCam * Math.cos(p) - zCam * Math.sin(p);
  const zPitch = yCam * Math.sin(p) + zCam * Math.cos(p);

  // Roll: lateral tilt around forward axis
  const r = telemetry.rollDeg * DEG_TO_RAD;
  const xRoll = xCam * Math.cos(r) - zPitch * Math.sin(r);
  const zRoll = xCam * Math.sin(r) + zPitch * Math.cos(r);
  const yRoll = yPitch;

  // Yaw: clockwise from true North (0 = North, 90 = East)
  const psi = telemetry.yawDeg * DEG_TO_RAD;
  const eastDir = xRoll * Math.cos(psi) + yRoll * Math.sin(psi);
  const northDir = -xRoll * Math.sin(psi) + yRoll * Math.cos(psi);

  // Clamp downward ray component to prevent horizon singularity
  const downComponent = Math.max(0.08, -zRoll);
  const agl = Math.max(10, telemetry.altitudeM - telemetry.groundElevationM);
  const scale = agl / downComponent;

  const dEastM = eastDir * scale;
  const dNorthM = northDir * scale;

  const dLat = dNorthM / METERS_PER_DEG_LAT;
  const cosLat = Math.max(0.1, Math.cos(telemetry.gnssLat * DEG_TO_RAD));
  const dLon = dEastM / (METERS_PER_DEG_LAT * cosLat);

  return {
    lat: telemetry.gnssLat + dLat,
    lon: telemetry.gnssLon + dLon,
    dEastM,
    dNorthM,
  };
}

export function computeCameraGroundFootprint(
  telemetry: CameraTelemetry
): Array<{ lat: number; lon: number }> {
  const corners: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  return corners.map(([nx, ny]) => {
    const pt = projectImagePointToGround(nx, ny, telemetry);
    return { lat: pt.lat, lon: pt.lon };
  });
}

export function bboxNormToPixels(
  bbox: NormalizedBBox,
  widthPx: number,
  heightPx: number
): { x: number; y: number; w: number; h: number } {
  const x = Math.round(bbox.xmin * widthPx);
  const y = Math.round(bbox.ymin * heightPx);
  const w = Math.max(1, Math.round((bbox.xmax - bbox.xmin) * widthPx));
  const h = Math.max(1, Math.round((bbox.ymax - bbox.ymin) * heightPx));
  return { x, y, w, h };
}

export function georeferenceDetections(
  rawDetections: RawDetection[],
  telemetry: CameraTelemetry,
  nodes: MapNode[]
): GeoreferencedDetection[] {
  const criticalFacilities = nodes.filter(
    (n) =>
      n.kind === 'hospital' ||
      n.kind === 'relief_camp' ||
      n.kind === 'helipad' ||
      n.kind === 'ndrf_depot'
  );

  return rawDetections.map((det) => {
    // Use bottom-center of bounding box for ground contact point (minimizes height parallax)
    const cx = (det.bboxNorm.xmin + det.bboxNorm.xmax) / 2;
    const cy = det.bboxNorm.ymin * 0.25 + det.bboxNorm.ymax * 0.75;
    const projected = projectImagePointToGround(cx, cy, telemetry);

    const positionalErrorM =
      det.groundTruthLat !== undefined && det.groundTruthLon !== undefined
        ? haversineDistanceM(
            projected.lat,
            projected.lon,
            det.groundTruthLat,
            det.groundTruthLon
          )
        : estimateTheoreticalErrorM(telemetry, cx, cy);

    let nearestFacilityName = 'Regional Command Base';
    let nearestFacilityDistM = 0;

    if (criticalFacilities.length > 0) {
      let best = criticalFacilities[0];
      let bestDist = haversineDistanceM(
        projected.lat,
        projected.lon,
        best.lat,
        best.lon
      );
      for (let i = 1; i < criticalFacilities.length; i++) {
        const cand = criticalFacilities[i];
        const d = haversineDistanceM(
          projected.lat,
          projected.lon,
          cand.lat,
          cand.lon
        );
        if (d < bestDist) {
          best = cand;
          bestDist = d;
        }
      }
      nearestFacilityName = best.name;
      nearestFacilityDistM = Math.round(bestDist);
    }

    return {
      ...det,
      estimatedLat: projected.lat,
      estimatedLon: projected.lon,
      dEastM: projected.dEastM,
      dNorthM: projected.dNorthM,
      positionalErrorM: Number(positionalErrorM.toFixed(2)),
      bboxPx: bboxNormToPixels(
        det.bboxNorm,
        telemetry.imageWidthPx,
        telemetry.imageHeightPx
      ),
      nearestFacilityName,
      nearestFacilityDistM,
    };
  });
}

function estimateTheoreticalErrorM(
  telemetry: CameraTelemetry,
  nx: number,
  ny: number
): number {
  const agl = Math.max(10, telemetry.altitudeM - telemetry.groundElevationM);
  const offCenter = Math.hypot(nx - 0.5, ny - 0.5);
  const pitchFactor = 1 + (Math.abs(telemetry.pitchDeg) / 45) * 0.65;
  const gsdError = (agl / telemetry.focalLengthMm) * 0.14;
  return Number((1.8 + gsdError * pitchFactor + offCenter * 2.4).toFixed(2));
}

export function evaluateGeorefAccuracy(
  detections: GeoreferencedDetection[]
): GeorefMetrics {
  if (detections.length === 0) {
    return {
      meanPositionalErrorM: 0,
      rmseM: 0,
      maxErrorM: 0,
      minErrorM: 0,
      within10mCount: 0,
      totalEvaluated: 0,
      meetsIsroTarget: true,
    };
  }

  let sum = 0;
  let sumSq = 0;
  let maxErrorM = 0;
  let minErrorM = Infinity;
  let within10mCount = 0;

  for (const d of detections) {
    const e = d.positionalErrorM;
    sum += e;
    sumSq += e * e;
    if (e > maxErrorM) maxErrorM = e;
    if (e < minErrorM) minErrorM = e;
    if (e <= 10.0) within10mCount++;
  }

  const meanPositionalErrorM = Number((sum / detections.length).toFixed(2));
  const rmseM = Number(Math.sqrt(sumSq / detections.length).toFixed(2));

  return {
    meanPositionalErrorM,
    rmseM,
    maxErrorM: Number(maxErrorM.toFixed(2)),
    minErrorM: Number(minErrorM.toFixed(2)),
    within10mCount,
    totalEvaluated: detections.length,
    meetsIsroTarget: meanPositionalErrorM <= 10.0,
  };
}

/**
 * Dijkstra shortest-path router over accessible road segments.
 * Penalizes 'degraded' segments (2.2x cost) and excludes 'blocked' or 'submerged' segments.
 */
export function findAccessibleRoute(
  nodes: MapNode[],
  edges: RoadEdge[],
  startNodeId: string,
  targetNodeId: string,
  allowDegraded = true
): {
  reachable: boolean;
  pathNodeIds: string[];
  pathEdgeIds: string[];
  totalDistanceM: number;
  usesDegradedRoad: boolean;
} {
  const dist = new Map<string, number>();
  const rawDist = new Map<string, number>();
  const prevNode = new Map<string, string | null>();
  const prevEdge = new Map<string, RoadEdge | null>();
  const unvisited = new Set<string>();

  for (const n of nodes) {
    dist.set(n.id, Infinity);
    rawDist.set(n.id, Infinity);
    prevNode.set(n.id, null);
    prevEdge.set(n.id, null);
    unvisited.add(n.id);
  }

  if (!unvisited.has(startNodeId) || !unvisited.has(targetNodeId)) {
    return {
      reachable: false,
      pathNodeIds: [],
      pathEdgeIds: [],
      totalDistanceM: 0,
      usesDegradedRoad: false,
    };
  }

  const adjacency = new Map<string, RoadEdge[]>();
  for (const edge of edges) {
    if (edge.status === 'blocked' || edge.status === 'submerged') continue;
    if (!allowDegraded && edge.status === 'degraded') continue;
    const fromList = adjacency.get(edge.from) || [];
    fromList.push(edge);
    adjacency.set(edge.from, fromList);

    const toList = adjacency.get(edge.to) || [];
    toList.push(edge);
    adjacency.set(edge.to, toList);
  }

  dist.set(startNodeId, 0);
  rawDist.set(startNodeId, 0);

  while (unvisited.size > 0) {
    let u: string | null = null;
    let minVal = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity;
      if (d < minVal) {
        minVal = d;
        u = id;
      }
    }

    if (u === null || minVal === Infinity) break;
    if (u === targetNodeId) break;
    unvisited.delete(u);

    const neighbors = adjacency.get(u);
    if (!neighbors) continue;

    for (const edge of neighbors) {
      const neighbor = edge.from === u ? edge.to : edge.from;
      if (!unvisited.has(neighbor)) continue;

      const penalty = edge.status === 'degraded' ? 2.2 : 1.0;
      const alt = minVal + edge.lengthM * penalty;
      if (alt < (dist.get(neighbor) ?? Infinity)) {
        dist.set(neighbor, alt);
        rawDist.set(neighbor, (rawDist.get(u) ?? 0) + edge.lengthM);
        prevNode.set(neighbor, u);
        prevEdge.set(neighbor, edge);
      }
    }
  }

  if ((dist.get(targetNodeId) ?? Infinity) === Infinity) {
    return {
      reachable: false,
      pathNodeIds: [],
      pathEdgeIds: [],
      totalDistanceM: 0,
      usesDegradedRoad: false,
    };
  }

  const pathNodeIds: string[] = [];
  const pathEdgeIds: string[] = [];
  let usesDegradedRoad = false;
  let curr: string | null = targetNodeId;

  while (curr !== null) {
    pathNodeIds.unshift(curr);
    const e = prevEdge.get(curr);
    if (e) {
      pathEdgeIds.unshift(e.id);
      if (e.status === 'degraded') usesDegradedRoad = true;
    }
    curr = prevNode.get(curr) ?? null;
  }

  return {
    reachable: true,
    pathNodeIds,
    pathEdgeIds,
    totalDistanceM: Math.round(rawDist.get(targetNodeId) ?? 0),
    usesDegradedRoad,
  };
}
