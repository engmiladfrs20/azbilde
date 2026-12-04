import type {
  MeasurementLine,
  MeasurementUnit,
  NormalizedPoint,
  PerspectiveCalibration,
  PhotoCalibration,
  PhotoMeasurementData,
} from '../types/asbuilt';

export interface CalibrationPreset {
  id: string;
  label: string;
  mm: number;
}

export const MEP_CALIBRATION_PRESETS: CalibrationPreset[] = [
  { id: 'pipe_110', label: 'لوله Ø110mm', mm: 110 },
  { id: 'pipe_90', label: 'لوله Ø90mm', mm: 90 },
  { id: 'pipe_75', label: 'لوله Ø75mm', mm: 75 },
  { id: 'pipe_63', label: 'لوله Ø63mm', mm: 63 },
  { id: 'pipe_50', label: 'لوله Ø50mm', mm: 50 },
  { id: 'block_20', label: 'بلوک سفالی ۲۰cm', mm: 200 },
  { id: 'block_15', label: 'تیغه ۱۵cm', mm: 150 },
];

/**
 * Solves a 3x3 planar homography matrix H mapping 4 source points -> 4 destination points
 * using Gaussian elimination with partial pivoting (pure client-side math).
 */
export function solveHomography(
  src: [NormalizedPoint, NormalizedPoint, NormalizedPoint, NormalizedPoint],
  dst: [NormalizedPoint, NormalizedPoint, NormalizedPoint, NormalizedPoint]
): number[] | null {
  // Build 8x9 augmented matrix A * h = b where h = [h0..h7], h8 = 1
  const M: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const x = src[i].x;
    const y = src[i].y;
    const u = dst[i].x;
    const v = dst[i].y;
    M.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    M.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }

  const n = 8;
  for (let col = 0; col < n; col++) {
    // Partial pivot
    let maxRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r][col]);
      if (val > maxVal) {
        maxVal = val;
        maxRow = r;
      }
    }
    if (maxVal < 1e-10) return null;
    if (maxRow !== col) {
      const tmp = M[col];
      M[col] = M[maxRow];
      M[maxRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return [
    M[0][8],
    M[1][8],
    M[2][8],
    M[3][8],
    M[4][8],
    M[5][8],
    M[6][8],
    M[7][8],
    1,
  ];
}

export function applyHomography(H: number[], pt: NormalizedPoint): NormalizedPoint | null {
  const w = H[6] * pt.x + H[7] * pt.y + H[8];
  if (Math.abs(w) < 1e-9) return null;
  return {
    x: (H[0] * pt.x + H[1] * pt.y + H[2]) / w,
    y: (H[3] * pt.x + H[4] * pt.y + H[5]) / w,
  };
}

export function buildPerspectiveHomography(
  cal: PerspectiveCalibration,
  imgWidth: number,
  imgHeight: number
): number[] | null {
  if (cal.widthMm <= 0 || cal.heightMm <= 0 || imgWidth <= 0 || imgHeight <= 0) return null;
  const srcPx: [NormalizedPoint, NormalizedPoint, NormalizedPoint, NormalizedPoint] = [
    { x: cal.corners[0].x * imgWidth, y: cal.corners[0].y * imgHeight },
    { x: cal.corners[1].x * imgWidth, y: cal.corners[1].y * imgHeight },
    { x: cal.corners[2].x * imgWidth, y: cal.corners[2].y * imgHeight },
    { x: cal.corners[3].x * imgWidth, y: cal.corners[3].y * imgHeight },
  ];
  const dstMm: [NormalizedPoint, NormalizedPoint, NormalizedPoint, NormalizedPoint] = [
    { x: 0, y: 0 },
    { x: cal.widthMm, y: 0 },
    { x: cal.widthMm, y: cal.heightMm },
    { x: 0, y: cal.heightMm },
  ];
  return solveHomography(srcPx, dstMm);
}

/**
 * Computes exact real-world length of a measurement line in millimeters (mm)
 * given either 2-point linear calibration or 4-point perspective homography calibration.
 */
export function computeLineLengthMm(
  line: { p1: NormalizedPoint; p2: NormalizedPoint },
  calibration: PhotoCalibration | null,
  imgWidth: number,
  imgHeight: number
): number | null {
  if (!calibration || imgWidth <= 0 || imgHeight <= 0) return null;

  if (calibration.mode === 'linear') {
    if (calibration.realLengthMm <= 0) return null;
    const refDx = (calibration.p2.x - calibration.p1.x) * imgWidth;
    const refDy = (calibration.p2.y - calibration.p1.y) * imgHeight;
    const refPx = Math.hypot(refDx, refDy);
    if (refPx < 2) return null;

    const lineDx = (line.p2.x - line.p1.x) * imgWidth;
    const lineDy = (line.p2.y - line.p1.y) * imgHeight;
    const linePx = Math.hypot(lineDx, lineDy);
    return (linePx / refPx) * calibration.realLengthMm;
  }

  // 4-point perspective homography mode
  const H = buildPerspectiveHomography(calibration, imgWidth, imgHeight);
  if (!H) return null;

  const wp1 = applyHomography(H, {
    x: line.p1.x * imgWidth,
    y: line.p1.y * imgHeight,
  });
  const wp2 = applyHomography(H, {
    x: line.p2.x * imgWidth,
    y: line.p2.y * imgHeight,
  });
  if (!wp1 || !wp2) return null;

  const dist = Math.hypot(wp2.x - wp1.x, wp2.y - wp1.y);
  if (!Number.isFinite(dist)) return null;
  return dist;
}

export function formatLength(mm: number | null, unit: MeasurementUnit): string {
  if (mm === null || !Number.isFinite(mm)) return '—';
  if (unit === 'mm') {
    return `${Math.round(mm)} mm`;
  }
  const cm = mm / 10;
  return `${cm >= 100 ? cm.toFixed(1) : cm.toFixed(1)} cm`;
}

export function snapPointOrthogonal(
  anchor: NormalizedPoint,
  target: NormalizedPoint,
  imgWidth: number,
  imgHeight: number
): NormalizedPoint {
  const dxPx = Math.abs((target.x - anchor.x) * imgWidth);
  const dyPx = Math.abs((target.y - anchor.y) * imgHeight);
  if (dxPx >= dyPx) {
    return { x: target.x, y: anchor.y };
  }
  return { x: anchor.x, y: target.y };
}

/**
 * Generates a high-contrast engineering measured JPEG photo with all
 * measurement lines, ticks, and dimension labels permanently baked onto the image.
 */
export async function renderMeasuredPhotoDataUrl(
  photoDataUrl: string,
  measurement: PhotoMeasurementData,
  includeReference = false
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('خطا در خواندن تصویر'));
    el.src = photoDataUrl;
  });

  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);

  const scale = Math.max(0.85, Math.min(2.4, Math.max(w, h) / 1100));

  // Optional reference overlay
  if (includeReference && measurement.calibration) {
    ctx.save();
    if (measurement.calibration.mode === 'linear') {
      const x1 = measurement.calibration.p1.x * w;
      const y1 = measurement.calibration.p1.y * h;
      const x2 = measurement.calibration.p2.x * w;
      const y2 = measurement.calibration.p2.y * h;
      ctx.setLineDash([8 * scale, 5 * scale]);
      ctx.strokeStyle = '#0EA5E9';
      ctx.lineWidth = 2.5 * scale;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    } else {
      const pts = measurement.calibration.corners.map((c) => ({ x: c.x * w, y: c.y * h }));
      ctx.setLineDash([8 * scale, 5 * scale]);
      ctx.strokeStyle = '#0EA5E9';
      ctx.lineWidth = 2.2 * scale;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      pts.slice(1).forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Draw all measurement lines with engineering ticks & high-contrast pills
  measurement.lines.forEach((line: MeasurementLine) => {
    const x1 = line.p1.x * w;
    const y1 = line.p1.y * h;
    const x2 = line.p2.x * w;
    const y2 = line.p2.y * h;
    const mm = computeLineLengthMm(line, measurement.calibration, w, h);
    const dimText = formatLength(mm, measurement.unit);
    const fullLabel = line.label ? `${line.label}: ${dimText}` : dimText;

    const angle = Math.atan2(y2 - y1, x2 - x1);
    const perpX = -Math.sin(angle);
    const perpY = Math.cos(angle);
    const tickLen = 11 * scale;

    ctx.save();
    // Dark outline halo for outdoor contrast
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineWidth = 5.5 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Bright yellow-amber engineering dimension line
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 3 * scale;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Perpendicular end ticks
    for (const [tx, ty] of [
      [x1, y1],
      [x2, y2],
    ]) {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.lineWidth = 5 * scale;
      ctx.beginPath();
      ctx.moveTo(tx - perpX * tickLen, ty - perpY * tickLen);
      ctx.lineTo(tx + perpX * tickLen, ty + perpY * tickLen);
      ctx.stroke();

      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2.6 * scale;
      ctx.beginPath();
      ctx.moveTo(tx - perpX * tickLen, ty - perpY * tickLen);
      ctx.lineTo(tx + perpX * tickLen, ty + perpY * tickLen);
      ctx.stroke();
    }

    // Center dimension label box
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    const fontSize = Math.round(15 * scale);
    ctx.font = `700 ${fontSize}px "JetBrains Mono", "Vazirmatn", sans-serif`;
    const metrics = ctx.measureText(fullLabel);
    const padX = 10 * scale;
    const padY = 6 * scale;
    const boxW = metrics.width + padX * 2;
    const boxH = fontSize + padY * 2;

    const bx = Math.max(8, Math.min(w - boxW - 8, midX - boxW / 2));
    const by = Math.max(8, Math.min(h - boxH - 8, midY - boxH / 2 - 14 * scale));

    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 1.8 * scale;
    ctx.strokeRect(bx, by, boxW, boxH);

    ctx.fillStyle = '#FEF08A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = 'ltr';
    ctx.fillText(fullLabel, bx + boxW / 2, by + boxH / 2 + 1);
    ctx.restore();
  });

  return canvas.toDataURL('image/jpeg', 0.9);
}
