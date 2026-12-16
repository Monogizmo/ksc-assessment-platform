export const tests = [
  { id:'TST-001', name:'Excel Advanced Assessment', category:'Functional Skills', department:'Finance', competency:'Data Analysis', duration:'45 min', format:'Online', questions:25, level:'Intermediate', status:'Active', version:'2.1', usage:42, scoring:'Auto + Manual' },
  { id:'TST-002', name:'Analytical Thinking', category:'General Aptitude', department:'HR', competency:'Problem Solving', duration:'30 min', format:'Online', questions:20, level:'Advanced', status:'Active', version:'1.4', usage:36, scoring:'Auto' },
  { id:'TST-003', name:'Customer Service EQ', category:'Soft Skills', department:'Customer Service', competency:'Emotional Intelligence', duration:'25 min', format:'External', questions:0, level:'All levels', status:'Active', version:'1.0', usage:28, scoring:'External result' },
  { id:'TST-004', name:'SQL & Data Query', category:'Technical Skills', department:'IT', competency:'Technical Knowledge', duration:'60 min', format:'Online', questions:30, level:'Intermediate', status:'Active', version:'3.0', usage:19, scoring:'Auto' },
  { id:'TST-005', name:'Business Case Study', category:'Functional Skills', department:'Strategy', competency:'Business Acumen', duration:'24 hrs', format:'File upload', questions:1, level:'Manager+', status:'Active', version:'1.2', usage:14, scoring:'Manual' },
  { id:'TST-006', name:'Leadership Assessment', category:'Soft Skills', department:'All departments', competency:'Leadership', duration:'40 min', format:'External', questions:0, level:'Manager+', status:'Review', version:'0.9', usage:8, scoring:'External result' },
];
export const candidates = [
  { id:'CA-26041', name:'Nattaya S.', role:'Senior Financial Analyst', department:'Finance', recruiter:'Pimchanok', assigned:'12 Dec 2026', due:'18 Dec 2026', tests:3, completed:3, status:'Completed', score:'86%' },
  { id:'CA-26042', name:'Krit T.', role:'Data Analyst', department:'IT', recruiter:'Anupong', assigned:'13 Dec 2026', due:'17 Dec 2026', tests:3, completed:2, status:'In progress', score:'—' },
  { id:'CA-26043', name:'Ploy W.', role:'Customer Experience Officer', department:'Customer Service', recruiter:'Pimchanok', assigned:'14 Dec 2026', due:'19 Dec 2026', tests:2, completed:1, status:'In progress', score:'—' },
  { id:'CA-26044', name:'Thanawat K.', role:'IT Support Specialist', department:'IT', recruiter:'Sirin', assigned:'14 Dec 2026', due:'16 Dec 2026', tests:2, completed:0, status:'Not started', score:'—' },
  { id:'CA-26045', name:'Mali R.', role:'Business Development Manager', department:'Sales', recruiter:'Anupong', assigned:'10 Dec 2026', due:'15 Dec 2026', tests:3, completed:3, status:'Pending review', score:'78%' },
];
export const reviews = [
  { id:'RV-101', candidate:'Mali R.', role:'Business Development Manager', test:'Business Case Study', submitted:'15 Dec 2026, 10:42', recruiter:'Anupong', due:'Today' },
  { id:'RV-102', candidate:'Krit T.', role:'Data Analyst', test:'SQL Practical Assignment', submitted:'15 Dec 2026, 14:18', recruiter:'Anupong', due:'Tomorrow' },
  { id:'RV-103', candidate:'Ploy W.', role:'Customer Experience Officer', test:'Written Response', submitted:'14 Dec 2026, 16:05', recruiter:'Pimchanok', due:'Overdue' },
];
export const jobs = [
  { role:'Senior Financial Analyst', department:'Finance', level:'Senior Officer', required:['Excel Advanced Assessment','Analytical Thinking','Business Case Study'], competency:['Data Analysis','Problem Solving','Business Acumen'], usage:12 },
  { role:'Data Analyst', department:'IT', level:'Officer', required:['SQL & Data Query','Analytical Thinking','Excel Advanced Assessment'], competency:['Technical Knowledge','Problem Solving','Data Analysis'], usage:9 },
  { role:'Customer Experience Officer', department:'Customer Service', level:'Officer', required:['Customer Service EQ','Analytical Thinking'], competency:['Emotional Intelligence','Problem Solving'], usage:18 },
  { role:'Business Development Manager', department:'Sales', level:'Manager', required:['Leadership Assessment','Business Case Study','Analytical Thinking'], competency:['Leadership','Business Acumen','Problem Solving'], usage:6 },
];
