import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Compass,
  Home,
  Image as ImageIcon,
  Loader2,
  RotateCw,
  X,
} from 'lucide-react';
import {
  MEP_CATEGORIES,
  MEP_CATEGORY_LIST,
  type MepCategory,
  type UnitConfig,
} from '../types/asbuilt';
import {
  compressAndWatermarkPhoto,
  type ProcessedPhotoResult,
} from '../lib/imageWatermark';
import {
  formatFileSize,
  formatJalaliDateTime,
  toPersianDigits,
} from '../lib/projectFactory';
import { getDirectionPersianLabel, MepIcon } from './MepIcons';

interface PinCaptureModalProps {
  projectName: string;
  blockName: string;
  floorName: string;
  floorUnits: UnitConfig[];
  selectedUnitId: string;
  previewFullCode: string;
  angle: number;
  category: MepCategory;
  onChangeUnit: (unitId: string) => void;
  onChangeAngle: (angle: number) => void;
  onChangeCategory: (category: MepCategory) => void;
  onCancel: () => void;
  onSave: (payload: {
    unitId: string;
    angle: number;
    category: MepCategory;
    note: string;
    processedPhoto: ProcessedPhotoResult;
    createdAt: number;
    jalaliDate: string;
  }) => Promise<void>;
}

const QUICK_NOTES = [
  'فاصله لوله از گوشه دیوار ۴۰ سانتی‌متر',
  'مسیر کلکتور و شیرآلات اصلی',
  'انشعاب رایزر اصلی داخل داکت',
  'تقاطع لوله‌ها قبل از کف‌سازی',
];

export function PinCaptureModal({
  projectName,
  blockName,
  floorName,
  floorUnits,
  selectedUnitId,
  previewFullCode,
  angle,
  category,
  onChangeUnit,
  onChangeAngle,
  onChangeCategory,
  onCancel,
  onSave,
}: PinCaptureModalProps) {
  const [note, setNote] = useState('');
  const [rawFile, setRawFile] = useState<File | null>(null);
  const [processed, setProcessed] = useState<ProcessedPhotoResult | null>(null);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capturedAt] = useState(() => Date.now());

  const compassRef = useRef<HTMLDivElement>(null);
  const isRotatingRef = useRef(false);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const selectedUnit =
    floorUnits.find((u) => u.id === selectedUnitId) || floorUnits[0];
  const unitName = selectedUnit?.name || '';

  // Re-stamp watermark automatically when unit, category, note, angle, or rawFile changes
  useEffect(() => {
    if (!rawFile) {
      setProcessed(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setProcessing(true);
      setError(null);
      try {
        const result = await compressAndWatermarkPhoto(rawFile, {
          fullCode: previewFullCode,
          projectName,
          blockName,
          floorName,
          unitName,
          category,
          jalaliDateTime: formatJalaliDateTime(capturedAt),
          note,
          angle,
        });
        if (!cancelled) {
          setProcessed(result);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'خطا در پردازش عکس');
        }
      } finally {
        if (!cancelled) setProcessing(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    rawFile,
    category,
    note,
    angle,
    previewFullCode,
    projectName,
    blockName,
    floorName,
    unitName,
    capturedAt,
  ]);

  const updateAngleFromPointer = (clientX: number, clientY: number) => {
    const el = compassRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const deg = Math.round((Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI);
    const norm = ((deg % 360) + 360) % 360;
    onChangeAngle(norm);
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRawFile(file);
    e.target.value = '';
  };

  const handleSubmit = async () => {
    if (!processed || !selectedUnit) return;
    setSaving(true);
    try {
      await onSave({
        unitId: selectedUnit.id,
        angle,
        category,
        note: note.trim(),
        processedPhoto: processed,
        createdAt: capturedAt,
        jalaliDate: formatJalaliDateTime(capturedAt),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره اطلاعات');
      setSaving(false);
    }
  };

  const catMeta = MEP_CATEGORIES[category];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
      onClick={onCancel}
    >
      <div
        className="w-full md:max-w-xl bg-white rounded-t-3xl md:rounded-2xl border border-slate-200 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="md:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-2.5 mb-1 shrink-0" />

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">ثبت عکس در نقطه جدید</h2>
              <span className="font-mono-code text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md">
                {previewFullCode}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {blockName} · {floorName} · {unitName}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="بستن"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 overflow-y-auto space-y-5">
          {/* Step 1: Select Unit in Current Floor */}
          <div className="space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Home className="w-4 h-4 text-blue-700" />
              <span>شماره واحد / بخش در {floorName}</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {floorUnits.map((u) => {
                const active = u.id === selectedUnit?.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => onChangeUnit(u.id)}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{u.name}</span>
                    <span
                      className={`font-mono-code text-[10px] shrink-0 ${
                        active ? 'text-blue-100' : 'text-slate-400'
                      }`}
                    >
                      {u.code}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Camera Direction Dial */}
          <div className="flex flex-col sm:flex-row items-center gap-4 p-3.5 bg-slate-50 rounded-2xl border border-slate-200">
            <div
              ref={compassRef}
              onPointerDown={(e) => {
                isRotatingRef.current = true;
                (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                updateAngleFromPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (!isRotatingRef.current) return;
                updateAngleFromPointer(e.clientX, e.clientY);
              }}
              onPointerUp={() => {
                isRotatingRef.current = false;
              }}
              className="relative w-28 h-28 rounded-full bg-white border-2 border-slate-300 shadow-inner shrink-0 touch-none cursor-pointer flex items-center justify-center"
              title="انگشت یا ماوس را روی دایره بچرخانید تا جهت دید دوربین تنظیم شود"
            >
              <span className="absolute top-1.5 text-[10px] font-semibold text-slate-400 select-none">
                بالا
              </span>
              <span className="absolute bottom-1.5 text-[10px] font-semibold text-slate-400 select-none">
                پایین
              </span>
              <span className="absolute right-1.5 text-[10px] font-semibold text-slate-400 select-none">
                راست
              </span>
              <span className="absolute left-1.5 text-[10px] font-semibold text-slate-400 select-none">
                چپ
              </span>
              <svg viewBox="-50 -50 100 100" className="w-24 h-24 pointer-events-none">
                <g transform={`rotate(${angle})`}>
                  <path
                    d="M 0 0 L 42 -18 A 45 45 0 0 1 42 18 Z"
                    fill={catMeta.color}
                    fillOpacity={0.28}
                  />
                  <line
                    x1={0}
                    y1={0}
                    x2={36}
                    y2={0}
                    stroke={catMeta.color}
                    strokeWidth={3.5}
                    strokeLinecap="round"
                  />
                  <polygon points="43,0 32,-6 32,6" fill={catMeta.color} />
                </g>
                <circle r={7} fill={catMeta.color} stroke="#FFFFFF" strokeWidth={2} />
              </svg>
            </div>

            <div className="flex-1 w-full space-y-2.5 text-center sm:text-right">
              <div className="flex items-center justify-center sm:justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                  <Compass className="w-4 h-4 text-blue-700" />
                  جهت دید دوربین روی نقشه
                </span>
                <span className="text-xs text-slate-600 tabular-nums">
                  {getDirectionPersianLabel(angle)} ({toPersianDigits(angle)}°)
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={359}
                value={angle}
                onChange={(e) => onChangeAngle(Number(e.target.value))}
                className="w-full accent-blue-700 cursor-pointer"
                aria-label="زاویه دوربین"
              />
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { label: 'بالا', deg: 270 },
                  { label: 'راست', deg: 0 },
                  { label: 'پایین', deg: 90 },
                  { label: 'چپ', deg: 180 },
                ].map((preset) => (
                  <button
                    key={preset.deg}
                    type="button"
                    onClick={() => onChangeAngle(preset.deg)}
                    className={`py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      Math.abs(angle - preset.deg) < 15
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Step 3: MEP System Type */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-800">
              نوع تاسیسات (رنگ پین و برچسب عکس)
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {MEP_CATEGORY_LIST.map((item) => {
                const active = category === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeCategory(item.id)}
                    style={
                      active
                        ? {
                            backgroundColor: item.softBg,
                            borderColor: item.color,
                            color: item.textColor,
                          }
                        : undefined
                    }
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                      active
                        ? 'ring-1 ring-inset'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0 text-white"
                      style={{ backgroundColor: item.color }}
                    >
                      <MepIcon category={item.id} className="w-3.5 h-3.5" />
                    </span>
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 4: Technical Note */}
          <div className="space-y-2">
            <label htmlFor="pin-note-input" className="block text-xs font-bold text-slate-800">
              توضیح فنی کوتاه (اختیاری — روی عکس هم چاپ می‌شود)
            </label>
            <input
              id="pin-note-input"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثلاً: فاصله لوله از گوشه دیوار ۴۰ سانتی‌متر"
              className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
            <div className="flex flex-wrap gap-1.5">
              {QUICK_NOTES.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => setNote(phrase)}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors cursor-pointer"
                >
                  + {phrase}
                </button>
              ))}
            </div>
          </div>

          {/* Step 5: Camera / Gallery Capture */}
          <div className="space-y-2.5">
            <label className="block text-xs font-bold text-slate-800">
              ثبت تصویر (فشرده‌سازی و حک واترمارک خودکار)
            </label>

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileSelected}
              className="hidden"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileSelected}
              className="hidden"
            />

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="min-h-[48px] px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>دوربین گوشی</span>
              </button>
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="min-h-[48px] px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" />
                <span>انتخاب از گالری</span>
              </button>
            </div>

            {processing && (
              <div className="flex items-center justify-center gap-2 py-6 text-xs text-blue-700 bg-slate-50 rounded-xl border border-slate-200">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>در حال فشرده‌سازی هوشمند و حک کد موقعیت روی عکس...</span>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}

            {processed && !processing && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>پیش‌نمایش عکس واترمارک‌شده</span>
                  <span className="tabular-nums">
                    حجم بهینه: {formatFileSize(processed.sizeBytes)}
                  </span>
                </div>
                <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-950">
                  <img
                    src={processed.dataUrl}
                    alt="پیش‌نمایش عکس ثبت‌شده"
                    referrerPolicy="no-referrer"
                    className="w-full max-h-64 object-contain"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="text-xs text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  گرفتن مجدد عکس
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer CTA */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-200/70 rounded-xl transition-colors cursor-pointer"
          >
            انصراف
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!processed || processing || saving}
            className="min-h-[44px] px-6 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-sm font-semibold rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>ذخیره در آرشیو نقشه</span>
          </button>
        </div>
      </div>
    </div>
  );
}
