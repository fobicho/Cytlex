import { downloadOfflineChapter } from './offlineChapterDownload.js';
import { getOfflineChapterMetadata, getOfflineChapterMetadataMany, offlineChapterKey } from './offlineChapters.js';

const listeners = new Set();
const pendingEnqueues = new Map();
const activeControllers = new Map();
let concurrencyLimit = 1;
let state = { items: [], activeKeys: [] };

function publish(items = state.items) {
  state = { items, activeKeys: [...activeControllers.keys()] };
  listeners.forEach((listener) => listener());
}

function patchItem(key, patch) {
  publish(state.items.map((item) => item.key === key ? { ...item, ...patch, updatedAt: Date.now() } : item));
}

function processNext() {
  while (activeControllers.size < concurrencyLimit) {
    const next = state.items.find((item) => item.status === 'queued');
    if (!next) return;
    const controller = new AbortController();
    activeControllers.set(next.key, controller);
    publish(state.items.map((item) => item.key === next.key
      ? { ...item, status: 'downloading', phase: 'preparing', error: '', updatedAt: Date.now() }
      : item));

    const pageConcurrency = Math.max(1, Math.floor(24 / concurrencyLimit));
    void downloadOfflineChapter(next, controller.signal, (progress) => {
      const total = Math.max(0, Number(progress?.total) || 0);
      const completed = Math.min(total, Math.max(0, Number(progress?.completed) || 0));
      patchItem(next.key, {
        phase: progress?.phase || 'pages',
        completed,
        total,
        percent: total ? Math.floor((completed / total) * 100) : 0,
      });
    }, { pageConcurrency }).then(() => {
      patchItem(next.key, { status: 'completed', phase: 'done', completed: state.items.find((item) => item.key === next.key)?.total || 0, percent: 100 });
    }).catch((error) => {
      const cancelled = controller.signal.aborted || error?.name === 'AbortError';
      patchItem(next.key, { status: cancelled ? 'cancelled' : 'failed', phase: '', error: cancelled ? '' : (error?.message || 'No se pudo completar la descarga.') });
    }).finally(() => {
      activeControllers.delete(next.key);
      publish();
      processNext();
    });
  }
}

export const offlineDownloadQueue = {
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getState() { return state; },
  getTask(key) { return state.items.find((item) => item.key === key) || null; },
  async enqueue(task) {
    const key = offlineChapterKey(task.sourceId, task.chapterUrl);
    const active = this.getTask(key);
    if (active) {
      if (active.status === 'failed' || active.status === 'cancelled') {
        this.retry(key);
        return { task: this.getTask(key), saved: false };
      }
      return { task: active, saved: active.status === 'completed' };
    }
    if (pendingEnqueues.has(key)) return pendingEnqueues.get(key);
    const enqueuePromise = (async () => {
      const saved = await getOfflineChapterMetadata(key);
      if (saved) return { task: null, saved: true };
      const item = {
        ...task,
        key,
        status: 'queued',
        phase: '',
        completed: 0,
        total: 0,
        percent: 0,
        error: '',
        enqueuedAt: Date.now(),
        updatedAt: Date.now(),
      };
      publish([...state.items, item]);
      processNext();
      return { task: item, saved: false };
    })().finally(() => pendingEnqueues.delete(key));
    pendingEnqueues.set(key, enqueuePromise);
    return enqueuePromise;
  },
  async enqueueMany(tasks) {
    const uniqueTasks = [...new Map(tasks.filter((task) => task?.sourceId && task?.chapterUrl)
      .map((task) => [offlineChapterKey(task.sourceId, task.chapterUrl), task])).entries()];
    const keys = uniqueTasks.map(([key]) => key);
    await Promise.allSettled(keys.map((key) => pendingEnqueues.get(key)).filter(Boolean));
    const savedKeys = new Set((await getOfflineChapterMetadataMany(keys)).map((item) => item.key));
    const items = [...state.items];
    let queued = 0;
    let saved = 0;
    let alreadyQueued = 0;

    for (const [key, task] of uniqueTasks) {
      const index = items.findIndex((item) => item.key === key);
      const existing = index >= 0 ? items[index] : null;
      if (existing?.status === 'queued' || existing?.status === 'downloading') {
        alreadyQueued += 1;
        continue;
      }
      if (savedKeys.has(key)) {
        saved += 1;
        continue;
      }
      const item = {
        ...task,
        key,
        status: 'queued',
        phase: '',
        completed: 0,
        total: 0,
        percent: 0,
        error: '',
        enqueuedAt: existing?.enqueuedAt || Date.now(),
        updatedAt: Date.now(),
      };
      if (index >= 0) items[index] = item;
      else items.push(item);
      queued += 1;
    }
    if (queued) publish(items);
    processNext();
    return { queued, saved, alreadyQueued };
  },
  setConcurrencyLimit(value) {
    const next = Math.max(1, Math.min(30, Math.floor(Number(value) || 1)));
    if (next === concurrencyLimit) return;
    concurrencyLimit = next;
    processNext();
  },
  cancel(key) {
    const item = this.getTask(key);
    if (!item || ['completed', 'failed', 'cancelled'].includes(item.status)) return;
    const controller = activeControllers.get(key);
    if (controller) {
      controller.abort();
      return;
    }
    patchItem(key, { status: 'cancelled', phase: '', error: '' });
  },
  retry(key) {
    const item = this.getTask(key);
    if (!item || !['failed', 'cancelled'].includes(item.status)) return;
    patchItem(key, { status: 'queued', phase: '', completed: 0, total: 0, percent: 0, error: '' });
    processNext();
  },
  remove(key) {
    if (activeControllers.has(key)) return;
    publish(state.items.filter((item) => item.key !== key));
  },
  clearFinished() {
    publish(state.items.filter((item) => ['queued', 'downloading'].includes(item.status)));
  },
};
