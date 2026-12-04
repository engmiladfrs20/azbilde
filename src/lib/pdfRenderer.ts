import * as pdfjsLib from 'pdfjs-dist';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs';

// Attach bundled worker directly so PDF rendering works 100% offline
// even inside a single standalone HTML file opened via file:// on mobile.
(globalThis as unknown as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;

export interface PdfInspectResult {
  pageCount: number;
  arrayBuffer: ArrayBuffer;
  fileName: string;
}

export interface RenderedPlanResult {
  dataUrl: string;
  width: number;
  height: number;
  fileName: string;
}

export async function inspectPdfFile(file: File): Promise<PdfInspectResult> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer.slice(0) });
  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;
  await loadingTask.destroy();
  return {
    pageCount,
    arrayBuffer,
    fileName: file.name,
  };
}

export async function renderPdfPageToDataUrl(
  arrayBuffer: ArrayBuffer,
  pageNumber: number,
  fileName: string,
  maxDimension = 2400
): Promise<RenderedPlanResult> {
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer.slice(0) });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;
  const safePage = Math.max(1, Math.min(numPages, pageNumber));
  const page = await pdf.getPage(safePage);

  const baseViewport = page.getViewport({ scale: 1 });
  const longestSide = Math.max(baseViewport.width, baseViewport.height);
  const scale = Math.min(3.5, Math.max(1.2, maxDimension / longestSide));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    await loadingTask.destroy();
    throw new Error('مرورگر امکان رندر نقشه PDF را ندارد.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    viewport,
    canvas,
  }).promise;

  const dataUrl = canvas.toDataURL('image/png');
  await loadingTask.destroy();

  return {
    dataUrl,
    width: canvas.width,
    height: canvas.height,
    fileName: numPages > 1 ? `${fileName} (صفحه ${safePage})` : fileName,
  };
}

export async function renderImagePlanToDataUrl(
  file: File,
  maxDimension = 2600
): Promise<RenderedPlanResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('خطا در خواندن فایل تصویر نقشه'));
      el.src = objectUrl;
    });

    const ratio = Math.min(1, maxDimension / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.round(img.naturalWidth * ratio);
    const height = Math.round(img.naturalHeight * ratio);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('خطا در آماده‌سازی تصویر نقشه');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    return {
      dataUrl,
      width,
      height,
      fileName: file.name,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
