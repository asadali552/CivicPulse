import React, {useState} from 'react';
import Icon from './Icon.jsx';
import {CivicButton,CivicDialog,CivicInput,CivicPhoto,CivicState} from './CivicUI.jsx';
import {api} from '../lib/api.js';
import {jsonRequest} from '../lib/civicParticipation.js';
import {localDateTime} from '../lib/tracking.js';

export function ContractorDirectory({ contractors, administrator, onApprove, offers }) {
  const profiles=new Map(contractors.map(row=>[row.contractor_id,row]));
  for (const order of offers.data?.offers || []) {
    if(!profiles.has(order.contractor_id)) profiles.set(order.contractor_id,{contractor_id:order.contractor_id,name:order.contractor_name});
  }
  return <section className="operations-panel">
    <h2>{administrator?'Contractor directory':'Contractors in this jurisdiction'}</h2>
    {offers.state!=='ready' && <CivicState state={offers.state} onRetry={offers.retry} />}
    {offers.data?.has_more && <p className="operations-muted">Work counts describe the latest available assignments.</p>}
    {[...profiles.values()].map(row=>{
      const orders=(offers.data?.offers||[]).filter(order=>order.contractor_id===row.contractor_id);
      return <article className="operations-order" key={row.contractor_id}>
        <header><div><strong>{row.name || row.contractor_id}</strong><small>{[row.contractor_id,row.service_area].filter(Boolean).join(' · ')}</small></div>
          {row.verified!=null && <span className="operations-tag">{row.verified?'Verified':row.approval_status||'Pending verification'}</span>}</header>
        {row.skills?.length>0 && <p>{row.skills.join(' · ')}</p>}
        {offers.state==='ready' && <dl className="operations-facts">
          <div><dt>Active orders</dt><dd>{orders.filter(order=>['Sent','Accepted','In Progress'].includes(order.status)).length}</dd></div>
          <div><dt>Evidence pending</dt><dd>{orders.filter(order=>order.status==='Proof Submitted').length}</dd></div>
          <div><dt>Completed</dt><dd>{orders.filter(order=>order.status==='Approved').length}</dd></div>
          <div><dt>Payments recorded</dt><dd>{orders.filter(order=>order.payment_status).length}</dd></div>
        </dl>}
        {administrator && !row.verified && <div className="operations-actions">
          <CivicButton onClick={()=>onApprove(row,false)}>Reject</CivicButton><CivicButton className="report-primary" onClick={()=>onApprove(row,true)}>Approve contractor</CivicButton>
        </div>}
      </article>;
    })}
    {offers.state==='ready' && !profiles.size && <CivicState empty="No contractors are available in this view." />}
  </section>;
}

function Provision({cities,contractors}) {
  const [id,setId]=useState('');
  const [role,setRole]=useState('authority');
  const [scopes,setScopes]=useState([{city_id:'',department:''}]);
  const [contractor,setContractor]=useState('');
  const [state,setState]=useState({});
  const [confirm,setConfirm]=useState(false);
  function edit(index,key,value) {setScopes(previous=>previous.map((scope,i)=>i===index?{...scope,[key]:value}:scope));}
  async function save() {
    setState({busy:true});
    try {
      await api(`/auth/accounts/${encodeURIComponent(id.trim())}/provision`,jsonRequest('PATCH',{role,scopes:role==='authority'?scopes:[],
        contractor_id:role==='contractor'?contractor:null}));
      setState({message:'Account updated. The user must sign in again.'});setConfirm(false);
    } catch (error) {setState({error:error.message});}
  }
  return <details className="operations-panel operations-disclosure">
    <summary>Account provisioning</summary>
    <form className="operations-form" onSubmit={event=>{event.preventDefault();setState({});setConfirm(true);}}>
      <CivicInput label="Existing account ID" required maxLength={80} value={id} onChange={event=>setId(event.target.value)} />
      <label className="civic-field">Account role<select aria-label="Account role" value={role} onChange={event=>setRole(event.target.value)}>
        <option value="authority">Authority</option><option value="contractor">Contractor</option><option value="citizen">Citizen</option>
      </select></label>
      {role==='authority' && <>
        {scopes.map((scope,index)=><div className="operations-filters" key={index}>
          <label className="civic-field">City<select aria-label={`City ${index+1}`} value={scope.city_id} required onChange={event=>edit(index,'city_id',event.target.value)}>
            <option value="">Select city</option>{cities.map(city=><option key={city.city_id} value={city.city_id}>{city.name}</option>)}
          </select></label>
          <CivicInput label="Department" value={scope.department} minLength={2} maxLength={120} required onChange={event=>edit(index,'department',event.target.value)} />
          {scopes.length>1 && <CivicButton onClick={()=>setScopes(current=>current.filter((_,i)=>i!==index))}>Remove scope</CivicButton>}
        </div>)}
        {scopes.length<40 && <CivicButton onClick={()=>setScopes(current=>[...current,{city_id:'',department:''}])}>Add jurisdiction</CivicButton>}
      </>}
      {role==='contractor' && <label className="civic-field">Verified contractor<select aria-label="Verified contractor" required value={contractor} onChange={event=>setContractor(event.target.value)}>
        <option value="">Select contractor</option>{contractors.filter(row=>row.verified).map(row=><option key={row.contractor_id} value={row.contractor_id}>{row.name}</option>)}
      </select></label>}
      <CivicButton type="submit" className="report-primary">Review account changes</CivicButton>
      {state.message && <p role="status">{state.message}</p>}
    </form>
    {confirm && <CivicDialog title="Confirm account changes" onClose={()=>{if(!state.busy)setConfirm(false);}}>
      <p>Set {id.trim()} to {role}? Existing sessions will end.</p>
      {state.error && <p className="civic-error" role="alert">{state.error}</p>}
      <CivicButton className="report-primary" onClick={save} disabled={state.busy}>Confirm provisioning</CivicButton>
    </CivicDialog>}
  </details>;
}

export function Management({cities,contractors,administrator,view}) {
  return <div className="operations-stack">
    <section className="operations-panel"><h2>Operational tools</h2>
      <div className="operations-actions">
        <CivicButton onClick={()=>view('whatsapp')}><Icon name="message-circle" />WhatsApp intake</CivicButton>
        <CivicButton onClick={()=>view('funding')}><Icon name="hand-coins" />Youth Escrow</CivicButton>
        <CivicButton onClick={()=>view('overdue')}><Icon name="clock" />SLA overdue cases</CivicButton>
      </div>
    </section>
    {administrator && <Provision cities={cities} contractors={contractors} />}
  </div>;
}

const money=new Intl.NumberFormat('en-PK',{style:'currency',currency:'PKR',maximumFractionDigits:0});
export function EscrowWorkspace({requests,administrator,decide,release}) {
  const [amounts,setAmounts]=useState({});
  const [confirmation,setConfirmation]=useState(null);
  const [state,setState]=useState({});
  const confirm=(request,action)=>{setState({});setConfirmation({request,action});};
  async function commit() {
    const {request,action}=confirmation;
    setState({busy:true});
    try {
      if(action==='Release funds') await release(request);
      else await decide(request,action==='Reserve escrow',Number(amounts[request.request_id] ?? request.estimated_price));
      setConfirmation(null);
    } catch(error) {setState({error:error.message});}
  }
  return <section className="operations-panel">
    <h2>Community repair requests</h2>
    {!requests.length && <CivicState empty="No community repair requests in this workspace." />}
    {requests.map(row=><article key={row.request_id} className="operations-order">
      <header><div><strong>{row.applicant_name}</strong><small>{row.request_id} · {row.complaint_id}</small></div><span className="operations-tag">{row.status}</span></header>
      <p>{row.plan}</p>
      <dl className="operations-facts">
        <div><dt>Requested budget</dt><dd>{money.format(row.estimated_price)}</dd></div>
        <div><dt>Payment status</dt><dd>{row.funds_status || 'Unspecified'}</dd></div>
        {row.applicant_contact && <div><dt>Applicant contact</dt><dd>{row.applicant_contact}</dd></div>}
        {row.approved_budget!=null && <div><dt>Approved budget</dt><dd>{money.format(row.approved_budget)}</dd></div>}
      </dl>
      {row.proof?.after_image_url && <div className="operations-case-photo"><CivicPhoto src={row.proof.after_image_url} alt="Youth repair completion evidence" /></div>}
      {row.proof?.completion_note && <p>{row.proof.completion_note}</p>}
      {row.status==='Pending Admin Review' && <>
        <CivicInput label="Approved escrow amount (PKR)" type="number" min="1" value={amounts[row.request_id] ?? row.estimated_price}
          onChange={event=>setAmounts({...amounts,[row.request_id]:event.target.value})} />
        <div className="operations-actions"><CivicButton onClick={()=>confirm(row,'Reject request')}>Reject</CivicButton>
          <CivicButton className="report-primary" disabled={Number(amounts[row.request_id]??row.estimated_price)<=0} onClick={()=>confirm(row,'Reserve escrow')}>Reserve escrow</CivicButton></div>
      </>}
      {administrator && row.status==='Proof Submitted - Awaiting Verification' && <CivicButton className="report-primary" onClick={()=>confirm(row,'Release funds')}>Verify proof and release funds</CivicButton>}
    </article>)}
    {confirmation && <CivicDialog title={confirmation.action} onClose={()=>{if(!state.busy)setConfirmation(null);}}>
      <p>{confirmation.request.request_id} · {confirmation.request.complaint_id}</p>
      {state.error && <p className="civic-error" role="alert">{state.error}</p>}
      <CivicButton disabled={state.busy} className="report-primary" onClick={commit}>Confirm decision</CivicButton>
    </CivicDialog>}
  </section>;
}

export function WhatsAppOverview({reports}) {
  const total=reports.filter(row=>row.channel==='WhatsApp');
  const closed=total.filter(row=>row.status==='Resolved').length;
  return <section className="operations-panel"><h2>Reports received through WhatsApp</h2>
    <dl className="operations-facts"><div><dt>Reports</dt><dd>{total.length}</dd></div><div><dt>Resolved</dt><dd>{closed}</dd></div>
      <div><dt>Open</dt><dd>{total.length-closed-total.filter(row=>row.status==='Rejected').length}</dd></div></dl>
    {total.slice(0,10).map(row=><div className="operations-payment" key={row.id}><strong>{row.id}</strong><span>{row.location}</span><small>{localDateTime(row.created_at)}</small></div>)}
  </section>;
}
