(function attachCachePolicy(global) {
  function shouldCacheRequest(request, url, origin, cachePaths) {
    const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
    const isVersionedApi = url.pathname === '/v1' || url.pathname.startsWith('/v1/');
    const isWorkerScript = url.pathname === '/service-worker.js';
    const isStaticAsset = ['script', 'style', 'image', 'font'].includes(request.destination);
    return request.method === 'GET'
      && url.origin === origin
      && !url.search
      && (cachePaths.has(url.pathname) || isStaticAsset)
      && !isApi
      && !isVersionedApi
      && !isWorkerScript;
  }

  function offlineFallback(request, url, origin, cachePaths) {
    const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
    const isVersionedApi = url.pathname === '/v1' || url.pathname.startsWith('/v1/');
    if (url.origin !== origin || request.mode !== 'navigate' || isApi || isVersionedApi) return null;
    if (url.search) return '/offline.html';
    return cachePaths.has(url.pathname) ? url.pathname : '/offline.html';
  }

  global.UnifyMedicCachePolicy = { shouldCacheRequest, offlineFallback };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = global.UnifyMedicCachePolicy;
  }
})(typeof self === 'undefined' ? globalThis : self);
