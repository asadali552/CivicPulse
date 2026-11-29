import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import MapCanvas from './MapCanvas.jsx';
import { CivicButton, CivicInput } from './CivicUI.jsx';
import { api, upload } from '../lib/api.js';

const categories = ['Let AI decide', 'Road Infrastructure', 'Waste Management', 'Water Supply',
  'Drainage / Sewerage', 'Street Lighting', 'Public Infrastructure', 'Other'];
const requiredDetails = 'Add a location and description to submit this report.';
const formats = 'image/jpeg,image/png,image/webp,image/gif';
const steps = ['Capture', 'Locate', 'Review & submit'];
const emptyDraft = {
  area: '', description: '', category: categories[0], city: '', neighborhood: '', contact: '', point: null, areaDerived: false, categoryManual: false, descriptionManual: false,
};

export default function ReportFlow({ active, cities, currentCity, sessionLoading, onExit, onSubmitted }) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(emptyDraft);
  const [photo, setPhoto] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [photoNotice, setPhotoNotice] = useState('');
  const [locationNotice, setLocationNotice] = useState('');
  const [locating, setLocating] = useState(false);
  const [progress, setProgress] = useState(null);
  const [mapOpen, setMapOpen] = useState(false);
  const analysisRequest = useRef(null);
  const geoRequest = useRef(null);
  const geoVersion = useRef(0);
  const submission = useRef(null);
  const heading = useRef(null);
  const focusStep = useRef(false);

  useEffect(() => {
    if (active && focusStep.current) {
      heading.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
      focusStep.current = false;
    }
  }, [step, active]);

  useEffect(() => () => {
    analysisRequest.current?.abort();
    geoRequest.current?.abort();
    geoVersion.current += 1;
  }, []);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  const city = cities.find(item => item.city_id === draft.city);
  const mapCity = city || (!draft.city ? currentCity : null);
  const camera = useRef(null);
  const target = useMemo(() => {
    if (draft.point) return { center: [draft.point.latitude, draft.point.longitude], zoom: 16 };
    const b = mapCity?.bounds;
    return b ? { bounds: [[b.south, b.west], [b.north, b.east]] } : { center: [30.4, 69.3], zoom: 5 };
  }, [draft.point, mapCity]);
  const change = (key, value) => setDraft(previous => ({
    ...previous, [key]: value,
    ...(['category', 'description'].includes(key) ? { [`${key}Manual`]: true } : {}),
  }));
  const go = next => {
    if (submitting) return;
    setError('');
    focusStep.current = true;
    setStep(next);
  };

  function clearPhoto() {
    analysisRequest.current?.abort();
    if (draft.point?.source === 'photo_exif') cancelLocation();
    setDraft(previous => ({
      ...previous,
      ...(previous.point?.source === 'photo_exif' ? { point: null, ...(previous.areaDerived ? { area: '', areaDerived: false } : {}) } : {}),
      description: previous.descriptionManual ? previous.description : '',
      category: previous.categoryManual ? previous.category : categories[0],
    }));
    setPhoto(null);
    setAnalysis(null);
    setProcessing(false);
    setPhotoNotice('');
    setProgress(null);
  }

  async function choosePhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!formats.split(',').includes(file.type)) return setPhotoNotice('Choose a JPEG, PNG, WebP or GIF image.');
    if (file.size > 4 * 1024 * 1024) return setPhotoNotice('Choose a photo that is 4 MB or smaller.');
    clearPhoto();
    setPhoto({ file, url: URL.createObjectURL(file) });
    const controller = new AbortController();
    analysisRequest.current = controller;
    const input = new FormData();
    input.append('image', file);
    input.append('description', draft.descriptionManual && draft.description ? draft.description : 'Civic issue shown in uploaded evidence');
    input.append('category_hint', draft.categoryManual ? draft.category : categories[0]);
    setProcessing(true);
    setProgress(0);
    try {
      const result = await upload('/complaints/analyze', input, { signal: controller.signal, onProgress: setProgress });
      if (controller.signal.aborted) return;
      if (result.is_civic_issue === false && result.confidence >= .75) {
        clearPhoto();
        setPhotoNotice('This photo does not appear to show a civic issue. Try another photo or continue without one.');
        return;
      }
      setAnalysis(result);
      if (result.analysis_warning) setPhotoNotice('AI assistance is limited. You can describe and categorize the issue yourself.');
      setDraft(previous => ({
        ...previous,
        category: previous.categoryManual ? previous.category : result.category || categories[0],
        description: previous.descriptionManual ? previous.description : result.summary || '',
      }));
    } catch {
      if (!controller.signal.aborted) setPhotoNotice('Photo analysis is unavailable. Continue and describe the issue yourself.');
    } finally {
      if (!controller.signal.aborted) { setProcessing(false); setProgress(null); }
    }
  }

  function cancelLocation() {
    geoVersion.current += 1;
    geoRequest.current?.abort();
    setLocating(false);
  }

  async function resolvePoint(point) {
    cancelLocation();
    const controller = new AbortController();
    geoRequest.current = controller;
    setDraft(previous => ({ ...previous, point }));
    setLocating(true);
    setLocationNotice('Looking up the location…');
    try {
      const { latitude, longitude } = point;
      const place = await api(`/geo/reverse?latitude=${latitude.toFixed(3)}&longitude=${longitude.toFixed(3)}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setDraft(previous => {
        const match = cities.find(item => item.city_id === (previous.city || place.city_id));
        const neighborhood = match?.city_id === place.city_id
          ? (match?.neighborhoods || []).find(name => name.toLowerCase() === place.neighborhood?.toLowerCase())
          : null;
        const manualArea = previous.area && !previous.areaDerived;
        return { ...previous, area: manualArea ? previous.area : place.display_name || place.area || previous.area,
          areaDerived: !manualArea,
          city: previous.city || match?.city_id || '', neighborhood: previous.neighborhood || neighborhood || '' };
      });
      setLocationNotice(place.attribution ? `Pin attached. ${place.attribution}` : 'Pin attached. Check the report location below.');
    } catch {
      if (!controller.signal.aborted) setLocationNotice('Pin attached. Address lookup is unavailable. Enter the location manually.');
    } finally {
      if (!controller.signal.aborted) setLocating(false);
    }
  }

  function locate() {
    cancelLocation();
    if (!navigator.geolocation) return setLocationNotice('Location is unavailable. Use the map or enter the location manually.');
    const version = geoVersion.current;
    setLocating(true);
    setLocationNotice('Finding your location…');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (geoVersion.current !== version) return;
      resolvePoint({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy, source: 'device_gps' });
    }, () => {
      if (geoVersion.current !== version) return;
      setLocationNotice('Location permission is unavailable. Use the map or enter the location manually.');
      setLocating(false);
    }, { timeout: 8000, maximumAge: 30000 });
  }

  function validate() {
    if (draft.area.trim().length < 2 || draft.description.trim().length < 3) {
      setError(requiredDetails);
      return false;
    }
    const b = city?.bounds;
    const point = draft.point;
    if (b && point && (point.latitude < b.south || point.latitude > b.north || point.longitude < b.west || point.longitude > b.east)) {
      setError('The map pin is outside the selected city. Move the pin or change the city.');
      return false;
    }
    return true;
  }

  async function submit(event) {
    event.preventDefault();
    if (submission.current?.pending || sessionLoading || !validate()) return;
    const key = submission.current?.key || (crypto.randomUUID?.() ?? `report-${Date.now()}-${Math.random()}`);
    submission.current = { key, pending: true };
    setSubmitting(true);
    setError('');
    setProgress(photo ? 0 : null);
    const data = new FormData();
    data.append('description', draft.description.trim());
    data.append('area', draft.area.trim());
    data.append('category_hint', draft.category);
    data.append('image_quality', photo ? 'usable' : 'missing');
    data.append('location_confirmed', 'true');
    data.append('location_source', draft.point?.source || 'manual');
    if (draft.city) data.append('city_id', draft.city);
    if (draft.neighborhood) data.append('neighborhood', draft.neighborhood);
    if (draft.contact.trim()) data.append('reporter_contact', draft.contact.trim());
    if (draft.point) {
      data.append('latitude', draft.point.latitude);
      data.append('longitude', draft.point.longitude);
      if (draft.point.accuracy != null) data.append('location_accuracy_meters', draft.point.accuracy);
      if (draft.point.capturedAt) data.append('photo_captured_at', draft.point.capturedAt);
    }
    if (photo) data.append('image', photo.file);
    if (analysis?.analysis_token && draft.category === analysis.category) data.append('analysis_token', analysis.analysis_token);
    try {
      const created = await upload('/complaints/with-image', data, {
        headers: { 'Idempotency-Key': key }, onProgress: photo ? setProgress : undefined,
      });
      cancelLocation();
      clearPhoto();
      camera.current = null;
      setDraft(emptyDraft);
      setLocationNotice('');
      setMapOpen(false);
      setStep(0);
      submission.current = null;
      onSubmitted(created);
    } catch (failure) {
      setError(failure.message);
      submission.current = { key, pending: false };
    } finally {
      setProgress(null);
      setSubmitting(false);
    }
  }

  const errorId = useId();
  if (!active) return null;
  const areaInvalid = error === requiredDetails && draft.area.trim().length < 2;
  const descriptionInvalid = error === requiredDetails && draft.description.trim().length < 3;
  const categoryField = <label className="civic-field">Issue category<select aria-label="Issue category" value={draft.category} onChange={event => change('category', event.target.value)}>
    {[...new Set([...categories, draft.category])].map(value => <option key={value}>{value}</option>)}
  </select></label>;
  const photoPosition = analysis?.photo_location;
  return <div className="report-workspace">
    <section className="report-flow" aria-labelledby="report-title">
      <header className="report-heading">
        <CivicButton variant="icon" className="report-back" aria-label={step ? 'Previous step' : 'Return to Explore'} disabled={submitting}
          onClick={() => step ? go(step - 1) : onExit()}><Icon name="arrow-right" /></CivicButton>
        <div><h1 id="report-title" ref={heading} tabIndex={-1}>Report an issue</h1><p>Help improve your neighborhood in a few simple steps.</p></div>
      </header>
      <ol className="report-steps" aria-label="Reporting steps">{steps.map((label, index) => <li key={label}
        aria-current={index === step ? 'step' : undefined} data-complete={index < step}>
        <span>{index < step ? <Icon name="check" /> : index + 1}</span><strong>{label}</strong>
      </li>)}</ol>

      {step === 0 && <>
        <div className="report-capture">
          <div className="report-preview">
            {photo ? <><img src={photo.url} alt="Your report photo" /><CivicButton variant="icon" aria-label="Remove photo"
              onClick={clearPhoto}><Icon name="x" /></CivicButton></> : <div><Icon name="camera" /><p>Add a photo of the issue</p><small>Optional</small></div>}
          </div>
          <div className="report-file-actions">
            <label><Icon name="camera" />Take photo<input type="file" aria-label="Take photo" accept={formats} capture="environment" onChange={choosePhoto} /></label>
            <label><Icon name="image-off" />Upload file<input type="file" aria-label="Upload file" accept={formats} onChange={choosePhoto} /></label>
            <small>JPEG, PNG, WebP or GIF · up to 4 MB</small>
          </div>
        </div>
        {processing && <p role="status" className="report-message">{progress < 100 ? `Uploading photo · ${progress || 0}%` : 'Checking the photo…'}</p>}
        {photoNotice && <p role="status" className="report-message">{photoNotice}</p>}
        {analysis?.category && <div className="report-suggestion"><Icon name="sparkles" /><div><strong>{analysis.confidence == null ? 'Routing suggestion' : 'AI suggestion'}</strong>{categoryField}</div></div>}
        <div className="report-actions">
          <CivicButton onClick={() => { clearPhoto(); go(1); }}>Continue without a photo</CivicButton>
          <CivicButton className="report-primary" disabled={!photo || processing} onClick={() => go(1)}>Continue <Icon name="arrow-right" /></CivicButton>
        </div>
      </>}

      {step === 1 && <form className="report-form" onSubmit={event => { event.preventDefault(); if (validate()) { cancelLocation(); go(2); } }}>
        <h2>Locate and describe the issue</h2>
        <div className="report-location-actions">
          <CivicButton disabled={locating} onClick={locate}><Icon name="locate-fixed" />Use my location</CivicButton>
          <CivicButton aria-expanded={mapOpen} onClick={() => setMapOpen(value => !value)}><Icon name="map-pin" />{mapOpen ? 'Hide map' : 'Pick on map'}</CivicButton>
          {photoPosition && <CivicButton onClick={() => resolvePoint({ ...photoPosition, source: 'photo_exif', accuracy: photoPosition.accuracy_meters, capturedAt: photoPosition.captured_at })}>Use photo location</CivicButton>}
        </div>
        {mapOpen && <div className="report-picker">
          <MapCanvas reports={[]} camera={camera} target={target} preview pickLocation={location => resolvePoint({ ...location, source: 'map_pin' })} />
        </div>}
        {locationNotice && <p role="status" className="report-message">{locationNotice}</p>}
        {draft.point && <div className="report-pin-status"><span><Icon name="map-pin" />Pin attached</span>
          <button type="button" onClick={() => { cancelLocation(); change('point', null); setLocationNotice(''); }}>Remove pin</button></div>}
        <div className="report-fields">
          <label className="civic-field">City<select aria-label="City" value={draft.city} onChange={event => {
            cancelLocation();
            setLocationNotice('');
            setDraft(previous => ({ ...previous, city: event.target.value, neighborhood: '' }));
          }}><option value="">Choose later</option>{cities.map(item => <option value={item.city_id} key={item.city_id}>{item.name}</option>)}</select></label>
          <label className="civic-field">Neighborhood<select aria-label="Neighborhood" value={draft.neighborhood} disabled={!city?.neighborhoods?.length} onChange={event => change('neighborhood', event.target.value)}>
            <option value="">Optional</option>{city?.neighborhoods?.map(name => <option key={name}>{name}</option>)}
          </select></label>
          <CivicInput label="Where is the problem?" value={draft.area} maxLength={200}
            aria-invalid={areaInvalid || undefined} aria-describedby={areaInvalid ? errorId : undefined} onChange={event => {
            cancelLocation();
            setDraft(previous => ({ ...previous, area: event.target.value, areaDerived: false }));
          }} placeholder="Street, landmark or area" />
          {categoryField}
        </div>
        <label className="civic-field">What happened?<textarea rows={3} maxLength={4000} value={draft.description}
          aria-invalid={descriptionInvalid || undefined} aria-describedby={descriptionInvalid ? errorId : undefined}
          onChange={event => change('description', event.target.value)} /></label>
        {error && <p id={errorId} role="alert" className="civic-error">{error}</p>}
        <div className="report-actions"><CivicButton onClick={() => go(0)}>Back</CivicButton>
          <CivicButton type="submit" className="report-primary">Review report <Icon name="arrow-right" /></CivicButton></div>
      </form>}

      {step === 2 && <form className="report-form" onSubmit={submit}>
        <h2>Review your report</h2>
        <div className="report-review">
          {photo && <img src={photo.url} alt="Your report photo" />}
          <dl><div><dt>Location</dt><dd>{[draft.area, draft.neighborhood, city?.name].filter(Boolean).join(' · ')}{draft.point && ' · Map pin attached'}</dd></div>
            <div><dt>Category</dt><dd>{draft.category}</dd></div><div><dt>Description</dt><dd>{draft.description}</dd></div></dl>
        </div>
        <CivicInput label="Contact for private reporter verification (optional)" maxLength={200} value={draft.contact} disabled={submitting} onChange={event => change('contact', event.target.value)} />
        {error && <p role="alert" className="civic-error">{error}</p>}
        {submitting && <p role="status" className="report-message">{progress != null && progress < 100 ? `Uploading photo · ${progress}%` : 'Submitting your report…'}</p>}
        <div className="report-actions"><CivicButton disabled={submitting} onClick={() => go(1)}>Edit report</CivicButton>
          <CivicButton className="report-primary" type="submit" disabled={submitting || sessionLoading}><Icon name="check" />Submit report</CivicButton></div>
      </form>}
    </section>
  </div>;
}
