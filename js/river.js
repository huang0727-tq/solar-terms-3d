/* ============================================================
   river.js · 时光长河（横向）
   一条横着的水从左边流过来，到八卦盘这里绕盘一圈，再从右边继续往前。

   画法：
   1) 河面是一条横带，上沿是长波，水位在盘心之上；
   2) 盘面内部用 destination-out 挖掉，河到盘上就被盘完全压住，
      只有盘的左右两侧能看见水 —— 盘是压在河上面的；
   3) 绕盘：盘外一圈随水流淌的环带，只从左右两侧亮起、到上下自然淡掉；
   4) 上沿、下沿、左右都做柔化，不会出现刀切边。

   会跟着外界变的东西：
   · 当前节气   → 读 window.CURRENT_TERM()，河的主色调不同
   · 悬停节气   → 读 window.HOVER_TERM()，盘外对应方位亮起一道
   · 真实时钟   → 白天亮、夜里压暗（跟页面的实时天气同一套时间基准）
   · 鼠标划过   → 水面上溅起涟漪；贴着盘边走过，水汽会聚一下

   - 只在桌面跑（>720px，且不是窄触屏），移动端零成本
   - 盘的位置和投影每帧问 window.DIAL_SCREEN()，缩放/转视角都跟得上
   对外：window.RIVER = { init, stop, refresh }
   ============================================================ */
(function (root, doc) {
  'use strict';

  const TAU = Math.PI * 2;
  const MQ = root.matchMedia ? root.matchMedia('(min-width:721px)') : null;

  let cv = null, ctx = null;
  let W = 0, H = 0, dpr = 1, topOff = 0;

  let raf = 0, alive = false, last = 0, t = 0;
  let acc = 0;                        /* 河 30fps：攒够半帧才画 */
  let phase = 0;                      /* 光谱相位 0..1 */
  let phaseBias = 0;                  /* 当前节气给主色调的偏移 */
  let cleared = false;                /* 进详情页后是否已经清过屏 */
  let tintTick = 0, ambTick = 0;

  /* 盘面投影（视口坐标） */
  const geo = { cx: 0, cy: 0, rx: 300, ry: 220, bandTop: 0, ok: false };

  let lines = [], sparks = [], ripples = [];
  let puff = null;                    /* 光点贴图 */
  let tint = { r: 223, g: 180, b: 110 };

  const TH = 262;                     /* 河带厚度 */

  /* 环境 */
  let ambK = 1;                       /* 明暗：白天 1，深夜 0.66 */
  let ambCool = 0;                    /* 夜色偏冷 0..1 */

  /* 悬停节气的方位光 */
  let hoverIdx = -1, hovLvl = 0, hovAng = 0, hovHas = false;

  /* 鼠标 */
  const mouse = { x: -999, y: -999, lx: -999, ly: -999, on: false };

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;

  /* 河的颜色只在「青 → 蓝 → 紫 → 品 → 金」之间流转，不进草绿区 */
  const HUES = [186, 202, 220, 244, 268, 292, 314, 336, 356, 28];
  function spectrumAt(u) {
    const x = u - Math.floor(u);
    const n = HUES.length;
    const f = x * n;
    const i = Math.floor(f) % n;
    const a = HUES[i], b = HUES[(i + 1) % n];
    let d = b - a;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return (a + d * (f - Math.floor(f)) + 360) % 360;
  }

  /* 两色之间按最短方向插值 */
  function mixHue(a, b, k) {
    let d = b - a;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return (a + d * k + 360) % 360;
  }

  /* 眼下这一刻该是什么色：节气偏移 + 夜色偏冷 */
  function hueOf(u) {
    const h = spectrumAt(u + phaseBias);
    return ambCool > 0.01 ? mixHue(h, 210, 0.24 * ambCool) : h;
  }

  /* ---------------- 尺寸与几何 ---------------- */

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
    if (!d || !isFinite(d.r) || d.r < 60) return;      /* 盘面还没建好 */
    geo.cx = d.x;
    geo.cy = d.y;
    /* 盘面投影是椭圆，横竖两个半径由 app 实时给出：
       上下转视角时椭圆会变扁，所以不能写死比例 */
    geo.rx = Math.max(30, d.rx || d.r * 1.31);
    geo.ry = Math.max(24, d.ry || d.r * 0.95);
    /* 河面上沿抬到盘心之上：整条河都被盘压在后面，只在盘左右两侧露出来 */
    geo.bandTop = d.y - geo.ry * 0.52;
    geo.ok = true;
  }

  function readTint() {
    const raw = getComputedStyle(doc.documentElement).getPropertyValue('--tint').trim();
    const m = raw.match(/(\d+)[^\d]+(\d+)[^\d]+(\d+)/);
    if (m) tint = { r: +m[1], g: +m[2], b: +m[3] };
  }

  /* 现在是哪个节气（决定河的主色） */
  function readTerm() {
    if (typeof root.CURRENT_TERM !== 'function') return;
    const i = root.CURRENT_TERM();
    if (isFinite(i)) phaseBias = (i % 24) / 24;
  }

  /* 真实时钟决定明暗：12 点最亮，午夜最暗 */
  function readAmbient() {
    const d = new Date();
    const h = d.getHours() + d.getMinutes() / 60;
    const day = Math.cos((h - 12) / 12 * Math.PI) * 0.5 + 0.5;
    ambK = 0.84 + 0.16 * day;
    ambCool = 1 - day;
  }

  /* 鼠标指着哪个节气 → 那个方位在盘外亮一道 */
  function readHover() {
    hoverIdx = (typeof root.HOVER_TERM === 'function') ? root.HOVER_TERM() : -1;
    hovHas = false;
    if (hoverIdx < 0 || !geo.ok) return;
    if (typeof root.TERM_POINT !== 'function') return;
    const p = root.TERM_POINT(hoverIdx);
    if (!p || !isFinite(p.x)) return;
    const dx = p.x - geo.cx;
    const dy = (p.y - topOff) - (geo.cy - topOff);
    /* 椭圆要用参数角，直接 atan2 会和盘上的位置对不上 */
    hovAng = Math.atan2(dy / geo.ry, dx / geo.rx);
    hovHas = true;
  }

  /* ---------------- 粒子 ---------------- */

  function build() {
    lines = [];
    for (let i = 0; i < 26; i++) {
      lines.push({
        off: rand(.01, .96),
        dash: rand(.55, 1.6),
        speed: rand(14, 54) * (i % 3 === 0 ? -1 : 1),
        w: rand(.7, 1.4),
        a: rand(.16, .52),
        p: rand(0, 1),
        wob: rand(.4, 1.7),
        ph: rand(0, TAU)
      });
    }
    sparks = [];
    for (let i = 0; i < 34; i++) {
      sparks.push({
        x: rand(0, W),
        off: rand(.02, .92),
        r: rand(1.6, 5.2),
        v: rand(-22, 22),
        ph: rand(0, TAU),
        a: rand(.30, .85)
      });
    }
  }

  function makePuff() {
    const c = doc.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    rg.addColorStop(0, 'rgba(255,255,255,1)');
    rg.addColorStop(.35, 'rgba(236,246,255,.72)');
    rg.addColorStop(1, 'rgba(214,236,255,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(16, 16, 16, 0, TAU);
    g.fill();
    puff = c;
  }

  /* ---------------- 河的形状 ---------------- */

  /* 河面上沿：三条长波叠出来的起伏（视口坐标） */
  function waveY(x, k) {
    return geo.bandTop
      + Math.sin(x * 0.0031 + t * 0.42 + k * 0.9) * 13
      + Math.sin(x * 0.0092 - t * 0.28 + k * 1.7) * 5.5
      + Math.sin(x * 0.0016 + t * 0.15 + k * 0.4) * 9;
  }

  /* 这个点是不是落在「露在外面的水面」上（盘后面那段不算） */
  function onWater(x, y) {
    if (!geo.ok) return false;
    const ty = waveY(x, 0) - topOff;
    if (y < ty - 10 || y > ty + TH * 0.94) return false;
    const nx = (x - geo.cx) / geo.rx;
    const ny = (y - (geo.cy - topOff)) / geo.ry;
    return nx * nx + ny * ny > 1.04;          /* 盘所在的那块不感应 */
  }

  /* ---------------- 涟漪 ---------------- */

  function addRipple(x, y, s) {
    if (ripples.length > 12) ripples.shift();
    ripples.push({ x: x, y: y, r: 2, life: 1, v: rand(52, 82), s: s || 1 });
  }

  function stepRipples(dt) {
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.r += rp.v * dt;
      rp.life -= dt * 1.18;
      if (rp.life <= 0) ripples.splice(i, 1);
    }
  }

  function paintRipples() {
    if (!ripples.length) return;
    for (let i = 0; i < ripples.length; i++) {
      const rp = ripples[i];
      const a = rp.life * rp.life * 0.34 * rp.s * ambK;
      if (a < 0.01) continue;
      ctx.globalAlpha = clamp01(a);
      ctx.strokeStyle = 'hsla(' + hueOf(phase + 0.2).toFixed(0) + ',100%,88%,1)';
      ctx.lineWidth = 0.5 + rp.life * 1.05;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.44, 0, 0, TAU);
      ctx.stroke();
      /* 里圈再淡一圈，看着像水纹不是画圈 */
      ctx.globalAlpha = clamp01(a * 0.40);
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rp.r * 0.56, rp.r * 0.246, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /* ---------------- 盘边的水汽 ---------------- */

  function paintVapor() {
    if (!mouse.on || !geo.ok) return;
    const mx = mouse.x;
    const my = mouse.y - topOff;
    const ty = waveY(mx, 0) - topOff;
    if (my < ty - 90 || my > ty + TH) return;

    const nx = (mx - geo.cx) / geo.rx;
    const d = Math.abs(nx);
    if (d < 0.90 || d > 1.42) return;
    const k = 1 - (d - 0.90) / 0.52;
    if (k <= 0) return;

    const rr = 54 + 26 * k;
    const g = ctx.createRadialGradient(mx, my, 0, mx, my, rr);
    const h = hueOf(phase + 0.4).toFixed(0);
    g.addColorStop(0, 'hsla(' + h + ',100%,92%,' + (0.30 * k * ambK).toFixed(3) + ')');
    g.addColorStop(.5, 'hsla(' + h + ',100%,84%,' + (0.11 * k * ambK).toFixed(3) + ')');
    g.addColorStop(1, 'hsla(' + h + ',100%,80%,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(mx, my, rr, 0, TAU);
    ctx.fill();
  }

  /* ---------------- 绘制 ---------------- */

  function draw(dt) {
    ctx.clearRect(0, 0, W, H);
    if (!geo.ok) return;

    const bandTopC = geo.bandTop - topOff;
    if (bandTopC > H) return;
    const BOT = H + topOff;

    /* ---- 1. 河面 ---- */
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-12, waveY(-12, 0) - topOff);
    for (let x = 12; x <= W + 12; x += 12) ctx.lineTo(x, waveY(x, 0) - topOff);
    ctx.lineTo(W + 12, waveY(W + 12, 0) - topOff + TH);
    ctx.lineTo(-12, waveY(-12, 0) - topOff + TH);
    ctx.closePath();
    ctx.clip();

    const hg = ctx.createLinearGradient(0, 0, W, 0);
    for (let i = 0; i <= 6; i++) {
      const p = i / 6;
      const h = hueOf(p * 0.95);
      const bell = Math.pow(Math.sin(p * Math.PI), .75);
      hg.addColorStop(p, 'hsla(' + h.toFixed(0) + ',94%,62%,' + ((0.058 * bell + 0.008) * ambK).toFixed(3) + ')');
    }
    ctx.fillStyle = hg;
    ctx.fillRect(0, 0, W, H);

    /* 河心那道亮水线 */
    const core = ctx.createLinearGradient(0, bandTopC - 24, 0, bandTopC + 92);
    core.addColorStop(0, 'rgba(232,246,255,0)');
    core.addColorStop(.26, 'rgba(238,250,255,' + (0.075 * ambK).toFixed(3) + ')');
    core.addColorStop(.55, 'rgba(214,238,255,.03)');
    core.addColorStop(1, 'rgba(214,238,255,0)');
    ctx.fillStyle = core;
    ctx.fillRect(0, bandTopC - 24, W, 118);

    /* 季节色的薄雾 */
    const tg = ctx.createLinearGradient(0, 0, W, 0);
    tg.addColorStop(0, 'rgba(' + tint.r + ',' + tint.g + ',' + tint.b + ',0)');
    tg.addColorStop(.5, 'rgba(' + tint.r + ',' + tint.g + ',' + tint.b + ',' + (0.030 * ambK).toFixed(3) + ')');
    tg.addColorStop(1, 'rgba(' + tint.r + ',' + tint.g + ',' + tint.b + ',0)');
    ctx.fillStyle = tg;
    ctx.fillRect(0, 0, W, H);

    /* ---- 2. 流光：虚线沿着波面往前跑 ---- */
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < lines.length; i++) {
      const L = lines[i];
      const h = hueOf(L.p);

      ctx.beginPath();
      for (let x = -16; x <= W + 16; x += 16) {
        const ty = waveY(x, L.wob);
        const avail = Math.min(TH * 0.88, BOT - ty);
        const y = ty - topOff + L.off * avail
          + Math.sin(x * 0.009 + t * 0.6 + L.ph) * 3.4;
        if (x === -16) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.setLineDash([26 * L.dash, 58 * L.dash]);
      ctx.lineDashOffset = -t * L.speed;
      ctx.strokeStyle = 'hsla(' + h.toFixed(0) + ',100%,72%,' + (L.a * ambK).toFixed(3) + ')';
      ctx.lineWidth = L.w;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    /* ---- 3. 水面反光点 ---- */
    if (!puff) makePuff();
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      s.x += s.v * dt;
      if (s.x < -12) s.x = W + 12;
      else if (s.x > W + 12) s.x = -12;

      const ty = waveY(s.x, .6);
      const avail = Math.min(TH * 0.90, BOT - ty);
      const y = ty - topOff + s.off * avail
        + Math.sin(t * 0.9 + s.ph) * 3.5;
      const tw = 0.55 + 0.45 * Math.sin(t * 1.8 + s.ph);
      ctx.globalAlpha = clamp01(s.a * tw * ambK);
      ctx.drawImage(puff, s.x - s.r, y - s.r, s.r * 2, s.r * 2);
    }
    ctx.globalAlpha = 1;

    /* ---- 4. 鼠标划过溅的涟漪 + 贴着盘边的水汽 ---- */
    paintRipples();
    paintVapor();

    ctx.globalCompositeOperation = 'source-over';

    /* ---- 5. 上沿：沿波浪往下柔化，边界保持真波浪 ---- */
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';

    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(-24, -8);
    ctx.lineTo(W + 24, -8);
    for (let x = W + 24; x >= -24; x -= 14) ctx.lineTo(x, waveY(x, 0) - topOff);
    ctx.closePath();
    ctx.fill();

    const GROW = [-11, -23, -36];
    const ALPHA = [.62, .52, .46];
    for (let k = 0; k < 3; k++) {
      ctx.globalAlpha = ALPHA[k];
      ctx.beginPath();
      ctx.moveTo(-24, -8);
      ctx.lineTo(W + 24, -8);
      for (let x = W + 24; x >= -24; x -= 14) ctx.lineTo(x, waveY(x, 0) - topOff + GROW[k]);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    /* 下沿：慢慢散掉，河只留一条 */
    const tail = ctx.createLinearGradient(0, bandTopC + TH * 0.40, 0, bandTopC + TH);
    tail.addColorStop(0, 'rgba(0,0,0,0)');
    tail.addColorStop(.60, 'rgba(0,0,0,.62)');
    tail.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = tail;
    ctx.fillRect(0, Math.max(0, bandTopC + TH * 0.40), W, H);

    /* ---- 6. 盘面挖空：河到盘上就被盘完全压住 ---- */
    ctx.save();
    ctx.translate(geo.cx, geo.cy - topOff);
    ctx.scale(1, geo.ry / geo.rx);
    const hole = ctx.createRadialGradient(0, 0, geo.rx * 0.965, 0, 0, geo.rx * 1.03);
    hole.addColorStop(0, 'rgba(0,0,0,1)');
    hole.addColorStop(.60, 'rgba(0,0,0,.92)');
    hole.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = hole;
    ctx.beginPath();
    ctx.arc(0, 0, geo.rx * 1.03, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();

    /* ---- 7. 绕盘：水到盘这里绕一圈，再从另一边接着往前 ---- */
    drawWrap();

    /* ---- 8. 水线：沿波面勾一道，边界才立得住 ---- */
    ctx.globalCompositeOperation = 'lighter';
    const wl = ctx.createLinearGradient(0, 0, W, 0);
    for (let i = 0; i <= 6; i++) {
      const pp = i / 6;
      const a = ((0.26 * Math.pow(Math.sin(pp * Math.PI), .55) + 0.04) * ambK).toFixed(3);
      wl.addColorStop(pp, 'hsla(' + hueOf(pp * 0.95).toFixed(0) + ',100%,82%,' + a + ')');
    }
    ctx.beginPath();
    for (let x = -16; x <= W + 16; x += 12) {
      const y = waveY(x, 0) - topOff + 5;
      if (x === -16) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = wl;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    ctx.globalCompositeOperation = 'source-over';

    /* 水线是在挖空之后画的，这里再挖一次，压在盘上的那段一律不显示 */
    holeDialOut();
  }

  /* 把盘所在的那块彻底挖掉：盘上没有河，一条线也不留 */
  function holeDialOut() {
    if (!geo.ok) return;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.translate(geo.cx, geo.cy - topOff);
    ctx.scale(1, geo.ry / geo.rx);
    const g = ctx.createRadialGradient(0, 0, geo.rx * 0.965, 0, 0, geo.rx * 1.03);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(.60, 'rgba(0,0,0,.92)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, geo.rx * 1.03, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  /* 环绕盘的水带：水到盘这里绕一圈再从另一边继续。
     只在盘的左右两侧成形，到正上／正下方自然淡掉 ——
     既不会糊成一整圈压住标题的光罩，也不会压在盘上。 */
  function drawWrap() {
    if (!geo.ok) return;
    const cy = geo.cy - topOff;
    const cx = geo.cx;
    const RX = geo.rx, RY = geo.ry;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    /* 半圈弧 + 横向渐变：越靠盘的正左右越亮，越靠上下越淡 */
    function half(rr, w, a, hsl, dash, off) {
      for (let s = 0; s < 2; s++) {
        const dir = s ? -1 : 1;
        const g = ctx.createLinearGradient(cx, 0, cx + dir * RX * rr, 0);
        const rgb = hsl;
        g.addColorStop(0, rgb + "0)");
        g.addColorStop(.45, rgb + (a * 0.18).toFixed(3) + ")");
        g.addColorStop(.82, rgb + (a * 0.78).toFixed(3) + ")");
        g.addColorStop(1, rgb + a.toFixed(3) + ")");
        ctx.beginPath();
        if (s) ctx.ellipse(cx, cy, RX * rr, RY * rr, 0, Math.PI / 2, Math.PI * 1.5);
        else ctx.ellipse(cx, cy, RX * rr, RY * rr, 0, -Math.PI / 2, Math.PI / 2);
        if (dash) { ctx.setLineDash(dash); ctx.lineDashOffset = off; }
        ctx.strokeStyle = g;
        ctx.lineWidth = w;
        ctx.stroke();
        if (dash) ctx.setLineDash([]);
      }
    }

    /* 环带的底：三层柔光，紧贴盘外但留一线黑底 */
    const band = [
      { rr: 1.055, w: 13, a: 0.120, ph: 0.08 },
      { rr: 1.088, w: 9.5, a: 0.088, ph: 0.19 },
      { rr: 1.122, w: 6.5, a: 0.058, ph: 0.31 }
    ];
    for (let k = 0; k < band.length; k++) {
      const L = band[k];
      const hsl = "hsla(" + hueOf(phase + L.ph).toFixed(0) + ",100%,74%,";
      half(L.rr, L.w, L.a * ambK, hsl, null, 0);
    }

    /* 环里跑的水流：两道反向，一快一慢 */
    for (let k = 0; k < 2; k++) {
      const rr = 1.070 + k * 0.034;
      const hsl = "hsla(" + hueOf(phase + 0.32 + k * 0.26).toFixed(0) + ",100%,80%,";
      half(rr, 2.2 - k * 0.6, (0.50 - k * 0.15) * ambK, hsl,
        [24 + k * 22, 52 + k * 34], (k ? 1 : -1) * t * 48);
    }

    /* 鼠标指到哪个节气，盘外那个方位就亮起一道，像刻度往外淌出去 */
    if (hovHas && hovLvl > 0.01) {
      const h1 = hueOf(phase + 0.55).toFixed(0);
      for (let k = 0; k < 2; k++) {
        const rr = 1.035 + k * 0.030;
        const span = 0.16 + k * 0.05;
        const g = ctx.createRadialGradient(cx, cy, RX * 0.98, cx, cy, RX * (rr + 0.06));
        g.addColorStop(0, 'hsla(' + h1 + ',100%,88%,0)');
        g.addColorStop(.45, 'hsla(' + h1 + ',100%,88%,' + (0.34 * hovLvl * (1 - k * 0.45) * ambK).toFixed(3) + ')');
        g.addColorStop(1, 'hsla(' + h1 + ',100%,84%,0)');
        ctx.beginPath();
        ctx.ellipse(cx, cy, RX * rr, RY * rr, 0, hovAng - span, hovAng + span);
        ctx.strokeStyle = g;
        ctx.lineWidth = 11 - k * 4;
        ctx.stroke();
      }
      /* 方位上再点一颗亮点，视线先落过去 */
      const px = cx + Math.cos(hovAng) * RX * 1.06;
      const py = cy + Math.sin(hovAng) * RY * 1.06;
      const gr = 20 + 11 * hovLvl;
      const rg = ctx.createRadialGradient(px, py, 0, px, py, gr);
      rg.addColorStop(0, 'hsla(' + h1 + ',100%,94%,' + (0.42 * hovLvl * ambK).toFixed(3) + ')');
      rg.addColorStop(1, 'hsla(' + h1 + ',100%,90%,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(px, py, gr, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  }

  /* ---------------- 循环 ---------------- */

  function frame(now) {
    if (!alive) return;
    raf = requestAnimationFrame(frame);

    let dt = (now - last) / 1000;
    last = now;
    if (!isFinite(dt) || dt < 0) dt = .016;
    if (dt > .05) dt = .05;
    t += dt;
    phase = (t * 0.048) % 1;

    /* 悬停的亮度平滑过渡，指上去是渐亮、移开是渐暗 */
    const want = (hovHas && hoverIdx >= 0) ? 1 : 0;
    hovLvl += (want - hovLvl) * Math.min(1, dt * 7);
    if (hovLvl < 0.002) hovLvl = 0;

    if (doc.hidden) return;

    if (doc.body.classList.contains('detail-open')) {
      if (!cleared) { ctx.clearRect(0, 0, W, H); cleared = true; }
      return;
    }
    cleared = false;

    if (!W || !H) return;

    acc += dt;
    if (acc < 0.031) return;
    const step = acc;
    acc = 0;

    readGeo();
    if ((tintTick = (tintTick + 1) % 120) === 0) readTint();
    if ((ambTick = (ambTick + 1) % 60) === 0) readAmbient();
    if (tintTick % 6 === 0) readTerm();
    readHover();

    stepRipples(step);
    draw(step);
  }

  /* ---------------- 生命周期 ---------------- */

  function init() {
    if (alive) return true;
    if (MQ && !MQ.matches) return false;               /* 窄屏不跑 */
    if (root.matchMedia && root.matchMedia('(pointer:coarse)').matches && root.innerWidth < 1000) return false;
    if (!cv) {
      cv = doc.getElementById('riverCanvas');
      if (!cv) return false;
      ctx = cv.getContext('2d');
      if (!ctx) return false;
    }
    fit();
    readGeo();
    readTint();
    readAmbient();
    readTerm();
    build();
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

  function refresh() {
    if (!alive) { init(); return; }
    fit();
    readGeo();
    readTint();
    readAmbient();
    readTerm();
    build();
  }

  /* ---------------- 鼠标 ---------------- */

  root.addEventListener('pointermove', function (ev) {
    mouse.x = ev.clientX;
    mouse.y = ev.clientY;
    mouse.on = true;
    if (!alive || !geo.ok) return;
    const x = ev.clientX;
    const y = ev.clientY - topOff;
    if (!onWater(x, y)) return;
    if (Math.hypot(x - mouse.lx, y - mouse.ly) < 34) return;   /* 慢速移动不铺满水面 */
    mouse.lx = x;
    mouse.ly = y;
    addRipple(x, y, 1);
  }, { passive: true });

  root.addEventListener('pointerdown', function (ev) {
    if (!alive || !geo.ok) return;
    const x = ev.clientX;
    const y = ev.clientY - topOff;
    if (!onWater(x, y)) return;
    addRipple(x, y, 1.5);                                      /* 点一下水，溅得大些 */
  }, { passive: true });

  doc.addEventListener('pointerleave', function () {
    mouse.on = false;
  });

  (root.ON_RESIZE || function (f) { root.addEventListener('resize', f); })(function () {
    if (!alive) { init(); return; }
    refresh();
  });

  if (MQ && MQ.addEventListener) {
    MQ.addEventListener('change', function (e) {
      if (e.matches) init();
      else stop();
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

  root.addEventListener('load', function () {
    setTimeout(function () { if (!alive) init(); }, 900);
  });

  root.RIVER = {
    init: init, stop: stop, refresh: refresh,
    /* 给自检和调参用：一眼看到河此刻的状态 */
    debug: function () {
      return {
        alive: alive, ripples: ripples.length, hovLvl: +hovLvl.toFixed(3),
        hoverIdx: hoverIdx, hovHas: hovHas, ambK: +ambK.toFixed(3),
        ambCool: +ambCool.toFixed(3), phaseBias: +phaseBias.toFixed(3),
        term: (typeof root.CURRENT_TERM === 'function') ? root.CURRENT_TERM() : null
      };
    }
  };
})(window, document);
