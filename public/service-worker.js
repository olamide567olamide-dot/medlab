importScripts('/service-worker-cache-policy.js');

const CACHE = 'unify-medic-shell-v3';
const { shouldCacheRequest, offlineFallback } = self.UnifyMedicCachePolicy;
const APP_SHELL = [
  '/index.html',
  '/dashboard.html',
  '/tools.html',
  '/practice.html',
  '/community.html',
  '/reasoning.html',
  '/certificate.html',
  '/admin.html',
  '/site.min.css',
  '/site.min.js',
  '/i18n-loader.min.js',
  '/manifest.webmanifest',
  '/icon.svg',
  '/service-worker-cache-policy.js',
  '/tools/tools.css',
  '/tools/calculators.js',
  '/tools/tools.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith('unify-medic-shell-') && key !== CACHE)
        .map((key) => caches.delete(key))
    ))
  );
  self.clients.claim();
});

function openDrafts() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('unify-medic-offline', 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('case-drafts')) {
        request.result.createObjectStore('case-drafts', { keyPath: 'id', autoIncrement: true });
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function syncDrafts() {
  const db = await openDrafts();
  const identityResponse = await fetch('/api/auth/me', { credentials: 'include' });
  if (!identityResponse.ok) {
    db.close();
    throw new Error('Sign in before syncing private case drafts.');
  }
  const { user } = await identityResponse.json();
  const drafts = await new Promise((resolve, reject) => {
    const transaction = db.transaction('case-drafts', 'readonly');
    const request = transaction.objectStore('case-drafts').getAll();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  for (const draft of drafts) {
    if (!draft.accountId || draft.accountId !== user.id) continue;
    const response = await fetch(draft.endpoint || '/v1/cases', {
      method: draft.method || 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft.data)
    });
    if (!response.ok) throw new Error('Draft sync failed.');
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('case-drafts', 'readwrite');
      transaction.objectStore('case-drafts').delete(draft.id);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
  }
  db.close();
}

self.addEventListener('sync', (event) => {
  if (event.tag === 'case-draft-sync') event.waitUntil(syncDrafts());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'QUEUE_CASE_DRAFT') {
    if (typeof event.data.accountId !== 'string' || !event.data.accountId) return;
    event.waitUntil(openDrafts().then((db) => new Promise((resolve, reject) => {
      const transaction = db.transaction('case-drafts', 'readwrite');
      transaction.objectStore('case-drafts').add({
        endpoint: event.data.endpoint || '/v1/cases',
        method: event.data.method || 'POST',
        accountId: event.data.accountId,
        data: event.data.data,
        queuedAt: Date.now()
      });
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
    })).then(() => self.registration.sync.register('case-draft-sync')));
  }
  if (event.data?.type === 'CLEAR_PRIVATE_DATA') {
    event.waitUntil(openDrafts().then((db) => new Promise((resolve, reject) => {
      const transaction = db.transaction('case-drafts', 'readwrite');
      transaction.objectStore('case-drafts').clear();
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = () => reject(transaction.error);
    })));
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname === '/api/auth/logout') {
    event.respondWith(fetch(event.request).then(async (response) => {
      if (response.ok) {
        await new Promise((resolve, reject) => {
          openDrafts().then((db) => {
            const transaction = db.transaction('case-drafts', 'readwrite');
            transaction.objectStore('case-drafts').clear();
            transaction.oncomplete = () => { db.close(); resolve(); };
            transaction.onerror = () => { db.close(); reject(transaction.error); };
          }).catch(reject);
        });
        const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        clients.forEach((client) => client.postMessage({ type: 'CLEAR_PRIVATE_DATA' }));
      }
      return response;
    }));
    return;
  }
  if (!shouldCacheRequest(event.request, url, self.location.origin, new Set(APP_SHELL))) return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request).then(async (response) => {
      if (response.ok) {
        const copy = response.clone();
        await caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      }
      return response;
    }).catch(async (error) => {
      const fallback = offlineFallback(event.request, url, self.location.origin, new Set(APP_SHELL));
      if (fallback) {
        const cachedPage = await caches.match(fallback);
        if (cachedPage) return cachedPage;
      }
      throw error;
    }))
  );
});
