import React, { useMemo, useState } from 'react';
import { Code2, Download, Search } from 'lucide-react';
import { buildCSV, buildGeoJSON, triggerFileDownload } from '../exporters';
import type { GeorefMetrics, GeoreferencedDetection } from '../types/disaster';

interface DetectionLedgerViewProps {
  scenarioName: string;
  detections: GeoreferencedDetection[];
  georefMetrics: GeorefMetrics;
  selectedDetectionId: string | null;
  onSelectDetection: (id: string) => void;
}

export const DetectionLedgerView: React.FC<DetectionLedgerViewProps> = ({
  scenarioName,
  detections,
  georefMetrics,
  selectedDetectionId,
  onSelectDetection,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<string>('ALL');
  const [showGeoJsonPreview, setShowGeoJsonPreview] = useState(false);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return detections.filter((d) => {
      if (severityFilter !== 'ALL' && d.damageLevel !== severityFilter) {
        return false;
      }
      if (!q) return true;
      return (
        d.id.toLowerCase().includes(q) ||
        d.objectClass.toLowerCase().includes(q) ||
        d.notes.toLowerCase().includes(q) ||
        d.nearestFacilityName.toLowerCase().includes(q)
      );
    });
  }, [detections, searchQuery, severityFilter]);

  const geojsonObject = useMemo(
    () => buildGeoJSON(filtered, scenarioName),
    [filtered, scenarioName]
  );

  const geojsonPreviewText = useMemo(
    () => (showGeoJsonPreview ? JSON.stringify(geojsonObject, null, 2) : ''),
    [showGeoJsonPreview, geojsonObject]
  );

  const handleDownloadGeoJSON = () => {
    const content = JSON.stringify(geojsonObject, null, 2);
    triggerFileDownload(
      content,
      `resqnow_detections_${Date.now()}.geojson`,
      'application/geo+json'
    );
  };

  const handleDownloadCSV = () => {
    const csv = buildCSV(filtered);
    triggerFileDownload(csv, `resqnow_detections_${Date.now()}.csv`, 'text/csv');
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <label htmlFor="ledger-search-input" className="sr-only">
                Search detected objects
              </label>
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                id="ledger-search-input"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search people, bridges, hospitals..."
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 w-64"
              />
            </div>

            <div
              role="group"
              aria-label="Filter records by condition"
              className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg"
            >
              {['ALL', 'Critical', 'Severe', 'Moderate', 'Intact'].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  aria-pressed={severityFilter === lvl}
                  onClick={() => setSeverityFilter(lvl)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    severityFilter === lvl
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lvl === 'ALL' ? 'Show All' : lvl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-expanded={showGeoJsonPreview}
              aria-controls="geojson-preview-panel"
              onClick={() => setShowGeoJsonPreview((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Code2 className="w-3.5 h-3.5 text-violet-600" aria-hidden="true" />
              <span>{showGeoJsonPreview ? 'Hide Map Code' : 'Preview GeoJSON'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadGeoJSON}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download GeoJSON</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadCSV}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download CSV Table</span>
            </button>
          </div>
        </div>

        {/* Colourful Plain-English Summary Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          <div className="bg-sky-50 border border-sky-200 rounded-lg p-3">
            <div className="text-xs font-medium text-sky-800">Total Items Found</div>
            <div className="text-xl font-mono font-bold tabular-nums text-sky-950 mt-0.5">
              {filtered.length}
            </div>
          </div>
          <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-3">
            <div className="text-xs font-medium text-indigo-800">Average GPS Error</div>
            <div className="text-xl font-mono font-bold tabular-nums text-indigo-950 mt-0.5">
              {georefMetrics.meanPositionalErrorM.toFixed(1)} m
            </div>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
            <div className="text-xs font-medium text-amber-800">Typical Spread (RMSE)</div>
            <div className="text-xl font-mono font-bold tabular-nums text-amber-950 mt-0.5">
              {georefMetrics.rmseM.toFixed(1)} m
            </div>
          </div>
          <div
            className={`border rounded-lg p-3 ${
              georefMetrics.meetsIsroTarget
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-rose-50 border-rose-200 text-rose-950'
            }`}
          >
            <div className="text-xs font-medium opacity-80">10m Safety Goal</div>
            <div className="text-xl font-mono font-bold tabular-nums mt-0.5">
              {georefMetrics.within10mCount}/{georefMetrics.totalEvaluated} Passed
            </div>
          </div>
        </div>

        {/* Clean High-Contrast Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <caption className="sr-only">
              Georeferenced disaster detection records for {scenarioName}
            </caption>
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                <th scope="col" className="py-2.5 px-3">Record ID</th>
                <th scope="col" className="py-2.5 px-3">What Was Found</th>
                <th scope="col" className="py-2.5 px-3">Condition</th>
                <th scope="col" className="py-2.5 px-3 text-right">AI Sure</th>
                <th scope="col" className="py-2.5 px-3">Photo Box (px)</th>
                <th scope="col" className="py-2.5 px-3 text-right">Latitude</th>
                <th scope="col" className="py-2.5 px-3 text-right">Longitude</th>
                <th scope="col" className="py-2.5 px-3 text-right">GPS Error</th>
                <th scope="col" className="py-2.5 px-3">Closest Help</th>
                <th scope="col" className="py-2.5 px-3">Time (UTC)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-600 font-sans">
                    No records match your search. Try clearing the filter above.
                  </td>
                </tr>
              ) : (
                filtered.map((det) => {
                  const isSelected = selectedDetectionId === det.id;
                  return (
                    <tr
                      key={det.id}
                      onClick={() => onSelectDetection(det.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectDetection(det.id);
                          }}
                          aria-label={`View ${det.id} (${det.objectClass}) on Rescue Map`}
                          className="text-blue-700 font-semibold hover:underline text-left rounded"
                        >
                          {det.id}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 font-sans font-semibold text-slate-900 whitespace-nowrap">
                        {det.objectClass}
                      </td>
                      <td className="py-2.5 px-3 font-sans font-semibold whitespace-nowrap">
                        <span
                          className={
                            det.damageLevel === 'Critical'
                              ? 'text-rose-700'
                              : det.damageLevel === 'Severe'
                              ? 'text-amber-700'
                              : det.damageLevel === 'Intact'
                              ? 'text-emerald-700'
                              : 'text-blue-700'
                          }
                        >
                          {det.damageLevel}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-800">
                        {(det.confidence * 100).toFixed(0)}%
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                        [{det.bboxPx.x}, {det.bboxPx.y}, {det.bboxPx.w}, {det.bboxPx.h}]
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-800">
                        {det.estimatedLat.toFixed(6)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-800">
                        {det.estimatedLon.toFixed(6)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-bold ${
                          det.positionalErrorM <= 10 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {det.positionalErrorM.toFixed(1)} m
                      </td>
                      <td className="py-2.5 px-3 font-sans text-slate-700 whitespace-nowrap">
                        {det.nearestFacilityName} ({det.nearestFacilityDistM}m)
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                        {det.timestampUtc}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {showGeoJsonPreview && (
          <div
            id="geojson-preview-panel"
            className="mt-4 bg-slate-900 border border-slate-800 rounded-lg p-3.5"
          >
            <div className="text-xs font-semibold text-sky-300 mb-2">
              GeoJSON Map Data Preview
            </div>
            <pre className="text-[11px] font-mono text-emerald-200 overflow-x-auto max-h-72 leading-relaxed">
              {geojsonPreviewText}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
