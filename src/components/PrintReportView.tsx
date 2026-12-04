import React, { useMemo, useState } from 'react';
import { FileImage, Printer, Ruler } from 'lucide-react';
import {
  MEP_CATEGORIES,
  MEP_CATEGORY_LIST,
  type BlockConfig,
  type FloorConfig,
  type MepCategory,
  type PinRecord,
  type ProjectConfig,
  type StoredPlanAsset,
  type UnitConfig,
} from '../types/asbuilt';
import { renderAnnotatedBlueprintPng } from '../lib/imageWatermark';
import { computeLineLengthMm, formatLength } from '../lib/measurementMath';
import { formatJalaliDate, toPersianDigits } from '../lib/projectFactory';
import { getDirectionPersianLabel, MepIcon } from './MepIcons';
import { PhotoMeasurementOverlay } from './PhotoMeasurementOverlay';

interface PrintReportViewProps {
  project: ProjectConfig;
  activeBlock: BlockConfig;
  activeFloor: FloorConfig;
  activeUnit: UnitConfig;
  planAsset: StoredPlanAsset | null;
  allProjectPins: PinRecord[];
  photosByPinId: Record<string, string>;
  onSelectLocation: (blockId: string, floorId: string, unitId: string) => void;
}

function PrintablePhotoCard({
  pin,
  photoUrl,
  blockName,
  floorName,
  unitName,
  photosPerPage,
  showMeasurements,
}: {
  pin: PinRecord;
  photoUrl?: string;
  blockName: string;
  floorName: string;
  unitName: string;
  photosPerPage: 2 | 4;
  showMeasurements: boolean;
}) {
  const [dim, setDim] = useState<{ width: number; height: number } | null>(null);
  const cat = MEP_CATEGORIES[pin.category];
  const hasMeasurements = Boolean(pin.measurement && pin.measurement.lines.length > 0);
  const maxHeightClass = photosPerPage === 4 ? 'max-h-56' : 'max-h-80';

  return (
    <div className="avoid-break border border-slate-300 rounded-xl overflow-hidden flex flex-col bg-white">
      <div
        className={`bg-slate-950 flex items-center justify-center overflow-hidden ${
          photosPerPage === 4 ? 'h-56' : 'h-80'
        }`}
      >
        {photoUrl ? (
          <div className="relative inline-block max-w-full">
            <img
              src={photoUrl}
              alt={pin.fullCode}
              referrerPolicy="no-referrer"
              onLoad={(e) => {
                if (e.currentTarget.naturalWidth > 0 && e.currentTarget.naturalHeight > 0) {
                  setDim({
                    width: e.currentTarget.naturalWidth,
                    height: e.currentTarget.naturalHeight,
                  });
                }
              }}
              className={`block max-w-full ${maxHeightClass} w-auto h-auto`}
            />
            {showMeasurements && hasMeasurements && pin.measurement && dim && (
              <PhotoMeasurementOverlay
                measurement={pin.measurement}
                imgWidth={dim.width}
                imgHeight={dim.height}
              />
            )}
          </div>
        ) : (
          <span className="text-xs text-slate-400">تصویر موجود نیست</span>
        )}
      </div>

      <div className="p-3 bg-slate-50 border-t border-slate-200 text-xs space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono-code font-bold text-sm text-slate-900">{pin.fullCode}</span>
          <span
            className="inline-flex items-center gap-1 font-semibold"
            style={{ color: cat.textColor }}
          >
            <MepIcon category={pin.category} className="w-3.5 h-3.5" />
            <span>{cat.label}</span>
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-600 pt-1 border-t border-slate-200/80">
          <div>
            <span className="text-slate-400">موقعیت: </span>
            <span className="font-medium text-slate-800">
              {blockName} / {floorName} / {unitName}
            </span>
          </div>
          <div>
            <span className="text-slate-400">جهت دید: </span>
            <span className="font-medium text-slate-800">
              {getDirectionPersianLabel(pin.angle)}
            </span>
          </div>
          <div className="text-left tabular-nums">
            <span className="text-slate-400">تاریخ: </span>
            <span className="font-medium text-slate-800">{pin.jalaliDate}</span>
          </div>
        </div>

        {showMeasurements && hasMeasurements && pin.measurement && dim && (
          <div className="text-[11px] text-slate-800 pt-1 border-t border-slate-200/80 leading-relaxed">
            <span className="text-amber-800 font-bold">اندازه‌گیری‌ها: </span>
            {pin.measurement.lines
              .map((line, i) => {
                const mm = computeLineLengthMm(
                  line,
                  pin.measurement!.calibration,
                  dim.width,
                  dim.height
                );
                const label = line.label || `خط ${toPersianDigits(i + 1)}`;
                return `${label}: ${formatLength(mm, pin.measurement!.unit)}`;
              })
              .join('  ·  ')}
          </div>
        )}

        {pin.note && (
          <div className="text-[11px] text-slate-800 pt-1 border-t border-slate-200/80">
            <span className="text-slate-500 font-semibold">توضیحات: </span>
            {pin.note}
          </div>
        )}
      </div>
    </div>
  );
}

export function PrintReportView({
  project,
  activeBlock,
  activeFloor,
  activeUnit,
  planAsset,
  allProjectPins,
  photosByPinId,
  onSelectLocation,
}: PrintReportViewProps) {
  const [scope, setScope] = useState<'unit' | 'floor'>('floor');
  const [photosPerPage, setPhotosPerPage] = useState<2 | 4>(2);
  const [categoryFilter, setCategoryFilter] = useState<MepCategory | 'all'>('all');
  const [showMeasurementsInPrint, setShowMeasurementsInPrint] = useState(true);
  const [exportingMap, setExportingMap] = useState(false);

  const unitMetaById = useMemo(() => {
    const map = new Map<string, { name: string; order: number }>();
    activeFloor.units.forEach((u, idx) => {
      map.set(u.id, { name: u.name, order: idx });
    });
    return map;
  }, [activeFloor]);

  const unitNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of activeFloor.units) {
      map.set(u.id, u.name);
    }
    return map;
  }, [activeFloor]);

  const reportPins = useMemo(() => {
    return allProjectPins
      .filter((p) => {
        if (p.blockId !== activeBlock.id || p.floorId !== activeFloor.id) return false;
        if (scope === 'unit' && p.unitId !== activeUnit.id) return false;
        if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const uOrder =
          (unitMetaById.get(a.unitId)?.order ?? 0) -
          (unitMetaById.get(b.unitId)?.order ?? 0);
        if (uOrder !== 0) return uOrder;
        return a.seqNumber - b.seqNumber;
      });
  }, [allProjectPins, activeBlock.id, activeFloor.id, activeUnit.id, scope, categoryFilter, unitMetaById]);

  const photoPages = useMemo(() => {
    const chunks: PinRecord[][] = [];
    for (let i = 0; i < reportPins.length; i += photosPerPage) {
      chunks.push(reportPins.slice(i, i + photosPerPage));
    }
    return chunks;
  }, [reportPins, photosPerPage]);

  const todayJalali = useMemo(() => formatJalaliDate(Date.now()), []);
  const scopeLabel = scope === 'floor' ? `کل ${activeFloor.name}` : activeUnit.name;

  const handleDownloadAnnotatedPlan = async () => {
    if (!planAsset) return;
    setExportingMap(true);
    try {
      const pngUrl = await renderAnnotatedBlueprintPng(
        planAsset.dataUrl,
        reportPins,
        scope === 'floor'
      );
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `Plan_${activeBlock.code}_${activeFloor.code}_${
        scope === 'floor' ? 'ALL' : activeUnit.code
      }.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      setExportingMap(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6 pb-24 md:pb-12">
      {/* Control Bar (Hidden during print) */}
      <div className="no-print bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              آماده‌سازی گزارش مهندسی و چاپ (A4 / PDF)
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              صفحه اول شامل نقشه کدگذاری‌شده + جدول راهنما و صفحات بعدی شامل آلبوم عکس‌های کددار (مرتب‌شده بر اساس واحد) برای بایگانی فیزیکی است.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadAnnotatedPlan}
              disabled={!planAsset || exportingMap}
              className="min-h-[44px] px-4 py-2 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-800 border border-slate-300 text-xs font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <FileImage className="w-4 h-4 text-blue-700" />
              <span>دانلود تصویر نقشه کددار</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap shadow-xs cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>چاپ گزارش / ذخیره PDF</span>
            </button>
          </div>
        </div>

        {/* Report Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">بلوک</label>
            <select
              value={activeBlock.id}
              onChange={(e) => {
                const nextBlock = project.blocks.find((b) => b.id === e.target.value);
                if (nextBlock && nextBlock.floors[0] && nextBlock.floors[0].units[0]) {
                  onSelectLocation(
                    nextBlock.id,
                    nextBlock.floors[0].id,
                    nextBlock.floors[0].units[0].id
                  );
                }
              }}
              className="w-full min-h-[40px] px-3 text-xs bg-white border border-slate-300 rounded-xl"
            >
              {project.blocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">طبقه</label>
            <select
              value={activeFloor.id}
              onChange={(e) => {
                const nextFloor = activeBlock.floors.find((f) => f.id === e.target.value);
                if (nextFloor && nextFloor.units[0]) {
                  onSelectLocation(activeBlock.id, nextFloor.id, nextFloor.units[0].id);
                }
              }}
              className="w-full min-h-[40px] px-3 text-xs bg-white border border-slate-300 rounded-xl"
            >
              {activeBlock.floors.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              محدوده (واحد / کل طبقه)
            </label>
            <select
              value={scope === 'floor' ? '__all__' : activeUnit.id}
              onChange={(e) => {
                if (e.target.value === '__all__') {
                  setScope('floor');
                } else {
                  setScope('unit');
                  onSelectLocation(activeBlock.id, activeFloor.id, e.target.value);
                }
              }}
              className="w-full min-h-[40px] px-3 text-xs bg-white border border-slate-300 rounded-xl"
            >
              <option value="__all__">کل طبقه (همه واحدها)</option>
              {activeFloor.units.map((u) => (
                <option key={u.id} value={u.id}>
                  فقط {u.name} ({u.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              چیدمان عکس در A4
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setPhotosPerPage(2)}
                className={`min-h-[32px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  photosPerPage === 2 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                ۲ عکس
              </button>
              <button
                type="button"
                onClick={() => setPhotosPerPage(4)}
                className={`min-h-[32px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  photosPerPage === 4 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                ۴ عکس
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">نوع تاسیسات</label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as MepCategory | 'all')}
              className="w-full min-h-[40px] px-3 text-xs bg-white border border-slate-300 rounded-xl"
            >
              <option value="all">همه سیستم‌ها</option>
              {MEP_CATEGORY_LIST.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Measurement Overlay Print Toggle */}
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showMeasurementsInPrint}
              onChange={(e) => setShowMeasurementsInPrint(e.target.checked)}
              className="w-4 h-4 accent-blue-700 rounded cursor-pointer"
            />
            <Ruler className="w-3.5 h-3.5 text-amber-600" />
            <span>نمایش خطوط اندازه‌گیری و ابعاد ثبت‌شده روی عکس‌ها در چاپ</span>
          </label>
        </div>
      </div>

      {/* Printable A4 Sheets */}
      <div className="print-only-container space-y-6">
        {/* SHEET 1: Engineering Blueprint + Legend + Pin Reference Table */}
        <section className="print-page bg-white border border-slate-300 rounded-2xl p-6 sm:p-8 shadow-sm space-y-5">
          {/* Formal Engineering Title Block */}
          <div className="border-2 border-slate-900">
            <div className="grid grid-cols-12 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-900 text-xs">
              <div className="col-span-12 sm:col-span-6 p-3">
                <div className="text-[11px] text-slate-500">عنوان پروژه و سند چونساخت (As-Built MEP)</div>
                <div className="text-base font-bold text-slate-900 mt-0.5">{project.name}</div>
              </div>
              <div className="col-span-6 sm:col-span-3 p-3">
                <div className="text-[11px] text-slate-500">موقعیت نقشه</div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {activeBlock.name} · {activeFloor.name}
                </div>
                <div className="text-[11px] text-slate-600">{scopeLabel}</div>
              </div>
              <div className="col-span-6 sm:col-span-3 p-3">
                <div className="text-[11px] text-slate-500">تاریخ چاپ / تعداد نقاط</div>
                <div className="font-bold text-slate-900 mt-0.5 tabular-nums">{todayJalali}</div>
                <div className="text-[11px] text-slate-600 tabular-nums">
                  {toPersianDigits(reportPins.length)} نقطه ثبت‌شده · صفحه ۱ از{' '}
                  {toPersianDigits(1 + photoPages.length)}
                </div>
              </div>
            </div>
          </div>

          {/* Blueprint with Vector Pins */}
          <div className="border border-slate-300 bg-white overflow-hidden">
            {planAsset ? (
              <div className="relative w-full">
                <img
                  src={planAsset.dataUrl}
                  alt="نقشه کدگذاری‌شده"
                  referrerPolicy="no-referrer"
                  className="w-full h-auto block"
                />
                <svg
                  viewBox={`0 0 ${planAsset.width} ${planAsset.height}`}
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  {reportPins.map((pin) => {
                    const cx = (pin.x / 100) * planAsset.width;
                    const cy = (pin.y / 100) * planAsset.height;
                    const cat = MEP_CATEGORIES[pin.category];
                    const scaleFactor = Math.max(0.9, planAsset.width / 1350);
                    const label = scope === 'floor' ? pin.unitShortCode : pin.shortCode;

                    return (
                      <g
                        key={pin.id}
                        transform={`translate(${cx}, ${cy}) scale(${scaleFactor})`}
                      >
                        <g transform={`rotate(${pin.angle})`}>
                          <path
                            d="M 0 0 L 58 -25 A 63 63 0 0 1 58 25 Z"
                            fill={cat.color}
                            fillOpacity={0.28}
                            stroke={cat.color}
                            strokeWidth={1.8}
                          />
                          <line
                            x1={0}
                            y1={0}
                            x2={45}
                            y2={0}
                            stroke={cat.color}
                            strokeWidth={3.2}
                          />
                          <polygon points="50,0 38,-6 38,6" fill={cat.color} />
                        </g>
                        <circle
                          r={16}
                          fill={cat.color}
                          stroke="#FFFFFF"
                          strokeWidth={3}
                        />
                        {scope === 'floor' ? (
                          <g transform="translate(0, -29)">
                            <rect
                              x={-28}
                              y={-11}
                              width={56}
                              height={21}
                              rx={4}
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
                              {label}
                            </text>
                          </g>
                        ) : (
                          <text
                            x={0}
                            y={4.5}
                            textAnchor="middle"
                            fill="#FFFFFF"
                            fontSize="13"
                            fontWeight="700"
                            fontFamily="'JetBrains Mono', monospace"
                          >
                            {label}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            ) : (
              <div className="p-12 text-center text-sm text-slate-500">
                نقشه‌ای برای این طبقه بارگذاری نشده است.
              </div>
            )}
          </div>

          {/* Color-coded MEP Legend */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 px-3.5 bg-slate-50 border border-slate-200 text-xs">
            <span className="font-bold text-slate-800">راهنمای رنگ‌بندی تاسیسات:</span>
            <div className="flex flex-wrap items-center gap-4">
              {MEP_CATEGORY_LIST.map((cat) => (
                <div key={cat.id} className="inline-flex items-center gap-1.5 text-slate-800">
                  <span
                    className="w-4 h-4 rounded flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: cat.color }}
                  >
                    <MepIcon category={cat.id} className="w-2.5 h-2.5" />
                  </span>
                  <span className="font-medium">{cat.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Pin Index Summary Table */}
          {reportPins.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="py-2 px-2.5 text-right font-semibold border border-slate-800">
                      کد نقشه
                    </th>
                    <th className="py-2 px-2.5 text-right font-semibold border border-slate-800">
                      کد کامل عکس
                    </th>
                    <th className="py-2 px-2.5 text-right font-semibold border border-slate-800">
                      واحد / بخش
                    </th>
                    <th className="py-2 px-2.5 text-right font-semibold border border-slate-800">
                      نوع تاسیسات
                    </th>
                    <th className="py-2 px-2.5 text-right font-semibold border border-slate-800">
                      جهت دید
                    </th>
                    <th className="py-2 px-2.5 text-right font-semibold border border-slate-800">
                      توضیحات فنی
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {reportPins.map((pin, idx) => {
                    const cat = MEP_CATEGORIES[pin.category];
                    return (
                      <tr
                        key={pin.id}
                        className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'}
                      >
                        <td className="py-2 px-2.5 border border-slate-200 font-mono-code font-bold text-slate-900">
                          {scope === 'floor' ? pin.unitShortCode : pin.shortCode}
                        </td>
                        <td className="py-2 px-2.5 border border-slate-200 font-mono-code font-semibold text-slate-800">
                          {pin.fullCode}
                        </td>
                        <td className="py-2 px-2.5 border border-slate-200 text-slate-700">
                          {unitNameById.get(pin.unitId) || '—'}
                        </td>
                        <td className="py-2 px-2.5 border border-slate-200">
                          <span
                            className="inline-flex items-center gap-1 font-semibold"
                            style={{ color: cat.textColor }}
                          >
                            <MepIcon category={pin.category} className="w-3.5 h-3.5" />
                            <span>{cat.label}</span>
                          </span>
                        </td>
                        <td className="py-2 px-2.5 border border-slate-200 text-slate-600 tabular-nums">
                          {getDirectionPersianLabel(pin.angle)}
                        </td>
                        <td className="py-2 px-2.5 border border-slate-200 text-slate-700">
                          {pin.note || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-xl">
              هیچ نقطه‌ای در این محدوده برای چاپ ثبت نشده است.
            </div>
          )}
        </section>

        {/* SUBSEQUENT A4 SHEETS: Watermarked Photo Album (2 or 4 per A4) */}
        {photoPages.map((pagePins, pageIndex) => (
          <section
            key={`page_${pageIndex}`}
            className="print-page bg-white border border-slate-300 rounded-2xl p-6 sm:p-8 shadow-sm space-y-5"
          >
            {/* Compact Page Header */}
            <div className="flex items-center justify-between border-b-2 border-slate-900 pb-2.5 text-xs">
              <div className="font-bold text-slate-900">
                {project.name} · آلبوم تصاویر چونساخت ({activeBlock.name} / {activeFloor.name} /{' '}
                {scopeLabel})
              </div>
              <div className="text-slate-600 tabular-nums">
                صفحه {toPersianDigits(pageIndex + 2)} از {toPersianDigits(1 + photoPages.length)} ·{' '}
                {todayJalali}
              </div>
            </div>

            <div
              className={`grid gap-5 ${
                photosPerPage === 4 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {pagePins.map((pin) => (
                <PrintablePhotoCard
                  key={pin.id}
                  pin={pin}
                  photoUrl={photosByPinId[pin.id]}
                  blockName={activeBlock.name}
                  floorName={activeFloor.name}
                  unitName={unitNameById.get(pin.unitId) || ''}
                  photosPerPage={photosPerPage}
                  showMeasurements={showMeasurementsInPrint}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
