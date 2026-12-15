const DB_NAME = "datacert_draft_store";
const STORE_NAME = "drafts";
const DRAFT_KEY = "active_upload_draft";

function openDraftDb() {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveAuditDraft(draft) {
  try {
    let filePayload = null;
    if (draft.file) {
      const buffer = await draft.file.arrayBuffer();
      filePayload = {
        name: draft.file.name,
        type: draft.file.type || "application/octet-stream",
        lastModified: draft.file.lastModified || Date.now(),
        buffer,
      };
    }

    const record = {
      sourcePlatform: draft.sourcePlatform,
      projectName: draft.projectName,
      checkPurpose: draft.checkPurpose,
      scoringMode: draft.scoringMode,
      passMark: draft.passMark || 95,
      minInterviewMinutes: draft.minInterviewMinutes || "",
      entityScope: draft.entityScope,
      worksheetNames: draft.worksheetNames || [],
      selectedSheet: draft.selectedSheet || "",
      detectedColumns: draft.detectedColumns || [],
      columnMapping: draft.columnMapping || {},
      gpsMode: draft.gpsMode || "single",
      templateName: draft.templateName || "",
      koboServerUrl: draft.koboServerUrl || "https://kf.kobotoolbox.org",
      koboAssetUid: draft.koboAssetUid || "",
      koboPreviewInfo: draft.koboPreviewInfo || "",
      liveUrl: draft.liveUrl || "",
      liveSheets: draft.liveSheets || [],
      liveSelectedSheet: draft.liveSelectedSheet || "",
      livePreviewInfo: draft.livePreviewInfo || "",
      filePayload,
      savedAt: Date.now(),
    };

    const db = await openDraftDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record, DRAFT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function loadAuditDraft() {
  try {
    const db = await openDraftDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(DRAFT_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!record) return null;

    let restoredFile = null;
    if (record.filePayload?.buffer) {
      restoredFile = new File(
        [record.filePayload.buffer],
        record.filePayload.name,
        {
          type: record.filePayload.type,
          lastModified: record.filePayload.lastModified,
        }
      );
    }
    return { ...record, file: restoredFile };
  } catch {
    return null;
  }
}
