/* ============================================================
   dou.js · 斗柄指向
   「斗柄东指，天下皆春；斗柄南指，天下皆夏；
     斗柄西指，天下皆秋；斗柄北指，天下皆冬。」——《鹖冠子》

   斗柄每个节气转 15°，冬至指北（屏幕正上），顺时针走一年：
     冬至 0° → 春分 90°（东）→ 夏至 180°（南）→ 秋分 270°（西）

   画在盘外缘那一圈上，短、克制：一根渐细的金针 + 末端一点星，
   外加一小段方位弧。盘可以随手转，斗柄不动 —— 转的是盘，天没转。

   只在桌面出现；进详情页淡出。
   对外：window.DOU = { init, stop, angle }
   ============================================================ */
(function (root, doc) {
  'use strict';

  const TAU = Math.PI * 2;
  const MQ = root.matchMedia ? root.matchMedia('(min-width:721px)') : null;

  let cv = null, ctx = null;
  let W = 0, H = 0, dpr = 1, topOff = 0;
  let raf = 0, alive = false, last = 0, t = 0, acc = 0;
  let op = 0;                 /* 全局透明度，进详情页渐变到 0 */
  let cleared = false;

  const geo = { cx: 0, cy: 0, rx: 300, ry: 220, ok: false };

  function fit() {
    if (!cv) return;
    const box = cv.getBoundingClientRect();
    W = Math.max(160, Math.round(box.width));
    H = Math.max(160, Math.round(box.height));
  /* 像素比上限 1.5：与 3D 层一致，2 倍全屏 2D 重绘（渐变 + 阴影）在 4K 级像素上太贵 */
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

  /* 当前斗柄方位：从屏幕正上方起，顺时针，单位弧度 */
  function angle() {
    const i = (typeof root.CURRENT_TERM === 'function') ? root.CURRENT_TERM() : 0;
    const p = (typeof root.TERM_PHASE === 'function') ? root.TERM_PHASE() : 0;
    const deg = (i + p) * 15;                     /* 冬至 0°、春分 90° */
    return (deg - 90) * Math.PI / 180;            /* 换成屏幕角：正上 = -90° */
  }

  /* 该方位此刻该不该出现：只在主界面 */
  function visible() {
    return !doc.body.classList.contains('detail-open');
  }

  function draw(dt) {
    ctx.clearRect(0, 0, W, H);
    if (!geo.ok) return;

    const cx = geo.cx;
    const cy = geo.cy - topOff;
    const a = angle();
    const tilt = geo.ry / geo.rx;                  /* 盘的投影压扁比 */

    /* 从盘缘往外量固定像素：盘很大，按比例算会顶到标题上 */
    const ux = Math.cos(a), uy = Math.sin(a);
    const edge = { x: cx + ux * geo.rx, y: cy + uy * geo.ry };   /* 盘缘上的点 */
    const IN = 18, DIST = 22;                                   /* 盘缘往里 18px 起，往外 22px 止：一半压刻度一半探出，针才看得见 */
    const p1 = { x: edge.x - ux * IN, y: edge.y - uy * IN };
    const p2 = { x: edge.x + ux * DIST, y: edge.y + uy * DIST };

    ctx.save();
    ctx.globalAlpha = op;
    ctx.globalCompositeOperation = 'lighter';

    /* ---- 方位弧：一小段贴着盘走，像刻度被点亮 ---- */
    const span = 0.5;                               /* 约 ±14° */
    const arcG = ctx.createLinearGradient(
      cx + Math.cos(a - span) * geo.rx * 1.02, cy + Math.sin(a - span) * geo.ry * 1.02,
      cx + Math.cos(a + span) * geo.rx * 1.02, cy + Math.sin(a + span) * geo.ry * 1.02
    );
    arcG.addColorStop(0, 'rgba(228,190,116,0)');
    arcG.addColorStop(.5, 'rgba(240,212,150,.44)');
    arcG.addColorStop(1, 'rgba(228,190,116,0)');
    ctx.beginPath();
    ctx.ellipse(cx, cy, geo.rx * 1.012, geo.ry * 1.012, 0, a - span, a + span);
    ctx.strokeStyle = arcG;
    ctx.lineWidth = 3;
    ctx.stroke();

    /* ---- 斗柄：从内端向外渐细的一根金针 ---- */
    const dx = p2.x - p1.x, dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;            /* 法线，用来给针身加宽度 */
    const wIn = 2.6, wOut = 0.6;

    ctx.beginPath();
    ctx.moveTo(p1.x + nx * wIn, p1.y + ny * wIn * tilt);
    ctx.lineTo(p2.x + nx * wOut, p2.y + ny * wOut * tilt);
    ctx.lineTo(p2.x - nx * wOut, p2.y - ny * wOut * tilt);
    ctx.lineTo(p1.x - nx * wIn, p1.y - ny * wIn * tilt);
    ctx.closePath();

    const g = ctx.createLinearGradient(p1.x, p1.y, p2.x, p2.y);
    g.addColorStop(0, 'rgba(214,170,96,.10)');
    g.addColorStop(.55, 'rgba(236,198,124,.46)');
    g.addColorStop(1, 'rgba(253,234,190,.94)');
    ctx.fillStyle = g;
    ctx.fill();

    /* ---- 末端一点星 ---- */
    const breathe = 0.72 + 0.28 * Math.sin(t * 1.15);
    const r = 13 * breathe;
    const rg = ctx.createRadialGradient(p2.x, p2.y, 0, p2.x, p2.y, r);
    rg.addColorStop(0, 'rgba(255,244,214,.92)');
    rg.addColorStop(.28, 'rgba(246,214,148,.52)');
    rg.addColorStop(1, 'rgba(232,186,110,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(p2.x, p2.y, r, 0, TAU);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(p2.x, p2.y, 1.7, 0, TAU);
    ctx.fillStyle = 'rgba(255,250,236,' + (0.85 * breathe).toFixed(2) + ')';
    ctx.fill();

    ctx.restore();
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
    if (acc < 0.031) return;                        /* 与长河同频，30fps */
    const step = acc;
    acc = 0;

    readGeo();
    draw(step);
  }

  function init() {
    if (alive) return true;
    if (MQ && !MQ.matches) return false;
    if (root.matchMedia && root.matchMedia('(pointer:coarse)').matches && root.innerWidth < 1000) return false;
    if (!cv) {
      cv = doc.getElementById('douCanvas');
      if (!cv) return false;
      ctx = cv.getContext('2d');
      if (!ctx) return false;
    }
    fit();
    readGeo();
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

  /* 自启：等盘面建好 */
  function boot(tries) {
    if (alive) return;
    if (typeof root.DIAL_SCREEN === 'function') {
      try { if (root.DIAL_SCREEN().r > 60) { init(); return; } } catch (e) {}
    }
    if ((tries || 0) < 30) setTimeout(function () { boot((tries || 0) + 1); }, 300);
  }
  root.addEventListener('load', function () { setTimeout(function () { boot(0); }, 900); });

  root.DOU = { init: init, stop: stop, angle: angle };
})(window, document);
