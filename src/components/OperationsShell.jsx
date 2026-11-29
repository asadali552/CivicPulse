import React, { useState } from 'react';
import Icon from './Icon.jsx';
import { CivicButton, CivicDialog } from './CivicUI.jsx';

export default function OperationsShell({ title, subtitle, pages, view, onView, children, label }) {
  const [collapsed, setCollapsed] = useState(false);
  const [more, setMore] = useState(false);
  const primary = pages.filter(page => page.primary);
  const secondary = pages.filter(page => !page.primary);
  const select = id => { setMore(false); onView(id); };
  const button = ({id, name, mobileName, icon}, mobile) => <button key={id} type="button"
    onClick={() => select(id)} aria-current={view === id ? 'page' : undefined} title={name}>
    <Icon name={icon} /><span>{mobile && mobileName ? mobileName : name}</span>
  </button>;
  return <div className="operations-shell" data-collapsed={collapsed}>
    <aside className="operations-sidebar">
      <div className="operations-sidebar-header"><span>{label}</span><CivicButton variant="icon"
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}
        onClick={() => setCollapsed(value => !value)}><Icon name={collapsed ? 'chevron-right' : 'panel-left'} /></CivicButton></div>
      <nav aria-label={`${label} navigation`}>
        {primary.map(page => button(page))}
        {secondary.length > 0 && <div className="operations-secondary">
          <span>Management</span>{secondary.map(page => button(page))}
        </div>}
      </nav>
    </aside>
    <div className="operations-body">
      <header className="operations-header"><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</header>
      {children}
    </div>
    <nav className="operations-mobile-nav" aria-label={`${label} mobile navigation`} style={{'--operations-destinations':primary.length+(secondary.length ? 1 : 0)}}>
      {primary.map(page => button(page, true))}
      {secondary.length > 0 && <button type="button" aria-expanded={more} aria-current={secondary.some(page=>page.id===view) ? 'page' : undefined}
        onClick={() => setMore(true)}><Icon name="ellipsis" /><span>More</span></button>}
    </nav>
    {more && <CivicDialog title="More workspace tools" className="operations-more" onClose={() => setMore(false)}>
      <div className="operations-more-list">{secondary.map(page => button(page))}</div>
    </CivicDialog>}
  </div>;
}
