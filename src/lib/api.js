export const API_BASE = window.URBANFIX_API_BASE || '/api';

function requestHeaders(method, headers) {
  return {
    ...(headers || {}),
    ...(!['GET', 'HEAD', 'OPTIONS'].includes(method) && window.URBANFIX_CSRF
      ? { 'X-CSRF-Token': window.URBANFIX_CSRF }
      : {}),
  };
}

function resultBody(ok, status, body) {
  if (ok) return body;
  const detail = Array.isArray(body?.detail)
    ? body.detail.map(item => item.msg || item.message || String(item)).join(' · ')
    : body?.detail;
  const error = new Error(detail || `Request failed (${status})`);
  error.status = status;
  throw error;
}

export async function api(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const controller = new AbortController();
  const abort = () => controller.abort(options.signal.reason);
  if (options.signal?.aborted) abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(() => controller.abort(new Error('The request timed out. Try again.')), 30_000);
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      credentials: 'same-origin',
      ...options,
      signal: controller.signal,
      headers: requestHeaders(method, options.headers),
    });
    const body = await response.json().catch(error => {
      if (controller.signal.aborted) throw controller.signal.reason || error;
      return {};
    });
    return resultBody(response.ok, response.status, body);
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
  }
}

export function upload(path, body, { headers, onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', `${API_BASE}${path}`);
    request.responseType = 'json';
    request.timeout = 120_000;
    for (const [name, value] of Object.entries(requestHeaders('POST', headers))) request.setRequestHeader(name, value);
    request.upload.addEventListener('progress', event => {
      if (event.lengthComputable) onProgress?.(Math.round(event.loaded / event.total * 100));
    });
    request.addEventListener('load', () => {
      try { resolve(resultBody(request.status >= 200 && request.status < 300, request.status, request.response || {})); }
      catch (error) { reject(error); }
    });
    request.addEventListener('error', () => reject(new Error('Connection interrupted. Try again.')));
    request.addEventListener('timeout', () => reject(new Error('The upload timed out. Try again.')));
    if (signal?.aborted) return reject(new DOMException('Upload aborted', 'AbortError'));
    const abort = () => request.abort();
    signal?.addEventListener('abort', abort, { once: true });
    request.addEventListener('abort', () => reject(new DOMException('Upload aborted', 'AbortError')));
    request.addEventListener('loadend', () => signal?.removeEventListener('abort', abort));
    request.send(body);
  });
}
