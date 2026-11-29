import React, { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import OperationsShell from './OperationsShell.jsx';
import { CivicButton, CivicDialog, CivicInput, CivicPhoto, CivicState } from './CivicUI.jsx';
import { localDateTime, trackingTitle } from '../lib/tracking.js';

const pages = [
  {id:'overview', name:'Overview', icon:'home', primary:true},
  {id:'assignments', name:'Assignments', icon:'clipboard-check', primary:true},
  {id:'progress', name:'Work progress', mobileName:'Progress', icon:'hammer', primary:true},
  {id:'evidence', name:'Evidence', icon:'camera', primary:true},
  {id:'payments', name:'Payments', icon:'hand-coins'},
];
const openStatuses = ['Sent', 'Accepted', 'In Progress', 'Proof Submitted'];
const currency = new Intl.NumberFormat('en-PK',{style:'currency',currency:'PKR',maximumFractionDigits:0});
const taskTitle = job => trackingTitle({title:job.issue_title, category:job.work_type});

function ObjectPreview({ file }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return <img src={url || undefined} alt="Completion photo preview" />;
}

function WorkOrder({ job, run, onClose }) {
  const [proof, setProof] = useState({image:null,report_url:'',note:'',public_access_confirmed:false});
  const [progress, setProgress] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const choose = event => {
    const image=event.target.files?.[0];
    if (image) setProof(current => ({...current,image}));
    event.target.value='';
  };
  async function action(status) {
    if (busy) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await run(job,status,proof,setProgress);
      setNotice(status==='Proof Submitted' ? 'Evidence submitted for verification.' : 'Work order updated.');
    } catch (failure) { setError(failure.message); }
    finally { setProgress(null); setBusy(false); }
  }

  return <CivicDialog className="operations-case" title={taskTitle(job)} closeLabel="Close work order" onClose={() => { if(!busy) onClose(); }}>
    <div className="operations-case-meta"><span>{job.offer_id} · {job.complaint_id}</span><span className="operations-tag">{job.status}</span></div>
    <div className="operations-case-photo"><CivicPhoto src={job.original_image_url} alt="Original complaint evidence" fallback={<p>Original photo unavailable</p>} /></div>
    <dl className="operations-facts">
      <div><dt>Location</dt><dd>{job.work_location_area || 'Location pending'}</dd></div>
      <div><dt>Priority</dt><dd>{[job.issue_severity, Number.isFinite(job.issue_priority) ? job.issue_priority : null].filter(v=>v!=null).join(' · ') || 'Unspecified'}</dd></div>
      <div><dt>Report target</dt><dd>{localDateTime(job.report_sla_due_at) || 'No recorded deadline'}</dd></div>
      <div><dt>Work order SLA</dt><dd>{job.sla_hours ? `${job.sla_hours} hours` : 'Unspecified'}</dd></div>
      <div><dt>Budget cap</dt><dd>{Number.isFinite(job.budget_cap) ? currency.format(job.budget_cap) : 'Unspecified'}</dd></div>
    </dl>
    {Number.isFinite(job.work_latitude) && Number.isFinite(job.work_longitude) && <a className="participation-link"
      href={`https://www.openstreetmap.org/?mlat=${job.work_latitude}&mlon=${job.work_longitude}#map=17/${job.work_latitude}/${job.work_longitude}`}
      target="_blank" rel="noreferrer"><Icon name="map-pin" />Open work location</a>}
    {job.work_description && <p className="operations-description">{job.work_description}</p>}
    {job.proof_required && <details className="operations-disclosure"><summary>Work and evidence requirements</summary><p>{job.proof_required}</p></details>}
    {job.note && <div className="operations-note"><strong>{job.status==='In Progress' ? 'Latest work update' : 'Work order note'}</strong><p>{job.note}</p></div>}
    {job.status==='Sent' && <div className="operations-actions">
      <CivicButton disabled={busy} onClick={()=>action('Rejected')}>Decline order</CivicButton>
      <CivicButton disabled={busy} className="report-primary" onClick={()=>action('Accepted')}>Accept order</CivicButton>
    </div>}
    {job.status==='Accepted' && <CivicButton disabled={busy} className="report-primary" onClick={()=>action('In Progress')}>Start work</CivicButton>}
    {job.status==='In Progress' && <form className="operations-form operations-evidence-form" onSubmit={event=>{event.preventDefault(); void action('Proof Submitted');}}>
      <h3>Completion evidence</h3>
      {proof.image && <div className="operations-preview">
        <ObjectPreview file={proof.image} />
        <CivicButton onClick={()=>setProof({...proof,image:null})} disabled={busy}>Remove photo</CivicButton>
      </div>}
      <div className="operations-photo-actions">
        <label><Icon name="camera" />Take photo<input aria-label="Take completion photo" type="file" accept="image/jpeg,image/png,image/webp,image/gif" capture="environment" disabled={busy} onChange={choose} /></label>
        <label><Icon name="upload-cloud" />Upload photo<input aria-label="Upload completion photo" type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={busy} onChange={choose} /></label>
      </div>
      <CivicInput label="Public Google Drive report link" type="url" required maxLength={2048} value={proof.report_url} disabled={busy} onChange={event=>setProof({...proof,report_url:event.target.value})} />
      <label className="civic-field">Completion notes<textarea rows={3} minLength={3} maxLength={1000} required value={proof.note} disabled={busy} onChange={event=>setProof({...proof,note:event.target.value})} /></label>
      <label className="operations-checkbox"><input type="checkbox" required disabled={busy} checked={proof.public_access_confirmed}
        onChange={event=>setProof({...proof,public_access_confirmed:event.target.checked})} /> Anyone with the Drive link can view the report.</label>
      {busy && <p role="status">{progress!=null&&progress<100 ? `Uploading photo · ${progress}%` : 'Submitting evidence…'}</p>}
      <CivicButton type="submit" className="report-primary" disabled={busy}>Submit completed work for review</CivicButton>
    </form>}
    {job.status==='Proof Submitted' && <p className="operations-note">Evidence is awaiting authorized verification.</p>}
    {job.status==='Approved' && <p className="operations-note">Final review approved.</p>}
    {['Proof Submitted','Approved'].includes(job.status) && job.after_image_url &&
      <div className="operations-case-photo"><CivicPhoto src={job.after_image_url} alt="Submitted completion evidence" /></div>}
    {error && <p className="civic-error" role="alert">{error}</p>}
    {notice && <p className="operations-note" role="status">{notice}</p>}
  </CivicDialog>;
}

export default function ContractorWorkspace({ jobs, profile, hasMore, state, onRetry, run }) {
  const [view,setView] = useState('overview');
  const [selected,setSelected] = useState('');
  const job = jobs.find(item=>item.offer_id===selected);
  const active=jobs.filter(item=>openStatuses.includes(item.status));
  const upcoming=active.filter(item=>Date.parse(item.report_sla_due_at)>=Date.now())
    .sort((a,b)=>Date.parse(a.report_sla_due_at)-Date.parse(b.report_sla_due_at)).slice(0,3);
  const manageable = view==='progress' ? jobs.filter(item=>['Accepted','In Progress'].includes(item.status))
    : view==='evidence' ? jobs.filter(item=>['In Progress','Proof Submitted','Approved'].includes(item.status))
      : view==='overview' ? active : jobs;
  const metrics=[
    ['New offers', 'clipboard-check', jobs.filter(item=>item.status==='Sent').length, 'assignments'],
    ['Work in progress', 'hammer', jobs.filter(item=>item.status==='In Progress').length, 'progress'],
    ['Awaiting verification', 'camera', jobs.filter(item=>item.status==='Proof Submitted').length, 'evidence'],
    ['Completed', 'circle-check', jobs.filter(item=>item.status==='Approved').length, 'evidence'],
  ];
  return <OperationsShell label="Contractor" view={view} onView={setView}
    title={view==='overview' ? profile?.name || 'Contractor workspace' : pages.find(page=>page.id===view).name}
    subtitle={view==='overview' ? 'Track assignments and submit completion evidence.' : undefined} pages={pages}>
    {state!=='ready' ? <CivicState state={state} onRetry={onRetry} /> : <>
      {view==='overview' && <div className="operations-metrics">{metrics.map(([label,icon,value,destination]) =>
        <button type="button" key={label} onClick={()=>setView(destination)}><Icon name={icon} /><strong>{value}</strong><span>{label}</span></button>)}</div>}
      {hasMore && <p className="operations-note">Counts and orders reflect the latest available assignments.</p>}
      {view==='payments' ? <section className="operations-panel"><h2>Work order payments</h2>
        {jobs.filter(item=>item.payment_status).map(item=><div className="operations-payment" key={item.offer_id}>
          <div><strong>{taskTitle(item)}</strong><small>{item.offer_id} · {item.payment_provider==='demo' ? 'Demo ledger' : item.payment_status}</small></div>
          <strong>{Number.isFinite(item.payment_amount) ? currency.format(item.payment_amount) : item.payment_status}</strong>
          <span className="operations-tag">{item.payment_status}</span>
        </div>)}
        {!jobs.some(item=>item.payment_status) && <CivicState empty="No payments have been recorded for your work orders." />}
      </section> : <div className={view==='overview' && upcoming.length ? 'operations-overview-grid' : undefined}>
        <section className="operations-panel"><h2>{view==='overview' ? 'Active assignments' : 'Work orders'}</h2>
        {manageable.length ? <div className="operations-task-list">{manageable.map(item=><button key={item.offer_id}
          type="button" className="operations-task" onClick={()=>setSelected(item.offer_id)}>
          <span className="operations-thumbnail"><CivicPhoto src={item.original_image_url} alt="" fallback={<Icon name="image-off" />} /></span>
          <span className="operations-task-copy"><strong>{taskTitle(item)}</strong>
            <small>{[item.work_location_area,item.issue_severity,localDateTime(item.report_sla_due_at)].filter(Boolean).join(' · ')}</small></span>
          <span className="operations-tag">{item.status}</span>
          <span className="operations-task-action">{({Sent:'Review offer', Accepted:'Start work', 'In Progress':'Add evidence'})[item.status] || 'View details'} <Icon name="chevron-right" /></span>
        </button>)}</div> : <CivicState empty="No work orders in this view." />}
        </section>
        {view==='overview' && upcoming.length>0 && <section className="operations-panel">
          <h2>Upcoming report deadlines</h2>
          <ol className="operations-timeline">{upcoming.map(item=><li key={item.offer_id}>
            <strong>{taskTitle(item)}</strong><small>{localDateTime(item.report_sla_due_at)}</small>
          </li>)}</ol>
        </section>}
      </div>}
    </>}
    {job && <WorkOrder key={job.offer_id} job={job} run={run} onClose={()=>setSelected('')} />}
  </OperationsShell>;
}
