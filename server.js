const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
require('dotenv').config();
const scrypt = promisify(crypto.scrypt);

const app = express();
const defaultOrigins = [
  'http://localhost:8000',
  'http://127.0.0.1:8000',
  'https://gamerstudios66.github.io'
];
const configuredOrigins = (process.env.FRONTEND_ORIGINS || '')
  .split(',')
  .map(origin => origin.trim())
  .map(origin => {
    try {
      const parsed = new URL(origin);
      return ['http:', 'https:'].includes(parsed.protocol) ? parsed.origin : null;
    } catch {
      return null;
    }
  })
  .filter(Boolean);
const allowedOrigins = new Set([...defaultOrigins, ...configuredOrigins]);
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin))
}));
app.use(express.json());

// Pripojenie k tvojej MySQL na freesqldatabase.com
// Hodnoty sa načítajú bezpečne zo skrytých systémových premenných (Environment Variables) na Renderi
const db = mysql.createPool({
  host: process.env.DB_HOST,      
  user: process.env.DB_USER,      
  password: process.env.DB_PASSWORD,  
  database: process.env.DB_NAME,  
  port: Number(process.env.DB_PORT || 3306),
  waitForConnections: true,
  connectionLimit: 10
});

function databaseIsConfigured() {
  return ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']
    .every(key => Boolean(process.env[key]));
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${derivedKey.toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
  const [algorithm, salt, hash] = String(storedHash || '').split('$');
  if (algorithm !== 'scrypt' || !salt || !hash || !/^[a-f0-9]{128}$/i.test(hash)) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = await scrypt(password, salt, expected.length);
  return crypto.timingSafeEqual(expected, actual);
}

const emailRateLimits = new Map();

function allowEmailRequest(key, limit, windowMs) {
  const now = Date.now();
  const current = emailRateLimits.get(key);
  if (!current || now - current.startedAt >= windowMs) {
    emailRateLimits.set(key, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= limit) return false;
  current.count++;
  return true;
}

async function forwardEmailAction(action, data) {
  const scriptUrl = process.env.GOOGLE_APPS_SCRIPT_URL;
  const sharedSecret = process.env.GOOGLE_APPS_SCRIPT_SECRET;
  if (!scriptUrl || !sharedSecret) {
    const error = new Error('E-mailová služba nie je nakonfigurovaná.');
    error.status = 503;
    throw error;
  }

  const response = await fetch(scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...data, secret: sharedSecret })
  });
  const result = await response.json();
  if (!response.ok || !result.success) {
    const error = new Error(result.error || 'E-mail sa nepodarilo spracovať.');
    error.status = action === 'verifyCode' ? 400 : 502;
    throw error;
  }
  return result;
}

function handleEmailError(res, error) {
  console.error('Email service request failed:', error.message);
  res.status(error.status || 502).json({ success: false, error: error.message });
}

app.post('/api/email/verification', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const ip = req.ip || 'unknown';
  if (!databaseIsConfigured()) {
    return res.status(503).json({ success: false, error: 'Databáza nie je nakonfigurovaná.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ success: false, error: 'Zadajte platnú e-mailovú adresu.' });
  }
  if (!allowEmailRequest(`verify-ip:${ip}`, 10, 60 * 60 * 1000) ||
      !allowEmailRequest(`verify-email:${email}`, 3, 60 * 60 * 1000)) {
    return res.status(429).json({ success: false, error: 'Príliš veľa žiadostí. Skúste to neskôr.' });
  }
  try {
    await forwardEmailAction('sendVerification', { email });
    res.json({ success: true });
  } catch (error) {
    handleEmailError(res, error);
  }
});

app.post('/api/email/verify-code', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const code = String(req.body.code || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[0-9]{6}$/.test(code)) {
    return res.status(400).json({ success: false, error: 'E-mail alebo overovací kód nie je platný.' });
  }
  try {
    const result = await forwardEmailAction('verifyCode', { email, code });
    res.json({ success: true, verified: result.verified });
  } catch (error) {
    handleEmailError(res, error);
  }
});

app.post('/api/email/reminder', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const date = String(req.body.date || '');
  const title = String(req.body.title || '').trim().slice(0, 200);
  const ip = req.ip || 'unknown';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) || !title) {
    return res.status(400).json({ success: false, error: 'Údaje pripomienky nie sú platné.' });
  }
  if (!allowEmailRequest(`reminder-ip:${ip}`, 20, 24 * 60 * 60 * 1000) ||
      !allowEmailRequest(`reminder-email:${email}`, 5, 24 * 60 * 60 * 1000)) {
    return res.status(429).json({ success: false, error: 'Denný limit pripomienok bol dosiahnutý.' });
  }
  try {
    await forwardEmailAction('scheduleReminder', { email, date, title });
    res.json({ success: true });
  } catch (error) {
    handleEmailError(res, error);
  }
});

// Endpoint pre registráciu nového používateľa
app.post('/api/register', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim();
  const password = String(req.body.password || '');
  const code = String(req.body.code || '').trim();
  if (!databaseIsConfigured()) {
    return res.status(503).json({ success: false, error: 'Databáza nie je nakonfigurovaná.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 191 || !name || name.length > 100) {
    return res.status(400).json({ success: false, error: 'Zadajte platný e-mail a meno.' });
  }
  if (password.length < 8 || password.length > 128 || !/^[0-9]{6}$/.test(code)) {
    return res.status(400).json({ success: false, error: 'Heslo musí mať 8 až 128 znakov a kód musí mať 6 číslic.' });
  }

  try {
    await forwardEmailAction('verifyCode', { email, code });
    const passwordHash = await hashPassword(password);
    await db.promise().execute(
      'INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)',
      [email, name, passwordHash]
    );
    res.json({
      success: true,
      user: { email, name, pfp: 'assets/no_pfp.png', sfx: true }
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ success: false, error: 'Tento účet už existuje.' });
    }
    console.error('Account registration failed:', error.message);
    res.status(error.status || 500).json({
      success: false,
      error: error.status ? error.message : 'Účet sa nepodarilo uložiť. Skontrolujte databázu.'
    });
  }
});

// Endpoint pre prihlásenie
app.post('/api/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!databaseIsConfigured()) {
    return res.status(503).json({ success: false, error: 'Databáza nie je nakonfigurovaná.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
    return res.status(400).json({ success: false, error: 'Zadajte e-mail a heslo.' });
  }

  try {
    const [rows] = await db.promise().execute(
      'SELECT email, name, password_hash FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    if (!rows.length || !(await verifyPassword(password, rows[0].password_hash))) {
      return res.status(401).json({ success: false, error: 'Nesprávny e-mail alebo heslo.' });
    }
    res.json({
      success: true,
      user: { email: rows[0].email, name: rows[0].name, pfp: 'assets/no_pfp.png', sfx: true }
    });
  } catch (error) {
    console.error('Account login failed:', error.message);
    res.status(500).json({ success: false, error: 'Prihlásenie sa nepodarilo. Skontrolujte databázu.' });
  }
});

app.post('/api/account/delete', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!databaseIsConfigured()) {
    return res.status(503).json({ success: false, error: 'Databáza nie je nakonfigurovaná.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
    return res.status(400).json({ success: false, error: 'Zadajte e-mail a heslo.' });
  }

  try {
    const [rows] = await db.promise().execute(
      'SELECT password_hash FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    if (!rows.length || !(await verifyPassword(password, rows[0].password_hash))) {
      return res.status(401).json({ success: false, error: 'Nesprávny e-mail alebo heslo.' });
    }
    await db.promise().execute('DELETE FROM users WHERE email = ?', [email]);
    res.json({ success: true });
  } catch (error) {
    console.error('Account deletion failed:', error.message);
    res.status(500).json({ success: false, error: 'Účet sa nepodarilo odstrániť.' });
  }
});

// Endpoint pre načítanie eventov
app.get('/api/events', (req, res) => {
  db.query('SELECT * FROM events', (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    
    const eventsObj = {};
    results.forEach(row => {
      const dateStr = new Date(row.event_date).toISOString().split('T')[0];
      eventsObj[dateStr] = {
        tag: row.tag,
        title: row.title,
        desc: row.description,
        ownerEmail: row.owner_email,
        ownerName: row.owner_name,
        ownerPfp: row.owner_pfp,
        viewers: [] 
      };
    });
    res.json(eventsObj);
  });
});

// Endpoint pre pridanie eventu
app.post('/api/events', (req, res) => {
  const { date, tag, title, desc, ownerEmail, ownerName, ownerPfp } = req.body;
  const query = 'REPLACE INTO events (event_date, tag, title, description, owner_email, owner_name, owner_pfp) VALUES (?, ?, ?, ?, ?, ?, ?)';

  db.execute(query, [date, tag, title, desc, ownerEmail, ownerName, ownerPfp], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true });
  });
});

// Endpoint pre zmazanie eventu
app.delete('/api/events/:date', (req, res) => {
  const { date } = req.params;
  db.execute('DELETE FROM events WHERE event_date = ?', [date], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true });
  });
});

// Port, na ktorom pobeží server (Render si ho pridelí sám, lokálne pobeží na 3000)
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server beží na porte ${PORT}`));