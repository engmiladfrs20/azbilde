import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Grid2x2,
  Lock,
  Plus,
  Ruler,
  Trash2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  LinearCalibration,
  MeasurementLine,
  MeasurementUnit,
  NormalizedPoint,
  PerspectiveCalibration,
  PhotoCalibration,
  PhotoMeasurementData,
} from '../types/asbuilt';
import {
  applyHomography,
  buildPerspectiveHomography,
  computeLineLengthMm,
  formatLength,
  MEP_CALIBRATION_PRESETS,
  renderMeasuredPhotoDataUrl,
  snapPointOrthogonal,
  solveHomography,
} from '../lib/measurementMath';
import { generateId, toPersianDigits } from '../lib/projectFactory';

interface PhotoMeasureModalProps {
  fullCode: string;
  photoDataUrl: string;
  initialMeasurement?: PhotoMeasurementData;
  onClose: () => void;
  onSave: (measurement: PhotoMeasurementData) => Promise<void>;
}

type DragTarget =
  | { type: 'linear'; end: 'p1' | 'p2' }
  | { type: 'perspective'; cornerIndex: 0 | 1 | 2 | 3 }
  | { type: 'line'; lineId: string; end: 'p1' | 'p2' }
  | { type: 'new-line'; lineId: string };

function createDefaultLinearCalibration(): LinearCalibration {
  return {
    mode: 'linear',
    p1: { x: 0.36, y: 0.45 },
    p2: { x: 0.56, y: 0.45 },
    realLengthMm: 110, // Default Ø110mm pipe
  };
}

function createDefaultPerspectiveCalibration(): PerspectiveCalibration {
  return {
    mode: 'perspective',
    corners: [
      { x: 0.28, y: 0.25 },
      { x: 0.72, y: 0.25 },
      { x: 0.72, y: 0.65 },
      { x: 0.28, y: 0.65 },
    ],
    widthMm: 600,
    heightMm: 600,
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function PhotoMeasureModal({
  fullCode,
  photoDataUrl,
  initialMeasurement,
  onClose,
  onSave,
}: PhotoMeasureModalProps) {
  const [unit, setUnit] = useState<MeasurementUnit>(initialMeasurement?.unit || 'cm');
  const [calibration, setCalibration] = useState<PhotoCalibration>(
    () => initialMeasurement?.calibration || createDefaultLinearCalibration()
  );
  const [lines, setLines] = useState<MeasurementLine[]>(
    () => initialMeasurement?.lines || []
  );

  // Interaction modes
  const [activeTool, setActiveTool] = useState<'calibrate' | 'measure'>(
    initialMeasurement?.calibration ? 'measure' : 'calibrate'
  );
  const [showReference, setShowReference] = useState(true);
  const [orthoLock, setOrthoLock] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Natural image dimensions & Loupe magnifier state
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 1200, h: 1600 });
  const imgRef = useRef<HTMLImageElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement>(null);

  const dragRef = useRef<DragTarget | null>(null);
  const [loupePoint, setLoupePoint] = useState<NormalizedPoint | null>(null);

  // Input helpers for current unit (cm or mm)
  const displayFromMm = (mm: number) =>
    unit === 'cm' ? Number((mm / 10).toFixed(2)) : Math.round(mm);
  const mmFromDisplay = (val: number) =>
    unit === 'cm' ? Math.max(0.1, val) * 10 : Math.max(1, val);

  const clientToNormalized = useCallback((clientX: number, clientY: number): NormalizedPoint | null => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: clamp01((clientX - rect.left) / rect.width),
      y: clamp01((clientY - rect.top) / rect.height),
    };
  }, []);

  // Draw crisp 3x Magnifier Loupe whenever dragging/aiming a point
  useEffect(() => {
    if (!loupePoint || !loupeCanvasRef.current || !imgRef.current) return;
    const canvas = loupeCanvasRef.current;
    const ctx = canvas.getContext('2d');
    const img = imgRef.current;
    if (!ctx || !img.complete || img.naturalWidth === 0) return;

    const size = canvas.width; // 144px
    const srcRadius = Math.max(24, Math.round(Math.min(img.naturalWidth, img.naturalHeight) * 0.045));
    const sx = loupePoint.x * img.naturalWidth - srcRadius;
    const sy = loupePoint.y * img.naturalHeight - srcRadius;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, size, size);

    ctx.drawImage(img, sx, sy, srcRadius * 2, srcRadius * 2, 0, 0, size, size);

    // Center precision crosshair
    const c = size / 2;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(c - 18, c);
    ctx.lineTo(c + 18, c);
    ctx.moveTo(c, c - 18);
    ctx.lineTo(c, c + 18);
    ctx.stroke();

    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(c - 18, c);
    ctx.lineTo(c + 18, c);
    ctx.moveTo(c, c - 18);
    ctx.lineTo(c, c + 18);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(c, c, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#EF4444';
    ctx.fill();
  }, [loupePoint]);

  // Global pointer tracking for smooth endpoint dragging & line drawing
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const target = dragRef.current;
      if (!target) return;
      const pt = clientToNormalized(e.clientX, e.clientY);
      if (!pt) return;

      const snapActive = orthoLock || e.shiftKey;

      if (target.type === 'linear') {
        setCalibration((prev) => {
          if (prev.mode !== 'linear') return prev;
          const anchor = target.end === 'p1' ? prev.p2 : prev.p1;
          const nextPt = snapActive
            ? snapPointOrthogonal(anchor, pt, imgSize.w, imgSize.h)
            : pt;
          setLoupePoint(nextPt);
          return { ...prev, [target.end]: nextPt };
        });
      } else if (target.type === 'perspective') {
        setLoupePoint(pt);
        setCalibration((prev) => {
          if (prev.mode !== 'perspective') return prev;
          const nextCorners: [
            NormalizedPoint,
            NormalizedPoint,
            NormalizedPoint,
            NormalizedPoint,
          ] = [...prev.corners] as [
            NormalizedPoint,
            NormalizedPoint,
            NormalizedPoint,
            NormalizedPoint,
          ];
          nextCorners[target.cornerIndex] = pt;
          return { ...prev, corners: nextCorners };
        });
      } else if (target.type === 'line' || target.type === 'new-line') {
        const endKey = target.type === 'new-line' ? 'p2' : target.end;
        setLines((prev) =>
          prev.map((ln) => {
            if (ln.id !== target.lineId) return ln;
            const anchor = endKey === 'p1' ? ln.p2 : ln.p1;
            const nextPt = snapActive
              ? snapPointOrthogonal(anchor, pt, imgSize.w, imgSize.h)
              : pt;
            setLoupePoint(nextPt);
            return { ...ln, [endKey]: nextPt };
          })
        );
      }
    };

    const handlePointerUp = () => {
      const target = dragRef.current;
      dragRef.current = null;
      setLoupePoint(null);

      // Remove zero-length accidental tap lines
      if (target && target.type === 'new-line') {
        setLines((prev) =>
          prev.filter((ln) => {
            if (ln.id !== target.lineId) return true;
            const distPx = Math.hypot(
              (ln.p2.x - ln.p1.x) * imgSize.w,
              (ln.p2.y - ln.p1.y) * imgSize.h
            );
            return distPx >= 8;
          })
        );
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [clientToNormalized, imgSize.w, imgSize.h, orthoLock]);

  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || activeTool !== 'measure') return;
    const pt = clientToNormalized(e.clientX, e.clientY);
    if (!pt) return;
    e.preventDefault();
    const newId = generateId('ml');
    const newLine: MeasurementLine = {
      id: newId,
      p1: pt,
      p2: pt,
      label: '',
    };
    setLines((prev) => [...prev, newLine]);
    dragRef.current = { type: 'new-line', lineId: newId };
    setLoupePoint(pt);
  };

  // Compute perspective 3x3 interior grid lines for visual verification in 4-point mode
  const perspectiveGridSegments = useMemo(() => {
    if (calibration.mode !== 'perspective') return [];
    const invH = solveHomography(
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
      calibration.corners
    );
    if (!invH) return [];
    const segs: Array<{ p1: NormalizedPoint; p2: NormalizedPoint }> = [];
    for (const t of [0.25, 0.5, 0.75]) {
      const h1 = applyHomography(invH, { x: 0, y: t });
      const h2 = applyHomography(invH, { x: 1, y: t });
      if (h1 && h2) segs.push({ p1: h1, p2: h2 });
      const v1 = applyHomography(invH, { x: t, y: 0 });
      const v2 = applyHomography(invH, { x: t, y: 1 });
      if (v1 && v2) segs.push({ p1: v1, p2: v2 });
    }
    return segs;
  }, [calibration]);

  const perspectiveValid = useMemo(() => {
    if (calibration.mode !== 'perspective') return true;
    return buildPerspectiveHomography(calibration, imgSize.w, imgSize.h) !== null;
  }, [calibration, imgSize.w, imgSize.h]);

  const handleDownloadMeasuredImage = async () => {
    setExporting(true);
    try {
      const dataUrl = await renderMeasuredPhotoDataUrl(
        photoDataUrl,
        {
          unit,
          calibration,
          lines,
          updatedAt: Date.now(),
        },
        false
      );
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `${fullCode}_measured.jpg`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      setExporting(false);
    }
  };

  const handleSaveMeasurement = async () => {
    setSaving(true);
    try {
      await onSave({
        unit,
        calibration,
        lines,
        updatedAt: Date.now(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const scaleFactor = Math.max(0.85, Math.min(2.2, Math.max(imgSize.w, imgSize.h) / 1100));

  return (
    <div
      className="fixed inset-0 z-[55] bg-slate-950/85 backdrop-blur-xs flex flex-col overflow-hidden"
      onClick={onClose}
    >
      <div
        className="w-full h-full flex flex-col bg-slate-900 text-slate-100 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Studio Header */}
        <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Ruler className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-white truncate">اندازه‌گیری روی عکس</h2>
                <span className="font-mono-code text-xs text-blue-300">{fullCode}</span>
              </div>
              <p className="text-[11px] text-slate-400 truncate hidden sm:block">
                ابتدا مقیاس مرجع را روی جسم معلوم تنظیم کنید، سپس روی عکس خط اندازه بکشید.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Unit Selector: cm / mm */}
            <div className="flex items-center p-0.5 bg-slate-800 rounded-lg border border-slate-700">
              <button
                type="button"
                onClick={() => setUnit('cm')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  unit === 'cm' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                سانتی‌متر (cm)
              </button>
              <button
                type="button"
                onClick={() => setUnit('mm')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  unit === 'mm' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                میلی‌متر (mm)
              </button>
            </div>

            {/* Orthogonal Lock Toggle */}
            <button
              type="button"
              onClick={() => setOrthoLock((v) => !v)}
              title="قفل زاویه افقی یا عمودی (یا نگه داشتن Shift)"
              className={`min-h-[36px] px-3 text-xs font-semibold rounded-lg border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                orthoLock
                  ? 'bg-amber-400 text-slate-950 border-amber-400'
                  : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
              }`}
            >
              {orthoLock ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">قفل افقی/عمودی</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadMeasuredImage}
              disabled={exporting || lines.length === 0}
              className="min-h-[36px] px-3 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 border border-slate-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">دانلود عکس اندازه‌دار</span>
            </button>

            <button
              type="button"
              onClick={handleSaveMeasurement}
              disabled={saving}
              className="min-h-[36px] px-4 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>ذخیره اندازه‌ها</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="بستن"
              className="min-w-[36px] min-h-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Workspace Split */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          {/* Interactive Photo Canvas */}
          <div className="relative flex-1 bg-slate-950 overflow-auto flex items-center justify-center p-3 sm:p-5 select-none">
            {/* Floating Mode Indicator */}
            <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
              <div className="px-3 py-1.5 rounded-lg bg-slate-900/90 border border-slate-700 text-[11px] font-medium text-slate-200 flex items-center gap-1.5">
                {activeTool === 'calibrate' ? (
                  <>
                    <Grid2x2 className="w-3.5 h-3.5 text-sky-400" />
                    <span>
                      {calibration.mode === 'linear'
                        ? 'دایره‌های آبی خط مرجع را روی لبه‌های جسم معلوم بکشید'
                        : '۴ گوشه کادر آبی را روی یک مستطیل معلوم دیوار قرار دهید'}
                    </span>
                  </>
                ) : (
                  <>
                    <Crosshair className="w-3.5 h-3.5 text-amber-400" />
                    <span>برای اندازه‌گیری روی عکس کلیک کرده و بکشید</span>
                  </>
                )}
              </div>
            </div>

            {/* Zoom Controls */}
            <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1 bg-slate-900/90 border border-slate-700 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                aria-label="بزرگنمایی عکس"
                className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-200 flex items-center justify-center cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <span className="px-1.5 text-[11px] font-mono-code text-slate-300 tabular-nums">
                {toPersianDigits(Math.round(zoom * 100))}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
                aria-label="کوچک‌نمایی عکس"
                className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-200 flex items-center justify-center cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
            </div>

            {/* Live 3x Magnifier Loupe (Top-Left while dragging/aiming) */}
            {loupePoint && (
              <div className="absolute top-3 left-3 z-30 pointer-events-none">
                <div className="w-36 h-36 rounded-full overflow-hidden border-2 border-amber-400 shadow-2xl bg-slate-950 ring-4 ring-slate-950/60">
                  <canvas ref={loupeCanvasRef} width={144} height={144} className="w-full h-full block" />
                </div>
                <div className="text-center text-[10px] font-semibold text-amber-300 mt-1 bg-slate-950/80 rounded px-1.5 py-0.5">
                  ذره‌بین دقیق ۳×
                </div>
              </div>
            )}

            {/* Zoomable Photo Stage */}
            <div
              ref={stageRef}
              onPointerDown={handleStagePointerDown}
              style={{
                width: `${zoom * 100}%`,
                maxWidth: zoom === 1 ? '760px' : 'none',
              }}
              className={`relative inline-block touch-none ${
                activeTool === 'measure' ? 'cursor-crosshair' : 'cursor-default'
              }`}
            >
              <img
                ref={imgRef}
                src={photoDataUrl}
                alt={fullCode}
                draggable={false}
                referrerPolicy="no-referrer"
                onLoad={(e) => {
                  const el = e.currentTarget;
                  if (el.naturalWidth && el.naturalHeight) {
                    setImgSize({ w: el.naturalWidth, h: el.naturalHeight });
                  }
                }}
                className="w-full h-auto block rounded-lg shadow-xl pointer-events-none"
              />

              {/* Interactive SVG Calibration & Measurement Layer */}
              <svg
                viewBox={`0 0 ${imgSize.w} ${imgSize.h}`}
                className="absolute inset-0 w-full h-full overflow-visible"
              >
                {/* REFERENCE CALIBRATION OVERLAY */}
                {(showReference || activeTool === 'calibrate') && calibration.mode === 'linear' && (
                  <g>
                    <line
                      x1={calibration.p1.x * imgSize.w}
                      y1={calibration.p1.y * imgSize.h}
                      x2={calibration.p2.x * imgSize.w}
                      y2={calibration.p2.y * imgSize.h}
                      stroke="#0F172A"
                      strokeWidth={6 * scaleFactor}
                      strokeOpacity={0.75}
                    />
                    <line
                      x1={calibration.p1.x * imgSize.w}
                      y1={calibration.p1.y * imgSize.h}
                      x2={calibration.p2.x * imgSize.w}
                      y2={calibration.p2.y * imgSize.h}
                      stroke="#38BDF8"
                      strokeWidth={3 * scaleFactor}
                      strokeDasharray={`${8 * scaleFactor} ${5 * scaleFactor}`}
                    />
                    {/* Reference Label */}
                    {(() => {
                      const mx = ((calibration.p1.x + calibration.p2.x) / 2) * imgSize.w;
                      const my = ((calibration.p1.y + calibration.p2.y) / 2) * imgSize.h;
                      const refText = `مرجع: ${formatLength(calibration.realLengthMm, unit)}`;
                      const fs = Math.round(13 * scaleFactor);
                      const bw = Math.max(92 * scaleFactor, refText.length * fs * 0.62 + 16 * scaleFactor);
                      const bh = fs + 10 * scaleFactor;
                      return (
                        <g className="pointer-events-none">
                          <rect
                            x={mx - bw / 2}
                            y={my - bh - 10 * scaleFactor}
                            width={bw}
                            height={bh}
                            rx={5 * scaleFactor}
                            fill="#0C4A6E"
                            fillOpacity={0.94}
                            stroke="#38BDF8"
                            strokeWidth={1.5 * scaleFactor}
                          />
                          <text
                            x={mx}
                            y={my - bh / 2 - 10 * scaleFactor + fs * 0.34}
                            textAnchor="middle"
                            fill="#E0F2FE"
                            fontSize={fs}
                            fontWeight="700"
                            fontFamily="'JetBrains Mono', 'Vazirmatn', sans-serif"
                          >
                            {refText}
                          </text>
                        </g>
                      );
                    })()}

                    {/* Draggable Linear Calibration Endpoints */}
                    {(['p1', 'p2'] as const).map((endKey) => {
                      const pt = calibration[endKey];
                      return (
                        <g
                          key={endKey}
                          transform={`translate(${pt.x * imgSize.w}, ${pt.y * imgSize.h})`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            dragRef.current = { type: 'linear', end: endKey };
                            setLoupePoint(pt);
                          }}
                          className="cursor-grab active:cursor-grabbing"
                        >
                          <circle r={24 * scaleFactor} fill="transparent" />
                          <circle
                            r={10 * scaleFactor}
                            fill="#0284C7"
                            stroke="#FFFFFF"
                            strokeWidth={2.8 * scaleFactor}
                          />
                        </g>
                      );
                    })}
                  </g>
                )}

                {/* 4-POINT PERSPECTIVE CALIBRATION QUAD */}
                {(showReference || activeTool === 'calibrate') &&
                  calibration.mode === 'perspective' && (
                    <g>
                      <polygon
                        points={calibration.corners
                          .map((c) => `${c.x * imgSize.w},${c.y * imgSize.h}`)
                          .join(' ')}
                        fill="#38BDF8"
                        fillOpacity={0.14}
                        stroke="#38BDF8"
                        strokeWidth={2.6 * scaleFactor}
                      />
                      {/* Interior perspective verification grid */}
                      {perspectiveGridSegments.map((seg, idx) => (
                        <line
                          key={idx}
                          x1={seg.p1.x * imgSize.w}
                          y1={seg.p1.y * imgSize.h}
                          x2={seg.p2.x * imgSize.w}
                          y2={seg.p2.y * imgSize.h}
                          stroke="#38BDF8"
                          strokeOpacity={0.55}
                          strokeWidth={1.3 * scaleFactor}
                          strokeDasharray={`${5 * scaleFactor} ${4 * scaleFactor}`}
                          className="pointer-events-none"
                        />
                      ))}
                      {calibration.corners.map((c, idx) => (
                        <g
                          key={idx}
                          transform={`translate(${c.x * imgSize.w}, ${c.y * imgSize.h})`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            dragRef.current = {
                              type: 'perspective',
                              cornerIndex: idx as 0 | 1 | 2 | 3,
                            };
                            setLoupePoint(c);
                          }}
                          className="cursor-grab active:cursor-grabbing"
                        >
                          <circle r={24 * scaleFactor} fill="transparent" />
                          <circle
                            r={11 * scaleFactor}
                            fill="#0284C7"
                            stroke="#FFFFFF"
                            strokeWidth={2.8 * scaleFactor}
                          />
                          <text
                            x={0}
                            y={4 * scaleFactor}
                            textAnchor="middle"
                            fill="#FFFFFF"
                            fontSize={10 * scaleFactor}
                            fontWeight="700"
                            className="pointer-events-none"
                          >
                            {idx + 1}
                          </text>
                        </g>
                      ))}
                    </g>
                  )}

                {/* MEASUREMENT LINES */}
                {lines.map((line, index) => {
                  const x1 = line.p1.x * imgSize.w;
                  const y1 = line.p1.y * imgSize.h;
                  const x2 = line.p2.x * imgSize.w;
                  const y2 = line.p2.y * imgSize.h;
                  const mm = computeLineLengthMm(line, calibration, imgSize.w, imgSize.h);
                  const dimText = formatLength(mm, unit);
                  const displayLabel = line.label
                    ? `${line.label}: ${dimText}`
                    : `#${index + 1} · ${dimText}`;

                  const angle = Math.atan2(y2 - y1, x2 - x1);
                  const px = -Math.sin(angle) * 10 * scaleFactor;
                  const py = Math.cos(angle) * 10 * scaleFactor;
                  const mx = (x1 + x2) / 2;
                  const my = (y1 + y2) / 2;
                  const fs = Math.round(14 * scaleFactor);
                  const bw = Math.max(78 * scaleFactor, displayLabel.length * fs * 0.6 + 18 * scaleFactor);
                  const bh = fs + 12 * scaleFactor;
                  const bx = Math.max(6, Math.min(imgSize.w - bw - 6, mx - bw / 2));
                  const by = Math.max(6, Math.min(imgSize.h - bh - 6, my - bh - 9 * scaleFactor));

                  return (
                    <g key={line.id}>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="#0F172A"
                        strokeOpacity={0.85}
                        strokeWidth={5.5 * scaleFactor}
                        strokeLinecap="round"
                      />
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="#FACC15"
                        strokeWidth={2.8 * scaleFactor}
                        strokeLinecap="round"
                      />
                      <line
                        x1={x1 - px}
                        y1={y1 - py}
                        x2={x1 + px}
                        y2={y1 + py}
                        stroke="#FACC15"
                        strokeWidth={2.4 * scaleFactor}
                      />
                      <line
                        x1={x2 - px}
                        y1={y2 - py}
                        x2={x2 + px}
                        y2={y2 + py}
                        stroke="#FACC15"
                        strokeWidth={2.4 * scaleFactor}
                      />

                      {/* Dimension Pill */}
                      <g className="pointer-events-none">
                        <rect
                          x={bx}
                          y={by}
                          width={bw}
                          height={bh}
                          rx={5 * scaleFactor}
                          fill="#0F172A"
                          fillOpacity={0.93}
                          stroke="#FACC15"
                          strokeWidth={1.6 * scaleFactor}
                        />
                        <text
                          x={bx + bw / 2}
                          y={by + bh / 2 + fs * 0.34}
                          textAnchor="middle"
                          fill="#FEF08A"
                          fontSize={fs}
                          fontWeight="700"
                          fontFamily="'JetBrains Mono', 'Vazirmatn', sans-serif"
                        >
                          {displayLabel}
                        </text>
                      </g>

                      {/* Draggable Measurement Endpoints */}
                      {(['p1', 'p2'] as const).map((endKey) => {
                        const pt = line[endKey];
                        return (
                          <g
                            key={endKey}
                            transform={`translate(${pt.x * imgSize.w}, ${pt.y * imgSize.h})`}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              dragRef.current = { type: 'line', lineId: line.id, end: endKey };
                              setLoupePoint(pt);
                            }}
                            className="cursor-grab active:cursor-grabbing"
                          >
                            <circle r={22 * scaleFactor} fill="transparent" />
                            <circle
                              r={8.5 * scaleFactor}
                              fill="#FACC15"
                              stroke="#0F172A"
                              strokeWidth={2.4 * scaleFactor}
                            />
                          </g>
                        );
                      })}
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Right Control Panel (RTL Left/Bottom) */}
          <aside className="w-full lg:w-[340px] xl:w-[360px] bg-slate-900 border-t lg:border-t-0 lg:border-r border-slate-800 flex flex-col max-h-[42vh] lg:max-h-none overflow-y-auto shrink-0">
            {/* Mode Switcher */}
            <div className="p-4 border-b border-slate-800 space-y-2.5">
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTool('calibrate')}
                  className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    activeTool === 'calibrate'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  ۱. کالیبراسیون مقیاس
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTool('measure')}
                  className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    activeTool === 'measure'
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  ۲. رسم خطوط اندازه
                </button>
              </div>
            </div>

            {/* Calibration Controls */}
            <div className="p-4 border-b border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-200">نوع کالیبراسیون عکس</span>
                <button
                  type="button"
                  onClick={() => setShowReference((v) => !v)}
                  className="text-[11px] text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  {showReference ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showReference ? 'مخفی کردن مرجع' : 'نمایش مرجع'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (calibration.mode !== 'linear') {
                      setCalibration(createDefaultLinearCalibration());
                      setActiveTool('calibrate');
                    }
                  }}
                  className={`p-2.5 rounded-xl border text-right text-xs transition-colors cursor-pointer ${
                    calibration.mode === 'linear'
                      ? 'bg-sky-950/70 border-sky-500 text-sky-100'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="font-bold">خطی ۲ نقطه‌ای</div>
                  <div className="text-[10px] opacity-80 mt-0.5">عکس‌های روبه‌رو (سریع)</div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (calibration.mode !== 'perspective') {
                      setCalibration(createDefaultPerspectiveCalibration());
                      setActiveTool('calibrate');
                    }
                  }}
                  className={`p-2.5 rounded-xl border text-right text-xs transition-colors cursor-pointer ${
                    calibration.mode === 'perspective'
                      ? 'bg-sky-950/70 border-sky-500 text-sky-100'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div className="font-bold">۴ نقطه‌ای (پرسپکتیو)</div>
                  <div className="text-[10px] opacity-80 mt-0.5">عکس‌های زاویه‌دار</div>
                </button>
              </div>

              {calibration.mode === 'linear' ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-slate-300 shrink-0">طول واقعی مرجع:</label>
                    <input
                      type="number"
                      step={unit === 'cm' ? '0.1' : '1'}
                      min={0.1}
                      value={displayFromMm(calibration.realLengthMm)}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (val > 0) {
                          setCalibration({
                            ...calibration,
                            realLengthMm: mmFromDisplay(val),
                          });
                        }
                      }}
                      className="w-24 min-h-[36px] px-2.5 text-sm font-mono-code font-bold bg-slate-950 border border-slate-700 rounded-lg text-white text-center"
                    />
                    <span className="text-xs font-mono-code text-slate-400">{unit}</span>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[11px] text-slate-400">پیش‌فرض‌های سریع تاسیساتی:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {MEP_CALIBRATION_PRESETS.map((preset) => {
                        const active = Math.abs(calibration.realLengthMm - preset.mm) < 0.5;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              setCalibration({ ...calibration, realLengthMm: preset.mm })
                            }
                            className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                              active
                                ? 'bg-sky-600 text-white border-sky-500'
                                : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        عرض کادر ({unit})
                      </label>
                      <input
                        type="number"
                        step={unit === 'cm' ? '0.5' : '5'}
                        min={1}
                        value={displayFromMm(calibration.widthMm)}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (val > 0) {
                            setCalibration({
                              ...calibration,
                              widthMm: mmFromDisplay(val),
                            });
                          }
                        }}
                        className="w-full min-h-[36px] px-2.5 text-sm font-mono-code font-bold bg-slate-950 border border-slate-700 rounded-lg text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        ارتفاع کادر ({unit})
                      </label>
                      <input
                        type="number"
                        step={unit === 'cm' ? '0.5' : '5'}
                        min={1}
                        value={displayFromMm(calibration.heightMm)}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (val > 0) {
                            setCalibration({
                              ...calibration,
                              heightMm: mmFromDisplay(val),
                            });
                          }
                        }}
                        className="w-full min-h-[36px] px-2.5 text-sm font-mono-code font-bold bg-slate-950 border border-slate-700 rounded-lg text-white"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: '۲×۲ بلوک (۴۰×۴۰)', w: 400, h: 400 },
                      { label: '۳×۳ بلوک (۶۰×۶۰)', w: 600, h: 600 },
                      { label: 'داکت (۱۰۰×۱۰۰)', w: 1000, h: 1000 },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() =>
                          setCalibration({ ...calibration, widthMm: p.w, heightMm: p.h })
                        }
                        className="px-2 py-1 rounded-lg text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  {!perspectiveValid && (
                    <div className="p-2 rounded-lg bg-red-950/70 border border-red-700 text-[11px] text-red-200">
                      چهار گوشه کادر نباید روی هم بیفتند یا ضربدری شوند.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Recorded Measurement Lines List */}
            <div className="p-4 flex-1 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-200">
                  اندازه‌های ثبت‌شده ({toPersianDigits(lines.length)})
                </span>
                {activeTool !== 'measure' && (
                  <button
                    type="button"
                    onClick={() => setActiveTool('measure')}
                    className="text-xs font-semibold text-amber-400 hover:text-amber-300 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    رسم اندازه جدید
                  </button>
                )}
              </div>

              {lines.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-950/60 border border-dashed border-slate-700 text-center text-xs text-slate-400 leading-relaxed">
                  پس از تنظیم خط مرجع، وارد تب <strong>«۲. رسم خطوط اندازه»</strong> شوید و روی عکس بکشید تا فاصله دقیق محاسبه شود.
                </div>
              ) : (
                <div className="space-y-2">
                  {lines.map((line, idx) => {
                    const mm = computeLineLengthMm(line, calibration, imgSize.w, imgSize.h);
                    return (
                      <div
                        key={line.id}
                        className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono-code text-slate-400">
                            #{idx + 1}
                          </span>
                          <span className="font-mono-code text-sm font-bold text-amber-300">
                            {formatLength(mm, unit)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setLines((prev) => prev.filter((item) => item.id !== line.id))
                            }
                            aria-label="حذف این اندازه"
                            className="p-1 text-slate-500 hover:text-red-400 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={line.label || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLines((prev) =>
                              prev.map((item) =>
                                item.id === line.id ? { ...item, label: val } : item
                              )
                            );
                          }}
                          placeholder="عنوان اختیاری (مثلاً: فاصله تا دیوار)"
                          className="w-full px-2.5 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
