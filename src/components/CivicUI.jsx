import React, { useEffect, useId, useRef, useState } from 'react';
import tokens from '../../design/tokens.json';
import Icon from './Icon.jsx';
import { mapCategory, statusLabel } from '../lib/map.js';

export const civicStyle = {
  ...Object.fromEntries(Object.entries(tokens.color).filter(([, value]) => typeof value === 'string')
    .map(([key, value]) => [`--civic-${key}`, value])),
  '--civic-heading': tokens.font.heading,
  '--civic-body': tokens.font.body,
  '--civic-control': `${tokens.radiusPx.control}px`,
  '--civic-card': `${tokens.radiusPx.card}px`,
  '--civic-panel': `${tokens.radiusPx.panel}px`,
  '--civic-photo': `${tokens.radiusPx.photo}px`,
  '--civic-pill': `${tokens.radiusPx.pill}px`,
  '--civic-touch': `${tokens.layoutPx.touchTarget}px`,
  '--civic-width': `${tokens.layoutPx.maxContentWidth}px`,
  '--civic-shadow': tokens.shadow.card,
  '--civic-shadow-floating': tokens.shadow.floating,
  '--civic-motion-fast': `${tokens.motionMs.fast}ms`,
  '--civic-motion-normal': `${tokens.motionMs.normal}ms`,
};

export function CivicButton({ children, variant = 'outline', className = '', ...props }) {
  return <button type="button" className={`civic-button civic-button--${variant} ${className}`}
    title={variant === 'icon' ? props['aria-label'] : undefined} {...props}>{children}</button>;
}

export function CivicInput({ label, ...props }) {
  return <label className="civic-field">{label}<input {...props} /></label>;
}

export function CivicDialog({ title, onClose, children, className = '', closeLabel = 'Close' }) {
  const ref = useRef(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const trigger = document.activeElement;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    return () => {
      dialog.close?.();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  return <dialog ref={ref} className={`civic-dialog ${className}`} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><h2 id={id}>{title}</h2><CivicButton variant="icon" aria-label={closeLabel} onClick={onClose}><Icon name="x" /></CivicButton></header>
    {children}
  </dialog>;
}

const statusGroups = {
  received: ['Submitted', 'Pending', 'Needs Review', 'Reopened - Needs Review'],
  assigned: ['Assigned', 'Contractor Offer Sent', 'Acknowledged'],
  inProgress: ['In Progress'],
  verificationPending: ['Resolution Submitted', 'Evidence Uploaded', 'Verification'],
  resolved: ['Resolved'],
  rejected: ['Rejected'],
};

export function StatusPill({ status }) {
  if (!status) return null;
  const group = Object.keys(statusGroups).find(key => statusGroups[key].includes(status));
  const colors = tokens.color.status[group];
  return <span className="civic-status" style={colors && { backgroundColor: colors.bg, color: colors.text }}>{statusLabel(status)}</span>;
}

export function CategoryIcon({ category, label = false }) {
  const { name, icon } = mapCategory(category);
  const key = { Roads: 'roads', Water: 'water', Sanitation: 'waste', Streetlights: 'lighting' }[name] || 'other';
  return <span className="civic-category"><Icon name={icon} style={{ color: tokens.color.category[key] }} />{label && (name === 'Sanitation' ? 'Waste' : name)}</span>;
}

export function CivicPhoto({ src, alt, fallback, ...props }) {
  const [failed, setFailed] = useState('');
  return src && src !== failed
    ? <img src={src} alt={alt} loading="lazy" onError={() => setFailed(src)} {...props} />
    : fallback || null;
}

export function CivicState({ state, empty, onRetry, error = 'Temporarily unavailable.' }) {
  if (state === 'loading') return <p className="civic-state civic-state--loading" role="status">Loading…</p>;
  if (state === 'error') return <div className="civic-state civic-state--error"><p role="alert">{error}</p>{onRetry && <CivicButton onClick={onRetry}>Try again</CivicButton>}</div>;
  return <p className="civic-state">{empty}</p>;
}

export function EvidencePair({ before, after }) {
  return <div className="participation-evidence">
    {[['Before', before], ['After', after]].map(([label, image]) => <figure key={label}>
      <figcaption>{label}</figcaption>
      <CivicPhoto src={image} alt={label === 'Before' ? 'Condition before repairs' : 'Condition after repairs'}
        fallback={<div><Icon name="image-off" />Evidence unavailable</div>} />
    </figure>)}
  </div>;
}
