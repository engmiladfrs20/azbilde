export type MepCategory = 'water' | 'heating' | 'sewage' | 'gas' | 'electrical';

export interface MepCategoryMeta {
  id: MepCategory;
  label: string;
  shortLabel: string;
  color: string;
  softBg: string;
  borderColor: string;
  textColor: string;
}

export const MEP_CATEGORIES: Record<MepCategory, MepCategoryMeta> = {
  water: {
    id: 'water',
    label: 'آب سرد و گرم',
    shortLabel: 'آب',
    color: '#2563EB',
    softBg: '#EFF6FF',
    borderColor: '#BFDBFE',
    textColor: '#1D4ED8',
  },
  heating: {
    id: 'heating',
    label: 'گرمایش / رادیاتور',
    shortLabel: 'گرمایش',
    color: '#DC2626',
    softBg: '#FEF2F2',
    borderColor: '#FECACA',
    textColor: '#B91C1C',
  },
  sewage: {
    id: 'sewage',
    label: 'فاضلاب و ونت',
    shortLabel: 'فاضلاب',
    color: '#16A34A',
    softBg: '#F0FDF4',
    borderColor: '#BBF7D0',
    textColor: '#15803D',
  },
  gas: {
    id: 'gas',
    label: 'لوله‌کشی گاز',
    shortLabel: 'گاز',
    color: '#CA8A04',
    softBg: '#FEFCE8',
    borderColor: '#FEF08A',
    textColor: '#A16207',
  },
  electrical: {
    id: 'electrical',
    label: 'برق و کابل‌کشی',
    shortLabel: 'برق',
    color: '#EA580C',
    softBg: '#FFF7ED',
    borderColor: '#FED7AA',
    textColor: '#C2410C',
  },
};

export const MEP_CATEGORY_LIST: MepCategoryMeta[] = [
  MEP_CATEGORIES.water,
  MEP_CATEGORIES.heating,
  MEP_CATEGORIES.sewage,
  MEP_CATEGORIES.gas,
  MEP_CATEGORIES.electrical,
];

export interface UnitConfig {
  id: string;
  code: string; // e.g. U1, U2, LB, PK
  name: string; // e.g. واحد ۱, لابی
}

export interface PlanGroup {
  id: string;
  name: string; // e.g. نقشه اختصاصی طبقه ۰, نقشه تیپ طبقات ۱ تا ۵
  fileName?: string;
  width?: number;
  height?: number;
  updatedAt?: number;
}

export interface FloorConfig {
  id: string;
  index: number; // 0, 1, 2, ...
  code: string; // F0, F1, F2
  name: string; // طبقه ۰ (همکف), طبقه ۱
  planGroupId: string;
  units: UnitConfig[];
}

export interface BlockConfig {
  id: string;
  code: string; // B1, B2
  name: string; // بلوک ۱
  planGroups: PlanGroup[];
  floors: FloorConfig[];
}

export interface ProjectConfig {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  blocks: BlockConfig[];
}

export type MeasurementUnit = 'cm' | 'mm';

export interface NormalizedPoint {
  x: number; // 0..1 across photo width
  y: number; // 0..1 across photo height
}

export interface LinearCalibration {
  mode: 'linear';
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  realLengthMm: number;
}

export interface PerspectiveCalibration {
  mode: 'perspective';
  // Order: top-left, top-right, bottom-right, bottom-left (in image coords)
  corners: [NormalizedPoint, NormalizedPoint, NormalizedPoint, NormalizedPoint];
  widthMm: number;
  heightMm: number;
}

export type PhotoCalibration = LinearCalibration | PerspectiveCalibration;

export interface MeasurementLine {
  id: string;
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  label?: string;
}

export interface PhotoMeasurementData {
  unit: MeasurementUnit;
  calibration: PhotoCalibration | null;
  lines: MeasurementLine[];
  updatedAt: number;
}

export interface PinRecord {
  id: string;
  projectId: string;
  blockId: string;
  floorId: string;
  unitId: string;
  seqNumber: number;
  fullCode: string; // e.g. B1-F2-U3-04
  shortCode: string; // e.g. 04
  unitShortCode: string; // e.g. U3-04
  x: number; // 0..100 percentage across plan width
  y: number; // 0..100 percentage across plan height
  angle: number; // 0..359 degrees (0 = right/east, 90 = down/south, -90/270 = up/north)
  category: MepCategory;
  note: string;
  createdAt: number;
  jalaliDate: string;
  photoSizeBytes: number;
  measurement?: PhotoMeasurementData;
}

export interface StoredPlanAsset {
  key: string; // `${projectId}__${blockId}__${planGroupId}`
  projectId: string;
  blockId: string;
  planGroupId: string;
  dataUrl: string;
  width: number;
  height: number;
  fileName: string;
  updatedAt: number;
}

export interface StoredPhotoAsset {
  pinId: string;
  projectId: string;
  dataUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export type FloorGroupingMode = 'ground-plus-typical' | 'all-separate';

export interface ProjectWizardInput {
  name: string;
  blockCount: number;
  blockNames?: string[];
  includeGroundFloor: boolean;
  typicalFloorCount: number;
  groupingMode: FloorGroupingMode;
  unitsPerTypicalFloor: number;
  groundFloorUnits: string[];
}

export type ActiveTab = 'map' | 'archive' | 'print' | 'settings';
