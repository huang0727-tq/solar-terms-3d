/* ============================================================
   auth.js · 账号与会话
   密码用 scrypt 加盐哈希（Node 内置 crypto），只存哈希不存明文；
   会话用随机 sid 放 HttpOnly Cookie，服务端 sessions 表记录有效期。
   数据层是异步的（本地 SQLite / 云端 Turso 共用一套接口）。
   ============================================================ */
'use strict';

const crypto = require('crypto');
const { get, run } = require('./db');

const SESSION_DAYS = 30;
const FAIL_MAX = 8;                    /* 15 分钟内最多失败 8 次 */
const FAIL_WINDOW = 15 * 60 * 1000;
const SCRYPT = { N: 16384, r: 8, p: 1 };

/* ---------------- 密码 ---------------- */

function newSalt() {
  return crypto.randomBytes(16).toString('hex');
}

function hashPass(pw, salt) {
  return crypto.scryptSync(String(pw), salt, 64, SCRYPT).toString('hex');
}

function verifyPass(pw, salt, hashHex) {
  const a = Buffer.from(hashPass(pw, salt), 'hex');
  const b = Buffer.from(String(hashHex || ''), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------------- 校验规则 ---------------- */

const RE_USER = /^[\u4e00-\u9fa5A-Za-z0-9_]{3,20}$/;

function checkUsername(v) {
  const s = String(v == null ? '' : v).trim();
  if (!RE_USER.test(s)) return { err: '用户名 3–20 位，可用中文、字母、数字、下划线' };
  return { val: s };
}

function checkPassword(v) {
  const s = String(v == null ? '' : v);
  if (s.length < 6 || s.length > 64) return { err: '密码长度需在 6–64 位之间' };
  return { val: s };
}

function checkNickname(v, fallback) {
  const s = String(v == null ? '' : v).trim().slice(0, 20);
  return s || fallback;
}

/* ---------------- Cookie ---------------- */

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k) continue;
    try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); }
    catch (e) { out[k] = part.slice(i + 1).trim(); }
  }
  return out;
}

/* Render / 线上是 https，Cookie 带 Secure；本地 http 不能带，否则存不下 */
function cookieAttrs() {
  /* 跨站部署（页面与接口不同域）时必须 SameSite=None + Secure */
  const cross = process.env.CROSS_SITE === '1';
  const secure = cross || process.env.RENDER || process.env.NODE_ENV === 'production';
  const same = cross ? 'None' : 'Lax';
  return '; HttpOnly; SameSite=' + same + '; Path=/' + (secure ? '; Secure' : '');
}

function setSessionCookie(res, sid) {
  res.setHeader('Set-Cookie',
    'sid=' + sid + cookieAttrs() + '; Max-Age=' + (SESSION_DAYS * 86400));
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'sid=' + cookieAttrs() + '; Max-Age=0');
}

/* ---------------- 会话 ---------------- */

function newSid() {
  return crypto.randomBytes(32).toString('hex');
}

async function createSession(req, uid) {
  const now = Date.now();
  const sid = newSid();
  await run('INSERT INTO sessions (sid, uid, created_at, expires_at, ua) VALUES (?, ?, ?, ?, ?)',
    [sid, uid, now, now + SESSION_DAYS * 86400000,
      String(req.headers['user-agent'] || '').slice(0, 200)]);
  return sid;
}

async function userOf(req) {
  const sid = parseCookies(req).sid;
  if (!sid) return null;
  return await get(`SELECT u.id, u.username, u.nickname
                    FROM sessions s JOIN users u ON u.id = s.uid
                    WHERE s.sid = ? AND s.expires_at > ?`, [sid, Date.now()]);
}

async function dropSession(req) {
  const sid = parseCookies(req).sid;
  if (sid) await run('DELETE FROM sessions WHERE sid = ?', [sid]);
}

async function sweepSessions() {
  await run('DELETE FROM sessions WHERE expires_at <= ?', [Date.now()]);
}

/* ---------------- 登录失败限流 ----------------
   键用「IP + 用户名」，只挡暴力猜密码，不影响正常改错。 */

const fails = new Map();

function failKey(req, username) {
  const ip = req.socket.remoteAddress || '';
  return ip + '|' + String(username || '').toLowerCase();
}

function isBlocked(req, username) {
  const rec = fails.get(failKey(req, username));
  if (!rec) return 0;
  if (Date.now() > rec.until) { fails.delete(failKey(req, username)); return 0; }
  return rec.n >= FAIL_MAX ? Math.ceil((rec.until - Date.now()) / 60000) : 0;
}

function noteFail(req, username) {
  const k = failKey(req, username);
  const rec = fails.get(k);
  const now = Date.now();
  if (!rec || now > rec.until) fails.set(k, { n: 1, until: now + FAIL_WINDOW });
  else rec.n++;
}

function clearFail(req, username) {
  fails.delete(failKey(req, username));
}

/* ---------------- 动作 ---------------- */

function publicUser(row) {
  if (!row) return null;
  return { id: row.id, username: row.username, nickname: row.nickname || row.username };
}

async function register(req, res, body) {
  const u = checkUsername(body.username);
  if (u.err) return { code: 400, data: { error: u.err } };

  const p = checkPassword(body.password);
  if (p.err) return { code: 400, data: { error: p.err } };

  const exists = await get('SELECT id FROM users WHERE username = ?', [u.val]);
  if (exists) return { code: 409, data: { error: '这个用户名已经被注册了' } };

  const salt = newSalt();
  const now = Date.now();
  const nick = checkNickname(body.nickname, u.val);

  let info;
  try {
    info = await run(`INSERT INTO users (username, nickname, pass_hash, pass_salt, created_at, last_login_at)
                      VALUES (?, ?, ?, ?, ?, ?)`,
      [u.val, nick, hashPass(p.val, salt), salt, now, now]);
  } catch (e) {
    if (/UNIQUE/i.test(e.message)) return { code: 409, data: { error: '这个用户名已经被注册了' } };
    throw e;
  }

  const uid = info.lastInsertRowid;
  const sid = await createSession(req, uid);
  setSessionCookie(res, sid);
  await sweepSessions();
  return { code: 201, data: { user: publicUser(await get('SELECT * FROM users WHERE id = ?', [uid])) } };
}

async function login(req, res, body) {
  const username = String(body.username == null ? '' : body.username).trim();
  const password = String(body.password == null ? '' : body.password);
  if (!username || !password) return { code: 400, data: { error: '请填写用户名和密码' } };

  const wait = isBlocked(req, username);
  if (wait) return { code: 429, data: { error: '尝试次数过多，请 ' + wait + ' 分钟后再试' } };

  const row = await get('SELECT * FROM users WHERE username = ?', [username]);
  if (!row || !verifyPass(password, row.pass_salt, row.pass_hash)) {
    noteFail(req, username);
    return { code: 401, data: { error: '用户名或密码不对' } };
  }

  clearFail(req, username);
  const now = Date.now();
  await run('UPDATE users SET last_login_at = ? WHERE id = ?', [now, row.id]);
  const sid = await createSession(req, row.id);
  setSessionCookie(res, sid);
  await sweepSessions();
  return { code: 200, data: { user: publicUser(row) } };
}

async function logout(req, res) {
  await dropSession(req);
  clearSessionCookie(res);
  return { code: 200, data: { ok: true } };
}

async function me(req) {
  return { code: 200, data: { user: publicUser(await userOf(req)) } };
}

module.exports = {
  register, login, logout, me,
  userOf, publicUser, parseCookies, sweepSessions
};
