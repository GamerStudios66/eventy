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
app.use(express.json({ limit: '512kb' }));

// Pripojenie k tvojej MySQL na freesqldatabase.com
// Hodnoty sa načítajú bezpečne zo skrytých systémových premenných (Environment Variables) na Renderi
const db = mysql.createPool({
  host: process.env.DB_HOST,      
  user: process.env.DB_USER,      
  password: process.env.DB_PASSWORD,  
  database: process.env.DB_NAME,  
  port: Number(process.env.DB_PORT || 3306),
  ...(process.env.DB_SSL === 'true' ? {
    ssl: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true
    }
  } : {}),
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true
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

const ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || 'gamer.studios16.official@gmail.com').trim().toLowerCase();

function createSessionToken(email) {
  const secret = process.env.SESSION_SECRET || process.env.GOOGLE_APPS_SCRIPT_SECRET;
  if (!secret) throw new Error('Session signing secret is not configured.');
  const payload = Buffer.from(JSON.stringify({
    email,
    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000
  })).toString('base64url');
  const signingKey = crypto.createHmac('sha256', secret).update('eventy-session-v1').digest();
  const signature = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

async function requireAuth(req, res, next) {
  const authorization = req.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) {
    return res.status(401).json({ success: false, error: 'Prihláste sa znova.' });
  }

  try {
    const secret = process.env.SESSION_SECRET || process.env.GOOGLE_APPS_SCRIPT_SECRET;
    if (!secret) throw new Error('Session signing secret is not configured.');
    const signingKey = crypto.createHmac('sha256', secret).update('eventy-session-v1').digest();
    const expected = crypto.createHmac('sha256', signingKey).update(payload).digest();
    const supplied = Buffer.from(signature, 'base64url');
    if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
      return res.status(401).json({ success: false, error: 'Prihláste sa znova.' });
    }
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!session.email || session.expiresAt <= Date.now()) {
      return res.status(401).json({ success: false, error: 'Prihláste sa znova.' });
    }
    const [users] = await db.promise().execute(
      'SELECT id, email, name, profile_picture FROM users WHERE email = ? LIMIT 1',
      [session.email]
    );
    if (!users.length) return res.status(401).json({ success: false, error: 'Prihláste sa znova.' });
    req.authUser = {
      id: users[0].id,
      email: users[0].email,
      name: users[0].name,
      profilePicture: users[0].profile_picture,
      isAdmin: users[0].email.toLowerCase() === ADMIN_EMAIL
    };
    next();
  } catch (error) {
    console.error('Session validation failed:', error.message);
    res.status(401).json({ success: false, error: 'Prihláste sa znova.' });
  }
}

app.get('/api/me', requireAuth, (req, res) => {
  res.json({
    success: true,
    user: {
      email: req.authUser.email,
      name: req.authUser.name,
      pfp: req.authUser.profilePicture,
      isAdmin: req.authUser.isAdmin,
      sfx: true,
      token: createSessionToken(req.authUser.email)
    }
  });
});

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

app.post('/api/email/reminder', requireAuth, async (req, res) => {
  const email = req.authUser.email.toLowerCase();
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
      user: {
        email,
        name,
        pfp: null,
        sfx: true,
        isAdmin: email === ADMIN_EMAIL,
        token: createSessionToken(email)
      }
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
      'SELECT id, email, name, profile_picture, password_hash FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    if (!rows.length || !(await verifyPassword(password, rows[0].password_hash))) {
      return res.status(401).json({ success: false, error: 'Nesprávny e-mail alebo heslo.' });
    }
    res.json({
      success: true,
      user: {
        email: rows[0].email,
        name: rows[0].name,
        pfp: rows[0].profile_picture,
        sfx: true,
        isAdmin: rows[0].email.toLowerCase() === ADMIN_EMAIL,
        token: createSessionToken(rows[0].email)
      }
    });
  } catch (error) {
    console.error('Account login failed:', error.message);
    res.status(500).json({ success: false, error: 'Prihlásenie sa nepodarilo. Skontrolujte databázu.' });
  }
});

app.put('/api/profile', requireAuth, async (req, res) => {
  const name = String(req.body.name || '').trim();
  const profilePicture = req.body.profilePicture;
  if (!name || name.length > 100) {
    return res.status(400).json({ success: false, error: 'Meno musí mať 1 až 100 znakov.' });
  }
  if (profilePicture !== undefined && profilePicture !== null) {
    if (typeof profilePicture !== 'string' || profilePicture.length > 360000 ||
        !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(profilePicture)) {
      return res.status(400).json({ success: false, error: 'Profilová fotka musí byť JPG s rozmermi 256 × 256 px.' });
    }
    const imageBytes = Buffer.from(profilePicture.slice(profilePicture.indexOf(',') + 1), 'base64');
    if (imageBytes.length > 260000 || imageBytes[0] !== 0xff || imageBytes[1] !== 0xd8 || imageBytes[2] !== 0xff) {
      return res.status(400).json({ success: false, error: 'Profilová fotka je príliš veľká alebo neplatná.' });
    }
  }

  try {
    if (profilePicture === undefined) {
      await db.promise().execute('UPDATE users SET name = ? WHERE id = ?', [name, req.authUser.id]);
    } else {
      await db.promise().execute('UPDATE users SET name = ?, profile_picture = ? WHERE id = ?', [name, profilePicture, req.authUser.id]);
    }
    await db.promise().execute(
      'UPDATE events SET owner_name = ?, owner_pfp = ? WHERE owner_email = ?',
      [name, profilePicture === undefined ? (req.authUser.profilePicture || 'assets/no_pfp.png') : (profilePicture || 'assets/no_pfp.png'), req.authUser.email]
    );
    await db.promise().execute('UPDATE suggestions SET author_name = ? WHERE author_email = ?', [name, req.authUser.email]);
    res.json({
      success: true,
      user: {
        email: req.authUser.email,
        name,
        pfp: profilePicture === undefined ? req.authUser.profilePicture : profilePicture,
        isAdmin: req.authUser.isAdmin,
        sfx: true,
        token: createSessionToken(req.authUser.email)
      }
    });
  } catch (error) {
    console.error('Profile update failed:', error.message);
    res.status(500).json({ success: false, error: 'Profil sa nepodarilo uložiť.' });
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
      'SELECT id, password_hash FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    if (!rows.length || !(await verifyPassword(password, rows[0].password_hash))) {
      return res.status(401).json({ success: false, error: 'Nesprávny e-mail alebo heslo.' });
    }
    await db.promise().execute('DELETE FROM event_votes WHERE user_id = ?', [rows[0].id]);
    await db.promise().execute('DELETE FROM suggestion_votes WHERE user_id = ?', [rows[0].id]);
    await db.promise().execute('DELETE FROM users WHERE id = ?', [rows[0].id]);
    res.json({ success: true });
  } catch (error) {
    console.error('Account deletion failed:', error.message);
    res.status(500).json({ success: false, error: 'Účet sa nepodarilo odstrániť.' });
  }
});

// Vsetci prihlaseni pouzivatelia vidia spolocny kalendar.
app.get('/api/events', requireAuth, async (req, res) => {
  if (!databaseIsConfigured()) {
    return res.status(503).json({ success: false, error: 'Databáza nie je nakonfigurovaná.' });
  }
  try {
    const [rows] = await db.promise().execute(
      'SELECT e.id, e.event_date, e.tag, e.title, e.description, e.owner_email, e.owner_name, e.owner_pfp, e.can_attend_count, e.cannot_attend_count, v.can_attend AS my_availability FROM events e LEFT JOIN event_votes v ON v.event_id = e.id AND v.user_id = ? ORDER BY e.event_date, e.id',
      [req.authUser.id]
    );
    const events = {};
    rows.forEach(row => {
      const date = String(row.event_date).slice(0, 10);
      if (!events[date]) events[date] = [];
      events[date].push({
        id: row.id,
        tag: row.tag,
        title: row.title,
        desc: row.description,
        ownerEmail: row.owner_email,
        ownerName: row.owner_name,
        ownerPfp: row.owner_pfp,
        canAttendCount: Number(row.can_attend_count),
        cannotAttendCount: Number(row.cannot_attend_count),
        myAvailability: row.my_availability === null ? null : Boolean(Number(row.my_availability))
      });
    });
    res.json({ success: true, events });
  } catch (error) {
    console.error('Event load failed:', error.message);
    res.status(500).json({ success: false, error: 'Udalosti sa nepodarilo načítať.' });
  }
});

app.put('/api/events/:id/availability', requireAuth, async (req, res) => {
  const eventId = Number(req.params.id);
  const canAttend = req.body.canAttend;
  if (!Number.isSafeInteger(eventId) || eventId < 1 || typeof canAttend !== 'boolean') {
    return res.status(400).json({ success: false, error: 'Neplatná odpoveď na účasť.' });
  }

  let connection;
  try {
    connection = await db.promise().getConnection();
    await connection.beginTransaction();
    const [events] = await connection.execute('SELECT id FROM events WHERE id = ? FOR UPDATE', [eventId]);
    if (!events.length) {
      await connection.rollback();
      return res.status(404).json({ success: false, error: 'Udalosť sa nenašla.' });
    }
    const [votes] = await connection.execute(
      'SELECT can_attend FROM event_votes WHERE event_id = ? AND user_id = ? FOR UPDATE',
      [eventId, req.authUser.id]
    );
    if (!votes.length) {
      await connection.execute(
        'INSERT INTO event_votes (event_id, user_id, can_attend) VALUES (?, ?, ?)',
        [eventId, req.authUser.id, canAttend ? 1 : 0]
      );
      const countColumn = canAttend ? 'can_attend_count' : 'cannot_attend_count';
      await connection.execute(`UPDATE events SET ${countColumn} = ${countColumn} + 1 WHERE id = ?`, [eventId]);
    } else if (Boolean(Number(votes[0].can_attend)) !== canAttend) {
      const previousColumn = Number(votes[0].can_attend) ? 'can_attend_count' : 'cannot_attend_count';
      const nextColumn = canAttend ? 'can_attend_count' : 'cannot_attend_count';
      await connection.execute(
        'UPDATE event_votes SET can_attend = ? WHERE event_id = ? AND user_id = ?',
        [canAttend ? 1 : 0, eventId, req.authUser.id]
      );
      await connection.execute(`UPDATE events SET ${previousColumn} = GREATEST(${previousColumn} - 1, 0), ${nextColumn} = ${nextColumn} + 1 WHERE id = ?`, [eventId]);
    }
    await connection.commit();
    const [counts] = await connection.execute(
      'SELECT can_attend_count, cannot_attend_count FROM events WHERE id = ?',
      [eventId]
    );
    res.json({
      success: true,
      canAttendCount: Number(counts[0].can_attend_count),
      cannotAttendCount: Number(counts[0].cannot_attend_count),
      myAvailability: canAttend
    });
  } catch (error) {
    if (connection) await connection.rollback().catch(() => {});
    console.error('Event attendance vote failed:', error.message);
    res.status(500).json({ success: false, error: 'Odpoveď sa nepodarilo uložiť.' });
  } finally {
    if (connection) connection.release();
  }
});

app.get('/api/suggestions', requireAuth, async (req, res) => {
  try {
    const [rows] = await db.promise().execute(
      'SELECT s.id, s.title, s.description, s.event_date, s.author_email, s.author_name, u.profile_picture AS author_pfp, s.likes_count, s.dislikes_count, s.created_at, v.vote AS my_vote FROM suggestions s LEFT JOIN users u ON u.email = s.author_email LEFT JOIN suggestion_votes v ON v.suggestion_id = s.id AND v.user_id = ? ORDER BY s.created_at DESC, s.id DESC',
      [req.authUser.id]
    );
    res.json({
      success: true,
      suggestions: rows.map(row => ({
        id: row.id,
        title: row.title,
        description: row.description,
        eventDate: String(row.event_date).slice(0, 10),
        authorEmail: row.author_email,
        authorName: row.author_name,
        authorPfp: row.author_pfp,
        likesCount: Number(row.likes_count),
        dislikesCount: Number(row.dislikes_count),
        createdAt: row.created_at,
        myVote: row.my_vote === null ? null : Number(row.my_vote)
      }))
    });
  } catch (error) {
    console.error('Suggestion load failed:', error.message);
    res.status(500).json({ success: false, error: 'Návrhy sa nepodarilo načítať.' });
  }
});

app.post('/api/suggestions', requireAuth, async (req, res) => {
  const title = String(req.body.title || '').trim();
  const description = String(req.body.description || '').trim();
  const eventDate = String(req.body.eventDate || '');
  if (!title || title.length > 191 || !description || description.length > 5000 || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    return res.status(400).json({ success: false, error: 'Skontrolujte názov, popis a dátum udalosti.' });
  }
  try {
    const [result] = await db.promise().execute(
      'INSERT INTO suggestions (title, description, event_date, author_email, author_name) VALUES (?, ?, ?, ?, ?)',
      [title, description, eventDate, req.authUser.email, req.authUser.name]
    );
    res.json({
      success: true,
      suggestion: {
        id: result.insertId,
        title,
        description,
        eventDate,
        authorEmail: req.authUser.email,
        authorName: req.authUser.name,
        likesCount: 0,
        dislikesCount: 0,
        createdAt: new Date().toISOString(),
        myVote: null
      }
    });
  } catch (error) {
    console.error('Suggestion create failed:', error.message);
    res.status(500).json({ success: false, error: 'Návrh sa nepodarilo uložiť.' });
  }
});

app.put('/api/suggestions/:id/vote', requireAuth, async (req, res) => {
  const suggestionId = Number(req.params.id);
  const vote = Number(req.body.vote);
  if (!Number.isSafeInteger(suggestionId) || suggestionId < 1 || ![-1, 1].includes(vote)) {
    return res.status(400).json({ success: false, error: 'Neplatné hlasovanie.' });
  }

  let connection;
  try {
    connection = await db.promise().getConnection();
    await connection.beginTransaction();
    const [suggestions] = await connection.execute('SELECT id FROM suggestions WHERE id = ? FOR UPDATE', [suggestionId]);
    if (!suggestions.length) {
      await connection.rollback();
      return res.status(404).json({ success: false, error: 'Návrh sa nenašiel.' });
    }
    const [votes] = await connection.execute(
      'SELECT vote FROM suggestion_votes WHERE suggestion_id = ? AND user_id = ? FOR UPDATE',
      [suggestionId, req.authUser.id]
    );
    if (!votes.length) {
      await connection.execute(
        'INSERT INTO suggestion_votes (suggestion_id, user_id, vote) VALUES (?, ?, ?)',
        [suggestionId, req.authUser.id, vote]
      );
      const countColumn = vote === 1 ? 'likes_count' : 'dislikes_count';
      await connection.execute(`UPDATE suggestions SET ${countColumn} = ${countColumn} + 1 WHERE id = ?`, [suggestionId]);
    } else if (Number(votes[0].vote) !== vote) {
      const previousColumn = Number(votes[0].vote) === 1 ? 'likes_count' : 'dislikes_count';
      const nextColumn = vote === 1 ? 'likes_count' : 'dislikes_count';
      await connection.execute(
        'UPDATE suggestion_votes SET vote = ? WHERE suggestion_id = ? AND user_id = ?',
        [vote, suggestionId, req.authUser.id]
      );
      await connection.execute(`UPDATE suggestions SET ${previousColumn} = GREATEST(${previousColumn} - 1, 0), ${nextColumn} = ${nextColumn} + 1 WHERE id = ?`, [suggestionId]);
    }
    await connection.commit();
    const [counts] = await connection.execute('SELECT likes_count, dislikes_count FROM suggestions WHERE id = ?', [suggestionId]);
    res.json({ success: true, likesCount: Number(counts[0].likes_count), dislikesCount: Number(counts[0].dislikes_count), myVote: vote });
  } catch (error) {
    if (connection) await connection.rollback().catch(() => {});
    console.error('Suggestion vote failed:', error.message);
    res.status(500).json({ success: false, error: 'Hlasovanie sa nepodarilo uložiť.' });
  } finally {
    if (connection) connection.release();
  }
});

app.delete('/api/suggestions/:id', requireAuth, async (req, res) => {
  const suggestionId = Number(req.params.id);
  if (!Number.isSafeInteger(suggestionId) || suggestionId < 1) {
    return res.status(400).json({ success: false, error: 'Neplatné ID návrhu.' });
  }
  try {
    const [rows] = await db.promise().execute(
      'SELECT author_email FROM suggestions WHERE id = ? LIMIT 1',
      [suggestionId]
    );
    if (!rows.length) return res.status(404).json({ success: false, error: 'Návrh sa nenašiel.' });
    if (rows[0].author_email.toLowerCase() !== req.authUser.email.toLowerCase() && !req.authUser.isAdmin) {
      return res.status(403).json({ success: false, error: 'Tento návrh môže odstrániť iba jeho autor alebo správca.' });
    }
    await db.promise().execute('DELETE FROM suggestion_votes WHERE suggestion_id = ?', [suggestionId]);
    await db.promise().execute('DELETE FROM suggestions WHERE id = ?', [suggestionId]);
    res.json({ success: true });
  } catch (error) {
    console.error('Suggestion delete failed:', error.message);
    res.status(500).json({ success: false, error: 'Návrh sa nepodarilo odstrániť.' });
  }
});

app.post('/api/events', requireAuth, async (req, res) => {
  const date = String(req.body.date || '');
  const tag = String(req.body.tag || '').trim();
  const title = String(req.body.title || '').trim();
  const desc = String(req.body.desc || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !tag || tag.length > 191 || !title || title.length > 191) {
    return res.status(400).json({ success: false, error: 'Skontrolujte dátum, značku a názov udalosti.' });
  }
  if (!databaseIsConfigured()) {
    return res.status(503).json({ success: false, error: 'Databáza nie je nakonfigurovaná.' });
  }
  try {
    const [result] = await db.promise().execute(
      'INSERT INTO events (event_date, tag, title, description, owner_email, owner_name, owner_pfp) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [date, tag, title, desc, req.authUser.email, req.authUser.name, req.authUser.profilePicture || 'assets/no_pfp.png']
    );
    res.json({
      success: true,
      event: {
        id: result.insertId,
        tag,
        title,
        desc,
        ownerEmail: req.authUser.email,
        ownerName: req.authUser.name,
        ownerPfp: req.authUser.profilePicture || 'assets/no_pfp.png',
        canAttendCount: 0,
        cannotAttendCount: 0,
        myAvailability: null
      }
    });
  } catch (error) {
    console.error('Event create failed:', error.message);
    res.status(500).json({ success: false, error: 'Udalosť sa nepodarilo uložiť.' });
  }
});

app.delete('/api/events/:id', requireAuth, async (req, res) => {
  const eventId = Number(req.params.id);
  if (!Number.isSafeInteger(eventId) || eventId < 1) {
    return res.status(400).json({ success: false, error: 'Neplatné ID udalosti.' });
  }
  try {
    const [rows] = await db.promise().execute(
      'SELECT owner_email FROM events WHERE id = ? LIMIT 1',
      [eventId]
    );
    if (!rows.length) return res.status(404).json({ success: false, error: 'Udalosť sa nenašla.' });
    if (rows[0].owner_email.toLowerCase() !== req.authUser.email.toLowerCase() && !req.authUser.isAdmin) {
      return res.status(403).json({ success: false, error: 'Túto udalosť môže odstrániť iba jej autor alebo správca.' });
    }
    await db.promise().execute('DELETE FROM event_votes WHERE event_id = ?', [eventId]);
    await db.promise().execute('DELETE FROM events WHERE id = ?', [eventId]);
    res.json({ success: true });
  } catch (error) {
    console.error('Event delete failed:', error.message);
    res.status(500).json({ success: false, error: 'Udalosť sa nepodarilo odstrániť.' });
  }
});

// Port, na ktorom pobeží server (Render si ho pridelí sám, lokálne pobeží na 3000)
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server beží na porte ${PORT}`));