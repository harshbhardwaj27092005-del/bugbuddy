/**
 * BugBuddy IndexedDB Storage Module (db.js)
 * Provides clean async add/get/list/delete/clear operations for 'history' and 'saved' stores.
 * Falls back to localStorage only if IndexedDB is unavailable in restricted browsers.
 */
(function (global) {
  'use strict';

  const DB_NAME = 'bugbuddy_db';
  const DB_VERSION = 1;
  const STORES = ['history', 'saved'];
  const FALLBACK_PREFIX = 'bugbuddy_idb_fallback_';

  let dbPromise = null;

  function openDatabase() {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve) => {
      if (!global.indexedDB) {
        resolve(null);
        return;
      }

      try {
        const req = global.indexedDB.open(DB_NAME, DB_VERSION);

        req.onupgradeneeded = (event) => {
          const db = event.target.result;
          STORES.forEach((storeName) => {
            if (!db.objectStoreNames.contains(storeName)) {
              const store = db.createObjectStore(storeName, { keyPath: 'id' });
              store.createIndex('timestamp', 'timestamp', { unique: false });
            }
          });
        };

        req.onsuccess = (event) => {
          resolve(event.target.result);
        };

        req.onerror = () => {
          resolve(null);
        };
      } catch (_err) {
        resolve(null);
      }
    });

    return dbPromise;
  }

  function readFallback(storeName) {
    try {
      const raw = global.localStorage.getItem(FALLBACK_PREFIX + storeName);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_err) {
      return [];
    }
  }

  function writeFallback(storeName, items) {
    try {
      global.localStorage.setItem(FALLBACK_PREFIX + storeName, JSON.stringify(items));
    } catch (_err) {
      // Ignore quota errors cleanly.
    }
  }

  function sortNewestFirst(items) {
    return items.slice().sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }

  async function add(storeName, item) {
    if (!STORES.includes(storeName)) throw new Error(`Unknown store: ${storeName}`);
    const record = {
      ...item,
      id: String(item.id || `${storeName}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
      timestamp: typeof item.timestamp === 'number' ? item.timestamp : Date.now()
    };

    const db = await openDatabase();
    if (!db) {
      const items = readFallback(storeName).filter((x) => x.id !== record.id);
      items.unshift(record);
      writeFallback(storeName, sortNewestFirst(items).slice(0, 100));
      return record;
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.put(record);
      req.onsuccess = () => resolve(record);
      req.onerror = () => reject(req.error || new Error('IndexedDB write failed'));
    });
  }

  async function get(storeName, id) {
    if (!STORES.includes(storeName)) throw new Error(`Unknown store: ${storeName}`);
    const db = await openDatabase();
    if (!db) {
      return readFallback(storeName).find((x) => x.id === id) || null;
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
    });
  }

  async function list(storeName) {
    if (!STORES.includes(storeName)) throw new Error(`Unknown store: ${storeName}`);
    const db = await openDatabase();
    if (!db) {
      return sortNewestFirst(readFallback(storeName));
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve(sortNewestFirst(req.result || []));
      req.onerror = () => reject(req.error || new Error('IndexedDB list failed'));
    });
  }

  async function remove(storeName, id) {
    if (!STORES.includes(storeName)) throw new Error(`Unknown store: ${storeName}`);
    const db = await openDatabase();
    if (!db) {
      const filtered = readFallback(storeName).filter((x) => x.id !== id);
      writeFallback(storeName, filtered);
      return true;
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error || new Error('IndexedDB delete failed'));
    });
  }

  async function clear(storeName) {
    if (!STORES.includes(storeName)) throw new Error(`Unknown store: ${storeName}`);
    const db = await openDatabase();
    if (!db) {
      writeFallback(storeName, []);
      return true;
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.clear();
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error || new Error('IndexedDB clear failed'));
    });
  }

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.db = {
    add,
    get,
    list,
    delete: remove,
    clear,
    _resetCacheForTests() {
      dbPromise = null;
    }
  };
})(window);
