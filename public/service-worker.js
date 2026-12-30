importScripts('/service-worker-cache-policy.js');

const { shouldCacheRequest, offlineFallback } = self.UnifyMedicCachePolicy;
const CACHE = 'unify-medic-shell-v4';
const APP_SHELL = [
  '/',
  '/index.html',
  '/offline.html',
  '/site.min.css',
  '/site.min.js',
  '/css/base.css',
  '/css/app.css',
  '/js/nav.js',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
  '/service-worker-cache-policy.js',
];
const CACHEABLE_PAGES = new Set([
  '/',
  '/index.html',
  '/login.html',
  '/signup.html',
  '/dashboard.html',
  '/case-new.html',
  '/disease_diagnosis_app%20front%203a.html',
  '/imedic_ai%20(1).html',
  '/forgot-password.html',
  '/reset-password.html',
  '/results.html',
  '/certificate.html',
  '/community.html',
  '/profile.html',
  '/verify-email.html',
  '/practice.html',
  '/reasoning.html',
  '/tools.html'
]);
const CACHE_PATHS = new Set([...APP_SHELL, ...CACHEABLE_PAGES]);
const STATIC_DESTINATIONS = new Set(['script', 'style', 'image', 'font']);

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
  if (event.request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(event.request);
        if (CACHEABLE_PAGES.has(url.pathname)
          && shouldCacheRequest(event.request, url, self.location.origin, CACHE_PATHS)
          && isSafeResponse(response, 'text/html')) {
          await cacheResponse(event.request, response);
        }
        return response;
      } catch (error) {
        const fallback = offlineFallback(event.request, url, self.location.origin, CACHE_PATHS);
        if (fallback) {
          const cachedPage = await caches.match(event.request);
          if (cachedPage) return cachedPage;
          const offlinePage = await caches.match('/offline.html');
          if (offlinePage) return offlinePage;
        }
        throw error;
      }
    })());
    return;
  }

  if (!STATIC_DESTINATIONS.has(event.request.destination)
    || !shouldCacheRequest(event.request, url, self.location.origin, CACHE_PATHS)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(event.request);
    const update = fetch(event.request).then(async (response) => {
      const expectedType = {
        script: 'javascript',
        style: 'text/css',
        image: 'image/',
        font: 'font'
      }[event.request.destination];
      if (isSafeResponse(response, expectedType)) {
        await cache.put(event.request, response.clone());
      }
      return response;
    });
    if (cached) {
      event.waitUntil(update.catch((error) => {
        console.warn('Static asset cache update failed.', error);
      }));
      return cached;
    }
    return update;
  })());
});

function isSafeResponse(response, expectedType) {
  if (!response.ok || response.type !== 'basic' || response.redirected
    || response.headers.has('Set-Cookie') || response.headers.has('Set-Cookie2')) return false;
  const cacheControl = response.headers.get('Cache-Control') || '';
  const vary = response.headers.get('Vary') || '';
  if (/\b(private|no-store)\b/i.test(cacheControl)
    || /\b(cookie|authorization|\*)\b/i.test(vary)) return false;
  return (response.headers.get('Content-Type') || '').toLowerCase().includes(expectedType);
}

async function cacheResponse(request, response) {
  const cache = await caches.open(CACHE);
  await cache.put(request, response.clone());
}
