import JSZip from 'jszip';
import type {
  PhotoMeasurementData,
  PinRecord,
  ProjectConfig,
  StoredPhotoAsset,
  StoredPlanAsset,
} from '../types/asbuilt';
import {
  bulkImportProjectData,
  getPhotosByProject,
  getPinsByProject,
  getPlansByProject,
} from './db';
import { makePlanKey } from './projectFactory';
import { APP_VERSION } from './version';

interface BackupManifest {
  version: number;
  appVersion?: string;
  exportedAt: number;
  project: ProjectConfig;
  pins: PinRecord[];
  plansMeta: Array<{
    key: string;
    blockId: string;
    planGroupId: string;
    width: number;
    height: number;
    fileName: string;
    updatedAt: number;
    zipPath: string;
  }>;
  photosMeta: Array<{
    pinId: string;
    fullCode: string;
    width: number;
    height: number;
    sizeBytes: number;
    zipPath: string;
  }>;
}

function dataUrlToBase64(dataUrl: string): { mime: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
  if (!match) {
    return { mime: 'image/jpeg', base64: dataUrl };
  }
  return { mime: match[1], base64: match[2] };
}

function sanitizeMeasurement(raw: unknown): PhotoMeasurementData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const candidate = raw as Partial<PhotoMeasurementData>;
  if (!candidate.calibration || !Array.isArray(candidate.lines)) return undefined;
  const unit = candidate.unit === 'mm' ? 'mm' : 'cm';
  return {
    unit,
    calibration: candidate.calibration,
    lines: candidate.lines.filter(
      (l) =>
        l &&
        typeof l.id === 'string' &&
        l.p1 &&
        l.p2 &&
        Number.isFinite(l.p1.x) &&
        Number.isFinite(l.p1.y) &&
        Number.isFinite(l.p2.x) &&
        Number.isFinite(l.p2.y)
    ),
    updatedAt: Number.isFinite(candidate.updatedAt) ? Number(candidate.updatedAt) : Date.now(),
  };
}

function normalizeImportedProject(raw: ProjectConfig): ProjectConfig {
  const now = Date.now();
  return {
    ...raw,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : 'پروژه بازیابی‌شده',
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
    blocks: (raw.blocks || []).map((b, bi) => ({
      ...b,
      code: b.code || `B${bi + 1}`,
      name: b.name || `بلوک ${bi + 1}`,
      planGroups: Array.isArray(b.planGroups) ? b.planGroups : [],
      floors: (Array.isArray(b.floors) ? b.floors : []).map((f, fi) => ({
        ...f,
        index: Number.isFinite(f.index) ? f.index : fi,
        code: f.code || `F${fi}`,
        name: f.name || `طبقه ${fi}`,
        units: Array.isArray(f.units) ? f.units : [],
      })),
    })),
  };
}

function normalizeImportedPins(rawPins: unknown, projectId: string): PinRecord[] {
  if (!Array.isArray(rawPins)) return [];
  return rawPins
    .filter((item): item is PinRecord => Boolean(item && typeof item === 'object' && 'id' in item))
    .map((pin) => {
      const measurement = sanitizeMeasurement((pin as PinRecord).measurement);
      const normalized: PinRecord = {
        ...pin,
        projectId,
        note: typeof pin.note === 'string' ? pin.note : '',
        angle: Number.isFinite(pin.angle) ? pin.angle : 0,
        x: Number.isFinite(pin.x) ? pin.x : 50,
        y: Number.isFinite(pin.y) ? pin.y : 50,
        seqNumber: Number.isFinite(pin.seqNumber) ? pin.seqNumber : 1,
        photoSizeBytes: Number.isFinite(pin.photoSizeBytes) ? pin.photoSizeBytes : 0,
        createdAt: Number.isFinite(pin.createdAt) ? pin.createdAt : Date.now(),
        jalaliDate: typeof pin.jalaliDate === 'string' ? pin.jalaliDate : '',
      };
      if (measurement) {
        normalized.measurement = measurement;
      } else {
        delete normalized.measurement;
      }
      return normalized;
    });
}

export async function exportProjectToZip(project: ProjectConfig): Promise<{
  blob: Blob;
  fileName: string;
}> {
  const [plans, pins, photos] = await Promise.all([
    getPlansByProject(project.id),
    getPinsByProject(project.id),
    getPhotosByProject(project.id),
  ]);

  const zip = new JSZip();
  const plansFolder = zip.folder('plans')!;
  const photosFolder = zip.folder('photos')!;

  const plansMeta: BackupManifest['plansMeta'] = [];
  plans.forEach((plan, idx) => {
    const { mime, base64 } = dataUrlToBase64(plan.dataUrl);
    const ext = mime.includes('png') ? 'png' : 'jpg';
    const zipPath = `plans/plan_${idx + 1}_${plan.blockId}_${plan.planGroupId}.${ext}`;
    plansFolder.file(zipPath.replace('plans/', ''), base64, { base64: true });
    plansMeta.push({
      key: plan.key,
      blockId: plan.blockId,
      planGroupId: plan.planGroupId,
      width: plan.width,
      height: plan.height,
      fileName: plan.fileName,
      updatedAt: plan.updatedAt,
      zipPath,
    });
  });

  const pinById = new Map(pins.map((p) => [p.id, p]));
  const photosMeta: BackupManifest['photosMeta'] = [];
  photos.forEach((photo, idx) => {
    const pin = pinById.get(photo.pinId);
    const safeCode = (pin?.fullCode || `photo_${idx + 1}`).replace(/[^A-Za-z0-9_-]/g, '_');
    const { mime, base64 } = dataUrlToBase64(photo.dataUrl);
    const ext = mime.includes('png') ? 'png' : 'jpg';
    const zipPath = `photos/${safeCode}.${ext}`;
    photosFolder.file(`${safeCode}.${ext}`, base64, { base64: true });
    photosMeta.push({
      pinId: photo.pinId,
      fullCode: pin?.fullCode || safeCode,
      width: photo.width,
      height: photo.height,
      sizeBytes: photo.sizeBytes,
      zipPath,
    });
  });

  const manifest: BackupManifest = {
    version: 1,
    appVersion: APP_VERSION,
    exportedAt: Date.now(),
    project,
    pins,
    plansMeta,
    photosMeta,
  };

  zip.file('project.json', JSON.stringify(manifest, null, 2));

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const safeProjectName = project.name.replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, '_').slice(0, 40);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `AsBuilt_${safeProjectName}_v${APP_VERSION}_${dateStamp}.zip`;

  return { blob, fileName };
}

export async function importProjectFromZip(file: File): Promise<{
  project: ProjectConfig;
  pinCount: number;
  planCount: number;
  sourceAppVersion: string;
}> {
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('project.json');
  if (!manifestFile) {
    throw new Error('فایل پشتیبان معتبر نیست (project.json یافت نشد).');
  }

  const manifestText = await manifestFile.async('string');
  const manifest = JSON.parse(manifestText) as Partial<BackupManifest>;
  if (!manifest.project || !Array.isArray(manifest.project.blocks)) {
    throw new Error('ساختار پروژه در فایل پشتیبان نامعتبر است.');
  }

  const project = normalizeImportedProject(manifest.project);
  const normalizedPins = normalizeImportedPins(manifest.pins, project.id);
  const restoredPlans: StoredPlanAsset[] = [];

  for (const pm of manifest.plansMeta || []) {
    const planEntry = zip.file(pm.zipPath);
    if (!planEntry) continue;
    const base64 = await planEntry.async('base64');
    const mime = pm.zipPath.endsWith('.png') ? 'image/png' : 'image/jpeg';
    restoredPlans.push({
      key: makePlanKey(project.id, pm.blockId, pm.planGroupId),
      projectId: project.id,
      blockId: pm.blockId,
      planGroupId: pm.planGroupId,
      dataUrl: `data:${mime};base64,${base64}`,
      width: Number.isFinite(pm.width) ? pm.width : 1600,
      height: Number.isFinite(pm.height) ? pm.height : 1130,
      fileName: pm.fileName || 'plan.png',
      updatedAt: Number.isFinite(pm.updatedAt) ? pm.updatedAt : Date.now(),
    });
  }

  const restoredPhotos: StoredPhotoAsset[] = [];
  for (const phm of manifest.photosMeta || []) {
    const photoEntry = zip.file(phm.zipPath);
    if (!photoEntry) continue;
    const base64 = await photoEntry.async('base64');
    const mime = phm.zipPath.endsWith('.png') ? 'image/png' : 'image/jpeg';
    restoredPhotos.push({
      pinId: phm.pinId,
      projectId: project.id,
      dataUrl: `data:${mime};base64,${base64}`,
      width: Number.isFinite(phm.width) ? phm.width : 1600,
      height: Number.isFinite(phm.height) ? phm.height : 1200,
      sizeBytes: Number.isFinite(phm.sizeBytes) ? phm.sizeBytes : 0,
    });
  }

  await bulkImportProjectData(project, restoredPlans, normalizedPins, restoredPhotos);

  return {
    project,
    pinCount: normalizedPins.length,
    planCount: restoredPlans.length,
    sourceAppVersion: manifest.appVersion || '1.00',
  };
}

