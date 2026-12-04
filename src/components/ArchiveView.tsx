import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Camera, Download, MapPin, Search, X } from 'lucide-react';
import {
  MEP_CATEGORIES,
  MEP_CATEGORY_LIST,
  type MepCategory,
  type PinRecord,
  type ProjectConfig,
} from '../types/asbuilt';
import { toPersianDigits } from '../lib/projectFactory';
import { MepIcon } from './MepIcons';

interface ArchiveViewProps {
  project: ProjectConfig;
  pins: PinRecord[];
  photosByPinId: Record<string, string>;
  onSelectPin: (pin: PinRecord) => void;
  onJumpToPin: (pin: PinRecord) => void;
  onGoToMap: () => void;
}

type SortMode = 'unit' | 'newest' | 'code' | 'category';

export function ArchiveView({
  project,
  pins,
  photosByPinId,
  onSelectPin,
  onJumpToPin,
  onGoToMap,
}: ArchiveViewProps) {
  const [blockFilter, setBlockFilter] = useState<string>('all');
  const [floorFilter, setFloorFilter] = useState<string>('all');
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<MepCategory | 'all'>('all');
  const [sortBy, setSortBy] = useState<SortMode>('unit');
  const [searchQuery, setSearchQuery] = useState('');

  const selectedBlock = useMemo(
    () => project.blocks.find((b) => b.id === blockFilter) || null,
    [project.blocks, blockFilter]
  );

  const selectedFloor = useMemo(
    () => selectedBlock?.floors.find((f) => f.id === floorFilter) || null,
    [selectedBlock, floorFilter]
  );

  // Build quick lookup & ordering maps for clean unit/floor/block sorting
  const lookup = useMemo(() => {
    const blocks = new Map<string, { name: string; order: number }>();
    const floors = new Map<string, { name: string; order: number }>();
    const units = new Map<string, { name: string; code: string; order: number }>();

    project.blocks.forEach((b, bi) => {
      blocks.set(b.id, { name: b.name, order: bi });
      b.floors.forEach((f, fi) => {
        floors.set(f.id, { name: f.name, order: fi });
        f.units.forEach((u, ui) => {
          units.set(u.id, { name: u.name, code: u.code, order: ui });
        });
      });
    });

    return { blocks, floors, units };
  }, [project]);

  // Unit filter options: exact units when floor is selected, OR distinct unit codes/names across scope!
  const unitOptions = useMemo(() => {
    if (selectedFloor) {
      return selectedFloor.units.map((u) => ({
        value: `id:${u.id}`,
        label: `${u.name} (${u.code})`,
      }));
    }
    const seen = new Map<string, string>();
    const blocksToScan = selectedBlock ? [selectedBlock] : project.blocks;
    for (const b of blocksToScan) {
      for (const f of b.floors) {
        for (const u of f.units) {
          if (!seen.has(u.code)) {
            seen.set(u.code, `${u.name} (${u.code})`);
          }
        }
      }
    }
    return Array.from(seen.entries()).map(([code, label]) => ({
      value: `code:${code}`,
      label,
    }));
  }, [project.blocks, selectedBlock, selectedFloor]);

  const filteredPins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = pins.filter((p) => {
      if (blockFilter !== 'all' && p.blockId !== blockFilter) return false;
      if (floorFilter !== 'all' && p.floorId !== floorFilter) return false;
      if (unitFilter !== 'all') {
        if (unitFilter.startsWith('id:')) {
          if (p.unitId !== unitFilter.slice(3)) return false;
        } else if (unitFilter.startsWith('code:')) {
          const targetCode = unitFilter.slice(5);
          const pinUnitCode = lookup.units.get(p.unitId)?.code;
          if (pinUnitCode !== targetCode) return false;
        }
      }
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (q) {
        const hay = [
          p.fullCode,
          p.note,
          lookup.blocks.get(p.blockId)?.name || '',
          lookup.floors.get(p.floorId)?.name || '',
          lookup.units.get(p.unitId)?.name || '',
          MEP_CATEGORIES[p.category].label,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortBy === 'newest') {
        return b.createdAt - a.createdAt;
      }
      if (sortBy === 'code') {
        return a.fullCode.localeCompare(b.fullCode, 'en', { numeric: true });
      }
      if (sortBy === 'category') {
        const cmp = a.category.localeCompare(b.category);
        if (cmp !== 0) return cmp;
        return a.fullCode.localeCompare(b.fullCode, 'en', { numeric: true });
      }
      // sortBy === 'unit': Block -> Floor -> Unit Order -> Sequence Number
      const bOrder =
        (lookup.blocks.get(a.blockId)?.order ?? 0) -
        (lookup.blocks.get(b.blockId)?.order ?? 0);
      if (bOrder !== 0) return bOrder;
      const fOrder =
        (lookup.floors.get(a.floorId)?.order ?? 0) -
        (lookup.floors.get(b.floorId)?.order ?? 0);
      if (fOrder !== 0) return fOrder;
      const uOrder =
        (lookup.units.get(a.unitId)?.order ?? 0) -
        (lookup.units.get(b.unitId)?.order ?? 0);
      if (uOrder !== 0) return uOrder;
      return a.seqNumber - b.seqNumber;
    });
  }, [pins, blockFilter, floorFilter, unitFilter, categoryFilter, searchQuery, sortBy, lookup]);

  const handleDownloadSingle = (e: React.MouseEvent, pin: PinRecord) => {
    e.stopPropagation();
    const url = photosByPinId[pin.id];
    if (!url) return;
    const link = document.createElement('a');
    link.href = url;
    link.download = `${pin.fullCode}.jpg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6 pb-24 md:pb-10">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">آرشیو تصاویر چونساخت</h1>
          <p className="text-xs text-slate-500 mt-1">
            {project.name} · مجموع {toPersianDigits(pins.length)} عکس ثبت‌شده (نمایش{' '}
            {toPersianDigits(filteredPins.length)} مورد)
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجوی کد (مثلاً B1-F2) یا توضیح..."
            className="w-full min-h-[42px] pr-9 pl-8 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/25 focus:border-blue-600"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="پاک کردن جستجو"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Filters & Sort Row */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <select
            value={blockFilter}
            onChange={(e) => {
              setBlockFilter(e.target.value);
              setFloorFilter('all');
              setUnitFilter('all');
            }}
            aria-label="فیلتر بلوک"
            className="min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:border-blue-600"
          >
            <option value="all">همه بلوک‌ها</option>
            {project.blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={floorFilter}
            disabled={!selectedBlock}
            onChange={(e) => {
              setFloorFilter(e.target.value);
              setUnitFilter('all');
            }}
            aria-label="فیلتر طبقه"
            className="min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl text-slate-800 disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:border-blue-600"
          >
            <option value="all">همه طبقات</option>
            {selectedBlock?.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <select
            value={unitFilter}
            onChange={(e) => setUnitFilter(e.target.value)}
            aria-label="فیلتر شماره واحد"
            className="min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:border-blue-600"
          >
            <option value="all">همه واحدها</option>
            {unitOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="relative">
            <ArrowUpDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortMode)}
              aria-label="مرتب‌سازی عکس‌ها"
              className="w-full min-h-[42px] pr-9 pl-3 py-2 text-sm bg-white border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:border-blue-600"
            >
              <option value="unit">مرتب‌سازی: بر اساس شماره واحد</option>
              <option value="newest">مرتب‌سازی: جدیدترین ثبت</option>
              <option value="code">مرتب‌سازی: کد کامل موقعیت</option>
              <option value="category">مرتب‌سازی: نوع تاسیسات</option>
            </select>
          </div>
        </div>

        {/* Interactive MEP Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              categoryFilter === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            همه تاسیسات
          </button>
          {MEP_CATEGORY_LIST.map((cat) => {
            const active = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                style={
                  active
                    ? { backgroundColor: cat.color, color: '#FFFFFF', borderColor: cat.color }
                    : undefined
                }
                className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? ''
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <MepIcon category={cat.id} className="w-3.5 h-3.5" />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty State vs Grid */}
      {filteredPins.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
            <Camera className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900 mb-1">
            {pins.length === 0
              ? 'هنوز عکسی در این پروژه ثبت نشده است'
              : 'عکسی با این فیلتر یافت نشد'}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto mb-5 leading-relaxed">
            {pins.length === 0
              ? 'وارد بخش نقشه شوید، بلوک و طبقه را انتخاب کنید و پس از لمس نقطه روی نقشه، اولین عکس چونساخت را ثبت نمایید.'
              : 'فیلتر بلوک، طبقه، واحد یا نوع تاسیسات را تغییر دهید تا سایر عکس‌ها نمایش داده شوند.'}
          </p>
          {pins.length === 0 && (
            <button
              type="button"
              onClick={onGoToMap}
              className="min-h-[44px] px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
            >
              رفتن به نقشه و ثبت اولین عکس
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPins.map((pin) => {
            const cat = MEP_CATEGORIES[pin.category];
            const photoUrl = photosByPinId[pin.id];
            const bName = lookup.blocks.get(pin.blockId)?.name || '';
            const fName = lookup.floors.get(pin.floorId)?.name || '';
            const uName = lookup.units.get(pin.unitId)?.name || '';

            return (
              <article
                key={pin.id}
                onClick={() => onSelectPin(pin)}
                className="bg-white border border-slate-200 rounded-2xl overflow-hidden hover:border-slate-300 transition-colors cursor-pointer flex flex-col"
              >
                <div className="aspect-[4/3] bg-slate-950 overflow-hidden relative">
                  {photoUrl ? (
                    <img
                      src={photoUrl}
                      alt={`عکس ${pin.fullCode}`}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-500 text-xs">
                      بدون تصویر
                    </div>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-code text-sm font-bold text-slate-900">
                        {pin.fullCode}
                      </span>
                      <span
                        className="inline-flex items-center gap-1 text-xs font-semibold"
                        style={{ color: cat.textColor }}
                      >
                        <MepIcon category={pin.category} className="w-3.5 h-3.5" />
                        <span>{cat.shortLabel}</span>
                      </span>
                    </div>

                    <div className="text-xs text-slate-500">
                      {bName} / {fName} / <span className="font-semibold text-slate-700">{uName}</span> · {pin.jalaliDate}
                      {pin.measurement && pin.measurement.lines.length > 0 && (
                        <span className="text-amber-700 font-semibold">
                          {' '}
                          · {toPersianDigits(pin.measurement.lines.length)} اندازه‌گیری
                        </span>
                      )}
                    </div>

                    {pin.note && (
                      <p className="text-xs text-slate-700 line-clamp-2 pt-0.5 leading-relaxed">
                        {pin.note}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2.5 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onJumpToPin(pin);
                      }}
                      className="text-xs font-semibold text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      نمایش روی نقشه
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleDownloadSingle(e, pin)}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      دانلود
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
