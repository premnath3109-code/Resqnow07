import React, { useEffect, useState } from 'react';
import {
  Camera,
  Cpu,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_UPLOAD_BYTES,
} from '../lib/constants';
import type {
  CameraTelemetry,
  GeorefMetrics,
  GeoreferencedDetection,
  ScenarioDefinition,
  SpectrumMode,
} from '../types/disaster';

interface UavSensorViewProps {
  scenario: ScenarioDefinition;
  telemetry: CameraTelemetry;
  defaultTelemetry: CameraTelemetry;
  detections: GeoreferencedDetection[];
  georefMetrics: GeorefMetrics;
  customImageUrl: string | null;
  selectedDetectionId: string | null;
  onSelectDetection: (id: string | null) => void;
  onUpdateTelemetry: (next: CameraTelemetry) => void;
  onUploadCustomImage: (dataUrl: string, mimeType: string) => void;
}

export const UavSensorView: React.FC<UavSensorViewProps> = ({
  scenario,
  telemetry,
  defaultTelemetry,
  detections,
  georefMetrics,
  customImageUrl,
  selectedDetectionId,
  onSelectDetection,
  onUpdateTelemetry,
  onUploadCustomImage,
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [frameIndex, setFrameIndex] = useState(1);
  const [wipePct, setWipePct] = useState(50);
  const [spectrumMode, setSpectrumMode] = useState<SpectrumMode>('optical');
  const [imgError, setImgError] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const totalFrames = 24;

  useEffect(() => {
    if (!isPlaying) return;
    const onVisibilityChange = () => {
      if (document.hidden) setIsPlaying(false);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => (prev >= totalFrames ? 1 : prev + 1));
    }, 350);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(timer);
    };
  }, [isPlaying]);

  const activeUavImage = customImageUrl || scenario.uavImage;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
      setUploadError('Please upload a PNG, JPEG, or WebP image file.');
      return;
    }
    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      setUploadError('Image exceeds the 8 MB size limit. Please choose a smaller photo.');
      return;
    }

    setUploadError(null);
    const reader = new FileReader();
    reader.onerror = () => {
      setUploadError('Could not read the selected image file.');
    };
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUploadCustomImage(reader.result, file.type);
        setImgError(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const panOffsetPct = isPlaying ? Math.sin((frameIndex / totalFrames) * Math.PI * 2) * 1.4 : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Drone Video & Object Detection Box View */}
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/80">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center" aria-hidden="true">
                <Camera className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Drone Camera AI Detection
                </h2>
                <p className="text-xs text-slate-600">
                  Draws coloured boxes around people, damaged buildings, and vehicles in real time
                </p>
              </div>
            </div>

            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 focus-within:ring-2 focus-within:ring-blue-700 focus-within:ring-offset-2 cursor-pointer whitespace-nowrap shrink-0">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload Your Own Photo</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>

          {uploadError && (
            <div
              role="alert"
              className="px-4 py-2 bg-rose-50 border-b border-rose-200 text-xs font-medium text-rose-800"
            >
              {uploadError}
            </div>
          )}

          <div className="relative aspect-video bg-slate-900 overflow-hidden">
            {!imgError ? (
              <img
                src={activeUavImage}
                alt="Drone aerial disaster view"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                style={{
                  transform: `scale(1.03) translateX(${panOffsetPct}%)`,
                }}
                className="w-full h-full object-cover transition-transform duration-300"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-xs text-white">
                Drone camera feed unavailable
              </div>
            )}

            <svg
              viewBox="0 0 1920 1080"
              preserveAspectRatio="none"
              role="img"
              aria-label="AI detected object bounding boxes overlaid on drone image"
              className="absolute inset-0 w-full h-full"
            >
              {detections.map((det) => {
                const { x, y, w, h } = det.bboxPx;
                const isSelected = selectedDetectionId === det.id;
                const color =
                  det.damageLevel === 'Critical'
                    ? '#F43F5E'
                    : det.damageLevel === 'Severe'
                    ? '#F59E0B'
                    : det.damageLevel === 'Intact'
                    ? '#10B981'
                    : '#38BDF8';
                const label = `${det.objectClass} (${(det.confidence * 100).toFixed(0)}%)`;
                const labelWidth = Math.max(150, label.length * 10.5);
                const labelY = y > 36 ? y - 28 : y + h + 4;

                return (
                  <g
                    key={det.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    aria-label={`Select ${det.objectClass}, ${det.damageLevel} condition, ${(det.confidence * 100).toFixed(0)}% confidence`}
                    onClick={() => onSelectDetection(det.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectDetection(det.id);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                  >
                    <rect
                      x={x}
                      y={y}
                      width={w}
                      height={h}
                      fill={color}
                      fillOpacity={isSelected ? 0.22 : 0.08}
                      stroke={color}
                      strokeWidth={isSelected ? 5 : 3}
                      rx={4}
                    />
                    <rect
                      x={x}
                      y={labelY}
                      width={labelWidth}
                      height={26}
                      rx={4}
                      fill={color}
                    />
                    <text
                      x={x + 8}
                      y={labelY + 18}
                      fill="#FFFFFF"
                      fontSize="14"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                      fontWeight="700"
                    >
                      {label}
                    </text>
                  </g>
                );
              })}
            </svg>

            <div className="absolute top-3 left-3 bg-white/95 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-mono tabular-nums text-slate-800 flex flex-wrap items-center gap-3 shadow-sm">
              <span className="font-bold text-blue-700">
                Frame {String(frameIndex).padStart(2, '0')}/{totalFrames}
              </span>
              <span className="text-slate-300">|</span>
              <span>Height {telemetry.altitudeM}m</span>
              <span className="text-slate-300">|</span>
              <span>Tilt {telemetry.pitchDeg}°</span>
              <span className="text-slate-300">|</span>
              <span>Lens {telemetry.focalLengthMm}mm</span>
            </div>
          </div>

          {/* Playback & 4-Step Processing Pipeline */}
          <div className="p-4 border-t border-slate-200 space-y-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-pressed={isPlaying}
                onClick={() => setIsPlaying((p) => !p)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 text-white font-semibold text-xs hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" aria-hidden="true" /> : <Play className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>{isPlaying ? 'Pause Video' : 'Play Drone Pass'}</span>
              </button>

              <input
                type="range"
                min={1}
                max={totalFrames}
                value={frameIndex}
                onChange={(e) => {
                  setIsPlaying(false);
                  setFrameIndex(Number(e.target.value));
                }}
                aria-label="Drone video frame slider"
                className="flex-1 accent-blue-600 cursor-pointer"
              />

              <span className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
                Live Edge GPU · 28 FPS
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
              {[
                { stage: '1. Read Video', metric: '4.1 ms', sub: 'On-drone processor', bg: 'bg-sky-50 border-sky-200 text-sky-800' },
                { stage: '2. Spot Objects', metric: '18.6 ms', sub: 'People, cars, damage', bg: 'bg-violet-50 border-violet-200 text-violet-800' },
                { stage: '3. Find GPS Spot', metric: '2.3 ms', sub: 'Camera math to ground', bg: 'bg-emerald-50 border-emerald-200 text-emerald-800' },
                { stage: '4. Save Map File', metric: '1.2 ms', sub: `${detections.length} GeoJSON pins`, bg: 'bg-amber-50 border-amber-200 text-amber-800' },
              ].map((item) => (
                <div
                  key={item.stage}
                  className={`border rounded-lg px-3 py-2.5 ${item.bg}`}
                >
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5" />
                    <span>{item.stage}</span>
                  </div>
                  <div className="text-sm font-mono font-bold tabular-nums mt-1">
                    {item.metric}
                  </div>
                  <div className="text-[11px] opacity-80">{item.sub}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Friendly Drone Camera Calibration Controls */}
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                  <SlidersHorizontal className="w-4 h-4" />
                </div>
                <h2 className="text-sm font-bold text-slate-900">
                  How GPS Pinning Works
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onUpdateTelemetry(defaultTelemetry)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed mb-4">
              Move the sliders below to see how drone height, camera tilt, and lens zoom change where objects land on the ground map.
            </p>

            <div className="space-y-4">
              {[
                {
                  label: 'Drone Flying Height',
                  value: telemetry.altitudeM,
                  min: 60,
                  max: 320,
                  unit: 'meters',
                  key: 'altitudeM' as const,
                },
                {
                  label: 'Camera Tilt Angle',
                  value: telemetry.pitchDeg,
                  min: 0,
                  max: 65,
                  unit: '°',
                  key: 'pitchDeg' as const,
                },
                {
                  label: 'Compass Direction',
                  value: telemetry.yawDeg,
                  min: 0,
                  max: 359,
                  unit: '°',
                  key: 'yawDeg' as const,
                },
                {
                  label: 'Camera Lens Zoom',
                  value: telemetry.focalLengthMm,
                  min: 14,
                  max: 50,
                  unit: 'mm',
                  key: 'focalLengthMm' as const,
                },
              ].map((ctrl) => (
                <div key={ctrl.key}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <label htmlFor={`telemetry-${ctrl.key}`} className="font-medium text-slate-700">
                      {ctrl.label}
                    </label>
                    <span className="font-mono tabular-nums text-blue-700 font-bold">
                      {ctrl.value} {ctrl.unit}
                    </span>
                  </div>
                  <input
                    id={`telemetry-${ctrl.key}`}
                    type="range"
                    min={ctrl.min}
                    max={ctrl.max}
                    step={1}
                    value={ctrl.value}
                    aria-valuetext={`${ctrl.value} ${ctrl.unit}`}
                    onChange={(e) =>
                      onUpdateTelemetry({
                        ...telemetry,
                        [ctrl.key]: Number(e.target.value),
                      })
                    }
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>
              ))}
            </div>
          </div>

          <div
            className={`border rounded-lg p-3.5 space-y-2 ${
              georefMetrics.meetsIsroTarget
                ? 'bg-emerald-50 border-emerald-200'
                : 'bg-rose-50 border-rose-200'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">
                Average GPS Error
              </span>
              <span
                className={`text-xs font-semibold ${
                  georefMetrics.meetsIsroTarget ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {georefMetrics.meetsIsroTarget ? '● Accurate (< 10m)' : '▲ Off Target (> 10m)'}
              </span>
            </div>
            <div className="text-2xl font-mono font-bold tabular-nums text-slate-900">
              {georefMetrics.meanPositionalErrorM.toFixed(1)} meters
            </div>
            <div className="text-[11px] text-slate-600">
              Drone GPS: {telemetry.gnssLat.toFixed(4)}° N, {telemetry.gnssLon.toFixed(4)}° E
            </div>
          </div>
        </div>
      </div>

      {/* Before & After Satellite Swipe Comparison */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Satellite Before & After Comparison
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Drag the slider below the photo to compare the area before and after the disaster
            </p>
          </div>

          <div
            role="group"
            aria-label="Satellite imaging sensor mode"
            className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg"
          >
            {(['optical', 'sar', 'hyperspectral'] as SpectrumMode[]).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={spectrumMode === m}
                onClick={() => setSpectrumMode(m)}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  spectrumMode === m
                    ? 'bg-white text-blue-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m === 'optical' ? 'Normal Photo' : m === 'sar' ? 'Radar (Through Clouds)' : 'Water Moisture'}
              </button>
            ))}
          </div>
        </div>

        <div className="relative h-64 sm:h-80 rounded-lg overflow-hidden border border-slate-200 bg-slate-900">
          <img
            src={scenario.postSatelliteImage}
            alt="Satellite view after disaster"
            referrerPolicy="no-referrer"
            className={`absolute inset-0 w-full h-full object-cover ${
              spectrumMode === 'sar'
                ? 'grayscale contrast-150'
                : spectrumMode === 'hyperspectral'
                ? 'hue-rotate-180 saturate-150'
                : ''
            }`}
          />
          <div
            className="absolute inset-0 overflow-hidden"
            style={{ clipPath: `inset(0 ${100 - wipePct}% 0 0)` }}
          >
            <img
              src={scenario.preSatelliteImage}
              alt="Satellite view before disaster"
              referrerPolicy="no-referrer"
              className={`w-full h-full object-cover ${
                spectrumMode === 'sar'
                  ? 'grayscale contrast-150'
                  : spectrumMode === 'hyperspectral'
                  ? 'hue-rotate-180 saturate-150'
                  : ''
              }`}
            />
          </div>

          <div
            aria-hidden="true"
            className="absolute top-0 bottom-0 w-0.5 bg-white shadow pointer-events-none"
            style={{ left: `${wipePct}%` }}
          />

          <div className="absolute top-3 left-3 bg-emerald-700 text-white rounded-md px-2.5 py-1 text-xs font-semibold shadow">
            BEFORE DISASTER
          </div>
          <div className="absolute top-3 right-3 bg-rose-700 text-white rounded-md px-2.5 py-1 text-xs font-semibold shadow">
            AFTER DISASTER
          </div>
        </div>

        <div className="mt-3 flex items-center gap-3">
          <label
            htmlFor="satellite-wipe-slider"
            className="text-xs font-semibold text-slate-600 whitespace-nowrap"
          >
            Slide to Compare
          </label>
          <input
            id="satellite-wipe-slider"
            type="range"
            min={5}
            max={95}
            value={wipePct}
            aria-valuetext={`${wipePct}% before disaster shown`}
            onChange={(e) => setWipePct(Number(e.target.value))}
            className="flex-1 accent-blue-600 cursor-pointer"
          />
          <span className="text-xs font-mono font-semibold tabular-nums text-blue-700 w-12 text-right">
            {wipePct}%
          </span>
        </div>
      </div>
    </div>
  );
};
