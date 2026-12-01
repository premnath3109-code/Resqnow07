export type ObjectClass =
  | 'Person'
  | 'Stranded Vehicle'
  | 'Damaged Building'
  | 'Collapsed Structure'
  | 'Flooded Road'
  | 'Blocked Bridge'
  | 'Rescue Boat'
  | 'Medical Facility'
  | 'Debris Obstruction';

export type DamageSeverity = 'Critical' | 'Severe' | 'Moderate' | 'Intact';

export type SpectrumMode = 'optical' | 'sar' | 'hyperspectral';

export type RoadStatus = 'open' | 'degraded' | 'submerged' | 'blocked';

export type AgentStageId =
  | 'vision'
  | 'damage'
  | 'spatial'
  | 'priority'
  | 'response';

export interface CameraTelemetry {
  gnssLat: number;
  gnssLon: number;
  altitudeM: number;
  groundElevationM: number;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  focalLengthMm: number;
  sensorWidthMm: number;
  sensorHeightMm: number;
  imageWidthPx: number;
  imageHeightPx: number;
  platformName: string;
  edgeGpuModel: string;
}

export interface NormalizedBBox {
  ymin: number; // 0..1
  xmin: number; // 0..1
  ymax: number; // 0..1
  xmax: number; // 0..1
}

export interface RawDetection {
  id: string;
  objectClass: ObjectClass;
  damageLevel: DamageSeverity;
  confidence: number;
  bboxNorm: NormalizedBBox;
  /** Surveyed reference ground truth coordinate (for georef error evaluation) */
  groundTruthLat?: number;
  groundTruthLon?: number;
  timestampUtc: string;
  sensorSource: string;
  notes: string;
  frameIndex?: number;
}

export interface GeoreferencedDetection extends RawDetection {
  estimatedLat: number;
  estimatedLon: number;
  dEastM: number;
  dNorthM: number;
  positionalErrorM: number;
  bboxPx: { x: number; y: number; w: number; h: number };
  nearestFacilityName: string;
  nearestFacilityDistM: number;
}

export interface MapNode {
  id: string;
  name: string;
  lat: number;
  lon: number;
  kind: 'intersection' | 'hospital' | 'relief_camp' | 'helipad' | 'ndrf_depot' | 'sector';
  capacity?: string;
}

export interface RoadEdge {
  id: string;
  name: string;
  from: string;
  to: string;
  lengthM: number;
  status: RoadStatus;
  surface: string;
}

export interface PrioritySector {
  id: string;
  name: string;
  lat: number;
  lon: number;
  urgencyScore: number; // 0..100
  severity: DamageSeverity;
  estimatedAffectedPeople: number;
  accessCondition: string;
  rationale: string;
  primaryHazards: string[];
}

export interface ResourceDeployment {
  id: string;
  unitName: string;
  resourceType: 'NDRF Rescue Boat' | 'USAR Heavy Team' | 'Mobile Trauma Unit' | 'Helicopter Airlift' | 'Water & Ration Convoy';
  originNodeId: string;
  originName: string;
  targetSectorId: string;
  targetSectorName: string;
  transportMode: 'Road' | 'Water' | 'Air';
  routeNodeIds: string[];
  routeDistanceM: number;
  etaMinutes: number;
  rationale: string;
}

export interface AgentStepOutput {
  id: AgentStageId;
  agentName: string;
  roleSummary: string;
  status: 'idle' | 'running' | 'completed' | 'error';
  durationMs: number;
  findings: string[];
  confidencePct: number;
}

export interface ScenarioDefinition {
  id: string;
  name: string;
  region: string;
  disasterType: string;
  satelliteSource: string;
  acquisitionWindow: string;
  bounds: {
    minLat: number;
    maxLat: number;
    minLon: number;
    maxLon: number;
  };
  preSatelliteImage: string;
  postSatelliteImage: string;
  uavImage: string;
  telemetry: CameraTelemetry;
  baselineDetections: RawDetection[];
  nodes: MapNode[];
  edges: RoadEdge[];
  prioritySectors: PrioritySector[];
  resourceDeployments: ResourceDeployment[];
  agentSteps: AgentStepOutput[];
  executiveBrief: string;
}

export interface GeorefMetrics {
  meanPositionalErrorM: number;
  rmseM: number;
  maxErrorM: number;
  minErrorM: number;
  within10mCount: number;
  totalEvaluated: number;
  meetsIsroTarget: boolean;
}
