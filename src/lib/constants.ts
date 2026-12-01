import type { DamageSeverity, ObjectClass, RoadStatus } from '../types/disaster';

export type WorkspaceTab = 'map' | 'uav' | 'agents' | 'ledger';

export const WORKSPACE_TABS: ReadonlyArray<{ id: WorkspaceTab; label: string }> = [
  { id: 'map', label: 'Rescue Map' },
  { id: 'uav', label: 'Drone & Satellite' },
  { id: 'agents', label: 'AI Team Plan' },
  { id: 'ledger', label: 'Saved Records' },
];

export const ROAD_STATUS_CYCLE: readonly RoadStatus[] = [
  'open',
  'degraded',
  'blocked',
  'submerged',
];

export const VALID_OBJECT_CLASSES: readonly ObjectClass[] = [
  'Person',
  'Stranded Vehicle',
  'Damaged Building',
  'Collapsed Structure',
  'Flooded Road',
  'Blocked Bridge',
  'Rescue Boat',
  'Medical Facility',
  'Debris Obstruction',
];

export const VALID_SEVERITIES: readonly DamageSeverity[] = [
  'Critical',
  'Severe',
  'Moderate',
  'Intact',
];

export const DAMAGE_HEX_COLOR: Record<DamageSeverity, string> = {
  Critical: '#E11D48',
  Severe: '#D97706',
  Moderate: '#0284C7',
  Intact: '#059669',
};

export const ALLOWED_IMAGE_MIME_TYPES = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const MAX_IMAGE_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB
