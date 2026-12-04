import React from 'react';
import type { PhotoMeasurementData } from '../types/asbuilt';
import { computeLineLengthMm, formatLength } from '../lib/measurementMath';

interface PhotoMeasurementOverlayProps {
  measurement: PhotoMeasurementData;
  imgWidth: number;
  imgHeight: number;
}

/**
 * Non-destructive vector SVG overlay rendering saved calibrated measurements
 * accurately over any photo container (used in PinDetailModal and A4 PrintReportView).
 */
export function PhotoMeasurementOverlay({
  measurement,
  imgWidth,
  imgHeight,
}: PhotoMeasurementOverlayProps) {
  if (!measurement || measurement.lines.length === 0 || imgWidth <= 0 || imgHeight <= 0) {
    return null;
  }

  const scale = Math.max(0.85, Math.min(2.2, Math.max(imgWidth, imgHeight) / 1100));

  return (
    <svg
      viewBox={`0 0 ${imgWidth} ${imgHeight}`}
      preserveAspectRatio="xMidYMid meet"
      className="absolute inset-0 w-full h-full pointer-events-none"
    >
      {measurement.lines.map((line) => {
        const x1 = line.p1.x * imgWidth;
        const y1 = line.p1.y * imgHeight;
        const x2 = line.p2.x * imgWidth;
        const y2 = line.p2.y * imgHeight;
        const mm = computeLineLengthMm(line, measurement.calibration, imgWidth, imgHeight);
        const dimText = formatLength(mm, measurement.unit);
        const labelText = line.label ? `${line.label}: ${dimText}` : dimText;

        const angle = Math.atan2(y2 - y1, x2 - x1);
        const px = -Math.sin(angle) * 10 * scale;
        const py = Math.cos(angle) * 10 * scale;

        const midX = (x1 + x2) / 2;
        const midY = (y1 + y2) / 2;
        const fontSize = Math.round(14 * scale);
        const boxW = Math.max(66 * scale, labelText.length * fontSize * 0.62 + 18 * scale);
        const boxH = fontSize + 12 * scale;
        const bx = Math.max(6, Math.min(imgWidth - boxW - 6, midX - boxW / 2));
        const by = Math.max(6, Math.min(imgHeight - boxH - 6, midY - boxH - 8 * scale));

        return (
          <g key={line.id}>
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="#0F172A"
              strokeOpacity={0.85}
              strokeWidth={5 * scale}
              strokeLinecap="round"
            />
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="#FACC15"
              strokeWidth={2.6 * scale}
              strokeLinecap="round"
            />
            {/* Ticks */}
            <line
              x1={x1 - px}
              y1={y1 - py}
              x2={x1 + px}
              y2={y1 + py}
              stroke="#FACC15"
              strokeWidth={2.4 * scale}
            />
            <line
              x1={x2 - px}
              y1={y2 - py}
              x2={x2 + px}
              y2={y2 + py}
              stroke="#FACC15"
              strokeWidth={2.4 * scale}
            />
            {/* Label Pill */}
            <rect
              x={bx}
              y={by}
              width={boxW}
              height={boxH}
              rx={5 * scale}
              fill="#0F172A"
              fillOpacity={0.92}
              stroke="#FACC15"
              strokeWidth={1.6 * scale}
            />
            <text
              x={bx + boxW / 2}
              y={by + boxH / 2 + fontSize * 0.34}
              textAnchor="middle"
              fill="#FEF08A"
              fontSize={fontSize}
              fontWeight="700"
              fontFamily="'JetBrains Mono', 'Vazirmatn', sans-serif"
            >
              {labelText}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
