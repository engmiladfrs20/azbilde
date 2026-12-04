import type {
  PinRecord,
  ProjectConfig,
  StoredPhotoAsset,
  StoredPlanAsset,
} from '../types/asbuilt';

const DB_NAME = 'asbuilt_mep_offline_db';
const DB_VERSION = 1;

const STORE_PROJECTS = 'projects';
const STORE_PINS = 'pins';
const STORE_PLANS = 'plans';
const STORE_PHOTOS = 'photos';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PINS)) {
        const pinStore = db.createObjectStore(STORE_PINS, { keyPath: 'id' });
        pinStore.createIndex('projectId', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PLANS)) {
        const planStore = db.createObjectStore(STORE_PLANS, { keyPath: 'key' });
        planStore.createIndex('projectId', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PHOTOS)) {
        const photoStore = db.createObjectStore(STORE_PHOTOS, { keyPath: 'pinId' });
        photoStore.createIndex('projectId', 'projectId', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('خطا در باز کردن پایگاه داده محلی'));
  });

  return dbPromise;
}

function runTx<T>(
  storeNames: string[],
  mode: IDBTransactionMode,
  executor: (tx: IDBTransaction) => Promise<T> | IDBRequest<T>
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeNames, mode);
        let resultValue: T;

        tx.oncomplete = () => resolve(resultValue);
        tx.onerror = () => reject(tx.error ?? new Error('خطا در تراکنش IndexedDB'));
        tx.onabort = () => reject(tx.error ?? new Error('تراکنش متوقف شد'));

        try {
          const out = executor(tx);
          if (out instanceof IDBRequest) {
            out.onsuccess = () => {
              resultValue = out.result;
            };
          } else {
            out.then(
              (val) => {
                resultValue = val;
              },
              (err) => {
                reject(err);
              }
            );
          }
        } catch (err) {
          reject(err);
        }
      })
  );
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// --- Projects ---
export async function getAllProjects(): Promise<ProjectConfig[]> {
  return runTx([STORE_PROJECTS], 'readonly', (tx) =>
    tx.objectStore(STORE_PROJECTS).getAll()
  );
}

export async function saveProject(project: ProjectConfig): Promise<void> {
  const updated = { ...project, updatedAt: Date.now() };
  await runTx([STORE_PROJECTS], 'readwrite', (tx) =>
    tx.objectStore(STORE_PROJECTS).put(updated)
  );
}

export async function deleteProjectCascade(projectId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(
      [STORE_PROJECTS, STORE_PINS, STORE_PLANS, STORE_PHOTOS],
      'readwrite'
    );
    tx.objectStore(STORE_PROJECTS).delete(projectId);

    const deleteByProjectIndex = (storeName: string) => {
      const store = tx.objectStore(storeName);
      const index = store.index('projectId');
      const cursorReq = index.openCursor(IDBKeyRange.only(projectId));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
    };

    deleteByProjectIndex(STORE_PINS);
    deleteByProjectIndex(STORE_PLANS);
    deleteByProjectIndex(STORE_PHOTOS);

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteBlockAssetsCascade(
  projectId: string,
  blockId: string
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PINS, STORE_PLANS, STORE_PHOTOS], 'readwrite');
    const pinStore = tx.objectStore(STORE_PINS);
    const planStore = tx.objectStore(STORE_PLANS);
    const photoStore = tx.objectStore(STORE_PHOTOS);

    const pinCursorReq = pinStore.index('projectId').openCursor(IDBKeyRange.only(projectId));
    pinCursorReq.onsuccess = () => {
      const cursor = pinCursorReq.result;
      if (cursor) {
        const pin = cursor.value as PinRecord;
        if (pin.blockId === blockId) {
          photoStore.delete(pin.id);
          cursor.delete();
        }
        cursor.continue();
      }
    };

    const planCursorReq = planStore.index('projectId').openCursor(IDBKeyRange.only(projectId));
    planCursorReq.onsuccess = () => {
      const cursor = planCursorReq.result;
      if (cursor) {
        const plan = cursor.value as StoredPlanAsset;
        if (plan.blockId === blockId) {
          cursor.delete();
        }
        cursor.continue();
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Plans ---
export async function getPlansByProject(projectId: string): Promise<StoredPlanAsset[]> {
  return runTx([STORE_PLANS], 'readonly', (tx) =>
    tx.objectStore(STORE_PLANS).index('projectId').getAll(IDBKeyRange.only(projectId))
  );
}

export async function savePlanAsset(plan: StoredPlanAsset): Promise<void> {
  await runTx([STORE_PLANS], 'readwrite', (tx) =>
    tx.objectStore(STORE_PLANS).put(plan)
  );
}

export async function deletePlanAsset(key: string): Promise<void> {
  await runTx([STORE_PLANS], 'readwrite', (tx) =>
    tx.objectStore(STORE_PLANS).delete(key)
  );
}

// --- Pins & Photos ---
export async function getPinsByProject(projectId: string): Promise<PinRecord[]> {
  return runTx([STORE_PINS], 'readonly', (tx) =>
    tx.objectStore(STORE_PINS).index('projectId').getAll(IDBKeyRange.only(projectId))
  );
}

export async function getPhotosByProject(projectId: string): Promise<StoredPhotoAsset[]> {
  return runTx([STORE_PHOTOS], 'readonly', (tx) =>
    tx.objectStore(STORE_PHOTOS).index('projectId').getAll(IDBKeyRange.only(projectId))
  );
}

export async function savePinWithPhoto(
  pin: PinRecord,
  photo?: StoredPhotoAsset
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const stores = photo ? [STORE_PINS, STORE_PHOTOS] : [STORE_PINS];
    const tx = db.transaction(stores, 'readwrite');
    tx.objectStore(STORE_PINS).put(pin);
    if (photo) {
      tx.objectStore(STORE_PHOTOS).put(photo);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePinWithPhoto(pinId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PINS, STORE_PHOTOS], 'readwrite');
    tx.objectStore(STORE_PINS).delete(pinId);
    tx.objectStore(STORE_PHOTOS).delete(pinId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function bulkImportProjectData(
  project: ProjectConfig,
  plans: StoredPlanAsset[],
  pins: PinRecord[],
  photos: StoredPhotoAsset[]
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(
      [STORE_PROJECTS, STORE_PLANS, STORE_PINS, STORE_PHOTOS],
      'readwrite'
    );
    tx.objectStore(STORE_PROJECTS).put(project);
    for (const plan of plans) {
      tx.objectStore(STORE_PLANS).put(plan);
    }
    for (const pin of pins) {
      tx.objectStore(STORE_PINS).put(pin);
    }
    for (const photo of photos) {
      tx.objectStore(STORE_PHOTOS).put(photo);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function computeProjectStorageStats(projectId: string): Promise<{
  planCount: number;
  photoCount: number;
  totalBytes: number;
}> {
  const db = await openDb();
  const tx = db.transaction([STORE_PLANS, STORE_PHOTOS], 'readonly');
  const [plans, photos] = await Promise.all([
    reqToPromise(
      tx.objectStore(STORE_PLANS).index('projectId').getAll(IDBKeyRange.only(projectId))
    ) as Promise<StoredPlanAsset[]>,
    reqToPromise(
      tx.objectStore(STORE_PHOTOS).index('projectId').getAll(IDBKeyRange.only(projectId))
    ) as Promise<StoredPhotoAsset[]>,
  ]);

  let totalBytes = 0;
  for (const p of plans) {
    totalBytes += Math.round((p.dataUrl.length * 3) / 4);
  }
  for (const ph of photos) {
    totalBytes += ph.sizeBytes || Math.round((ph.dataUrl.length * 3) / 4);
  }

  return {
    planCount: plans.length,
    photoCount: photos.length,
    totalBytes,
  };
}
