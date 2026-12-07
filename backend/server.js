require('dotenv').config();

const express = require('express');
const path = require('path');
const session = require('express-session');
const helmet = require('helmet');
const pool = require('./config/database');
const MySQLSessionStore = require('./config/mysqlSessionStore');
const authRoutes = require('./routes/auth');
const dataRoutes = require('./routes/data');
const { requireAuth } = require('./middleware/auth');

const app = express();
const port = Number(process.env.PORT || 3000);
const sessionStore = new MySQLSessionStore(pool);
const sessionCleanup = setInterval(() => {
  sessionStore.clearExpired().catch((error) => console.error('Unable to clear expired sessions:', error.message));
}, 15 * 60 * 1000);
sessionCleanup.unref();

app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", 'https://cdn.jsdelivr.net', "'unsafe-inline'"],
      scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
      fontSrc: ["'self'", 'https://cdn.jsdelivr.net', 'data:'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"]
    }
  }
}));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(session({
  name: 'careerconnect.sid',
  secret: process.env.SESSION_SECRET || 'development-only-change-me-before-deploying',
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 8 * 60 * 60 * 1000
  }
}));

app.use('/assets', express.static(path.join(__dirname, '..', 'public')));
app.use(express.static(path.join(__dirname, '..', 'frontend')));
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRoutes);
app.use('/api', requireAuth, dataRoutes);
app.get('/carrer.html', (_req, res) => res.sendFile(path.join(__dirname, '..', 'carrer.html')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html')));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'API route not found.' });
  res.status(404).send('Page not found.');
});

app.use((error, _req, res, _next) => {
  console.error(error);
  const status = Number(error.status) >= 400 && Number(error.status) < 600 ? Number(error.status) : 500;
  const message = status >= 500 ? 'A server error occurred. Check the server log for details.' : error.message;
  res.status(status).json({ error: message });
});

async function start() {
  if (process.env.NODE_ENV === 'production' && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) {
    throw new Error('Set SESSION_SECRET to a random value of at least 32 characters in production.');
  }
  await pool.query('SELECT 1');
  app.listen(port, () => {
    console.log(`Career Connect is running at http://localhost:${port}`);
  });
}

start().catch((error) => {
  console.error('Unable to start Career Connect:', error);
  process.exitCode = 1;
});

