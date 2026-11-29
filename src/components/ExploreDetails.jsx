import React, { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { CategoryIcon, CivicButton, CivicPhoto, StatusPill } from './CivicUI.jsx';
import { api } from '../lib/api.js';
import { reportDate, statusLabel } from '../lib/map.js';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function issueDate(report) {
  const value = Date.parse(reportDate(report));
  return Number.isFinite(value) ? dateFormat.format(value) : '';
}

export const issueArea = report => report.neighborhood?.replace(/\b\p{Ll}/gu, letter => letter.toLocaleUpperCase()) || report.location?.split(',')[0] || '';
export const confirmations = report => Number.isFinite(report.affected_count) ? Math.max(0, report.affected_count - 1) : null;

async function hasPreference(section, id, signal) {
  let page = 1;
  let more;
  do {
    const result = await api(`/activity/me?section=${section}&limit=100&page=${page}`, { signal });
    if ((result.items || []).some(report => report.complaint_id === id)) return true;
    more = result.has_more;
    page += 1;
  } while (more && !signal.aborted);
  return false;
}

export default function ExploreDetails({ report, onClose, onTrack, onSignIn, onShare, onUpdate, user, role }) {
  const id = report.id;
  const canSetPreferences = (role === 'citizen') || (!user && !role);
  const [preferences, setPreferences] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState('');
  const closeButton = useRef(null);
  const account = user?.user_id || user?.email || '';
  const intent = useRef('');
  const [reload, setReload] = useState(0);
  const [preferenceFailed, setPreferenceFailed] = useState(false);

  useEffect(() => {
    closeButton.current?.focus({ preventScroll: true });
    const close = event => { if (event.key === 'Escape' && !document.querySelector('dialog[open]')) onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  async function savePreferences(current, action) {
    const next = { ...current, [action]: !current[action] };
    setBusy(action);
    setFeedback('');
    try {
      const result = await api(`/activity/reports/${encodeURIComponent(id)}/preferences`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next),
      });
      setPreferences({ account, data: result });
      setFeedback(action === 'saved' ? (result.saved ? 'Issue saved.' : 'Issue removed from saved reports.')
        : (result.followed ? 'Following updates.' : 'Updates unfollowed.'));
    } catch (error) {
      if (error.status === 401) onSignIn();
      setFeedback(error.message);
    } finally { setBusy(''); }
  }

  useEffect(() => {
    if (!account || role !== 'citizen') return;
    const controller = new AbortController();
    setPreferenceFailed(false);
    Promise.all(['followed', 'saved'].map(key => hasPreference(key, id, controller.signal))).then(([followed, saved]) => {
      if (controller.signal.aborted) return;
      const data = { followed, saved };
      setPreferences({ account, data });
      const action = intent.current;
      intent.current = '';
      if (action && !data[action]) void savePreferences(data, action);
    }).catch(() => {
      if (!controller.signal.aborted) setPreferenceFailed(true);
    });
    return () => controller.abort();
  }, [id, account, role, reload, user]);

  const current = preferences?.account === account ? preferences.data : null;
  const changePreference = action => {
    if (!user) {
      intent.current = action;
      onSignIn();
    } else if (current) void savePreferences(current, action);
  };

  async function confirm() {
    setBusy('confirm');
    setFeedback('');
    try {
      const result = await api(`/complaints/${encodeURIComponent(id)}/affected-too`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      if (result.complaint) onUpdate(result.complaint);
      setFeedback(result.message || 'Confirmation recorded.');
    } catch (error) { setFeedback(error.message); }
    finally { setBusy(''); }
  }

  const reported = issueDate(report);
  const count = confirmations(report);
  return <section className="explore-details" aria-label="Selected report">
    <header className="explore-detail-photo">
      <CivicPhoto src={report.beforeImage} alt="Reported issue" fallback={<CategoryIcon category={report.category} />} />
      <button ref={closeButton} type="button" className="civic-button" aria-label="Close report details" onClick={onClose}><Icon name="x" /></button>
    </header>
    <div className="explore-detail-body">
      <div className="explore-detail-title"><CategoryIcon category={report.category} /><h2>{report.title || id}</h2><StatusPill status={report.status} /></div>
      <ul className="explore-detail-facts">
        <li><Icon name="map-pin" />{issueArea(report)}</li>
        <li><Icon name="file-text" />{id}</li>
        {report.category && <li><CategoryIcon category={report.category} />{report.category}</li>}
        {reported && <li><Icon name="clock" />Reported {reported}</li>}
        {count != null && <li><Icon name="users" />{count} {count === 1 ? 'confirmation' : 'confirmations'}</li>}
        {report.department && <li><Icon name="landmark" />{report.department}</li>}
        {Number.isFinite(Date.parse(report.sla_due_at)) && <li><Icon name="clock" />Target date · {dateFormat.format(new Date(report.sla_due_at))}</li>}
      </ul>
      {report.description && <p>{report.description}</p>}
      {report.timeline?.length > 0 && <section className="explore-timeline"><h3>Progress</h3><ol>{report.timeline.map((event, index) =>
        <li key={index} aria-current={index === report.timeline.length - 1 ? 'step' : undefined}><Icon name="circle-check" />
          <div><strong>{statusLabel(event.step)}</strong>{event.time && <small>{event.time}</small>}</div></li>
      )}</ol></section>}
      {(report.afterImage || report.fully_verified) && <section className="explore-timeline">
        <h3>{report.fully_verified && report.status === 'Resolved' ? 'Verified resolution' : 'Resolution evidence'}</h3>
        {report.afterImage && <div className="explore-evidence">{[['Before', report.beforeImage], ['After', report.afterImage]].map(([label, src]) =>
          src && <figure key={label}><CivicPhoto src={src} alt={`${label} the repair`} /><figcaption>{label}</figcaption></figure>
        )}</div>}
      </section>}
    </div>
    <footer className="explore-detail-actions">
      {feedback && <p role="status">{feedback}</p>}
      {preferenceFailed && <p role="status">Could not load your preferences. <button type="button" onClick={() => setReload(value => value + 1)}>Retry</button></p>}
      <div>
        {canSetPreferences && <CivicButton className="report-primary" disabled={Boolean(busy) || Boolean(user && !current)} aria-pressed={Boolean(current?.followed)} onClick={() => changePreference('followed')}>
          <Icon name="bell" />{current?.followed ? 'Following' : 'Follow updates'}
        </CivicButton>}
        <CivicButton aria-label="Share public report" onClick={() => onShare?.(report)}><Icon name="external-link" /></CivicButton>
        {canSetPreferences && <CivicButton aria-label={current?.saved ? 'Remove saved issue' : 'Save issue'} disabled={Boolean(busy) || Boolean(user && !current)} aria-pressed={Boolean(current?.saved)} onClick={() => changePreference('saved')}><Icon name="bookmark" /></CivicButton>}
      </div>
      <div><CivicButton onClick={() => onTrack(report)}>Track this report</CivicButton>
        <CivicButton disabled={Boolean(busy)} onClick={confirm}>Confirm issue</CivicButton></div>
    </footer>
  </section>;
}
