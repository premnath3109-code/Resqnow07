import type { GeoreferencedDetection } from './types/disaster';

export function buildGeoJSON(
  detections: GeoreferencedDetection[],
  scenarioName: string
) {
  return {
    type: 'FeatureCollection',
    name: `resQnow_${scenarioName.replace(/\s+/g, '_')}`,
    crs: {
      type: 'name',
      properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' },
    },
    features: detections.map((det) => ({
      type: 'Feature',
      id: det.id,
      geometry: {
        type: 'Point',
        coordinates: [
          Number(det.estimatedLon.toFixed(6)),
          Number(det.estimatedLat.toFixed(6)),
        ],
      },
      properties: {
        detection_id: det.id,
        object_class: det.objectClass,
        damage_severity: det.damageLevel,
        confidence: Number(det.confidence.toFixed(3)),
        bbox_px: [det.bboxPx.x, det.bboxPx.y, det.bboxPx.w, det.bboxPx.h],
        bbox_norm: det.bboxNorm,
        positional_error_m: det.positionalErrorM,
        within_10m_target: det.positionalErrorM <= 10.0,
        nearest_facility: det.nearestFacilityName,
        nearest_facility_dist_m: det.nearestFacilityDistM,
        sensor_source: det.sensorSource,
        timestamp_utc: det.timestampUtc,
        notes: det.notes,
      },
    })),
  };
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const SAFE_SIGNED_NUMBER_RE = /^-?\d+(\.\d+)?$/;

function sanitizeCsvCell(val: string | number | boolean): string {
  const s = String(val);
  // Neutralize spreadsheet formula triggers on non-numeric text values
  const safe =
    FORMULA_PREFIX_RE.test(s) && !SAFE_SIGNED_NUMBER_RE.test(s) ? `'${s}` : s;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCSV(detections: GeoreferencedDetection[]): string {
  const headers = [
    'detection_id',
    'object_class',
    'damage_severity',
    'confidence',
    'bbox_x_px',
    'bbox_y_px',
    'bbox_w_px',
    'bbox_h_px',
    'estimated_lat',
    'estimated_lon',
    'positional_error_m',
    'within_10m_target',
    'nearest_facility',
    'nearest_facility_dist_m',
    'sensor_source',
    'timestamp_utc',
    'notes',
  ];

  const rows = detections.map((d) =>
    [
      d.id,
      d.objectClass,
      d.damageLevel,
      d.confidence.toFixed(3),
      d.bboxPx.x,
      d.bboxPx.y,
      d.bboxPx.w,
      d.bboxPx.h,
      d.estimatedLat.toFixed(6),
      d.estimatedLon.toFixed(6),
      d.positionalErrorM.toFixed(2),
      d.positionalErrorM <= 10.0 ? 'PASS' : 'EXCEEDS',
      d.nearestFacilityName,
      d.nearestFacilityDistM,
      d.sensorSource,
      d.timestampUtc,
      d.notes,
    ]
      .map(sanitizeCsvCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string
) {
  const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFilename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
