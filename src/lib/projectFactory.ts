import type {
  BlockConfig,
  FloorConfig,
  PlanGroup,
  ProjectConfig,
  ProjectWizardInput,
  UnitConfig,
} from '../types/asbuilt';

export function generateId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function makePlanKey(projectId: string, blockId: string, planGroupId: string): string {
  return `${projectId}__${blockId}__${planGroupId}`;
}

export function toPersianDigits(value: string | number): string {
  const persian = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(value).replace(/\d/g, (d) => persian[Number(d)]);
}

export function formatJalaliDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toISOString().slice(0, 10);
  }
}

export function formatJalaliDateTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleString();
  }
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '۰ کیلوبایت';
  if (bytes < 1024 * 1024) {
    return `${toPersianDigits(Math.max(1, Math.round(bytes / 1024)))} کیلوبایت`;
  }
  return `${toPersianDigits((bytes / (1024 * 1024)).toFixed(2))} مگابایت`;
}

export function createProjectFromWizard(input: ProjectWizardInput): ProjectConfig {
  const now = Date.now();
  const projectId = generateId('proj');
  const blockCount = Math.max(1, Math.min(20, Math.round(input.blockCount || 1)));
  const typicalFloorCount = Math.max(0, Math.min(40, Math.round(input.typicalFloorCount || 0)));
  const unitsPerTypical = Math.max(1, Math.min(30, Math.round(input.unitsPerTypicalFloor || 1)));

  const groundUnitNames =
    input.groundFloorUnits.length > 0
      ? input.groundFloorUnits
      : ['لابی', 'پارکینگ', 'موتورخانه', 'واحد همکف'];

  const blocks: BlockConfig[] = [];

  for (let b = 1; b <= blockCount; b++) {
    const blockId = generateId(`b${b}`);
    const planGroups: PlanGroup[] = [];
    const floors: FloorConfig[] = [];

    if (input.includeGroundFloor) {
      const groundGroupId = generateId(`pg_g_${b}`);
      planGroups.push({
        id: groundGroupId,
        name: 'نقشه اختصاصی طبقه ۰ (همکف)',
      });

      const groundUnits: UnitConfig[] = groundUnitNames.map((uName, idx) => ({
        id: generateId(`u_g_${b}_${idx + 1}`),
        code: `G${idx + 1}`,
        name: uName.trim() || `بخش ${toPersianDigits(idx + 1)}`,
      }));

      floors.push({
        id: generateId(`f0_${b}`),
        index: 0,
        code: 'F0',
        name: 'طبقه ۰ (همکف)',
        planGroupId: groundGroupId,
        units: groundUnits,
      });
    }

    if (typicalFloorCount > 0) {
      let sharedTypicalGroupId = '';
      if (input.groupingMode === 'ground-plus-typical') {
        sharedTypicalGroupId = generateId(`pg_typ_${b}`);
        planGroups.push({
          id: sharedTypicalGroupId,
          name:
            typicalFloorCount === 1
              ? 'نقشه طبقه ۱'
              : `نقشه تیپ طبقات ${toPersianDigits(1)} تا ${toPersianDigits(typicalFloorCount)}`,
        });
      }

      for (let f = 1; f <= typicalFloorCount; f++) {
        let floorPlanGroupId = sharedTypicalGroupId;
        if (input.groupingMode === 'all-separate') {
          floorPlanGroupId = generateId(`pg_f${f}_${b}`);
          planGroups.push({
            id: floorPlanGroupId,
            name: `نقشه اختصاصی طبقه ${toPersianDigits(f)}`,
          });
        }

        const units: UnitConfig[] = [];
        for (let u = 1; u <= unitsPerTypical; u++) {
          units.push({
            id: generateId(`u_${b}_${f}_${u}`),
            code: `U${u}`,
            name: `واحد ${toPersianDigits(u)}`,
          });
        }

        floors.push({
          id: generateId(`f${f}_${b}`),
          index: f,
          code: `F${f}`,
          name: `طبقه ${toPersianDigits(f)}`,
          planGroupId: floorPlanGroupId,
          units,
        });
      }
    }

    const customName = input.blockNames?.[b - 1]?.trim();
    blocks.push({
      id: blockId,
      code: `B${b}`,
      name: customName || `بلوک ${toPersianDigits(b)}`,
      planGroups,
      floors,
    });
  }

  return {
    id: projectId,
    name: input.name.trim() || 'پروژه ساختمانی جدید',
    createdAt: now,
    updatedAt: now,
    blocks,
  };
}

export function createDefaultSampleProject(): ProjectConfig {
  return createProjectFromWizard({
    name: 'مجتمع مسکونی نمونه (۴ بلوک)',
    blockCount: 4,
    includeGroundFloor: true,
    typicalFloorCount: 5,
    groupingMode: 'ground-plus-typical',
    unitsPerTypicalFloor: 4,
    groundFloorUnits: ['لابی و ورودی', 'پارکینگ', 'موتورخانه', 'واحد همکف'],
  });
}

/**
 * Generates a crisp, CAD-style architectural floorplan PNG data URL
 * so users can immediately test pin placement, zoom, camera angles, and printing
 * before uploading their own PDF blueprints.
 */
export function generateSampleBlueprintDataUrl(
  type: 'typical' | 'ground',
  title: string
): { dataUrl: string; width: number; height: number } {
  const width = 1800;
  const height = 1260;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Outer engineering border & title frame
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 36, width - 72, height - 72);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(46, 46, width - 92, height - 92);

  // Subtle CAD grid
  ctx.strokeStyle = '#F1F5F9';
  ctx.lineWidth = 1;
  for (let x = 90; x < width - 70; x += 60) {
    ctx.beginPath();
    ctx.moveTo(x, 60);
    ctx.lineTo(x, height - 130);
    ctx.stroke();
  }
  for (let y = 90; y < height - 130; y += 60) {
    ctx.beginPath();
    ctx.moveTo(60, y);
    ctx.lineTo(width - 60, y);
    ctx.stroke();
  }

  // Axis lines (A, B, C, D / 1, 2, 3, 4)
  const xAxes = [170, 560, 900, 1240, 1630];
  const xLabels = ['A', 'B', 'C', 'D', 'E'];
  const yAxes = [150, 480, 630, 780, 1060];
  const yLabels = ['1', '2', '3', '4', '5'];

  ctx.save();
  ctx.setLineDash([12, 8, 3, 8]);
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.2;

  xAxes.forEach((x, idx) => {
    ctx.beginPath();
    ctx.moveTo(x, 110);
    ctx.lineTo(x, 1095);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(x, 90, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 16px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(xLabels[idx], x, 91);
    ctx.setLineDash([12, 8, 3, 8]);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.2;
  });

  yAxes.forEach((y, idx) => {
    ctx.beginPath();
    ctx.moveTo(120, y);
    ctx.lineTo(1680, y);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(96, y, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 16px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(yLabels[idx], 96, y + 1);
    ctx.setLineDash([12, 8, 3, 8]);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.2;
  });
  ctx.restore();

  const drawWall = (x1: number, y1: number, x2: number, y2: number, thick = 10) => {
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = thick;
    ctx.lineCap = 'square';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  const drawPartition = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 5;
    ctx.lineCap = 'square';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  const drawShaft = (x: number, y: number, w: number, h: number, label: string) => {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + h);
    ctx.moveTo(x + w, y);
    ctx.lineTo(x, y + h);
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.font = '600 13px "Vazirmatn", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, x + w / 2, y - 8);
  };

  const drawRoomLabel = (x: number, y: number, main: string, sub?: string) => {
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 22px "Vazirmatn", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(main, x, y);
    if (sub) {
      ctx.fillStyle = '#64748B';
      ctx.font = '500 15px "Vazirmatn", sans-serif';
      ctx.fillText(sub, x, y + 28);
    }
  };

  // Building outer walls
  drawWall(170, 150, 1630, 150, 12);
  drawWall(1630, 150, 1630, 1060, 12);
  drawWall(1630, 1060, 170, 1060, 12);
  drawWall(170, 1060, 170, 150, 12);

  if (type === 'typical') {
    // Central stairwell & elevator core
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(770, 480, 260, 300);
    drawWall(770, 480, 1030, 480, 9);
    drawWall(1030, 480, 1030, 780, 9);
    drawWall(770, 780, 1030, 780, 9);
    drawWall(770, 480, 770, 780, 9);

    // Stairs lines
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.5;
    for (let s = 0; s < 10; s++) {
      const sy = 505 + s * 22;
      ctx.beginPath();
      ctx.moveTo(785, sy);
      ctx.lineTo(885, sy);
      ctx.stroke();
    }
    // Elevator X box
    ctx.strokeRect(915, 510, 95, 110);
    ctx.beginPath();
    ctx.moveTo(915, 510);
    ctx.lineTo(1010, 620);
    ctx.moveTo(1010, 510);
    ctx.lineTo(915, 620);
    ctx.stroke();
    drawRoomLabel(900, 735, 'راه‌پله و آسانسور', 'رایزر مرکزی');

    // Dividers between 4 units
    drawWall(900, 150, 900, 480, 9);
    drawWall(900, 780, 900, 1060, 9);
    drawWall(170, 630, 770, 630, 9);
    drawWall(1030, 630, 1630, 630, 9);

    // Unit 1 (Top Right in RTL visual)
    drawPartition(1240, 150, 1240, 420);
    drawPartition(1240, 420, 1630, 420);
    drawPartition(1030, 380, 1240, 380);
    drawShaft(1045, 395, 55, 55, 'داکت');
    drawRoomLabel(1435, 280, 'واحد ۱ - پذیرایی', 'گرمایش از کف / کلکتور');
    drawRoomLabel(1135, 265, 'آشپزخانه و پکیج', 'آب · گاز · فاضلاب');
    drawRoomLabel(1435, 525, 'اتاق خواب و سرویس', 'حمام · سرویس بهداشتی');

    // Unit 2 (Top Left)
    drawPartition(560, 150, 560, 420);
    drawPartition(170, 420, 560, 420);
    drawPartition(560, 380, 770, 380);
    drawShaft(700, 395, 55, 55, 'داکت');
    drawRoomLabel(365, 280, 'واحد ۲ - پذیرایی', 'تابلو برق و انشعابات');
    drawRoomLabel(665, 265, 'آشپزخانه و پکیج', 'آب · گاز · فاضلاب');
    drawRoomLabel(365, 525, 'اتاق خواب و سرویس', 'حمام · سرویس بهداشتی');

    // Unit 3 (Bottom Right)
    drawPartition(1240, 780, 1240, 1060);
    drawPartition(1240, 780, 1630, 780);
    drawPartition(1030, 820, 1240, 820);
    drawShaft(1045, 750, 55, 55, 'داکت');
    drawRoomLabel(1435, 925, 'واحد ۳ - پذیرایی', 'مسیر رادیاتور و برق');
    drawRoomLabel(1135, 940, 'آشپزخانه و کلکتور', 'آب · گاز · فاضلاب');
    drawRoomLabel(1435, 705, 'اتاق خواب و سرویس', 'لوله‌کشی سرویس');

    // Unit 4 (Bottom Left)
    drawPartition(560, 780, 560, 1060);
    drawPartition(170, 780, 560, 780);
    drawPartition(560, 820, 770, 820);
    drawShaft(700, 750, 55, 55, 'داکت');
    drawRoomLabel(365, 925, 'واحد ۴ - پذیرایی', 'مسیر رادیاتور و برق');
    drawRoomLabel(665, 940, 'آشپزخانه و کلکتور', 'آب · گاز · فاضلاب');
    drawRoomLabel(365, 705, 'اتاق خواب و سرویس', 'لوله‌کشی سرویس');
  } else {
    // Ground floor (Floor 0): Parking, Lobby, Mechanical Room, Ground Unit
    drawWall(170, 580, 1040, 580, 9);
    drawWall(1040, 150, 1040, 1060, 9);
    drawWall(600, 150, 600, 580, 9);

    // Parking bays lines
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    for (let p = 0; p < 4; p++) {
      const px = 220 + p * 195;
      ctx.strokeRect(px, 660, 170, 340);
      ctx.fillStyle = '#64748B';
      ctx.font = '600 15px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`P-0${p + 1}`, px + 85, 830);
    }
    ctx.setLineDash([]);

    drawShaft(520, 175, 65, 65, 'رایزر اصلی');
    drawRoomLabel(385, 360, 'موتورخانه مرکزی', 'کلکتور اصلی · پمپ‌ها · بوستر آب');
    drawRoomLabel(820, 360, 'لابی و ورودی اصلی', 'تابلو برق کنتورها · اعلام حریق');
    drawRoomLabel(1335, 420, 'واحد همکف', 'تاسیسات اختصاصی همکف');
    drawRoomLabel(1335, 830, 'انباری‌ها و حیاط خلوت', 'مسیر اصلی فاضلاب به اگو');
    drawRoomLabel(600, 625, 'محوطه پارکینگ و رمپ', 'لوله‌های زیرسقفی فاضلاب و آتش‌نشانی');
  }

  // Structural columns
  ctx.fillStyle = '#0F172A';
  xAxes.forEach((x) => {
    yAxes.forEach((y) => {
      if (y === 630 && (x === 900)) return;
      ctx.fillRect(x - 10, y - 10, 20, 20);
    });
  });

  // Title Block at bottom
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(48, height - 122, width - 96, 74);
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(48, height - 122);
  ctx.lineTo(width - 48, height - 122);
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 24px "Vazirmatn", sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, width - 75, height - 85);

  ctx.fillStyle = '#475569';
  ctx.font = '500 15px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('AS-BUILT MEP SAMPLE PLAN | SCALE 1:100 | DWG-REF', 75, height - 85);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width,
    height,
  };
}
