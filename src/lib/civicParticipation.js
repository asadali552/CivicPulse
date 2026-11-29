import { useEffect, useState } from 'react';
import { api } from './api.js';

export const jsonRequest = (method, payload) => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
});

const identity = item => item.comment_id || item.post_id || item.complaint_id || item.key;

export function useCivicPages(path, key, { cursor = false, single = false, viewer = '' } = {}) {
  const [result, setResult] = useState({});
  const [request, setRequest] = useState({ path, viewer, token: null, revision: 0 });
  if (request.path !== path || request.viewer !== viewer) {
    setRequest({ path, viewer, token: null, revision: request.revision });
  }
  const { token } = request;
  const snapshot = result.path === path ? result : {};
  const busy = Boolean(path) && (snapshot.token !== token || snapshot.viewer !== viewer || snapshot.revision !== request.revision);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (token) params.set(cursor ? 'cursor' : 'page', token);
    const url = params.size ? `${path}${path.includes('?') ? '&' : '?'}${params}` : path;
    api(url, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      setResult(previous => {
        const fetched = single ? [data] : data[key] || [];
        const retained = previous.path === path ? previous.items || [] : [];
        const preservePages = !single && previous.path === path && previous.viewer !== viewer && previous.token;
        const items = token ? [...retained, ...fetched] : preservePages ? [...fetched, ...retained] : fetched;
        const seen = new Set();
        return {
          path, viewer, token, revision: request.revision,
          items: items.filter(item => {
            const id = identity(item);
            if (!id || seen.has(id)) return !id;
            seen.add(id);
            return true;
          }),
          next: preservePages ? previous.next : cursor ? data.next_cursor : data.has_more ? Number(token || 1) + 1 : null,
        };
      });
    }).catch(error => {
      if (!controller.signal.aborted) {
        setResult(previous => ({ ...(previous.path === path ? previous : {}), path, viewer, token,
          revision: request.revision, error: error.message }));
      }
    });
    return () => controller.abort();
  }, [path, viewer, token, request.revision, key, cursor, single]);

  return {
    items: snapshot.items || [], busy, error: snapshot.error, next: snapshot.next,
    loadMore: () => setRequest({ path, viewer, token: snapshot.next, revision: request.revision }),
    retry: () => setRequest(value => ({ path, viewer, token: null, revision: value.revision + 1 })),
    replace: (predicate, item) => setResult(previous => previous.path !== path ? previous : ({
      ...previous, items: previous.items.flatMap(row => predicate(row) ? item ? [item] : [] : [row]),
    })),
  };
}

export function postLink(id) {
  return `/?post=${encodeURIComponent(id)}`;
}

export async function sharePost(id) {
  const url = new URL(postLink(id), window.location.origin).href;
  if (navigator.canShare?.({ url })) {
    try { await navigator.share({ url }); return ''; }
    catch (error) { if (error.name === 'AbortError') return ''; }
  }
  await navigator.clipboard.writeText(url);
  return 'Post link copied.';
}
