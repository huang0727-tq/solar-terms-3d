/* ============================================================
   qian.js · 今日开卦签
   点盘心那尾阴阳鱼，一支竖签从盘心被抽出来，升到盘面上方展开：
   签号、候名、那三句白话，外加一句「今日宜」（取该节气的农事句）。

   一天只抽一次 —— 当天的签号存在 localStorage 里，重开还是同一支；
   第二天自动换。不新增任何数据：候名来自 DETAILS[i].hou，
   白话来自 HOUKA[i][k]，宜来自 DETAILS[i].farm。

   依赖：app.js（DIAL_SCREEN / CURRENT_TERM）
   对外：window.QIAN = { open, close, toggle, today, isOpen }
   ============================================================ */
(function (root, doc) {
  'use strict';

  const KEY = 'st3d.qian.';
  const $ = id => doc.getElementById(id);

  let layer = null, card = null, tai = null, flash = null, wave1 = null, wave2 = null;
  let opened = false, curNo = -1, flashAnim = null;
  let anims = [];          /* 本轮所有动画，关签时整体倒放 */
  let closeT = 0;
  let els = {};

  function todayKey() {
    const d = new Date();
    return KEY + d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  /* 当天固定的一签：抽过就用上次那个 */
  function todayNo() {
    const k = todayKey();
    let n = -1;
    try { n = parseInt(root.localStorage.getItem(k), 10); } catch (e) { n = -1; }
    if (!(isFinite(n) && n >= 0 && n < 72)) {
      n = Math.floor(Math.random() * 72);
      try { root.localStorage.setItem(k, String(n)); } catch (e) {}
    }
    return n;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function fill(n) {
    const i = Math.floor(n / 3), k = n % 3;
    const t = (root.TERMS && root.TERMS[i]) || {};
    const det = (root.DETAILS && root.DETAILS[i]) || {};
    const hou = (det.hou && det.hou[k]) || '—';
    const txt = (root.HOUKA && root.HOUKA[i] && root.HOUKA[i][k]) || '';
    const yi = det.custom || det.farm || '';

    if (els.no) els.no.textContent = pad(n + 1);
    if (els.term) els.term.textContent = (t.n || '') + ' · ' + ['初候', '二候', '三候'][k];
    if (els.hou) els.hou.textContent = hou;
    if (els.txt) els.txt.textContent = txt;
    if (els.yi) els.yi.textContent = yi;

    const d = new Date();
    if (els.date) els.date.textContent = d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate());
  }

  /* 起点是盘心：签从那儿被抽出来 */
  function originOffset() {
    const w = root.innerWidth || 1440, h = root.innerHeight || 900;
    let cx = w / 2, cy = h / 2;
    if (typeof root.DIAL_SCREEN === 'function') {
      try {
        const d = root.DIAL_SCREEN();
        if (d && isFinite(d.x)) { cx = d.x; cy = d.y; }
      } catch (e) {}
    }
    return { dx: cx - w / 2, dy: cy - h / 2 };
  }

  /* 鱼从盘心游出去的时候，盘上那枚太极要让位，不然盘上会并着两枚。 */
  function setTaijiHide(to, ms) {
    if (typeof root.TAIJI_HIDE !== 'number') return;
    const from = root.TAIJI_HIDE;
    if (Math.abs(from - to) < .001) return;
    const t0 = performance.now();
    const step = () => {
      const q = Math.min(1, (performance.now() - t0) / ms);
      root.TAIJI_HIDE = from + (to - from) * q;
      if (q < 1) requestAnimationFrame(step);
    };
    step();
  }

  /* 太极归位那一下，从盘心向外荡开两圈光波 */
  function ripple(o) {
    const T = (x, y) => 'translate(' + (o.dx + x).toFixed(1) + 'px,' + (o.dy + y).toFixed(1) + 'px)';
    const rings = [[wave1, 0], [wave2, 110]];
    for (let k = 0; k < rings.length; k++) {
      const el = rings[k][0];
      if (!el || !el.animate) continue;
      el.animate([
        { transform: T(0, 0) + ' scale(.34)', opacity: 0, offset: 0 },
        { transform: T(0, 0) + ' scale(.92)', opacity: 1, offset: .16 },
        { transform: T(0, 0) + ' scale(2.45)', opacity: .76, offset: .55 },
        { transform: T(0, 0) + ' scale(4.90)', opacity: 0, offset: 1 }
      ], { duration: 820, delay: rings[k][1], easing: 'cubic-bezier(.20,.64,.28,1)', fill: 'none' });
    }
  }

  /* 盘心那枚太极放大、高速旋转，转速到顶时忽然塌缩 —— 签就在那一点里长出来。 */
  function playTai(o, reduced) {
    if (!tai || reduced || !tai.animate) return;

    const T = (x, y) => 'translate(' + (o.dx + x).toFixed(1) + 'px,' + (o.dy + y).toFixed(1) + 'px)';

    anims.push(tai.animate([
      { transform: T(0, 0) + ' scale(.96) rotate(0deg)', opacity: 0, offset: 0 },
      { transform: T(0, 0) + ' scale(1.04) rotate(26deg)', opacity: 1, offset: .06 },
      /* 慢慢张开 */
      { transform: T(0, 0) + ' scale(1.5) rotate(280deg)', opacity: 1, offset: .34 },
      { transform: T(0, 0) + ' scale(2.05) rotate(580deg)', opacity: 1, offset: .58 },
      /* 最大、最亮 */
      { transform: T(0, 0) + ' scale(2.55) rotate(890deg)', opacity: 1, offset: .80 },
      /* 收：先收一口气，再落到底 */
      { transform: T(0, 0) + ' scale(1.34) rotate(1020deg)', opacity: .88, offset: .90 },
      { transform: T(0, 0) + ' scale(.30) rotate(1110deg)', opacity: .34, offset: .965 },
      { transform: T(0, 0) + ' scale(.04) rotate(1150deg)', opacity: 0, offset: 1 }
    ], { duration: 2000, easing: 'cubic-bezier(.4,.02,.24,1)', fill: 'both' }));

    /* 塌缩那一下的闪光 */
    if (flash && flash.animate) {
      flashAnim = flash.animate([
        { transform: T(0, 0) + ' scale(.2)', opacity: 0, offset: 0 },
        { transform: T(0, 0) + ' scale(.2)', opacity: 0, offset: .88 },
        { transform: T(0, 0) + ' scale(1.5)', opacity: .95, offset: .96 },
        { transform: T(0, 0) + ' scale(2.6)', opacity: 0, offset: 1 }
      ], { duration: 2000, fill: 'both' });
    }
  }


  function open() {
    if (!layer || opened) return false;
    curNo = todayNo();
    fill(curNo);

    layer.classList.add('on');
    layer.setAttribute('aria-hidden', 'false');
    opened = true;

    const o = originOffset();
    const reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!reduced) setTaijiHide(1, 420);
    anims = [];

    playTai(o, reduced);

    if (!reduced && card.animate) {
      /* 太极塌缩成一点之后，签从那一点涨开 */
      anims.push(card.animate([
        { transform: 'translate(' + o.dx.toFixed(1) + 'px,' + o.dy.toFixed(1) + 'px) scale(.10) rotate(-14deg)', opacity: 0, filter: 'blur(2px)', offset: 0 },
        { transform: 'translate(' + (o.dx * .4).toFixed(1) + 'px,' + (o.dy * .4).toFixed(1) + 'px) scale(.16) rotate(-8deg)', opacity: 0, filter: 'blur(2px)', offset: .20 },
        { transform: 'translate(0,-10px) scale(1.035) rotate(1.6deg)', opacity: 1, filter: 'blur(0)', offset: .84 },
        { transform: 'translate(0,0) scale(1) rotate(0deg)', opacity: 1 }
      ], { duration: 560, delay: 1760, easing: 'cubic-bezier(.42,.04,.22,1)', fill: 'both' }));
    }

    /* 签上几行依次浮现 */
    const lines = card.querySelectorAll('.q-rise');
    lines.forEach((el, k) => {
      if (reduced || !el.animate) return;
      anims.push(el.animate([
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'translateY(0)' }
      ], { duration: 420, delay: (reduced ? 0 : 2000) + k * 90, easing: 'ease-out', fill: 'both' }));
    });

    return true;
  }

  /* rev=true 就倒放：太极从塌缩的那一点重新展开、反向转回盘心，签缩回去；
     落回盘心的那一刻，再荡开一圈光波。 */
  function close(rev) {
    if (!layer || !opened) return;
    opened = false;

    const reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const canRev = !!rev && !reduced && anims.length > 0;

    if (canRev) {
      for (let k = 0; k < anims.length; k++) {
        try {
          anims[k].reverse();
          anims[k].playbackRate = -2.2;   /* 负号：reverse 之后要保持倒着放 */
        } catch (e) {}
      }
    }

    /* 倒放时那道金色闪光要撤掉：它 reverse 回来是一团糊在盘上的金雾 */
    if (canRev && flashAnim) {
      try { flashAnim.cancel(); } catch (e) {}
      flashAnim = null;
      if (flash) flash.style.opacity = 0;
    }

    clearTimeout(closeT);

    /* 不是倒放：立刻收，不给光波 */
    if (!canRev) {
      layer.classList.remove('on');
      layer.setAttribute('aria-hidden', 'true');
      if (typeof root.TAIJI_HIDE === 'number') setTaijiHide(0, 200);
      return;
    }

    const o = originOffset();

    /* 倒放走完（约 0.9s）太极先落回盘心，再用 220ms 把它亮回来 */
    root.setTimeout(() => {
      if (typeof root.TAIJI_HIDE === 'number') setTaijiHide(0, 220);
    }, 900);

    /* 太极亮了之后再让光波从盘心荡开；遮罩等波散尽才撤 */
    closeT = setTimeout(() => {
      ripple(o);
      closeT = setTimeout(() => {
        layer.classList.remove('on');
        layer.setAttribute('aria-hidden', 'true');
      }, 900);
    }, 1060);
  }

  function toggle() { if (opened) close(true); else open(); }

  /* ---------- 盘心点击 ---------- */
  function onCanvasTap(ev) {
    if (typeof root.DIAL_SCREEN !== 'function') return;
    let d;
    try { d = root.DIAL_SCREEN(); } catch (e) { return; }
    if (!d || !isFinite(d.x) || d.r < 60) return;

    /* 阴阳鱼那一圈：盘半径的 0.24 以内 */
    const rx = d.rx * 0.24, ry = d.ry * 0.24;
    const nx = (ev.clientX - d.x) / rx;
    const ny = (ev.clientY - d.y) / ry;
    if (nx * nx + ny * ny > 1) return;
    if (doc.body.classList.contains('detail-open')) return;

    toggle();
  }

  function boot() {
    layer = $('qian');
    if (!layer) return false;
    card = $('qCard');
    tai = $('qTai');
    flash = $('qFlash');
    wave1 = $('qWave');
    wave2 = $('qWave2');
    if (!card) return false;

    els = {
      no: $('qNo'), term: $('qTerm'), hou: $('qHou'),
      txt: $('qTxt'), yi: $('qYi'), date: $('qDate')
    };

    /* 只在「点一下、没拖动」时算数 */
    const cv = $('scene');
    if (cv) {
      let down = null;
      cv.addEventListener('pointerdown', ev => { down = { x: ev.clientX, y: ev.clientY }; });
      cv.addEventListener('pointerup', ev => {
        if (!down) return;
        const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
        down = null;
        if (moved > 6) return;
        onCanvasTap(ev);
      });
    }

    /* 点签面之外的地方收起 */
    layer.addEventListener('click', ev => {
      if (ev.target.closest('.q-card')) { close(true); return; }
      close(true);
    });
    doc.addEventListener('keydown', ev => {
      if (ev.key === 'Escape' && opened) { ev.preventDefault(); close(true); }
    });

    return true;
  }

  root.addEventListener('load', () => setTimeout(() => boot(), 900));

  root.QIAN = {
    open: open, close: close, toggle: toggle,
    get today() { return todayNo(); },
    get isOpen() { return opened; }
  };
})(window, document);
