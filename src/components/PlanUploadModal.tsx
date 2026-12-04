import React, { useState } from 'react';
import { FileText, Image as ImageIcon, LayoutTemplate, Loader2, Upload, X } from 'lucide-react';
import type { PlanGroup } from '../types/asbuilt';
import {
  inspectPdfFile,
  renderImagePlanToDataUrl,
  renderPdfPageToDataUrl,
  type PdfInspectResult,
  type RenderedPlanResult,
} from '../lib/pdfRenderer';
import { toPersianDigits } from '../lib/projectFactory';

interface PlanUploadModalProps {
  planGroup: PlanGroup;
  blockName: string;
  sharedFloorNames: string[];
  onClose: () => void;
  onConfirmPlan: (result: RenderedPlanResult) => Promise<void>;
  onLoadSample: () => Promise<void>;
}

export function PlanUploadModal({
  planGroup,
  blockName,
  sharedFloorNames,
  onClose,
  onConfirmPlan,
  onLoadSample,
}: PlanUploadModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfInfo, setPdfInfo] = useState<PdfInspectResult | null>(null);
  const [selectedPage, setSelectedPage] = useState(1);
  const [preview, setPreview] = useState<RenderedPlanResult | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setLoading(true);
    setPdfInfo(null);
    setPreview(null);

    try {
      const isPdf =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      if (isPdf) {
        const info = await inspectPdfFile(file);
        setPdfInfo(info);
        setSelectedPage(1);
        const rendered = await renderPdfPageToDataUrl(info.arrayBuffer, 1, info.fileName);
        setPreview(rendered);
      } else if (file.type.startsWith('image/')) {
        const rendered = await renderImagePlanToDataUrl(file);
        setPreview(rendered);
      } else {
        setError('لطفاً فایل PDF یا تصویر (PNG / JPG) انتخاب کنید.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در پردازش فایل نقشه');
    } finally {
      setLoading(false);
    }
  };

  const handlePageSelect = async (pageNum: number) => {
    if (!pdfInfo) return;
    setSelectedPage(pageNum);
    setLoading(true);
    setError(null);
    try {
      const rendered = await renderPdfPageToDataUrl(
        pdfInfo.arrayBuffer,
        pageNum,
        pdfInfo.fileName
      );
      setPreview(rendered);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در رندر صفحه PDF');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!preview) return;
    setLoading(true);
    try {
      await onConfirmPlan(preview);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره نقشه');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-bold text-slate-900">بارگذاری نقشه طبقه</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {blockName} · {planGroup.name}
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

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
            این نقشه برای <strong className="text-slate-900">{sharedFloorNames.join('، ')}</strong>{' '}
            استفاده می‌شود. نقاط و عکس‌های ثبت‌شده هر طبقه به صورت کاملاً مجزا ذخیره می‌شوند.
          </div>

          <label className="block border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-2xl p-6 text-center cursor-pointer transition-colors bg-white">
            <input
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center mx-auto mb-3">
              <Upload className="w-5 h-5" />
            </div>
            <div className="text-sm font-semibold text-slate-900 mb-1">
              فایل PDF یا تصویر نقشه را انتخاب کنید
            </div>
            <div className="text-xs text-slate-500 flex items-center justify-center gap-3">
              <span className="inline-flex items-center gap-1">
                <FileText className="w-3.5 h-3.5" /> PDF (تک یا چند صفحه‌ای)
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <ImageIcon className="w-3.5 h-3.5" /> PNG / JPG
              </span>
            </div>
          </label>

          {loading && (
            <div className="flex items-center justify-center gap-2 py-4 text-sm text-blue-700">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>در حال پردازش و رندر باکیفیت نقشه...</span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          {pdfInfo && pdfInfo.pageCount > 1 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                انتخاب صفحه مورد نظر از PDF ({toPersianDigits(pdfInfo.pageCount)} صفحه):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Array.from({ length: pdfInfo.pageCount }, (_, i) => i + 1).map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => handlePageSelect(pageNum)}
                    className={`min-w-[40px] min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      selectedPage === pageNum
                        ? 'bg-blue-700 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    صفحه {toPersianDigits(pageNum)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {preview && !loading && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="truncate font-medium text-slate-700">{preview.fileName}</span>
                <span className="font-mono-code shrink-0">
                  {preview.width} × {preview.height}px
                </span>
              </div>
              <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-100 max-h-60 flex items-center justify-center">
                <img
                  src={preview.dataUrl}
                  alt="پیش‌نمایش نقشه"
                  referrerPolicy="no-referrer"
                  className="max-h-60 w-auto object-contain"
                />
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={async () => {
              setLoading(true);
              await onLoadSample();
              setLoading(false);
              onClose();
            }}
            disabled={loading}
            className="min-h-[42px] px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200/70 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LayoutTemplate className="w-4 h-4" />
            استفاده از نقشه نمونه
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={!preview || loading}
              className="min-h-[42px] px-5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
            >
              ذخیره و اعمال نقشه
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
