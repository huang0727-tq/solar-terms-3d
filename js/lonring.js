/* ============================================================
   lonring.js · 太阳黄经环
   盘外紧贴盘缘的一圈刻度：一候一小格（每 5°）、一节气一大格（每 15°），
   冬至在正上方，顺时针一年走完 —— 是「天」的刻度，不随盘自转。

   一个金色日轮停在今天太阳所在的那一度上；从冬至到此刻的一段环会亮起来，
   看得出这一年已经走了多少黄经。进介绍页淡出，和斗柄同一套规矩。

   依赖：app.js（DIAL_SCREEN / CURRENT_TERM / TERM_PHASE）
   对外：window.LONRING = { init, stop, deg }
   ============================================================ */
(function (root, doc) {
  'use strict';

  const TAU = Math.PI * 2;
  const D2R = Math.PI / 180;
  const MQ = root.matchMedia ? root.matchMedia('(min-width:721px)') : null;

  let cv = null, ctx = null;
  let W = 0, H = 0, dpr = 1, topOff = 0;
  let raf = 0, alive = false, last = 0, t = 0, acc = 0;
  let op = 0, cleared = false;

  const geo = { cx: 0, cy: 0, rx: 300, ry: 220, ok: false };
  /* 一帧内共用的几何，画刻度时省得一路传参 */
  let gcx = 0, gcy = 0, GRX = 0, GRY = 0;

  const K = 1.004;                 /* 环半径相对盘缘 */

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

  /* 今天太阳走到黄经多少度：0 = 冬至，顺行一年 360° */
  function deg() {
    const i = (typeof root.CURRENT_TERM === 'function') ? root.CURRENT_TERM() : 0;
    const p = (typeof root.TERM_PHASE === 'function') ? root.TERM_PHASE() : 0;
    return (i + p) * 15;
  }

  function visible() {
    return !doc.body.classList.contains('detail-open');
  }

  /* 刻度：沿椭圆法线朝外画一小段 */
  function tick(degv, len, color, lw) {
    const a = (degv - 90) * D2R;
    const ca = Math.cos(a), sa = Math.sin(a);
    const px = gcx + ca * GRX;
    const py = gcy + sa * GRY;
    let nx = ca / GRX, ny = sa / GRY;
    const m = Math.hypot(nx, ny) || 1;
    nx /= m; ny /= m;

    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + nx * len, py + ny * len);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    if (!geo.ok) return;

    gcx = geo.cx;
    gcy = geo.cy - topOff;
    GRX = geo.rx * K;
    GRY = geo.ry * K;

    const cur = (typeof root.CURRENT_TERM === 'function') ? root.CURRENT_TERM() : 0;
    const d = deg();
    const aSun = (d - 90) * D2R;

    ctx.save();
    ctx.globalAlpha = op;

    /* ---- 已经走过的这一年的黄经：一段亮弧，从冬至到现在 ---- */
    ctx.beginPath();
    ctx.ellipse(gcx, gcy, GRX, GRY, 0, -Math.PI / 2, aSun);
    ctx.strokeStyle = 'rgba(238,199,132,.34)';
    ctx.lineWidth = 1.7;
    ctx.stroke();

    /* ---- 环线 ---- */
    ctx.beginPath();
    ctx.ellipse(gcx, gcy, GRX, GRY, 0, 0, TAU);
    ctx.strokeStyle = 'rgba(216,181,106,.13)';
    ctx.lineWidth = 1;
    ctx.stroke();

    /* ---- 七十二候：每 5° 一小格，正好一候 ---- */
    for (let a = 0; a < 360; a += 5) {
      tick(a, 3.2, 'rgba(216,181,106,.17)', 1);
    }

    /* ---- 二十四节气：每 15° 一大格，当前这个最亮最长 ---- */
    for (let i = 0; i < 24; i++) {
      const on = i === cur;
      const walk = (i * 15) <= d;                 /* 已经走过了 */
      tick(i * 15,
        on ? 9.5 : 6,
        on ? 'rgba(250,222,164,.80)' : (walk ? 'rgba(226,190,120,.40)' : 'rgba(216,181,106,.22)'),
        on ? 1.7 : 1.1);
    }

    /* ---- 日轮：今天太阳所在的那一度 ---- */
    const sx = gcx + Math.cos(aSun) * GRX * 1.000;
    const sy = gcy + Math.sin(aSun) * GRY * 1.000;
    const breathe = 0.84 + 0.16 * Math.sin(t * 1.35);
    const r = 9.2 * breathe;

    const rg = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
    rg.addColorStop(0, 'rgba(255,247,222,.95)');
    rg.addColorStop(.24, 'rgba(250,214,148,.55)');
    rg.addColorStop(.58, 'rgba(236,186,110,.20)');
    rg.addColorStop(1, 'rgba(228,176,100,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, TAU);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(sx, sy, 2.2, 0, TAU);
    ctx.fillStyle = 'rgba(255,252,242,' + (0.9 * breathe).toFixed(2) + ')';
    ctx.fill();

    /* 一圈极细的外晕，让它像落在环上而不是浮着 */
    ctx.beginPath();
    ctx.arc(sx, sy, 4.6, 0, TAU);
    ctx.strokeStyle = 'rgba(255,232,184,' + (0.34 * breathe).toFixed(2) + ')';
    ctx.lineWidth = 1;
    ctx.stroke();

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
    if (acc < 0.031) return;                       /* 与长河、斗柄同频，30fps */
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
      cv = doc.getElementById('lonCanvas');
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

  function boot(tries) {
    if (alive) return;
    if (typeof root.DIAL_SCREEN === 'function') {
      try { if (root.DIAL_SCREEN().r > 60) { init(); return; } } catch (e) {}
    }
    if ((tries || 0) < 30) setTimeout(function () { boot((tries || 0) + 1); }, 300);
  }
  root.addEventListener('load', function () { setTimeout(function () { boot(0); }, 950); });

  root.LONRING = { init: init, stop: stop, deg: deg };
})(window, document);
