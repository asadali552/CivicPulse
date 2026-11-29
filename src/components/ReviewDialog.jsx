import React, { useState } from 'react';
import { CivicButton, CivicDialog, CivicInput } from './CivicUI.jsx';

const categories=['Road Infrastructure','Waste Management','Water Supply','Drainage / Sewerage','Street Lighting','Public Infrastructure','Other'];

function ReviewForm({ report, onClose, onConfirm, busy, error }) {
  const [form,setForm]=useState({category:report.category||'',severity:report.severity||'',
    department:report.department==='Needs Review' ? '' : report.department||'',reason:''});
  const change=field=>event=>setForm(previous=>({...previous,[field]:event.target.value}));
  const valid=form.category && form.severity && form.department.trim() && form.reason.trim().length>=3;
  return <CivicDialog title="Confirm routing decision" closeLabel="Close review" onClose={onClose}>
    <p className="operations-note">Human review · {report.id}</p>
    <p className="operations-muted">Check the submitted evidence and confirm the classification, severity and responsible department.</p>
    <form className="operations-form" onSubmit={event=>{event.preventDefault();if(valid&&!busy) onConfirm(form);}}>
      <div className="operations-filters">
        <label className="civic-field">Category<select aria-label="Category" value={form.category} onChange={change('category')} required>
          <option value="">Select category</option>{categories.map(value=><option key={value}>{value}</option>)}</select></label>
        <label className="civic-field">Severity<select aria-label="Severity" value={form.severity} onChange={change('severity')} required>
          <option value="">Select severity</option>{['Critical','High','Medium','Low'].map(value=><option key={value}>{value}</option>)}</select></label>
      </div>
      <CivicInput label="Department" value={form.department} onChange={change('department')} maxLength={120} required />
      <label className="civic-field">Decision note<textarea rows={3} minLength={3} maxLength={1000} value={form.reason} onChange={change('reason')} required /></label>
      {error && <p className="civic-error" role="alert">{error}</p>}
      <div className="operations-actions">
        <CivicButton disabled={busy} onClick={onClose}>Cancel</CivicButton>
        <CivicButton type="submit" className="report-primary" disabled={!valid||busy}>{busy?'Saving…':'Confirm review'}</CivicButton>
      </div>
    </form>
  </CivicDialog>;
}
export default function ReviewDialog(props) {
  return props.report ? <ReviewForm key={props.report.id} {...props} /> : null;
}
