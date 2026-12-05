/* ============================================================
   splash.js · 雨雪落盘
   天候粒子不只飘在盘前面，还会真的落到盘面上：
   雨点砸在扇区上溅一圈，雪落上去化成一个白点，落得多了盘面就湿出一层薄薄的水痕，
   再慢慢干掉。盘的投影是一个椭圆，命中判定就在椭圆里做，不需要 3D 射线。

   只在雨 / 雷雨 / 雪时工作；晴天阴天整层退场（opacity 0），一点不占帧。
   湿痕画在一张半分辨率的离屏画布上，每帧擦掉一点点，比逐个擦圆便宜得多。

   依赖：app.js（DIAL_SCREEN / CURRENT_WEATHER）
   对外：window.SPLASH = { init, stop, debug }
   ============================================================ */
(function (root, doc) {
  'use strict';

  const TAU = Math.PI * 2;
  const MQ = root.matchMedia ? root.matchMedia('(min-width:721px)') : null;
  const MAX = 132;                     /* 同时在空中的粒子 */
  const MAX_RING = 12;                   /* 同屏水花圈：多了盘面像在冒泡 */

  let cv = null, ctx = null;
  let W = 0, H = 0, dpr = 1, topOff = 0;
  let raf = 0, alive = false, last = 0, t = 0;
  let op = 0, cleared = true;
  let drops = [], rings = [];
  let kind = '', hitCount = 0;

  const geo = { cx: 0, cy: 0, rx: 300, ry: 220, ok: false };

  function fit() {
    if (!cv) return;
    const box = cv.getBoundingClientRect();
    W = Math.max(160, Math.round(box.width));
    H = Math.max(160, Math.round(box.height));
  /* 雨丝雪花都是 1px 级的粒子，不需要高清重采样：1x 省掉 55% 的填充像素 */
  dpr = 1;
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

  function readWeather() {
    const w = (typeof root.TERM_WEATHER === 'function') ? root.TERM_WEATHER() :
      ((typeof root.CURRENT_WEATHER === 'function') ? root.CURRENT_WEATHER() : 'cloud');
    return (w === 'rain' || w === 'storm' || w === 'snow') ? w : '';
  }

  /* 椭圆内？盘是个斜着看的圆，投影就是椭圆 */
  function onDisc(x, y) {
    if (!geo.ok) return false;
    const cy = geo.cy - topOff;
    const nx = (x - geo.cx) / geo.rx;
    const ny = (y - cy) / geo.ry;
    return nx * nx + ny * ny <= 1;
  }

  function spawn(d, first) {
    d.x = Math.random() * (W + 160) - 80;
    d.y = first ? Math.random() * H : -Math.random() * H * 0.5 - 20;
    const snow = kind === 'snow';
    d.r = snow ? (1.2 + Math.random() * 2.1) : (0.7 + Math.random() * 1.1);
    d.v = snow ? (48 + Math.random() * 52) : (kind === 'storm' ? 820 + Math.random() * 240 : 560 + Math.random() * 200);
    d.ph = Math.random() * TAU;
    d.sy = Math.random();          /* 落点在盘面上的高度位置（0 上缘 → 1 下缘） */
    d.sw = snow ? (10 + Math.random() * 22) : (4 + Math.random() * 10);
    d.a = snow ? (0.50 + Math.random() * 0.42) : (0.26 + Math.random() * 0.30);
    d.hit = false;
  }

  function reset() {
    drops = [];
    for (let i = 0; i < MAX; i++) {
      const d = { x: 0, y: 0, r: 1, v: 600, ph: 0, sw: 6, a: .3, hit: false };
      spawn(d, true);
      drops.push(d);
    }
    rings = [];
  }

  function splash(x, y) {
    hitCount++;
    if (rings.length >= MAX_RING) rings.shift();
    rings.push({ x, y, t: 0, life: kind === 'snow' ? .55 : .42, rx: (kind === 'snow' ? 4 : 6.5) });
  }


  function draw(dt) {
    ctx.clearRect(0, 0, W, H);
    if (!geo.ok) return;

    const snow = kind === 'snow';

    /* ---- 粒子 ---- */
    ctx.save();
    ctx.globalAlpha = op;
    ctx.lineCap = 'round';

    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      const px = d.x, py = d.y;

      d.y += d.v * dt;
      d.x += Math.sin(t * 1.6 + d.ph) * d.sw * dt;

      /* 穿过了盘面：落在盘上就溅一下，否则接着往下掉 */
      /* 落点先按每颗的 sy 定在盘面某个高度，再要求那一刻确实在椭圆里：
         雨雪就能均匀打满整个盘面，而不是一进椭圆上缘就判落（水花全堆在盘顶）。 */
      if (!d.hit) {
        const cyT = geo.cy - topOff;
        const landY = cyT - geo.ry + d.sy * geo.ry * 1.94;
        if (d.y >= landY && d.y <= cyT + geo.ry && onDisc(d.x, d.y)) {
          d.hit = true;
          splash(d.x, d.y);
        } else if (snow && d.y >= cyT - geo.ry && d.y <= cyT + geo.ry && onDisc(d.x, d.y)) {
          /* 雪飘得慢，光靠 landY 那一帧常常已经飘出椭圆了：在盘上任意处按帧概率沾住 */
          if (Math.random() < .1) {
            d.hit = true;
            splash(d.x, d.y);
          }
        }
      }

      if (d.y > H + 40 || d.hit || d.x < -120 || d.x > W + 120) {
        spawn(d, false);
        continue;
      }

      if (snow) {
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, TAU);
        ctx.fillStyle = 'rgba(238,247,255,' + d.a.toFixed(2) + ')';
        ctx.fill();
      } else {
        const len = d.v * .022;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - d.sw * .04, d.y - len);
        ctx.strokeStyle = 'rgba(176,208,240,' + d.a.toFixed(2) + ')';
        ctx.lineWidth = d.r;
        ctx.stroke();
      }
    }
    ctx.restore();

    /* ---- 溅开的小圈 ---- */
    if (rings.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = op;
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i];
        r.t += dt;
        const k = r.t / r.life;
        if (k >= 1) { rings.splice(i, 1); continue; }
        const rr = r.rx * (0.5 + k * 1.6);
        ctx.beginPath();
        ctx.ellipse(r.x, r.y, rr, rr * .42, 0, 0, TAU);
        /* 头一圈擦得亮、尾段散成薄雾；1px 细环在暗盘上等于没画 */
        ctx.strokeStyle = 'rgba(' + (snow ? '244,251,255,' : '206,232,255,') + ((1 - k) * .4).toFixed(3) + ')';
        ctx.lineWidth = .9;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function frame(now) {
    if (!alive) return;
    raf = requestAnimationFrame(frame);

    let dt = (now - last) / 1000;
    last = now;
    if (!isFinite(dt) || dt < 0) dt = .016;
    if (dt > .05) dt = .05;
    t += dt;

    const wk = readWeather();
    if (wk !== kind) {
      kind = wk;
      if (kind) {
        reset();
      }
    }
    const want = kind ? 1 : 0;
    op += (want - op) * Math.min(1, dt * 3.2);
    if (op < 0.004) op = 0;
    if (op > 0.996) op = 1;

    if (doc.hidden) return;
    if (op === 0) {
      if (!cleared) {
        ctx.clearRect(0, 0, W, H);
        drops.length = 0; rings.length = 0;
        cleared = true;
      }
      return;
    }
    if (!drops.length) reset();
    cleared = false;

    const step = dt;

    readGeo();
    draw(step);
  }

  function init() {
    if (alive) return true;
    if (MQ && !MQ.matches) return false;
    if (!cv) {
      cv = doc.getElementById('splashCanvas');
      if (!cv) return false;
      ctx = cv.getContext('2d');
      if (!ctx) return false;
    }
    fit();
    readGeo();
    reset();
    alive = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
    return true;
  }

  /* 熄火、不拆发动机：以前这里 cancelAnimationFrame，循环一停就没人再看天气了，
     雨雪再回来会永远消失。现在只把候清掉、透明度拉到 0，循环留着待命（op=0 时每帧只判断一次就 return）。 */
  function stop() {
    kind = '';
    op = 0;
    drops.length = 0;
    rings.length = 0;
    cleared = true;
    if (ctx && W && H) ctx.clearRect(0, 0, W, H);
    if (!alive) init();
  }

  root.addEventListener('resize', function () {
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

  function bootN(tries) {
    if (alive) return;
    if (typeof root.DIAL_SCREEN === 'function') {
      try { if (root.DIAL_SCREEN().r > 60) { init(); return; } } catch (e) {}
    }
    if ((tries || 0) < 30) setTimeout(function () { bootN((tries || 0) + 1); }, 300);
  }
  root.addEventListener('load', function () { setTimeout(function () { bootN(0); }, 1000); });

  root.SPLASH = {
    init: init, stop: stop,
    debug: function () {
      let inside = 0, minY = 1e9, maxY = -1e9;
      for (let n = 0; n < drops.length; n++) {
        const d = drops[n];
        if (d.y < minY) minY = d.y;
        if (d.y > maxY) maxY = d.y;
        if (onDisc(d.x, d.y)) inside++;
      }
      return {
        alive: alive, kind: kind, op: +op.toFixed(2), drops: drops.length, rings: rings.length,
        onDisc: geo.ok, inside: inside, yRange: [+minY.toFixed(0), +maxY.toFixed(0)],
        geo: [+geo.cx.toFixed(0), +(geo.cy - topOff).toFixed(0), +geo.rx.toFixed(0), +geo.ry.toFixed(0)],
        sy0: drops[0] ? +drops[0].sy : -1, hits: hitCount
      };
    }
  };
})(window, document);
