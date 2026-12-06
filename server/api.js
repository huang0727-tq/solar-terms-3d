/* ============================================================
   api.js · 接口分发
   server.js 里所有 /api/ 请求先过这里；返回 true 表示已处理完，
   返回 false 就交回原来的只读接口（/api/all、/api/today 等）。
   ============================================================ */
'use strict';

const auth = require('./auth');
const casts = require('./casts');
const db = require('./db');

const BODY_LIMIT = 16 * 1024;

/* 允许跨域调用接口的来源：页面在 GitHub Pages，接口在函数计算 */
const CORS_ORIGINS = (process.env.CORS_ORIGINS || '').split(',')
  .map(s => s.trim()).filter(Boolean);

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return;
  if (CORS_ORIGINS.length && !CORS_ORIGINS.includes(origin)) return;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Vary', 'Origin');
}

function send(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > BODY_LIMIT) {
        reject(Object.assign(new Error('请求体过大'), { code: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function json(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : {};
  } catch (e) {
    throw Object.assign(new Error('请求体不是合法 JSON'), { code: 400 });
  }
}

function needLogin(res) {
  send(res, 401, { error: '请先登录' });
  return true;
}

/* 统一的错误兜底：业务里 throw 出来的错误带 code 就用它 */
async function handle(req, res, pathname) {
  if (!pathname.startsWith('/api/')) return false;

  const m = req.method;
  applyCors(req, res);

  /* 跨域预检：直接放行，不进业务逻辑 */
  if (m === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '600',
      'Content-Length': 0
    });
    res.end();
    return true;
  }

  try {
    /* ---------- 账号 ---------- */
    if (pathname === '/api/auth/register') {
      if (m !== 'POST') { send(res, 405, { error: '请用 POST' }); return true; }
      const r = await auth.register(req, res, await json(req));
      send(res, r.code, r.data);
      return true;
    }

    if (pathname === '/api/auth/login') {
      if (m !== 'POST') { send(res, 405, { error: '请用 POST' }); return true; }
      const r = await auth.login(req, res, await json(req));
      send(res, r.code, r.data);
      return true;
    }

    if (pathname === '/api/auth/logout') {
      if (m !== 'POST') { send(res, 405, { error: '请用 POST' }); return true; }
      const r = await auth.logout(req, res);
      send(res, r.code, r.data);
      return true;
    }

    if (pathname === '/api/auth/me') {
      if (m !== 'GET') { send(res, 405, { error: '请用 GET' }); return true; }
      const r = await auth.me(req);
      send(res, r.code, r.data);
      return true;
    }

    /* ---------- 我的卦历 ---------- */
    if (pathname === '/api/casts') {
      const user = await auth.userOf(req);
      if (!user) return needLogin(res);

      if (m === 'GET') {
        const limit = new URL('http://x' + req.url).searchParams.get('limit');
        send(res, 200, { lists: await casts.list(user.id, limit) });
        return true;
      }
      if (m === 'POST') {
        const r = await casts.add(user.id, await json(req));
        send(res, r.code, r.data);
        return true;
      }
      send(res, 405, { error: '请用 GET 或 POST' });
      return true;
    }

    if (pathname.startsWith('/api/casts/')) {
      const user = await auth.userOf(req);
      if (!user) return needLogin(res);
      const id = pathname.slice('/api/casts/'.length);
      if (!/^\d+$/.test(id)) { send(res, 400, { error: '记录 id 需为数字' }); return true; }
      if (m !== 'DELETE') { send(res, 405, { error: '请用 DELETE' }); return true; }
      const r = await casts.remove(user.id, id);
      send(res, r.code, r.data);
      return true;
    }

    /* ---------- 卦象图鉴 ---------- */
    if (pathname === '/api/gua/collection') {
      const user = await auth.userOf(req);
      if (!user) return needLogin(res);
      if (m !== 'GET') { send(res, 405, { error: '请用 GET' }); return true; }
      send(res, 200, await casts.collection(user.id));
      return true;
    }

    /* 不是上面这些，交回原接口 */
    return false;
  } catch (e) {
    const code = e && e.code && Number.isInteger(e.code) ? e.code : 500;
    if (code >= 500) console.error('[api]', e);
    send(res, code, { error: e.message || '服务器错误' });
    return true;
  }
}

module.exports = { handle, send, init: () => db.init(), mode: db.mode };
