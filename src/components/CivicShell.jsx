import React, { useEffect, useId, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { CivicButton, CivicDialog, CivicInput, CivicState } from './CivicUI.jsx';
import { api } from '../lib/api.js';
import { useCivicResource } from '../lib/useCivicHome.js';

const destinations = [
  ['landing', 'home', 'Home'], ['map', 'map', 'Explore'], ['report', 'plus', 'Report'],
  ['local-community', 'users', 'Community'], ['activity', 'activity', 'Activity'],
];

const notificationLabels = {
  report_status: 'Report status changed', department_assignment: 'Department assignment',
  resolution_verified: 'Resolution verified', comment: 'New comment', reply: 'New reply',
  contractor_assignment: 'Contractor assignment', evidence_review: 'Evidence reviewed', authority_action: 'Authority update',
};

export default function CivicShell({ active, navigate, user, role, sessionLoading, workspace, onSignIn, onLogout,
  onSearch, onTrack, onPost }) {
  const [panel, setPanel] = useState('');
  const [search, setSearch] = useState('');
  const [notificationError, setNotificationError] = useState('');
  const [mobile, setMobile] = useState(() => window.innerWidth < 1024);
  const accountAnchor = useRef(null);
  const accountToggle = useRef(null);
  const notifications = useCivicResource(user ? '/notifications' : '', user?.user_id || user?.email);
  const unread = notifications.data?.unread_count;
  const citizenActive = ({ track: 'activity', community: 'local-community' })[active] || active;
  const professional = ['admin', 'contractor'].includes(active) && workspace === active;
  const choose = destination => { setPanel(''); navigate(destination); };
  useEffect(() => {
    const resize = () => setMobile(window.innerWidth < 1024);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    if (panel !== 'account' || mobile) return;
    const closeOutside = event => { if (!accountAnchor.current?.contains(event.target)) setPanel(''); };
    const closeOnEscape = event => {
      if (event.key === 'Escape') { setPanel(''); accountToggle.current?.focus(); }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [panel, mobile]);

  function submitSearch(event) {
    event.preventDefault();
    if (!search.trim()) return;
    setPanel('');
    onSearch(search.trim());
  }

  async function markRead(notification) {
    setNotificationError('');
    try {
      await api(`/notifications/${notification.notification_id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ read: true }),
      });
      notifications.retry();
    } catch {
      setNotificationError('Could not update this notification.');
    }
  }

  function navItems(mobile) {
    const items = mobile ? destinations : [...destinations.filter(([id]) => id !== 'report'), destinations[2]];
    return items.map(([id, icon, label]) =>
      <button key={id} type="button" aria-label={!mobile && id === 'report' ? 'Report issue' : label}
        aria-current={citizenActive === id ? 'page' : undefined} className={id === 'report' ? 'civic-report-nav' : ''}
        onClick={() => choose(id)}>
        <Icon name={icon} /><span>{label}</span>
      </button>);
  }

  const roleLabel = { citizen: 'Citizen', authority: 'Authority', contractor: 'Contractor', administrator: 'Administrator' }[user?.account_role];
  const workspaceLabel = { admin: role === 'administrator' ? 'Administrator workspace' : 'Authority workspace', contractor: 'Contractor workspace' }[workspace];
  const accountContent = user && <>
    <div className="civic-account-identity">
      <span className="civic-avatar" aria-hidden="true">{user.name?.trim()[0]?.toUpperCase() || <Icon name="user" />}</span>
      <div><strong>{user.name || user.email || 'UrbanFix account'}</strong>{roleLabel && <small><Icon name="badge-check" />{roleLabel}</small>}</div>
    </div>
    <div className="civic-account-actions">
      {workspace && <button onClick={() => choose(professional ? 'landing' : workspace)}>
        <Icon name={professional ? 'home' : 'building-2'} />{professional ? 'Public UrbanFix' : workspaceLabel}
      </button>}
      <button onClick={() => { setPanel(''); onLogout(); }}><Icon name="log-out" />Sign out</button>
    </div>
  </>;

  return <>
    <header className="civic-top">
      <div className={`civic-top-inner${professional ? ' civic-top-inner--workspace' : ''}`}>
        <button type="button" aria-label="UrbanFix home" className="civic-brand" onClick={() => choose('landing')}>
          <span className="civic-wordmark"><img src="/assets/urbanfix-wordmark.png" width="720" height="240" alt="" /></span>
        </button>
        {professional && <span className="operations-shell-label">{roleLabel} workspace</span>}
        {!professional && <nav className="civic-desktop-nav" aria-label="Citizen navigation">{navItems(false)}</nav>}
        <div className="civic-account-controls">
          {!professional && <form className="civic-nav-search civic-search-field" role="search" onSubmit={submitSearch}>
            <button type="submit" aria-label="Search"><Icon name="search" /></button>
            <input aria-label="Search UrbanFix" placeholder="Search UrbanFix" value={search} onChange={event => setSearch(event.target.value)} />
          </form>}
          {!professional && <CivicButton variant="icon" className="civic-mobile-search" aria-label="Search" onClick={() => setPanel('search')}><Icon name="search" /></CivicButton>}
          <CivicButton variant="icon" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
            onClick={() => { if (user) { notifications.retry(); setPanel('notifications'); } else onSignIn(); }}>
            <Icon name="bell" />{unread > 0 && <span className="civic-notification-dot" />}
          </CivicButton>
          {sessionLoading
            ? <CivicButton variant="icon" aria-label="Checking session" disabled><Icon name="user" /></CivicButton>
            : user
              ? <div className="civic-account-anchor" ref={accountAnchor}>
                <CivicButton ref={accountToggle} variant="icon" aria-label="Account menu" aria-expanded={panel === 'account'} aria-controls={!mobile ? 'account-dropdown' : undefined}
                  onClick={() => setPanel(value => value === 'account' ? '' : 'account')}>
                  <span className="civic-avatar">{user.name?.trim().charAt(0).toUpperCase() || <Icon name="user" />}</span><Icon name="chevron-down" className="civic-account-chevron" />
                </CivicButton>
                {!mobile && <div className="civic-account-dropdown" id="account-dropdown" hidden={panel !== 'account'} inert={panel !== 'account' || undefined}>{accountContent}</div>}
              </div>
              : <CivicButton className="civic-sign-in" onClick={onSignIn}><Icon name="user" /><span>Sign in</span></CivicButton>}
        </div>
      </div>
    </header>
    {!professional && <nav aria-label="Mobile navigation" className="civic-mobile-nav">{navItems(true)}</nav>}
    {panel === 'account' && mobile && user && <CivicDialog title="Your account" className="civic-account-sheet" onClose={() => setPanel('')}>{accountContent}</CivicDialog>}
    {panel === 'search' && <CivicDialog title="Search UrbanFix" onClose={() => setPanel('')}>
      <form className="participation-search" onSubmit={submitSearch}><CivicInput label="Search UrbanFix" value={search} onChange={event => setSearch(event.target.value)} />
        <CivicButton type="submit" variant="navy">Search</CivicButton></form>
    </CivicDialog>}
    {panel === 'notifications' && <CivicDialog title="Notifications" onClose={() => setPanel('')}>
      {!notifications.data?.notifications?.length
        ? <CivicState {...notifications} onRetry={notifications.retry} empty="You’re all caught up." />
        : <ul className="civic-notifications">{notifications.data.notifications.map(item => <li key={item.notification_id}>
          <strong>{notificationLabels[item.kind] || 'UrbanFix update'}</strong>
          {item.target?.complaint_id && <CivicButton onClick={() => { setPanel(''); onTrack(item.target.complaint_id); }}>{item.target.complaint_id}</CivicButton>}
          {item.target?.post_id && <CivicButton onClick={() => { setPanel(''); onPost(item.target.post_id); }}>View post</CivicButton>}
          {!item.read && <CivicButton onClick={() => markRead(item)}>Mark as read</CivicButton>}
        </li>)}</ul>}
      {notificationError && <p className="civic-error" role="alert">{notificationError}</p>}
    </CivicDialog>}
  </>;
}

export function CivicSignIn({ mode, setMode, form, setForm, submit, busy, error, onClose }) {
  const registering = mode === 'register';
  const errorId = useId();
  const update = name => event => setForm(current => ({ ...current, [name]: event.target.value }));
  return <CivicDialog title={registering ? 'Create your citizen account' : 'Sign in to UrbanFix'} onClose={onClose}>
    <form className="civic-sign-in-form" aria-busy={busy} aria-describedby={error ? errorId : undefined}
      onSubmit={event => { event.preventDefault(); submit(); }}>
      {registering && <CivicInput label="Full name" value={form.name} onChange={update('name')} required minLength={2} autoComplete="name" />}
      <CivicInput label={registering ? 'Email address' : 'Email or username'} type={registering ? 'email' : 'text'}
        value={form.email} onChange={update('email')} required autoComplete="username" />
      {registering && <CivicInput label="Phone number (optional)" value={form.phone} onChange={update('phone')} autoComplete="tel" />}
      {registering && <CivicInput label="Stripe Connect account (optional, for Youth Escrow)" value={form.payoutAccount} onChange={update('payoutAccount')} />}
      <CivicInput label="Password" type="password" value={form.password} onChange={update('password')} required
        minLength={registering ? 8 : undefined} autoComplete={registering ? 'new-password' : 'current-password'} />
      {registering && <CivicInput label="Confirm password" type="password" value={form.confirmPassword} onChange={update('confirmPassword')} required autoComplete="new-password" />}
      {error && <p id={errorId} className="civic-error" role="alert">{error}</p>}
      <CivicButton type="submit" variant="navy" disabled={busy}>{busy ? 'Please wait…' : registering ? 'Create account' : 'Sign in'}</CivicButton>
      <CivicButton onClick={() => setMode(registering ? 'login' : 'register')}>{registering ? 'Use an existing account' : 'Create a citizen account'}</CivicButton>
    </form>
  </CivicDialog>;
}
