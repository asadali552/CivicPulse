import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

export function scopedPath(path, cityId, parameters = {}) {
  const query = new URLSearchParams(parameters);
  if (cityId) query.set('city_id', cityId);
  return query.size ? `${path}?${query}` : path;
}

export function useCityPreference() {
  const [cityId, setCityId] = useState(() => localStorage.getItem('urbanfix-city') || '');
  const [catalog, setCatalog] = useState({ state: 'loading', cities: [] });
  const [retry, setRetry] = useState(0);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState('');
  const [attribution, setAttribution] = useState('');
  const locationVersion = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        let page = 1;
        let cities = [];
        let more;
        do {
          const result = await api(page === 1 ? '/geo/cities' : `/geo/cities?page=${page}`, { signal: controller.signal });
          cities = cities.concat(result.cities || []);
          more = result.has_more;
          page += 1;
        } while (more && !controller.signal.aborted);
        if (!controller.signal.aborted) setCatalog({ state: 'ready', cities });
      } catch {
        if (!controller.signal.aborted) setCatalog({ state: 'error', cities: [] });
      }
    }
    load();
    return () => controller.abort();
  }, [retry]);

  const choose = id => {
    locationVersion.current += 1;
    setLocating(false);
    setMessage('');
    setAttribution('');
    setCityId(id);
    if (id) localStorage.setItem('urbanfix-city', id);
    else localStorage.removeItem('urbanfix-city');
  };

  const locate = () => {
    const version = ++locationVersion.current;
    const finish = text => {
      if (version !== locationVersion.current) return;
      setLocating(false);
      setMessage(text);
    };
    if (!navigator.geolocation) return finish('Location is unavailable. Choose a city below.');
    setLocating(true);
    setMessage('');
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      if (version !== locationVersion.current) return;
      try {
        const result = await api(`/geo/reverse?latitude=${coords.latitude.toFixed(3)}&longitude=${coords.longitude.toFixed(3)}`);
        if (version !== locationVersion.current) return;
        if (result.city_id && catalog.cities.some(city => city.city_id === result.city_id)) {
          choose(result.city_id);
          setAttribution(result.attribution || '');
        } else finish('We could not match your location to a supported city. Choose a city below.');
      } catch {
        finish('Location lookup is unavailable. Choose a city below.');
      }
    }, () => finish('Location access is unavailable. You can still choose your city.'), { timeout: 8000, maximumAge: 60000 });
  };

  const city = catalog.cities.find(entry => entry.city_id === cityId);
  return { city, cityId: city?.city_id || '', catalog, choose, locate, locating, message, attribution,
    retry: () => { setCatalog({ state: 'loading', cities: [] }); setRetry(value => value + 1); } };
}

export function useCivicResource(path, scope = '') {
  const [result, setResult] = useState({ path: '', state: 'loading' });
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult({ path, scope, revision, state: 'ready', data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ path, scope, revision, state: 'error' });
    });
    return () => controller.abort();
  }, [path, scope, revision]);
  return result.path === path && result.scope === scope && result.revision === revision ? { ...result, retry } : { state: 'loading', retry };
}
