/* ============================================================
   节气吸收动效
   序列：字在点击处长出 → 飞向太极上方悬停 → 被吸收 → 迸发光波 → 回调开详情
   对外只有一个接口：
     window.ABSORB.play({ name, pinyin, from:[x,y], onDone })
   from 省略时从盘心上方起，用于没有点击坐标的入口（如工作台「详情」）。

   性能约定：所有动画只改 transform 与 opacity，交给合成器跑；
   不做 filter 动画、不做 width 动画，避免逐帧重绘文字。
   ============================================================ */
(function (root, doc) {
  'use strict';

  /* 时间轴（毫秒，绝对时间，一条 keyframes 串完） */
  const T_APPEAR = 120;   /* 在点击处由虚到实长出 */
  const T_HOLD   = 320;   /* 静止悬停，只有细环在转 */
  const T_ABSORB = 340;   /* 加速吸入太极 */

  const SPARK_N = 12;

  let layer = null;
  let anims = [];
  let timers = [];
  let busy = false;

  const rnd = (a, b) => a + Math.random() * (b - a);

  function ensureLayer() {
    if (layer) return layer;
    layer = doc.createElement('div');
    layer.className = 'ab-layer';
    layer.setAttribute('hidden', '');
    doc.body.appendChild(layer);
    return layer;
  }

  function prefersReduced() {
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* 盘心屏幕坐标与视半径，由 app.js 用 three 投影后提供 */
  function disk() {
    const f = root.DIAL_SCREEN;
    if (typeof f === 'function') {
      try {
        const p = f();
        if (p && isFinite(p.x) && isFinite(p.y) && isFinite(p.r) && p.r > 24) return p;
      } catch (e) { /* 场景没就绪就退回经验值 */ }
    }
    const w = root.innerWidth, h = root.innerHeight;
    return { x: w / 2, y: h * 0.47, r: Math.min(w, h) * 0.30 };
  }

  function el(cls, parent) {
    const d = doc.createElement('div');
    d.className = cls;
    (parent || layer).appendChild(d);
    return d;
  }

  function place(node, x, y) {
    node.style.left = x.toFixed(1) + 'px';
    node.style.top = y.toFixed(1) + 'px';
  }

  /* 坐标取整：落在整像素上，中文不会因为亚像素定位发虚 */
  const tfGlyph = (x, y, s) =>
    'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0) translate(-50%,-50%) scale(' + s.toFixed(3) + ')';

  const tfCenter = (s, rot) =>
    'translate(-50%,-50%) scale(' + s.toFixed(3) + ')' + (rot ? ' rotate(' + rot.toFixed(1) + 'deg)' : '');

  function run(node, frames, opts) {
    anims.push(node.animate(frames, Object.assign({ fill: 'both' }, opts)));
  }

  function after(ms, fn) {
    timers.push(setTimeout(fn, ms));
  }

  function cleanup() {
    anims.forEach(a => { try { a.cancel(); } catch (e) {} });
    anims = [];
    timers.forEach(t => clearTimeout(t));
    timers = [];
    if (layer) {
      layer.innerHTML = '';
      layer.setAttribute('hidden', '');
    }
    busy = false;
  }

  /* ---------------- 主流程 ---------------- */
  function play(opt) {
    opt = opt || {};
    const done = typeof opt.onDone === 'function' ? opt.onDone : function () {};

    if (busy) { done(); return; }
    if (prefersReduced() || !doc.body) { done(); return; }

    const host = disk();
    const cx = host.x, cy = host.y, R = host.r;

    /* 悬停位：太极正上方，落在卦象环以内的空白处 */
    const hover = { x: cx, y: cy - R * 0.46 };

    /* 起点就是点击处；没有坐标时从盘心上方起 */
    const start = (opt.from && isFinite(opt.from[0]) && isFinite(opt.from[1]))
      ? { x: opt.from[0], y: opt.from[1] }
      : { x: cx, y: cy - R * 0.86 };

    /* 飞行时长跟着距离走：近处不拖沓，远处也不飞得太急 */
    const flyDist = Math.hypot(hover.x - start.x, hover.y - start.y);
    const T_FLY = Math.round(Math.min(560, Math.max(300, flyDist * 1.55)));
    const HOLD_END = T_APPEAR + T_FLY + T_HOLD;
    const T_END = HOLD_END + T_ABSORB;
    const T_WAVE = HOLD_END + 40;
    const HALO_DELAY = T_APPEAR + T_FLY - 150;
    const HALO_DUR = T_HOLD + T_ABSORB + 160;

    busy = true;
    ensureLayer();
    layer.removeAttribute('hidden');

    /* ---------- 1. 字牌 ---------- */
    const glyph = el('ab-glyph');
    const nm = doc.createElement('span');
    nm.className = 'ab-nm';
    nm.textContent = opt.name || '';
    glyph.appendChild(nm);
    if (opt.pinyin) {
      const py = doc.createElement('span');
      py.className = 'ab-en';
      py.textContent = String(opt.pinyin).toUpperCase();
      glyph.appendChild(py);
    }
    const bar = el('ab-bar', glyph);

    const gw = glyph.offsetWidth || 128;
    const gh = glyph.offsetHeight || 64;

    const fAppear = T_APPEAR / T_END;
    const fFly    = (T_APPEAR + T_FLY) / T_END;
    const fHold   = HOLD_END / T_END;

    /* 底部细金线：用 scaleX 拉伸，避免 width 触发布局 */
    run(bar, [
      { transform: 'translateX(-50%) scaleX(0)', opacity: 0, easing: 'cubic-bezier(.2,.9,.3,1)' },
      { transform: 'translateX(-50%) scaleX(.55)', opacity: .85, offset: .30, easing: 'ease-out' },
      { transform: 'translateX(-50%) scaleX(.88)', opacity: .55, offset: .62, easing: 'ease-in' },
      { transform: 'translateX(-50%) scaleX(1)', opacity: 0 }
    ], { duration: T_END - 80, delay: 40 });

    /* 关键：只动 transform / opacity；缓动首尾速度衔接，避免「急停再飘」 */
    run(glyph, [
      { transform: tfGlyph(start.x, start.y, 0.70), opacity: 0, easing: 'cubic-bezier(.2,.8,.3,1)' },
      { transform: tfGlyph(start.x, start.y, 1), opacity: 1, offset: fAppear, easing: 'cubic-bezier(.22,.75,.28,1)' },
      { transform: tfGlyph(hover.x, hover.y, 1), opacity: 1, offset: fFly },
      { transform: tfGlyph(hover.x, hover.y, 1), opacity: 1, offset: fHold, easing: 'cubic-bezier(.6,0,.88,.4)' },
      { transform: tfGlyph(cx, cy, 0.06), opacity: 0 }
    ], { duration: T_END, easing: 'linear' });

    /* ---------- 2. 悬停细环（椭圆，缩放与旋转合成一条） ---------- */
    const halo = el('ab-halo');
    halo.style.width = (gw * 1.20).toFixed(0) + 'px';
    halo.style.height = (gh * 1.42).toFixed(0) + 'px';
    place(halo, hover.x, hover.y);

    run(halo, [
      { transform: tfCenter(0.58, 0),   opacity: 0,   easing: 'cubic-bezier(.2,.8,.3,1)' },
      { transform: tfCenter(1.04, 88),  opacity: .58, offset: .28, easing: 'linear' },
      { transform: tfCenter(1.08, 260), opacity: .42, offset: .76, easing: 'ease-in' },
      { transform: tfCenter(0.46, 340), opacity: 0 }
    ], { duration: HALO_DUR, delay: HALO_DELAY });

    /* ---------- 3. 光波 ---------- */
    /* 基础尺寸给小、靠放大铺开：图层只需光栅化一次，扩散时不再逐帧重画渐变 */
    const cycles = [
      { d: T_WAVE,       size: R * 1.02, to: 2.05, dur: 560, alpha: .95 },
      { d: T_WAVE + 90,  size: R * 0.90, to: 2.35, dur: 620, alpha: .66 },
      { d: T_WAVE + 180, size: R * 0.80, to: 2.65, dur: 680, alpha: .42 }
    ];
    cycles.forEach(c => {
      const w = el('ab-wave');
      w.style.width = c.size.toFixed(0) + 'px';
      w.style.height = c.size.toFixed(0) + 'px';
      place(w, cx, cy);
      run(w, [
        { transform: tfCenter(0.19, 0), opacity: 0, offset: 0 },
        { transform: tfCenter(0.24, 0), opacity: c.alpha, offset: .09, easing: 'cubic-bezier(.12,.7,.26,1)' },
        { transform: tfCenter(c.to, 0), opacity: 0, offset: 1 }
      ], { duration: c.dur, delay: c.d });
    });

    const flash = el('ab-flash');
    flash.style.width = (R * 1.5).toFixed(0) + 'px';
    flash.style.height = (R * 1.5).toFixed(0) + 'px';
    place(flash, cx, cy);
    run(flash, [
      { transform: tfCenter(0.16, 0), opacity: 0,   easing: 'cubic-bezier(.2,.8,.3,1)' },
      { transform: tfCenter(0.58, 0), opacity: .85, offset: .26, easing: 'ease-out' },
      { transform: tfCenter(1.10, 0), opacity: 0 }
    ], { duration: 540, delay: T_WAVE - 40 });

    /* ---------- 4. 迸溅细粒 ---------- */
    for (let k = 0; k < SPARK_N; k++) {
      const s = el('ab-spark');
      place(s, cx, cy);
      const ang = (k / SPARK_N) * Math.PI * 2 + rnd(-0.18, 0.18);
      const dist = R * rnd(0.50, 1.10);
      const dx = Math.cos(ang) * dist;
      const dy = Math.sin(ang) * dist * 0.92;
      run(s, [
        { transform: 'translate(-50%,-50%) translate(0px,0px) scale(1)', opacity: 0, easing: 'linear' },
        { transform: 'translate(-50%,-50%) translate(' + (dx * 0.30).toFixed(1) + 'px,' + (dy * 0.30).toFixed(1) + 'px) scale(1.1)', opacity: 1, offset: .20, easing: 'cubic-bezier(.1,.75,.35,1)' },
        { transform: 'translate(-50%,-50%) translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px) scale(.2)', opacity: 0 }
      ], { duration: rnd(520, 680), delay: T_WAVE + rnd(0, 90) });
    }

    /* ---------- 5. 收尾：等光波推开再开详情 ---------- */
    after(T_END + 280, function () {
      cleanup();
      done();
    });
  }

  root.ABSORB = { play: play, cancel: cleanup };
})(window, document);
