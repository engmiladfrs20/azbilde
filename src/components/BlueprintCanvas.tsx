import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  FileUp,
  LayoutTemplate,
  Maximize2,
  Move,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  MEP_CATEGORIES,
  type MepCategory,
  type PinRecord,
  type PlanGroup,
  type StoredPlanAsset,
} from '../types/asbuilt';
import { toPersianDigits } from '../lib/projectFactory';

interface DraftPin {
  x: number;
  y: number;
  angle: number;
  category: MepCategory;
}

interface PinInteractionState {
  pinId: string;
  mode: 'pending' | 'move' | 'rotate';
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origAngle: number;
  currentX: number;
  currentY: number;
  currentAngle: number;
}

interface PlacementDragState {
  x: number;
  y: number;
  angle: number;
  startClientX: number;
  startClientY: number;
  aimed: boolean;
}

interface BlueprintCanvasProps {
  planAsset: StoredPlanAsset | null;
  planGroup: PlanGroup | null;
  sharedFloorNames: string[];
  pins: PinRecord[];
  showWholeFloor: boolean;
  isPlacementMode: boolean;
  draftPin: DraftPin | null;
  selectedPinId: string | null;
  onPlacePoint: (x: number, y: number, initialAngle?: number) => void;
  onSelectPin: (pin: PinRecord) => void;
  onUpdatePinTransform: (
    pinId: string,
    patch: { x?: number; y?: number; angle?: number }
  ) => void;
  onOpenUploadPlan: () => void;
  onLoadSamplePlan: () => void;
}

function clamp(val: number, min: number, max: number) {
  return Math.max(min, Math.min(max, val));
}

export function BlueprintCanvas({
  planAsset,
  planGroup,
  sharedFloorNames,
  pins,
  showWholeFloor,
  isPlacementMode,
  draftPin,
  selectedPinId,
  onPlacePoint,
  onSelectPin,
  onUpdatePinTransform,
  onOpenUploadPlan,
  onLoadSamplePlan,
}: BlueprintCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });
  const [isDraggingMap, setIsDraggingMap] = useState(false);

  // Interactive pin move / rotate state
  const [pinInteraction, setPinInteraction] = useState<PinInteractionState | null>(null);
  const pinInteractionRef = useRef<PinInteractionState | null>(null);
  const holdTimerRef = useRef<number | null>(null);

  // Placement click-hold-drag to aim initial direction right on map
  const [placementDrag, setPlacementDrag] = useState<PlacementDragState | null>(null);
  const placementDragRef = useRef<PlacementDragState | null>(null);

  const mapPanStartRef = useRef<{
    x: number;
    y: number;
    tx: number;
    ty: number;
    moved: boolean;
  } | null>(null);

  const pinchRef = useRef<{
    distance: number;
    scale: number;
    midX: number;
    midY: number;
    tx: number;
    ty: number;
  } | null>(null);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const fitToView = useCallback(() => {
    const container = containerRef.current;
    if (!container || !planAsset) {
      setScale(1);
      setTranslate({ x: 0, y: 0 });
      return;
    }
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (!cw || !ch) return;

    const padding = cw < 640 ? 20 : 48;
    const availW = Math.max(120, cw - padding * 2);
    const availH = Math.max(120, ch - padding * 2);

    const fitScale = Math.min(availW / planAsset.width, availH / planAsset.height, 1.5);
    const clampedScale = clamp(fitScale, 0.15, 2);
    const tx = (cw - planAsset.width * clampedScale) / 2;
    const ty = (ch - planAsset.height * clampedScale) / 2;

    setScale(clampedScale);
    setTranslate({ x: tx, y: ty });
  }, [planAsset]);

  useEffect(() => {
    fitToView();
    const handleResize = () => fitToView();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [fitToView, planAsset?.key]);

  const convertClientToPlanPercent = useCallback((clientX: number, clientY: number) => {
    const contentEl = contentRef.current;
    if (!contentEl) return null;
    const rect = contentEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const xPct = clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
    const yPct = clamp(((clientY - rect.top) / rect.height) * 100, 0, 100);
    return {
      x: Math.round(xPct * 100) / 100,
      y: Math.round(yPct * 100) / 100,
    };
  }, []);

  const computeAngleToClientPoint = useCallback(
    (pinXPercent: number, pinYPercent: number, clientX: number, clientY: number): number | null => {
      const contentEl = contentRef.current;
      if (!contentEl) return null;
      const rect = contentEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const pinScreenX = rect.left + (pinXPercent / 100) * rect.width;
      const pinScreenY = rect.top + (pinYPercent / 100) * rect.height;
      const dx = clientX - pinScreenX;
      const dy = clientY - pinScreenY;
      if (Math.hypot(dx, dy) < 6) return null;
      const deg = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
      return ((deg % 360) + 360) % 360;
    },
    []
  );

  // Global pointer tracking for active pin drag / hold-to-rotate / arrow-tip rotate
  useEffect(() => {
    if (!pinInteraction) return;

    const handlePointerMove = (e: PointerEvent) => {
      const current = pinInteractionRef.current;
      if (!current) return;

      const distMoved = Math.hypot(
        e.clientX - current.startClientX,
        e.clientY - current.startClientY
      );

      // If still in 'pending' (within 300ms hold window) and user dragged > 6px -> switch to Move mode!
      if (current.mode === 'pending') {
        if (distMoved > 6) {
          clearHoldTimer();
          const pt = convertClientToPlanPercent(e.clientX, e.clientY);
          const nextState: PinInteractionState = {
            ...current,
            mode: 'move',
            currentX: pt ? pt.x : current.currentX,
            currentY: pt ? pt.y : current.currentY,
          };
          pinInteractionRef.current = nextState;
          setPinInteraction(nextState);
        }
        return;
      }

      if (current.mode === 'move') {
        const pt = convertClientToPlanPercent(e.clientX, e.clientY);
        if (!pt) return;
        const nextState: PinInteractionState = {
          ...current,
          currentX: pt.x,
          currentY: pt.y,
        };
        pinInteractionRef.current = nextState;
        setPinInteraction(nextState);
        return;
      }

      if (current.mode === 'rotate') {
        const nextAngle = computeAngleToClientPoint(
          current.currentX,
          current.currentY,
          e.clientX,
          e.clientY
        );
        if (nextAngle === null) return;
        const nextState: PinInteractionState = {
          ...current,
          currentAngle: nextAngle,
        };
        pinInteractionRef.current = nextState;
        setPinInteraction(nextState);
      }
    };

    const handlePointerUp = () => {
      clearHoldTimer();
      const finished = pinInteractionRef.current;
      pinInteractionRef.current = null;
      setPinInteraction(null);
      if (!finished) return;

      if (finished.mode === 'pending') {
        // Short click/tap without moving -> open pin detail modal
        const targetPin = pins.find((p) => p.id === finished.pinId);
        if (targetPin) {
          onSelectPin(targetPin);
        }
      } else if (finished.mode === 'move') {
        if (
          finished.currentX !== finished.origX ||
          finished.currentY !== finished.origY
        ) {
          onUpdatePinTransform(finished.pinId, {
            x: finished.currentX,
            y: finished.currentY,
          });
        }
      } else if (finished.mode === 'rotate') {
        if (finished.currentAngle !== finished.origAngle) {
          onUpdatePinTransform(finished.pinId, {
            angle: finished.currentAngle,
          });
        }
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
  }, [
    pinInteraction !== null,
    clearHoldTimer,
    convertClientToPlanPercent,
    computeAngleToClientPoint,
    pins,
    onSelectPin,
    onUpdatePinTransform,
  ]);

  // Global pointer tracking for placement click-and-drag aiming
  useEffect(() => {
    if (!placementDrag) return;

    const handlePointerMove = (e: PointerEvent) => {
      const current = placementDragRef.current;
      if (!current) return;
      const dist = Math.hypot(
        e.clientX - current.startClientX,
        e.clientY - current.startClientY
      );
      if (dist > 10) {
        const nextAngle = computeAngleToClientPoint(
          current.x,
          current.y,
          e.clientX,
          e.clientY
        );
        if (nextAngle !== null) {
          const updated: PlacementDragState = {
            ...current,
            angle: nextAngle,
            aimed: true,
          };
          placementDragRef.current = updated;
          setPlacementDrag(updated);
        }
      }
    };

    const handlePointerUp = () => {
      const finished = placementDragRef.current;
      placementDragRef.current = null;
      setPlacementDrag(null);
      if (finished) {
        onPlacePoint(finished.x, finished.y, finished.aimed ? finished.angle : 270);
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
  }, [placementDrag !== null, computeAngleToClientPoint, onPlacePoint]);

  const startPinCenterPointerDown = (e: React.PointerEvent, pin: PinRecord) => {
    if (isPlacementMode || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    clearHoldTimer();

    const initial: PinInteractionState = {
      pinId: pin.id,
      mode: 'pending',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: pin.x,
      origY: pin.y,
      origAngle: pin.angle,
      currentX: pin.x,
      currentY: pin.y,
      currentAngle: pin.angle,
    };

    pinInteractionRef.current = initial;
    setPinInteraction(initial);

    // Hold click/touch for 300ms on a pin to enter Direct 360° Rotate Mode!
    holdTimerRef.current = window.setTimeout(() => {
      const cur = pinInteractionRef.current;
      if (cur && cur.pinId === pin.id && cur.mode === 'pending') {
        const rotateState: PinInteractionState = {
          ...cur,
          mode: 'rotate',
        };
        pinInteractionRef.current = rotateState;
        setPinInteraction(rotateState);
      }
    }, 300);
  };

  const startPinRotateHandlePointerDown = (e: React.PointerEvent, pin: PinRecord) => {
    if (isPlacementMode || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    clearHoldTimer();

    const initial: PinInteractionState = {
      pinId: pin.id,
      mode: 'rotate',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: pin.x,
      origY: pin.y,
      origAngle: pin.angle,
      currentX: pin.x,
      currentY: pin.y,
      currentAngle: pin.angle,
    };

    pinInteractionRef.current = initial;
    setPinInteraction(initial);
  };

  const zoomAroundCenter = useCallback((factor: number) => {
    const container = containerRef.current;
    if (!container) return;
    const cx = container.clientWidth / 2;
    const cy = container.clientHeight / 2;
    setScale((prevScale) => {
      const nextScale = clamp(prevScale * factor, 0.15, 5);
      const ratio = nextScale / prevScale;
      setTranslate((prev) => ({
        x: cx - (cx - prev.x) * ratio,
        y: cy - (cy - prev.y) * ratio,
      }));
      return nextScale;
    });
  }, []);

  const handleWheel = (e: React.WheelEvent) => {
    if (!planAsset) return;
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;

    const factor = e.deltaY < 0 ? 1.14 : 0.88;
    setScale((prevScale) => {
      const nextScale = clamp(prevScale * factor, 0.15, 5);
      const ratio = nextScale / prevScale;
      setTranslate((prev) => ({
        x: cursorX - (cursorX - prev.x) * ratio,
        y: cursorY - (cursorY - prev.y) * ratio,
      }));
      return nextScale;
    });
  };

  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (!planAsset || pinInteractionRef.current) return;

    // In placement mode: press down places point & dragging aims camera direction live!
    if (isPlacementMode && e.button === 0) {
      const pt = convertClientToPlanPercent(e.clientX, e.clientY);
      if (!pt) return;
      e.preventDefault();
      const nextPlacement: PlacementDragState = {
        x: pt.x,
        y: pt.y,
        angle: 270,
        startClientX: e.clientX,
        startClientY: e.clientY,
        aimed: false,
      };
      placementDragRef.current = nextPlacement;
      setPlacementDrag(nextPlacement);
      return;
    }

    // Normal mouse pan
    if (e.pointerType === 'mouse' && e.button === 0) {
      setIsDraggingMap(true);
      mapPanStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        tx: translate.x,
        ty: translate.y,
        moved: false,
      };
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!mapPanStartRef.current || pinInteractionRef.current || placementDragRef.current) return;
    const dx = e.clientX - mapPanStartRef.current.x;
    const dy = e.clientY - mapPanStartRef.current.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      mapPanStartRef.current.moved = true;
    }
    setTranslate({
      x: mapPanStartRef.current.tx + dx,
      y: mapPanStartRef.current.ty + dy,
    });
  };

  const handleMouseUp = () => {
    mapPanStartRef.current = null;
    setIsDraggingMap(false);
  };

  // Touch pan & two-finger pinch zoom (when not dragging/rotating a pin or placing)
  const handleTouchStart = (e: React.TouchEvent) => {
    if (!planAsset || pinInteractionRef.current || isPlacementMode) return;
    if (e.touches.length === 1) {
      const t = e.touches[0];
      pinchRef.current = null;
      mapPanStartRef.current = {
        x: t.clientX,
        y: t.clientY,
        tx: translate.x,
        ty: translate.y,
        moved: false,
      };
    } else if (e.touches.length === 2) {
      mapPanStartRef.current = null;
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const container = containerRef.current;
      const rect = container?.getBoundingClientRect();
      const midX = (t1.clientX + t2.clientX) / 2 - (rect?.left || 0);
      const midY = (t1.clientY + t2.clientY) / 2 - (rect?.top || 0);
      pinchRef.current = {
        distance: dist,
        scale,
        midX,
        midY,
        tx: translate.x,
        ty: translate.y,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!planAsset || pinInteractionRef.current || isPlacementMode) return;
    if (e.touches.length === 1 && mapPanStartRef.current) {
      const t = e.touches[0];
      const dx = t.clientX - mapPanStartRef.current.x;
      const dy = t.clientY - mapPanStartRef.current.y;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
        mapPanStartRef.current.moved = true;
      }
      setTranslate({
        x: mapPanStartRef.current.tx + dx,
        y: mapPanStartRef.current.ty + dy,
      });
    } else if (e.touches.length === 2 && pinchRef.current) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const nextScale = clamp(
        pinchRef.current.scale * (dist / Math.max(10, pinchRef.current.distance)),
        0.15,
        5
      );
      const ratio = nextScale / pinchRef.current.scale;
      setScale(nextScale);
      setTranslate({
        x: pinchRef.current.midX - (pinchRef.current.midX - pinchRef.current.tx) * ratio,
        y: pinchRef.current.midY - (pinchRef.current.midY - pinchRef.current.ty) * ratio,
      });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length === 0) {
      mapPanStartRef.current = null;
      pinchRef.current = null;
    }
  };

  if (!planAsset) {
    return (
      <div className="relative flex-1 flex flex-col items-center justify-center p-6 drafting-grid min-h-[380px]">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center mx-auto mb-4">
            <FileUp className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold text-slate-900 mb-2">
            هنوز نقشه‌ای برای این تیپ بارگذاری نشده است
          </h3>
          <p className="text-sm text-slate-600 leading-relaxed mb-4">
            {planGroup ? (
              <>
                با یک بار آپلود فایل PDF یا تصویر برای{' '}
                <span className="font-semibold text-slate-900">{planGroup.name}</span>، این نقشه
                برای{' '}
                <span className="font-semibold text-slate-900">
                  {sharedFloorNames.join('، ')}
                </span>{' '}
                فعال می‌شود و نقاط هر طبقه کاملاً جداگانه ذخیره می‌گردند.
              </>
            ) : (
              'ابتدا نقشه PDF یا تصویر این طبقه را بارگذاری کنید.'
            )}
          </p>

          <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
            <button
              type="button"
              onClick={onOpenUploadPlan}
              className="min-h-[44px] px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
              آپلود نقشه PDF یا تصویر
            </button>
            <button
              type="button"
              onClick={onLoadSamplePlan}
              className="min-h-[44px] px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-sm font-medium rounded-xl transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <LayoutTemplate className="w-4 h-4" />
              بارگذاری نقشه نمونه
            </button>
          </div>
        </div>
      </div>
    );
  }

  const invScale = clamp(1 / Math.sqrt(Math.max(0.25, scale)), 0.55, 1.85);
  const zoomPercent = Math.round(scale * 100);
  const activeModeBanner =
    pinInteraction?.mode === 'rotate'
      ? {
          icon: <RotateCw className="w-4 h-4 shrink-0" />,
          text: `در حال چرخش زاویه دید (${toPersianDigits(pinInteraction.currentAngle)}°) — رها کنید تا ذخیره شود`,
          bg: 'bg-slate-900 text-white',
        }
      : pinInteraction?.mode === 'move'
      ? {
          icon: <Move className="w-4 h-4 shrink-0" />,
          text: 'در حال جابه‌جایی نقطه روی نقشه — رها کنید تا ذخیره شود',
          bg: 'bg-slate-900 text-white',
        }
      : isPlacementMode
      ? {
          icon: <Crosshair className="w-4 h-4 shrink-0" />,
          text: placementDrag
            ? `تنظیم جهت دوربین (${toPersianDigits(placementDrag.angle)}°) — رها کنید`
            : 'روی نقشه کلیک کنید (یا نگه دارید و بکشید تا جهت دوربین تنظیم شود)',
          bg: 'bg-blue-700 text-white',
        }
      : null;

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handleStagePointerDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className={`relative flex-1 overflow-hidden select-none touch-none drafting-grid ${
        isPlacementMode
          ? 'cursor-crosshair'
          : pinInteraction?.mode === 'move'
          ? 'cursor-move'
          : pinInteraction?.mode === 'rotate'
          ? 'cursor-grabbing'
          : isDraggingMap
          ? 'cursor-grabbing'
          : 'cursor-grab'
      }`}
    >
      {/* Active Gesture / Placement Floating Banner */}
      {activeModeBanner && (
        <div
          className={`absolute top-3 left-1/2 -translate-x-1/2 z-20 pointer-events-none px-4 py-2 text-xs sm:text-sm font-medium rounded-xl shadow-md flex items-center gap-2 whitespace-nowrap ${activeModeBanner.bg}`}
        >
          {activeModeBanner.icon}
          <span>{activeModeBanner.text}</span>
        </div>
      )}

      {/* Subtle Interactive Map Guide (Desktop Bottom-Right in RTL, only when pins exist and idle) */}
      {!activeModeBanner && pins.length > 0 && (
        <div className="hidden md:flex absolute bottom-4 right-4 z-20 pointer-events-none items-center gap-3 px-3.5 py-2 bg-white/92 backdrop-blur-xs border border-slate-200 rounded-xl text-[11px] text-slate-600 shadow-xs">
          <span className="inline-flex items-center gap-1">
            <Move className="w-3.5 h-3.5 text-slate-500" />
            کشیدن نقطه: جابه‌جایی
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="inline-flex items-center gap-1">
            <RotateCw className="w-3.5 h-3.5 text-blue-700" />
            نگه داشتن کلیک روی نقطه یا کشیدن نوک فلش: تغییر زاویه
          </span>
        </div>
      )}

      {/* Zoom & Plan Utility Controls (Bottom-Left in RTL) */}
      <div
        className="absolute bottom-4 left-4 z-20 flex items-center gap-1 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl p-1 shadow-sm"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => zoomAroundCenter(1.25)}
          aria-label="بزرگنمایی"
          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <span className="px-1.5 text-xs font-mono-code text-slate-600 tabular-nums select-none">
          {toPersianDigits(zoomPercent)}%
        </span>
        <button
          type="button"
          onClick={() => zoomAroundCenter(0.8)}
          aria-label="کوچک‌نمایی"
          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <div className="w-px h-5 bg-slate-200 mx-0.5" />
        <button
          type="button"
          onClick={fitToView}
          aria-label="تنظیم در کادر"
          title="تنظیم نقشه در کادر"
          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>

      {/* Replace Plan Quick Button (Top-Left in RTL) */}
      <div
        className="absolute top-3 left-3 z-20"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onOpenUploadPlan}
          className="min-h-[38px] px-3 py-1.5 bg-white/95 hover:bg-white text-slate-700 border border-slate-200 rounded-xl text-xs font-medium shadow-sm flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
        >
          <FileUp className="w-3.5 h-3.5 text-blue-700" />
          <span>تغییر نقشه</span>
        </button>
      </div>

      {/* Transformed Blueprint Stage */}
      <div
        ref={contentRef}
        style={{
          width: planAsset.width,
          height: planAsset.height,
          transform: `translate3d(${translate.x}px, ${translate.y}px, 0) scale(${scale})`,
          transformOrigin: '0 0',
        }}
        className="absolute top-0 left-0 bg-white shadow-lg ring-1 ring-slate-300/80"
      >
        <img
          src={planAsset.dataUrl}
          alt={planGroup?.name || 'نقشه معماری طبقه'}
          draggable={false}
          referrerPolicy="no-referrer"
          className="w-full h-full block pointer-events-none select-none"
        />

        {/* Crisp Vector Pins Layer */}
        <svg
          viewBox={`0 0 ${planAsset.width} ${planAsset.height}`}
          className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
        >
          {pins.map((pin) => {
            const isInteracting = pinInteraction?.pinId === pin.id;
            const liveX = isInteracting ? pinInteraction.currentX : pin.x;
            const liveY = isInteracting ? pinInteraction.currentY : pin.y;
            const liveAngle = isInteracting ? pinInteraction.currentAngle : pin.angle;

            const cx = (liveX / 100) * planAsset.width;
            const cy = (liveY / 100) * planAsset.height;
            const cat = MEP_CATEGORIES[pin.category];
            const isSelected = selectedPinId === pin.id;
            const isRotatingThis = isInteracting && pinInteraction.mode === 'rotate';
            const isMovingThis = isInteracting && pinInteraction.mode === 'move';
            const label = showWholeFloor ? pin.unitShortCode : pin.shortCode;
            const unitScale = Math.max(0.8, planAsset.width / 1500) * invScale;

            return (
              <g
                key={pin.id}
                transform={`translate(${cx}, ${cy}) scale(${unitScale})`}
                className="pointer-events-auto"
              >
                {/* Live Compass Ring when Rotating this Pin */}
                {isRotatingThis && (
                  <g className="pointer-events-none">
                    <circle
                      r={62}
                      fill={cat.color}
                      fillOpacity={0.08}
                      stroke={cat.color}
                      strokeWidth={2}
                      strokeDasharray="6 4"
                    />
                    <g transform="translate(0, 44)">
                      <rect
                        x={-26}
                        y={-11}
                        width={52}
                        height={21}
                        rx={6}
                        fill="#0F172A"
                      />
                      <text
                        x={0}
                        y={3.5}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize="12"
                        fontWeight="700"
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        {liveAngle}°
                      </text>
                    </g>
                  </g>
                )}

                {/* Subtle Move Target Crosshair when Moving this Pin */}
                {isMovingThis && (
                  <g className="pointer-events-none" opacity={0.85}>
                    <circle
                      r={28}
                      fill="none"
                      stroke="#0F172A"
                      strokeWidth={2}
                      strokeDasharray="4 3"
                    />
                  </g>
                )}

                {/* Directional FOV Cone + Arrow + Draggable Tip Rotate Knob */}
                <g transform={`rotate(${liveAngle})`}>
                  <path
                    d="M 0 0 L 58 -26 A 64 64 0 0 1 58 26 Z"
                    fill={cat.color}
                    fillOpacity={isSelected || isRotatingThis ? 0.36 : 0.22}
                    stroke={cat.color}
                    strokeWidth={1.6}
                    strokeOpacity={0.75}
                    className="pointer-events-none"
                  />
                  <line
                    x1={0}
                    y1={0}
                    x2={44}
                    y2={0}
                    stroke={cat.color}
                    strokeWidth={3}
                    strokeLinecap="round"
                    className="pointer-events-none"
                  />
                  <polygon
                    points="48,0 38,-6 38,6"
                    fill={cat.color}
                    className="pointer-events-none"
                  />

                  {/* Interactive Rotate Knob right on the Arrow Tip */}
                  {!isPlacementMode && (
                    <g
                      transform="translate(52, 0)"
                      onPointerDown={(e) => startPinRotateHandlePointerDown(e, pin)}
                      onMouseDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      className="cursor-grab active:cursor-grabbing"
                    >
                      <title>بکشید تا زاویه دوربین تغییر کند</title>
                      {/* Generous invisible hit circle for easy mouse & touch grabbing */}
                      <circle r={16} fill="transparent" />
                      <circle
                        r={isRotatingThis ? 8.5 : 6.5}
                        fill="#FFFFFF"
                        stroke={cat.color}
                        strokeWidth={2.5}
                      />
                      <circle r={2.5} fill={cat.color} />
                    </g>
                  )}
                </g>

                {/* Selection ring */}
                {isSelected && !isInteracting && (
                  <circle
                    r={23}
                    fill="none"
                    stroke="#0F172A"
                    strokeWidth={2.5}
                    strokeDasharray="4 3"
                    className="pointer-events-none"
                  />
                )}

                {/* Center Pin Body (Click: Inspect · Drag: Move · Hold 300ms: Rotate) */}
                <g
                  onPointerDown={(e) => startPinCenterPointerDown(e, pin)}
                  onMouseDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  className={isPlacementMode ? 'pointer-events-none' : 'cursor-move'}
                >
                  <title>کلیک: مشاهده جزئیات | کشیدن: جابه‌جایی | نگه داشتن کلیک: تغییر زاویه</title>
                  <circle
                    r={16}
                    fill={cat.color}
                    stroke={isInteracting ? '#0F172A' : '#FFFFFF'}
                    strokeWidth={3}
                  />

                  {showWholeFloor ? (
                    <g transform="translate(0, -29)" className="pointer-events-none">
                      <rect
                        x={-28}
                        y={-11}
                        width={56}
                        height={20}
                        rx={5}
                        fill="#0F172A"
                        fillOpacity={0.92}
                      />
                      <text
                        x={0}
                        y={3}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize="11.5"
                        fontWeight="700"
                        fontFamily="'JetBrains Mono', monospace"
                      >
                        {label}
                      </text>
                    </g>
                  ) : (
                    <text
                      x={0}
                      y={4.5}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="12.5"
                      fontWeight="700"
                      fontFamily="'JetBrains Mono', monospace"
                      className="pointer-events-none"
                    >
                      {label}
                    </text>
                  )}
                </g>
              </g>
            );
          })}

          {/* Live Placement Drag Aim Preview (before modal opens) */}
          {placementDrag && (
            <g
              transform={`translate(${(placementDrag.x / 100) * planAsset.width}, ${
                (placementDrag.y / 100) * planAsset.height
              }) scale(${Math.max(0.8, planAsset.width / 1500) * invScale})`}
            >
              <circle
                r={64}
                fill="#1D4ED8"
                fillOpacity={0.08}
                stroke="#1D4ED8"
                strokeWidth={2}
                strokeDasharray="6 4"
              />
              <g transform={`rotate(${placementDrag.angle})`}>
                <path
                  d="M 0 0 L 72 -32 A 78 78 0 0 1 72 32 Z"
                  fill="#1D4ED8"
                  fillOpacity={0.32}
                  stroke="#1D4ED8"
                  strokeWidth={2}
                />
                <line x1={0} y1={0} x2={56} y2={0} stroke="#1D4ED8" strokeWidth={3.5} />
                <polygon points="62,0 50,-7 50,7" fill="#1D4ED8" />
              </g>
              <circle r={16} fill="#1D4ED8" stroke="#FFFFFF" strokeWidth={3} />
              <circle r={5} fill="#FFFFFF" />
            </g>
          )}

          {/* Draft Pin Preview while Capture Modal is open */}
          {draftPin && (
            <g
              transform={`translate(${(draftPin.x / 100) * planAsset.width}, ${
                (draftPin.y / 100) * planAsset.height
              }) scale(${Math.max(0.8, planAsset.width / 1500) * invScale})`}
            >
              <g transform={`rotate(${draftPin.angle})`}>
                <path
                  d="M 0 0 L 72 -32 A 78 78 0 0 1 72 32 Z"
                  fill={MEP_CATEGORIES[draftPin.category].color}
                  fillOpacity={0.35}
                  stroke={MEP_CATEGORIES[draftPin.category].color}
                  strokeWidth={2}
                />
                <line
                  x1={0}
                  y1={0}
                  x2={56}
                  y2={0}
                  stroke={MEP_CATEGORIES[draftPin.category].color}
                  strokeWidth={3.5}
                />
                <polygon
                  points="62,0 50,-7 50,7"
                  fill={MEP_CATEGORIES[draftPin.category].color}
                />
              </g>
              <circle
                r={18}
                fill={MEP_CATEGORIES[draftPin.category].color}
                stroke="#0F172A"
                strokeWidth={3}
              />
              <circle r={5} fill="#FFFFFF" />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
