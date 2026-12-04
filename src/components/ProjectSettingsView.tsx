import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Building2,
  Check,
  Download,
  FileUp,
  FolderPlus,
  HardDrive,
  Layers,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  BlockConfig,
  FloorConfig,
  FloorGroupingMode,
  PlanGroup,
  ProjectConfig,
  StoredPlanAsset,
  UnitConfig,
} from '../types/asbuilt';
import {
  createProjectFromWizard,
  formatFileSize,
  generateId,
  makePlanKey,
  toPersianDigits,
} from '../lib/projectFactory';
import { computeProjectStorageStats } from '../lib/db';
import { exportProjectToZip, importProjectFromZip } from '../lib/backupZip';
import { downloadStandaloneOfflineHtml } from '../lib/downloadOfflineFile';
import { APP_VERSION, OFFLINE_HTML_FILENAME } from '../lib/version';

interface ProjectSettingsViewProps {
  projects: ProjectConfig[];
  activeProject: ProjectConfig;
  plansByKey: Record<string, StoredPlanAsset>;
  onSwitchProject: (projectId: string) => void;
  onCreateProject: (project: ProjectConfig) => Promise<void>;
  onUpdateProject: (project: ProjectConfig) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onDeleteBlock: (blockId: string) => Promise<void>;
  onOpenPlanUploadForGroup: (blockId: string, planGroupId: string) => void;
  onProjectImported: (project: ProjectConfig) => Promise<void>;
}

export function ProjectSettingsView({
  projects,
  activeProject,
  plansByKey,
  onSwitchProject,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onDeleteBlock,
  onOpenPlanUploadForGroup,
  onProjectImported,
}: ProjectSettingsViewProps) {
  const [section, setSection] = useState<'structure' | 'new' | 'backup'>('structure');
  const [selectedBlockId, setSelectedBlockId] = useState<string>(
    activeProject.blocks[0]?.id || ''
  );

  // Sync selectedBlockId when project changes
  useEffect(() => {
    if (!activeProject.blocks.some((b) => b.id === selectedBlockId)) {
      setSelectedBlockId(activeProject.blocks[0]?.id || '');
    }
  }, [activeProject, selectedBlockId]);

  // Project Name edit
  const [projectNameInput, setProjectNameInput] = useState(activeProject.name);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setProjectNameInput(activeProject.name);
  }, [activeProject.id, activeProject.name]);

  // Active Block Name/Code edit & delete confirmation
  const [blockNameInput, setBlockNameInput] = useState('');
  const [blockCodeInput, setBlockCodeInput] = useState('');
  const [confirmDeleteBlock, setConfirmDeleteBlock] = useState(false);

  // New Project Wizard state
  const [wizName, setWizName] = useState('');
  const [wizBlocks, setWizBlocks] = useState(4);
  const [wizBlockNames, setWizBlockNames] = useState<string[]>([
    'بلوک ۱',
    'بلوک ۲',
    'بلوک ۳',
    'بلوک ۴',
  ]);
  const [wizIncludeGround, setWizIncludeGround] = useState(true);
  const [wizTypicalFloors, setWizTypicalFloors] = useState(5);
  const [wizGrouping, setWizGrouping] = useState<FloorGroupingMode>('ground-plus-typical');
  const [wizUnitsPerFloor, setWizUnitsPerFloor] = useState(4);
  const [wizGroundUnitsText, setWizGroundUnitsText] = useState(
    'لابی، پارکینگ، موتورخانه، واحد همکف'
  );

  // Keep wizard block names array length synced with wizBlocks
  useEffect(() => {
    const safeCount = Math.max(1, Math.min(20, Math.round(wizBlocks || 1)));
    setWizBlockNames((prev) => {
      if (prev.length === safeCount) return prev;
      if (prev.length > safeCount) return prev.slice(0, safeCount);
      const next = [...prev];
      for (let i = prev.length; i < safeCount; i++) {
        next.push(`بلوک ${toPersianDigits(i + 1)}`);
      }
      return next;
    });
  }, [wizBlocks]);

  // Storage & Backup state
  const [storageStats, setStorageStats] = useState<{
    planCount: number;
    photoCount: number;
    totalBytes: number;
  } | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    computeProjectStorageStats(activeProject.id)
      .then(setStorageStats)
      .catch(() => setStorageStats(null));
  }, [activeProject.id, plansByKey]);

  const showNotice = (msg: string) => {
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(null), 2600);
  };

  const activeBlock =
    activeProject.blocks.find((b) => b.id === selectedBlockId) || activeProject.blocks[0];

  useEffect(() => {
    if (activeBlock) {
      setBlockNameInput(activeBlock.name);
      setBlockCodeInput(activeBlock.code);
      setConfirmDeleteBlock(false);
    }
  }, [activeBlock?.id, activeBlock?.name, activeBlock?.code]);

  const updateActiveBlock = async (updater: (b: BlockConfig) => BlockConfig) => {
    const nextProject: ProjectConfig = {
      ...activeProject,
      blocks: activeProject.blocks.map((b) => (b.id === activeBlock.id ? updater(b) : b)),
    };
    await onUpdateProject(nextProject);
  };

  const handleRenameBlock = async () => {
    if (!activeBlock) return;
    const trimmedName = blockNameInput.trim();
    const cleanedCode = blockCodeInput
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!trimmedName) return;
    await updateActiveBlock((b) => ({
      ...b,
      name: trimmedName,
      code: cleanedCode || b.code,
    }));
    showNotice(`مشخصات «${trimmedName}» ذخیره شد.`);
  };

  const handleConfirmDeleteBlock = async () => {
    if (!activeBlock || activeProject.blocks.length <= 1) return;
    const deletedName = activeBlock.name;
    await onDeleteBlock(activeBlock.id);
    setConfirmDeleteBlock(false);
    showNotice(`«${deletedName}» و اطلاعات آن حذف شد.`);
  };

  const handleRenameProject = async () => {
    const trimmed = projectNameInput.trim();
    if (!trimmed) return;
    await onUpdateProject({ ...activeProject, name: trimmed });
    showNotice('نام پروژه ذخیره شد.');
  };

  const handleAddBlock = async () => {
    const nextIdx = activeProject.blocks.length + 1;
    const pgGroundId = generateId('pg_g');
    const pgTypId = generateId('pg_t');
    const newBlock: BlockConfig = {
      id: generateId(`b${nextIdx}`),
      code: `B${nextIdx}`,
      name: `بلوک ${toPersianDigits(nextIdx)}`,
      planGroups: [
        { id: pgGroundId, name: 'نقشه اختصاصی طبقه ۰ (همکف)' },
        { id: pgTypId, name: 'نقشه تیپ طبقات ۱ تا ۵' },
      ],
      floors: [
        {
          id: generateId('f0'),
          index: 0,
          code: 'F0',
          name: 'طبقه ۰ (همکف)',
          planGroupId: pgGroundId,
          units: [
            { id: generateId('u'), code: 'G1', name: 'لابی' },
            { id: generateId('u'), code: 'G2', name: 'پارکینگ' },
          ],
        },
        ...[1, 2, 3, 4, 5].map((f) => ({
          id: generateId(`f${f}`),
          index: f,
          code: `F${f}`,
          name: `طبقه ${toPersianDigits(f)}`,
          planGroupId: pgTypId,
          units: [1, 2, 3, 4].map((u) => ({
            id: generateId(`u${u}`),
            code: `U${u}`,
            name: `واحد ${toPersianDigits(u)}`,
          })),
        })),
      ],
    };

    await onUpdateProject({
      ...activeProject,
      blocks: [...activeProject.blocks, newBlock],
    });
    setSelectedBlockId(newBlock.id);
    showNotice(`${newBlock.name} اضافه شد.`);
  };

  const handleAddPlanGroup = async () => {
    if (!activeBlock) return;
    const count = activeBlock.planGroups.length + 1;
    const newGroup: PlanGroup = {
      id: generateId('pg'),
      name: `نقشه تیپ جدید ${toPersianDigits(count)}`,
    };
    await updateActiveBlock((b) => ({
      ...b,
      planGroups: [...b.planGroups, newGroup],
    }));
    showNotice('تیپ نقشه جدید اضافه شد.');
  };

  const handleRenamePlanGroup = async (pgId: string, name: string) => {
    await updateActiveBlock((b) => ({
      ...b,
      planGroups: b.planGroups.map((pg) => (pg.id === pgId ? { ...pg, name } : pg)),
    }));
  };

  const handleAddFloor = async () => {
    if (!activeBlock) return;
    const maxIdx = activeBlock.floors.reduce((acc, f) => Math.max(acc, f.index), -1);
    const nextIdx = maxIdx + 1;
    const defaultPg =
      activeBlock.planGroups[activeBlock.planGroups.length - 1]?.id ||
      activeBlock.planGroups[0]?.id;
    const templateUnitsCount = activeBlock.floors[activeBlock.floors.length - 1]?.units.length || 4;
    const newFloor: FloorConfig = {
      id: generateId(`f${nextIdx}`),
      index: nextIdx,
      code: `F${nextIdx}`,
      name: nextIdx === 0 ? 'طبقه ۰ (همکف)' : `طبقه ${toPersianDigits(nextIdx)}`,
      planGroupId: defaultPg,
      units: Array.from({ length: templateUnitsCount }, (_, i) => ({
        id: generateId(`u_${i + 1}`),
        code: nextIdx === 0 ? `G${i + 1}` : `U${i + 1}`,
        name: `واحد ${toPersianDigits(i + 1)}`,
      })),
    };
    await updateActiveBlock((b) => ({
      ...b,
      floors: [...b.floors, newFloor],
    }));
    showNotice(`${newFloor.name} اضافه شد.`);
  };

  const handleUpdateFloorUnitsCount = async (floor: FloorConfig, count: number) => {
    const safeCount = Math.max(1, Math.min(24, count));
    const currentUnits = [...floor.units];
    let nextUnits: UnitConfig[];
    if (safeCount > currentUnits.length) {
      nextUnits = [...currentUnits];
      for (let i = currentUnits.length + 1; i <= safeCount; i++) {
        nextUnits.push({
          id: generateId(`u_${i}`),
          code: floor.index === 0 ? `G${i}` : `U${i}`,
          name: floor.index === 0 ? `بخش ${toPersianDigits(i)}` : `واحد ${toPersianDigits(i)}`,
        });
      }
    } else {
      nextUnits = currentUnits.slice(0, safeCount);
    }

    await updateActiveBlock((b) => ({
      ...b,
      floors: b.floors.map((f) => (f.id === floor.id ? { ...f, units: nextUnits } : f)),
    }));
  };

  const handleRenameUnit = async (floorId: string, unitId: string, name: string) => {
    await updateActiveBlock((b) => ({
      ...b,
      floors: b.floors.map((f) =>
        f.id === floorId
          ? {
              ...f,
              units: f.units.map((u) => (u.id === unitId ? { ...u, name } : u)),
            }
          : f
      ),
    }));
  };

  const handleAssignFloorPlanGroup = async (floorId: string, planGroupId: string) => {
    await updateActiveBlock((b) => ({
      ...b,
      floors: b.floors.map((f) => (f.id === floorId ? { ...f, planGroupId } : f)),
    }));
    showNotice('تیپ نقشه طبقه به‌روزرسانی شد.');
  };

  const handleDeleteFloor = async (floorId: string) => {
    if (!activeBlock || activeBlock.floors.length <= 1) return;
    await updateActiveBlock((b) => ({
      ...b,
      floors: b.floors.filter((f) => f.id !== floorId),
    }));
  };

  const handleCreateWizardProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const groundUnits = wizGroundUnitsText
      .split(/[،,]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const created = createProjectFromWizard({
      name: wizName.trim() || 'پروژه جدید ساختمانی',
      blockCount: wizBlocks,
      blockNames: wizBlockNames,
      includeGroundFloor: wizIncludeGround,
      typicalFloorCount: wizTypicalFloors,
      groupingMode: wizGrouping,
      unitsPerTypicalFloor: wizUnitsPerFloor,
      groundFloorUnits: groundUnits,
    });

    await onCreateProject(created);
    setWizName('');
    setSection('structure');
    showNotice(`پروژه «${created.name}» ساخته و فعال شد.`);
  };

  const handleExportZip = async () => {
    setBackupBusy(true);
    setBackupMessage(null);
    try {
      const { blob, fileName } = await exportProjectToZip(activeProject);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setBackupMessage({
        type: 'success',
        text: `فایل پشتیبان (${fileName}) با موفقیت دانلود شد.`,
      });
    } catch (err) {
      setBackupMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'خطا در ساخت فایل پشتیبان ZIP',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setBackupBusy(true);
    setBackupMessage(null);
    try {
      const result = await importProjectFromZip(file);
      await onProjectImported(result.project);
      setBackupMessage({
        type: 'success',
        text: `پروژه «${result.project.name}» (نسخه پشتیبان v${result.sourceAppVersion}) با ${toPersianDigits(
          result.planCount
        )} نقشه و ${toPersianDigits(result.pinCount)} عکس بازیابی شد.`,
      });
    } catch (err) {
      setBackupMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'خطا در بازیابی فایل ZIP',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6 pb-24 md:pb-12">
      {/* Header + Segmented Section Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            تنظیمات پروژه، ساختار و پشتیبان‌گیری
            <span className="font-mono-code text-xs font-semibold text-slate-400 mr-2">
              v{APP_VERSION}
            </span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            تعریف پروژه جدید، تنظیم بلوک‌ها، تیپ طبقات، واحدها و تهیه فایل پشتیبان آفلاین ZIP
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl self-start">
          <button
            type="button"
            onClick={() => setSection('structure')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              section === 'structure'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ساختار پروژه فعلی
          </button>
          <button
            type="button"
            onClick={() => setSection('new')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              section === 'new'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            + تعریف پروژه جدید
          </button>
          <button
            type="button"
            onClick={() => setSection('backup')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              section === 'backup'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            پشتیبان‌گیری ZIP
          </button>
        </div>
      </div>

      {savedNotice && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* SECTION 1: ACTIVE PROJECT STRUCTURE EDITOR */}
      {section === 'structure' && (
        <div className="space-y-6">
          {/* Project Switcher & Name */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-800">
                انتخاب پروژه فعال ({toPersianDigits(projects.length)} پروژه ذخیره شده)
              </label>
              <div className="flex items-center gap-2">
                <select
                  value={activeProject.id}
                  onChange={(e) => onSwitchProject(e.target.value)}
                  className="flex-1 min-h-[42px] px-3 text-sm bg-white border border-slate-300 rounded-xl"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({toPersianDigits(p.blocks.length)} بلوک)
                    </option>
                  ))}
                </select>
                {projects.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteProject(activeProject.id)}
                    title="حذف این پروژه"
                    className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-xl border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-800">نام پروژه فعال</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={projectNameInput}
                  onChange={(e) => setProjectNameInput(e.target.value)}
                  className="flex-1 min-h-[42px] px-3.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={handleRenameProject}
                  className="min-h-[42px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer"
                >
                  ذخیره نام
                </button>
              </div>
            </div>
          </div>

          {/* Blocks Selector Bar */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-blue-700" />
                مدیریت بلوک‌ها، تیپ‌های نقشه و واحدها
              </h2>
              <button
                type="button"
                onClick={handleAddBlock}
                className="min-h-[38px] px-3.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                افزودن بلوک جدید
              </button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {activeProject.blocks.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelectedBlockId(b.id)}
                  className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    b.id === activeBlock?.id
                      ? 'bg-blue-700 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {b.name} ({toPersianDigits(b.floors.length)} طبقه)
                </button>
              ))}
            </div>
          </div>

          {/* Active Block Rename & Delete Bar */}
          {activeBlock && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col md:flex-row md:items-end justify-between gap-3">
              <div className="flex flex-col sm:flex-row sm:items-end gap-2.5 flex-1">
                <div className="flex-1 min-w-[180px]">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    نام بلوک انتخابی
                  </label>
                  <input
                    type="text"
                    value={blockNameInput}
                    onChange={(e) => setBlockNameInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleRenameBlock();
                      }
                    }}
                    placeholder="مثلاً: بلوک شمالی یا برج A"
                    className="w-full min-h-[40px] px-3 text-sm bg-slate-50 focus:bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div className="w-full sm:w-28">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    کد اختصاری
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    value={blockCodeInput}
                    onChange={(e) => setBlockCodeInput(e.target.value)}
                    placeholder="B1"
                    className="w-full min-h-[40px] px-3 text-sm font-mono-code uppercase bg-slate-50 focus:bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleRenameBlock}
                  className="min-h-[40px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer"
                >
                  ذخیره نام بلوک
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0 border-t md:border-t-0 border-slate-100 pt-3 md:pt-0">
                {activeProject.blocks.length > 1 ? (
                  !confirmDeleteBlock ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteBlock(true)}
                      className="min-h-[40px] px-3.5 text-xs font-semibold text-red-700 hover:bg-red-50 border border-red-200 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      حذف این بلوک
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleConfirmDeleteBlock}
                        className="min-h-[40px] px-3.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer"
                      >
                        تأیید حذف «{activeBlock.name}»
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteBlock(false)}
                        className="min-h-[40px] px-3 text-xs text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                      >
                        انصراف
                      </button>
                    </div>
                  )
                ) : (
                  <span className="text-[11px] text-slate-400">
                    حداقل یک بلوک در پروژه لازم است
                  </span>
                )}
              </div>
            </div>
          )}

          {activeBlock && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Plan Groups Column */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4 self-start">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-blue-700" />
                      تیپ‌های نقشه در {activeBlock.name}
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      برای هر تیپ، یک بار فایل PDF آپلود کنید.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddPlanGroup}
                    className="min-h-[36px] px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    تیپ جدید
                  </button>
                </div>

                <div className="space-y-3">
                  {activeBlock.planGroups.map((pg) => {
                    const planKey = makePlanKey(activeProject.id, activeBlock.id, pg.id);
                    const asset = plansByKey[planKey];
                    const assignedFloors = activeBlock.floors.filter(
                      (f) => f.planGroupId === pg.id
                    );

                    return (
                      <div
                        key={pg.id}
                        className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
                      >
                        <input
                          type="text"
                          value={pg.name}
                          onChange={(e) => handleRenamePlanGroup(pg.id, e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-bold bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                        />
                        <div className="text-[11px] text-slate-500">
                          طبقات متصل:{' '}
                          {assignedFloors.length > 0
                            ? assignedFloors.map((f) => f.name).join('، ')
                            : 'هیچ طبقه‌ای متصل نیست'}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-slate-600 truncate">
                            {asset ? `بارگذاری‌شده: ${asset.fileName}` : 'بدون فایل نقشه'}
                          </span>
                          <button
                            type="button"
                            onClick={() => onOpenPlanUploadForGroup(activeBlock.id, pg.id)}
                            className="min-h-[36px] px-3 bg-white hover:bg-blue-50 border border-slate-300 text-blue-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <FileUp className="w-3.5 h-3.5" />
                            {asset ? 'تغییر PDF' : 'آپلود PDF'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Floors & Units Column */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      طبقات و واحدهای {activeBlock.name}
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      تیپ نقشه هر طبقه و تعداد/نام واحدها را می‌توانید جداگانه تنظیم کنید.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddFloor}
                    className="min-h-[36px] px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    افزودن طبقه
                  </button>
                </div>

                <div className="divide-y divide-slate-200">
                  {activeBlock.floors.map((floor) => (
                    <div key={floor.id} className="py-4 first:pt-1 last:pb-1 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-code text-xs font-bold text-slate-500">
                            {floor.code}
                          </span>
                          <span className="text-sm font-bold text-slate-900">{floor.name}</span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={floor.planGroupId}
                            onChange={(e) =>
                              handleAssignFloorPlanGroup(floor.id, e.target.value)
                            }
                            aria-label={`تیپ نقشه ${floor.name}`}
                            className="min-h-[36px] px-2.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                          >
                            {activeBlock.planGroups.map((pg) => (
                              <option key={pg.id} value={pg.id}>
                                {pg.name}
                              </option>
                            ))}
                          </select>

                          <div className="flex items-center gap-1 bg-slate-100 rounded-lg px-2 py-1 text-xs">
                            <span className="text-slate-500">تعداد واحد:</span>
                            <input
                              type="number"
                              min={1}
                              max={24}
                              value={floor.units.length}
                              onChange={(e) =>
                                handleUpdateFloorUnitsCount(floor, Number(e.target.value))
                              }
                              className="w-12 text-center font-bold bg-white border border-slate-200 rounded px-1 py-0.5 tabular-nums"
                            />
                          </div>

                          {activeBlock.floors.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteFloor(floor.id)}
                              aria-label="حذف طبقه"
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Unit Names Inline Editor */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {floor.units.map((u) => (
                          <div key={u.id} className="relative">
                            <input
                              type="text"
                              value={u.name}
                              onChange={(e) =>
                                handleRenameUnit(floor.id, u.id, e.target.value)
                              }
                              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 focus:bg-white border border-slate-200 focus:border-blue-600 rounded-lg focus:outline-none"
                            />
                            <span className="absolute left-2 top-1/2 -translate-y-1/2 font-mono-code text-[10px] text-slate-400 pointer-events-none">
                              {u.code}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: NEW PROJECT WIZARD */}
      {section === 'new' && (
        <form
          onSubmit={handleCreateWizardProject}
          className="bg-white border border-slate-200 rounded-2xl p-6 max-w-2xl space-y-5"
        >
          <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <FolderPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">تعریف پروژه ساختمانی جدید</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                نام پروژه، تعداد بلوک‌ها، تعداد طبقات، تیپ نقشه و تعداد واحد هر طبقه را مشخص کنید.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                نام پروژه *
              </label>
              <input
                type="text"
                required
                value={wizName}
                onChange={(e) => setWizName(e.target.value)}
                placeholder="مثلاً: برج مسکونی باران — فاز ۲"
                className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  تعداد بلوک‌ها
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={wizBlocks}
                  onChange={(e) => setWizBlocks(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-slate-300 rounded-xl tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  تعداد طبقات بالای همکف
                </label>
                <input
                  type="number"
                  min={0}
                  max={40}
                  value={wizTypicalFloors}
                  onChange={(e) => setWizTypicalFloors(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-slate-300 rounded-xl tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  تعداد واحد در هر طبقه
                </label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={wizUnitsPerFloor}
                  onChange={(e) => setWizUnitsPerFloor(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-slate-300 rounded-xl tabular-nums"
                />
              </div>
            </div>

            {/* Custom Name for Each Block in Wizard */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <label className="block text-xs font-bold text-slate-800">
                تعیین نام هر بلوک (اختیاری)
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {wizBlockNames.map((bName, idx) => (
                  <div key={`wiz_block_${idx}`} className="relative">
                    <input
                      type="text"
                      value={bName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setWizBlockNames((prev) =>
                          prev.map((item, i) => (i === idx ? val : item))
                        );
                      }}
                      placeholder={`بلوک ${toPersianDigits(idx + 1)}`}
                      className="w-full min-h-[38px] px-2.5 pl-9 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                    <span className="absolute left-2 top-1/2 -translate-y-1/2 font-mono-code text-[10px] text-slate-400 pointer-events-none">
                      B{idx + 1}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Floor Grouping Mode */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-800">
                الگوی تیپ‌بندی نقشه‌های طبقات
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setWizGrouping('ground-plus-typical')}
                  className={`p-3.5 rounded-xl border text-right transition-colors cursor-pointer ${
                    wizGrouping === 'ground-plus-typical'
                      ? 'bg-blue-50 border-blue-600 text-blue-900'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-bold">طبقات ۱ تا {toPersianDigits(wizTypicalFloors)} نقشه تیپ یکسان</div>
                  <div className="text-[11px] opacity-80 mt-1">
                    یک بار PDF آپلود می‌کنید؛ نقاط هر طبقه جداگانه ذخیره می‌شود. (پیشنهادی)
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setWizGrouping('all-separate')}
                  className={`p-3.5 rounded-xl border text-right transition-colors cursor-pointer ${
                    wizGrouping === 'all-separate'
                      ? 'bg-blue-50 border-blue-600 text-blue-900'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-bold">هر طبقه نقشه اختصاصی جداگانه</div>
                  <div className="text-[11px] opacity-80 mt-1">
                    برای ساختمان‌هایی که پلان هر طبقه متفاوت است.
                  </div>
                </button>
              </div>
            </div>

            {/* Ground Floor Toggle & Spaces */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={wizIncludeGround}
                  onChange={(e) => setWizIncludeGround(e.target.checked)}
                  className="w-4 h-4 accent-blue-700 rounded"
                />
                <span className="text-xs font-bold text-slate-900">
                  شامل طبقه ۰ (همکف / پارکینگ) با نقشه اختصاصی جداگانه
                </span>
              </label>

              {wizIncludeGround && (
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">
                    بخش‌ها یا واحدهای طبقه ۰ (با ویرگول جدا کنید):
                  </label>
                  <input
                    type="text"
                    value={wizGroundUnitsText}
                    onChange={(e) => setWizGroundUnitsText(e.target.value)}
                    className="w-full min-h-[40px] px-3 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSection('structure')}
              className="min-h-[44px] px-4 text-sm text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-6 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
            >
              ساخت پروژه و شروع ثبت
            </button>
          </div>
        </form>
      )}

      {/* SECTION 3: OFFLINE STORAGE & ZIP BACKUP */}
      {section === 'backup' && (
        <div className="space-y-6">
          {!(typeof __IS_SINGLE_FILE_BUILD__ !== 'undefined' && __IS_SINGLE_FILE_BUILD__) &&
            typeof window !== 'undefined' &&
            window.location.protocol !== 'file:' && (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-slate-900">
                    دانلود نسخه تک‌فایل آفلاین v{APP_VERSION} (اجرا مستقیم روی گوشی و لپ‌تاپ)
                  </h2>
                  <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
                    کل اپلیکیشن (شامل موتور PDF، فشرده‌ساز و واترمارک عکس، استودیو اندازه‌گیری روی تصویر، پایگاه‌داده آفلاین و خروجی ZIP) در یک فایل HTML مستقل بسته‌بندی شده است. پس از دانلود، فایل را در مرورگر Chrome گوشی یا لپ‌تاپ باز کنید.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={async () => {
                    setBackupBusy(true);
                    setBackupMessage(null);
                    try {
                      await downloadStandaloneOfflineHtml();
                      setBackupMessage({
                        type: 'success',
                        text: `فایل مستقل ${OFFLINE_HTML_FILENAME} با موفقیت دانلود شد. آن را مستقیم با مرورگر Chrome باز کنید.`,
                      });
                    } catch (err) {
                      setBackupMessage({
                        type: 'error',
                        text:
                          err instanceof Error
                            ? err.message
                            : 'خطا در دانلود نسخه تک‌فایل آفلاین',
                      });
                    } finally {
                      setBackupBusy(false);
                    }
                  }}
                  className="min-h-[46px] px-5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  {backupBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span dir="ltr" className="font-mono-code text-xs">
                    {OFFLINE_HTML_FILENAME}
                  </span>
                </button>
              </div>
            )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <Archive className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  دریافت فایل پشتیبان کامل (ZIP)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  شامل ساختار پروژه، تمام نقشه‌ها و پوشه عکس‌های واترمارک‌شده با نام کد موقعیت
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-slate-700">
                <HardDrive className="w-4 h-4 text-slate-500" />
                <span>فضای ذخیره‌سازی آفلاین این پروژه (IndexedDB)</span>
              </div>
              <div className="font-bold text-slate-900 tabular-nums">
                {storageStats
                  ? `${toPersianDigits(storageStats.planCount)} نقشه · ${toPersianDigits(
                      storageStats.photoCount
                    )} عکس · ${formatFileSize(storageStats.totalBytes)}`
                  : 'در حال محاسبه...'}
              </div>
            </div>

            <button
              type="button"
              onClick={handleExportZip}
              disabled={backupBusy}
              className="w-full min-h-[48px] px-5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {backupBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>دانلود پشتیبان ZIP پروژه «{activeProject.name}»</span>
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
                <Upload className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  بازیابی پروژه از فایل پشتیبان (ZIP)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  فایل ZIP گرفته‌شده از همین نسخه یا نسخه‌های قبلی (v1.00 و قبل‌تر) را انتخاب کنید تا کل آرشیو بازیابی شود.
                </p>
              </div>
            </div>

            <input
              ref={zipInputRef}
              type="file"
              accept=".zip,application/zip"
              onChange={handleImportZip}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => zipInputRef.current?.click()}
              disabled={backupBusy}
              className="w-full min-h-[48px] px-5 bg-white hover:bg-slate-50 border-2 border-dashed border-slate-300 hover:border-blue-600 text-slate-800 text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4 text-blue-700" />
              <span>انتخاب فایل پشتیبان (.zip) و بازیابی</span>
            </button>

            {backupMessage && (
              <div
                className={`p-3.5 rounded-xl text-xs font-medium border ${
                  backupMessage.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {backupMessage.text}
              </div>
            )}
          </div>
          </div>
        </div>
      )}
    </div>
  );
}
