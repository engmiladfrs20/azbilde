import { Droplets, Flame, Fuel, Waves, Zap } from 'lucide-react';
import type { MepCategory } from '../types/asbuilt';

export function MepIcon({
  category,
  className = 'w-4 h-4',
}: {
  category: MepCategory;
  className?: string;
}) {
  switch (category) {
    case 'water':
      return <Droplets className={className} />;
    case 'heating':
      return <Flame className={className} />;
    case 'sewage':
      return <Waves className={className} />;
    case 'gas':
      return <Fuel className={className} />;
    case 'electrical':
      return <Zap className={className} />;
  }
}

export function getDirectionPersianLabel(angle: number): string {
  const norm = ((angle % 360) + 360) % 360;
  if (norm >= 337.5 || norm < 22.5) return 'شرق (راست)';
  if (norm < 67.5) return 'جنوب‌شرق';
  if (norm < 112.5) return 'جنوب (پایین)';
  if (norm < 157.5) return 'جنوب‌غرب';
  if (norm < 202.5) return 'غرب (چپ)';
  if (norm < 247.5) return 'شمال‌غرب';
  if (norm < 292.5) return 'شمال (بالا)';
  return 'شمال‌شرق';
}
