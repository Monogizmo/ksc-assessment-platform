'use client';
import { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, BookOpen, BriefcaseBusiness, Building2, Check, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, ClipboardCheck, Clock3, Download, FileCheck2, FileSpreadsheet, FileText, Filter, Gauge, GraduationCap, LayoutDashboard, Library, Mail, MoreHorizontal, Plus, Search, Settings2, ShieldCheck, Sparkles, Users, UserRound, X, Zap } from 'lucide-react';
import { tests as initialTests, candidates as initialCandidates, reviews, jobs } from '../../lib/mock-data';
import { createClient } from '../../lib/supabase/client';
const navGroups = [
  { label:'WORKSPACE', items:[['Overview','overview',LayoutDashboard],['Candidates','candidates',Users],['Test assignments','assignments',ClipboardCheck],['Results & evaluation','results',FileCheck2]] },
  { label:'ASSESSMENT MANAGEMENT', items:[['Test library','library',Library],['Job mapping','mapping',BriefcaseBusiness]] },
  { label:'INSIGHTS & ADMIN', items:[['Reports','reports',Activity],['User access','users',ShieldCheck]] },
];
const statusClass = s => ({Completed:'success','In progress':'warning','Not started':'neutral','Pending review':'info',Active:'success',Review:'warning',Overdue:'danger'}[s] || 'neutral');
function Badge({children, tone}) { return <span className={`badge ${tone || statusClass(children)}`}>{children}</span>; }
function Metric({label,value,delta,icon:Icon,sub}) { return <div className="metric"><div className="metric-top"><span>{label}</span><span className="metric-icon"><Icon size={17}/></span></div><div className="metric-value">{value}</div><div className="metric-foot"><span className="delta"><ArrowUpRight size={13}/>{delta}</span><span>{sub}</span></div></div>; }
function Progress({value}) { return <div className="progress"><i style={{width:`${value}%`}}/></div>; }
function SectionTitle({eyebrow,title,description,action}) { return <div className="section-title"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{description && <p>{description}</p>}</div>{action}</div>; }

export default function Home() {
  const workspace = 'HR Workspace';
  const [page,setPage] = useState('overview');
  const [tests,setTests] = useState(initialTests);
  const [libraryTests, setLibraryTests] = useState([]);
const [libraryLoading, setLibraryLoading] = useState(false);
const [libraryError, setLibraryError] = useState('');
  const [candidates,setCandidates] = useState(initialCandidates);
  const [query,setQuery] = useState('');
  const [filter,setFilter] = useState('All');
  const [modal,setModal] = useState('');
  const [selected,setSelected] = useState(null);
  const [notice,setNotice] = useState('');
  const [candidateTab,setCandidateTab] = useState('To do');
  const [testAnswer,setTestAnswer] = useState('');
  const [testStarted,setTestStarted] = useState(false);
  const [testSubmitted,setTestSubmitted] = useState(false);
  const [reviewScore,setReviewScore] = useState('');
  const [reviewComment,setReviewComment] = useState('');
  const [assignmentName,setAssignmentName] = useState('');
  const [assignmentEmail,setAssignmentEmail] = useState('');
  const [assignmentRole,setAssignmentRole] = useState('Senior Financial Analyst');
  const [selectedTests,setSelectedTests] = useState(['TST-001','TST-002']);
  const [libraryCategory,setLibraryCategory] = useState('All');
  const [mobileNav,setMobileNav] = useState(false);
useEffect(() => {
  let cancelled = false;

  async function loadLibraryTests() {
    setLibraryLoading(true);
    setLibraryError('');

    try {
      const supabase = createClient();

      // Step 1: Load tests
      const { data: testsData, error: testsError } = await supabase
        .from('tests')
        .select(`
          id,
          test_code,
          name,
          description,
          test_category,
          primary_organization_unit_id,
          owner_name,
          status,
          current_version_id
        `)
        .order('name');

      if (testsError) throw testsError;

      const testIds = (testsData || []).map(test => test.id);
      const versionIds = (testsData || [])
        .map(test => test.current_version_id)
        .filter(Boolean);

      let versionsData = [];
      let componentsData = [];
      let organizationData = [];

      // Step 2: Load current versions
      if (versionIds.length > 0) {
        const { data, error } = await supabase
          .from('test_versions')
          .select('id, test_id, version_number, status')
          .in('id', versionIds);

        if (error) throw error;
        versionsData = data || [];
      }

      // Step 3: Load test components
      if (versionIds.length > 0) {
        const { data, error } = await supabase
          .from('test_components')
          .select(`
            id,
            test_version_id,
            name,
            component_type,
            delivery_format,
            duration_minutes,
            question_count,
            scoring_method
          `)
          .in('test_version_id', versionIds)
          .order('sort_order');

        if (error) throw error;
        componentsData = data || [];
      }

      // Step 4: Load organization names
      const organizationIds = [
        ...new Set(
          (testsData || [])
            .map(test => test.primary_organization_unit_id)
            .filter(Boolean)
        )
      ];

      if (organizationIds.length > 0) {
        const { data, error } = await supabase
          .from('organization_units')
          .select('id, name')
          .in('id', organizationIds);

        if (error) throw error;
        organizationData = data || [];
      }

      const mappedTests = (testsData || []).map(test => {
        const version = versionsData.find(
          item => item.id === test.current_version_id
        );

        const components = componentsData.filter(
          item => item.test_version_id === test.current_version_id
        );

        const organization = organizationData.find(
          item => item.id === test.primary_organization_unit_id
        );

        const durations = components
          .map(item => item.duration_minutes)
          .filter(Number.isFinite);

        const formats = [
          ...new Set(
            components.map(item => item.delivery_format).filter(Boolean)
          )
        ];

        const scoringMethods = [
          ...new Set(components.map(item => item.scoring_method))
        ];

        return {
          id: test.id,
          code: test.test_code,
          name: test.name,
          category: test.test_category || 'Uncategorized',
          department: organization?.name || 'Not specified',
          competency: 'Not mapped',
          duration: durations.length
            ? `${durations.reduce((sum, value) => sum + value, 0)} min`
            : 'Not specified',
          format: formats.length ? formats.join(', ') : 'Not specified',
          scoring: scoringMethods.length
            ? scoringMethods.join(' / ')
            : 'Not specified',
          version: version?.version_number || '—',
          status: ({
  ACTIVE: 'Active',
  DRAFT: 'Draft',
  INACTIVE: 'Inactive',
  ARCHIVED: 'Archived'
})[test.status] || test.status,
          usage: 0,
          description: test.description,
          owner: test.owner_name,
          componentCount: components.length
        };
      });

      if (!cancelled) {
        setLibraryTests(mappedTests);
      }
    } catch (error) {
      console.error('Failed to load Test Library:', error);

      if (!cancelled) {
        setLibraryError(error.message || 'Unable to load Test Library.');
      }
    } finally {
      if (!cancelled) {
        setLibraryLoading(false);
      }
    }
  }

  loadLibraryTests();

  return () => {
    cancelled = true;
  };
}, []);
const filteredTests = useMemo(
  () =>
    libraryTests.filter(
      t =>
        (libraryCategory === 'All' || t.category === libraryCategory) &&
        (`${t.name} ${t.department} ${t.competency}`)
          .toLowerCase()
          .includes(query.toLowerCase())
    ),
  [libraryTests, libraryCategory, query]
);
  const filteredCandidates = useMemo(()=>candidates.filter(c=>(filter==='All'||c.status===filter)&&(`${c.name} ${c.role} ${c.recruiter} ${c.department}`).toLowerCase().includes(query.toLowerCase())),[candidates,filter,query]);
  const toast = msg => { setNotice(msg); setTimeout(()=>setNotice(''),2600); };
  const changePage = p => { setPage(p); setQuery(''); setMobileNav(false); };
  const createAssignment = () => {
    if(!assignmentName.trim()||!assignmentEmail.trim()){toast('Please enter candidate name and email.');return;}
    const item={id:`CA-260${46+candidates.length-5}`,name:assignmentName,role:assignmentRole,department:jobs.find(j=>j.role===assignmentRole)?.department||'General',recruiter:'You',assigned:'16 Dec 2026',due:'22 Dec 2026',tests:selectedTests.length,completed:0,status:'Not started',score:'—'};
    setCandidates([item,...candidates]); setModal(''); setAssignmentName('');setAssignmentEmail('');toast('Assessment invitation created. Email delivery is simulated in this prototype.');
  };
  const toggleTest = id => setSelectedTests(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);
  const startReview = item => {setSelected(item);setReviewScore('');setReviewComment('');setModal('review');};
  const finishReview = () => {setModal('');toast(`Evaluation saved for ${selected?.candidate}. Mock result only.`);};

  const sidebar = <aside className={`sidebar ${mobileNav?'mobile-open':''}`}>
    <div className="brand"><div className="brand-mark"><ClipboardCheck size={21}/></div><div><strong>Assessment Center</strong><small>RECRUITMENT PLATFORM</small></div><button className="icon-btn close-mobile" onClick={()=>setMobileNav(false)}><X size={18}/></button></div>
    <div className="workspace-select"><div className="ws-label">CURRENT WORKSPACE</div><div className="workspace-fixed">HR Workspace</div></div>
    {workspace==='HR Workspace' ? navGroups.map(g=><div className="nav-group" key={g.label}><div className="nav-label">{g.label}</div>{g.items.map(([label,id,Icon])=><button key={id} className={`nav-item ${page===id?'active':''}`} onClick={()=>changePage(id)}><Icon size={17}/><span>{label}</span>{id==='results'&&<em>3</em>}</button>)}</div>) : workspace==='Candidate Portal' ? <div className="nav-group"><div className="nav-label">MY ASSESSMENT</div><button className={`nav-item ${page==='candidate-home'?'active':''}`} onClick={()=>changePage('candidate-home')}><ClipboardCheck size={17}/>My assessments</button><button className={`nav-item ${page==='candidate-history'?'active':''}`} onClick={()=>changePage('candidate-history')}><Clock3 size={17}/>Assessment history</button></div> : <div className="nav-group"><div className="nav-label">LINE MANAGER</div><button className={`nav-item ${page==='lm-home'?'active':''}`} onClick={()=>changePage('lm-home')}><LayoutDashboard size={17}/>Overview</button><button className={`nav-item ${page==='lm-reviews'?'active':''}`} onClick={()=>changePage('lm-reviews')}><FileCheck2 size={17}/>Pending reviews<em>3</em></button><button className={`nav-item ${page==='lm-library'?'active':''}`} onClick={()=>changePage('lm-library')}><Library size={17}/>Test explorer</button></div>}
    <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><CircleHelp size={17}/></div><b>Need a hand?</b><p>Explore the assessment center guide.</p><button onClick={()=>toast('Help center is planned for a future release.')}>View help <ArrowRight size={13}/></button></div><div className="profile-mini"><div className="avatar">AP</div><div><b>Authorized user</b><small>HR workspace access</small></div><MoreHorizontal size={18}/></div></div>
  </aside>;

  const topbar = <header className="topbar"><button className="icon-btn hamburger" onClick={()=>setMobileNav(true)}>☰</button><div className="breadcrumb">Workspace <ChevronRight size={14}/><b>{pageLabel(page)}</b></div><div className="top-actions"><div className="searchbox"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search anything..."/></div><button className="icon-btn notification" onClick={()=>toast('You are all caught up.')}><Bell size={18}/><i/></button><div className="top-avatar">AP</div></div></header>;

  return <div className="app-shell">{sidebar}<div className="main-shell">{topbar}<main className="main-content">
    {page==='overview'&&<>
      <SectionTitle eyebrow="WEDNESDAY, 16 DECEMBER 2026" title="Good evening, Anupong" description="Here’s what’s happening across your recruitment assessments today." action={<button className="btn primary" onClick={()=>setModal('assignment')}><Plus size={16}/> Create assessment</button>}/>
      <div className="metric-grid"><Metric label="Total assessments" value="128" delta="12.8%" sub="vs. last month" icon={ClipboardCheck}/><Metric label="In progress" value="24" delta="8.2%" sub="candidates testing" icon={Clock3}/><Metric label="Pending review" value="12" delta="3 new" sub="awaiting evaluation" icon={FileCheck2}/><Metric label="Completed" value="92" delta="18.4%" sub="this month" icon={CheckCircle2}/></div>
      <div className="dashboard-grid"><section className="card activity-card"><div className="card-heading"><div><h2>Assessment activity</h2><p>Candidate progress across all active assessments</p></div><button className="text-btn" onClick={()=>changePage('reports')}>View report <ArrowRight size={14}/></button></div><div className="activity-chart"><div className="chart-y"><span>40</span><span>30</span><span>20</span><span>10</span><span>0</span></div><div className="chart-area"><div className="chart-gridlines"><i/><i/><i/><i/><i/></div><div className="bars">{[['Mon',24,15],['Tue',31,18],['Wed',27,13],['Thu',35,22],['Fri',29,16],['Sat',18,9],['Sun',22,12]].map(([d,a,b])=><div className="bar-col" key={d}><div className="bar-pair"><i style={{height:`${a*2.2}px`}}/><i style={{height:`${b*2.2}px`}}/></div><span>{d}</span></div>)}</div></div><div className="chart-legend"><span><i className="legend-yellow"/>Assessments sent</span><span><i className="legend-gray"/>Completed</span></div></div></section>
      <section className="card distribution-card"><div className="card-heading"><div><h2>Assessment status</h2><p>Current candidate pipeline</p></div><button className="icon-btn"><MoreHorizontal size={18}/></button></div><div className="donut-wrap"><div className="donut"><div><b>128</b><small>Total</small></div></div></div><div className="status-list"><div><span><i className="dot yellow"/>Completed</span><b>72% <small>92</small></b></div><div><span><i className="dot blue"/>In progress</span><b>19% <small>24</small></b></div><div><span><i className="dot pale"/>Pending</span><b>9% <small>12</small></b></div></div></section></div>
      <section className="card table-card"><div className="card-heading"><div><h2>Recent assessment activity</h2><p>Keep track of your latest candidate assignments</p></div><button className="text-btn" onClick={()=>changePage('candidates')}>View all candidates <ArrowRight size={14}/></button></div><CandidateTable rows={candidates.slice(0,4)} onSelect={c=>{setSelected(c);setModal('candidate')}}/></section>
      <div className="bottom-grid"><section className="card"><div className="card-heading"><div><h2>Needs your attention</h2><p>Items that may need a follow-up</p></div><Badge tone="warning">3 items</Badge></div><div className="attention-list"><button onClick={()=>changePage('results')}><span className="attention-icon amber"><FileCheck2 size={17}/></span><span><b>3 assessments awaiting review</b><small>Line Manager evaluation required</small></span><ChevronRight size={17}/></button><button onClick={()=>changePage('candidates')}><span className="attention-icon red"><Clock3 size={17}/></span><span><b>1 assessment due today</b><small>Thanawat K. · IT Support Specialist</small></span><ChevronRight size={17}/></button><button onClick={()=>changePage('library')}><span className="attention-icon blue"><BookOpen size={17}/></span><span><b>1 test needs review</b><small>Leadership Assessment · Version 0.9</small></span><ChevronRight size={17}/></button></div></section><section className="card quick-card"><div className="card-heading"><div><h2>Quick actions</h2><p>Common tasks, right at your fingertips</p></div></div><div className="quick-actions"><button onClick={()=>setModal('assignment')}><span><Plus size={17}/></span><b>Assign a test</b><small>Invite a candidate</small></button><button onClick={()=>changePage('library')}><span><Library size={17}/></span><b>Browse library</b><small>Find an assessment</small></button><button onClick={()=>changePage('mapping')}><span><BriefcaseBusiness size={17}/></span><b>Job mapping</b><small>Review role templates</small></button></div></section></div>
    </>}
    {page==='candidates'&&<><SectionTitle eyebrow="RECRUITMENT PIPELINE" title="Candidates" description="Manage candidate assessments, invitations and progress." action={<button className="btn primary" onClick={()=>setModal('assignment')}><Plus size={16}/> Assign assessment</button>}/><div className="metric-grid compact"><Metric label="All candidates" value={candidates.length} delta="+4" sub="this month" icon={Users}/><Metric label="In progress" value={candidates.filter(c=>c.status==='In progress').length} delta="Active" sub="currently testing" icon={Clock3}/><Metric label="Pending review" value={candidates.filter(c=>c.status==='Pending review').length} delta="Needs action" sub="from Line Manager" icon={FileCheck2}/><Metric label="Completed" value={candidates.filter(c=>c.status==='Completed').length} delta="Closed" sub="all tests submitted" icon={CheckCircle2}/></div><div className="card table-card"><div className="toolbar"><div className="filter-tabs">{['All','Not started','In progress','Pending review','Completed'].map(x=><button className={filter===x?'selected':''} onClick={()=>setFilter(x)} key={x}>{x}</button>)}</div><button className="btn secondary small" onClick={()=>toast('CSV export is planned for the backend phase.')}><Download size={14}/> Export</button></div><CandidateTable rows={filteredCandidates} onSelect={c=>{setSelected(c);setModal('candidate')}}/></div></>}
    {page==='assignments'&&<><SectionTitle eyebrow="ASSESSMENT DELIVERY" title="Test assignments" description="Create, send and monitor assessment invitations." action={<button className="btn primary" onClick={()=>setModal('assignment')}><Plus size={16}/> New assignment</button>}/><div className="assignment-steps card"><div className="step-line"><span className="step-active">1</span><div><b>Select candidate</b><small>Choose who will take the assessment</small></div></div><ArrowRight/><div className="step-line"><span>2</span><div><b>Choose tests</b><small>Build an assessment package</small></div></div><ArrowRight/><div className="step-line"><span>3</span><div><b>Send invitation</b><small>Set deadline and notify candidate</small></div></div></div><div className="card table-card"><div className="card-heading"><div><h2>Recent assignments</h2><p>All assessment invitations in the system</p></div></div><CandidateTable rows={candidates} onSelect={c=>{setSelected(c);setModal('candidate')}}/></div></>}
    {page==='results'&&<><SectionTitle eyebrow="SCORING & EVALUATION" title="Results & evaluation" description="Review submitted work and track assessment outcomes."/><div className="metric-grid compact"><Metric label="Awaiting review" value="3" delta="2 due soon" sub="manual evaluation" icon={FileCheck2}/><Metric label="Auto-scored" value="86" delta="100%" sub="scoring completed" icon={Gauge}/><Metric label="Average score" value="82%" delta="+4.2%" sub="this quarter" icon={Activity}/><Metric label="Evaluated" value="34" delta="This month" sub="manual reviews" icon={CheckCircle2}/></div><div className="card table-card"><div className="card-heading"><div><h2>Pending Line Manager review</h2><p>Submitted assessments that require manual scoring</p></div><Badge tone="warning">3 pending</Badge></div><div className="review-list">{reviews.map(r=><div className="review-row" key={r.id}><div className="file-icon"><FileText size={19}/></div><div className="review-main"><b>{r.test}</b><span>{r.candidate} · {r.role}</span><small>Submitted {r.submitted} · Recruiter: {r.recruiter}</small></div><Badge tone={r.due==='Overdue'?'danger':r.due==='Today'?'warning':'info'}>{r.due}</Badge><button className="btn secondary small" onClick={()=>startReview(r)}>Review <ArrowRight size={14}/></button></div>)}</div></div></>}
    {page==='library'&&<><SectionTitle eyebrow="CENTRAL REPOSITORY" title="Test library" description="A single source of truth for every assessment across the organization." action={<button className="btn primary" onClick={()=>setModal('new-test')}><Plus size={16}/> Add new test</button>}/><div className="library-summary"><div><b>{tests.length}</b><span>Total tests</span></div><div><b>{tests.filter(t=>t.status==='Active').length}</b><span>Active</span></div><div><b>{new Set(tests.map(t=>t.department)).size}</b><span>Departments</span></div><div><b>{new Set(tests.map(t=>t.category)).size}</b><span>Categories</span></div></div><div className="card table-card"><div className="library-toolbar"><div className="filter-tabs">{['All','Soft Skills','Functional Skills','Technical Skills','General Aptitude'].map(c=><button className={libraryCategory===c?'selected':''} onClick={()=>setLibraryCategory(c)} key={c}>{c}</button>)}</div><button className="btn secondary small" onClick={()=>toast('Advanced filters will be available in a later iteration.')}><Filter size={14}/> Filters</button></div><div className="test-grid">{filteredTests.map(t=><div className="test-card" key={t.id}><div className="test-card-top"><span className={`test-symbol ${t.category==='Soft Skills'?'violet':t.category==='Technical Skills'?'blue':t.category==='General Aptitude'?'green':''}`}>{t.category==='Technical Skills'?<Zap size={18}/>:t.category==='Soft Skills'?<Users size={18}/>:t.category==='General Aptitude'?<Sparkles size={18}/>:<FileSpreadsheet size={18}/>}</span><Badge tone={statusClass(t.status)}>{t.status}</Badge></div><div className="test-cat">{t.category}</div><h3>{t.name}</h3><p>{t.competency} · {t.department}</p><div className="test-meta"><span><Clock3 size={13}/>{t.duration}</span><span><FileText size={13}/>{t.format}</span></div><div className="test-card-foot"><span>v{t.version} · {t.usage} uses</span><button className="text-btn" onClick={()=>{setSelected(t);setModal('test-detail')}}>View details <ArrowRight size={13}/></button></div></div>)}</div>{filteredTests.length===0&&<div className="empty">No tests match your search.</div>}</div></>}
    {page==='mapping'&&<><SectionTitle eyebrow="JOB & COMPETENCY FRAMEWORK" title="Job mapping" description="Connect roles, competencies and recommended assessments." action={<button className="btn secondary" onClick={()=>toast('Mapping editor is planned for the next iteration.')}><Settings2 size={15}/> Manage framework</button>}/><div className="mapping-intro"><div className="mapping-illustration"><Building2 size={25}/></div><div><b>Build consistent assessment packages by role</b><p>Use role-based templates to help Recruiters and Line Managers select the right assessments for each vacancy.</p></div></div><div className="job-grid">{jobs.map((j,i)=><div className="card job-card" key={j.role}><div className="job-top"><div><span className="test-cat">{j.department.toUpperCase()}</span><h3>{j.role}</h3><p>{j.level}</p></div><button className="icon-btn" onClick={()=>toast('Role template editor is coming soon.')}><MoreHorizontal size={18}/></button></div><div className="competency-label">KEY COMPETENCIES</div><div className="chips">{j.competency.map(c=><span key={c}>{c}</span>)}</div><div className="competency-label">RECOMMENDED ASSESSMENTS <b>{j.required.length}</b></div><div className="mapped-tests">{j.required.map(t=><div key={t}><CheckCircle2 size={15}/>{t}</div>)}</div><div className="job-foot"><span>{j.usage} assignments using this template</span><button className="text-btn" onClick={()=>{setAssignmentRole(j.role);setSelectedTests(tests.filter(t=>j.required.includes(t.name)).map(t=>t.id));setModal('assignment')}}>Use template <ArrowRight size={13}/></button></div></div>)}</div></>}
    {page==='reports'&&<><SectionTitle eyebrow="ASSESSMENT INTELLIGENCE" title="Reports & insights" description="Understand assessment volume, completion and candidate performance." action={<button className="btn secondary" onClick={()=>toast('Report export will be connected in Phase 3.')}><Download size={15}/> Export report</button>}/><div className="metric-grid"><Metric label="Assessments sent" value="128" delta="12.8%" sub="vs. last month" icon={Mail}/><Metric label="Completion rate" value="91.4%" delta="2.6%" sub="vs. last month" icon={CheckCircle2}/><Metric label="Average completion" value="2.4 days" delta="0.3 days" sub="faster than last month" icon={Clock3}/><Metric label="Average score" value="82%" delta="4.2%" sub="vs. last quarter" icon={Gauge}/></div><div className="dashboard-grid"><div className="card"><div className="card-heading"><div><h2>Assessments by department</h2><p>Distribution of assessments sent</p></div></div><div className="horizontal-bars">{[['Finance',38],['IT',31],['Customer Service',26],['Sales',19],['HR',14]].map(([n,v])=><div key={n}><div><span>{n}</span><b>{v}</b></div><Progress value={v/40*100}/></div>)}</div></div><div className="card"><div className="card-heading"><div><h2>Score distribution</h2><p>Completed assessments</p></div></div><div className="score-distribution">{[['90–100',22],['80–89',34],['70–79',27],['Below 70',17]].map(([n,v])=><div key={n}><div className="score-number">{v}%</div><Progress value={v}/><small>{n}</small></div>)}</div></div></div><div className="card table-card"><div className="card-heading"><div><h2>Recruiter activity</h2><p>Assessment delivery and completion by owner</p></div></div><table className="data-table"><thead><tr><th>Recruiter</th><th>Assigned</th><th>Completed</th><th>Completion rate</th><th>Pending review</th></tr></thead><tbody>{[['Pimchanok',42,38,'90%',2],['Anupong',36,32,'89%',1],['Sirin',28,25,'89%',0],['Worawan',22,20,'91%',0]].map(r=><tr key={r[0]}>{r.map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody></table></div></>}
    {page==='users'&&<><SectionTitle eyebrow="ACCESS CONTROL" title="User access" description="Manage platform roles and workspace permissions." action={<button className="btn primary" onClick={()=>toast('User invitations will be enabled when Supabase Auth is connected.')}><Plus size={16}/> Invite user</button>}/><div className="access-grid">{[['HR Admin','Full platform access','3 users',ShieldCheck],['Recruiter','Candidate & assignment management','12 users',UserRound],['Line Manager','Test library & candidate evaluation','38 users',BriefcaseBusiness],['Candidate','Assigned assessments only','Invitation-based',GraduationCap]].map(([n,d,c,I])=><div className="card access-card" key={n}><div className="access-icon"><I size={20}/></div><h3>{n}</h3><p>{d}</p><div><span>{c}</span><Badge tone="success">Role active</Badge></div></div>)}</div><div className="card note-card"><ShieldCheck size={19}/><div><b>Security by design</b><p>Production access will be enforced through Supabase Authentication and Row Level Security. Candidate accounts will be invitation-only and scoped to their own assignments.</p></div></div></>}
    {page==='candidate-home'&&<CandidateHome tab={candidateTab} setTab={setCandidateTab} start={()=>{setTestStarted(false);setTestSubmitted(false);setTestAnswer('');setModal('take-test')}} toast={toast}/>}
    {page==='candidate-history'&&<><SectionTitle eyebrow="CANDIDATE PORTAL" title="Assessment history" description="A record of assessments you have submitted."/><div className="card table-card"><div className="review-list">{[{name:'Excel Advanced Assessment',date:'12 Dec 2026',score:'86%',status:'Completed'},{name:'Analytical Thinking',date:'12 Dec 2026',score:'90%',status:'Completed'},{name:'Business Case Study',date:'15 Dec 2026',score:'Pending',status:'Pending review'}].map(x=><div className="review-row" key={x.name}><div className="file-icon"><FileCheck2 size={18}/></div><div className="review-main"><b>{x.name}</b><small>Submitted {x.date}</small></div><b>{x.score}</b><Badge>{x.status}</Badge></div>)}</div></div></>}
    {page==='lm-home'&&<><SectionTitle eyebrow="LINE MANAGER WORKSPACE" title="Assessment overview" description="Review candidate assessments and explore role-relevant tests." action={<button className="btn secondary" onClick={()=>changePage('lm-library')}><Library size={15}/> Explore test library</button>}/><div className="metric-grid"><Metric label="Pending reviews" value="3" delta="1 overdue" sub="needs your attention" icon={FileCheck2}/><Metric label="Reviewed this month" value="18" delta="+6" sub="assessments evaluated" icon={CheckCircle2}/><Metric label="Tests available" value={tests.length} delta="Across teams" sub="in central library" icon={Library}/><Metric label="Role templates" value={jobs.length} delta="Mapped" sub="job assessment packages" icon={BriefcaseBusiness}/></div><div className="card table-card"><div className="card-heading"><div><h2>Pending evaluations</h2><p>Assessments submitted by candidates</p></div><button className="text-btn" onClick={()=>changePage('lm-reviews')}>View all <ArrowRight size={14}/></button></div><div className="review-list">{reviews.map(r=><div className="review-row" key={r.id}><div className="file-icon"><FileText size={18}/></div><div className="review-main"><b>{r.test}</b><span>{r.candidate} · {r.role}</span><small>Submitted {r.submitted}</small></div><Badge tone={r.due==='Overdue'?'danger':'warning'}>{r.due}</Badge><button className="btn secondary small" onClick={()=>startReview(r)}>Review</button></div>)}</div></div></>}
    {page==='lm-reviews'&&<><SectionTitle eyebrow="EVALUATION QUEUE" title="Pending reviews" description="Evaluate subjective responses and uploaded assignments."/><div className="card table-card"><div className="review-list">{reviews.map(r=><div className="review-row" key={r.id}><div className="file-icon"><FileText size={18}/></div><div className="review-main"><b>{r.test}</b><span>{r.candidate} · {r.role}</span><small>Submitted {r.submitted} · Recruiter {r.recruiter}</small></div><Badge tone={r.due==='Overdue'?'danger':'warning'}>{r.due}</Badge><button className="btn primary small" onClick={()=>startReview(r)}>Evaluate <ArrowRight size={14}/></button></div>)}</div></div></>}
    {page==='lm-library'&&<><SectionTitle eyebrow="ASSESSMENT DISCOVERY" title="Test explorer" description="Explore assessments by department, skill and competency."/><div className="card table-card"><div className="test-grid">{tests.map(t=><div className="test-card" key={t.id}><div className="test-card-top"><span className="test-symbol"><BookOpen size={18}/></span><Badge>{t.category}</Badge></div><h3>{t.name}</h3><p>{t.department} · {t.competency}</p><div className="test-meta"><span><Clock3 size={13}/>{t.duration}</span><span>{t.level}</span></div><div className="test-card-foot"><span>{t.usage} uses</span><button className="text-btn" onClick={()=>{setSelected(t);setModal('test-detail')}}>Details <ArrowRight size={13}/></button></div></div>)}</div></div></>}
  </main><footer className="footer"><span>© 2026 Assessment Center</span><span>Prototype v0.1 · Mock data environment</span><span><span className="online-dot"/> All systems operational</span></footer></div>
  {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal('')}}><div className={`modal ${modal==='take-test'?'test-modal':''}`}><div className="modal-head"><div><div className="eyebrow">{modal==='assignment'?'NEW ASSESSMENT':modal==='review'?'MANUAL EVALUATION':modal==='take-test'?'ASSESSMENT IN PROGRESS':'ASSESSMENT DETAILS'}</div><h2>{modal==='assignment'?'Create assessment assignment':modal==='review'?'Evaluate submission':modal==='take-test'?'Analytical Thinking':'Details'}</h2></div><button className="icon-btn" onClick={()=>setModal('')}><X size={19}/></button></div>
    {modal==='assignment'&&<div className="modal-body"><div className="form-grid"><label>Candidate name<input value={assignmentName} onChange={e=>setAssignmentName(e.target.value)} placeholder="e.g. Nattaya S."/></label><label>Candidate email<input type="email" value={assignmentEmail} onChange={e=>setAssignmentEmail(e.target.value)} placeholder="name@email.com"/></label><label className="full">Job position<select value={assignmentRole} onChange={e=>{setAssignmentRole(e.target.value);const job=jobs.find(j=>j.role===e.target.value);setSelectedTests(tests.filter(t=>job?.required.includes(t.name)).map(t=>t.id));}}>{jobs.map(j=><option key={j.role}>{j.role}</option>)}</select></label></div><div className="modal-section-title"><div><b>Select assessments</b><small>Choose the tests to include in this package.</small></div><Badge tone="info">{selectedTests.length} selected</Badge></div><div className="select-test-list">{tests.filter(t=>t.status==='Active').map(t=><label key={t.id} className="select-test"><input type="checkbox" checked={selectedTests.includes(t.id)} onChange={()=>toggleTest(t.id)}/><span><b>{t.name}</b><small>{t.category} · {t.duration} · {t.scoring}</small></span><span className="check-custom"><Check size={13}/></span></label>)}</div><div className="form-grid"><label>Submission deadline<input type="date" defaultValue="2026-12-22"/></label><label>Invitation channel<select defaultValue="Email invitation"><option>Email invitation</option><option>Copy secure link</option></select></label></div><div className="modal-note"><ShieldCheck size={16}/> Candidate will receive access to assigned tests only. Invitation delivery is simulated in this prototype.</div></div>}
    {modal==='review'&&<div className="modal-body"><div className="submission-summary"><div className="file-icon"><FileText size={20}/></div><div><b>{selected?.test}</b><small>{selected?.candidate} · {selected?.role}</small><small>Submitted {selected?.submitted}</small></div></div><div className="sample-answer"><div className="eyebrow">CANDIDATE RESPONSE · MOCK CONTENT</div><p>“I would first clarify the business objective and identify the key drivers behind the current performance. Then I would validate the available data, prioritize the opportunities by expected impact, and propose an action plan with measurable outcomes.”</p></div><label className="form-label">Evaluation score (0–100)<input type="number" min="0" max="100" value={reviewScore} onChange={e=>setReviewScore(e.target.value)} placeholder="Enter score"/></label><label className="form-label">Feedback<textarea rows="4" value={reviewComment} onChange={e=>setReviewComment(e.target.value)} placeholder="Add evaluation notes for the recruiter..."/></label><div className="modal-note"><ShieldCheck size={16}/> Your evaluation will be visible to the assigned Recruiter. This demo does not persist data.</div></div>}
    {modal==='take-test'&&<div className="modal-body">{!testSubmitted?<><div className="test-instructions"><div className="instruction-timer"><Clock3 size={17}/><b>29:48</b><span>remaining</span></div><p>This assessment contains 20 questions. Choose the best answer for each question. Your responses are submitted when you finish.</p><div className="instruction-pills"><span>20 questions</span><span>30 minutes</span><span>Auto-scored</span></div></div>{!testStarted?<button className="btn primary full-btn" onClick={()=>setTestStarted(true)}>Start assessment <ArrowRight size={15}/></button>:<><div className="question-count">QUESTION 01 <span>OF 20</span></div><h3 className="question-title">A project is behind schedule. What should you do first?</h3><div className="answer-options">{['Immediately ask the team to work overtime.','Review the project plan and identify the root cause.','Escalate the issue to senior management.','Reduce the scope without consulting stakeholders.'].map((a,i)=><label key={a} className={`answer-option ${testAnswer===a?'chosen':''}`}><input type="radio" name="answer" checked={testAnswer===a} onChange={()=>setTestAnswer(a)}/><span>{String.fromCharCode(65+i)}</span>{a}</label>)}</div><div className="test-bottom"><span>1 of 20 answered</span><button className="btn primary" disabled={!testAnswer} onClick={()=>setTestSubmitted(true)}>Submit demo answer <ArrowRight size={14}/></button></div></>}</>:<div className="submitted-state"><div className="submitted-icon"><CheckCircle2 size={34}/></div><h3>Assessment submitted</h3><p>Your response has been recorded in this prototype. No real score has been calculated.</p><button className="btn primary" onClick={()=>{setModal('');toast('Demo assessment submitted.')}}>Back to my assessments</button></div>}</div>}
    {modal==='test-detail'&&<div className="modal-body"><div className="detail-hero"><span className="test-symbol"><FileSpreadsheet size={22}/></span><div><h3>{selected?.name}</h3><p>{selected?.category} · {selected?.department}</p></div></div><div className="detail-grid">{[['Competency',selected?.competency],['Duration',selected?.duration],['Format',selected?.format],['Difficulty',selected?.level],['Scoring',selected?.scoring],['Version',selected?.version]].map(x=><div key={x[0]}><small>{x[0]}</small><b>{x[1]}</b></div>)}</div><div className="modal-note"><InfoIcon/> Test metadata is illustrative. Test content, ownership and validity require HR / department review before production use.</div></div>}
    <div className="modal-actions">{modal==='assignment'?<><button className="btn secondary" onClick={()=>setModal('')}>Cancel</button><button className="btn primary" onClick={createAssignment}>Create & send invitation <ArrowRight size={15}/></button></>:modal==='review'?<><button className="btn secondary" onClick={()=>setModal('')}>Cancel</button><button className="btn primary" disabled={!reviewScore||Number(reviewScore)<0||Number(reviewScore)>100} onClick={finishReview}>Save evaluation <Check size={15}/></button></>:modal==='test-detail'?<button className="btn secondary" onClick={()=>setModal('')}>Close</button>:modal==='take-test'?null:<button className="btn secondary" onClick={()=>setModal('')}>Close</button>}</div>
  </div></div>}
  {modal==='candidate'&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal('')}}><div className="modal"><div className="modal-head"><div><div className="eyebrow">CANDIDATE PROFILE</div><h2>{selected?.name}</h2></div><button className="icon-btn" onClick={()=>setModal('')}><X size={19}/></button></div><div className="modal-body"><div className="candidate-detail-head"><div className="avatar large">{selected?.name?.split(' ').map(x=>x[0]).join('').slice(0,2)}</div><div><b>{selected?.role}</b><small>{selected?.department} · {selected?.id}</small><Badge>{selected?.status}</Badge></div></div><div className="detail-grid">{[['Recruiter',selected?.recruiter],['Assigned',selected?.assigned],['Deadline',selected?.due],['Assessment package',`${selected?.tests} tests`],['Completed',`${selected?.completed}/${selected?.tests}`],['Overall score',selected?.score]].map(x=><div key={x[0]}><small>{x[0]}</small><b>{x[1]}</b></div>)}</div><div className="modal-note"><Mail size={16}/> Candidate invitation and notification history will appear here when email integration is enabled.</div></div><div className="modal-actions"><button className="btn secondary" onClick={()=>setModal('')}>Close</button><button className="btn primary" onClick={()=>{setModal('assignment');setAssignmentName(selected?.name||'')}}>Create new assignment</button></div></div></div>}
  {notice&&<div className="toast"><CheckCircle2 size={17}/>{notice}</div>}
  </div>;
}
function pageLabel(p){return ({overview:'Overview',candidates:'Candidates',assignments:'Test assignments',results:'Results & evaluation',library:'Test library',mapping:'Job mapping',reports:'Reports',users:'User access','candidate-home':'My assessments','candidate-history':'Assessment history','lm-home':'Overview','lm-reviews':'Pending reviews','lm-library':'Test explorer'})[p]||'Overview'}
function InfoIcon(){return <CircleHelp size={16}/>}
function CandidateTable({rows,onSelect}){return <div className="table-scroll"><table className="data-table"><thead><tr><th>Candidate</th><th>Position</th><th>Recruiter</th><th>Progress</th><th>Status</th><th>Score</th><th></th></tr></thead><tbody>{rows.map(c=><tr key={c.id}><td><div className="candidate-cell"><div className="avatar">{c.name.split(' ').map(x=>x[0]).join('').slice(0,2)}</div><div><b>{c.name}</b><small>{c.id}</small></div></div></td><td><span className="position-cell">{c.role}</span><small className="dept-cell">{c.department}</small></td><td>{c.recruiter}</td><td><div className="progress-cell"><Progress value={c.completed/c.tests*100}/><small>{c.completed}/{c.tests}</small></div></td><td><Badge>{c.status}</Badge></td><td><b>{c.score}</b></td><td><button className="icon-btn" onClick={()=>onSelect(c)}><ChevronRight size={17}/></button></td></tr>)}</tbody></table>{rows.length===0&&<div className="empty">No candidates found.</div>}</div>}
function CandidateHome({tab,setTab,start,toast}){return <><SectionTitle eyebrow="CANDIDATE PORTAL · WELCOME BACK" title="Hello, Nattaya" description="Your assessment activities for Senior Financial Analyst."/><div className="candidate-welcome"><div><div className="eyebrow">YOUR APPLICATION</div><h2>Senior Financial Analyst</h2><p>Finance Department · Candidate ID CA-26041</p><div className="welcome-meta"><span><BriefcaseBusiness size={14}/> Full-time</span><span><CalendarIcon/> Applied 08 Dec 2026</span></div></div><div className="welcome-art"><ClipboardCheck size={54}/></div></div><div className="candidate-progress"><div><b>Assessment progress</b><span>3 of 3 completed</span></div><Progress value={100}/><small>All assigned assessments have been submitted. Thank you!</small></div><div className="candidate-tabs">{['To do','Completed'].map(t=><button className={tab===t?'active':''} onClick={()=>setTab(t)} key={t}>{t}</button>)}</div>{tab==='To do'?<div className="empty-card"><div className="empty-check"><CheckCircle2 size={28}/></div><h3>You’re all caught up</h3><p>There are no pending assessments at the moment.</p><button className="btn secondary small" onClick={()=>setTab('Completed')}>View completed assessments</button></div>:<div className="candidate-test-list">{[{name:'Excel Advanced Assessment',detail:'45 minutes · 25 questions',date:'Submitted 12 Dec 2026',score:'86%'},{name:'Analytical Thinking',detail:'30 minutes · 20 questions',date:'Submitted 12 Dec 2026',score:'90%'},{name:'Business Case Study',detail:'File upload · 24 hours',date:'Submitted 15 Dec 2026',score:'Pending'}].map(t=><div className="candidate-test" key={t.name}><div className="file-icon"><FileCheck2 size={19}/></div><div><b>{t.name}</b><small>{t.detail}</small><small>{t.date}</small></div><div className="candidate-test-score"><Badge tone="success">Submitted</Badge><b>{t.score}</b></div></div>)}</div>}</>}
function CalendarIcon(){return <Clock3 size={14}/>}
