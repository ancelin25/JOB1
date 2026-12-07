const role = document.body.dataset.requiredRole;
const shell = document.getElementById('app-shell');
const ROLE_LABELS = {
  admin: 'Administrator',
  applicant: 'Applicant',
  company_hr: 'Company HR',
  counsellor: 'Career Counsellor'
};
const ROLE_PAGES = {
  admin: [
    ['overview', 'Overview', 'bi-grid-1x2'],
    ['users', 'User management', 'bi-people'],
    ['applicants', 'Applicants', 'bi-person-vcard'],
    ['companies', 'Companies', 'bi-buildings'],
    ['jobs', 'Job vacancies', 'bi-briefcase'],
    ['applications', 'Applications', 'bi-file-earmark-text'],
    ['history', 'Login history', 'bi-clock-history'],
    ['reports', 'Reports', 'bi-bar-chart'],
    ['internships', 'Internships', 'bi-mortarboard'],
    ['counselling', 'Counselling', 'bi-chat-heart'],
    ['interviews', 'Interviews', 'bi-calendar2-check']
  ],
  applicant: [
    ['overview', 'Overview', 'bi-grid-1x2'],
    ['jobs', 'Find jobs', 'bi-search'],
    ['applications', 'My applications', 'bi-file-earmark-text'],
    ['profile', 'My profile', 'bi-person'],
    ['history', 'Login history', 'bi-clock-history'],
    ['internships', 'Internships', 'bi-mortarboard'],
    ['counselling', 'Career guidance', 'bi-chat-heart']
  ],
  company_hr: [
    ['overview', 'Overview', 'bi-grid-1x2'],
    ['jobs', 'Job vacancies', 'bi-briefcase'],
    ['applications', 'Applicants', 'bi-people'],
    ['interviews', 'Interviews', 'bi-calendar2-check'],
    ['profile', 'Company profile', 'bi-buildings']
  ],
  counsellor: [
    ['overview', 'Overview', 'bi-grid-1x2'],
    ['applicants', 'Applicants', 'bi-person-vcard'],
    ['counselling', 'Counselling sessions', 'bi-chat-heart'],
    ['internships', 'Internships', 'bi-mortarboard']
  ]
};

let currentUser = null;
let currentPage = 'overview';
let notice = '';
let jobsCache = [];
let companiesCache = [];
let applicantsCache = [];
let jobSearchValue = '';
let historyFilterDate = '';
let historyUsername = '';
let historyOffset = 0;
let historyTotal = 0;

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function formatDate(value, withTime) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return escapeHtml(value);
  return new Intl.DateTimeFormat(undefined, withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'medium' }).format(date);
}

function statusBadge(status) {
  const safe = escapeHtml(status);
  return `<span class="badge-soft badge-${safe.replace(/\s+/g, '-')}">${safe}</span>`;
}

async function api(url, options) {
  const settings = options || {};
  settings.headers = settings.headers || {};
  if (settings.body && !(settings.body instanceof FormData)) settings.headers['Content-Type'] = 'application/json';
  const response = await fetch(url, settings);
  const data = response.status === 204 ? {} : await response.json();
  if (!response.ok) {
    const error = new Error(data.error || 'The request could not be completed.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function heading(title, description, action) {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${description}</p></div>${action || ''}</div>`;
}

function card(title, body) {
  return `<section class="content-card"><h2>${title}</h2>${body}</section>`;
}

function empty(message) {
  return `<div class="empty-state"><i class="bi bi-inbox"></i>${escapeHtml(message)}</div>`;
}

function makeTable(headers, rows, emptyMessage) {
  if (!rows.length) return empty(emptyMessage || 'Nothing to show yet.');
  return `<div class="table-responsive"><table class="table"><thead><tr>${headers.map((item) => `<th>${item}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

function profileInput(label, name, value, options) {
  const settings = options || {};
  const required = settings.required ? 'required' : '';
  const full = settings.full ? ' full-width' : '';
  if (settings.textarea) {
    return `<div class="${full}"><label class="form-label" for="field-${name}">${label}</label><textarea class="form-control" id="field-${name}" name="${name}" rows="${settings.rows || 3}" ${required}>${escapeHtml(value)}</textarea></div>`;
  }
  return `<div class="${full}"><label class="form-label" for="field-${name}">${label}</label><input class="form-control" id="field-${name}" name="${name}" type="${settings.type || 'text'}" value="${escapeHtml(value)}" ${required}></div>`;
}

function optionsHtml(items, selected, placeholder) {
  return `<option value="">${escapeHtml(placeholder || 'Choose one')}</option>${items.map((item) => {
    const value = typeof item === 'string' ? item : item.value;
    const label = typeof item === 'string' ? item : item.label;
    return `<option value="${escapeHtml(value)}" ${String(value) === String(selected) ? 'selected' : ''}>${escapeHtml(label)}</option>`;
  }).join('')}`;
}

function jobForm(job) {
  const item = job || {};
  const companyOptions = role === 'admin'
    ? `<div><label class="form-label">Company</label><select class="form-select" name="companyId" required>${optionsHtml(companiesCache.map((company) => ({ value: company.id, label: company.companyName })), item.companyId, 'Select company')}</select></div>`
    : '';
  return `<form class="row g-3 mb-4" data-action="job-save">
    <input type="hidden" name="id" value="${escapeHtml(item.id || '')}">
    ${companyOptions}
    <div class="col-md-6"><label class="form-label">Job title</label><input class="form-control" name="title" value="${escapeHtml(item.title || '')}" required></div>
    <div class="col-md-6"><label class="form-label">Location</label><input class="form-control" name="location" value="${escapeHtml(item.location || '')}"></div>
    <div class="col-md-6"><label class="form-label">Employment type</label><select class="form-select" name="employmentType">${optionsHtml(['Full-time', 'Part-time', 'Contract', 'Internship'], item.employmentType || 'Full-time')}</select></div>
    <div class="col-md-6"><label class="form-label">Salary range</label><input class="form-control" name="salaryRange" value="${escapeHtml(item.salaryRange || '')}" placeholder="Optional"></div>
    <div class="col-md-6"><label class="form-label">Application deadline</label><input class="form-control" type="date" name="deadline" value="${escapeHtml(item.deadline ? String(item.deadline).slice(0, 10) : '')}"></div>
    <div class="col-12"><label class="form-label">Description</label><textarea class="form-control" name="description" rows="3" required>${escapeHtml(item.description || '')}</textarea></div>
    <div class="col-12"><label class="form-label">Requirements</label><textarea class="form-control" name="requirements" rows="2">${escapeHtml(item.requirements || '')}</textarea></div>
    <div class="col-12 d-flex gap-2"><button class="btn btn-primary" type="submit">${item.id ? 'Save changes' : 'Post vacancy'}</button>${item.id ? '<button class="btn btn-light" type="button" data-action="cancel-edit">Cancel</button>' : ''}</div>
  </form>`;
}

function jobRows(items, manage) {
  return items.map((job) => {
    const actions = manage
      ? `<button class="btn btn-sm btn-outline-primary me-1" data-action="edit-job" data-id="${job.id}">Edit</button><button class="btn btn-sm btn-outline-danger" data-action="delete-job" data-id="${job.id}">Delete</button>`
      : role === 'applicant'
        ? `<button class="btn btn-sm btn-primary" data-action="apply-job" data-id="${job.id}">Apply</button>`
        : '';
    return `<tr><td><strong>${escapeHtml(job.title)}</strong><div class="small text-secondary">${escapeHtml(job.companyName)}</div></td><td>${escapeHtml(job.location || '—')}</td><td>${escapeHtml(job.employmentType)}</td><td>${escapeHtml(job.salaryRange || '—')}</td><td>${formatDate(job.deadline)}</td><td>${actions}</td></tr>`;
  });
}

function statusSelect(status) {
  return `<select class="form-select form-select-sm" name="status">${optionsHtml(['Pending', 'Under Review', 'Shortlisted', 'Rejected', 'Selected'], status)}</select>`;
}

function applicationRows(items, canReview) {
  return items.map((item) => {
    const reviewerActions = canReview
      ? `<form class="d-flex gap-2 align-items-center" data-action="application-status" data-id="${item.id}">${statusSelect(item.status)}<button class="btn btn-sm btn-outline-primary">Save</button></form>
         <form class="mt-2" data-action="interview-save" data-application-id="${item.id}"><div class="input-group input-group-sm"><input class="form-control" type="datetime-local" name="scheduledAt" required aria-label="Interview date and time"><input class="form-control" name="locationOrLink" placeholder="Location / meeting link"><button class="btn btn-outline-secondary">Schedule</button></div></form>`
      : statusBadge(item.status);
    const resume = item.resumePath ? `<a href="/api/applicants/${escapeHtml(item.applicantId)}/resume" target="_blank" rel="noopener">View resume</a>` : '—';
    const person = role === 'applicant' ? escapeHtml(item.companyName) : `${escapeHtml(item.applicantName)}<div class="small text-secondary">${escapeHtml(item.applicantEmail)}</div>`;
    return `<tr><td>${escapeHtml(item.jobTitle)}</td><td>${person}</td><td>${formatDate(item.appliedAt, true)}</td><td>${resume}</td><td>${canReview ? statusBadge(item.status) : statusBadge(item.status)}</td><td>${reviewerActions}</td></tr>`;
  });
}

function profileForm(profile) {
  const applicant = role === 'applicant';
  const fields = applicant
    ? profileInput('Phone', 'phone', profile.phone) +
      profileInput('Location', 'location', profile.location) +
      profileInput('Education', 'education', profile.education, { textarea: true }) +
      profileInput('Skills', 'skills', profile.skills, { textarea: true }) +
      profileInput('Career interests', 'careerInterests', profile.careerInterests, { textarea: true, full: true })
    : profileInput('Company name', 'companyName', profile.companyName, { required: true }) +
      profileInput('Website', 'website', profile.website, { type: 'url' }) +
      profileInput('Industry', 'industry', profile.industry) +
      profileInput('Location', 'location', profile.location) +
      profileInput('Description', 'description', profile.description, { textarea: true, full: true });
  return `<form data-action="profile-save"><div class="profile-grid">
    ${profileInput('Full name', 'fullName', profile.fullName, { required: true })}
    <div><label class="form-label">Email</label><input class="form-control" value="${escapeHtml(profile.email)}" disabled></div>
    ${fields}
    <div class="full-width"><button class="btn btn-primary mt-2">Save profile</button></div>
  </div></form>
  ${applicant ? `<hr class="my-4"><h2>Resume</h2><p class="form-note">Accepted: PDF, DOC or DOCX. Maximum size: 5 MB.</p>
  ${profile.resumePath ? `<p><a href="/api/applicants/${escapeHtml(profile.applicantId)}/resume" target="_blank" rel="noopener">View current resume</a></p>` : ''}
    <form class="d-flex flex-wrap gap-2" data-action="resume-upload" enctype="multipart/form-data"><input class="form-control" style="max-width:380px" type="file" name="resume" accept=".pdf,.doc,.docx" required><button class="btn btn-outline-primary">Upload resume</button></form>` : ''}`;
}

function internshipRows(items) {
  return items.map((item) => {
    const url = /^https?:\/\//i.test(item.applicationUrl || '') ? `<a class="btn btn-sm btn-outline-primary" href="${escapeHtml(item.applicationUrl)}" target="_blank" rel="noopener">View opportunity</a>` : '—';
    return `<tr><td><strong>${escapeHtml(item.title)}</strong><div class="small text-secondary">${escapeHtml(item.organization)}</div></td><td>${escapeHtml(item.description)}</td><td>${escapeHtml(item.location || '—')}</td><td>${formatDate(item.deadline)}</td><td>${url}</td></tr>`;
  });
}

function counsellingRows(items, canManage) {
  return items.map((item) => `<tr><td>${escapeHtml(item.applicantName || '')}<div class="small text-secondary">${escapeHtml(item.applicantEmail || '')}</div></td><td>${escapeHtml(item.topic)}</td><td>${formatDate(item.scheduledAt, true)}</td><td>${statusBadge(item.status)}</td><td>${canManage ? `<form class="d-flex gap-2" data-action="counselling-update" data-id="${item.id}"><select class="form-select form-select-sm" name="status">${optionsHtml(['Requested', 'Scheduled', 'Completed', 'Cancelled'], item.status)}</select><input class="form-control form-control-sm" type="datetime-local" name="scheduledAt" aria-label="Session date"><button class="btn btn-sm btn-outline-primary">Save</button></form>` : '—'}</td></tr>`);
}

async function renderOverview() {
  const stats = await api('/api/overview');
  const definitions = {
    admin: [
      ['Total users', stats.totalUsers, 'bi-people'],
      ['Applicants', stats.totalApplicants, 'bi-person-vcard'],
      ['Companies', stats.totalCompanies, 'bi-buildings'],
      ['Job vacancies', stats.totalJobs, 'bi-briefcase'],
      ['Applications', stats.totalApplications, 'bi-file-earmark-text']
    ],
    applicant: [
      ['My applications', stats.myApplications, 'bi-file-earmark-text'],
      ['Shortlisted', stats.shortlisted, 'bi-check2-circle'],
      ['Selected', stats.selected, 'bi-award'],
      ['Open vacancies', stats.totalJobs, 'bi-briefcase']
    ],
    company_hr: [
      ['My vacancies', stats.myJobs, 'bi-briefcase'],
      ['Applications received', stats.receivedApplications, 'bi-people'],
      ['All applicants', stats.totalApplicants, 'bi-person-vcard']
    ],
    counsellor: [
      ['Applicants', stats.totalApplicants, 'bi-person-vcard'],
      ['My counselling sessions', stats.counsellingSessions, 'bi-chat-heart'],
      ['Internship opportunities', stats.totalInternships, 'bi-mortarboard']
    ]
  };
  const items = definitions[role];
  return `${heading(`Welcome, ${escapeHtml(currentUser.fullName)}`, 'Here is an overview of your Career Connect workspace.')}
    <div class="row g-3 mb-4">${items.map(([label, value, icon]) => `<div class="col-6 col-xl-${items.length > 4 ? '2' : '3'}"><div class="stat-card"><div class="stat-icon"><i class="bi ${icon}"></i></div><div class="stat-label">${label}</div><div class="stat-value">${Number(value || 0).toLocaleString()}</div></div></div>`).join('')}</div>
    ${card('Quick actions', `<div class="d-flex flex-wrap gap-2">${(ROLE_PAGES[role] || []).filter((item) => item[0] !== 'overview').slice(0, 5).map((item) => `<button class="btn btn-outline-primary" data-page="${item[0]}"><i class="bi ${item[2]} me-1"></i>${item[1]}</button>`).join('')}</div>`)}`;
}

async function renderJobs() {
  if (role === 'admin') companiesCache = await api('/api/companies');
  jobsCache = await api(`/api/jobs?search=${encodeURIComponent(jobSearchValue)}`);
  const canManage = role === 'admin' || role === 'company_hr';
  const form = canManage ? jobForm() : '';
  const headers = ['Position', 'Location', 'Type', 'Salary range', 'Deadline', ''];
  return `${heading(role === 'applicant' ? 'Find your next opportunity' : 'Job vacancies', canManage ? 'Create and manage open positions.' : 'Search open vacancies and apply to the roles that fit you.')}
    ${card(canManage ? 'Post a vacancy' : 'Search opportunities', canManage ? form : `<form class="toolbar" data-action="job-search"><input class="form-control" id="job-search" name="search" value="${escapeHtml(jobSearchValue)}" placeholder="Job title, company..."><button class="btn btn-primary">Search</button><button class="btn btn-outline-secondary" type="button" data-action="clear-job-search">Clear</button></form>`)}
    ${card(`Available vacancies <span class="badge-soft ms-1">${jobsCache.length}</span>`, makeTable(headers, jobRows(jobsCache, canManage), 'No vacancies match your search.'))}`;
}

async function renderApplications() {
  const items = await api('/api/applications');
  const canReview = role === 'admin' || role === 'company_hr';
  return `${heading(role === 'applicant' ? 'My applications' : 'Applications & applicants', role === 'applicant' ? 'Follow each application from submission through decision.' : 'Review submitted applications and coordinate interviews.')}
    ${card('Application tracker', makeTable(['Job', role === 'applicant' ? 'Company' : 'Applicant', 'Applied', 'Resume', 'Current status', 'Action'], applicationRows(items, canReview), 'Applications will appear here when candidates apply.'))}`;
}

async function renderProfile() {
  const profile = await api('/api/profile');
  return `${heading(role === 'applicant' ? 'Applicant profile' : 'Company profile', 'Keep your information current so opportunities and decisions have the right context.')}
    ${card('Profile details', profileForm(profile))}`;
}

async function renderHistory() {
  const date = historyFilterDate;
  const username = historyUsername;
  const query = new URLSearchParams();
  if (date) query.set('date', date);
  if (username && role === 'admin') query.set('username', username);
  query.set('limit', '50');
  query.set('offset', String(historyOffset));
  const result = await api(`/api/history?${query.toString()}`);
  historyTotal = Number(result.total || 0);
  const filters = `<form class="toolbar" data-action="history-search">${role === 'admin' ? `<input class="form-control" name="username" id="history-username" value="${escapeHtml(username)}" placeholder="Search username">` : ''}<input class="form-control" type="date" name="date" id="history-date" value="${escapeHtml(date)}"><button class="btn btn-primary">Filter</button><button class="btn btn-outline-secondary" type="button" data-action="clear-history">Clear</button></form>`;
  const firstItem = historyTotal ? historyOffset + 1 : 0;
  const lastItem = Math.min(historyOffset + result.rows.length, historyTotal);
  const pagination = `<div class="d-flex justify-content-between align-items-center mt-3"><span class="small text-secondary">Showing ${firstItem}-${lastItem} of ${historyTotal}</span><div class="d-flex gap-2"><button class="btn btn-sm btn-outline-secondary" data-action="history-prev" ${historyOffset === 0 ? 'disabled' : ''}>Previous</button><button class="btn btn-sm btn-outline-secondary" data-action="history-next" ${historyOffset + result.rows.length >= historyTotal ? 'disabled' : ''}>Next</button></div></div>`;
  return `${heading('Login history', role === 'admin' ? 'Audit sign-in attempts across all accounts.' : 'Review your own previous sign-in attempts.')}
    ${card('Filter history', filters)}
    ${card('All sign-ins', `${makeTable(['Login ID', 'Username', 'Role', 'Login time', 'Logout time', 'Result', 'IP address'], result.rows.map((item) => `<tr><td>${escapeHtml(item.loginId)}</td><td>${escapeHtml(item.username)}</td><td>${escapeHtml(ROLE_LABELS[item.role] || item.role)}</td><td>${formatDate(item.loginAt, true)}</td><td>${formatDate(item.logoutAt, true)}</td><td>${statusBadge(item.status)}</td><td>${escapeHtml(item.ipAddress || '—')}</td></tr>`), 'No login records found.')}${pagination}`)}`;
}

async function renderUsers() {
  const users = await api('/api/users');
  const rows = users.map((user) => `<tr><td>${escapeHtml(user.fullName)}</td><td>${escapeHtml(user.username)}</td><td>${escapeHtml(user.email)}</td><td>${escapeHtml(ROLE_LABELS[user.role])}</td><td>${user.isActive ? statusBadge('Active') : statusBadge('Inactive')}</td><td><button class="btn btn-sm ${user.isActive ? 'btn-outline-danger' : 'btn-outline-success'}" data-action="toggle-user" data-id="${user.id}" data-active="${user.isActive ? 'false' : 'true'}">${user.isActive ? 'Deactivate' : 'Activate'}</button></td></tr>`);
  const form = `<form class="row g-3" data-action="user-create">
    <div class="col-md-6"><label class="form-label">Full name</label><input class="form-control" name="fullName" required></div>
    <div class="col-md-6"><label class="form-label">Username</label><input class="form-control" name="username" autocomplete="off" required></div>
    <div class="col-md-6"><label class="form-label">Email</label><input class="form-control" name="email" type="email" required></div>
    <div class="col-md-6"><label class="form-label">Role</label><select class="form-select" name="role" required>${optionsHtml([{ value: 'applicant', label: 'Applicant' }, { value: 'company_hr', label: 'Company HR' }, { value: 'counsellor', label: 'Career Counsellor' }, { value: 'admin', label: 'Administrator' }])}</select></div>
    <div class="col-md-6"><label class="form-label">Temporary password</label><input class="form-control" name="password" type="password" minlength="10" autocomplete="new-password" required><div class="form-note">At least 10 characters; share it securely with the new user.</div></div>
    <div class="col-md-6"><label class="form-label">Company name <span class="text-secondary">(Company HR only)</span></label><input class="form-control" name="companyName"></div>
    <div class="col-12"><button class="btn btn-primary">Create account</button></div>
  </form>`;
  return `${heading('User management', 'Create system accounts and control access. Passwords are stored as bcrypt hashes.')}
    ${card('Create an account', form)}
    ${card(`All accounts (${users.length})`, makeTable(['Full name', 'Username', 'Email', 'Role', 'Account', 'Access'], rows, 'No user accounts found.'))}`;
}

async function renderApplicants() {
  applicantsCache = await api('/api/applicants');
  const rows = applicantsCache.map((person) => `<tr><td><strong>${escapeHtml(person.fullName)}</strong><div class="small text-secondary">${escapeHtml(person.email)}</div></td><td>${escapeHtml(person.phone || '—')}</td><td>${escapeHtml(person.location || '—')}</td><td>${escapeHtml(person.education || '—')}</td><td>${escapeHtml(person.skills || '—')}</td><td>${person.resumePath ? `<a href="/api/applicants/${escapeHtml(person.applicantId)}/resume" target="_blank" rel="noopener">View resume</a>` : '—'}</td></tr>`);
  return `${heading('Applicants', 'Review candidate profiles, skills and resumes.')}
    ${card(`Applicant directory (${applicantsCache.length})`, makeTable(['Candidate', 'Phone', 'Location', 'Education', 'Skills', 'Resume'], rows, 'No applicant profiles are available.'))}`;
}

async function renderCompanies() {
  companiesCache = await api('/api/companies');
  const rows = companiesCache.map((company) => `<tr><td>${escapeHtml(company.companyName)}</td><td>${escapeHtml(company.industry || '—')}</td><td>${escapeHtml(company.location || '—')}</td><td>${escapeHtml(company.username)}</td><td>${escapeHtml(company.email)}</td><td>${company.isActive ? statusBadge('Active') : statusBadge('Inactive')}</td></tr>`);
  return `${heading('Company management', 'Review registered employers and their account status.')}
    ${card(`Registered companies (${companiesCache.length})`, makeTable(['Company', 'Industry', 'Location', 'HR username', 'Email', 'Account'], rows, 'No company profiles found.'))}`;
}

async function renderInternships() {
  const items = await api('/api/internships');
  const canAdd = role === 'admin' || role === 'counsellor';
  const form = canAdd ? `<form class="row g-3 mb-4" data-action="internship-create">
    <div class="col-md-6"><label class="form-label">Opportunity title</label><input class="form-control" name="title" required></div>
    <div class="col-md-6"><label class="form-label">Organization</label><input class="form-control" name="organization" required></div>
    <div class="col-md-6"><label class="form-label">Location</label><input class="form-control" name="location"></div>
    <div class="col-md-6"><label class="form-label">Application URL</label><input class="form-control" name="applicationUrl" type="url"></div>
    <div class="col-md-6"><label class="form-label">Deadline</label><input class="form-control" name="deadline" type="date"></div>
    <div class="col-12"><label class="form-label">Description</label><textarea class="form-control" name="description" rows="2" required></textarea></div>
    <div class="col-12"><button class="btn btn-primary">Add opportunity</button></div></form>` : '';
  return `${heading('Internship opportunities', 'Explore practical experience and early-career opportunities.')}
    ${canAdd ? card('Publish an internship', form) : ''}
    ${card(`Opportunities (${items.length})`, makeTable(['Opportunity', 'Description', 'Location', 'Deadline', 'Link'], internshipRows(items), 'No internship opportunities have been posted.'))}`;
}

async function renderCounselling() {
  const items = await api('/api/counselling');
  const canManage = role === 'counsellor' || role === 'admin';
  let form = '';
  if (role === 'applicant') {
    form = `<form class="row g-3 mb-4" data-action="counselling-create"><div class="col-md-8"><label class="form-label">What would you like guidance on?</label><input class="form-control" name="topic" placeholder="Career direction, skills, interview preparation..." required></div><div class="col-md-4 d-flex align-items-end"><button class="btn btn-primary">Request a session</button></div></form>`;
  } else if (role === 'counsellor') {
    if (!applicantsCache.length) applicantsCache = await api('/api/applicants');
    form = `<form class="row g-3 mb-4" data-action="counselling-create"><div class="col-md-5"><label class="form-label">Applicant</label><select class="form-select" name="applicantId" required>${optionsHtml(applicantsCache.map((person) => ({ value: person.applicantId, label: `${person.fullName} - ${person.email}` })))}</select></div><div class="col-md-4"><label class="form-label">Topic</label><input class="form-control" name="topic" required></div><div class="col-md-3"><label class="form-label">Schedule</label><input class="form-control" type="datetime-local" name="scheduledAt"></div><div class="col-12"><label class="form-label">Notes / recommendations</label><textarea class="form-control" name="notes" rows="2"></textarea></div><div class="col-12"><button class="btn btn-primary">Create session</button></div></form>`;
  }
  return `${heading('Career guidance', role === 'applicant' ? 'Request support and keep track of your guidance sessions.' : 'Coordinate applicant sessions, recommendations and follow-up.')}
    ${form ? card(role === 'applicant' ? 'Request a counselling session' : 'Create a counselling session', form) : ''}
    ${card('Session history', makeTable(['Applicant', 'Topic', 'Scheduled', 'Status', 'Manage'], counsellingRows(items, canManage), 'No counselling sessions found.'))}
    ${card('Career resources', '<div class="row g-3"><div class="col-md-4"><div class="p-3 rounded-3 bg-light"><strong>Skills development</strong><p class="small text-secondary mb-0 mt-2">Identify role-specific skills and build a learning plan with measurable milestones.</p></div></div><div class="col-md-4"><div class="p-3 rounded-3 bg-light"><strong>Interview preparation</strong><p class="small text-secondary mb-0 mt-2">Practice concise examples using the situation, action and result format.</p></div></div><div class="col-md-4"><div class="p-3 rounded-3 bg-light"><strong>Career planning</strong><p class="small text-secondary mb-0 mt-2">Connect your interests and strengths to realistic next-step opportunities.</p></div></div></div>')}`;
}

async function renderInterviews() {
  const items = await api('/api/interviews');
  const rows = items.map((item) => {
    let location = escapeHtml(item.locationOrLink || '—');
    if (item.locationOrLink && /^https?:\/\//i.test(item.locationOrLink)) {
      location = `<a href="${escapeHtml(item.locationOrLink)}" target="_blank" rel="noopener">${escapeHtml(item.locationOrLink)}</a>`;
    }
    return `<tr><td>${escapeHtml(item.jobTitle)}</td><td>${escapeHtml(item.applicantName)}</td><td>${formatDate(item.scheduledAt, true)}</td><td>${location}</td><td>${escapeHtml(item.notes || '—')}</td></tr>`;
  });
  return `${heading('Interviews', 'Review scheduled applicant interviews and meeting details.')}
    ${card('Interview schedule', makeTable(['Position', 'Applicant', 'Date & time', 'Location / link', 'Notes'], rows, 'No interviews have been scheduled.'))}`;
}

async function renderReports() {
  const report = await api('/api/reports');
  const statusRows = report.applicationsByStatus.map((row) => `<tr><td>${statusBadge(row.status)}</td><td>${Number(row.total).toLocaleString()}</td></tr>`);
  const companyRows = report.jobsByCompany.map((row) => `<tr><td>${escapeHtml(row.companyName)}</td><td>${Number(row.totalJobs).toLocaleString()}</td></tr>`);
  return `${heading('Reports', 'A snapshot of job application outcomes and employer activity.')}
    <div class="row g-3">${`<div class="col-xl-6">${card('Applications by status', makeTable(['Status', 'Applications'], statusRows, 'No application data yet.'))}</div><div class="col-xl-6">${card('Vacancies by company', makeTable(['Company', 'Vacancies'], companyRows, 'No company vacancy data yet.'))}</div>`}</div>`;
}

const pageRenderers = {
  overview: renderOverview,
  jobs: renderJobs,
  applications: renderApplications,
  profile: renderProfile,
  history: renderHistory,
  users: renderUsers,
  applicants: renderApplicants,
  companies: renderCompanies,
  internships: renderInternships,
  counselling: renderCounselling,
  interviews: renderInterviews,
  reports: renderReports
};

async function showPage(page) {
  if (!pageRenderers[page] || !ROLE_PAGES[role].some((item) => item[0] === page)) return;
  currentPage = page;
  const main = document.querySelector('.main-content');
  document.querySelectorAll('.nav-link-cc').forEach((link) => link.classList.toggle('active', link.dataset.page === page));
  main.innerHTML = notice ? `<div class="alert alert-info py-2">${escapeHtml(notice)}</div>` : '';
  notice = '';
  try {
    main.insertAdjacentHTML('beforeend', await pageRenderers[page]());
  } catch (error) {
    if (error.status === 401) return window.location.assign('/');
    main.innerHTML = `<div class="alert alert-danger">${escapeHtml(error.message)}</div>`;
  }
  document.querySelector('.sidebar').classList.remove('open');
  window.scrollTo(0, 0);
}

async function showNotice(message, page) {
  notice = message;
  await showPage(page || currentPage);
}

function formObject(form) {
  return Object.fromEntries(new FormData(form));
}

async function handleSubmit(form) {
  const action = form.dataset.action;
  const data = formObject(form);
  if (action === 'job-search') {
    jobSearchValue = data.search || '';
    return showPage('jobs');
  }
  if (action === 'history-search') {
    historyFilterDate = data.date || '';
    historyUsername = data.username || '';
    historyOffset = 0;
    return showPage('history');
  }
  if (action === 'job-save') {
    const id = data.id;
    delete data.id;
    await api(id ? `/api/jobs/${id}` : '/api/jobs', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(data)
    });
    return showNotice(id ? 'Vacancy updated.' : 'Vacancy posted.', 'jobs');
  }
  if (action === 'profile-save') {
    await api('/api/profile', { method: 'PUT', body: JSON.stringify(data) });
    currentUser.fullName = data.fullName;
    document.getElementById('user-full-name').textContent = data.fullName;
    return showNotice('Profile saved.', 'profile');
  }
  if (action === 'resume-upload') {
    await api('/api/profile/resume', { method: 'POST', body: new FormData(form) });
    return showNotice('Resume uploaded successfully.', 'profile');
  }
  if (action === 'user-create') {
    await api('/api/users', { method: 'POST', body: JSON.stringify(data) });
    return showNotice('Account created successfully.', 'users');
  }
  if (action === 'apply-job') {
    await api('/api/applications', { method: 'POST', body: JSON.stringify(data) });
    return showNotice('Application submitted.', 'applications');
  }
  if (action === 'application-status') {
    await api(`/api/applications/${form.dataset.id}/status`, { method: 'PATCH', body: JSON.stringify(data) });
    return showNotice('Application status updated.', 'applications');
  }
  if (action === 'interview-save') {
    data.applicationId = form.dataset.applicationId;
    await api('/api/interviews', { method: 'POST', body: JSON.stringify(data) });
    return showNotice('Interview scheduled.', 'applications');
  }
  if (action === 'internship-create') {
    await api('/api/internships', { method: 'POST', body: JSON.stringify(data) });
    return showNotice('Internship opportunity added.', 'internships');
  }
  if (action === 'counselling-create') {
    await api('/api/counselling', { method: 'POST', body: JSON.stringify(data) });
    return showNotice('Counselling session saved.', 'counselling');
  }
  if (action === 'counselling-update') {
    await api(`/api/counselling/${form.dataset.id}`, { method: 'PATCH', body: JSON.stringify(data) });
    return showNotice('Counselling session updated.', 'counselling');
  }
}

shell.addEventListener('click', async (event) => {
  const pageButton = event.target.closest('[data-page]');
  if (pageButton) return showPage(pageButton.dataset.page);

  const button = event.target.closest('[data-action]');
  if (!button) return;
  try {
    switch (button.dataset.action) {
      case 'logout':
        await api('/api/auth/logout', { method: 'POST' });
        window.location.assign('/');
        break;
      case 'toggle-sidebar':
        document.querySelector('.sidebar').classList.toggle('open');
        break;
      case 'edit-job':
        await showPage('jobs');
        document.querySelector('[data-action="job-save"] [name="id"]').value = button.dataset.id;
        const job = jobsCache.find((item) => String(item.id) === button.dataset.id);
        if (job) {
          const form = document.querySelector('[data-action="job-save"]');
          ['title', 'description', 'requirements', 'location', 'employmentType', 'salaryRange', 'deadline', 'companyId'].forEach((key) => {
            if (form.elements[key]) form.elements[key].value = job[key] || '';
          });
          form.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        break;
      case 'delete-job':
        if (window.confirm('Archive this vacancy? Existing applications and interview records will be retained.')) {
          await api(`/api/jobs/${button.dataset.id}`, { method: 'DELETE' });
          await showNotice('Vacancy archived. Application history is retained.', 'jobs');
        }
        break;
      case 'apply-job': {
        const coverLetter = window.prompt('Add a short cover letter (optional):');
        if (coverLetter === null) break;
        await api('/api/applications', { method: 'POST', body: JSON.stringify({ jobId: button.dataset.id, coverLetter }) });
        await showNotice('Application submitted.', 'applications');
        break;
      }
      case 'toggle-user':
        await api(`/api/users/${button.dataset.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ isActive: button.dataset.active === 'true' })
        });
        await showNotice('User account status updated.', 'users');
        break;
      case 'cancel-edit':
        await showPage('jobs');
        break;
      case 'clear-job-search':
        jobSearchValue = '';
        await showPage('jobs');
        break;
      case 'clear-history':
        historyFilterDate = '';
        historyUsername = '';
        historyOffset = 0;
        await showPage('history');
        break;
      case 'history-prev':
        historyOffset = Math.max(0, historyOffset - 50);
        await showPage('history');
        break;
      case 'history-next':
        historyOffset += 50;
        await showPage('history');
        break;
      default:
        break;
    }
  } catch (error) {
    await showNotice(error.message, currentPage);
  }
});

shell.addEventListener('submit', async (event) => {
  const form = event.target.closest('form[data-action]');
  if (!form) return;
  event.preventDefault();
  try {
    await handleSubmit(form);
  } catch (error) {
    await showNotice(error.message, currentPage);
  }
});

async function initialize() {
  try {
    const response = await api('/api/auth/me');
    currentUser = response.user;
    if (!currentUser) return window.location.assign('/');
    if (currentUser.role !== role) {
      const target = { admin: 'admin.html', applicant: 'applicant.html', company_hr: 'company.html', counsellor: 'counsellor.html' }[currentUser.role];
      return window.location.assign(`/${target}`);
    }
    const nav = ROLE_PAGES[role].map(([page, label, icon]) => `<button class="nav-link-cc ${page === currentPage ? 'active' : ''}" data-page="${page}"><i class="bi ${icon}"></i><span>${label}</span></button>`).join('');
    shell.innerHTML = `<header class="topbar"><div class="topbar-inner">
      <div class="d-flex align-items-center gap-2"><button class="btn btn-light sidebar-toggle" data-action="toggle-sidebar" aria-label="Open navigation"><i class="bi bi-list"></i></button><div class="topbar-brand"><div class="brand-mark"><i class="bi bi-compass-fill"></i></div><span>Career Connect</span></div></div>
      <div class="topbar-actions"><div class="user-chip"><div class="user-avatar">${escapeHtml((currentUser.fullName || 'U').charAt(0).toUpperCase())}</div><div class="user-detail"><strong id="user-full-name">${escapeHtml(currentUser.fullName)}</strong><small>${escapeHtml(ROLE_LABELS[role])}</small></div></div><button class="btn btn-outline-secondary btn-sm" data-action="logout"><i class="bi bi-box-arrow-right me-1"></i><span class="d-none d-sm-inline">Sign out</span></button></div>
      </div></header><aside class="sidebar"><div class="sidebar-label">WORKSPACE</div><nav>${nav}</nav><div class="sidebar-label mt-4">ACCOUNT</div><div class="px-3 py-2 small text-secondary"><i class="bi bi-shield-check me-2"></i>Secure session</div></aside><main class="main-content"></main>`;
    await showPage('overview');
  } catch (error) {
    if (error.status === 401) return window.location.assign('/');
    shell.innerHTML = `<main class="container py-5"><div class="alert alert-danger">${escapeHtml(error.message)}</div><a href="/">Return to sign in</a></main>`;
  }
}

initialize();
