/**
 * 草稿：把原图和编辑步骤存在本机的 IndexedDB 里，不上传。
 * 原图里可能有还没打码的内容，所以导出后就删，最多留 3 天。
 */
const DB = 'image-edit-web';
const STORE = 'draft';
export const DRAFT_DAYS = 3;

export interface DraftSource { bytes: ArrayBuffer; name: string; type: string; w: number; h: number }
export interface DraftState { at: number; thumb: string; snapshot: unknown }

function open(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
    req.onblocked = () => fail(new Error('blocked'));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, fail) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => ok(req.result);
      tx.onerror = tx.onabort = () => fail(tx.error);
    });
  } finally {
    db.close();
  }
}

// 写入排队，保证“删除”不会被前一次还没写完的“保存”盖掉
let queue: Promise<unknown> = Promise.resolve();
function queued<T>(work: () => Promise<T>): Promise<T | undefined> {
  const job = queue.then(work).catch((e) => {
    // 隐私模式或空间不足时存不了，不影响编辑
    console.warn('draft', e);
    return undefined;
  });
  queue = job;
  return job;
}

export const saveSource = (s: DraftSource) => queued(async () => { await run('readwrite', (o) => o.put(s, 'source')); return true; });
export const saveState = (s: DraftState) => queued(async () => { await run('readwrite', (o) => o.put(s, 'state')); return true; });
/** 用户插入的图片，和编辑步骤分开存，不用每次都重写。 */
export const saveExtra = (list: unknown[]) => queued(async () => { await run('readwrite', (o) => o.put(list, 'extra')); return true; });
export const readExtra = () => queued(() => run<unknown[] | undefined>('readonly', (o) => o.get('extra')));
export const clearDraft = () => queued(async () => { await run('readwrite', (o) => o.clear()); return true; });

export const expired = (at: number, now = Date.now()): boolean => now - at > DRAFT_DAYS * 86_400_000 || at > now + 60_000;

export async function readState(): Promise<DraftState | undefined> {
  return queued(async () => {
    const s = await run<DraftState | undefined>('readonly', (o) => o.get('state'));
    if (s && expired(s.at)) {
      await run('readwrite', (o) => o.clear());
      return undefined;
    }
    return s;
  });
}
export const readSource = () => queued(() => run<DraftSource | undefined>('readonly', (o) => o.get('source')));
