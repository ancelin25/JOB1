const express = require('express');
const bcrypt = require('bcrypt');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const pool = require('../config/database');
const { allowRoles } = require('../middleware/auth');

const router = express.Router();
const JOB_STATUSES = ['Pending', 'Under Review', 'Shortlisted', 'Rejected', 'Selected'];
const USER_ROLES = ['admin', 'applicant', 'company_hr', 'counsellor'];
const uploadDir = path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, uploadDir),
  filename: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    callback(null, `${Date.now()}-${require('crypto').randomBytes(8).toString('hex')}${extension}`);
  }
});
const resumeUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const allowed = ['.pdf', '.doc', '.docx'];
    if (!allowed.includes(extension)) return callback(new Error('Resume must be a PDF, DOC or DOCX file.'));
    callback(null, true);
  }
});

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

async function findApplicantId(userId) {
  const [rows] = await pool.execute('SELECT id FROM applicants WHERE user_id = ?', [userId]);
  return rows[0] ? rows[0].id : null;
}

async function findCompanyId(userId) {
  const [rows] = await pool.execute('SELECT id FROM companies WHERE user_id = ?', [userId]);
  return rows[0] ? rows[0].id : null;
}

async function canManageJob(user, jobId) {
  if (user.role === 'admin') return true;
  const companyId = await findCompanyId(user.id);
  if (!companyId) return false;
  const [rows] = await pool.execute('SELECT id FROM jobs WHERE id = ? AND company_id = ? AND is_active = 1', [jobId, companyId]);
  return rows.length > 0;
}

function isHttpUrl(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch (_error) {
    return false;
  }
}

function mysqlDateTime(value) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(text)) return null;
  return text.replace('T', ' ') + (text.length === 16 ? ':00' : '');
}

router.get('/overview', asyncRoute(async (req, res) => {
  const user = req.session.user;
  const [[userStats]] = await pool.query('SELECT COUNT(*) AS totalUsers FROM users');
  const [[applicantStats]] = await pool.query('SELECT COUNT(*) AS totalApplicants FROM applicants');
  const [[companyStats]] = await pool.query('SELECT COUNT(*) AS totalCompanies FROM companies');
  const [[jobStats]] = await pool.query('SELECT COUNT(*) AS totalJobs FROM jobs WHERE is_active = 1');
  const [[applicationStats]] = await pool.query('SELECT COUNT(*) AS totalApplications FROM applications');
  const [[internshipStats]] = await pool.query('SELECT COUNT(*) AS totalInternships FROM internships');

  const data = {
    totalUsers: userStats.totalUsers,
    totalApplicants: applicantStats.totalApplicants,
    totalCompanies: companyStats.totalCompanies,
    totalJobs: jobStats.totalJobs,
    totalApplications: applicationStats.totalApplications,
    totalInternships: internshipStats.totalInternships
  };
  if (user.role === 'applicant') {
    const applicantId = await findApplicantId(user.id);
    const [[counts]] = applicantId
      ? await pool.execute(
        `SELECT COUNT(*) AS applications,
          SUM(status = 'Shortlisted') AS shortlisted,
          SUM(status = 'Selected') AS selected
         FROM applications WHERE applicant_id = ?`,
        [applicantId]
      )
      : [[{ applications: 0, shortlisted: 0, selected: 0 }]];
    data.myApplications = counts.applications || 0;
    data.shortlisted = counts.shortlisted || 0;
    data.selected = counts.selected || 0;
  } else if (user.role === 'company_hr') {
    const companyId = await findCompanyId(user.id);
    const [[counts]] = companyId
      ? await pool.execute(
        `SELECT COUNT(DISTINCT CASE WHEN j.is_active = 1 THEN j.id END) AS myJobs, COUNT(a.id) AS receivedApplications
         FROM jobs j LEFT JOIN applications a ON a.job_id = j.id
         WHERE j.company_id = ?`,
        [companyId]
      )
      : [[{ myJobs: 0, receivedApplications: 0 }]];
    data.myJobs = counts.myJobs || 0;
    data.receivedApplications = counts.receivedApplications || 0;
  } else if (user.role === 'counsellor') {
    const [[counts]] = await pool.execute(
      'SELECT COUNT(*) AS counsellingSessions FROM counselling_sessions WHERE counsellor_id = ?',
      [user.id]
    );
    data.counsellingSessions = counts.counsellingSessions || 0;
  }
  res.json(data);
}));

router.get('/users', allowRoles('admin'), asyncRoute(async (req, res) => {
  const search = `%${String(req.query.search || '').trim().slice(0, 100)}%`;
  const role = USER_ROLES.includes(req.query.role) ? req.query.role : null;
  const [rows] = await pool.execute(
    `SELECT id, username, email, role, full_name AS fullName, is_active AS isActive, created_at AS createdAt
     FROM users WHERE (username LIKE ? OR email LIKE ? OR full_name LIKE ?)
     AND (? IS NULL OR role = ?) ORDER BY created_at DESC LIMIT 300`,
    [search, search, search, role, role]
  );
  res.json(rows);
}));

router.post('/users', allowRoles('admin'), asyncRoute(async (req, res) => {
  const { username, email, password, role, fullName, companyName } = req.body;
  if (!String(username || '').trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim()) ||
      typeof password !== 'string' || password.length < 10 || !USER_ROLES.includes(role) || !String(fullName || '').trim()) {
    return res.status(400).json({ error: 'Provide a username, valid email, full name, role and password of at least 10 characters.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await connection.execute(
      'INSERT INTO users (username, email, password_hash, role, full_name) VALUES (?, ?, ?, ?, ?)',
      [String(username).trim(), String(email).trim(), passwordHash, role, String(fullName).trim()]
    );
    if (role === 'applicant') {
      await connection.execute('INSERT INTO applicants (user_id) VALUES (?)', [result.insertId]);
    } else if (role === 'company_hr') {
      const name = String(companyName || '').trim();
      if (!name) throw Object.assign(new Error('Company name is required for a Company HR account.'), { status: 400 });
      await connection.execute('INSERT INTO companies (user_id, company_name) VALUES (?, ?)', [result.insertId, name]);
    }
    await connection.commit();
    res.status(201).json({ id: result.insertId, message: 'User account created.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      error.status = 409;
      error.message = 'That username or email is already in use.';
    }
    throw error;
  } finally {
    connection.release();
  }
}));

router.patch('/users/:id/status', allowRoles('admin'), asyncRoute(async (req, res) => {
  if (typeof req.body.isActive !== 'boolean') return res.status(400).json({ error: 'Account status must be true or false.' });
  const active = req.body.isActive;
  if (!active && Number(req.params.id) === req.session.user.id) {
    return res.status(400).json({ error: 'You cannot deactivate the account you are currently using.' });
  }
  const [result] = await pool.execute('UPDATE users SET is_active = ? WHERE id = ?', [active, req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'User was not found.' });
  res.json({ message: 'Account status updated.' });
}));

router.get('/companies', allowRoles('admin'), asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT c.id, c.company_name AS companyName, c.industry, c.location,
      u.username, u.email, u.is_active AS isActive
     FROM companies c JOIN users u ON u.id = c.user_id ORDER BY c.company_name`
  );
  res.json(rows);
}));

router.get('/applicants', allowRoles('admin', 'company_hr', 'counsellor'), asyncRoute(async (req, res) => {
  let where = '';
  const params = [];
  if (req.session.user.role === 'company_hr') {
    const companyId = await findCompanyId(req.session.user.id);
    where = 'WHERE EXISTS (SELECT 1 FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.applicant_id = p.id AND j.company_id = ?)';
    params.push(companyId || 0);
  }
  const [rows] = await pool.execute(
    `SELECT p.id AS applicantId, u.id AS userId, u.full_name AS fullName, u.email,
      p.phone, p.location, p.education, p.skills, p.resume_path AS resumePath,
      p.career_interests AS careerInterests
     FROM applicants p JOIN users u ON u.id = p.user_id ${where}
     ORDER BY u.full_name LIMIT 500`,
    params
  );
  res.json(rows);
}));

router.get('/profile', allowRoles('applicant', 'company_hr'), asyncRoute(async (req, res) => {
  const user = req.session.user;
  if (user.role === 'applicant') {
    const [rows] = await pool.execute(
      `SELECT p.id AS applicantId, u.full_name AS fullName, u.email, p.phone, p.location, p.education, p.skills,
        p.resume_path AS resumePath, p.career_interests AS careerInterests
       FROM users u JOIN applicants p ON p.user_id = u.id WHERE u.id = ?`,
      [user.id]
    );
    return res.json(rows[0] || {});
  }
  const [rows] = await pool.execute(
    `SELECT u.full_name AS fullName, u.email, c.company_name AS companyName, c.website,
      c.industry, c.description, c.location
     FROM users u JOIN companies c ON c.user_id = u.id WHERE u.id = ?`,
    [user.id]
  );
  res.json(rows[0] || {});
}));

router.get('/applicants/:id/resume', asyncRoute(async (req, res) => {
  const user = req.session.user;
  const [rows] = await pool.execute(
    `SELECT p.user_id AS userId, p.resume_path AS resumePath FROM applicants p WHERE p.id = ?`,
    [req.params.id]
  );
  const applicant = rows[0];
  if (!applicant || !applicant.resumePath) return res.status(404).json({ error: 'Resume was not found.' });

  let permitted = user.role === 'admin' || user.role === 'counsellor' || applicant.userId === user.id;
  if (!permitted && user.role === 'company_hr') {
    const companyId = await findCompanyId(user.id);
    const [applications] = await pool.execute(
      `SELECT a.id FROM applications a JOIN jobs j ON j.id = a.job_id
       WHERE a.applicant_id = ? AND j.company_id = ? LIMIT 1`,
      [req.params.id, companyId || 0]
    );
    permitted = applications.length > 0;
  }
  if (!permitted) return res.status(403).json({ error: 'You do not have permission to view this resume.' });

  const filename = path.basename(applicant.resumePath);
  const filePath = path.join(uploadDir, filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Resume file is no longer available.' });
  res.sendFile(filePath);
}));

router.put('/profile', allowRoles('applicant', 'company_hr'), asyncRoute(async (req, res) => {
  const user = req.session.user;
  const { fullName } = req.body;
  if (!String(fullName || '').trim()) return res.status(400).json({ error: 'Full name is required.' });
  await pool.execute('UPDATE users SET full_name = ? WHERE id = ?', [String(fullName).trim(), user.id]);
  if (user.role === 'applicant') {
    const { phone, location, education, skills, careerInterests } = req.body;
    await pool.execute(
      `UPDATE applicants SET phone = ?, location = ?, education = ?, skills = ?, career_interests = ?
       WHERE user_id = ?`,
      [phone || null, location || null, education || null, skills || null, careerInterests || null, user.id]
    );
  } else {
    const { companyName, website, industry, description, location } = req.body;
    await pool.execute(
      'UPDATE companies SET company_name = ?, website = ?, industry = ?, description = ?, location = ? WHERE user_id = ?',
      [companyName || '', website || null, industry || null, description || null, location || null, user.id]
    );
  }
  req.session.user.fullName = String(fullName).trim();
  res.json({ message: 'Profile saved.' });
}));

router.post('/profile/resume', allowRoles('applicant'), (req, res, next) => {
  resumeUpload.single('resume')(req, res, (error) => {
    if (error) {
      error.status = error instanceof multer.MulterError ? 400 : 400;
      return next(error);
    }
    if (!req.file) return res.status(400).json({ error: 'Choose a PDF, DOC or DOCX file.' });
    pool.execute('UPDATE applicants SET resume_path = ? WHERE user_id = ?', [req.file.filename, req.session.user.id])
      .then(() => res.json({ message: 'Resume uploaded.' }))
      .catch(next);
  });
});

router.get('/jobs', asyncRoute(async (req, res) => {
  const search = `%${String(req.query.search || '').trim().slice(0, 100)}%`;
  let companyClause = '';
  const params = [search, search, search];
  if (req.session.user.role === 'company_hr') {
    companyClause = 'AND j.company_id = ?';
    params.push(await findCompanyId(req.session.user.id) || 0);
  }
  const [rows] = await pool.execute(
    `SELECT j.id, j.title, j.description, j.requirements, j.location, j.employment_type AS employmentType,
      j.salary_range AS salaryRange, j.deadline, j.created_at AS createdAt,
      c.company_name AS companyName, c.id AS companyId
     FROM jobs j JOIN companies c ON c.id = j.company_id
     WHERE j.is_active = 1 AND (j.title LIKE ? OR j.description LIKE ? OR c.company_name LIKE ?) ${companyClause}
     ORDER BY j.created_at DESC LIMIT 300`,
    params
  );
  res.json(rows);
}));

router.post('/jobs', allowRoles('admin', 'company_hr'), asyncRoute(async (req, res) => {
  const { title, description, requirements, location, employmentType, salaryRange, deadline } = req.body;
  if (!String(title || '').trim() || !String(description || '').trim()) {
    return res.status(400).json({ error: 'Job title and description are required.' });
  }
  let companyId = req.session.user.role === 'admin' ? Number(req.body.companyId) : await findCompanyId(req.session.user.id);
  if (!companyId) return res.status(400).json({ error: 'Create a company profile before posting a job.' });
  const [result] = await pool.execute(
    `INSERT INTO jobs (company_id, title, description, requirements, location, employment_type, salary_range, deadline)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [companyId, String(title).trim(), String(description).trim(), requirements || null, location || null,
      employmentType || 'Full-time', salaryRange || null, deadline || null]
  );
  res.status(201).json({ id: result.insertId, message: 'Job vacancy created.' });
}));

router.put('/jobs/:id', allowRoles('admin', 'company_hr'), asyncRoute(async (req, res) => {
  if (!await canManageJob(req.session.user, req.params.id)) return res.status(403).json({ error: 'You cannot edit this vacancy.' });
  const { title, description, requirements, location, employmentType, salaryRange, deadline } = req.body;
  if (!String(title || '').trim() || !String(description || '').trim()) return res.status(400).json({ error: 'Job title and description are required.' });
  const [result] = await pool.execute(
    `UPDATE jobs SET title = ?, description = ?, requirements = ?, location = ?,
      employment_type = ?, salary_range = ?, deadline = ? WHERE id = ?`,
    [String(title).trim(), String(description).trim(), requirements || null, location || null,
      employmentType || 'Full-time', salaryRange || null, deadline || null, req.params.id]
  );
  if (!result.affectedRows) return res.status(404).json({ error: 'Vacancy was not found.' });
  res.json({ message: 'Vacancy updated.' });
}));

router.delete('/jobs/:id', allowRoles('admin', 'company_hr'), asyncRoute(async (req, res) => {
  if (!await canManageJob(req.session.user, req.params.id)) return res.status(403).json({ error: 'You cannot remove this vacancy.' });
  const [result] = await pool.execute('UPDATE jobs SET is_active = 0 WHERE id = ? AND is_active = 1', [req.params.id]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Vacancy was not found.' });
  res.json({ message: 'Vacancy archived. Application history is retained.' });
}));

router.get('/applications', allowRoles('admin', 'applicant', 'company_hr'), asyncRoute(async (req, res) => {
  const user = req.session.user;
  let clause = '';
  const params = [];
  if (user.role === 'applicant') {
    clause = 'WHERE p.user_id = ?';
    params.push(user.id);
  } else if (user.role === 'company_hr') {
    clause = 'WHERE j.company_id = ?';
    params.push(await findCompanyId(user.id) || 0);
  }
  const [rows] = await pool.execute(
    `SELECT a.id, a.status, a.cover_letter AS coverLetter, a.applied_at AS appliedAt,
      j.id AS jobId, j.title AS jobTitle, c.company_name AS companyName,
      p.id AS applicantId, u.full_name AS applicantName, u.email AS applicantEmail,
      p.resume_path AS resumePath
     FROM applications a JOIN jobs j ON j.id = a.job_id
     JOIN companies c ON c.id = j.company_id
     JOIN applicants p ON p.id = a.applicant_id
     JOIN users u ON u.id = p.user_id ${clause}
     ORDER BY a.applied_at DESC LIMIT 500`,
    params
  );
  res.json(rows);
}));

router.post('/applications', allowRoles('applicant'), asyncRoute(async (req, res) => {
  const applicantId = await findApplicantId(req.session.user.id);
  if (!applicantId) return res.status(400).json({ error: 'Applicant profile is missing.' });
  const jobId = Number(req.body.jobId);
  if (!jobId) return res.status(400).json({ error: 'Choose a valid job.' });
  const [jobs] = await pool.execute('SELECT id FROM jobs WHERE id = ? AND is_active = 1', [jobId]);
  if (!jobs.length) return res.status(404).json({ error: 'This vacancy is not available for applications.' });
  try {
    const [result] = await pool.execute(
      'INSERT INTO applications (job_id, applicant_id, cover_letter) VALUES (?, ?, ?)',
      [jobId, applicantId, req.body.coverLetter || null]
    );
    res.status(201).json({ id: result.insertId, message: 'Application submitted.' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'You have already applied for this job.' });
    if (error.code === 'ER_NO_REFERENCED_ROW_2') return res.status(404).json({ error: 'Job was not found.' });
    throw error;
  }
}));

router.patch('/applications/:id/status', allowRoles('admin', 'company_hr'), asyncRoute(async (req, res) => {
  const status = String(req.body.status || '');
  if (!JOB_STATUSES.includes(status)) return res.status(400).json({ error: 'Choose a valid application status.' });
  const [rows] = await pool.execute('SELECT job_id FROM applications WHERE id = ?', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Application was not found.' });
  if (!await canManageJob(req.session.user, rows[0].job_id)) return res.status(403).json({ error: 'You cannot review this application.' });
  await pool.execute('UPDATE applications SET status = ? WHERE id = ?', [status, req.params.id]);
  res.json({ message: 'Application status updated.' });
}));

router.get('/interviews', allowRoles('admin', 'applicant', 'company_hr'), asyncRoute(async (req, res) => {
  const user = req.session.user;
  let clause = '';
  const params = [];
  if (user.role === 'applicant') {
    clause = 'WHERE p.user_id = ?';
    params.push(user.id);
  } else if (user.role === 'company_hr') {
    clause = 'WHERE c.user_id = ?';
    params.push(user.id);
  }
  const [rows] = await pool.execute(
    `SELECT i.id, i.scheduled_at AS scheduledAt, i.location_or_link AS locationOrLink, i.notes,
      a.id AS applicationId, j.title AS jobTitle, u.full_name AS applicantName
     FROM interviews i JOIN applications a ON a.id = i.application_id
     JOIN jobs j ON j.id = a.job_id JOIN companies c ON c.id = j.company_id
     JOIN applicants p ON p.id = a.applicant_id JOIN users u ON u.id = p.user_id
     ${clause} ORDER BY i.scheduled_at DESC`,
    params
  );
  res.json(rows);
}));

router.post('/interviews', allowRoles('admin', 'company_hr'), asyncRoute(async (req, res) => {
  const applicationId = Number(req.body.applicationId);
  const scheduledAt = mysqlDateTime(req.body.scheduledAt);
  if (!applicationId || !scheduledAt) return res.status(400).json({ error: 'Application and a valid interview date are required.' });
  if (!isHttpUrl(req.body.locationOrLink)) return res.status(400).json({ error: 'Meeting links must use http or https.' });
  const [rows] = await pool.execute('SELECT job_id FROM applications WHERE id = ?', [applicationId]);
  if (!rows.length) return res.status(404).json({ error: 'Application was not found.' });
  if (!await canManageJob(req.session.user, rows[0].job_id)) return res.status(403).json({ error: 'You cannot schedule an interview for this application.' });
  const [result] = await pool.execute(
    'INSERT INTO interviews (application_id, scheduled_at, location_or_link, notes, created_by) VALUES (?, ?, ?, ?, ?)',
    [applicationId, scheduledAt, req.body.locationOrLink || null, req.body.notes || null, req.session.user.id]
  );
  await pool.execute('UPDATE applications SET status = ? WHERE id = ? AND status = ?', ['Under Review', applicationId, 'Pending']);
  res.status(201).json({ id: result.insertId, message: 'Interview scheduled.' });
}));

router.get('/internships', asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT id, title, organization, description, location, application_url AS applicationUrl,
      deadline, created_at AS createdAt FROM internships ORDER BY created_at DESC`
  );
  res.json(rows);
}));

router.post('/internships', allowRoles('admin', 'counsellor'), asyncRoute(async (req, res) => {
  const { title, organization, description } = req.body;
  if (!String(title || '').trim() || !String(organization || '').trim() || !String(description || '').trim()) {
    return res.status(400).json({ error: 'Title, organization and description are required.' });
  }
  if (!isHttpUrl(req.body.applicationUrl)) return res.status(400).json({ error: 'Application links must use http or https.' });
  const [result] = await pool.execute(
    `INSERT INTO internships (title, organization, description, location, application_url, deadline, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [String(title).trim(), String(organization).trim(), String(description).trim(), req.body.location || null,
      req.body.applicationUrl || null, req.body.deadline || null, req.session.user.id]
  );
  res.status(201).json({ id: result.insertId, message: 'Internship opportunity added.' });
}));

router.get('/counselling', allowRoles('admin', 'applicant', 'counsellor'), asyncRoute(async (req, res) => {
  const user = req.session.user;
  let clause = '';
  const params = [];
  if (user.role === 'applicant') {
    clause = 'WHERE p.user_id = ?';
    params.push(user.id);
  } else if (user.role === 'counsellor') {
    clause = 'WHERE s.counsellor_id = ? OR s.counsellor_id IS NULL';
    params.push(user.id);
  }
  const [rows] = await pool.execute(
    `SELECT s.id, s.topic, s.notes, s.status, s.scheduled_at AS scheduledAt,
      p.id AS applicantId, u.full_name AS applicantName, u.email AS applicantEmail
     FROM counselling_sessions s JOIN applicants p ON p.id = s.applicant_id
     JOIN users u ON u.id = p.user_id ${clause}
     ORDER BY s.created_at DESC`,
    params
  );
  res.json(rows);
}));

router.post('/counselling', allowRoles('applicant', 'counsellor'), asyncRoute(async (req, res) => {
  const user = req.session.user;
  const applicantId = user.role === 'applicant' ? await findApplicantId(user.id) : Number(req.body.applicantId);
  if (!applicantId || !String(req.body.topic || '').trim()) return res.status(400).json({ error: 'Applicant and session topic are required.' });
  const scheduledAt = req.body.scheduledAt ? mysqlDateTime(req.body.scheduledAt) : null;
  if (req.body.scheduledAt && !scheduledAt) return res.status(400).json({ error: 'Enter a valid session date.' });
  const counsellorId = user.role === 'counsellor' ? user.id : null;
  const status = scheduledAt ? 'Scheduled' : 'Requested';
  const [result] = await pool.execute(
    `INSERT INTO counselling_sessions (applicant_id, counsellor_id, scheduled_at, topic, notes, status)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [applicantId, counsellorId, scheduledAt, String(req.body.topic).trim(), req.body.notes || null, status]
  );
  res.status(201).json({ id: result.insertId, message: 'Counselling session saved.' });
}));

router.patch('/counselling/:id', allowRoles('counsellor', 'admin'), asyncRoute(async (req, res) => {
  const status = ['Requested', 'Scheduled', 'Completed', 'Cancelled'].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: 'Choose a valid session status.' });
  const scheduledAt = req.body.scheduledAt ? mysqlDateTime(req.body.scheduledAt) : null;
  if (req.body.scheduledAt && !scheduledAt) return res.status(400).json({ error: 'Enter a valid session date.' });
  const counsellorClause = req.session.user.role === 'counsellor'
    ? 'AND (counsellor_id IS NULL OR counsellor_id = ?)'
    : '';
  const params = [status, scheduledAt, req.body.notes || null, req.session.user.id, req.params.id];
  if (counsellorClause) params.push(req.session.user.id);
  const [result] = await pool.execute(
    `UPDATE counselling_sessions SET status = ?, scheduled_at = COALESCE(?, scheduled_at),
      notes = COALESCE(?, notes), counsellor_id = COALESCE(counsellor_id, ?)
     WHERE id = ? ${counsellorClause}`,
    params
  );
  if (!result.affectedRows) return res.status(404).json({ error: 'Counselling session was not found.' });
  res.json({ message: 'Counselling session updated.' });
}));

router.get('/history', asyncRoute(async (req, res) => {
  const user = req.session.user;
  const conditions = [];
  const params = [];
  if (user.role !== 'admin') {
    conditions.push('user_id = ?');
    params.push(user.id);
  } else if (req.query.username) {
    conditions.push('username LIKE ?');
    params.push(`%${String(req.query.username).trim().slice(0, 80)}%`);
  }
  if (req.query.date) {
    conditions.push('DATE(login_at) = ?');
    params.push(req.query.date);
  }
  const clause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const [[count]] = await pool.execute(`SELECT COUNT(*) AS total FROM login_history ${clause}`, params);
  const [rows] = await pool.execute(
    `SELECT id AS loginId, username, user_role AS role, login_at AS loginAt, logout_at AS logoutAt,
      login_status AS status, ip_address AS ipAddress
     FROM login_history ${clause} ORDER BY login_at DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  res.json({ rows, total: count.total, limit, offset });
}));

router.get('/reports', allowRoles('admin'), asyncRoute(async (_req, res) => {
  const [applicationsByStatus] = await pool.query(
    'SELECT status, COUNT(*) AS total FROM applications GROUP BY status ORDER BY status'
  );
  const [jobsByCompany] = await pool.query(
    `SELECT c.company_name AS companyName, COUNT(j.id) AS totalJobs
     FROM companies c LEFT JOIN jobs j ON j.company_id = c.id
     GROUP BY c.id, c.company_name ORDER BY totalJobs DESC LIMIT 20`
  );
  res.json({ applicationsByStatus, jobsByCompany });
}));

module.exports = router;
