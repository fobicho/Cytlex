const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadSync() {
  const storage = new Map();
  const context = vm.createContext({
    console, AbortController, setTimeout, clearTimeout,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key)
    },
    window: { setTimeout, clearTimeout },
    libraryKey: (url, sourceId) => `${sourceId}|${url}`,
    lib: { favs: () => [], cats: () => [{ id: 'todos', name: 'Todos' }] },
    progress: { hasPendingWrites: () => false },
    settings: { get: () => ({}) },
    extensions: {}, tracking: {}
  });
  let source = fs.readFileSync('src/lib/cloudSync.js', 'utf8')
    .replace(/^import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"];\s*/gm, '')
    .replaceAll('import.meta.env.', '({}).')
    .replace('export const cloudSync =', 'const cloudSync =');
  vm.runInContext(source, context);
  return { context, run: (code) => vm.runInContext(code, context), storage };
}

test('deletion markers alone do not create a visible conflict', () => {
  const { run } = loadSync();
  assert.equal(run(`snapshotsMeaningfullyEqual(
    { favorites: [{ url: '/manga', cats: ['todos'] }] },
    { favorites: [{ url: '/manga', cats: ['todos'] }], tombstones: { favorites: { old: 123 } } }
  )`), true);
});

test('a no-op local event does not clear a pending remote difference', () => {
  const { run } = loadSync();
  run(`activeUserId = 'user'; initialized = true; localChangesPending = true;
    lastLocalSnapshot = JSON.stringify(localSnapshot());
    state = { ...state, status: 'local-pending' };
    onLocalChange({ detail: {} });`);
  assert.equal(run('state.status'), 'local-pending');
  assert.equal(run('localChangesPending'), true);
});

test('saving the chosen local copy removes contradictory deletion markers', async () => {
  const { run, storage } = loadSync();
  run(`activeUserId = 'user'; initialized = true; localChangeRevision = 0;
    let stored;
    fetchRemoteRevision = async () => 1;
    writeRemote = async (payload) => { stored = payload; return 2; };
    fetchRemote = async () => ({ revision: 2, payload: stored });
    state = { ...state, pendingChoice: { localRevision: 0, remote: { revision: 1 }, local: {
      favorites: [{ url: '/manga', cats: ['todos'] }], categories: [{ id: 'todos', name: 'Todos' }],
      tombstones: { favorites: { 'leercapitulo|/manga': 999, absent: 100 }, categories: { todos: 999 } }
    } } };`);
  await run("cloudSync.resolveInitialChoice('backup')");
  assert.equal(run('state.status'), 'synced');
  const markers = JSON.parse(storage.get('cytlex:cloud-sync-tombstones:v1:user'));
  assert.equal(markers.favorites['leercapitulo|/manga'], undefined);
  assert.equal(markers.favorites.absent, 100);
  assert.equal(markers.categories.todos, undefined);
});

test('a remote write during loading leaves synchronization pending', async () => {
  const { run } = loadSync();
  run(`activeUserId = 'user'; initialized = true; localChangeRevision = 0;
    let calls = 0;
    fetchRemoteRevision = async () => ++calls === 1 ? 1 : 2;
    applySnapshot = async () => '';
    state = { ...state, pendingChoice: { localRevision: 0, remote: { revision: 1, hasTracking: true, payload: {} }, local: {} } };`);
  await run("cloudSync.resolveInitialChoice('cloud')");
  assert.equal(run('state.status'), 'local-pending');
  assert.equal(run('state.revision'), 2);
});
