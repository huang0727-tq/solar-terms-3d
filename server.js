/* 二十四节气 · 本地服务（零依赖）
 * 职责：托管静态文件 + 提供节气接口 + 改文件自动刷新（SSE）
 * 启动：node server.js   或双击 启动服务.bat
 * 端口：默认 8787，可用环境变量改：set PORT=9000 && node server.js
 */
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const os = require('node:os');
/* 读取项目根目录的 .env：有就用，没有就跳过，不覆盖已存在的环境变量。
   必须在 require 数据层之前执行 —— 数据库走本地还是云端，就在那一刻定下。 */
(function loadEnv() {
  try {
    const f = path.join(__dirname, '.env');
    if (!fs.existsSync(f)) return;
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.charAt(0) === '#') continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i).trim();
      let v = t.slice(i + 1).trim();
      if (v.length > 1 && (v[0] === '"' || v[0] === "'") && v[v.length - 1] === v[0]) v = v.slice(1, -1);
      if (k && !(k in process.env)) process.env[k] = v;
    }
  } catch (e) { /* .env 坏了也不该让服务起不来 */ }
})();

const api = require('./server/api.js');   /* 账号 / 卦历（SQLite） */

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '0.0.0.0';   // 0.0.0.0 = 局域网内手机也能访问；只想本机用就设成 127.0.0.1

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

/* ================= 数据：执行 js/data.js，保证前后端同一份 ================= */
function loadData() {
  const file = path.join(ROOT, 'js', 'data.js');
  const code = fs.readFileSync(file, 'utf8');
  const sandbox = { window: {} };
  sandbox.globalThis = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'js/data.js', timeout: 1000 });

  const { TERMS, DETAILS, WEATHER } = sandbox.window;
  if (!Array.isArray(TERMS) || TERMS.length !== 24) throw new Error('js/data.js 的 TERMS 必须是 24 条');
  if (!Array.isArray(DETAILS) || DETAILS.length !== 24) throw new Error('js/data.js 的 DETAILS 必须是 24 条');
  if (!Array.isArray(WEATHER) || WEATHER.length !== 24) throw new Error('js/data.js 的 WEATHER 必须是 24 条');
  return { TERMS, DETAILS, WEATHER };
}

/* ================= 当前节气：与前端 computeToday 同一口径 ================= */
function todayInfo() {
  const { TERMS, WEATHER } = loadData();
  const now = new Date();
  const y = now.getFullYear();
  const all = [];
  [y - 1, y, y + 1].forEach(yy =>
    TERMS.forEach((t, i) => all.push({ i, date: new Date(yy, t.s[0] - 1, t.s[1]) }))
  );
  const past = all.filter(c => c.date <= now).sort((a, b) => b.date - a.date)[0];
  const next = all.filter(c => c.date > now).sort((a, b) => a.date - b.date)[0];
  const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const pad = n => String(n).padStart(2, '0');

  return {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    index: past.i,
    name: TERMS[past.i].n,
    range: TERMS[past.i].r,
    term: TERMS[past.i],
    weather: WEATHER[past.i],
    nextIndex: next.i,
    nextName: TERMS[next.i].n,
    daysToNext: Math.max(0, Math.round((next.date - day0) / 86400000))
  };
}

/* ================= 实时天气：代理 Open-Meteo（免密钥、无需注册） ================= */
const LIVE = { lat: 28.87, lon: 105.44, place: '泸州', ttl: 10 * 60 * 1000 };

const WMO = {
  0:{ text:'晴', type:'sun' },        1:{ text:'晴间多云', type:'sun' },
  2:{ text:'多云', type:'cloud' },    3:{ text:'阴', type:'cloud' },
  45:{ text:'有雾', type:'fog' },     48:{ text:'雾凇', type:'fog' },
  51:{ text:'毛毛雨', type:'rain' },  53:{ text:'毛毛雨', type:'rain' },  55:{ text:'细密毛毛雨', type:'rain' },
  56:{ text:'冻毛毛雨', type:'rain' },57:{ text:'冻毛毛雨', type:'rain' },
  61:{ text:'小雨', type:'rain' },    63:{ text:'中雨', type:'rain' },    65:{ text:'大雨', type:'rain' },
  66:{ text:'冻雨', type:'rain' },    67:{ text:'强冻雨', type:'rain' },
  71:{ text:'小雪', type:'snow' },    73:{ text:'中雪', type:'snow' },    75:{ text:'大雪', type:'snow' },
  77:{ text:'米雪', type:'snow' },
  80:{ text:'阵雨', type:'rain' },    81:{ text:'强阵雨', type:'storm' }, 82:{ text:'暴雨', type:'storm' },
  85:{ text:'阵雪', type:'snow' },    86:{ text:'强阵雪', type:'snow' },
  95:{ text:'雷阵雨', type:'storm' }, 96:{ text:'雷阵雨伴冰雹', type:'storm' }, 99:{ text:'强雷雨伴冰雹', type:'storm' }
};

const WIND_DIR = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
const WIND_LEVEL = [[1, '0 级'], [6, '1 级'], [12, '2 级'], [20, '3 级'], [29, '4 级'], [39, '5 级'], [50, '6 级'], [1e9, '7 级以上']];

function wmoInfo(code) {
  return WMO[code] || (code >= 95 ? { text:'雷阵雨', type:'storm' }
    : code >= 71 ? { text:'降雪', type:'snow' }
    : code >= 51 ? { text:'降雨', type:'rain' }
    : { text:'阴', type:'cloud' });
}

function windText(deg, kmh) {
  const dir = WIND_DIR[Math.round(deg / 45) % 8];
  const lv = WIND_LEVEL.find(([max]) => kmh < max)[1];
  return dir + ' ' + lv;
}

let liveCache = { at: 0, data: null };

async function fetchLive(force) {
  const now = Date.now();
  if (!force && liveCache.data && now - liveCache.at < LIVE.ttl) {
    return Object.assign({ cached: true }, liveCache.data);
  }

  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', LIVE.lat);
  url.searchParams.set('longitude', LIVE.lon);
  url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m');
  url.searchParams.set('timezone', 'Asia/Shanghai');

  const res = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: { 'user-agent': 'solar-terms-3d/1.1 (+local)' }
  });
  if (!res.ok) throw new Error('上游返回 ' + res.status);

  const raw = await res.json();
  const c = raw.current;
  if (!c || typeof c.temperature_2m !== 'number') throw new Error('上游数据格式异常');
  const w = wmoInfo(c.weather_code);

  const data = {
    place: LIVE.place,
    lat: raw.latitude, lon: raw.longitude,
    time: String(c.time).replace('T', ' '),
    temp: c.temperature_2m,
    feels: c.apparent_temperature,
    hum: c.relative_humidity_2m,
    rain: c.precipitation,
    code: c.weather_code,
    sky: w.text,
    type: w.type,
    wind: windText(c.wind_direction_10m, c.wind_speed_10m),
    source: 'open-meteo',
    fetchedAt: new Date(now).toISOString()
  };
  liveCache = { at: now, data };
  return Object.assign({ cached: false }, data);
}
/* ================= 热刷新：监听文件变化，推送 SSE ================= */
const clients = new Set();
let timer = null;

function broadcast() {
  for (const res of clients) {
    try { res.write('data: reload\n\n'); } catch (e) { clients.delete(res); }
  }
}

function watchSources() {
  ['index.html', 'css', 'js'].forEach(name => {
    const target = path.join(ROOT, name);
    if (!fs.existsSync(target)) return;
    try {
      const isDir = fs.statSync(target).isDirectory();
      fs.watch(target, { recursive: isDir }, (ev, file) => {
        if (file && /\.(?:tmp|swp|bak|log)$/i.test(file)) return;
        clearTimeout(timer);
        timer = setTimeout(broadcast, 120);
      });
    } catch (e) {
      console.warn('[watch] 监听失败：' + name + ' -> ' + e.message);
    }
  });
}

/* ================= 工具 ================= */
function sendJSON(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

const RELOAD_SNIPPET =
  "<script>(function(){try{var es=new EventSource('/__reload');" +
  "es.onmessage=function(e){if(e.data==='reload')location.reload();};}catch(e){}})();</script>";

/* ================= 路由 ================= */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || HOST));
  const pathname = decodeURIComponent(url.pathname);

  /* --- 热刷新通道 --- */
  if (pathname === '/__reload') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write('retry: 1000\n\n');
    clients.add(res);
    const ping = setInterval(() => {
      try { res.write(': ping\n\n'); } catch (e) { clearInterval(ping); }
    }, 15000);
    req.on('close', () => { clearInterval(ping); clients.delete(res); });
    return;
  }

  /* --- 接口 --- */
  if (pathname.startsWith('/api/')) {
    try {
      /* 账号与卦历先交给 server/api.js；它返回 false 才落回下面的只读接口 */
      if (await api.handle(req, res, pathname)) return;

      if (pathname === '/api/all') {
        const { TERMS, DETAILS, WEATHER } = loadData();
        return sendJSON(res, 200, { terms: TERMS, details: DETAILS, weather: WEATHER, today: todayInfo() });
      }
      if (pathname === '/api/terms') return sendJSON(res, 200, loadData().TERMS);

      if (pathname === '/api/live') {
        try { return sendJSON(res, 200, await fetchLive(url.searchParams.get('refresh') === '1')); }
        catch (e) { return sendJSON(res, 502, { error: '实时天气暂时取不到：' + e.message }); }
      }
      if (pathname === '/api/today') return sendJSON(res, 200, todayInfo());

      if (pathname.startsWith('/api/weather/')) {
        const i = Number(pathname.slice('/api/weather/'.length));
        const { TERMS, WEATHER } = loadData();
        if (!Number.isInteger(i) || i < 0 || i > 23) {
          return sendJSON(res, 404, { error: '节气下标需为 0–23 的整数，例如 /api/weather/22' });
        }
        return sendJSON(res, 200, Object.assign({ index: i, name: TERMS[i].n }, WEATHER[i]));
      }

      return sendJSON(res, 404, {
        error: '没有这个接口',
        endpoints: ['/api/all', '/api/terms', '/api/today', '/api/weather/:index', '/api/live', '/api/auth/me', '/api/casts']
      });
    } catch (e) {
      console.error('[api]', e);
      return sendJSON(res, 500, { error: e.message });
    }
  }

  /* --- 静态文件 --- */
  const target = path.resolve(path.join(ROOT, pathname === '/' ? 'index.html' : pathname));
  if (!target.startsWith(path.resolve(ROOT))) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('403 只允许访问项目目录内的文件');
  }

  try {
    const stat = await fsp.stat(target);
    if (stat.isDirectory()) {
      res.writeHead(302, { Location: '/' });
      return res.end();
    }
    const ext = path.extname(target).toLowerCase();

    if (ext === '.html') {
      let html = await fsp.readFile(target, 'utf8');
      html = html.replace('</body>', RELOAD_SNIPPET + '\n</body>');
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
      return res.end(html);
    }

    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(target).pipe(res);
  } catch (e) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 找不到：' + pathname);
  }
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error('\n  端口 ' + PORT + ' 已被占用。');
    console.error('  可能是上一次的服务还在跑 —— 关掉那个窗口，或换端口：');
    console.error('  set PORT=8788 && node server.js\n');
  } else {
    console.error(err);
  }
  process.exit(1);
});

api.init().then(() => server.listen(PORT, HOST, () => {
  console.log('');
  const lanIPs = Object.values(os.networkInterfaces())
    .flat()
    .filter(n => n && n.family === 'IPv4' && !n.internal)
    .map(n => n.address);

  console.log('  二十四节气 · 本地服务已启动');
  console.log('  ─────────────────────────────────────');
  console.log('  本机    http://127.0.0.1:' + PORT + '/');
  if (lanIPs.length) {
    lanIPs.forEach(ip => console.log('  手机    http://' + ip + ':' + PORT + '/     ← 手机连同一个 Wi-Fi 打开'));
  } else {
    console.log('  手机    未检测到局域网 IP，请检查是否连着 Wi-Fi');
  }
  console.log('  接口    /api/all   /api/terms   /api/today   /api/weather/22   /api/live');
  console.log('  热刷新  改 index.html / css / js 保存后浏览器自动刷新');
  console.log('  停止    Ctrl + C，或直接关掉这个窗口');
  console.log('');
  watchSources();
})).catch(e => {
  console.error('\n  数据库初始化失败：' + e.message + '\n');
  process.exit(1);
});