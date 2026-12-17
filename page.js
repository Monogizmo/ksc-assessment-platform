'use client';
import { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, BookOpen, BriefcaseBusiness, Building2, Check, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, ClipboardCheck, Clock3, Download, FileCheck2, FileSpreadsheet, FileText, Filter, Gauge, GraduationCap, LayoutDashboard, Library, Mail, MoreHorizontal, Plus, Search, Settings2, ShieldCheck, Sparkles, Users, UserRound, X, Zap, UploadCloud, Trash2 } from 'lucide-react';
import { tests as initialTests, candidates as initialCandidates, reviews, jobs } from '../../lib/mock-data';
import { createClient } from '../../lib/supabase/client';
import MasterDataSettings from '../../components/MasterDataSettings';
import '../sidebar-fix.css';
import '../ui-extras.css';

const DEMO_PAGES = ['overview', 'candidates', 'assignments', 'results', 'mapping', 'reports', 'users'];

const navGroups = [
  { label:'WORKSPACE', items:[['Overview','overview',LayoutDashboard],['Candidates','candidates',Users],['Test assignments','assignments',ClipboardCheck],['Results & evaluation','results',FileCheck2]] },
  { label:'ASSESSMENT MANAGEMENT', items:[['Test library','library',Library],['Job mapping','mapping',BriefcaseBusiness]] },
  { label:'INSIGHTS & ADMIN', items:[['Reports','reports',Activity],['User access','users',ShieldCheck],['Settings','settings',Settings2]] },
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
  const [libraryRefresh, setLibraryRefresh] = useState(0);
  const [candidates,setCandidates] = useState(initialCandidates);
  const [query,setQuery] = useState('');
  const [filter,setFilter] = useState('All');
  const [modal,setModal] = useState('');
  const [selected,setSelected] = useState(null);
  const [notice,setNotice] = useState('');
  const [candidateTab,setCandidateTab] = useState('To do');
  const [today,setToday] = useState('');
  const [greeting,setGreeting] = useState('Welcome back');
  useEffect(()=>{
    const now = new Date();
    setToday(now.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).toUpperCase());
    const h = now.getHours();
    setGreeting(h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');
  },[]);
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

        const { data: testsData, error: testsError } = await supabase
          .from('tests')
          .select('id, test_code, name, description, test_category, primary_organization_unit_id, owner_name, status, current_version_id')
          .order('name');

        if (testsError) throw testsError;

        const rows = testsData || [];
        const versionIds = [...new Set(rows.map(row => row.current_version_id).filter(Boolean))];
        const organizationIds = [...new Set(rows.map(row => row.primary_organization_unit_id).filter(Boolean))];

        let versionsData = [];
        let componentsData = [];
        let organizationData = [];

        if (versionIds.length) {
          const { data, error } = await supabase
            .from('test_versions')
            .select('id, test_id, version_number, status')
            .in('id', versionIds);
          if (error) throw error;
          versionsData = data || [];

          const { data: componentRows, error: componentError } = await supabase
            .from('test_components')
            .select('id, test_version_id, name, component_type, delivery_format, duration_minutes, question_count, scoring_method, sort_order')
            .in('test_version_id', versionIds)
            .order('sort_order');
          if (componentError) throw componentError;
          componentsData = componentRows || [];
        }

        if (organizationIds.length) {
          const { data, error } = await supabase
            .from('organization_units')
            .select('id, name')
            .in('id', organizationIds);
          if (error) throw error;
          organizationData = data || [];
        }

        const mappedTests = rows.map(test => {
          const version = versionsData.find(item => item.id === test.current_version_id);
          const components = componentsData.filter(item => item.test_version_id === test.current_version_id);
          const organization = organizationData.find(item => item.id === test.primary_organization_unit_id);
          const durations = components.map(item => item.duration_minutes).filter(value => Number.isFinite(value));
          const formats = [...new Set(components.map(item => item.delivery_format).filter(Boolean))];
          const scoringMethods = [...new Set(components.map(item => item.scoring_method).filter(Boolean))];

          return {
            id: test.id,
            code: test.test_code,
            name: test.name,
            category: test.test_category || 'Uncategorized',
            department: organization?.name || 'Not specified',
            competency: 'Not mapped',
            duration: durations.length ? `${durations.reduce((sum, value) => sum + value, 0)} min` : 'Not specified',
            format: formats.length ? formats.join(', ') : 'Not specified',
            scoring: scoringMethods.length ? scoringMethods.join(' / ') : 'Not specified',
            version: version?.version_number || '—',
            status: ({ ACTIVE: 'Active', DRAFT: 'Draft', INACTIVE: 'Inactive', ARCHIVED: 'Archived' })[test.status] || test.status || 'Unknown',
            usage: 'Not tracked',
            level: 'Not specified',
            description: test.description || '',
            owner: test.owner_name || 'Not specified',
            componentCount: components.length
          };
        });

        if (!cancelled) setLibraryTests(mappedTests);
      } catch (error) {
        console.error('Failed to load Test Library:', error);
        if (!cancelled) setLibraryError(error.message || 'Unable to load Test Library.');
      } finally {
        if (!cancelled) setLibraryLoading(false);
      }
    }

    loadLibraryTests();
    return () => { cancelled = true; };
  }, [libraryRefresh]);

  const filteredTests = useMemo(
    () => libraryTests.filter(test =>
      (libraryCategory === 'All' || test.category === libraryCategory) &&
      (`${test.name} ${test.department} ${test.competency} ${test.code}`).toLowerCase().includes(query.toLowerCase())
    ),
    [libraryTests, libraryCategory, query]
  );

  const libraryCategories = useMemo(
    () => ['All', ...new Set(libraryTests.map(test => test.category).filter(Boolean))],
    [libraryTests]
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
    <div className="sidebar-nav">
      {workspace==='HR Workspace'
        ? navGroups.map(g=>(
            <div className="nav-group" key={g.label}>
              <div className="nav-label">{g.label}</div>
              {g.items.map(([label,id,Icon])=>(
                <button key={id} className={`nav-item ${page===id?'active':''}`} onClick={()=>changePage(id)}>
                  <Icon size={17}/><span>{label}</span>{id==='results'&&<em>3</em>}
                </button>
              ))}
            </div>
          ))
        : workspace==='Candidate Portal'
          ? <div className="nav-group">
              <div className="nav-label">MY ASSESSMENT</div>
              <button className={`nav-item ${page==='candidate-home'?'active':''}`} onClick={()=>changePage('candidate-home')}><ClipboardCheck size={17}/>My assessments</button>
              <button className={`nav-item ${page==='candidate-history'?'active':''}`} onClick={()=>changePage('candidate-history')}><Clock3 size={17}/>Assessment history</button>
            </div>
          : <div className="nav-group">
              <div className="nav-label">LINE MANAGER</div>
              <button className={`nav-item ${page==='lm-home'?'active':''}`} onClick={()=>changePage('lm-home')}><LayoutDashboard size={17}/>Overview</button>
              <button className={`nav-item ${page==='lm-reviews'?'active':''}`} onClick={()=>changePage('lm-reviews')}><FileCheck2 size={17}/>Pending reviews<em>3</em></button>
              <button className={`nav-item ${page==='lm-library'?'active':''}`} onClick={()=>changePage('lm-library')}><Library size={17}/>Test explorer</button>
            </div>
      }
    </div>
    <div className="sidebar-bottom">
      <button className="help-link" onClick={()=>toast('Help center is planned for a future release.')}>
        <span className="help-link-icon"><CircleHelp size={16}/></span>
        <span>Help &amp; guide</span>
        <ArrowRight size={13}/>
      </button>
      <div className="profile-mini">
        <div className="avatar">AP</div>
        <div><b>Authorized user</b><small>HR workspace access</small></div>
        <MoreHorizontal size={18}/>
      </div>
    </div>
  </aside>;

  const topbar = <header className="topbar"><button className="icon-btn hamburger" onClick={()=>setMobileNav(true)}>☰</button><div className="breadcrumb">Workspace <ChevronRight size={14}/><b>{pageLabel(page)}</b></div><div className="top-actions"><div className="searchbox"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search anything..."/></div><button className="icon-btn notification" onClick={()=>toast('You are all caught up.')}><Bell size={18}/><i/></button><div className="top-avatar">AP</div></div></header>;

  return <div className="app-shell">{sidebar}<div className="main-shell">{topbar}<main className="main-content">
    {DEMO_PAGES.includes(page)&&<div className="demo-banner" role="note"><CircleHelp size={18}/><div><b>Demo data.</b> The numbers, names and actions on this page are sample content for design preview and are not connected to the database yet. Live data is available in <b>Test library</b> and <b>Settings</b>.</div></div>}
    {page==='overview'&&<>
      <SectionTitle eyebrow={today || 'TODAY'} title={greeting} description="Here’s what’s happening across your recruitment assessments today." action={<button className="btn primary" onClick={()=>setModal('assignment')}><Plus size={16}/> Create assessment</button>}/>
      <div className="metric-grid"><Metric label="Total assessments" value="128" delta="12.8%" sub="vs. last month" icon={ClipboardCheck}/><Metric label="In progress" value="24" delta="8.2%" sub="candidates testing" icon={Clock3}/><Metric label="Pending review" value="12" delta="3 new" sub="awaiting evaluation" icon={FileCheck2}/><Metric label="Completed" value="92" delta="18.4%" sub="this month" icon={CheckCircle2}/></div>
      <div className="dashboard-grid"><section className="card activity-card"><div className="card-heading"><div><h2>Assessment activity</h2><p>Candidate progress across all active assessments</p></div><button className="text-btn" onClick={()=>changePage('reports')}>View report <ArrowRight size={14}/></button></div><div className="activity-chart"><div className="chart-y"><span>40</span><span>30</span><span>20</span><span>10</span><span>0</span></div><div className="chart-area"><div className="chart-gridlines"><i/><i/><i/><i/><i/></div><div className="bars">{[['Mon',24,15],['Tue',31,18],['Wed',27,13],['Thu',35,22],['Fri',29,16],['Sat',18,9],['Sun',22,12]].map(([d,a,b])=><div className="bar-col" key={d}><div className="bar-pair"><i style={{height:`${a*2.2}px`}}/><i style={{height:`${b*2.2}px`}}/></div><span>{d}</span></div>)}</div></div><div className="chart-legend"><span><i className="legend-yellow"/>Assessments sent</span><span><i className="legend-gray"/>Completed</span></div></div></section>
      <section className="card distribution-card"><div className="card-heading"><div><h2>Assessment status</h2><p>Current candidate pipeline</p></div><button className="icon-btn"><MoreHorizontal size={18}/></button></div><div className="donut-wrap"><div className="donut"><div><b>128</b><small>Total</small></div></div></div><div className="status-list"><div><span><i className="dot yellow"/>Completed</span><b>72% <small>92</small></b></div><div><span><i className="dot blue"/>In progress</span><b>19% <small>24</small></b></div><div><span><i className="dot pale"/>Pending</span><b>9% <small>12</small></b></div></div></section></div>
      <section className="card table-card"><div className="card-heading"><div><h2>Recent assessment activity</h2><p>Keep track of your latest candidate assignments</p></div><button className="text-btn" onClick={()=>changePage('candidates')}>View all candidates <ArrowRight size={14}/></button></div><CandidateTable rows={candidates.slice(0,4)} onSelect={c=>{setSelected(c);setModal('candidate')}}/></section>
      <div className="bottom-grid"><section className="card"><div className="card-heading"><div><h2>Needs your attention</h2><p>Items that may need a follow-up</p></div><Badge tone="warning">3 items</Badge></div><div className="attention-list"><button onClick={()=>changePage('results')}><span className="attention-icon amber"><FileCheck2 size={17}/></span><span><b>3 assessments awaiting review</b><small>Line Manager evaluation required</small></span><ChevronRight size={17}/></button><button onClick={()=>changePage('candidates')}><span className="attention-icon red"><Clock3 size={17}/></span><span><b>1 assessment due today</b><small>Thanawat K. · IT Support Specialist</small></span><ChevronRight size={17}/></button><button onClick={()=>changePage('library')}><span className="attention-icon blue"><BookOpen size={17}/></span><span><b>1 test needs review</b><small>Leadership Assessment · Version 0.9</small></span><ChevronRight size={17}/></button></div></section><section className="card quick-card"><div className="card-heading"><div><h2>Quick actions</h2><p>Common tasks, right at your fingertips</p></div></div><div className="quick-actions"><button onClick={()=>setModal('assignment')}><span><Plus size={17}/></span><b>Assign a test</b><small>Invite a candidate</small></button><button onClick={()=>changePage('library')}><span><Library size={17}/></span><b>Browse library</b><small>Find an assessment</small></button><button onClick={()=>changePage('mapping')}><span><BriefcaseBusiness size={17}/></span><b>Job mapping</b><small>Review role templates</small></button></div></section></div>
    </>}
    {page==='candidates'&&<><SectionTitle eyebrow="RECRUITMENT PIPELINE" title="Candidates" description="Manage candidate assessments, invitations and progress." action={<button className="btn primary" onClick={()=>setModal('assignment')}><Plus size={16}/> Assign assessment</button>}/><div className="metric-grid compact"><Metric label="All candidates" value={candidates.length} delta="+4" sub="this month" icon={Users}/><Metric label="In progress" value={candidates.filter(c=>c.status==='In progress').length} delta="Active" sub="currently testing" icon={Clock3}/><Metric label="Pending review" value={candidates.filter(c=>c.status==='Pending review').length} delta="Needs action" sub="from Line Manager" icon={FileCheck2}/><Metric label="Completed" value={candidates.filter(c=>c.status==='Completed').length} delta="Closed" sub="all tests submitted" icon={CheckCircle2}/></div><div className="card table-card"><div className="toolbar"><div className="filter-tabs">{['All','Not started','In progress','Pending review','Completed'].map(x=><button className={filter===x?'selected':''} onClick={()=>setFilter(x)} key={x}>{x}</button>)}</div><button className="btn secondary small" onClick={()=>toast('CSV export is planned for the backend phase.')}><Download size={14}/> Export</button></div><CandidateTable rows={filteredCandidates} onSelect={c=>{setSelected(c);setModal('candidate')}}/></div></>}
    {page==='assignments'&&<><SectionTitle eyebrow="ASSESSMENT DELIVERY" title="Test assignments" description="Create, send and monitor assessment invitations." action={<button className="btn primary" onClick={()=>setModal('assignment')}><Plus size={16}/> New assignment</button>}/><div className="assignment-steps card"><div className="step-line"><span className="step-active">1</span><div><b>Select candidate</b><small>Choose who will take the assessment</small></div></div><ArrowRight/><div className="step-line"><span>2</span><div><b>Choose tests</b><small>Build an assessment package</small></div></div><ArrowRight/><div className="step-line"><span>3</span><div><b>Send invitation</b><small>Set deadline and notify candidate</small></div></div></div><div className="card table-card"><div className="card-heading"><div><h2>Recent assignments</h2><p>All assessment invitations in the system</p></div></div><CandidateTable rows={candidates} onSelect={c=>{setSelected(c);setModal('candidate')}}/></div></>}
    {page==='results'&&<><SectionTitle eyebrow="SCORING & EVALUATION" title="Results & evaluation" description="Review submitted work and track assessment outcomes."/><div className="metric-grid compact"><Metric label="Awaiting review" value="3" delta="2 due soon" sub="manual evaluation" icon={FileCheck2}/><Metric label="Auto-scored" value="86" delta="100%" sub="scoring completed" icon={Gauge}/><Metric label="Average score" value="82%" delta="+4.2%" sub="this quarter" icon={Activity}/><Metric label="Evaluated" value="34" delta="This month" sub="manual reviews" icon={CheckCircle2}/></div><div className="card table-card"><div className="card-heading"><div><h2>Pending Line Manager review</h2><p>Submitted assessments that require manual scoring</p></div><Badge tone="warning">3 pending</Badge></div><div className="review-list">{reviews.map(r=><div className="review-row" key={r.id}><div className="file-icon"><FileText size={19}/></div><div className="review-main"><b>{r.test}</b><span>{r.candidate} · {r.role}</span><small>Submitted {r.submitted} · Recruiter: {r.recruiter}</small></div><Badge tone={r.due==='Overdue'?'danger':r.due==='Today'?'warning':'info'}>{r.due}</Badge><button className="btn secondary small" onClick={()=>startReview(r)}>Review <ArrowRight size={14}/></button></div>)}</div></div></>}
    {page==='library'&&<><SectionTitle eyebrow="CENTRAL REPOSITORY" title="Test library" description="A single source of truth for every assessment across the organization." action={<button className="btn primary" onClick={()=>setModal('create-test')}><Plus size={16}/> Add new test</button>}/><div className="library-summary"><div><b>{libraryTests.length}</b><span>Total tests</span></div><div><b>{libraryTests.filter(t=>t.status==='Active').length}</b><span>Active</span></div><div><b>{new Set(libraryTests.map(t=>t.department).filter(x=>x!=='Not specified')).size}</b><span>Departments</span></div><div><b>{new Set(libraryTests.map(t=>t.category)).size}</b><span>Categories</span></div></div><div className="card table-card"><div className="library-toolbar"><div className="filter-tabs">{libraryCategories.map(c=><button className={libraryCategory===c?'selected':''} onClick={()=>setLibraryCategory(c)} key={c}>{c}</button>)}</div><button className="btn secondary small" onClick={()=>toast('Advanced filters will be available in a later iteration.')}><Filter size={14}/> Filters</button></div>{libraryLoading ? <div className="empty">Loading Test Library...</div> : libraryError ? <div className="empty">Unable to load Test Library: {libraryError}</div> : libraryTests.length===0 ? <div className="empty"><b>No tests have been added yet.</b><p>The Test Library is connected to the database. Add a test after Test creation and version governance are implemented.</p></div> : <><div className="test-grid">{filteredTests.map(t=><div className="test-card" key={t.id}><div className="test-card-top"><span className={`test-symbol ${t.category==='Soft Skills'?'violet':t.category==='Technical Skills'?'blue':t.category==='General Aptitude'?'green':''}`}>{t.category==='Technical Skills'?<Zap size={18}/>:t.category==='Soft Skills'?<Users size={18}/>:t.category==='General Aptitude'?<Sparkles size={18}/>:<FileSpreadsheet size={18}/>}</span><Badge tone={statusClass(t.status)}>{t.status}</Badge></div><div className="test-cat">{t.category}</div><h3>{t.name}</h3><p>{t.competency} · {t.department}</p><div className="test-meta"><span><Clock3 size={13}/>{t.duration}</span><span><FileText size={13}/>{t.format}</span></div><div className="test-card-foot"><span>v{t.version} · {t.usage} uses</span><button className="text-btn" onClick={()=>{setSelected(t);setModal('test-detail')}}>View details <ArrowRight size={13}/></button></div></div>)}</div>{filteredTests.length===0&&<div className="empty">No tests match your search.</div>}</>}</div></>}
    {page==='mapping'&&<><SectionTitle eyebrow="JOB & COMPETENCY FRAMEWORK" title="Job mapping" description="Connect roles, competencies and recommended assessments." action={<button className="btn secondary" onClick={()=>toast('Mapping editor is planned for the next iteration.')}><Settings2 size={15}/> Manage framework</button>}/><div className="mapping-intro"><div className="mapping-illustration"><Building2 size={25}/></div><div><b>Build consistent assessment packages by role</b><p>Use role-based templates to help Recruiters and Line Managers select the right assessments for each vacancy.</p></div></div><div className="job-grid">{jobs.map((j,i)=><div className="card job-card" key={j.role}><div className="job-top"><div><span className="test-cat">{j.department.toUpperCase()}</span><h3>{j.role}</h3><p>{j.level}</p></div><button className="icon-btn" onClick={()=>toast('Role template editor is coming soon.')}><MoreHorizontal size={18}/></button></div><div className="competency-label">KEY COMPETENCIES</div><div className="chips">{j.competency.map(c=><span key={c}>{c}</span>)}</div><div className="competency-label">RECOMMENDED ASSESSMENTS <b>{j.required.length}</b></div><div className="mapped-tests">{j.required.map(t=><div key={t}><CheckCircle2 size={15}/>{t}</div>)}</div><div className="job-foot"><span>{j.usage} assignments using this template</span><button className="text-btn" onClick={()=>{setAssignmentRole(j.role);setSelectedTests(tests.filter(t=>j.required.includes(t.name)).map(t=>t.id));setModal('assignment')}}>Use template <ArrowRight size={13}/></button></div></div>)}</div></>}
    {page==='reports'&&<><SectionTitle eyebrow="ASSESSMENT INTELLIGENCE" title="Reports & insights" description="Understand assessment volume, completion and candidate performance." action={<button className="btn secondary" onClick={()=>toast('Report export will be connected in Phase 3.')}><Download size={15}/> Export report</button>}/><div className="metric-grid"><Metric label="Assessments sent" value="128" delta="12.8%" sub="vs. last month" icon={Mail}/><Metric label="Completion rate" value="91.4%" delta="2.6%" sub="vs. last month" icon={CheckCircle2}/><Metric label="Average completion" value="2.4 days" delta="0.3 days" sub="faster than last month" icon={Clock3}/><Metric label="Average score" value="82%" delta="4.2%" sub="vs. last quarter" icon={Gauge}/></div><div className="dashboard-grid"><div className="card"><div className="card-heading"><div><h2>Assessments by department</h2><p>Distribution of assessments sent</p></div></div><div className="horizontal-bars">{[['Finance',38],['IT',31],['Customer Service',26],['Sales',19],['HR',14]].map(([n,v])=><div key={n}><div><span>{n}</span><b>{v}</b></div><Progress value={v/40*100}/></div>)}</div></div><div className="card"><div className="card-heading"><div><h2>Score distribution</h2><p>Completed assessments</p></div></div><div className="score-distribution">{[['90–100',22],['80–89',34],['70–79',27],['Below 70',17]].map(([n,v])=><div key={n}><div className="score-number">{v}%</div><Progress value={v}/><small>{n}</small></div>)}</div></div></div><div className="card table-card"><div className="card-heading"><div><h2>Recruiter activity</h2><p>Assessment delivery and completion by owner</p></div></div><table className="data-table"><thead><tr><th>Recruiter</th><th>Assigned</th><th>Completed</th><th>Completion rate</th><th>Pending review</th></tr></thead><tbody>{[['Pimchanok',42,38,'90%',2],['Anupong',36,32,'89%',1],['Sirin',28,25,'89%',0],['Worawan',22,20,'91%',0]].map(r=><tr key={r[0]}>{r.map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody></table></div></>}
    {page==='users'&&<><SectionTitle eyebrow="ACCESS CONTROL" title="User access" description="Manage platform roles and workspace permissions." action={<button className="btn primary" onClick={()=>toast('User invitations will be enabled when Supabase Auth is connected.')}><Plus size={16}/> Invite user</button>}/><div className="access-grid">{[['HR Admin','Full platform access','3 users',ShieldCheck],['Recruiter','Candidate & assignment management','12 users',UserRound],['Line Manager','Test library & candidate evaluation','38 users',BriefcaseBusiness],['Candidate','Assigned assessments only','Invitation-based',GraduationCap]].map(([n,d,c,I])=><div className="card access-card" key={n}><div className="access-icon"><I size={20}/></div><h3>{n}</h3><p>{d}</p><div><span>{c}</span><Badge tone="success">Role active</Badge></div></div>)}</div><div className="card note-card"><ShieldCheck size={19}/><div><b>Security by design</b><p>Production access will be enforced through Supabase Authentication and Row Level Security. Candidate accounts will be invitation-only and scoped to their own assignments.</p></div></div></>}
    {page==='settings'&&<MasterDataSettings toast={toast}/>}
    {page==='candidate-home'&&<CandidateHome tab={candidateTab} setTab={setCandidateTab} start={()=>{setTestStarted(false);setTestSubmitted(false);setTestAnswer('');setModal('take-test')}} toast={toast}/>}
    {page==='candidate-history'&&<><SectionTitle eyebrow="CANDIDATE PORTAL" title="Assessment history" description="A record of assessments you have submitted."/><div className="card table-card"><div className="review-list">{[{name:'Excel Advanced Assessment',date:'12 Dec 2026',score:'86%',status:'Completed'},{name:'Analytical Thinking',date:'12 Dec 2026',score:'90%',status:'Completed'},{name:'Business Case Study',date:'15 Dec 2026',score:'Pending',status:'Pending review'}].map(x=><div className="review-row" key={x.name}><div className="file-icon"><FileCheck2 size={18}/></div><div className="review-main"><b>{x.name}</b><small>Submitted {x.date}</small></div><b>{x.score}</b><Badge>{x.status}</Badge></div>)}</div></div></>}
    {page==='lm-home'&&<><SectionTitle eyebrow="LINE MANAGER WORKSPACE" title="Assessment overview" description="Review candidate assessments and explore role-relevant tests." action={<button className="btn secondary" onClick={()=>changePage('lm-library')}><Library size={15}/> Explore test library</button>}/><div className="metric-grid"><Metric label="Pending reviews" value="3" delta="1 overdue" sub="needs your attention" icon={FileCheck2}/><Metric label="Reviewed this month" value="18" delta="+6" sub="assessments evaluated" icon={CheckCircle2}/><Metric label="Tests available" value={tests.length} delta="Across teams" sub="in central library" icon={Library}/><Metric label="Role templates" value={jobs.length} delta="Mapped" sub="job assessment packages" icon={BriefcaseBusiness}/></div><div className="card table-card"><div className="card-heading"><div><h2>Pending evaluations</h2><p>Assessments submitted by candidates</p></div><button className="text-btn" onClick={()=>changePage('lm-reviews')}>View all <ArrowRight size={14}/></button></div><div className="review-list">{reviews.map(r=><div className="review-row" key={r.id}><div className="file-icon"><FileText size={18}/></div><div className="review-main"><b>{r.test}</b><span>{r.candidate} · {r.role}</span><small>Submitted {r.submitted}</small></div><Badge tone={r.due==='Overdue'?'danger':'warning'}>{r.due}</Badge><button className="btn secondary small" onClick={()=>startReview(r)}>Review</button></div>)}</div></div></>}
    {page==='lm-reviews'&&<><SectionTitle eyebrow="EVALUATION QUEUE" title="Pending reviews" description="Evaluate subjective responses and uploaded assignments."/><div className="card table-card"><div className="review-list">{reviews.map(r=><div className="review-row" key={r.id}><div className="file-icon"><FileText size={18}/></div><div className="review-main"><b>{r.test}</b><span>{r.candidate} · {r.role}</span><small>Submitted {r.submitted} · Recruiter {r.recruiter}</small></div><Badge tone={r.due==='Overdue'?'danger':'warning'}>{r.due}</Badge><button className="btn primary small" onClick={()=>startReview(r)}>Evaluate <ArrowRight size={14}/></button></div>)}</div></div></>}
    {page==='lm-library'&&<><SectionTitle eyebrow="ASSESSMENT DISCOVERY" title="Test explorer" description="Explore assessments by department, skill and competency."/><div className="card table-card"><div className="test-grid">{tests.map(t=><div className="test-card" key={t.id}><div className="test-card-top"><span className="test-symbol"><BookOpen size={18}/></span><Badge>{t.category}</Badge></div><h3>{t.name}</h3><p>{t.department} · {t.competency}</p><div className="test-meta"><span><Clock3 size={13}/>{t.duration}</span><span>{t.level}</span></div><div className="test-card-foot"><span>{t.usage} uses</span><button className="text-btn" onClick={()=>{setSelected(t);setModal('test-detail')}}>Details <ArrowRight size={13}/></button></div></div>)}</div></div></>}
  </main><footer className="footer"><span>© 2026 Assessment Center</span><span>Prototype v0.1 · Test Library connected; other modules use demo data</span><span><span className="online-dot"/> All systems operational</span></footer></div>
  {modal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal('')}}><div className={`modal ${modal==='take-test'?'test-modal':''} ${modal==='create-test'?'create-test-modal':''}`}><div className="modal-head"><div><div className="eyebrow">{modal==='create-test'?'TEST LIBRARY · GOVERNED CREATION':modal==='assignment'?'NEW ASSESSMENT':modal==='review'?'MANUAL EVALUATION':modal==='take-test'?'ASSESSMENT IN PROGRESS':'ASSESSMENT DETAILS'}</div><h2>{modal==='create-test'?'Create new test':modal==='assignment'?'Create assessment assignment':modal==='review'?'Evaluate submission':modal==='take-test'?'Analytical Thinking':'Details'}</h2></div><button className="icon-btn" onClick={()=>setModal('')}><X size={19}/></button></div>
    {modal==='create-test'&&<TestCreateModal toast={toast} onClose={()=>setModal('')} onCreated={()=>{setModal('');setLibraryRefresh(value=>value+1);toast('Test created as Draft. Review its details and complete governance before activation.');}}/>}
    {modal==='assignment'&&<div className="modal-body"><div className="form-grid"><label>Candidate name<input value={assignmentName} onChange={e=>setAssignmentName(e.target.value)} placeholder="e.g. Nattaya S."/></label><label>Candidate email<input type="email" value={assignmentEmail} onChange={e=>setAssignmentEmail(e.target.value)} placeholder="name@email.com"/></label><label className="full">Job position<select value={assignmentRole} onChange={e=>{setAssignmentRole(e.target.value);const job=jobs.find(j=>j.role===e.target.value);setSelectedTests(tests.filter(t=>job?.required.includes(t.name)).map(t=>t.id));}}>{jobs.map(j=><option key={j.role}>{j.role}</option>)}</select></label></div><div className="modal-section-title"><div><b>Select assessments</b><small>Choose the tests to include in this package.</small></div><Badge tone="info">{selectedTests.length} selected</Badge></div><div className="select-test-list">{tests.filter(t=>t.status==='Active').map(t=><label key={t.id} className="select-test"><input type="checkbox" checked={selectedTests.includes(t.id)} onChange={()=>toggleTest(t.id)}/><span><b>{t.name}</b><small>{t.category} · {t.duration} · {t.scoring}</small></span><span className="check-custom"><Check size={13}/></span></label>)}</div><div className="form-grid"><label>Submission deadline<input type="date" defaultValue="2026-12-22"/></label><label>Invitation channel<select defaultValue="Email invitation"><option>Email invitation</option><option>Copy secure link</option></select></label></div><div className="modal-note"><ShieldCheck size={16}/> Candidate will receive access to assigned tests only. Invitation delivery is simulated in this prototype.</div></div>}
    {modal==='review'&&<div className="modal-body"><div className="submission-summary"><div className="file-icon"><FileText size={20}/></div><div><b>{selected?.test}</b><small>{selected?.candidate} · {selected?.role}</small><small>Submitted {selected?.submitted}</small></div></div><div className="sample-answer"><div className="eyebrow">CANDIDATE RESPONSE · MOCK CONTENT</div><p>“I would first clarify the business objective and identify the key drivers behind the current performance. Then I would validate the available data, prioritize the opportunities by expected impact, and propose an action plan with measurable outcomes.”</p></div><label className="form-label">Evaluation score (0–100)<input type="number" min="0" max="100" value={reviewScore} onChange={e=>setReviewScore(e.target.value)} placeholder="Enter score"/></label><label className="form-label">Feedback<textarea rows="4" value={reviewComment} onChange={e=>setReviewComment(e.target.value)} placeholder="Add evaluation notes for the recruiter..."/></label><div className="modal-note"><ShieldCheck size={16}/> Your evaluation will be visible to the assigned Recruiter. This demo does not persist data.</div></div>}
    {modal==='take-test'&&<div className="modal-body">{!testSubmitted?<><div className="test-instructions"><div className="instruction-timer"><Clock3 size={17}/><b>29:48</b><span>remaining</span></div><p>This assessment contains 20 questions. Choose the best answer for each question. Your responses are submitted when you finish.</p><div className="instruction-pills"><span>20 questions</span><span>30 minutes</span><span>Auto-scored</span></div></div>{!testStarted?<button className="btn primary full-btn" onClick={()=>setTestStarted(true)}>Start assessment <ArrowRight size={15}/></button>:<><div className="question-count">QUESTION 01 <span>OF 20</span></div><h3 className="question-title">A project is behind schedule. What should you do first?</h3><div className="answer-options">{['Immediately ask the team to work overtime.','Review the project plan and identify the root cause.','Escalate the issue to senior management.','Reduce the scope without consulting stakeholders.'].map((a,i)=><label key={a} className={`answer-option ${testAnswer===a?'chosen':''}`}><input type="radio" name="answer" checked={testAnswer===a} onChange={()=>setTestAnswer(a)}/><span>{String.fromCharCode(65+i)}</span>{a}</label>)}</div><div className="test-bottom"><span>1 of 20 answered</span><button className="btn primary" disabled={!testAnswer} onClick={()=>setTestSubmitted(true)}>Submit demo answer <ArrowRight size={14}/></button></div></>}</>:<div className="submitted-state"><div className="submitted-icon"><CheckCircle2 size={34}/></div><h3>Assessment submitted</h3><p>Your response has been recorded in this prototype. No real score has been calculated.</p><button className="btn primary" onClick={()=>{setModal('');toast('Demo assessment submitted.')}}>Back to my assessments</button></div>}</div>}
    {modal==='test-detail'&&<TestManagementModal test={selected} onClose={()=>setModal('')} onChanged={()=>setLibraryRefresh(value=>value+1)} toast={toast}/>}
    <div className="modal-actions">{modal==='create-test'?null:modal==='assignment'?<><button className="btn secondary" onClick={()=>setModal('')}>Cancel</button><button className="btn primary" onClick={createAssignment}>Create & send invitation <ArrowRight size={15}/></button></>:modal==='review'?<><button className="btn secondary" onClick={()=>setModal('')}>Cancel</button><button className="btn primary" disabled={!reviewScore||Number(reviewScore)<0||Number(reviewScore)>100} onClick={finishReview}>Save evaluation <Check size={15}/></button></>:modal==='test-detail'?null:modal==='take-test'?null:<button className="btn secondary" onClick={()=>setModal('')}>Close</button>}</div>
  </div></div>}
  {modal==='candidate'&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal('')}}><div className="modal"><div className="modal-head"><div><div className="eyebrow">CANDIDATE PROFILE</div><h2>{selected?.name}</h2></div><button className="icon-btn" onClick={()=>setModal('')}><X size={19}/></button></div><div className="modal-body"><div className="candidate-detail-head"><div className="avatar large">{selected?.name?.split(' ').map(x=>x[0]).join('').slice(0,2)}</div><div><b>{selected?.role}</b><small>{selected?.department} · {selected?.id}</small><Badge>{selected?.status}</Badge></div></div><div className="detail-grid">{[['Recruiter',selected?.recruiter],['Assigned',selected?.assigned],['Deadline',selected?.due],['Assessment package',`${selected?.tests} tests`],['Completed',`${selected?.completed}/${selected?.tests}`],['Overall score',selected?.score]].map(x=><div key={x[0]}><small>{x[0]}</small><b>{x[1]}</b></div>)}</div><div className="modal-note"><Mail size={16}/> Candidate invitation and notification history will appear here when email integration is enabled.</div></div><div className="modal-actions"><button className="btn secondary" onClick={()=>setModal('')}>Close</button><button className="btn primary" onClick={()=>{setModal('assignment');setAssignmentName(selected?.name||'')}}>Create new assignment</button></div></div></div>}
  {notice&&<div className="toast"><CheckCircle2 size={17}/>{notice}</div>}
  </div>;
}


function TestManagementModal({ test, onClose, onChanged, toast }) {
  const supabase = useMemo(() => createClient(), []);
  const [tab, setTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [versions, setVersions] = useState([]);
  const [components, setComponents] = useState([]);
  const [mappings, setMappings] = useState([]);
  const [competencies, setCompetencies] = useState([]);
  const [applicability, setApplicability] = useState([]);
  const [masters, setMasters] = useState({ organizations: [], families: [], positions: [], levels: [] });
  const [activeVersionId, setActiveVersionId] = useState(null);
  const [newVersion, setNewVersion] = useState({ version_number: '', change_summary: '', effective_date: '' });
  const [compFormVersion, setCompFormVersion] = useState(null);
  const [compDraft, setCompDraft] = useState({ name: '', component_type: 'ASSESSMENT', duration: '' });
  const [versionFile, setVersionFile] = useState(null);
  const [selectedCompetencies, setSelectedCompetencies] = useState([]);
  const [competencyNotes, setCompetencyNotes] = useState({});
  const [appSelections, setAppSelections] = useState({ ORGANIZATION: [], JOB_FAMILY: [], POSITION: [], JOB_LEVEL: [] });
  const [appNote, setAppNote] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [versionResult, competencyResult, orgResult, familyResult, positionResult, levelResult, appResult] = await Promise.all([
        supabase.from('test_versions').select('*').eq('test_id', test.id).order('created_at', { ascending: false }),
        supabase.from('competencies').select('id, code, name, definition, category_id, status').eq('status', 'ACTIVE').order('name'),
        supabase.from('organization_units').select('id, name, unit_type').eq('status', 'ACTIVE').eq('unit_type', 'DEPARTMENT').order('name'),
        supabase.from('job_families').select('id, name, code').eq('status', 'ACTIVE').order('name'),
        supabase.from('positions').select('id, name, code').eq('status', 'ACTIVE').order('name'),
        supabase.from('job_levels').select('id, name, code, sort_order').eq('status', 'ACTIVE').order('sort_order'),
        supabase.from('test_applicability').select('id, applicability_type, note').eq('test_id', test.id)
      ]);
      for (const result of [versionResult, competencyResult, orgResult, familyResult, positionResult, levelResult, appResult]) {
        if (result.error) throw result.error;
      }
      const versionRows = versionResult.data || [];
      setVersions(versionRows);
      setCompetencies(competencyResult.data || []);
      setMasters({
        organizations: orgResult.data || [],
        families: familyResult.data || [],
        positions: positionResult.data || [],
        levels: levelResult.data || []
      });

      const versionIds = versionRows.map(v => v.id);
      if (versionIds.length) {
        const [componentResult, mappingResult] = await Promise.all([
          supabase.from('test_components').select('*').in('test_version_id', versionIds).order('sort_order'),
          supabase.from('test_version_competencies').select('*').in('test_version_id', versionIds)
        ]);
        if (componentResult.error) throw componentResult.error;
        if (mappingResult.error) throw mappingResult.error;
        setComponents(componentResult.data || []);
        setMappings(mappingResult.data || []);
      } else {
        setComponents([]);
        setMappings([]);
      }

      const appRows = appResult.data || [];
      if (appRows.length) {
        const ids = appRows.map(a => a.id);
        const { data: valueRows, error: valueError } = await supabase
          .from('applicability_values')
          .select('*')
          .in('applicability_id', ids);
        if (valueError) throw valueError;
        setApplicability(appRows.map(a => ({ ...a, values: (valueRows || []).filter(v => v.applicability_id === a.id) })));
        const primary = appRows.find(a => a.applicability_type === 'PRIMARY') || appRows[0];
        const values = (valueRows || []).filter(v => v.applicability_id === primary.id);
        setAppSelections({
          ORGANIZATION: values.filter(v => v.dimension === 'ORGANIZATION').map(v => v.organization_unit_id),
          JOB_FAMILY: values.filter(v => v.dimension === 'JOB_FAMILY').map(v => v.job_family_id),
          POSITION: values.filter(v => v.dimension === 'POSITION').map(v => v.position_id),
          JOB_LEVEL: values.filter(v => v.dimension === 'JOB_LEVEL').map(v => v.job_level_id)
        });
        setAppNote(primary.note || '');
      } else {
        setApplicability([]);
        setAppSelections({ ORGANIZATION: [], JOB_FAMILY: [], POSITION: [], JOB_LEVEL: [] });
        setAppNote('');
      }
      const current = versionRows.find(v => v.id === test.current_version_id) || versionRows.find(v => v.status === 'ACTIVE');
      setActiveVersionId(current?.id || null);
      const currentMappings = (mappingResult.data || []).filter(m => m.test_version_id === current?.id);
      setSelectedCompetencies(currentMappings.map(m => m.competency_id));
      setCompetencyNotes(Object.fromEntries(currentMappings.map(m => [m.competency_id, m.rationale || ''])));
      if (!newVersion.version_number && versionRows.length) {
        setNewVersion(v => ({ ...v, version_number: suggestNextVersion(versionRows) }));
      }
    } catch (err) {
      setError(err.message || 'Unable to load Test details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [test.id]);

  const currentVersion = versions.find(v => v.id === activeVersionId) || versions.find(v => v.status === 'ACTIVE');
  const isDraftVersion = version => version?.status === 'DRAFT';
  const versionComponents = versionId => components.filter(c => c.test_version_id === versionId);
  const versionMappings = versionId => mappings.filter(m => m.test_version_id === versionId);

  const logAction = async (action, entityType, entityId, details) => {
    const { data: auth } = await supabase.auth.getUser();
    const { error: logError } = await supabase.from('audit_logs').insert({
      actor_id: auth?.user?.id,
      action,
      entity_type: entityType,
      entity_id: entityId,
      details
    });
    // The change itself is already saved, so never fail the operation (or trigger a rollback) because of the log.
    if (logError) { console.error('Audit log failed:', logError); toast('Saved, but the Audit Log entry could not be written.'); }
  };

  const addVersion = async event => {
    event.preventDefault();
    setError('');
    if (!newVersion.version_number.trim()) { setError('Enter a Version Number.'); return; }
    if (versions.some(v => v.version_number.toLowerCase() === newVersion.version_number.trim().toLowerCase())) {
      setError('This Version Number already exists for the Test.');
      return;
    }
    if (versionFile) {
      const early = versionFile.name.split('.').pop()?.toLowerCase();
      if (!['pdf','doc','docx','xls','xlsx'].includes(early)) { setError('File type not supported. Use PDF, DOC, DOCX, XLS or XLSX.'); return; }
      if (versionFile.size > 50 * 1024 * 1024) { setError('File exceeds the 50 MB upload limit.'); return; }
    }
    setSaving(true);
    let createdVersionId = null;
    let uploadedPath = null;
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth?.user) throw new Error('Your session has expired. Please sign in again.');
      const { data: row, error: insertError } = await supabase.from('test_versions').insert({
        test_id: test.id,
        version_number: newVersion.version_number.trim(),
        change_summary: newVersion.change_summary.trim() || null,
        effective_date: newVersion.effective_date || null,
        source_file_name: versionFile?.name || null,
        mime_type: versionFile?.type || null,
        file_size: versionFile?.size || null,
        uploaded_by: auth.user.id,
        status: 'DRAFT'
      }).select('id').single();
      if (insertError) throw insertError;
      createdVersionId = row.id;

      // Copy the current version's component blueprint into the new Draft; it remains independently editable later.
      if (currentVersion) {
        const sourceComponents = versionComponents(currentVersion.id);
        if (sourceComponents.length) {
          const cloned = sourceComponents.map((c, index) => ({
            test_version_id: createdVersionId,
            component_code: c.component_code,
            name: c.name,
            component_type: c.component_type,
            delivery_format: c.delivery_format,
            duration_minutes: c.duration_minutes,
            question_count: c.question_count,
            scoring_method: c.scoring_method,
            weight: c.weight,
            instructions: c.instructions,
            sort_order: index
          }));
          const { error: cloneError } = await supabase.from('test_components').insert(cloned);
          if (cloneError) throw cloneError;
        }
      }
      if (versionFile) {
        const ext = versionFile.name.split('.').pop()?.toLowerCase();
        if (!['pdf','doc','docx','xls','xlsx'].includes(ext)) throw new Error('File type not supported. Use PDF, DOC, DOCX, XLS or XLSX.');
        if (versionFile.size > 50 * 1024 * 1024) throw new Error('File exceeds the 50 MB upload limit.');
        const safeName = versionFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        uploadedPath = `${test.id}/${createdVersionId}/${safeName}`;
        const { error: uploadError } = await supabase.storage.from('assessment-tests').upload(uploadedPath, versionFile, { upsert: false, contentType: versionFile.type || undefined });
        if (uploadError) throw uploadError;
        const { error: pathError } = await supabase.from('test_versions').update({ storage_path: uploadedPath }).eq('id', createdVersionId);
        if (pathError) throw pathError;
      }
      await logAction('CREATE_VERSION', 'TEST_VERSION', createdVersionId, { test_id: test.id, version_number: newVersion.version_number.trim() });
      setVersionFile(null);
      setNewVersion({ version_number: suggestNextVersion([...versions, { version_number: newVersion.version_number.trim() }]), change_summary: '', effective_date: '' });
      await load();
      toast('New Draft Version created. The current Active Version remains unchanged.');
    } catch (err) {
      try {
        if (uploadedPath) await supabase.storage.from('assessment-tests').remove([uploadedPath]);
        if (createdVersionId) {
          await supabase.from('test_components').delete().eq('test_version_id', createdVersionId);
          await supabase.from('test_versions').delete().eq('id', createdVersionId);
        }
      } catch (cleanupError) { console.error('Version cleanup needs review:', cleanupError); }
      setError(err.message || 'Unable to create Version.');
    } finally {
      setSaving(false);
    }
  };

  const activateVersion = async version => {
    if (!window.confirm(`Activate Version ${version.version_number}? The previous Active Version will become Inactive.`)) return;
    setSaving(true);
    setError('');
    try {
      const comps = versionComponents(version.id);
      if (!comps.length) throw new Error('Add at least one Test Component before activation.');
      // One atomic database step (also writes the audit log): never leaves a Test without an Active Version.
      const { error: activateError } = await supabase.rpc('activate_test_version', { p_version_id: version.id });
      if (activateError) throw rpcError(activateError);
      await load();
      onChanged();
      toast(`Version ${version.version_number} is now Active.`);
    } catch (err) {
      setError(err.message || 'Unable to activate Version.');
    } finally {
      setSaving(false);
    }
  };

  const setTestStatus = async status => {
    if (!window.confirm(`Change Test status to ${status}?`)) return;
    setSaving(true);
    setError('');
    try {
      const { error: statusError } = await supabase.rpc('set_test_status', { p_test_id: test.id, p_status: status });
      if (statusError) throw rpcError(statusError);
      await load();
      onChanged();
      toast(`Test status changed to ${status}.`);
    } catch (err) { setError(err.message || 'Unable to update Test status.'); }
    finally { setSaving(false); }
  };

  const saveCompetencies = async () => {
    if (!activeVersionId) { setError('Create a Version first.'); return; }
    const version = versions.find(v => v.id === activeVersionId);
    if (!isDraftVersion(version)) { setError('Competency mapping is locked for non-Draft Versions. Create a new Version to make changes.'); return; }
    setSaving(true); setError('');
    try {
      const rows = selectedCompetencies.map(id => ({
        test_version_id: activeVersionId,
        competency_id: id,
        rationale: competencyNotes[id] || null,
        confidence: 'MEDIUM',
        review_status: 'DRAFT'
      }));
      const { error: deleteError } = await supabase.from('test_version_competencies').delete().eq('test_version_id', activeVersionId);
      if (deleteError) throw deleteError;
      if (rows.length) {
        const { error: insertError } = await supabase.from('test_version_competencies').insert(rows);
        if (insertError) throw insertError;
      }
      await logAction('UPDATE_COMPETENCY_MAPPING', 'TEST_VERSION', activeVersionId, { competency_ids: selectedCompetencies });
      await load();
      toast('Competency mapping saved as Draft.');
    } catch (err) { setError(err.message || 'Unable to save Competency mapping.'); }
    finally { setSaving(false); }
  };

  const saveApplicability = async () => {
    setSaving(true); setError('');
    try {
      const allValues = Object.entries(appSelections).flatMap(([dimension, ids]) => ids.map(id => ({ dimension, id })));
      // One atomic database step: replaces the PRIMARY applicability and writes the audit log.
      const { error: appError } = await supabase.rpc('save_test_applicability', {
        p_test_id: test.id,
        p_note: appNote.trim() || null,
        p_values: allValues
      });
      if (appError) throw rpcError(appError);
      await load();
      toast('Test Applicability saved.');
    } catch (err) { setError(err.message || 'Unable to save Applicability.'); }
    finally { setSaving(false); }
  };

  const openComponentForm = version => {
    if (!isDraftVersion(version)) { setError('Components are locked for non-Draft Versions. Create a new Version to make changes.'); return; }
    setError('');
    setCompDraft({ name: '', component_type: 'ASSESSMENT', duration: '' });
    setCompFormVersion(version.id);
  };

  const saveVersionComponents = async version => {
    if (!isDraftVersion(version)) { setError('Components are locked for non-Draft Versions. Create a new Version to make changes.'); return; }
    const name = compDraft.name.trim();
    if (!name) { setError('Component name is required.'); return; }
    const durationText = String(compDraft.duration).trim();
    const duration = durationText === '' ? null : Number(durationText);
    if (duration !== null && (!Number.isInteger(duration) || duration < 0)) { setError('Duration must be a non-negative whole number.'); return; }
    setSaving(true); setError('');
    try {
      const { data: existing, error: orderError } = await supabase.from('test_components').select('sort_order').eq('test_version_id', version.id).order('sort_order', { ascending: false }).limit(1);
      if (orderError) throw orderError;
      const { error: insertError } = await supabase.from('test_components').insert({
        test_version_id: version.id,
        name,
        component_type: compDraft.component_type,
        duration_minutes: duration,
        sort_order: (existing?.[0]?.sort_order ?? -1) + 1
      });
      if (insertError) throw insertError;
      await logAction('ADD_COMPONENT', 'TEST_VERSION', version.id, { component_name: name });
      setCompFormVersion(null);
      await load();
      toast('Component added to Draft Version.');
    } catch (err) { setError(err.message || 'Unable to add Component.'); }
    finally { setSaving(false); }
  };

  const downloadFile = async version => {
    if (!version.storage_path) { setError('No file is attached to this Version.'); return; }
    const { data, error: signedError } = await supabase.storage.from('assessment-tests').createSignedUrl(version.storage_path, 60);
    if (signedError) { setError(signedError.message); return; }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const toggleSelection = (dimension, id) => setAppSelections(old => ({
    ...old, [dimension]: old[dimension].includes(id) ? old[dimension].filter(x => x !== id) : [...old[dimension], id]
  }));

  const currentVersionMappings = currentVersion ? versionMappings(currentVersion.id) : [];
  const mappedIds = currentVersionMappings.map(m => m.competency_id);

  return (
    <>
    <style jsx global>{`
  .test-management-body { max-height: min(78vh, 900px); overflow-y: auto; }
  .test-management-tabs { display:flex; gap:8px; border-bottom:1px solid #ece9e1; margin:18px 0; flex-wrap:wrap; }
  .test-management-tabs button { border:0; background:transparent; padding:10px 12px; color:#777; border-bottom:2px solid transparent; cursor:pointer; }
  .test-management-tabs button.selected { color:#6b5510; border-bottom-color:#e9b91f; font-weight:700; }
  .version-row { display:flex; align-items:center; gap:12px; padding:13px 0; border-bottom:1px solid #eeeae2; flex-wrap:wrap; }
  .version-row-main { display:flex; flex:1; min-width:180px; flex-direction:column; gap:4px; }
  .version-row-main small { color:#8b877f; }
  .version-create-form,.draft-component-box { background:#fbfaf6; border:1px solid #ebe7dc; border-radius:12px; padding:16px; margin-top:18px; display:flex; flex-direction:column; gap:12px; }
  .component-line { display:flex; justify-content:space-between; gap:12px; padding:7px 0; border-bottom:1px solid #eee; }
  .component-line small { color:#8b877f; }
  .competency-picker { max-height:280px; overflow:auto; border:1px solid #ebe7dc; border-radius:10px; margin:12px 0; }
  .competency-option { display:flex; gap:10px; padding:11px 13px; border-bottom:1px solid #eee; cursor:pointer; }
  .competency-option span { display:flex; flex-direction:column; gap:3px; }
  .competency-option small { color:#8b877f; }
  .app-dimension { border:1px solid #ebe7dc; border-radius:10px; padding:13px; margin:12px 0; }
  .app-option-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:9px; margin-top:10px; }
  .app-option-grid label { display:flex; gap:8px; align-items:center; font-size:13px; }
  .management-actions { display:flex; justify-content:flex-end; margin-top:16px; }
`}</style>
    <div className="modal-body test-management-body">
      <div className="detail-hero">
        <span className="test-symbol"><FileSpreadsheet size={22}/></span>
        <div><h3>{test.name}</h3><p>{test.code} · {test.category} · {test.department}</p></div>
        <Badge tone={statusClass(test.status)}>{test.status}</Badge>
      </div>
      <div className="test-management-tabs">
        {[['overview','Overview'],['versions','Versions'],['competencies','Competencies'],['applicability','Applicability']].map(([id,label])=><button type="button" key={id} className={tab===id?'selected':''} onClick={()=>setTab(id)}>{label}</button>)}
      </div>
      {loading ? <div className="empty">Loading Test governance data...</div> : error && <div className="form-error" role="alert">{error}</div>}
      {!loading && tab==='overview' && <>
        <div className="detail-grid">
          {[
            ['Test Code',test.code],['Category',test.category],['Owner',test.owner],['Primary Department',test.department],
            ['Current Version',currentVersion?.version_number || 'No Active Version'],
            ['Version Status',currentVersion?.status || 'Not created'],
            ['Components',currentVersion ? versionComponents(currentVersion.id).length : 0],
            ['Competencies',currentVersionMappings.length]
          ].map(([label,value])=><div key={label}><small>{label}</small><b>{value}</b></div>)}
        </div>
        <div className="modal-note"><ShieldCheck size={16}/> Only HR Admin can manage Test governance. Draft Versions are not available for assignment. Active Version content is locked; create a new Version for changes.</div>
        <div className="management-actions">
          {test.status==='ACTIVE' ? <button className="btn secondary" disabled={saving} onClick={()=>setTestStatus('INACTIVE')}>Deactivate Test</button> : <button className="btn primary" disabled={saving || !currentVersion} onClick={()=>currentVersion && activateVersion(currentVersion)}>Activate Current Version</button>}
        </div>
      </>}
      {!loading && tab==='versions' && <>
        <div className="modal-section-title"><div><b>Version history</b><small>Versions are immutable after activation. New versions start as Draft.</small></div></div>
        {versions.length===0 ? <div className="empty">No versions found.</div> : versions.map(v=><div className="version-row" key={v.id}>
          <div className="version-row-main"><b>Version {v.version_number}</b><small>{v.change_summary || 'No change summary'} · {v.effective_date || 'No effective date'}</small><small>{v.source_file_name || 'No assessment file'}</small></div>
          <Badge tone={v.status==='ACTIVE'?'success':v.status==='DRAFT'?'warning':'neutral'}>{v.status}</Badge>
          {v.storage_path && <button type="button" className="btn secondary small" onClick={()=>downloadFile(v)}><Download size={14}/> Download</button>}
          {v.status==='DRAFT' && <button type="button" className="btn primary small" disabled={saving} onClick={()=>activateVersion(v)}>Activate</button>}
          {v.status==='ACTIVE' && <Badge tone="success">Current</Badge>}
        </div>)}
        <form className="version-create-form" onSubmit={addVersion}>
          <b>Create new Draft Version</b>
          <div className="form-grid">
            <label>Version Number *<input value={newVersion.version_number} onChange={e=>setNewVersion(v=>({...v,version_number:e.target.value}))} placeholder="e.g. 1.1" required/></label>
            <label>Effective Date<input type="date" value={newVersion.effective_date} onChange={e=>setNewVersion(v=>({...v,effective_date:e.target.value}))}/></label>
            <label className="full">Change Summary<textarea rows="2" value={newVersion.change_summary} onChange={e=>setNewVersion(v=>({...v,change_summary:e.target.value}))} placeholder="Describe what changed in this Version"/></label>
            <label className="full">Assessment File<input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx" onChange={e=>setVersionFile(e.target.files?.[0] || null)}/></label>
          </div>
          <button className="btn primary" type="submit" disabled={saving}>{saving?'Creating...':'Create Draft Version'} <Plus size={15}/></button>
        </form>
        {versions.filter(v=>v.status==='DRAFT').map(v=><div className="draft-component-box" key={`components-${v.id}`}>
          <b>Draft Version {v.version_number} · Components ({versionComponents(v.id).length})</b>
          {versionComponents(v.id).map(c=><div className="component-line" key={c.id}><span>{c.name}</span><small>{c.component_type} · {c.duration_minutes ?? '—'} min · {c.scoring_method}</small></div>)}
          {compFormVersion===v.id ? <div className="add-component-form" onKeyDown={e=>{ if(e.key==='Enter' && e.target.tagName==='INPUT'){ e.preventDefault(); saveVersionComponents(v); } }}>
            <div className="form-grid">
              <label>Component name *<input value={compDraft.name} onChange={e=>setCompDraft(d=>({...d,name:e.target.value}))} placeholder="e.g. Case study" autoFocus/></label>
              <label>Type<select value={compDraft.component_type} onChange={e=>setCompDraft(d=>({...d,component_type:e.target.value}))}>
                {['ASSESSMENT','CASE_STUDY','INTERVIEW','OTHER'].map(t=><option key={t} value={t}>{t}</option>)}
              </select></label>
              <label>Duration (minutes)<input type="number" min="0" step="1" value={compDraft.duration} onChange={e=>setCompDraft(d=>({...d,duration:e.target.value}))} placeholder="Optional"/></label>
            </div>
            <div className="form-actions">
              <button type="button" className="btn primary small" onClick={()=>saveVersionComponents(v)} disabled={saving}>{saving?'Saving...':'Save component'}</button>
              <button type="button" className="btn secondary small" onClick={()=>setCompFormVersion(null)} disabled={saving}>Cancel</button>
            </div>
          </div> : <button type="button" className="btn secondary small" onClick={()=>openComponentForm(v)} disabled={saving}><Plus size={14}/> Add component</button>}
        </div>)}
      </>}
      {!loading && tab==='competencies' && <>
        <div className="modal-section-title"><div><b>Competency mapping</b><small>Mapping is version-specific. Select the Version to maintain.</small></div></div>
        <label>Version
          <select value={activeVersionId || ''} onChange={e=>{const id=e.target.value;setActiveVersionId(id);setSelectedCompetencies(mappings.filter(m=>m.test_version_id===id).map(m=>m.competency_id));setCompetencyNotes(Object.fromEntries(mappings.filter(m=>m.test_version_id===id).map(m=>[m.competency_id,m.rationale||''])));}}>
            <option value="">Select Version</option>{versions.map(v=><option key={v.id} value={v.id}>v{v.version_number} · {v.status}</option>)}
          </select>
        </label>
        {activeVersionId && isDraftVersion(versions.find(v=>v.id===activeVersionId)) ? <>
          <div className="competency-picker">{competencies.map(c=><label className="competency-option" key={c.id}>
            <input type="checkbox" checked={selectedCompetencies.includes(c.id)} onChange={()=>setSelectedCompetencies(old=>old.includes(c.id)?old.filter(x=>x!==c.id):[...old,c.id])}/>
            <span><b>{c.name}</b><small>{c.code} · {c.definition}</small></span>
          </label>)}</div>
          {selectedCompetencies.map(id=><label key={`rationale-${id}`}>Rationale · {competencies.find(c=>c.id===id)?.name}<input value={competencyNotes[id] || ''} onChange={e=>setCompetencyNotes(old=>({...old,[id]:e.target.value}))} placeholder="Why does this Test measure the competency?"/></label>)}
          <button type="button" className="btn primary" onClick={saveCompetencies} disabled={saving}>Save Competency Mapping</button>
        </> : <div className="empty">Select a Draft Version to edit. Active and Inactive Versions are locked.</div>}
        {versions.filter(v=>v.id===activeVersionId).map(v=><div className="draft-component-box" key={v.id}><b>Currently mapped Competencies</b>{versionMappings(v.id).map(m=><div className="component-line" key={m.competency_id}><span>{competencies.find(c=>c.id===m.competency_id)?.name || m.competency_id}</span><Badge>{m.review_status}</Badge></div>)}</div>)}
      </>}
      {!loading && tab==='applicability' && <>
        <div className="modal-section-title"><div><b>Test Applicability</b><small>Values within a dimension are OR; selected dimensions are AND.</small></div></div>
        <label>Applicability note<input value={appNote} onChange={e=>setAppNote(e.target.value)} placeholder="Optional scope or exception note"/></label>
        {[
          ['ORGANIZATION','Department',masters.organizations],
          ['JOB_FAMILY','Job Family',masters.families],
          ['POSITION','Position',masters.positions],
          ['JOB_LEVEL','Job Level',masters.levels]
        ].map(([dimension,label,items])=><div className="app-dimension" key={dimension}>
          <b>{label}</b>
          {items.length ? <div className="app-option-grid">{items.map(item=><label key={item.id}><input type="checkbox" checked={appSelections[dimension].includes(item.id)} onChange={()=>toggleSelection(dimension,item.id)}/>{item.name}</label>)}</div> : <small>No active {label} master data.</small>}
        </div>)}
        <button type="button" className="btn primary" disabled={saving} onClick={saveApplicability}>Save Applicability</button>
        <div className="modal-note">If no dimensions are selected, the Test has no explicit applicability restriction recorded. Confirm intended scope before activation.</div>
      </>}
      {error && !loading && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><button type="button" className="btn secondary" onClick={onClose}>Close</button></div>
    </div>
    </>
  );
}

function suggestNextVersion(rows) {
  const values = rows.map(v => String(v.version_number || '0').split('.').map(x => Number(x) || 0));
  if (!values.length) return '1.0';
  const max = values.sort((a,b) => {
    for (let i=0;i<Math.max(a.length,b.length);i++) {
      const d=(a[i]||0)-(b[i]||0); if (d) return d;
    }
    return 0;
  }).at(-1);
  return `${max[0] || 1}.${(max[1] || 0)+1}`;
}

const rpcError = e => (e && (e.code === 'PGRST202' || /Could not find the function/i.test(e.message || '')))
  ? new Error('Database update required: run supabase/migrations/20261217_assessment_integrity.sql in the Supabase SQL Editor first.')
  : e;

function TestCreateModal({ onClose, onCreated, toast = () => {} }) {
  const [form, setForm] = useState({
    testCode: '', name: '', description: '', category: 'Functional Skills',
    organizationId: '', ownerName: '', ownerContact: '',
    versionNumber: '1.0', changeSummary: 'Initial version', effectiveDate: ''
  });
  const [jobLevels, setJobLevels] = useState([]);
  const [selectedJobLevelIds, setSelectedJobLevelIds] = useState([]);
  const [components, setComponents] = useState([
    { name: 'Main assessment', componentType: 'ASSESSMENT', deliveryFormat: 'ONLINE', duration: '', questionCount: '', scoringMethod: 'MANUAL', weight: '100' }
  ]);
  const [organizations, setOrganizations] = useState([]);
  const [file, setFile] = useState(null);
  const [loadingOrganizations, setLoadingOrganizations] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    let active = true;
    async function loadOrganizations() {
      setLoadingOrganizations(true);
      const { data, error: loadError } = await supabase
        .from('organization_units')
        .select('id, name, unit_type')
        .eq('status', 'ACTIVE')
        .eq('unit_type', 'DEPARTMENT')
        .order('name');
      const { data: levelRows, error: levelError } = await supabase
        .from('job_levels')
        .select('id, code, name, sort_order')
        .eq('status', 'ACTIVE')
        .order('sort_order');
      if (active) {
        if (loadError) setError(`Unable to load Department Master: ${loadError.message}`);
        else setOrganizations(data || []);
        if (levelError) setError(`Unable to load Job Levels: ${levelError.message}`);
        else setJobLevels(levelRows || []);
        setLoadingOrganizations(false);
      }
    }
    loadOrganizations();
    return () => { active = false; };
  }, [supabase]);

  const updateForm = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const toggleJobLevel = id => setSelectedJobLevelIds(current => current.includes(id) ? current.filter(x => x !== id) : [...current, id]);
  const updateComponent = (index, key, value) => {
    setComponents(current => current.map((item, i) => i === index ? { ...item, [key]: value } : item));
  };
  const addComponent = () => setComponents(current => [
    ...current,
    { name: '', componentType: 'ASSESSMENT', deliveryFormat: 'ONLINE', duration: '', questionCount: '', scoringMethod: 'MANUAL', weight: '' }
  ]);
  const removeComponent = index => setComponents(current => current.filter((_, i) => i !== index));

  const handleFile = selectedFile => {
    setError('');
    if (!selectedFile) { setFile(null); return; }
    const allowedExtensions = ['pdf', 'doc', 'docx', 'xls', 'xlsx'];
    const extension = selectedFile.name.split('.').pop()?.toLowerCase();
    if (!allowedExtensions.includes(extension)) {
      setError('File type not supported. Please upload PDF, DOC, DOCX, XLS or XLSX.');
      return;
    }
    if (selectedFile.size > 50 * 1024 * 1024) {
      setError('File exceeds the 50 MB upload limit.');
      return;
    }
    setFile(selectedFile);
  };

  const submit = async event => {
    event.preventDefault();
    setError('');

    if (!form.testCode.trim() || !form.name.trim() || !form.versionNumber.trim() || !form.ownerName.trim()) {
      setError('Please complete Test Code, Test Name, Version and Test Owner.');
      return;
    }
    if (!components.length || components.some(item => !item.name.trim() || !item.componentType || !item.scoringMethod)) {
      setError('Please provide a name, type and scoring method for every Test Component.');
      return;
    }
    const totalWeight = components.reduce((sum, item) => sum + (item.weight === '' ? 0 : Number(item.weight)), 0);
    if (components.some(item => item.weight !== '' && (!Number.isFinite(Number(item.weight)) || Number(item.weight) < 0))) {
      setError('Component weights must be zero or a positive number.');
      return;
    }
    if (components.some(item => item.weight !== '') && Math.abs(totalWeight - 100) > 0.01) {
      setError(`Component weights must total 100%. Current total: ${totalWeight}%.`);
      return;
    }

    setSaving(true);
    let testId = null;
    let versionId = null;
    let storagePath = null;
    let initialApplicabilityId = null;

    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const user = authData?.user;
      if (!user) throw new Error('Your session has expired. Please sign in again.');

      const { data: testRow, error: testError } = await supabase
        .from('tests')
        .insert({
          test_code: form.testCode.trim(),
          name: form.name.trim(),
          description: form.description.trim() || null,
          test_category: form.category,
          primary_organization_unit_id: form.organizationId || null,
          owner_name: form.ownerName.trim(),
          owner_contact: form.ownerContact.trim() || null,
          status: 'DRAFT',
          created_by: user.id
        })
        .select('id')
        .single();
      if (testError) throw testError;
      testId = testRow.id;

      const { data: versionRow, error: versionError } = await supabase
        .from('test_versions')
        .insert({
          test_id: testId,
          version_number: form.versionNumber.trim(),
          source_file_name: file?.name || null,
          mime_type: file?.type || null,
          file_size: file?.size || null,
          uploaded_by: user.id,
          change_summary: form.changeSummary.trim() || 'Initial version',
          effective_date: form.effectiveDate || null,
          status: 'DRAFT'
        })
        .select('id')
        .single();
      if (versionError) throw versionError;
      versionId = versionRow.id;

      if (file) {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        storagePath = `${testId}/${versionId}/${safeName}`;
        const { error: uploadError } = await supabase.storage
          .from('assessment-tests')
          .upload(storagePath, file, { upsert: false, contentType: file.type || undefined });
        if (uploadError) throw uploadError;

        const { error: pathError } = await supabase
          .from('test_versions')
          .update({ storage_path: storagePath })
          .eq('id', versionId);
        if (pathError) throw pathError;
      }

      const componentRows = components.map((item, index) => ({
        test_version_id: versionId,
        name: item.name.trim(),
        component_type: item.componentType,
        delivery_format: item.deliveryFormat || null,
        duration_minutes: item.duration === '' ? null : Number(item.duration),
        question_count: item.questionCount === '' ? null : Number(item.questionCount),
        scoring_method: item.scoringMethod,
        weight: item.weight === '' ? null : Number(item.weight),
        sort_order: index
      }));

      const { error: componentError } = await supabase
        .from('test_components')
        .insert(componentRows);
      if (componentError) throw componentError;

      if (selectedJobLevelIds.length) {
        const { data: applicabilityHeader, error: applicabilityError } = await supabase
          .from('test_applicability')
          .insert({ test_id: testId, applicability_type: 'PRIMARY', note: 'Initial Job Level suitability selected during Test creation.' })
          .select('id')
          .single();
        if (applicabilityError) throw applicabilityError;
        initialApplicabilityId = applicabilityHeader.id;
        const { error: levelMappingError } = await supabase
          .from('applicability_values')
          .insert(selectedJobLevelIds.map(job_level_id => ({
            applicability_id: applicabilityHeader.id,
            dimension: 'JOB_LEVEL',
            organization_unit_id: null,
            job_family_id: null,
            position_id: null,
            job_level_id
          })));
        if (levelMappingError) throw levelMappingError;
      }

      const { error: linkError } = await supabase
        .from('tests')
        .update({ current_version_id: versionId })
        .eq('id', testId);
      if (linkError) throw linkError;

      const { error: auditError } = await supabase
        .from('audit_logs')
        .insert({
          actor_id: user.id,
          action: 'CREATE',
          entity_type: 'TEST',
          entity_id: testId,
          details: {
            test_code: form.testCode.trim(),
            test_name: form.name.trim(),
            version_number: form.versionNumber.trim(),
            component_count: componentRows.length,
            suitable_job_level_ids: selectedJobLevelIds,
            file_uploaded: Boolean(file)
          }
        });
      if (auditError) { console.error('Audit log failed:', auditError); toast('Test created, but the Audit Log entry could not be written.'); }

      onCreated();
    } catch (submitError) {
      console.error('Test creation failed:', submitError);

      // Best-effort cleanup prevents abandoned Draft records after a failed multi-step save.
      try {
        if (storagePath) await supabase.storage.from('assessment-tests').remove([storagePath]);
        if (initialApplicabilityId) {
          await supabase.from('applicability_values').delete().eq('applicability_id', initialApplicabilityId);
          await supabase.from('test_applicability').delete().eq('id', initialApplicabilityId);
        }
        if (versionId) await supabase.from('test_components').delete().eq('test_version_id', versionId);
        if (testId) await supabase.from('tests').update({ current_version_id: null }).eq('id', testId);
        if (versionId) await supabase.from('test_versions').delete().eq('id', versionId);
        if (testId) await supabase.from('tests').delete().eq('id', testId);
      } catch (cleanupError) {
        console.error('Test creation cleanup needs review:', cleanupError);
      }

      setError(submitError.message || 'Unable to create Test. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    
<style jsx global>{`
  .create-test-modal { width: min(920px, calc(100vw - 32px)); max-height: calc(100vh - 40px); overflow: hidden; display: flex; flex-direction: column; }
  .create-test-modal .modal-body { overflow-y: auto; min-height: 0; }
  .create-test-modal .modal-section-title { margin-top: 22px; }
  .create-test-modal .component-editor { border: 1px solid #e8e5dc; border-radius: 12px; padding: 16px; margin: 12px 0; background: #fcfbf8; }
  .create-job-level-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:9px 14px; padding:13px; border:1px solid #e8e5dc; border-radius:10px; background:#fcfbf8; }
  .create-job-level-grid label { display:flex; align-items:center; gap:8px; font-size:12px; color:#5f594f; }
  .create-job-level-grid input { accent-color:#d5a900; }
  .create-test-modal .component-editor-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:12px; }
  .create-test-modal .file-upload-field { display:flex; align-items:center; min-height:54px; padding:14px; border:1px dashed #c9c2ad; border-radius:10px; cursor:pointer; }
  .create-test-modal .file-upload-field input { max-width:100%; }
  .create-test-modal .file-upload-field span { display:flex; align-items:center; gap:8px; }
  .create-test-modal .form-error { color:#a83232; background:#fff0ee; border:1px solid #f1c8c3; border-radius:10px; padding:12px 14px; margin-top:14px; font-size:14px; }
  .create-test-modal .modal-actions { position: sticky; bottom: -1px; background:#fff; padding-top:14px; }
`}</style>

    <form className="modal-body" onSubmit={submit}>
      <div className="modal-note"><ShieldCheck size={16}/> New Tests and Versions are created as Draft. They are not available for candidate assignment until a separate approval and activation process is completed.</div>

      <div className="modal-section-title"><div><b>Test information</b><small>Define the assessment identity and ownership.</small></div><Badge tone="info">Draft</Badge></div>
      <div className="form-grid">
        <label>Test Code *<input value={form.testCode} onChange={e=>updateForm('testCode', e.target.value)} placeholder="e.g. FIN-ANL-001" maxLength={60} required /></label>
        <label>Test Name *<input value={form.name} onChange={e=>updateForm('name', e.target.value)} placeholder="e.g. Financial Analysis Assessment" maxLength={180} required /></label>
        <label>Category *
          <select value={form.category} onChange={e=>updateForm('category', e.target.value)}>
            <option>Soft Skills</option><option>Functional Skills</option><option>Technical Skills</option><option>General Aptitude</option><option>Other</option>
          </select>
        </label>
        <label>Primary Department
          <select value={form.organizationId} onChange={e=>updateForm('organizationId', e.target.value)}>
            <option value="">{loadingOrganizations ? 'Loading departments...' : 'Not specified'}</option>
            {organizations.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label>Test Owner *
          <input value={form.ownerName} onChange={e=>updateForm('ownerName', e.target.value)} placeholder="Owner name / department" maxLength={160} required />
        </label>
        <label>Owner Contact
          <input value={form.ownerContact} onChange={e=>updateForm('ownerContact', e.target.value)} placeholder="Email or contact channel" maxLength={180} />
        </label>
        <label className="full">Description
          <textarea rows="3" value={form.description} onChange={e=>updateForm('description', e.target.value)} placeholder="Purpose, target capability and intended use..." />
        </label>
      </div>

      <div className="modal-section-title"><div><b>Suitable Job Levels</b><small>Select the levels this Test is designed for. You can update applicability later.</small></div></div>
      <div className="create-job-level-grid">
        {jobLevels.map(level => (
          <label key={level.id}>
            <input type="checkbox" checked={selectedJobLevelIds.includes(level.id)} onChange={()=>toggleJobLevel(level.id)} />
            <span>{level.name}</span>
          </label>
        ))}
        {!jobLevels.length && <small>No active Job Levels available.</small>}
      </div>

      <div className="modal-section-title"><div><b>Initial version</b><small>Every new Test starts with a Draft version.</small></div></div>
      <div className="form-grid">
        <label>Version Number *<input value={form.versionNumber} onChange={e=>updateForm('versionNumber', e.target.value)} placeholder="1.0" maxLength={30} required /></label>
        <label>Effective Date<input type="date" value={form.effectiveDate} onChange={e=>updateForm('effectiveDate', e.target.value)} /></label>
        <label className="full">Change Summary
          <textarea rows="2" value={form.changeSummary} onChange={e=>updateForm('changeSummary', e.target.value)} placeholder="Initial version / key changes..." />
        </label>
      </div>

      <div className="modal-section-title"><div><b>Assessment file</b><small>PDF, Word or Excel · maximum 50 MB · optional for Draft.</small></div><UploadCloud size={18}/></div>
      <label className="form-label file-upload-field">
        <input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx" onChange={e=>handleFile(e.target.files?.[0] || null)} />
        {file ? <span><FileCheck2 size={16}/> {file.name} · {(file.size / (1024 * 1024)).toFixed(2)} MB</span> : <span><UploadCloud size={16}/> Choose assessment file</span>}
      </label>

      <div className="modal-section-title"><div><b>Test Components</b><small>Define the parts and scoring approach for this version.</small></div><button type="button" className="btn secondary small" onClick={addComponent}><Plus size={14}/> Add component</button></div>
      {components.map((item, index) => (
        <div className="component-editor" key={index}>
          <div className="component-editor-head"><b>Component {index + 1}</b>{components.length > 1 && <button type="button" className="icon-btn" onClick={()=>removeComponent(index)} aria-label="Remove component"><Trash2 size={15}/></button>}</div>
          <div className="form-grid">
            <label>Component Name *<input value={item.name} onChange={e=>updateComponent(index,'name',e.target.value)} placeholder="e.g. Numerical reasoning" required /></label>
            <label>Component Type *
              <select value={item.componentType} onChange={e=>updateComponent(index,'componentType',e.target.value)}>
                <option value="ASSESSMENT">Assessment</option><option value="CASE_STUDY">Case study</option><option value="INTERVIEW">Interview</option><option value="OTHER">Other</option>
              </select>
            </label>
            <label>Delivery Format
              <select value={item.deliveryFormat} onChange={e=>updateComponent(index,'deliveryFormat',e.target.value)}>
                <option value="ONLINE">Online</option><option value="OFFLINE">Offline</option><option value="FILE_UPLOAD">File upload</option><option value="INTERVIEW">Interview</option><option value="MIXED">Mixed</option>
              </select>
            </label>
            <label>Scoring Method *
              <select value={item.scoringMethod} onChange={e=>updateComponent(index,'scoringMethod',e.target.value)}>
                <option value="MANUAL">Manual</option><option value="AUTOMATIC">Automatic</option><option value="MIXED">Mixed</option><option value="NOT_SCORED">Not scored</option>
              </select>
            </label>
            <label>Duration (minutes)<input type="number" min="0" step="1" value={item.duration} onChange={e=>updateComponent(index,'duration',e.target.value)} placeholder="e.g. 45" /></label>
            <label>Question Count<input type="number" min="0" step="1" value={item.questionCount} onChange={e=>updateComponent(index,'questionCount',e.target.value)} placeholder="e.g. 30" /></label>
            <label>Weight (%)<input type="number" min="0" max="100" step="0.01" value={item.weight} onChange={e=>updateComponent(index,'weight',e.target.value)} placeholder="e.g. 100" /></label>
          </div>
        </div>
      ))}

      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-note"><CircleHelp size={16}/> Component weights are optional. If you enter weights for any component, the total across components must equal 100%.</div>
      <div className="modal-actions">
        <button type="button" className="btn secondary" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" className="btn primary" disabled={saving || loadingOrganizations}>
          {saving ? 'Creating Draft...' : 'Create Draft Test'} <ArrowRight size={15}/>
        </button>
      </div>
    </form>
    </>
  );
}

function pageLabel(p){return ({overview:'Overview',candidates:'Candidates',assignments:'Test assignments',results:'Results & evaluation',library:'Test library',mapping:'Job mapping',reports:'Reports',users:'User access',settings:'Settings','candidate-home':'My assessments','candidate-history':'Assessment history','lm-home':'Overview','lm-reviews':'Pending reviews','lm-library':'Test explorer'})[p]||'Overview'}
function InfoIcon(){return <CircleHelp size={16}/>}
function CandidateTable({rows,onSelect}){return <div className="table-scroll"><table className="data-table"><thead><tr><th>Candidate</th><th>Position</th><th>Recruiter</th><th>Progress</th><th>Status</th><th>Score</th><th></th></tr></thead><tbody>{rows.map(c=><tr key={c.id}><td><div className="candidate-cell"><div className="avatar">{c.name.split(' ').map(x=>x[0]).join('').slice(0,2)}</div><div><b>{c.name}</b><small>{c.id}</small></div></div></td><td><span className="position-cell">{c.role}</span><small className="dept-cell">{c.department}</small></td><td>{c.recruiter}</td><td><div className="progress-cell"><Progress value={c.completed/c.tests*100}/><small>{c.completed}/{c.tests}</small></div></td><td><Badge>{c.status}</Badge></td><td><b>{c.score}</b></td><td><button className="icon-btn" onClick={()=>onSelect(c)}><ChevronRight size={17}/></button></td></tr>)}</tbody></table>{rows.length===0&&<div className="empty">No candidates found.</div>}</div>}
function CandidateHome({tab,setTab,start,toast}){return <><SectionTitle eyebrow="CANDIDATE PORTAL · WELCOME BACK" title="Hello, Nattaya" description="Your assessment activities for Senior Financial Analyst."/><div className="candidate-welcome"><div><div className="eyebrow">YOUR APPLICATION</div><h2>Senior Financial Analyst</h2><p>Finance Department · Candidate ID CA-26041</p><div className="welcome-meta"><span><BriefcaseBusiness size={14}/> Full-time</span><span><CalendarIcon/> Applied 08 Dec 2026</span></div></div><div className="welcome-art"><ClipboardCheck size={54}/></div></div><div className="candidate-progress"><div><b>Assessment progress</b><span>3 of 3 completed</span></div><Progress value={100}/><small>All assigned assessments have been submitted. Thank you!</small></div><div className="candidate-tabs">{['To do','Completed'].map(t=><button className={tab===t?'active':''} onClick={()=>setTab(t)} key={t}>{t}</button>)}</div>{tab==='To do'?<div className="empty-card"><div className="empty-check"><CheckCircle2 size={28}/></div><h3>You’re all caught up</h3><p>There are no pending assessments at the moment.</p><button className="btn secondary small" onClick={()=>setTab('Completed')}>View completed assessments</button></div>:<div className="candidate-test-list">{[{name:'Excel Advanced Assessment',detail:'45 minutes · 25 questions',date:'Submitted 12 Dec 2026',score:'86%'},{name:'Analytical Thinking',detail:'30 minutes · 20 questions',date:'Submitted 12 Dec 2026',score:'90%'},{name:'Business Case Study',detail:'File upload · 24 hours',date:'Submitted 15 Dec 2026',score:'Pending'}].map(t=><div className="candidate-test" key={t.name}><div className="file-icon"><FileCheck2 size={19}/></div><div><b>{t.name}</b><small>{t.detail}</small><small>{t.date}</small></div><div className="candidate-test-score"><Badge tone="success">Submitted</Badge><b>{t.score}</b></div></div>)}</div>}</>}
function CalendarIcon(){return <Clock3 size={14}/>}
