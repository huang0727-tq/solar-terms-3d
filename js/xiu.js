/* ============================================================
   xiu.js · 二十八宿环
   盘面内侧一圈：角亢氐房心尾箕 / 斗牛女虚危室壁 / 奎娄胃昴毕觜参 / 井鬼柳星张翼轸。

   天球不动，转的是盘 —— 这一圈跟节气盘同心，但不随盘自转。
   月亮今天走到哪一宿，那一宿就亮起来，环上还有一枚冷白的小月点。

   黄经对齐：冬至（太阳黄经 270°）在正上方，和太阳黄经环、节气盘同一套方位。
   月亮黄经用 Meeus 简化级数，误差 0.2° 以内，定宿绰绰有余。

   依赖：app.js（DIAL_SCREEN）
   对外：window.XIU = { init, stop, xiu, moon }
   ============================================================ */
(function (root, doc) {
  'use strict';

  const TAU = Math.PI * 2;
  const D2R = Math.PI / 180;
  const MQ = root.matchMedia ? root.matchMedia('(min-width:721px)') : null;

  const NAMES = '角亢氐房心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸'.split('');
  const WID = 360 / 28;      /* 一宿 12.857° */
  const JIAO = 201.30;       /* 角宿起点赤经（角宿一 α Vir = 201.3°） */
  const EPS = 23.4393 * D2R; /* 黄赤交角：月亮黄经要先换成赤经，宿才落得对 */
  const RING_K_DT = .945;     /* DIAL_SCREEN 的 rx 是盘外缘（world 5.88），桌面收在里面 */
  const RING_K_MB = 1.065;    /* 手机上盘小，放进盘内会被外缘刻度带吃掉，推到盘外一圈 */
  const IN_K_DT = .95;       /* 桌面：宿名写在环内侧 */
  const IN_K_MB = 1.005;     /* 手机：环本来就在盘外，名字压在环线上 */
  const FONT_DT = '13px "Songti SC","Noto Serif SC",serif';
  const FONT_MB = '11px "Songti SC","Noto Serif SC",serif';
  function isMB() { return root.innerWidth < 720; }
  function ringKOf() { return isMB() ? RING_K_MB : RING_K_DT; }
  function inKOf() { return isMB() ? IN_K_MB : IN_K_DT; }
  function fontOf() { return isMB() ? FONT_MB : FONT_DT; }

  let cv = null, ctx = null;
  let W = 0, H = 0, dpr = 1, topOff = 0;
  let raf = 0, alive = false, last = 0, t = 0, acc = 0;
  let op = 0, cleared = false;

  /* 月亮：黄经、所在宿、屏幕方位角 */
  let lamMoon = 0, curXiu = 0, moonDeg = 0, moonAt = 0;

  const geo = { cx: 0, cy: 0, rx: 300, ry: 220, ok: false };

  function fit() {
    if (!cv) return;
    const box = cv.getBoundingClientRect();
    W = Math.max(160, Math.round(box.width));
    H = Math.max(160, Math.round(box.height));
    dpr = root.RENDER_DPR ? root.RENDER_DPR(1.2e6, .75) : Math.min(1.5, root.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    topOff = box.top;
  }

  function readGeo() {
    geo.ok = false;
    if (typeof root.DIAL_SCREEN !== 'function') return;
    const d = root.DIAL_SCREEN();
    if (!d || !isFinite(d.r) || d.r < 60) return;
    geo.cx = d.x;
    geo.cy = d.y;
    geo.rx = Math.max(30, d.rx || d.r * 1.31);
    geo.ry = Math.max(24, d.ry || d.r * 0.95);
    geo.ok = true;
  }

  /* 月亮黄经（Meeus 47 简化级数） */
  function moonLongitude(ms) {
    const jd = ms / 86400000 + 2440587.5;
    const d = jd - 2451545.0;
    const L = 218.316 + 13.176396 * d;
    const M = 134.963 + 13.064993 * d;
    const D = 297.850 + 12.190749 * d;
    const F = 93.272 + 13.229350 * d;
    const Ms = 357.529 + 0.985600 * d;
    let lam = L
      + 6.289 * Math.sin(M * D2R)
      + 1.274 * Math.sin((2 * D - M) * D2R)
      + 0.658 * Math.sin(2 * D * D2R)
      + 0.214 * Math.sin(2 * M * D2R)
      - 0.186 * Math.sin(Ms * D2R)
      - 0.114 * Math.sin(2 * F * D2R);
    lam = ((lam % 360) + 360) % 360;
    return lam;
  }

  function xiuIndexOf(ra) {
    let a = ra - JIAO;
    a = ((a % 360) + 360) % 360;
    return Math.floor(a / WID) % 28;
  }

  /* 黄经 → 赤经（二十八宿沿赤道分度，用赤经才落得准） */
  function alphaOf(lam) {
    const r = Math.atan2(Math.sin(lam * D2R) * Math.cos(EPS), Math.cos(lam * D2R)) / D2R;
    return ((r % 360) + 360) % 360;
  }

  /* 黄经 → 屏幕方位角（0 = 正上，顺时针）；冬至 270° 在正上方 */
  function azimuth(lam) {
    return (((lam - 270) % 360) + 360) % 360;
  }

  /* 方位角 → canvas 角度（canvas 0° 在右） */
  function ang(az) { return (az - 90) * D2R; }

  function refreshMoon() {
    const now = Date.now();
    if (now - moonAt < 600000) return;      /* 十分钟一算，足够 */
    moonAt = now;
    lamMoon = moonLongitude(now);
    const ra = alphaOf(lamMoon);
    curXiu = xiuIndexOf(ra);
    moonDeg = azimuth(ra);
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    if (!geo.ok) return;

    const cx = geo.cx, cy = geo.cy - topOff;
    const RX = geo.rx * ringKOf(), RY = geo.ry * ringKOf();
    const ix = RX * inKOf(), iy = RY * inKOf();

    refreshMoon();

    ctx.save();
    ctx.globalAlpha = op;

    /* ---- 底环 ---- */
    ctx.beginPath();
    ctx.ellipse(cx, cy, RX, RY, 0, 0, TAU);
    ctx.strokeStyle = 'rgba(216,181,106,.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    /* ---- 月亮所在的那一宿：一段亮弧 ---- */
    let s0 = ang(azimuth(JIAO + curXiu * WID));
    let s1 = ang(azimuth(JIAO + (curXiu + 1) * WID));
    if (s1 <= s0) s1 += TAU;
    ctx.beginPath();
    ctx.ellipse(cx, cy, RX, RY, 0, s0, s1);
    ctx.strokeStyle = 'rgba(238,224,190,.42)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    /* ---- 二十八根刻线 + 宿名 ---- */
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let j = 0; j < 28; j++) {
      const on = j === curXiu;
      const a = ang(azimuth(JIAO + j * WID));
      const ca = Math.cos(a), sa = Math.sin(a);

      /* 刻线：从环上朝外 */
      const px = cx + ca * RX, py = cy + sa * RY;
      let nx = ca / RX, ny = sa / RY;
      const m = Math.hypot(nx, ny) || 1;
      nx /= m; ny /= m;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + nx * (on ? 9 : 5.5), py + ny * (on ? 9 : 5.5));
      ctx.strokeStyle = on ? 'rgba(250,228,178,.85)' : 'rgba(216,181,106,.34)';
      ctx.lineWidth = on ? 1.6 : 1;
      ctx.stroke();

      /* 宿名：写在环内侧 */
      const tm = ang(azimuth(JIAO + (j + .5) * WID));
      const tx = cx + Math.cos(tm) * ix;
      const ty = cy + Math.sin(tm) * iy;
      if (on) {
        ctx.font = fontOf();
        ctx.shadowColor = 'rgba(246,214,152,.85)';
        ctx.shadowBlur = 9;
        ctx.fillStyle = 'rgba(252,232,178,.98)';
        ctx.fillText(NAMES[j], tx, ty);
        ctx.shadowBlur = 0;
      } else {
        ctx.font = fontOf();
        ctx.fillStyle = isMB() ? 'rgba(226,201,150,.82)' : 'rgba(212,184,130,.56)';
        ctx.fillText(NAMES[j], tx, ty);
      }
    }

    /* ---- 月亮：环上一枚冷白小点 ---- */
    const ma = ang(moonDeg);
    const mx = cx + Math.cos(ma) * RX;
    const my = cy + Math.sin(ma) * RY;
    const br = .84 + .16 * Math.sin(t * 1.2);
    const r = 12 * br;
    const rg = ctx.createRadialGradient(mx, my, 0, mx, my, r);
    rg.addColorStop(0, 'rgba(255,253,246,.92)');
    rg.addColorStop(.30, 'rgba(226,232,246,.40)');
    rg.addColorStop(1, 'rgba(198,212,238,0)');
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, TAU);
    ctx.fillStyle = rg;
    ctx.fill();
    ctx.beginPath();
    ctx.beginPath();
    ctx.arc(mx, my, 7.2 * br, 0, TAU);
    ctx.strokeStyle = 'rgba(222,232,250,' + (.42 * br).toFixed(2) + ')' ;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.arc(mx, my, 2.3, 0, TAU);
    ctx.fillStyle = 'rgba(255,254,248,' + (.9 * br).toFixed(2) + ')';
    ctx.fill();

    ctx.restore();
  }

  function visible() {
    return !doc.body.classList.contains('detail-open');
  }

  function frame(now) {
    if (!alive) return;
    raf = requestAnimationFrame(frame);

    let dt = (now - last) / 1000;
    if (window.SCENE_PAUSED) { last = now; return; }
    /* 这几层都是慢速装饰（宿环 / 黄经环 / 斗柄），30fps 完全够；
       全屏时每帧整屏重绘渐变代价很高，限帧能直接省掉近一半填充。
       跳过这一帧时不更新 last，时间累积到下一帧，转速不受影响。 */
    if (dt > 0 && dt < .028) return;
    last = now;
    if (!isFinite(dt) || dt < 0) dt = .016;
    if (dt > .05) dt = .05;
    t += dt;

    const want = visible() ? 1 : 0;
    op += (want - op) * Math.min(1, dt * 6);
    if (op < 0.004) op = 0;
    if (op > 0.996) op = 1;

    if (doc.hidden) return;
    if (op === 0) {
      if (!cleared) { ctx.clearRect(0, 0, W, H); cleared = true; }
      return;
    }
    cleared = false;

    acc += dt;
    if (acc < 0.031) return;                 /* 与长河、斗柄同频，30fps */
    acc = 0;

    readGeo();
    draw();
  }

  function init() {
    if (alive) return true;
    if (!cv) {
      cv = doc.getElementById('xiuCanvas');
      if (!cv) return false;
      ctx = cv.getContext('2d');
      if (!ctx) return false;
    }
    fit();
    readGeo();
    refreshMoon();
    alive = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
    return true;
  }

  function stop() {
    alive = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (ctx && W && H) ctx.clearRect(0, 0, W, H);
  }

  (root.ON_RESIZE || function (f) { root.addEventListener('resize', f); })(function () {
    if (!alive) { init(); return; }
    fit();
    readGeo();
  });

  if (MQ && MQ.addEventListener) {
    MQ.addEventListener('change', function (e) {
      if (e.matches) init(); else stop();
    });
  }

  doc.addEventListener('visibilitychange', function () {
    if (!alive) return;
    if (doc.hidden) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    } else {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  });

  function boot(tries) {
    if (alive) return;
    if (typeof root.DIAL_SCREEN === 'function') {
      try { if (root.DIAL_SCREEN().r > 60) { init(); return; } } catch (e) {}
    }
    if ((tries || 0) < 30) setTimeout(function () { boot((tries || 0) + 1); }, 300);
  }
  root.addEventListener('load', function () { setTimeout(function () { boot(0); }, 980); });

  root.XIU = {
    init: init, stop: stop,
    xiu: function () { return NAMES[curXiu]; },
    moon: function () { return lamMoon; }
  };
})(window, document);
