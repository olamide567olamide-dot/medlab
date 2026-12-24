(function attachCachePolicy(global) {
  function shouldCacheRequest(request, url, origin, cachePaths) {
    return request.method === 'GET'
      && url.origin === origin
      && cachePaths.has(url.pathname)
      && !url.pathname.startsWith('/api/')
      && !url.pathname.startsWith('/v1/');
  }

  function offlineFallback(request, url, origin, cachePaths) {
    if (url.origin !== origin || request.mode !== 'navigate') return null;
    return cachePaths.has(url.pathname) ? url.pathname : null;
  }

  global.UnifyMedicCachePolicy = { shouldCacheRequest, offlineFallback };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = global.UnifyMedicCachePolicy;
  }
})(typeof self === 'undefined' ? globalThis : self);
