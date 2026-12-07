const session = require('express-session');

class MySQLSessionStore extends session.Store {
  constructor(pool) {
    super();
    this.pool = pool;
  }

  get(sessionId, callback) {
    this.pool.execute(
      'SELECT expires, data FROM sessions WHERE session_id = ? LIMIT 1',
      [sessionId]
    ).then(([rows]) => {
      if (!rows.length) return callback(null, null);
      if (Number(rows[0].expires) <= Date.now()) {
        return this.destroy(sessionId, (error) => callback(error, null));
      }
      try {
        callback(null, JSON.parse(rows[0].data));
      } catch (error) {
        callback(error);
      }
    }).catch(callback);
  }

  set(sessionId, sessionData, callback) {
    const expires = sessionData.cookie && sessionData.cookie.expires
      ? new Date(sessionData.cookie.expires).getTime()
      : Date.now() + (sessionData.cookie && sessionData.cookie.originalMaxAge || 8 * 60 * 60 * 1000);
    this.pool.execute(
      `INSERT INTO sessions (session_id, expires, data) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE expires = VALUES(expires), data = VALUES(data)`,
      [sessionId, expires, JSON.stringify(sessionData)]
    ).then(() => callback && callback(null)).catch((error) => callback && callback(error));
  }

  touch(sessionId, sessionData, callback) {
    const expires = sessionData.cookie && sessionData.cookie.expires
      ? new Date(sessionData.cookie.expires).getTime()
      : Date.now() + (sessionData.cookie && sessionData.cookie.originalMaxAge || 8 * 60 * 60 * 1000);
    this.pool.execute('UPDATE sessions SET expires = ? WHERE session_id = ?', [expires, sessionId])
      .then(() => callback && callback(null))
      .catch((error) => callback && callback(error));
  }

  destroy(sessionId, callback) {
    this.pool.execute('DELETE FROM sessions WHERE session_id = ?', [sessionId])
      .then(() => callback && callback(null))
      .catch((error) => callback && callback(error));
  }

  clearExpired() {
    return this.pool.execute('DELETE FROM sessions WHERE expires <= ?', [Date.now()]);
  }
}

module.exports = MySQLSessionStore;
