import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Crosshair,
  Download,
  Eye,
  Images,
  Layers,
  Loader2,
  Map as MapIcon,
  Printer,
  Settings,
  X,
} from 'lucide-react';
import {
  MEP_CATEGORIES,
  MEP_CATEGORY_LIST,
  type ActiveTab,
  type MepCategory,
  type PhotoMeasurementData,
  type PinRecord,
  type ProjectConfig,
  type StoredPhotoAsset,
  type StoredPlanAsset,
  type UnitConfig,
} from './types/asbuilt';
import {
  deleteBlockAssetsCascade,
  deletePinWithPhoto,
  deleteProjectCascade,
  getAllProjects,
  getPhotosByProject,
  getPinsByProject,
  getPlansByProject,
  savePinWithPhoto,
  savePlanAsset,
  saveProject,
} from './lib/db';
import {
  createDefaultSampleProject,
  generateId,
  generateSampleBlueprintDataUrl,
  makePlanKey,
  toPersianDigits,
} from './lib/projectFactory';
import type { RenderedPlanResult } from './lib/pdfRenderer';
import type { ProcessedPhotoResult } from './lib/imageWatermark';
import { BlueprintCanvas } from './components/BlueprintCanvas';
import { PlanUploadModal } from './components/PlanUploadModal';
import { PinCaptureModal } from './components/PinCaptureModal';
import { PinDetailModal } from './components/PinDetailModal';
import { ArchiveView } from './components/ArchiveView';
import { PrintReportView } from './components/PrintReportView';
import { ProjectSettingsView } from './components/ProjectSettingsView';
import { MepIcon } from './components/MepIcons';
import { downloadStandaloneOfflineHtml } from './lib/downloadOfflineFile';
import { APP_VERSION } from './lib/version';

const ACTIVE_PROJECT_LS_KEY = 'asbuilt_active_project_id';

function isRunningStandaloneFile(): boolean {
  if (typeof __IS_SINGLE_FILE_BUILD__ !== 'undefined' && __IS_SINGLE_FILE_BUILD__) {
    return true;
  }
  if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
    return true;
  }
  return false;
}

function safeGetLs(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetLs(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage errors in restricted mobile WebViews
  }
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [showOfflineDownloadBar, setShowOfflineDownloadBar] = useState(
    () => !isRunningStandaloneFile()
  );
  const [downloadingOffline, setDownloadingOffline] = useState(false);
  const [projects, setProjects] = useState<ProjectConfig[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ActiveTab>('map');

  // Location selection
  const [selectedBlockId, setSelectedBlockId] = useState<string>('');
  const [selectedFloorId, setSelectedFloorId] = useState<string>('');
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');

  // Map view filters (default: selected unit only, toggleable to whole floor)
  const [showWholeFloor, setShowWholeFloor] = useState(false);
  const [mepFilter, setMepFilter] = useState<MepCategory | 'all'>('all');

  // Stored data for active project
  const [plansByKey, setPlansByKey] = useState<Record<string, StoredPlanAsset>>({});
  const [pins, setPins] = useState<PinRecord[]>([]);
  const [photosByPinId, setPhotosByPinId] = useState<Record<string, string>>({});

  // Interactive placement & modals
  const [isPlacementMode, setIsPlacementMode] = useState(false);
  const [draftPin, setDraftPin] = useState<{
    x: number;
    y: number;
    angle: number;
    category: MepCategory;
    unitId: string;
  } | null>(null);
  const [inspectPinId, setInspectPinId] = useState<string | null>(null);
  const [uploadModalTarget, setUploadModalTarget] = useState<{
    blockId: string;
    planGroupId: string;
  } | null>(null);

  const loadProjectAssets = useCallback(async (projectId: string) => {
    const [planList, pinList, photoList] = await Promise.all([
      getPlansByProject(projectId),
      getPinsByProject(projectId),
      getPhotosByProject(projectId),
    ]);

    const pMap: Record<string, StoredPlanAsset> = {};
    for (const pl of planList) {
      pMap[pl.key] = pl;
    }
    const phMap: Record<string, string> = {};
    for (const ph of photoList) {
      phMap[ph.pinId] = ph.dataUrl;
    }

    setPlansByKey(pMap);
    setPins(pinList);
    setPhotosByPinId(phMap);
  }, []);

  // Bootstrap offline IndexedDB on mount
  useEffect(() => {
    let mounted = true;
    async function init() {
      try {
        let all = await getAllProjects();
        if (all.length === 0) {
          const sample = createDefaultSampleProject();
          await saveProject(sample);
          all = [sample];
        }
        all.sort((a, b) => b.updatedAt - a.updatedAt);

        const savedId = safeGetLs(ACTIVE_PROJECT_LS_KEY);
        const initialProject =
          all.find((p) => p.id === savedId) || all[0];

        if (!mounted) return;
        setProjects(all);
        setActiveProjectId(initialProject.id);

        const firstBlock = initialProject.blocks[0];
        const firstFloor = firstBlock?.floors[0];
        const firstUnit = firstFloor?.units[0];
        if (firstBlock) setSelectedBlockId(firstBlock.id);
        if (firstFloor) setSelectedFloorId(firstFloor.id);
        if (firstUnit) setSelectedUnitId(firstUnit.id);

        await loadProjectAssets(initialProject.id);
      } finally {
        if (mounted) setBooting(false);
      }
    }
    init();
    return () => {
      mounted = false;
    };
  }, [loadProjectAssets]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0] || null,
    [projects, activeProjectId]
  );

  // Resolve current Block -> Floor -> Unit safely even after structure edits
  const activeBlock = useMemo(() => {
    if (!activeProject) return null;
    return (
      activeProject.blocks.find((b) => b.id === selectedBlockId) ||
      activeProject.blocks[0] ||
      null
    );
  }, [activeProject, selectedBlockId]);

  const activeFloor = useMemo(() => {
    if (!activeBlock) return null;
    return (
      activeBlock.floors.find((f) => f.id === selectedFloorId) ||
      activeBlock.floors[0] ||
      null
    );
  }, [activeBlock, selectedFloorId]);

  const activeUnit = useMemo(() => {
    if (!activeFloor) return null;
    return (
      activeFloor.units.find((u) => u.id === selectedUnitId) ||
      activeFloor.units[0] ||
      null
    );
  }, [activeFloor, selectedUnitId]);

  const activePlanGroup = useMemo(() => {
    if (!activeBlock || !activeFloor) return null;
    return (
      activeBlock.planGroups.find((pg) => pg.id === activeFloor.planGroupId) ||
      activeBlock.planGroups[0] ||
      null
    );
  }, [activeBlock, activeFloor]);

  const activePlanKey = useMemo(() => {
    if (!activeProject || !activeBlock || !activePlanGroup) return '';
    return makePlanKey(activeProject.id, activeBlock.id, activePlanGroup.id);
  }, [activeProject, activeBlock, activePlanGroup]);

  const activePlanAsset = activePlanKey ? plansByKey[activePlanKey] || null : null;

  const sharedFloorNamesForActivePlan = useMemo(() => {
    if (!activeBlock || !activePlanGroup) return [];
    return activeBlock.floors
      .filter((f) => f.planGroupId === activePlanGroup.id)
      .map((f) => f.name);
  }, [activeBlock, activePlanGroup]);

  // Map of unit display name & order on active floor
  const activeFloorUnitOrder = useMemo(() => {
    const map = new Map<string, { name: string; order: number }>();
    activeFloor?.units.forEach((u, idx) => {
      map.set(u.id, { name: u.name, order: idx });
    });
    return map;
  }, [activeFloor]);

  // Pins visible on current blueprint (sorted by Unit order -> Sequence number)
  const visibleMapPins = useMemo(() => {
    if (!activeBlock || !activeFloor || !activeUnit) return [];
    return pins
      .filter((p) => {
        if (p.blockId !== activeBlock.id || p.floorId !== activeFloor.id) return false;
        if (!showWholeFloor && p.unitId !== activeUnit.id) return false;
        if (mepFilter !== 'all' && p.category !== mepFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const uOrder =
          (activeFloorUnitOrder.get(a.unitId)?.order ?? 0) -
          (activeFloorUnitOrder.get(b.unitId)?.order ?? 0);
        if (uOrder !== 0) return uOrder;
        return a.seqNumber - b.seqNumber;
      });
  }, [pins, activeBlock, activeFloor, activeUnit, showWholeFloor, mepFilter, activeFloorUnitOrder]);

  const computeNextCodeForUnit = useCallback(
    (blockId: string, floorId: string, unitId: string, excludePinId?: string) => {
      if (!activeProject) {
        return { seq: 1, shortCode: '01', unitShortCode: 'U1-01', fullCode: 'B1-F1-U1-01' };
      }
      const blk = activeProject.blocks.find((b) => b.id === blockId);
      const flr = blk?.floors.find((f) => f.id === floorId);
      const unt = flr?.units.find((u) => u.id === unitId);
      if (!blk || !flr || !unt) {
        return { seq: 1, shortCode: '01', unitShortCode: 'U1-01', fullCode: 'B1-F1-U1-01' };
      }
      const existingUnitPins = pins.filter(
        (p) =>
          p.id !== excludePinId &&
          p.blockId === blk.id &&
          p.floorId === flr.id &&
          p.unitId === unt.id
      );
      const maxSeq = existingUnitPins.reduce((acc, p) => Math.max(acc, p.seqNumber), 0);
      const nextSeq = maxSeq + 1;
      const shortCode = String(nextSeq).padStart(2, '0');
      const unitShortCode = `${unt.code}-${shortCode}`;
      const fullCode = `${blk.code}-${flr.code}-${unt.code}-${shortCode}`;
      return { seq: nextSeq, shortCode, unitShortCode, fullCode };
    },
    [activeProject, pins]
  );

  // Next sequential code for active sidebar unit (or draftPin's selected unit)
  const nextPinCodeInfo = useMemo(() => {
    if (!activeBlock || !activeFloor || !activeUnit) {
      return { seq: 1, shortCode: '01', unitShortCode: 'U1-01', fullCode: 'B1-F1-U1-01' };
    }
    return computeNextCodeForUnit(activeBlock.id, activeFloor.id, activeUnit.id);
  }, [activeBlock, activeFloor, activeUnit, computeNextCodeForUnit]);

  const draftPinCodeInfo = useMemo(() => {
    if (!activeBlock || !activeFloor || !draftPin) return nextPinCodeInfo;
    return computeNextCodeForUnit(activeBlock.id, activeFloor.id, draftPin.unitId);
  }, [activeBlock, activeFloor, draftPin, nextPinCodeInfo, computeNextCodeForUnit]);

  const handleSelectBlock = (blockId: string) => {
    if (!activeProject) return;
    const blk = activeProject.blocks.find((b) => b.id === blockId);
    if (!blk) return;
    setSelectedBlockId(blk.id);
    const flr = blk.floors[0];
    if (flr) {
      setSelectedFloorId(flr.id);
      if (flr.units[0]) setSelectedUnitId(flr.units[0].id);
    }
    setIsPlacementMode(false);
    setDraftPin(null);
  };

  const handleSelectFloor = (floorId: string) => {
    if (!activeBlock) return;
    const flr = activeBlock.floors.find((f) => f.id === floorId);
    if (!flr) return;
    setSelectedFloorId(flr.id);
    if (flr.units[0]) setSelectedUnitId(flr.units[0].id);
    setIsPlacementMode(false);
    setDraftPin(null);
  };

  const handleSelectUnit = (unitId: string) => {
    setSelectedUnitId(unitId);
    setIsPlacementMode(false);
    setDraftPin(null);
  };

  const handleSavePlanForTarget = async (
    blockId: string,
    planGroupId: string,
    rendered: RenderedPlanResult
  ) => {
    if (!activeProject) return;
    const key = makePlanKey(activeProject.id, blockId, planGroupId);
    const asset: StoredPlanAsset = {
      key,
      projectId: activeProject.id,
      blockId,
      planGroupId,
      dataUrl: rendered.dataUrl,
      width: rendered.width,
      height: rendered.height,
      fileName: rendered.fileName,
      updatedAt: Date.now(),
    };
    await savePlanAsset(asset);
    setPlansByKey((prev) => ({ ...prev, [key]: asset }));
  };

  const handleLoadSamplePlanForTarget = async (blockId: string, planGroupId: string) => {
    if (!activeProject) return;
    const blk = activeProject.blocks.find((b) => b.id === blockId);
    const pg = blk?.planGroups.find((g) => g.id === planGroupId);
    if (!blk || !pg) return;

    const assignedFloors = blk.floors.filter((f) => f.planGroupId === pg.id);
    const isGround = assignedFloors.length > 0 && assignedFloors.every((f) => f.index === 0);
    const title = `${activeProject.name} — ${blk.name} (${pg.name})`;
    const sample = generateSampleBlueprintDataUrl(isGround ? 'ground' : 'typical', title);

    await handleSavePlanForTarget(blockId, planGroupId, {
      dataUrl: sample.dataUrl,
      width: sample.width,
      height: sample.height,
      fileName: isGround ? 'Sample_Ground_Floor.png' : 'Sample_Typical_Floor.png',
    });
  };

  const handlePlacePoint = (x: number, y: number, initialAngle = 270) => {
    if (!activeUnit) return;
    setIsPlacementMode(false);
    setDraftPin({
      x,
      y,
      angle: initialAngle,
      category: mepFilter !== 'all' ? mepFilter : 'water',
      unitId: activeUnit.id,
    });
  };

  const handleSaveNewPin = async (payload: {
    unitId: string;
    angle: number;
    category: MepCategory;
    note: string;
    processedPhoto: ProcessedPhotoResult;
    createdAt: number;
    jalaliDate: string;
  }) => {
    if (!activeProject || !activeBlock || !activeFloor || !draftPin) return;

    const codeInfo = computeNextCodeForUnit(activeBlock.id, activeFloor.id, payload.unitId);
    const pinId = generateId('pin');
    const pinRecord: PinRecord = {
      id: pinId,
      projectId: activeProject.id,
      blockId: activeBlock.id,
      floorId: activeFloor.id,
      unitId: payload.unitId,
      seqNumber: codeInfo.seq,
      fullCode: codeInfo.fullCode,
      shortCode: codeInfo.shortCode,
      unitShortCode: codeInfo.unitShortCode,
      x: draftPin.x,
      y: draftPin.y,
      angle: payload.angle,
      category: payload.category,
      note: payload.note,
      createdAt: payload.createdAt,
      jalaliDate: payload.jalaliDate,
      photoSizeBytes: payload.processedPhoto.sizeBytes,
    };

    const photoAsset: StoredPhotoAsset = {
      pinId,
      projectId: activeProject.id,
      dataUrl: payload.processedPhoto.dataUrl,
      width: payload.processedPhoto.width,
      height: payload.processedPhoto.height,
      sizeBytes: payload.processedPhoto.sizeBytes,
    };

    await savePinWithPhoto(pinRecord, photoAsset);
    setPins((prev) => [...prev, pinRecord]);
    setPhotosByPinId((prev) => ({ ...prev, [pinId]: photoAsset.dataUrl }));
    setSelectedUnitId(payload.unitId);
    setDraftPin(null);
  };

  const handleUpdatePin = async (
    pinId: string,
    patch: {
      unitId?: string;
      note?: string;
      category?: MepCategory;
      angle?: number;
      x?: number;
      y?: number;
      measurement?: PhotoMeasurementData;
    }
  ) => {
    const existing = pins.find((p) => p.id === pinId);
    if (!existing) return;

    let nextPin: PinRecord = {
      ...existing,
      ...patch,
    };

    // If user reassigned the pin to a different unit on the same floor, regenerate its structured code!
    if (patch.unitId && patch.unitId !== existing.unitId) {
      const codeInfo = computeNextCodeForUnit(
        existing.blockId,
        existing.floorId,
        patch.unitId,
        existing.id
      );
      nextPin = {
        ...nextPin,
        unitId: patch.unitId,
        seqNumber: codeInfo.seq,
        shortCode: codeInfo.shortCode,
        unitShortCode: codeInfo.unitShortCode,
        fullCode: codeInfo.fullCode,
      };
    }

    await savePinWithPhoto(nextPin);
    setPins((prev) => prev.map((p) => (p.id === nextPin.id ? nextPin : p)));
  };

  const handleUpdatePinTransform = useCallback(
    (pinId: string, patch: { x?: number; y?: number; angle?: number }) => {
      setPins((prev) => {
        const target = prev.find((p) => p.id === pinId);
        if (!target) return prev;
        const updated: PinRecord = { ...target, ...patch };
        savePinWithPhoto(updated).catch(() => {
          // IndexedDB write error ignored in optimistic UI
        });
        return prev.map((p) => (p.id === pinId ? updated : p));
      });
    },
    []
  );

  const handleDeletePin = async (pinId: string) => {
    await deletePinWithPhoto(pinId);
    setPins((prev) => prev.filter((p) => p.id !== pinId));
    setPhotosByPinId((prev) => {
      const next = { ...prev };
      delete next[pinId];
      return next;
    });
    if (inspectPinId === pinId) setInspectPinId(null);
  };

  const handleSwitchProject = async (projectId: string) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    setActiveProjectId(target.id);
    safeSetLs(ACTIVE_PROJECT_LS_KEY, target.id);
    const b = target.blocks[0];
    const f = b?.floors[0];
    const u = f?.units[0];
    if (b) setSelectedBlockId(b.id);
    if (f) setSelectedFloorId(f.id);
    if (u) setSelectedUnitId(u.id);
    setIsPlacementMode(false);
    setDraftPin(null);
    await loadProjectAssets(target.id);
  };

  const handleCreateProject = async (project: ProjectConfig) => {
    await saveProject(project);
    setProjects((prev) => [project, ...prev]);
    setActiveProjectId(project.id);
    safeSetLs(ACTIVE_PROJECT_LS_KEY, project.id);
    const b = project.blocks[0];
    const f = b?.floors[0];
    const u = f?.units[0];
    if (b) setSelectedBlockId(b.id);
    if (f) setSelectedFloorId(f.id);
    if (u) setSelectedUnitId(u.id);
    await loadProjectAssets(project.id);
  };

  const handleUpdateProject = async (updated: ProjectConfig) => {
    const stamped = { ...updated, updatedAt: Date.now() };
    await saveProject(stamped);
    setProjects((prev) => prev.map((p) => (p.id === stamped.id ? stamped : p)));
  };

  const handleDeleteProject = async (projectId: string) => {
    if (projects.length <= 1) return;
    await deleteProjectCascade(projectId);
    const remaining = projects.filter((p) => p.id !== projectId);
    setProjects(remaining);
    if (activeProjectId === projectId && remaining[0]) {
      await handleSwitchProject(remaining[0].id);
    }
  };

  const handleDeleteBlock = async (blockId: string) => {
    if (!activeProject || activeProject.blocks.length <= 1) return;
    const remainingBlocks = activeProject.blocks.filter((b) => b.id !== blockId);
    if (remainingBlocks.length === 0) return;

    await deleteBlockAssetsCascade(activeProject.id, blockId);

    const updatedProject: ProjectConfig = {
      ...activeProject,
      blocks: remainingBlocks,
      updatedAt: Date.now(),
    };
    await saveProject(updatedProject);
    setProjects((prev) =>
      prev.map((p) => (p.id === updatedProject.id ? updatedProject : p))
    );

    // Clean removed block assets from in-memory state
    const removedPinIds = new Set(
      pins.filter((p) => p.blockId === blockId).map((p) => p.id)
    );
    setPins((prev) => prev.filter((p) => p.blockId !== blockId));
    setPhotosByPinId((prev) => {
      const next = { ...prev };
      removedPinIds.forEach((id) => delete next[id]);
      return next;
    });
    setPlansByKey((prev) => {
      const next: Record<string, StoredPlanAsset> = {};
      Object.entries(prev).forEach(([k, v]) => {
        if (v.blockId !== blockId) next[k] = v;
      });
      return next;
    });

    if (inspectPinId && removedPinIds.has(inspectPinId)) {
      setInspectPinId(null);
    }
    if (selectedBlockId === blockId) {
      const fallbackBlock = remainingBlocks[0];
      const fallbackFloor = fallbackBlock?.floors[0];
      const fallbackUnit = fallbackFloor?.units[0];
      if (fallbackBlock) setSelectedBlockId(fallbackBlock.id);
      if (fallbackFloor) setSelectedFloorId(fallbackFloor.id);
      if (fallbackUnit) setSelectedUnitId(fallbackUnit.id);
    }
  };

  const handleProjectImported = async (imported: ProjectConfig) => {
    const all = await getAllProjects();
    all.sort((a, b) => b.updatedAt - a.updatedAt);
    setProjects(all);
    setActiveProjectId(imported.id);
    safeSetLs(ACTIVE_PROJECT_LS_KEY, imported.id);
    const b = imported.blocks[0];
    const f = b?.floors[0];
    const u = f?.units[0];
    if (b) setSelectedBlockId(b.id);
    if (f) setSelectedFloorId(f.id);
    if (u) setSelectedUnitId(u.id);
    await loadProjectAssets(imported.id);
  };

  const handlePrimaryCta = () => {
    if (activeTab !== 'map') {
      setActiveTab('map');
    }
    if (!activePlanAsset) {
      if (activeBlock && activePlanGroup) {
        setUploadModalTarget({ blockId: activeBlock.id, planGroupId: activePlanGroup.id });
      }
      return;
    }
    setIsPlacementMode((prev) => !prev);
  };

  const inspectPin = useMemo(
    () => pins.find((p) => p.id === inspectPinId) || null,
    [pins, inspectPinId]
  );

  const inspectPinLabels = useMemo(() => {
    if (!inspectPin || !activeProject) {
      return { block: '', floor: '', unit: '', floorUnits: [] as UnitConfig[] };
    }
    const b = activeProject.blocks.find((x) => x.id === inspectPin.blockId);
    const f = b?.floors.find((x) => x.id === inspectPin.floorId);
    const u = f?.units.find((x) => x.id === inspectPin.unitId);
    return {
      block: b?.name || '',
      floor: f?.name || '',
      unit: u?.name || '',
      floorUnits: f?.units || [],
    };
  }, [inspectPin, activeProject]);

  const uploadModalMeta = useMemo(() => {
    if (!uploadModalTarget || !activeProject) return null;
    const blk = activeProject.blocks.find((b) => b.id === uploadModalTarget.blockId);
    const pg = blk?.planGroups.find((g) => g.id === uploadModalTarget.planGroupId);
    if (!blk || !pg) return null;
    const sharedFloors = blk.floors
      .filter((f) => f.planGroupId === pg.id)
      .map((f) => f.name);
    return { block: blk, planGroup: pg, sharedFloors };
  }, [uploadModalTarget, activeProject]);

  if (booting || !activeProject || !activeBlock || !activeFloor || !activeUnit) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 gap-2 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
        <span>در حال بارگذاری آرشیو آفلاین پروژه...</span>
      </div>
    );
  }

  const navItems: Array<{ id: ActiveTab; label: string; shortLabel: string; icon: React.ReactNode }> =
    [
      { id: 'map', label: 'نقشه و ثبت', shortLabel: 'نقشه', icon: <MapIcon className="w-5 h-5" /> },
      { id: 'archive', label: 'آرشیو عکس‌ها', shortLabel: 'آرشیو', icon: <Images className="w-5 h-5" /> },
      { id: 'print', label: 'گزارش چاپ', shortLabel: 'چاپ', icon: <Printer className="w-5 h-5" /> },
      {
        id: 'settings',
        label: 'پروژه و پشتیبان',
        shortLabel: 'پروژه',
        icon: <Settings className="w-5 h-5" />,
      },
    ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* TOP BAR (Strict 3-Zone Contract on Desktop, Compact 52px on Mobile) */}
      <header className="no-print sticky top-0 z-30 h-14 md:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 md:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Title */}
        <button
          type="button"
          onClick={() => setActiveTab('map')}
          className="text-base md:text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          چونساخت تاسیسات
        </button>

        {/* Zone 2: 4 Clean Single-Line Nav Links (Desktop) */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setIsPlacementMode(false);
                }}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 cursor-pointer ${
                  active
                    ? 'text-blue-700 border-blue-700 font-semibold'
                    : 'border-transparent hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 Primary Contextual CTA */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={handlePrimaryCta}
            className={`min-h-[40px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
              isPlacementMode
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : 'bg-blue-700 hover:bg-blue-800 text-white'
            }`}
          >
            {isPlacementMode ? (
              <>
                <X className="w-4 h-4" />
                <span>لغو نقطه‌گذاری</span>
              </>
            ) : (
              <>
                <Camera className="w-4 h-4" />
                <span>ثبت نقطه جدید</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* SINGLE-FILE OFFLINE HTML DOWNLOAD STRIP (Hidden inside downloaded offline file & print) */}
      {showOfflineDownloadBar && (
        <div className="no-print bg-slate-900 text-white px-4 md:px-6 py-2 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Download className="w-4 h-4 text-blue-400 shrink-0" />
            <span className="truncate">
              نسخه تک‌فایل آفلاین (v{APP_VERSION}) برای اجرا بدون اینترنت روی گوشی و ویندوز آماده دانلود است.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={downloadingOffline}
              onClick={async () => {
                setDownloadingOffline(true);
                try {
                  await downloadStandaloneOfflineHtml();
                } finally {
                  setDownloadingOffline(false);
                }
              }}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-semibold rounded-lg whitespace-nowrap inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {downloadingOffline && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {downloadingOffline ? 'در حال آماده‌سازی...' : `دانلود تک‌فایل v${APP_VERSION} (HTML)`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowOfflineDownloadBar(false)}
              aria-label="بستن نوار دانلود"
              className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* MAIN VIEWPORT */}
      <main className="flex-1 flex flex-col">
        {activeTab === 'map' && (
          <div className="flex-1 flex flex-col lg:flex-row lg:h-[calc(100vh-4rem)] lg:overflow-hidden">
            {/* DESKTOP SIDEBAR (Right in RTL) */}
            <aside className="hidden lg:flex lg:w-[300px] xl:w-[320px] shrink-0 bg-white border-l border-slate-200 flex-col overflow-hidden">
              <div className="p-4 border-b border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900 truncate">
                    {activeProject.name}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    ویرایش
                  </button>
                </div>

                {/* Block -> Floor -> Unit Selectors */}
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      ۱. انتخاب بلوک
                    </label>
                    <select
                      value={activeBlock.id}
                      onChange={(e) => handleSelectBlock(e.target.value)}
                      className="w-full min-h-[40px] px-3 text-sm font-medium bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                    >
                      {activeProject.blocks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      ۲. انتخاب طبقه
                    </label>
                    <select
                      value={activeFloor.id}
                      onChange={(e) => handleSelectFloor(e.target.value)}
                      className="w-full min-h-[40px] px-3 text-sm font-medium bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                    >
                      {activeBlock.floors.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                    {activePlanGroup && (
                      <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                        <Layers className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="truncate">{activePlanGroup.name}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      ۳. انتخاب واحد / بخش
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {activeFloor.units.map((u) => {
                        const isSelected = u.id === activeUnit.id;
                        const count = pins.filter(
                          (p) =>
                            p.blockId === activeBlock.id &&
                            p.floorId === activeFloor.id &&
                            p.unitId === u.id
                        ).length;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => handleSelectUnit(u.id)}
                            className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-1 transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-blue-700 text-white border-blue-700'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <span className="truncate">{u.name}</span>
                            <span
                              className={`text-[11px] tabular-nums ${
                                isSelected ? 'text-blue-100' : 'text-slate-400'
                              }`}
                            >
                              {toPersianDigits(count)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Unit vs Whole Floor Filter & MEP Filter */}
              <div className="p-4 border-b border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-slate-500" />
                    محدوده نمایش پین‌ها
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setShowWholeFloor(false)}
                    className={`min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      !showWholeFloor
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    فقط {activeUnit.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowWholeFloor(true)}
                    className={`min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      showWholeFloor
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    نمایش کل طبقه
                  </button>
                </div>

                {/* MEP Filter Chips */}
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setMepFilter('all')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                      mepFilter === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    همه
                  </button>
                  {MEP_CATEGORY_LIST.map((cat) => {
                    const active = mepFilter === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setMepFilter(cat.id)}
                        style={
                          active
                            ? { backgroundColor: cat.color, color: '#FFFFFF' }
                            : undefined
                        }
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                          active
                            ? ''
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <MepIcon category={cat.id} className="w-3 h-3" />
                        <span>{cat.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pin List for Current Scope */}
              <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                <div className="px-1 pb-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span>نقاط ثبت‌شده ({toPersianDigits(visibleMapPins.length)})</span>
                  <span className="font-mono-code">کد بعدی: {nextPinCodeInfo.shortCode}</span>
                </div>

                {visibleMapPins.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    هنوز نقطه‌ای در این محدوده ثبت نشده است. دکمه «ثبت نقطه جدید» را بزنید.
                  </div>
                ) : (
                  visibleMapPins.map((pin) => {
                    const cat = MEP_CATEGORIES[pin.category];
                    return (
                      <button
                        key={pin.id}
                        type="button"
                        onClick={() => setInspectPinId(pin.id)}
                        className="w-full p-2.5 rounded-xl border border-slate-200 hover:border-blue-400 bg-white text-right flex items-center gap-2.5 transition-colors cursor-pointer"
                      >
                        <span
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-white font-mono-code text-xs font-bold shrink-0"
                          style={{ backgroundColor: cat.color }}
                        >
                          {showWholeFloor ? pin.unitShortCode : pin.shortCode}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono-code text-xs font-bold text-slate-900 truncate">
                              {pin.fullCode}
                            </span>
                            <span className="text-[11px] font-medium" style={{ color: cat.textColor }}>
                              {cat.shortLabel}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {showWholeFloor && activeFloorUnitOrder.get(pin.unitId)?.name
                              ? `${activeFloorUnitOrder.get(pin.unitId)?.name} · `
                              : ''}
                            {pin.note || pin.jalaliDate}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            {/* MOBILE COMPACT LOCATION BAR (< lg) */}
            <div className="lg:hidden bg-white border-b border-slate-200 px-3 py-2.5 space-y-2 shrink-0">
              <div className="grid grid-cols-3 gap-1.5">
                <select
                  value={activeBlock.id}
                  onChange={(e) => handleSelectBlock(e.target.value)}
                  aria-label="بلوک"
                  className="min-h-[40px] px-2 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-xl"
                >
                  {activeProject.blocks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <select
                  value={activeFloor.id}
                  onChange={(e) => handleSelectFloor(e.target.value)}
                  aria-label="طبقه"
                  className="min-h-[40px] px-2 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-xl"
                >
                  {activeBlock.floors.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <select
                  value={activeUnit.id}
                  onChange={(e) => handleSelectUnit(e.target.value)}
                  aria-label="واحد"
                  className="min-h-[40px] px-2 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-xl"
                >
                  {activeFloor.units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setShowWholeFloor(false)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      !showWholeFloor ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    فقط واحد
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowWholeFloor(true)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      showWholeFloor ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    کل طبقه
                  </button>
                </div>

                <div className="text-[11px] text-slate-500 truncate">
                  {toPersianDigits(visibleMapPins.length)} نقطه · کد بعدی:{' '}
                  <span className="font-mono-code font-bold text-slate-800">
                    {nextPinCodeInfo.shortCode}
                  </span>
                </div>
              </div>
            </div>

            {/* BLUEPRINT WORKSPACE CANVAS */}
            <div className="flex-1 flex flex-col relative min-h-[calc(100vh-14.5rem)] lg:min-h-0">
              <BlueprintCanvas
                planAsset={activePlanAsset}
                planGroup={activePlanGroup}
                sharedFloorNames={sharedFloorNamesForActivePlan}
                pins={visibleMapPins}
                showWholeFloor={showWholeFloor}
                isPlacementMode={isPlacementMode}
                draftPin={draftPin}
                selectedPinId={inspectPinId}
                onPlacePoint={handlePlacePoint}
                onSelectPin={(pin) => setInspectPinId(pin.id)}
                onUpdatePinTransform={handleUpdatePinTransform}
                onOpenUploadPlan={() => {
                  if (activeBlock && activePlanGroup) {
                    setUploadModalTarget({
                      blockId: activeBlock.id,
                      planGroupId: activePlanGroup.id,
                    });
                  }
                }}
                onLoadSamplePlan={() => {
                  if (activeBlock && activePlanGroup) {
                    handleLoadSamplePlanForTarget(activeBlock.id, activePlanGroup.id);
                  }
                }}
              />

              {/* Mobile Thumb-Zone Quick Placement Button */}
              {activePlanAsset && (
                <button
                  type="button"
                  onClick={() => setIsPlacementMode((prev) => !prev)}
                  className={`md:hidden fixed bottom-20 right-4 z-30 min-h-[48px] px-4 rounded-2xl shadow-lg text-sm font-bold flex items-center gap-2 transition-transform active:scale-95 cursor-pointer ${
                    isPlacementMode
                      ? 'bg-red-600 text-white'
                      : 'bg-blue-700 text-white'
                  }`}
                >
                  {isPlacementMode ? (
                    <>
                      <X className="w-4 h-4" />
                      <span>لغو</span>
                    </>
                  ) : (
                    <>
                      <Crosshair className="w-4 h-4" />
                      <span>ثبت نقطه</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        )}

        {activeTab === 'archive' && (
          <ArchiveView
            project={activeProject}
            pins={pins}
            photosByPinId={photosByPinId}
            onSelectPin={(pin) => setInspectPinId(pin.id)}
            onJumpToPin={(pin) => {
              setSelectedBlockId(pin.blockId);
              setSelectedFloorId(pin.floorId);
              setSelectedUnitId(pin.unitId);
              setInspectPinId(pin.id);
              setActiveTab('map');
            }}
            onGoToMap={() => setActiveTab('map')}
          />
        )}

        {activeTab === 'print' && (
          <PrintReportView
            project={activeProject}
            activeBlock={activeBlock}
            activeFloor={activeFloor}
            activeUnit={activeUnit}
            planAsset={activePlanAsset}
            allProjectPins={pins}
            photosByPinId={photosByPinId}
            onSelectLocation={(blockId, floorId, unitId) => {
              setSelectedBlockId(blockId);
              setSelectedFloorId(floorId);
              setSelectedUnitId(unitId);
            }}
          />
        )}

        {activeTab === 'settings' && (
          <ProjectSettingsView
            projects={projects}
            activeProject={activeProject}
            plansByKey={plansByKey}
            onSwitchProject={handleSwitchProject}
            onCreateProject={handleCreateProject}
            onUpdateProject={handleUpdateProject}
            onDeleteProject={handleDeleteProject}
            onDeleteBlock={handleDeleteBlock}
            onOpenPlanUploadForGroup={(blockId, planGroupId) =>
              setUploadModalTarget({ blockId, planGroupId })
            }
            onProjectImported={handleProjectImported}
          />
        )}
      </main>

      {/* MOBILE BOTTOM TAB BAR (Ergonomic Thumb Navigation) */}
      <nav className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe">
        <div className="grid grid-cols-4 h-16">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setIsPlacementMode(false);
                }}
                className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors cursor-pointer ${
                  active ? 'text-blue-700 font-bold' : 'text-slate-500'
                }`}
              >
                {item.icon}
                <span className="text-[11px] leading-none">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* MODALS */}
      {uploadModalMeta && uploadModalTarget && (
        <PlanUploadModal
          planGroup={uploadModalMeta.planGroup}
          blockName={uploadModalMeta.block.name}
          sharedFloorNames={uploadModalMeta.sharedFloors}
          onClose={() => setUploadModalTarget(null)}
          onConfirmPlan={(rendered) =>
            handleSavePlanForTarget(
              uploadModalTarget.blockId,
              uploadModalTarget.planGroupId,
              rendered
            )
          }
          onLoadSample={() =>
            handleLoadSamplePlanForTarget(
              uploadModalTarget.blockId,
              uploadModalTarget.planGroupId
            )
          }
        />
      )}

      {draftPin && (
        <PinCaptureModal
          projectName={activeProject.name}
          blockName={activeBlock.name}
          floorName={activeFloor.name}
          floorUnits={activeFloor.units}
          selectedUnitId={draftPin.unitId}
          previewFullCode={draftPinCodeInfo.fullCode}
          angle={draftPin.angle}
          category={draftPin.category}
          onChangeUnit={(unitId) =>
            setDraftPin((prev) => (prev ? { ...prev, unitId } : null))
          }
          onChangeAngle={(angle) =>
            setDraftPin((prev) => (prev ? { ...prev, angle } : null))
          }
          onChangeCategory={(category) =>
            setDraftPin((prev) => (prev ? { ...prev, category } : null))
          }
          onCancel={() => setDraftPin(null)}
          onSave={handleSaveNewPin}
        />
      )}

      {inspectPin && (
        <PinDetailModal
          pin={inspectPin}
          photoDataUrl={photosByPinId[inspectPin.id] || null}
          blockName={inspectPinLabels.block}
          floorName={inspectPinLabels.floor}
          unitName={inspectPinLabels.unit}
          floorUnits={inspectPinLabels.floorUnits}
          onClose={() => setInspectPinId(null)}
          onUpdatePin={handleUpdatePin}
          onDeletePin={handleDeletePin}
          onJumpToMap={
            activeTab !== 'map'
              ? () => {
                  setSelectedBlockId(inspectPin.blockId);
                  setSelectedFloorId(inspectPin.floorId);
                  setSelectedUnitId(inspectPin.unitId);
                  setActiveTab('map');
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
