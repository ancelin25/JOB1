const pool = require('../config/database');

const ROLE_HOME = {
  admin: '/admin.html',
  applicant: '/applicant.html',
  company_hr: '/company.html',
  counsellor: '/counsellor.html'
};

function requireSession(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Please sign in to continue.' });
  }
  next();
}

function requireAuth(req, res, next) {
  requireSession(req, res, () => {
    pool.execute('SELECT is_active FROM users WHERE id = ? LIMIT 1', [req.session.user.id])
      .then(([rows]) => {
        if (rows[0] && rows[0].is_active) return next();
        req.session.destroy((error) => {
          if (error) return next(error);
          res.clearCookie('careerconnect.sid');
          res.status(401).json({ error: 'This account is inactive. Contact an administrator.' });
        });
      })
      .catch(next);
  });
}

function allowRoles(...roles) {
  return (req, res, next) => {
    if (!req.session.user) {
      return res.status(401).json({ error: 'Please sign in to continue.' });
    }
    if (!roles.includes(req.session.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

module.exports = { ROLE_HOME, requireSession, requireAuth, allowRoles };
