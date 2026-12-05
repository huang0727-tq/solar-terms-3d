/* ============================================================
   weatherfx.js · 详情页「节气天候动画」
   六类天候：晴 / 阴 / 雨 / 雷雨 / 雪 / 雾，canvas 2D 手绘。
   - 每个节气用自己的 WEATHER 数据：类型定形态、降水量定密度、
     气温定色温（冷偏蓝、热偏橙），所以 24 个节气各不相同。
   - 随机种子固定按节气序号，同一个节气每次进来形状一样，不闪。
   - 只在介绍页打开时跑，离开就停；标签页隐藏时自动暂停。
   对外：window.WEATHERFX = { play(i), stop(), resize() }
   ============================================================ */
(function (root, doc) {
  'use strict';

  const TAU = Math.PI * 2;

  /* 六类天候的天空配色：上 → 中 → 下（地平线） */
  const SKY = {
    sun:   ['#0f1a22', '#2a2415', '#5b4520'],
    cloud: ['#0c141b', '#18222a', '#26323b'],
    rain:  ['#091116', '#121d25', '#1b2a31'],
    storm: ['#060a0e', '#0d161c', '#16222a'],
    snow:  ['#0b141c', '#17232d', '#22323d'],
    fog:   ['#101a21', '#24323b', '#3a4852'],
  };

  let cv = null, ctx = null;
  let W = 0, H = 0, dpr = 1, skyGrad = null;

  let type = 'cloud';
  let inten = .6;              /* 0.32 ~ 1，按降水量 */
  let warm = .4;               /* 0 = 冷，1 = 热 */

  let raf = 0, alive = false, last = 0, t = 0;
  let wacc = 0;                 /* 天候动画 30fps：天气本来慢，满帧是浪费 */
  let curIdx = -1;
  let rnd = Math.random;

  let drops = [], flakes = [], clouds = [], fogs = [], motes = [];
  let flash = 0, nextFlash = 3;

  /* 可复现的伪随机：同一节气每次进来形状一致 */
  function seeded(seed) {
    let a = (seed * 2654435761) >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* 降水量字符串（"1–5 mm"）取上限当强度 */
  function intensityOf(w) {
    const nums = String((w && w.rain) || '').match(/\d+/g);
    const hi = nums ? Math.max.apply(null, nums.map(Number)) : 8;
    return Math.max(.32, Math.min(1, hi / 20));
  }

  function fit() {
    if (!cv) return;
    const box = cv.parentNode.getBoundingClientRect();
    W = Math.max(80, Math.round(box.width));
    H = Math.max(56, Math.round(box.height));
  /* 像素比上限 1.5：与 3D 层一致，2 倍全屏 2D 重绘（渐变 + 阴影）在 4K 级像素上太贵 */
    dpr = root.RENDER_DPR ? root.RENDER_DPR(1.2e6, .75) : Math.min(1.5, root.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const s = SKY[type] || SKY.cloud;
    skyGrad = ctx.createLinearGradient(0, 0, W * .18, H);
    skyGrad.addColorStop(0, s[0]);
    skyGrad.addColorStop(.52, s[1]);
    skyGrad.addColorStop(1, s[2]);
  }

  function build() {
    const r = rnd;
    drops = []; flakes = []; clouds = []; fogs = []; motes = [];

    if (type === 'rain' || type === 'storm') {
      const n = Math.round((type === 'storm' ? 210 : 150) * (.6 + inten) * (W < 500 ? .55 : 1));
      for (let i = 0; i < n; i++) {
        drops.push({
          x: r() * (W + 60) - 30,
          y: r() * H,
          len: (type === 'storm' ? 13 : 10) * (.7 + inten * .7) * (.8 + r() * .5),
          v: (type === 'storm' ? 300 : 205) * (.7 + inten * .6) * (.78 + r() * .5)
        });
      }
    }

    if (type === 'snow') {
      const n = Math.round(95 * (.65 + inten) * (W < 500 ? .6 : 1));
      for (let i = 0; i < n; i++) {
        flakes.push({
          x: r() * W, y: r() * H,
          r: 1.1 + r() * 2.2,
          a: .42 + r() * .5,
          v: 15 + r() * 26 * (.6 + inten * .6),
          ph: r() * TAU, sw: .5 + r() * .9, amp: 5 + r() * 12
        });
      }
    }

    /* 云絮：半径只有画布高的 1/6 ~ 1/2，一小团一小团铺满，
       不会像大团那样连成一条横带 */
    if (type === 'cloud' || type === 'storm') {
      const n = type === 'storm' ? 24 : 28;
      for (let i = 0; i < n; i++) {
        clouds.push({
          x: r() * (W + 160) - 80,
          y: H * (-.25 + r() * 1.5),
          r: H * (.16 + r() * .34),
          v: 3 + r() * 8,
          a: (type === 'storm' ? .07 : .06) + r() * .1
        });
      }
      /* 两片很大的淡斑，只负责让灰面明暗不均 */
      for (let i = 0; i < 2; i++) {
        clouds.push({
          x: r() * W, y: H * .3,
          r: H * (1.5 + r() * .8),
          v: 1 + r() * 2,
          a: .03 + r() * .02
        });
      }
    }

    if (type === 'fog') {
      for (let i = 0; i < 26; i++) {
        fogs.push({
          x: r() * (W + 160) - 80,
          y: H * (-.2 + r() * 1.4),
          r: H * (.15 + r() * .32),
          v: 3 + r() * 7, a: .05 + r() * .09, ph: r() * TAU
        });
      }
    }

    if (type === 'sun') {
      for (let i = 0; i < 32; i++) {
        motes.push({
          x: r() * W, y: r() * H,
          r: .7 + r() * 1.3,
          v: 5 + r() * 12, s: (r() - .5) * 9,
          a: .12 + r() * .3, ph: r() * TAU
        });
      }
    }
  }

  function drawSky() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = skyGrad || (SKY[type] || SKY.cloud)[1];
    ctx.fillRect(0, 0, W, H);

    /* 气温色温：热偏橙、冷偏蓝，非常淡，只做氛围 */
    if (warm > .5) {
      ctx.fillStyle = 'rgba(255,168,74,' + ((warm - .5) * .1).toFixed(3) + ')';
    } else {
      ctx.fillStyle = 'rgba(110,168,220,' + ((.5 - warm) * .1).toFixed(3) + ')';
    }
    ctx.fillRect(0, 0, W, H);
  }

  function drawSun(dt) {
    const cx = W * .74, cy = H * .3;
    const R = Math.max(H, W * .17) * 1.1 * (1 + Math.sin(t * .7) * .05);

    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    rg.addColorStop(0, 'rgba(255,232,180,.52)');
    rg.addColorStop(.28, 'rgba(244,196,116,.17)');
    rg.addColorStop(1, 'rgba(244,196,116,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);

    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(8, H * .1), 0, TAU);
    ctx.fillStyle = 'rgba(255,246,214,.9)';
    ctx.fill();

    /* 太阳外围的热浪环：三圈错开、慢慢扩出去再淡掉 */
    for (let k = 0; k < 3; k++) {
      const p = (t * .26 + k / 3) % 1;
      const r = Math.max(10, H * .09) + p * Math.max(W, H) * .46;
      const a = (1 - p) * .09;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.strokeStyle = 'rgba(255,226,168,' + a.toFixed(3) + ')';
      ctx.lineWidth = 1 + (1 - p) * 1.2;
      ctx.stroke();
    }

    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      m.y -= m.v * dt;
      m.x += m.s * dt + Math.sin(t * .8 + m.ph) * .25;
      if (m.y < -4) { m.y = H + 4; m.x = rnd() * W; }
      if (m.x < -4) m.x = W + 4;
      else if (m.x > W + 4) m.x = -4;

      ctx.globalAlpha = m.a * (.55 + .45 * Math.sin(t * 2 + m.ph));
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, TAU);
      ctx.fillStyle = '#ffe9b8';
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /* 云絮贴图：一张柔边圆斑，反复缩放贴出去，比每帧建渐变便宜也柔和 */
  let puff = null;
  function makePuff() {
    const c = doc.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, 'rgba(214,228,242,.95)');
    rg.addColorStop(.42, 'rgba(202,218,234,.6)');
    rg.addColorStop(.75, 'rgba(190,208,226,.2)');
    rg.addColorStop(1, 'rgba(188,206,224,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(32, 32, 32, 0, TAU);
    g.fill();
    puff = c;
  }

  function drawClouds(dt) {
    if (!puff) makePuff();

    /* 阴天：整片灰，只有很弱的上下层次，所以不会出现横条 */
    const dark = type === 'storm';
    const hz = ctx.createLinearGradient(0, 0, 0, H);
    hz.addColorStop(0, dark ? 'rgba(74,92,110,.42)' : 'rgba(142,164,186,.28)');
    hz.addColorStop(.5, dark ? 'rgba(80,98,116,.38)' : 'rgba(150,172,194,.27)');
    hz.addColorStop(1, dark ? 'rgba(66,84,100,.30)' : 'rgba(128,150,172,.22)');
    ctx.fillStyle = hz;
    ctx.fillRect(0, 0, W, H);

    /* 贴着地平线透出一点天光 */
    const lift = ctx.createLinearGradient(0, H * .55, 0, H);
    lift.addColorStop(0, 'rgba(164,186,208,0)');
    lift.addColorStop(1, dark ? 'rgba(120,142,164,.10)' : 'rgba(170,192,214,.12)');
    ctx.fillStyle = lift;
    ctx.fillRect(0, 0, W, H);

    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      c.x += c.v * dt;
      if (c.x - c.r * 1.6 > W) c.x = -c.r * 1.6;

      const a = c.a * (.8 + .2 * Math.sin(t * .5 + i * 1.9));
      const d = c.r * 2;
      ctx.globalAlpha = Math.max(0, a);
      ctx.drawImage(puff, c.x - c.r, c.y - c.r * .8 + Math.sin(t * .3 + i) * 2.5, d, d * .8);
    }
    ctx.globalAlpha = 1;
  }

  function drawRain(dt) {
    ctx.strokeStyle = type === 'storm' ? 'rgba(186,214,240,.6)' : 'rgba(176,206,234,.52)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      d.y += d.v * dt;
      d.x += d.v * .15 * dt;
      if (d.y - d.len > H) {
        d.y = -d.len;
        d.x = rnd() * (W + 60) - 30;
      }
      if (d.x > W + 30) d.x -= W + 60;
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - d.len * .15, d.y - d.len);
    }
    ctx.stroke();
  }

  /* 雪花贴图：径向渐变、边缘化开，看着是软雪不是星点 */
  let snowSprite = null;
  function makeSnowSprite() {
    const c = doc.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    rg.addColorStop(0, 'rgba(255,255,255,.98)');
    rg.addColorStop(.36, 'rgba(242,249,255,.8)');
    rg.addColorStop(.7, 'rgba(226,240,252,.28)');
    rg.addColorStop(1, 'rgba(220,236,250,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(16, 16, 16, 0, TAU);
    g.fill();
    snowSprite = c;
  }

  function drawSnow(dt) {
    if (!snowSprite) makeSnowSprite();
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += f.v * dt;
      f.ph += dt * f.sw;
      if (f.y > H + f.r * 2) { f.y = -f.r * 2; f.x = rnd() * W; }

      /* 一边落一边被风带着斜飘 */
      let sx = f.x + Math.sin(f.ph) * f.amp + f.y * .06;
      if (sx > W + 6) sx -= W + 12;
      else if (sx < -6) sx += W + 12;

      const d = f.r * 4.4;
      ctx.globalAlpha = f.a;
      ctx.drawImage(snowSprite, sx - d * .5, f.y - d * .5, d, d);
    }
    ctx.globalAlpha = 1;
  }
  function drawFog(dt) {
    if (!puff) makePuff();

    /* 雾天：整片发白的灰，脚下最厚 */
    const hz = ctx.createLinearGradient(0, 0, 0, H);
    hz.addColorStop(0, 'rgba(196,212,226,.20)');
    hz.addColorStop(.5, 'rgba(206,220,232,.26)');
    hz.addColorStop(1, 'rgba(214,228,238,.34)');
    ctx.fillStyle = hz;
    ctx.fillRect(0, 0, W, H);

    for (let i = 0; i < fogs.length; i++) {
      const f = fogs[i];
      f.x += f.v * dt;
      if (f.x - f.r * 1.6 > W) f.x = -f.r * 1.6;

      const a = f.a * (.74 + .26 * Math.sin(t * .4 + f.ph));
      const d = f.r * 2;
      ctx.globalAlpha = Math.max(0, a);
      ctx.drawImage(puff, f.x - f.r, f.y - f.r * .85 + Math.sin(t * .42 + f.ph) * 7, d, d * .85);
    }
    ctx.globalAlpha = 1;
  }

  function drawFlash(dt) {
    nextFlash -= dt;
    if (flash <= 0 && nextFlash <= 0) {
      flash = 1;
      nextFlash = 2.2 + Math.random() * 3.4;
    }
    if (flash <= 0) return;

    flash = Math.max(0, flash - dt * 2.1);
    /* 用正弦做两次明灭，再整体衰减 */
    const a = Math.abs(Math.sin(flash * Math.PI * 2.2)) * flash * .62;
    if (a < .008) return;
    ctx.fillStyle = 'rgba(222,236,255,' + a.toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
  }

  function draw(dt) {
    drawSky();

    switch (type) {
      case 'sun':
        drawSun(dt);
        break;
      case 'cloud':
        drawClouds(dt);
        break;
      case 'rain':
        drawRain(dt);
        break;
      case 'storm':
        drawClouds(dt);
        drawRain(dt);
        drawFlash(dt);
        break;
      case 'snow':
        drawSnow(dt);
        break;
      case 'fog':
        drawFog(dt);
        break;
      default:
        drawClouds(dt);
    }
  }

  function frame(now) {
    if (!alive) return;
    raf = requestAnimationFrame(frame);

    let dt = (now - last) / 1000;
    last = now;
    /* 天气画布本身就在详情页里，详情页打开正是要画的时候，
       不能跟着盘面一起暂停，否则详情页天气区会一片空 */
    if (!isFinite(dt) || dt < 0) dt = .016;
    if (dt > .05) dt = .05;
    t += dt;

    /* 攒够半帧才画一次；dt 也按攒的时间给，动画速度不变 */
    wacc += dt;
    if (wacc < 0.031) return;
    const step = wacc;
    wacc = 0;
    if (W && H) draw(step);
  }

  function init() {
    if (cv) return true;
    cv = doc.getElementById('wxCanvas');
    if (!cv) return false;
    ctx = cv.getContext('2d');
    return !!ctx;
  }

  /* 进入第 i 个节气的介绍页 */
  function play(i) {
    if (!init()) return;
    if (i === curIdx && alive) return;      /* 同一个节气不重来，避免闪一下 */

    curIdx = i;
    const w = (root.WEATHER && root.WEATHER[i]) || {};
    type = w.type || 'cloud';
    inten = intensityOf(w);
    const mid = ((typeof w.lo === 'number' ? w.lo : 12) + (typeof w.hi === 'number' ? w.hi : 22)) / 2;
    warm = Math.max(0, Math.min(1, (mid - 4) / 24));
    rnd = seeded((i + 1) * 7919);

    fit();
    build();
    flash = 0;
    nextFlash = 1.6 + (i % 3) * .7;
    t = 0;

    if (!alive) {
      alive = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }

  function stop() {
    alive = false;
    curIdx = -1;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (ctx && W && H) ctx.clearRect(0, 0, W, H);
  }

  function resize() {
    if (!alive) return;
    fit();
    build();
  }

  (root.ON_RESIZE || function (f) { root.addEventListener('resize', f); })(resize);
  doc.addEventListener('visibilitychange', () => {
    if (!alive) return;
    if (doc.hidden) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    } else {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  });

  root.WEATHERFX = { play: play, stop: stop, resize: resize };
})(window, document);
