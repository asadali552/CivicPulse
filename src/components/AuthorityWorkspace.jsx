import React, { useState } from 'react';
import Icon from './Icon.jsx';
import { CivicButton, CivicDialog, CivicInput, CivicPhoto, CivicState, StatusPill, EvidencePair } from './CivicUI.jsx';
import { api } from '../lib/api.js';
import { jsonRequest } from '../lib/civicParticipation.js';
import { useCivicResource } from '../lib/useCivicHome.js';
import { localDateTime, trackingTitle } from '../lib/tracking.js';
import { statusLabel } from '../lib/map.js';

export const needsReview = report => report.needs_review || ['Needs Review','Reopened - Needs Review'].includes(report.status);
export const needsProof = report => ['Evidence Uploaded','Resolution Submitted','Verification'].includes(report.status);
export const verifiedReport = report => report.status==='Resolved' && report.fully_verified && report.resolution_approvals?.contractor && report.resolution_approvals?.government;
export const activeReport = report => !['Resolved','Rejected'].includes(report.status);
export const overdueReport = report => activeReport(report) && (Number.isFinite(Date.parse(report.sla_due_at)) ? Date.parse(report.sla_due_at)<Date.now() : Boolean(report.sla_status?.startsWith('Overdue')));

export function OperationsFilters({ filters, search, onSearch, onChange, reset, categories, open }) {
  return <details className="operations-panel operations-disclosure" open={open}>
    <summary>Find and filter cases</summary>
    <div className="operations-filters">
      <CivicInput label="Search incidents" type="search" placeholder="ID, issue or area" value={search} onChange={event=>onSearch(event.target.value)} />
      {[
        ['state','Work state',[['all','All statuses'],['unresolved','Active cases'],['needs_action','Needs action'],['assigned','Assigned'],['overdue','SLA overdue'],['resolved','Resolved'],['verified','Verified resolutions']]],
        ['days','Reported within',[['all','Any age'],['1','Last 24 hours'],['7','Last 7 days'],['15','Last 15 days'],['30','Last 30 days']]],
        ['category','Category',[['all','All categories'],...categories.map(name=>[name,name])]],
        ['severity','Severity',[['all','All severities'],...['Critical','High','Medium','Low'].map(name=>[name,name])]],
        ['sort','Sort by',[['priority','Highest priority'],['newest','Newest first'],['oldest','Oldest first']]],
      ].map(([key,label,options])=><label className="civic-field" key={key}>{label}<select aria-label={label} value={filters[key]}
        onChange={event=>onChange({...filters,[key]:event.target.value})}>
        {options.map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></label>)}
    </div>
    <CivicButton onClick={reset}>Reset filters</CivicButton>
  </details>;
}

export function OperationsQueue({ rows, heading, onInspect, compact=false }) {
  return <section className="operations-panel">
    <div className="operations-section-title"><h2>{heading}</h2><small>{rows.length} shown</small></div>
    {rows.length ? <div className="operations-queue" aria-label={heading}>
      {!compact && <div className="operations-queue-labels" aria-hidden="true"><span>Case</span><span>Priority / status</span><span>Responsibility / deadline</span></div>}
      {rows.map(report=><button type="button" className="operations-queue-row" key={report.id} onClick={()=>onInspect(report)}>
        <span className="operations-queue-issue"><span className="operations-thumbnail">
          <CivicPhoto src={report.beforeImage} alt="" fallback={<Icon name="image-off" />} /></span>
          <span><strong>{trackingTitle(report)}</strong><small>{[report.id,report.category,report.location].filter(Boolean).join(' · ')}</small></span>
        </span>
        <span className="operations-queue-state"><StatusPill status={report.status} /><small>{[report.severity,report.priority_score!=null ? `Priority ${report.priority_score}` : null].filter(Boolean).join(' · ')}</small></span>
        {!compact && <span className="operations-queue-owner"><strong>{report.assigned_contractor_name || report.department || 'Unassigned'}</strong>
          <small data-overdue={overdueReport(report)}>{localDateTime(report.sla_due_at) || 'No target date'}</small></span>}
        <Icon name="chevron-right" />
      </button>)}
    </div> : <CivicState empty="No cases match this view." />}
  </section>;
}

export function AuthoritySummary({ reports, overview, insight, onMetric, onInspect, children }) {
  const active=reports.filter(activeReport);
  const totals=overview?.metrics || {};
  const departmentRows=Object.entries(overview?.departments || {})
    .sort((a,b)=>b[1].active-a[1].active || a[0].localeCompare(b[0]));
  const metrics=[
    ['Active cases',totals.active,'inbox','unresolved'],
    ['Human review',totals.review,'user-check','review'],
    ['SLA overdue',totals.overdue,'clock','overdue'],
    ['Proof verification',totals.proofs,'camera','proofs'],
    ['Verified resolutions',totals.verified,'badge-check','verified'],
    ['Resolution rate',totals.total ? `${Math.round(100*totals.resolved/totals.total)}%` : '—','trend','resolved'],
  ];
  const recent=reports.filter(row=>row.timeline.length).map(row=>({row,event:row.timeline.at(-1)}))
    .sort((a,b)=>(Date.parse(b.event.at)||0)-(Date.parse(a.event.at)||0)).slice(0,4);
  return <>
    <div className="operations-metrics">{metrics.map(([label,value,icon,destination])=>
      <button type="button" key={label} onClick={()=>onMetric(destination)}><Icon name={icon} /><strong>{value ?? '—'}</strong><span>{label}</span></button>)}</div>
    <div className="operations-overview-grid">{children}
      <section className="operations-panel"><h2>Department performance</h2>
        {!!departmentRows.length ? <table className="operations-department"><thead><tr><th>Department</th><th>Active</th><th>Verified</th></tr></thead>
          <tbody>{departmentRows.slice(0,8).map(([name,counts])=><tr key={name}><th scope="row">{name}</th><td>{counts.active}</td><td>{counts.verified}</td></tr>)}</tbody></table>
          : <CivicState empty="No departments in this scope." />}
      </section>
    </div>
    {insight && <details className="operations-panel operations-disclosure"><summary>Operational insight</summary><p>{insight}</p></details>}
    <OperationsQueue compact rows={active.slice(0,6)} heading="Priority cases" onInspect={onInspect} />
    <section className="operations-panel"><h2>Recent case activity</h2>
      {recent.length ? <ol className="operations-timeline">{recent.map(({row,event})=><li key={row.id}>
        <strong>{statusLabel(event.step)}</strong><span>{row.id} · {trackingTitle(row)}</span><small>{localDateTime(event.at)}</small>
      </li>)}</ol> : <CivicState empty="No case activity recorded." />}
    </section>
  </>;
}

function CaseActions({ detail, report, role, change, nextStatus, onReview, proofFirst }) {
  const [candidate,setCandidate]=useState('');
  const [budget,setBudget]=useState('');
  const [hours,setHours]=useState('24');
  const [confirmation,setConfirmation]=useState(null);
  const [note,setNote]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const offers=detail.offers || [];
  const matches=detail.contractor_matches || [];
  const available=matches.some(row=>row.contractor_id===candidate) ? candidate : matches[0]?.contractor_id || '';
  const terminal=['Resolved','Rejected'].includes(report.status);
  const mayDispatch=!terminal && !needsReview(report) && ['Submitted','Assigned','Acknowledged'].includes(report.status)
    && !report.resolution_evidence && !offers.some(offer=>['Sent','Accepted','In Progress','Proof Submitted','Approved'].includes(offer.status));
  async function run(path,data,method='POST') {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await change(path,data,method); setConfirmation(null); setNote(''); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  const confirm = (title,path,data,method,required=false) => {
    setError(''); setNote(''); setConfirmation({title,path,data,method,required});
  };
  const approvalPath=`/complaints/${encodeURIComponent(report.id)}/resolution-approval`;
  return <>
    <section className="operations-case-work">
      <h3>{proofFirst ? 'Verification decisions' : 'Work coordination'}</h3>
      <div className="operations-actions">
        {needsReview(report) && !terminal && <CivicButton className="report-primary" onClick={()=>onReview(report)}>Review AI classification</CivicButton>}
        {nextStatus && !terminal && !needsReview(report) && <CivicButton disabled={busy}
          onClick={()=>confirm(`Move case to ${nextStatus}`,`/complaints/${report.id}/status`,{status:nextStatus},'PATCH')}>{nextStatus==='Assigned'?'Assign departmental responsibility':`Mark ${nextStatus.toLowerCase()}`}</CivicButton>}
        {report.afterImage && !report.resolution_approvals?.government && report.status!=='Rejected' && <CivicButton disabled={busy}
          onClick={()=>confirm('Record government verification',approvalPath,{stakeholder:'government',approved:true},'POST',true)}>Record government verification</CivicButton>}
      </div>
      {mayDispatch && (matches.length ? <form className="operations-form operations-dispatch" onSubmit={event=>{
        event.preventDefault();
        void run('/offers',{complaint_id:report.id,contractor_id:available,work_type:report.category,budget_cap:Number(budget),sla_hours:Number(hours),
          proof_required:'Completion photo, public Drive report and completion notes.'});
      }}>
        <label className="civic-field">Matched contractor<select aria-label="Matched contractor" value={available} onChange={event=>setCandidate(event.target.value)}>
          {matches.map(row=><option key={row.contractor_id} value={row.contractor_id}>{row.name}{Number.isFinite(row.match_score) && ` · ${row.match_score}% match`}</option>)}</select></label>
        <CivicInput label="Budget cap (PKR)" type="number" min="0" max="100000000" required value={budget} onChange={event=>setBudget(event.target.value)} />
        <CivicInput label="SLA hours" type="number" min="1" max="720" required value={hours} onChange={event=>setHours(event.target.value)} />
        <CivicButton type="submit" className="report-primary" disabled={busy}>Dispatch work order</CivicButton>
      </form> : <p className="operations-muted">No verified, available matching contractors.</p>)}
      {offers.map(offer=><article key={offer.offer_id} className="operations-order">
        <header><div><strong>{offer.contractor_name}</strong><small>{offer.offer_id}</small></div><span className="operations-tag">{offer.status}</span></header>
        {offer.note && <p>{offer.note}</p>}
        {offer.status==='Proof Submitted' && <div className="operations-actions">
          <CivicButton onClick={()=>confirm('Request rework',`/offers/${offer.offer_id}/status`,{status:'In Progress'},'PATCH',true)}>Request rework</CivicButton>
          {role==='administrator' && <CivicButton className="report-primary"
            onClick={()=>confirm('Approve work and release payment',`/offers/${offer.offer_id}/status`,{status:'Approved'},'PATCH',true)}>Approve and release payment</CivicButton>}
        </div>}
        {['Sent','Accepted'].includes(offer.status) && <CivicButton onClick={()=>confirm(offer.status==='Sent'?'Accept work order':'Start assigned work',
          `/offers/${offer.offer_id}/status`,{status:offer.status==='Sent'?'Accepted':'In Progress'},'PATCH')}>
          {offer.status==='Sent'?'Accept work order':'Start assigned work'}
        </CivicButton>}
        {offer.payment_status && <small>{offer.payment_provider==='demo' ? 'Demo ledger · ' : ''}{offer.payment_status}</small>}
      </article>)}
      {!confirmation && error && <p className="civic-error" role="alert">{error}</p>}
    </section>
    {confirmation && <CivicDialog title={confirmation.title} onClose={()=>{if(!busy){setConfirmation(null);setError('');}}}>
      <form className="operations-form" onSubmit={event=>{event.preventDefault(); void run(confirmation.path,{...confirmation.data,note},confirmation.method);}}>
        {confirmation.data.status==='Approved' && <p>This records final approval and authorizes the existing payment workflow.</p>}
        <label className="civic-field">Decision note<textarea value={note} minLength={3} maxLength={500} required={confirmation.required} onChange={event=>setNote(event.target.value)} /></label>
        {error && <p className="civic-error" role="alert">{error}</p>}
        <CivicButton type="submit" className="report-primary" disabled={busy}>{busy?'Saving…':'Confirm decision'}</CivicButton>
      </form>
    </CivicDialog>}
  </>;
}

export function CaseWorkspace({ id, onClose, normalize, nextStatus, onReview, onRefresh, revision, role, proofFirst }) {
  const detail=useCivicResource(`/operations/incidents/${encodeURIComponent(id)}`,revision);
  const [auditOpen,setAuditOpen]=useState(false);
  const audit=useCivicResource(auditOpen ? `/operations/audit/complaint/${encodeURIComponent(id)}` : '',revision);
  const report=detail.data && normalize(detail.data.complaint);
  const fields=report && [
    ['Category',report.category], ['Department',report.department], ['Contractor',report.assigned_contractor_name],
    ['Severity',report.severity], ['Priority',report.priority_score], ['Target date',localDateTime(report.sla_due_at)],
    ['People affected',report.affected_count], ['Linked reports',Math.max(0,(report.duplicates||1)-1)],
  ];
  async function change(path,payload,method) {
    await api(path,jsonRequest(method,payload));
    onRefresh();
  }
  return <CivicDialog className="operations-case" title={report ? trackingTitle(report) : 'Case workspace'} closeLabel="Close case workspace" onClose={onClose}>
    {report ? <>
      <div className="operations-case-meta"><span>{report.id} · {report.location}</span><StatusPill status={report.status} /></div>
      {(proofFirst || report.afterImage) ? <EvidencePair before={report.beforeImage} after={report.afterImage} /> :
        <div className="operations-case-photo"><CivicPhoto src={report.beforeImage} alt="Original complaint evidence" fallback={<p>Original photo unavailable</p>} /></div>}
      {report.resolution_evidence?.completion_note && <div className="operations-note"><strong>Completion notes</strong><p>{report.resolution_evidence.completion_note}</p></div>}
      {report.resolution_evidence?.report_url && <a className="participation-link" href={report.resolution_evidence.report_url} target="_blank" rel="noreferrer">Open completion report <Icon name="external-link" /></a>}
      <dl className="operations-facts">{fields.filter(([,value])=>value!=null && value!=='').map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {detail.data.recommended_action && <p className="operations-note">{detail.data.recommended_action}</p>}
      <CaseActions detail={detail.data} report={report} role={role} change={change} onReview={onReview} nextStatus={nextStatus(report)} proofFirst={proofFirst} />
      <details className="operations-disclosure" open={needsReview(report) || undefined}>
        <summary>Complaint and AI assessment</summary>
        <p>{report.description}</p>
        {report.ai_category && <p><strong>AI recommendation</strong> {report.ai_category}{report.ai_severity && ` · ${report.ai_severity}`}</p>}
        {report.confidence && <p>{report.confidence}</p>}
        {report.ai_reasoning && <p>{report.ai_reasoning}</p>}
        {report.final_decision && <p><strong>Human decision</strong> {[report.final_decision.category,report.final_decision.severity,report.final_decision.department].filter(Boolean).join(' · ')}</p>}
        {detail.data.risk_signals?.length>0 && <p>{detail.data.risk_signals.join(' · ')}</p>}
        {Object.entries(report.priority_breakdown || {}).map(([name,value])=>
          <small className="operations-factor" key={name}>{name.replaceAll('_',' ')} · {String(value)}</small>)}
        {detail.data.linked_reports?.length>0 && <ol className="operations-timeline">{detail.data.linked_reports.map(row=><li key={row.complaint_id}>
          {row.complaint_id} · {statusLabel(row.status)} <small>{localDateTime(row.created_at)}</small></li>)}</ol>}
      </details>
      <details className="operations-disclosure" onToggle={event=>{if(event.currentTarget.open)setAuditOpen(true);}}>
        <summary>Case history and accountability</summary>
        <p>Contractor sign-off · {report.resolution_approvals?.contractor ? 'Recorded' : 'Pending'}</p>
        <p>Government verification · {report.resolution_approvals?.government ? 'Recorded' : 'Pending'}</p>
        <ol className="operations-timeline">{report.timeline.map((event,index)=><li key={index}>
          <strong>{statusLabel(event.step)}</strong><small>{localDateTime(event.at)}</small>{event.note && <span>{event.note}</span>}
        </li>)}</ol>
        {auditOpen && (audit.data?.events?.length ? <ol className="operations-timeline">{audit.data.events.map(event=><li key={event.event_id}><strong>{event.action.replaceAll('_',' ')}</strong><small>{localDateTime(event.created_at)}</small></li>)}</ol>
          : <CivicState state={audit.state} onRetry={audit.retry} empty="No audit events recorded." />)}
        <a className="participation-link" href={`/?report=${encodeURIComponent(report.id)}`} target="_blank" rel="noreferrer">Public accountability receipt <Icon name="external-link" /></a>
      </details>
    </> : <CivicState state={detail.state} onRetry={detail.retry} />}
  </CivicDialog>;
}
