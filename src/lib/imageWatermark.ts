import { MEP_CATEGORIES, type MepCategory, type PinRecord } from '../types/asbuilt';

export interface WatermarkOptions {
  fullCode: string;
  projectName: string;
  blockName: string;
  floorName: string;
  unitName: string;
  category: MepCategory;
  jalaliDateTime: string;
  note: string;
  angle: number;
}

export interface ProcessedPhotoResult {
  dataUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.round((base64.length * 3) / 4);
}

/**
 * Compresses a raw phone/camera image (typically 5-10MB) to ~250-450KB JPEG
 * and permanently burns an engineering As-Built watermark bar onto the image.
 */
export async function compressAndWatermarkPhoto(
  file: File,
  options: WatermarkOptions
): Promise<ProcessedPhotoResult> {
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('خطا در خواندن فایل عکس'));
      el.src = objectUrl;
    });

    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
    const photoW = Math.max(480, Math.round(img.naturalWidth * scale));
    const photoH = Math.max(360, Math.round(img.naturalHeight * scale));

    const hasNote = Boolean(options.note && options.note.trim().length > 0);
    // Proportional engineering footer height so text is always crisp on print & mobile
    const baseUnit = Math.max(14, Math.round(photoW * 0.018));
    const barHeight = Math.round(baseUnit * (hasNote ? 5.9 : 4.4));

    const canvas = document.createElement('canvas');
    canvas.width = photoW;
    canvas.height = photoH + barHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('خطا در پردازش تصویر');

    // Draw main photo
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, photoW, photoH);

    const catMeta = MEP_CATEGORIES[options.category];

    // Subtle top-left corner code tag inside photo frame for instant visibility even if cropped
    const badgePadX = Math.round(baseUnit * 0.75);
    const badgePadY = Math.round(baseUnit * 0.45);
    const badgeFontSize = Math.round(baseUnit * 1.1);
    ctx.font = `700 ${badgeFontSize}px "JetBrains Mono", monospace`;
    const codeMetrics = ctx.measureText(options.fullCode);
    const badgeW = Math.round(codeMetrics.width + badgePadX * 2 + baseUnit * 0.6);
    const badgeH = Math.round(badgeFontSize + badgePadY * 2);
    const margin = Math.round(baseUnit * 0.8);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    ctx.fillRect(margin, margin, badgeW, badgeH);
    ctx.fillStyle = catMeta.color;
    ctx.fillRect(margin, margin, Math.round(baseUnit * 0.35), badgeH);

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.direction = 'ltr';
    ctx.fillText(
      options.fullCode,
      margin + Math.round(baseUnit * 0.55) + badgePadX * 0.4,
      margin + badgeH / 2 + 1
    );

    // Engineering Stamp Strip at bottom (below photo, zero obstruction of pipes!)
    const stripY = photoH;
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, stripY, photoW, barHeight);

    // Colored MEP top accent rule
    const stripeH = Math.max(4, Math.round(baseUnit * 0.28));
    ctx.fillStyle = catMeta.color;
    ctx.fillRect(0, stripY, photoW, stripeH);

    const padX = Math.round(baseUnit * 1.0);
    const row1Y = stripY + stripeH + Math.round(baseUnit * 1.45);
    const row2Y = row1Y + Math.round(baseUnit * 1.65);
    const row3Y = row2Y + Math.round(baseUnit * 1.5);

    // Left side (LTR): Big Bold Engineering Code + Date
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(baseUnit * 1.45)}px "JetBrains Mono", monospace`;
    ctx.fillText(options.fullCode, padX, row1Y);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 ${Math.round(baseUnit * 0.92)}px "Vazirmatn", sans-serif`;
    ctx.fillText(`${options.jalaliDateTime}`, padX, row2Y);

    // Right side (RTL): Location + MEP Type + Project
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(baseUnit * 1.15)}px "Vazirmatn", sans-serif`;
    const locationLine = `${options.blockName}  /  ${options.floorName}  /  ${options.unitName}`;
    ctx.fillText(locationLine, photoW - padX, row1Y);

    // Second line right: MEP category + project name
    ctx.fillStyle = '#93C5FD';
    ctx.font = `600 ${Math.round(baseUnit * 0.95)}px "Vazirmatn", sans-serif`;
    const mepAndProject = `${catMeta.label}  ·  ${options.projectName}`;
    ctx.fillText(mepAndProject, photoW - padX, row2Y);

    // Optional third line: Technical note
    if (hasNote) {
      ctx.fillStyle = '#F8FAFC';
      ctx.font = `500 ${Math.round(baseUnit * 0.92)}px "Vazirmatn", sans-serif`;
      const trimmedNote =
        options.note.trim().length > 90
          ? `${options.note.trim().slice(0, 90)}…`
          : options.note.trim();
      ctx.fillText(`توضیح: ${trimmedNote}`, photoW - padX, row3Y);
    }

    // Smart adaptive compression targeting ~300-480 KB
    let quality = 0.82;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    let sizeBytes = estimateDataUrlBytes(dataUrl);

    if (sizeBytes > 520 * 1024) {
      quality = 0.72;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      sizeBytes = estimateDataUrlBytes(dataUrl);
    }
    if (sizeBytes > 650 * 1024) {
      quality = 0.62;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      sizeBytes = estimateDataUrlBytes(dataUrl);
    }

    return {
      dataUrl,
      width: canvas.width,
      height: canvas.height,
      sizeBytes,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Generates a composite PNG of the floorplan with all pins, FOV cones,
 * direction arrows, and short codes baked in for downloading or archiving.
 */
export async function renderAnnotatedBlueprintPng(
  planDataUrl: string,
  pins: PinRecord[],
  showUnitPrefix: boolean
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('خطا در بارگذاری تصویر نقشه'));
    el.src = planDataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);

  const scaleFactor = Math.max(0.75, Math.min(2.2, canvas.width / 1400));

  for (const pin of pins) {
    const px = (pin.x / 100) * canvas.width;
    const py = (pin.y / 100) * canvas.height;
    const cat = MEP_CATEGORIES[pin.category];
    const rad = (pin.angle * Math.PI) / 180;

    // FOV Cone
    const coneLen = 58 * scaleFactor;
    const halfSpread = (28 * Math.PI) / 180;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, coneLen, rad - halfSpread, rad + halfSpread);
    ctx.closePath();
    ctx.fillStyle = `${cat.color}38`;
    ctx.fill();
    ctx.strokeStyle = `${cat.color}B8`;
    ctx.lineWidth = 1.6 * scaleFactor;
    ctx.stroke();

    // Direction arrow shaft
    const arrowLen = 40 * scaleFactor;
    const ax = px + Math.cos(rad) * arrowLen;
    const ay = py + Math.sin(rad) * arrowLen;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(ax, ay);
    ctx.strokeStyle = cat.color;
    ctx.lineWidth = 3 * scaleFactor;
    ctx.stroke();

    // Pin center badge
    const r = 16 * scaleFactor;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = cat.color;
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3 * scaleFactor;
    ctx.stroke();

    // Short label text
    const label = showUnitPrefix ? pin.unitShortCode : pin.shortCode;
    const fontSize = Math.round(13 * scaleFactor);
    ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = 'ltr';

    if (showUnitPrefix) {
      // Draw crisp callout box above pin
      const tw = ctx.measureText(label).width + 12 * scaleFactor;
      const th = 22 * scaleFactor;
      const bx = px - tw / 2;
      const by = py - r - th - 4 * scaleFactor;
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(bx, by, tw, th);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(label, px, by + th / 2 + 1);
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(label, px, py + 1);
    }
    ctx.restore();
  }

  return canvas.toDataURL('image/png');
}
