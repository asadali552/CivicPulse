import React, { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { CivicButton, CivicInput, CivicPhoto, CivicState, StatusPill, CategoryIcon } from './CivicUI.jsx';
import { useCivicResource } from '../lib/useCivicHome.js';
import { statusLabel } from '../lib/map.js';
import { localDateTime, trackingDeadline, trackingStages, trackingTitle } from '../lib/tracking.js';

export function TrackingSearch({ query, setQuery, onFind, busy, error, onExample, compact }) {
  return <div className={compact ? 'tracking-lookup is-compact' : 'tracking-lookup'}>
    {!compact && <><h1>Track a Report</h1><p>Enter a report ID to see the latest progress and evidence.</p></>}
    <form onSubmit={event => { event.preventDefault(); onFind(query); }}>
      <CivicInput label={compact ? 'Find another report' : 'Report ID'} value={query} onChange={event => setQuery(event.target.value)}
        placeholder="CP-ABC123" autoComplete="off" spellCheck={false} />
      <CivicButton variant="navy" type="submit" disabled={busy}><Icon name="search" />{busy ? 'Finding…' : 'Track'}</CivicButton>
    </form>
    {error && <p role="alert" className="civic-error">{error}</p>}
    {onExample && <CivicButton onClick={onExample}>See public report</CivicButton>}
  </div>;
}

const approvals = [['contractor', 'Contractor sign-off'], ['government', 'Authority verification']];
const factors = {
  severity: 'Severity', safety: 'Safety', duplicate_count: 'Linked reports', affected_count: 'People affected',
  age: 'Waiting time', location_impact: 'Location impact', duplicates_and_affected: 'Community reports',
  critical_safety: 'Immediate safety', recent_recurrence: 'Recurring issue',
};

function Transparency({ report, onFind, onApprove, canApprove }) {
  const [open, setOpen] = useState(false);
  const [approving, setApproving] = useState('');
  const resource = useCivicResource(open && report.data_label !== 'Demo' ? `/track/${encodeURIComponent(report.id)}/receipt` : '',
    report.updated_at || report.status);
  const receipt = resource.data;
  const assessment = receipt?.ai_assessment;
  const priority = receipt?.priority;
  const signOff = receipt?.resolution?.approvals || report.resolution_approvals;
  const verified = report.status === 'Resolved' && Boolean(receipt?.resolution?.fully_verified ?? report.fully_verified);
  const linked = (receipt?.incident_reports || []).filter(item => item.complaint_id && item.complaint_id !== report.id);
  const breakdown = Object.entries(priority?.breakdown || {}).filter(([key, value]) => factors[key] && Number.isFinite(value));

  return <details className="tracking-disclosure" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><span><Icon name="shield-check" />Transparency &amp; Accountability</span><Icon name="chevron-down" /></summary>
    <div className="tracking-disclosure-body">
      {report.data_label === 'Demo'
        ? <p>This example shows how public tracking works.</p>
        : !receipt ? <CivicState state={resource.state} onRetry={resource.retry} empty="The public receipt is unavailable." /> : <>
          <dl className="tracking-receipt-facts">
            <div><dt>AI classification</dt><dd>{assessment?.category || 'Unavailable'}
              {Number.isFinite(assessment?.confidence) && <small>{Math.round(assessment.confidence * 100)}% confidence</small>}
            </dd></div>
            <div><dt>Priority score</dt><dd>{Number.isFinite(priority?.score) ? `${priority.score}/100` : 'Unavailable'}</dd></div>
            <div><dt>Linked reports</dt><dd>{Number.isFinite(receipt.incident_report_count) ? Math.max(0, receipt.incident_report_count - 1) : 'Unavailable'}</dd></div>
            <div><dt>Resolution approval</dt><dd>{verified ? 'Verified' : report.status === 'Rejected' ? 'Report closed' : 'Verification pending'}</dd></div>
          </dl>
          <details className="tracking-sub-disclosure">
            <summary>Why this priority?</summary>
            <p>Priority reflects severity, safety, community reports, waiting time, and location impact.</p>
            {breakdown.length > 0 && <ul>{breakdown.map(([key, value]) => <li key={key}>{factors[key]} · {value}</li>)}</ul>}
          </details>
          {linked.length > 0 && <details className="tracking-sub-disclosure">
            <summary>View linked reports</summary>
            <ul>{linked.map(item => <li key={item.complaint_id}>
              <button type="button" onClick={() => onFind(item.complaint_id)}>{item.complaint_id}</button>
              {localDateTime(item.created_at) && <small> · {localDateTime(item.created_at)}</small>}
            </li>)}</ul>
          </details>}
          <div className="tracking-verification">
            {approvals.map(([key, label]) => <div key={key}>
              <span>{label}</span><strong>{signOff?.[key] === true ? 'Recorded' : 'Pending'}</strong>
              {canApprove && report.afterImage && signOff?.[key] !== true && <CivicButton disabled={Boolean(approving)} onClick={async () => {
                setApproving(key);
                try { await onApprove(report, key); resource.retry(); }
                finally { setApproving(''); }
              }}>Record approval</CivicButton>}
            </div>)}
          </div>
          <p className="tracking-muted">AI helps classify and prioritize reports. Contractors and authorities record resolution approvals.</p>
        </>}
    </div>
  </details>;
}

function EvidencePanel({ label, source }) {
  return <figure>
    <figcaption>{label}</figcaption>
    <CivicPhoto src={source} alt={label === 'Before' ? 'Reported condition before work' : 'Condition after work'}
      fallback={<div><Icon name="image-off" /><span>{label === 'After' ? 'Completion evidence unavailable' : 'Original photo unavailable'}</span></div>} />
  </figure>;
}

export default function ReportTracking({ report, search, onShare, onAffected, onApprove, canApprove, canRate, onRate }) {
  const [now, setNow] = useState(Date.now);
  const [affected, setAffected] = useState({ submitting: false, recorded: false, message: '' });
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const deadline = trackingDeadline(report, now);
  const timeline = [...(report.timeline || [])].sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));

  async function confirmAffected() {
    setAffected({ submitting: true, recorded: false, message: '' });
    try {
      const message = await onAffected(report);
      setAffected({ submitting: false, recorded: true, message });
    } catch (error) {
      setAffected({ submitting: false, recorded: false, message: error.message });
    }
  }

  return <article className="tracking-workspace">
    <header className="tracking-heading">
      <div>
        <div className="tracking-meta"><span>{report.id}</span><StatusPill status={report.status} />{report.data_label === 'Demo' && <span>Demo report</span>}</div>
        <h1>{trackingTitle(report)}</h1>
        <p><Icon name="map-pin" />{report.location}</p>
      </div>
      {report.data_label !== 'Demo' && <CivicButton onClick={() => onShare(report)}><Icon name="external-link" />Share report</CivicButton>}
    </header>

    <section className="tracking-section tracking-progress" aria-labelledby="tracking-progress-title">
      <h2 id="tracking-progress-title">Resolution progress</h2>
      <ol className="tracking-steps">{trackingStages(report.status).map(({ label, state }, index) =>
        <li key={label} data-state={state} aria-current={state === 'current' || state === 'stopped' ? 'step' : undefined}>
          <span className="tracking-step-icon">{state === 'complete' ? <Icon name="check" /> : state === 'stopped' ? <Icon name="x" /> : index + 1}</span>
          <div><strong>{label}</strong><small>{state === 'complete' ? 'Completed' : state === 'current' ? 'Current stage' : state === 'stopped' ? 'Report rejected' : 'Pending'}</small></div>
        </li>)}</ol>
      <dl className="tracking-facts">
        <div><dt>Responsible department</dt><dd>{report.department || 'Awaiting assignment'}</dd></div>
        <div><dt>Target date</dt><dd>{localDateTime(report.sla_due_at) || 'No target date published'}
          {deadline && <span className="tracking-deadline" data-overdue={deadline === 'Overdue' || deadline === 'Resolved after target'}>{deadline}</span>}</dd></div>
      </dl>
      <details className="tracking-history">
        <summary><span><Icon name="clock" />Report history</span><Icon name="chevron-down" /></summary>
        {timeline.length ? <ol>{timeline.map((event, index) => <li key={index}>
          <strong>{statusLabel(event.step)}</strong>{localDateTime(event.at) && <time dateTime={event.at}>{localDateTime(event.at)}</time>}
          {event.note && <p>{event.note}</p>}
        </li>)}</ol> : <p className="tracking-muted">No report history has been published.</p>}
      </details>
    </section>

    <section className="tracking-section" aria-labelledby="tracking-evidence-title">
      <div className="tracking-section-head"><h2 id="tracking-evidence-title">Resolution evidence</h2>
        {report.status === 'Resolved' && report.fully_verified && <span className="tracking-verified"><Icon name="badge-check" />Verified resolution</span>}
      </div>
      <div className="tracking-evidence"><EvidencePanel label="Before" source={report.beforeImage} /><EvidencePanel label="After" source={report.afterImage} /></div>
      {report.resolution_evidence?.report_url && <a className="tracking-text-link" href={report.resolution_evidence.report_url} target="_blank" rel="noopener noreferrer">
        <Icon name="file-text" />View contractor work report <Icon name="external-link" />
      </a>}
      {report.description && <div className="tracking-description"><h3>Issue description</h3><p>{report.description}</p></div>}
      {report.category && <div className="tracking-category"><CategoryIcon category={report.category} />{report.category}</div>}
      <div className="tracking-participation">
        <div>{Number.isFinite(report.affected_count) && <p><strong>{report.affected_count}</strong> {report.affected_count === 1 ? 'person affected' : 'people affected'}</p>}
          {affected.message && <p className="tracking-muted" role="status">{affected.message}</p>}</div>
        {report.data_label !== 'Demo' && <CivicButton className="report-primary" onClick={confirmAffected} disabled={affected.submitting || affected.recorded}>
          <Icon name={affected.recorded ? 'check' : 'thumbs-up'} />{affected.recorded ? 'Confirmation recorded' : affected.submitting ? 'Sending…' : 'I’m affected too'}
        </CivicButton>}
      </div>
      {canRate && <div className="tracking-rating"><span>Rate contractor performance</span>
        <div>{[1, 2, 3, 4, 5].map(score => <CivicButton key={score} variant="icon" aria-label={`${score} ${score === 1 ? 'star' : 'stars'}`} onClick={() => onRate(report, score)}><Icon name="star" /></CivicButton>)}</div>
      </div>}
    </section>
    <Transparency report={report} onFind={search.onFind} onApprove={onApprove} canApprove={canApprove} />
    <TrackingSearch {...search} compact />
  </article>;
}
