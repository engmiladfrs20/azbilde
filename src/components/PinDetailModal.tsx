import React, { useEffect, useState } from 'react';
import {
  Check,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Maximize2,
  MapPin,
  Ruler,
  Trash2,
  X,
} from 'lucide-react';
import {
  MEP_CATEGORIES,
  MEP_CATEGORY_LIST,
  type MepCategory,
  type PhotoMeasurementData,
  type PinRecord,
  type UnitConfig,
} from '../types/asbuilt';
import { formatFileSize, toPersianDigits } from '../lib/projectFactory';
import {
  computeLineLengthMm,
  formatLength,
  renderMeasuredPhotoDataUrl,
} from '../lib/measurementMath';
import { getDirectionPersianLabel, MepIcon } from './MepIcons';
import { PhotoMeasurementOverlay } from './PhotoMeasurementOverlay';
import { PhotoMeasureModal } from './PhotoMeasureModal';

interface PinDetailModalProps {
  pin: PinRecord;
  photoDataUrl: string | null;
  blockName: string;
  floorName: string;
  unitName: string;
  floorUnits: UnitConfig[];
  onClose: () => void;
  onUpdatePin: (
    pinId: string,
    patch: {
      unitId?: string;
      note?: string;
      category?: MepCategory;
      angle?: number;
      measurement?: PhotoMeasurementData;
    }
  ) => Promise<void>;
  onDeletePin: (pinId: string) => Promise<void>;
  onJumpToMap?: () => void;
}

export function PinDetailModal({
  pin,
  photoDataUrl,
  blockName,
  floorName,
  unitName,
  floorUnits,
  onClose,
  onUpdatePin,
  onDeletePin,
  onJumpToMap,
}: PinDetailModalProps) {
  const [editing, setEditing] = useState(false);
  const [unitId, setUnitId] = useState(pin.unitId);
  const [note, setNote] = useState(pin.note);
  const [category, setCategory] = useState<MepCategory>(pin.category);
  const [angle, setAngle] = useState(pin.angle);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [measureModalOpen, setMeasureModalOpen] = useState(false);
  const [showOverlay, setShowOverlay] = useState(true);
  const [imgDim, setImgDim] = useState<{ width: number; height: number } | null>(null);
  const [exportingMeasured, setExportingMeasured] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setUnitId(pin.unitId);
    setNote(pin.note);
    setCategory(pin.category);
    setAngle(pin.angle);
  }, [pin.id, pin.unitId, pin.note, pin.category, pin.angle]);

  const catMeta = MEP_CATEGORIES[pin.category];
  const hasMeasurements = Boolean(pin.measurement && pin.measurement.lines.length > 0);

  const handleDownloadPhoto = () => {
    if (!photoDataUrl) return;
    const link = document.createElement('a');
    link.href = photoDataUrl;
    link.download = `${pin.fullCode}.jpg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleDownloadMeasuredPhoto = async () => {
    if (!photoDataUrl || !pin.measurement) return;
    setExportingMeasured(true);
    try {
      const rendered = await renderMeasuredPhotoDataUrl(photoDataUrl, pin.measurement);
      const link = document.createElement('a');
      link.href = rendered;
      link.download = `${pin.fullCode}_measured.jpg`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      setExportingMeasured(false);
    }
  };

  const handleSaveChanges = async () => {
    setSaving(true);
    try {
      await onUpdatePin(pin.id, {
        unitId,
        note: note.trim(),
        category,
        angle,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
        onClick={onClose}
      >
        <div
          className="w-full md:max-w-2xl bg-white rounded-t-3xl md:rounded-2xl border border-slate-200 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
            <div>
              <div className="flex items-center gap-2.5">
                <span
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: catMeta.color }}
                >
                  <MepIcon category={pin.category} className="w-4 h-4" />
                </span>
                <h2 className="font-mono-code text-base font-bold text-slate-900">
                  {pin.fullCode}
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {blockName} · {floorName} · {unitName} · {catMeta.label}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="p-5 overflow-y-auto space-y-4">
            {/* Watermarked Photo + Non-Destructive Measurement Overlay */}
            <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-200 flex items-center justify-center">
              {photoDataUrl ? (
                <>
                  <div className="relative inline-block max-w-full">
                    <img
                      src={photoDataUrl}
                      alt={`عکس چونساخت ${pin.fullCode}`}
                      referrerPolicy="no-referrer"
                      onLoad={(e) => {
                        if (
                          e.currentTarget.naturalWidth > 0 &&
                          e.currentTarget.naturalHeight > 0
                        ) {
                          setImgDim({
                            width: e.currentTarget.naturalWidth,
                            height: e.currentTarget.naturalHeight,
                          });
                        }
                      }}
                      onClick={() => setLightboxOpen(true)}
                      className="block max-w-full max-h-[380px] w-auto h-auto cursor-zoom-in"
                    />
                    {showOverlay && pin.measurement && hasMeasurements && imgDim && (
                      <PhotoMeasurementOverlay
                        measurement={pin.measurement}
                        imgWidth={imgDim.width}
                        imgHeight={imgDim.height}
                      />
                    )}
                  </div>

                  <div className="absolute top-3 left-3 flex items-center gap-1.5">
                    {hasMeasurements && (
                      <button
                        type="button"
                        onClick={() => setShowOverlay((v) => !v)}
                        title={showOverlay ? 'مخفی کردن اندازه‌ها' : 'نمایش اندازه‌ها'}
                        aria-label={showOverlay ? 'مخفی کردن اندازه‌ها' : 'نمایش اندازه‌ها'}
                        className="min-w-[38px] min-h-[38px] px-2.5 rounded-lg bg-slate-900/80 hover:bg-slate-900 text-amber-300 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        {showOverlay ? (
                          <Eye className="w-4 h-4" />
                        ) : (
                          <EyeOff className="w-4 h-4" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      aria-label="نمایش تمام‌صفحه"
                      className="min-w-[38px] min-h-[38px] rounded-lg bg-slate-900/80 hover:bg-slate-900 text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setMeasureModalOpen(true)}
                    className="absolute top-3 right-3 min-h-[38px] px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer"
                  >
                    <Ruler className="w-4 h-4" />
                    <span>
                      {hasMeasurements
                        ? `اندازه‌گیری (${toPersianDigits(pin.measurement!.lines.length)})`
                        : 'اندازه‌گیری روی عکس'}
                    </span>
                  </button>
                </>
              ) : (
                <div className="h-48 flex items-center justify-center text-sm text-slate-400">
                  تصویر یافت نشد
                </div>
              )}
            </div>

            {/* Saved Measurements Summary Strip */}
            {hasMeasurements && pin.measurement && imgDim && (
              <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <Ruler className="w-4 h-4 text-amber-700" />
                    <span>
                      اندازه‌گیری‌های ثبت‌شده (
                      {pin.measurement.calibration?.mode === 'perspective'
                        ? 'کالیبراسیون پرسپکتیو ۴ نقطه'
                        : pin.measurement.calibration?.mode === 'linear'
                        ? 'کالیبراسیون خطی ۲ نقطه'
                        : 'بدون کالیبراسیون'}
                      )
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMeasureModalOpen(true)}
                      className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      ویرایش اندازه‌ها
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadMeasuredPhoto}
                      disabled={exportingMeasured}
                      className="min-h-[32px] px-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>دانلود با اندازه‌ها</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {pin.measurement.lines.map((line, idx) => {
                    const mm = computeLineLengthMm(
                      line,
                      pin.measurement!.calibration,
                      imgDim.width,
                      imgDim.height
                    );
                    return (
                      <div
                        key={line.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-amber-200/70 text-xs"
                      >
                        <span className="text-slate-700 truncate">
                          {line.label || `اندازه ${toPersianDigits(idx + 1)}`}
                        </span>
                        <span
                          dir="ltr"
                          className="font-mono-code font-bold text-slate-900 shrink-0 tabular-nums"
                        >
                          {formatLength(mm, pin.measurement!.unit)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quick Unit Switcher Row right in inspector */}
            {!editing && floorUnits.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                <span className="font-semibold text-slate-700">تخصیص شماره واحد در {floorName}:</span>
                <select
                  value={pin.unitId}
                  onChange={async (e) => {
                    const nextUnitId = e.target.value;
                    if (nextUnitId !== pin.unitId) {
                      await onUpdatePin(pin.id, { unitId: nextUnitId });
                    }
                  }}
                  aria-label="تغییر شماره واحد"
                  className="min-h-[36px] px-3 bg-white border border-slate-300 rounded-lg font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
                >
                  {floorUnits.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Clean Metadata Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-y border-slate-100 text-xs">
              <div>
                <div className="text-slate-400 mb-0.5">کد روی نقشه</div>
                <div className="font-mono-code font-bold text-slate-900">{pin.unitShortCode}</div>
              </div>
              <div>
                <div className="text-slate-400 mb-0.5">جهت دید دوربین</div>
                <div className="font-semibold text-slate-800 tabular-nums">
                  {getDirectionPersianLabel(pin.angle)} ({toPersianDigits(pin.angle)}°)
                </div>
              </div>
              <div>
                <div className="text-slate-400 mb-0.5">تاریخ ثبت</div>
                <div className="font-semibold text-slate-800 tabular-nums">{pin.jalaliDate}</div>
              </div>
              <div>
                <div className="text-slate-400 mb-0.5">حجم فایل</div>
                <div className="font-semibold text-slate-800 tabular-nums">
                  {formatFileSize(pin.photoSizeBytes)}
                </div>
              </div>
            </div>

            {/* Note / Edit Form */}
            {!editing ? (
              <div className="space-y-1">
                <div className="text-xs font-semibold text-slate-500">توضیحات فنی</div>
                <p className="text-sm text-slate-800 leading-relaxed">
                  {pin.note ? pin.note : 'توضیحی برای این نقطه ثبت نشده است.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-800">
                    شماره واحد / بخش در {floorName}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {floorUnits.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => setUnitId(u.id)}
                        className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center justify-between gap-1 cursor-pointer ${
                          unitId === u.id
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <span className="truncate">{u.name}</span>
                        <span
                          className={`font-mono-code text-[10px] ${
                            unitId === u.id ? 'text-blue-100' : 'text-slate-400'
                          }`}
                        >
                          {u.code}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-800">نوع تاسیسات</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {MEP_CATEGORY_LIST.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setCategory(item.id)}
                        style={
                          category === item.id
                            ? {
                                backgroundColor: item.softBg,
                                borderColor: item.color,
                                color: item.textColor,
                              }
                            : undefined
                        }
                        className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                          category === item.id
                            ? ''
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: item.color }}
                        >
                          <MepIcon category={item.id} className="w-2.5 h-2.5" />
                        </span>
                        <span className="truncate">{item.shortLabel}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label className="font-bold text-slate-800">زاویه دید دوربین</label>
                    <span className="text-slate-600 tabular-nums">
                      {getDirectionPersianLabel(angle)} ({toPersianDigits(angle)}°)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={359}
                    value={angle}
                    onChange={(e) => setAngle(Number(e.target.value))}
                    className="w-full accent-blue-700 cursor-pointer"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-800">توضیح فنی</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="توضیحات اجرایی..."
                    className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/30"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setUnitId(pin.unitId);
                      setNote(pin.note);
                      setCategory(pin.category);
                      setAngle(pin.angle);
                      setEditing(false);
                    }}
                    className="min-h-[38px] px-3.5 text-xs font-medium text-slate-600 hover:bg-slate-200/70 rounded-lg cursor-pointer"
                  >
                    انصراف
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveChanges}
                    disabled={saving}
                    className="min-h-[38px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    ذخیره تغییرات
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[40px] px-3 text-xs font-medium text-red-700 hover:bg-red-50 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  حذف نقطه
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeletePin(pin.id);
                      onClose();
                    }}
                    className="min-h-[38px] px-3 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    تأیید حذف قطعی
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[38px] px-2.5 text-xs text-slate-600 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    لغو
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onJumpToMap && (
                <button
                  type="button"
                  onClick={() => {
                    onJumpToMap();
                    onClose();
                  }}
                  className="min-h-[40px] px-3.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-blue-700" />
                  مشاهده روی نقشه
                </button>
              )}
              {photoDataUrl && (
                <button
                  type="button"
                  onClick={() => setMeasureModalOpen(true)}
                  className="min-h-[40px] px-3.5 bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-xs font-bold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Ruler className="w-3.5 h-3.5" />
                  اندازه‌گیری
                </button>
              )}
              {!editing && (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="min-h-[40px] px-3.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  ویرایش مشخصات
                </button>
              )}
              <button
                type="button"
                onClick={handleDownloadPhoto}
                disabled={!photoDataUrl}
                className="min-h-[40px] px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                دانلود عکس
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Fullscreen Lightbox */}
      {lightboxOpen && photoDataUrl && (
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex items-center justify-center p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            aria-label="بستن تمام‌صفحه"
            className="absolute top-4 left-4 z-10 min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
          <div
            className="relative inline-block max-w-full max-h-full"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={photoDataUrl}
              alt={pin.fullCode}
              referrerPolicy="no-referrer"
              className="block max-w-[94vw] max-h-[92vh] w-auto h-auto"
            />
            {showOverlay && pin.measurement && hasMeasurements && imgDim && (
              <PhotoMeasurementOverlay
                measurement={pin.measurement}
                imgWidth={imgDim.width}
                imgHeight={imgDim.height}
              />
            )}
          </div>
        </div>
      )}

      {/* Interactive Photo Measurement Studio */}
      {measureModalOpen && photoDataUrl && (
        <PhotoMeasureModal
          fullCode={pin.fullCode}
          photoDataUrl={photoDataUrl}
          initialMeasurement={pin.measurement}
          onClose={() => setMeasureModalOpen(false)}
          onSave={async (measurement) => {
            await onUpdatePin(pin.id, { measurement });
            setShowOverlay(true);
            setMeasureModalOpen(false);
          }}
        />
      )}
    </>
  );
}

