const bcrypt = require('bcrypt');
const pool = require('../config/database');
const { ROLE_HOME } = require('../middleware/auth');

const VALID_ROLES = ['admin', 'applicant', 'company_hr', 'counsellor'];

async function login(req, res, next) {
  const body = req.body || {};
  const username = String(body.username || '').trim().slice(0, 80);
  const requestedRole = String(body.role || '').trim();
  const password = String(body.password || '');

  try {
    const [rows] = username
      ? await pool.execute(
        'SELECT id, username, email, password_hash, role, full_name, is_active FROM users WHERE username = ? LIMIT 1',
        [username]
      )
      : [[]];
    const account = rows[0];
    const passwordMatches = account && password ? await bcrypt.compare(password, account.password_hash) : false;
    const validInput = Boolean(username && password && VALID_ROLES.includes(requestedRole));
    const successful = Boolean(validInput && account && account.is_active && passwordMatches && account.role === requestedRole);
    const loggedRole = account ? account.role : (VALID_ROLES.includes(requestedRole) ? requestedRole : 'unknown');

    const [historyResult] = await pool.execute(
      `INSERT INTO login_history (user_id, username, user_role, login_status, ip_address)
       VALUES (?, ?, ?, ?, ?)`,
      [
        account ? account.id : null,
        username || '(empty)',
        loggedRole,
        successful ? 'Successful' : 'Failed',
        (req.ip || '').slice(0, 45) || null
      ]
    );

    if (!successful) {
      return res.status(401).json({ error: 'Invalid credentials or account type.' });
    }

    req.session.regenerate((sessionError) => {
      if (sessionError) return next(sessionError);
      req.session.user = {
        id: account.id,
        username: account.username,
        email: account.email,
        role: account.role,
        fullName: account.full_name
      };
      req.session.loginHistoryId = historyResult.insertId;
      req.session.save((saveError) => {
        if (saveError) return next(saveError);
        res.json({ user: req.session.user, redirect: ROLE_HOME[account.role] });
      });
    });
  } catch (error) {
    next(error);
  }
}

function me(req, res) {
  res.json({ user: req.session.user || null });
}

function logout(req, res, next) {
  const historyId = req.session.loginHistoryId;
  const finish = (error) => {
    if (error) return next(error);
    req.session.destroy((destroyError) => {
      if (destroyError) return next(destroyError);
      res.clearCookie('careerconnect.sid');
      res.json({ message: 'You have signed out.' });
    });
  };

  if (!historyId) return finish();
  pool.execute('UPDATE login_history SET logout_at = CURRENT_TIMESTAMP WHERE id = ?', [historyId])
    .then(() => finish())
    .catch(next);
}

module.exports = { login, logout, me };
