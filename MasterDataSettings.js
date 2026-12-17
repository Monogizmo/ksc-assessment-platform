'use client';
import { useEffect, useMemo, useState } from 'react';
import { Plus, Search, Edit3, Power, X, Save, RefreshCw, ShieldCheck } from 'lucide-react';
import { createClient } from '../lib/supabase/client';

const TABS = [
  ['organization','Division > Department','organization_units'],
  ['families','Job Families','job_families'],
  ['positions','Positions','positions'],
  ['levels','Job Levels','job_levels'],
  ['competencies','Competencies','competencies'],
];
const EMPTY = {
  organization:{code:'',name:'',unit_type:'DEPARTMENT',parent_id:'',status:'ACTIVE'},
  families:{code:'',name:'',description:'',status:'ACTIVE'},
  positions:{code:'',name:'',description:'',organization_unit_id:'',family_ids:[],status:'ACTIVE'},
  levels:{code:'',name:'',sort_order:'',status:'ACTIVE'},
  competencies:{code:'',name:'',definition:'',category_id:'',behavioral_indicators:'',status:'ACTIVE'},
};
const titleCase = s => s.replaceAll('_',' ').toLowerCase().replace(/\b\w/g, c=>c.toUpperCase());
const toSystemCode = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,80);
// Builds a unique system code. Names that contain no Latin letters/digits (e.g. Thai) fall back to the prefix + running number.
const makeUniqueCode = (name, prefix, used) => {
  const base = toSystemCode(name) || prefix;
  let candidate = base, suffix = 2;
  while (used.has(candidate)) candidate = `${base}_${suffix++}`;
  return candidate;
};
const CODE_PREFIX = { families:'JF', levels:'LV', positions:'POS' };

export default function MasterDataSettings({ toast = () => {} }) {
  const supabase = useMemo(()=>createClient(),[]);
  const [tab,setTab] = useState('organization');
  const [data,setData] = useState({organization:[],families:[],positions:[],levels:[],competencies:[],categories:[],positionFamilies:[]});
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [search,setSearch] = useState('');
  const [modal,setModal] = useState(false);
  const [editing,setEditing] = useState(null);
  const [form,setForm] = useState(EMPTY.organization);
  const [authorized,setAuthorized] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const {data:userData,error:userError}=await supabase.auth.getUser();
      if(userError) throw userError;
      if(!userData?.user) throw new Error('Please sign in again.');
      const {data:roleRows,error:roleError}=await supabase.from('user_roles').select('role_id').eq('user_id',userData.user.id);
      if(roleError) throw roleError;
      const roleIds=(roleRows||[]).map(x=>x.role_id);
      const {data:roles,error:rolesError}= roleIds.length
        ? await supabase.from('app_roles').select('code').in('id',roleIds)
        : {data:[],error:null};
      if(rolesError) throw rolesError;
      const isAdmin=(roles||[]).some(x=>x.code==='HR_ADMIN');
      setAuthorized(isAdmin);
      if(!isAdmin) { setLoading(false); return; }

      const [org,fam,pos,lev,comp,cats,pf]=await Promise.all([
        supabase.from('organization_units').select('*').order('unit_type').order('name'),
        supabase.from('job_families').select('*').order('name'),
        supabase.from('positions').select('*').order('name'),
        supabase.from('job_levels').select('*').order('sort_order'),
        supabase.from('competencies').select('*').order('name'),
        supabase.from('competency_categories').select('*').order('name'),
        supabase.from('position_job_families').select('*'),
      ]);
      for(const r of [org,fam,pos,lev,comp,cats,pf]) if(r.error) throw r.error;
      setData({organization:org.data||[],families:fam.data||[],positions:pos.data||[],levels:lev.data||[],competencies:comp.data||[],categories:cats.data||[],positionFamilies:pf.data||[]});
    } catch(e) { setError(e.message||'Unable to load Master Data.'); }
    finally { setLoading(false); }
  };
  useEffect(()=>{load();},[]);

  const currentRows = data[tab] || [];
  const filtered = currentRows.filter(row => `${row.code||''} ${row.name||''} ${row.unit_type||''} ${row.definition||''} ${row.description||''}`.toLowerCase().includes(search.toLowerCase()));
  const openNew = () => { setEditing(null); setForm({...EMPTY[tab]}); setError(''); setModal(true); };
  const openEdit = row => {
    setEditing(row);
    const base={...EMPTY[tab],...row};
    if(tab==='positions') base.family_ids=data.positionFamilies.filter(x=>x.position_id===row.id).map(x=>x.job_family_id);
    if(tab==='competencies') base.behavioral_indicators=(row.behavioral_indicators||[]).join('\n');
    setForm(base); setError(''); setModal(true);
  };
  const update = (key,value)=>setForm(old=>({...old,[key]:value}));

  const audit = async (action,entityType,entityId,details) => {
    const {data:userData}=await supabase.auth.getUser();
    const {error:auditError}=await supabase.from('audit_logs').insert({actor_id:userData?.user?.id,action,entity_type:entityType,entity_id:String(entityId),details});
    return auditError ? `Audit Log could not be written: ${auditError.message}` : '';
  };
  const save = async e => {
    e.preventDefault(); setSaving(true); setError('');
    try {
      if(!form.name?.trim()) throw new Error('Name is required.');
      if(tab==='organization' && !form.code?.trim()) throw new Error('Division / Department Code is required.');
      if(tab==='competencies' && !form.code?.trim()) throw new Error('Code is required.');
      if(tab==='organization' && form.unit_type==='DEPARTMENT' && !form.parent_id) throw new Error('Select the parent Division for this Department.');
      
      if(tab==='levels' && (!Number.isInteger(Number(form.sort_order)) || Number(form.sort_order)<1)) throw new Error('Sort order must be a positive whole number.');
      let payload={...form};
      delete payload.id; delete payload.created_at; delete payload.updated_at; delete payload.family_ids;
      if(tab==='positions') delete payload.job_level_id;
      if(['families','levels','positions'].includes(tab) && !editing) {
        const table = TABS.find(x=>x[0]===tab)[2];
        const {data: existingCodes,error:codeError}=await supabase.from(table).select('code');
        if(codeError) throw codeError;
        const used = new Set((existingCodes||[]).map(x=>x.code).filter(Boolean));
        payload.code = makeUniqueCode(form.name, CODE_PREFIX[tab], used);
      }
      if(tab==='positions' && editing) delete payload.code;
      if(tab==='competencies') {
        payload.behavioral_indicators=String(form.behavioral_indicators||'').split('\n').map(x=>x.trim()).filter(Boolean);
      }
      if(tab==='positions') {
        payload.organization_unit_id=payload.organization_unit_id||null;
      }
      if(tab==='organization') payload.parent_id=payload.unit_type==='DIVISION'?null:(payload.parent_id||null);
      let saved;
      if(editing) {
        const {data:row,error:saveError}=await supabase.from(TABS.find(x=>x[0]===tab)[2]).update(payload).eq('id',editing.id).select('*').single();
        if(saveError) throw saveError;
        saved=row;
      } else {
        const {data:row,error:saveError}=await supabase.from(TABS.find(x=>x[0]===tab)[2]).insert(payload).select('*').single();
        if(saveError) throw saveError;
        saved=row;
      }
      if(tab==='positions') {
       try {
        const ids=form.family_ids||[];
        const existingIds=data.positionFamilies.filter(x=>x.position_id===saved.id).map(x=>x.job_family_id);
        const addIds=ids.filter(id=>!existingIds.includes(id));
        const removeIds=existingIds.filter(id=>!ids.includes(id));
        if(addIds.length) {
          const {error:linkError}=await supabase.from('position_job_families').insert(addIds.map(job_family_id=>({position_id:saved.id,job_family_id})));
          if(linkError) throw linkError;
        }
        if(removeIds.length) {
          const {error:deleteError}=await supabase.from('position_job_families').delete().eq('position_id',saved.id).in('job_family_id',removeIds);
          if(deleteError) throw deleteError;
        }
       } catch(linkErr) {
        // A brand-new Position without its Job Family links would be incomplete: remove it so nothing half-saved remains.
        if(!editing) await supabase.from('positions').delete().eq('id',saved.id);
        throw new Error(`Position was not saved because Job Family links failed: ${linkErr.message}`);
       }
      }
      const auditWarning = await audit(editing?'UPDATE_MASTER':'CREATE_MASTER',TABS.find(x=>x[0]===tab)[1].toUpperCase().replaceAll(' ','_'),saved.id,{name:saved.name,code:saved.code||null,status:saved.status});
      setModal(false);
      setNotice(`${TABS.find(x=>x[0]===tab)[1]} saved successfully.${auditWarning?` (${auditWarning})`:''}`);
      toast(auditWarning?'Saved, but Audit Log failed.':`${TABS.find(x=>x[0]===tab)[1]} saved.`);
      await load();
    } catch(err) { setError(err.code==='23505' ? 'This name or code already exists. Please use a different name.' : (err.message||'Unable to save Master Data.')); }
    finally { setSaving(false); }
  };
  const toggleStatus = async row => {
    const next=row.status==='ACTIVE'?'INACTIVE':'ACTIVE';
    if(!window.confirm(`${next==='INACTIVE'?'Inactivate':'Reactivate'} "${row.name}"? Existing references will be preserved.`)) return;
    setSaving(true); setError('');
    try {
      const table=TABS.find(x=>x[0]===tab)[2];
      const {error:updateError}=await supabase.from(table).update({status:next}).eq('id',row.id);
      if(updateError) throw updateError;
      const auditWarning = await audit('CHANGE_MASTER_STATUS',TABS.find(x=>x[0]===tab)[1].toUpperCase().replaceAll(' ','_'),row.id,{from:row.status,to:next,name:row.name});
      setNotice(`${row.name} is now ${next}.${auditWarning?` (${auditWarning})`:''}`); await load();
    } catch(err) { setError(err.message||'Unable to change status.'); }
    finally { setSaving(false); }
  };

  if(loading) return <div className="card"><p>Loading Master Data...</p></div>;
  if(!authorized) return <div className="card"><div className="modal-note"><ShieldCheck size={18}/> This page is restricted to HR Admin. Master Data changes are also protected by Supabase Row Level Security.</div></div>;

  return <section className="master-settings">
    <div className="section-title"><div><div className="eyebrow">PLATFORM CONFIGURATION</div><h1>Master Data Settings</h1><p>Maintain organization, job structure, job levels and competency reference data.</p></div><button className="btn secondary" onClick={load} disabled={saving}><RefreshCw size={15}/> Refresh</button></div>
    <div className="master-note"><ShieldCheck size={17}/><span><b>HR Admin only.</b> Edit records without changing their IDs. Inactivate records instead of deleting them to preserve historical mappings and assessment applicability.</span></div>
    <div className="master-tabs">{TABS.map(([id,label])=><button key={id} className={tab===id?'selected':''} onClick={()=>{setTab(id);setSearch('');setError('');}}>{label}<small>{data[id].length}</small></button>)}</div>
    <div className="card master-card">
      <div className="master-toolbar"><div><h2>{TABS.find(x=>x[0]===tab)[1]}</h2><p>{currentRows.length} records · Active and Inactive</p></div><div className="master-actions"><div className="searchbox"><Search size={15}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search master data..."/></div><button className="btn primary" onClick={openNew}><Plus size={15}/> Add new</button></div></div>
      {notice&&<div className="master-success">{notice}</div>}
      {error&&!modal&&<div className="form-error">{error}</div>}
      {tab==='organization'&&<div className="master-help">Maintain the hierarchy here: each Department must belong to one parent Division.</div>}
      {tab==='positions'&&<div className="master-help">A Position can belong to more than one Job Family. Maintain these links in the Position editor.</div>}
      <div className="table-scroll"><table className="data-table master-table"><thead><tr>
        {['organization','competencies'].includes(tab)&&<th>Code</th>}<th>{tab==='levels'?'Job Level':'Name'}</th>{tab==='organization'?<><th>Type</th><th>Parent Division</th></>:null}{tab==='positions'?<><th>Department</th><th>Job Families</th></>:null}{tab==='levels'?<th>Order</th>:null}{tab==='competencies'?<><th>Category</th><th>Definition</th></>:null}<th>Status</th><th>Actions</th>
      </tr></thead><tbody>{filtered.map(row=><tr key={row.id}>
        {['organization','competencies'].includes(tab)&&<td>{row.code||'—'}</td>}<td><b>{row.name}</b></td>
        {tab==='organization'&&<><td>{titleCase(row.unit_type)}</td><td>{data.organization.find(x=>x.id===row.parent_id)?.name||'—'}</td></>}
        {tab==='positions'&&<><td>{data.organization.find(x=>x.id===row.organization_unit_id&&x.unit_type==='DEPARTMENT')?.name||'—'}</td><td>{data.positionFamilies.filter(x=>x.position_id===row.id).map(x=>data.families.find(f=>f.id===x.job_family_id)?.name).filter(Boolean).join(', ')||'—'}</td></>}
        {tab==='levels'&&<td>{row.sort_order}</td>}
        {tab==='competencies'&&<><td>{data.categories.find(x=>x.id===row.category_id)?.name||'—'}</td><td className="master-definition">{row.definition}</td></>}
        <td><span className={`badge ${row.status==='ACTIVE'?'success':'neutral'}`}>{row.status}</span></td>
        <td><div className="master-row-actions"><button className="icon-btn" title="Edit" onClick={()=>openEdit(row)}><Edit3 size={15}/></button><button className="icon-btn" title={row.status==='ACTIVE'?'Inactivate':'Reactivate'} onClick={()=>toggleStatus(row)} disabled={saving}><Power size={15}/></button></div></td>
      </tr>)}</tbody></table>{filtered.length===0&&<div className="empty">No matching records.</div>}</div>
    </div>
    {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setModal(false);}}><form className="modal master-edit-modal" onSubmit={save}>
      <div className="modal-head"><div><div className="eyebrow">MASTER DATA · {editing?'EDIT':'CREATE'}</div><h2>{editing?'Edit':'Add'} {tab==='organization'?(form.unit_type==='DIVISION'?'Division':'Department'):tab==='levels'?'Job Level':TABS.find(x=>x[0]===tab)[1].replace(/s$/,'')}</h2></div><button type="button" className="icon-btn" onClick={()=>setModal(false)}><X size={18}/></button></div>
      <div className="modal-body"><div className="form-grid">
        {['organization','competencies'].includes(tab)&&<label>{tab==='organization'?'Division / Department Code *':'Code *'}<input value={form.code||''} onChange={e=>update('code',e.target.value)} maxLength={100} required/></label>}
        <label className={tab==='competencies'?'full':''}>{tab==='levels'?'Job Level *':'Name *'}<input value={form.name||''} onChange={e=>update('name',e.target.value)} maxLength={200} required/></label>
        {tab==='families'&&!editing&&<div className="full master-generated-code-note">System Code will be generated automatically from the Job Family Name.</div>}
        {tab==='levels'&&!editing&&<div className="full master-generated-code-note">System Code will be generated automatically. You do not need to enter it.</div>}
        {tab==='organization'&&<>
          <label>Type *<select value={form.unit_type} onChange={e=>update('unit_type',e.target.value)}><option value="DIVISION">Division</option><option value="DEPARTMENT">Department</option></select></label>
          {form.unit_type==='DEPARTMENT'&&<label>Parent Division *<select value={form.parent_id||''} onChange={e=>update('parent_id',e.target.value)} required><option value="">Select Division</option>{data.organization.filter(x=>x.unit_type==='DIVISION'&&x.status==='ACTIVE'&&x.id!==editing?.id).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
        </>}
        {tab==='families'&&<label className="full">Description<textarea rows="3" value={form.description||''} onChange={e=>update('description',e.target.value)}/></label>}
        {tab==='positions'&&<>
          <label>Department<select value={form.organization_unit_id||''} onChange={e=>update('organization_unit_id',e.target.value)}><option value="">Not specified</option>{data.organization.filter(x=>x.unit_type==='DEPARTMENT'&&x.status==='ACTIVE').map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <div className="full master-field-group"><div className="master-field-label">Job Families (multiple)</div><small className="master-field-hint">Select all Job Families associated with this Position.</small><div className="master-check-grid">{data.families.filter(x=>x.status==='ACTIVE').map(x=><label key={x.id}><input type="checkbox" checked={(form.family_ids||[]).includes(x.id)} onChange={e=>update('family_ids',e.target.checked?[...(form.family_ids||[]),x.id]:(form.family_ids||[]).filter(id=>id!==x.id))}/><span>{x.name}</span></label>)}</div></div>
          <label className="full">Description<textarea rows="2" value={form.description||''} onChange={e=>update('description',e.target.value)}/></label>
        </>}
        {tab==='levels'&&<label>Sort Order *<input type="number" min="1" step="1" value={form.sort_order??''} onChange={e=>update('sort_order',e.target.value)} required/></label>}
        {tab==='competencies'&&<>
          <label>Category<select value={form.category_id||''} onChange={e=>update('category_id',e.target.value)}><option value="">Select category</option>{data.categories.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label className="full">Definition *<textarea className="master-definition-input" rows="5" value={form.definition||''} onChange={e=>update('definition',e.target.value)} required/></label>
          <label className="full">Behavioral Indicators <small>One indicator per line</small><textarea className="master-indicators-input" rows="6" value={form.behavioral_indicators||''} onChange={e=>update('behavioral_indicators',e.target.value)} placeholder="Demonstrates...&#10;Consistently..." /></label>
        </>}
        <label>Status<select value={form.status||'ACTIVE'} onChange={e=>update('status',e.target.value)}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label>
      </div>{error&&<div className="form-error">{error}</div>}<div className="modal-note">Existing references are preserved. Use Inactive when a record is no longer in use; do not delete records that may be referenced by Tests or mappings.</div></div>
      <div className="modal-actions"><button type="button" className="btn secondary" onClick={()=>setModal(false)} disabled={saving}>Cancel</button><button type="submit" className="btn primary" disabled={saving}><Save size={15}/>{saving?'Saving...':'Save changes'}</button></div>
    </form></div>}
    <style jsx global>{`
      .master-settings .master-note{display:flex;gap:10px;align-items:flex-start;padding:13px 15px;border:1px solid #eadfb9;background:#fffaf0;border-radius:11px;color:#69551d;font-size:12px;line-height:1.55;margin-bottom:17px}
      .master-note svg{flex:none;margin-top:1px}.master-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:15px;border-bottom:1px solid #e9e6df}
      .master-tabs button{border:0;background:transparent;padding:11px 14px;color:#777064;border-bottom:2px solid transparent;font-weight:600;font-size:12px}
      .master-tabs button.selected{color:#654e0c;border-bottom-color:#e9b91f}.master-tabs small{margin-left:7px;color:#9a9389}
      .master-toolbar{display:flex;align-items:center;justify-content:space-between;gap:15px;margin-bottom:16px;flex-wrap:wrap}.master-toolbar h2{font-size:15px;margin:0 0 4px}.master-toolbar p,.master-help{font-size:11px;color:#8b847a;margin:0}
      .master-actions{display:flex;gap:9px;align-items:center}.master-actions .searchbox{width:220px}
      .master-help{padding:10px 12px;background:#faf8f2;border-radius:8px;margin-bottom:12px}
      .master-table td{vertical-align:middle}.master-definition{max-width:260px;white-space:normal;line-height:1.4}.master-row-actions{display:flex;gap:3px}
      .master-edit-modal{width:min(760px,calc(100vw - 28px));max-height:calc(100vh - 32px);display:flex;flex-direction:column;overflow:hidden}
      .master-edit-modal .modal-body{overflow-y:auto;min-height:0}.master-edit-modal .form-grid{gap:14px}
      .master-check-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px 18px;padding:14px;border:1px solid #e9e6df;border-radius:9px;max-height:240px;overflow:auto}
      .master-check-grid label{display:flex;gap:9px;align-items:flex-start;font-size:12px;line-height:1.45;min-width:0}
      .master-check-grid input{flex:0 0 auto;margin:2px 0 0}
      .master-field-hint{display:block;margin:5px 0 8px;color:#948d83;font-size:10px;font-weight:400}
      .master-generated-code-note{padding:9px 11px;background:#f8f6f0;border-radius:8px;color:#857d70;font-size:10px}
      .master-edit-modal .form-grid label{min-width:0}
      .master-edit-modal .form-grid textarea{display:block;width:100%;min-width:0;max-width:100%;box-sizing:border-box;margin-top:6px;padding:10px 11px;border:1px solid #e7e3da;border-radius:8px;background:#fff;color:var(--ink);font:inherit;font-size:11px;line-height:1.5;resize:vertical}
      .master-edit-modal .form-grid label.full textarea{min-height:120px}
      .master-edit-modal .form-grid textarea.master-definition-input{min-height:130px}
      .master-edit-modal .form-grid textarea.master-indicators-input{min-height:160px}
      .master-field-group{min-width:0}
      .master-field-label{display:block;font-size:10px;font-weight:700;color:#766f65}
      .master-success{padding:9px 12px;margin-bottom:12px;border-radius:8px;background:#e8f5ef;color:#16815f;font-size:12px}
      @media(max-width:760px){.master-toolbar{align-items:stretch}.master-actions{width:100%;flex-wrap:wrap}.master-actions .searchbox{flex:1;width:auto}.master-check-grid{grid-template-columns:1fr}.master-edit-modal .form-grid label.full textarea{min-height:120px}}
    `}</style>
  </section>;
}
