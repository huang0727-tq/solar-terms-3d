/* ============================================================
   guaqi.js · 十二消息卦（卦气）
   二十四节气各统两节气，正好对上十二消息卦：
     冬至·小寒 → 复（一阳生）   大寒·立春 → 临（二阳）
     雨水·惊蛰 → 泰（三阳）     春分·清明 → 大壮（四阳）
     谷雨·立夏 → 夬（五阳）     小满·芒种 → 乾（纯阳）
     夏至·小暑 → 姤（一阴生）   大暑·立秋 → 遁（二阴）
     处暑·白露 → 否（三阴）     秋分·寒露 → 观（四阴）
     霜降·立冬 → 剥（五阴）     小雪·大雪 → 坤（纯阴）

   鼠标指到盘上哪个节气，盘心就浮出统它的那一卦，六爻自下而上逐爻点亮 ——
   阳爻自下而生，长到极处转阴，阴爻又自下而生，一年走完一遭。

   只在桌面出现；移动端不加载。
   对外：window.GUAQI = { init, stop }
   ============================================================ */
(function (root, doc) {
  'use strict';

  const MQ = root.matchMedia ? root.matchMedia('(min-width:721px)') : null;

  /* yao 自下而上：1 = 阳，0 = 阴 */
  const GUI = [
    { n: '复', full: '地雷复', yao: [1, 0, 0, 0, 0, 0], t: '一阳来复' },
    { n: '临', full: '地泽临', yao: [1, 1, 0, 0, 0, 0], t: '二阳浸长' },
    { n: '泰', full: '地天泰', yao: [1, 1, 1, 0, 0, 0], t: '三阳开泰' },
    { n: '大壮', full: '雷天大壮', yao: [1, 1, 1, 1, 0, 0], t: '四阳壮盛' },
    { n: '夬', full: '泽天夬', yao: [1, 1, 1, 1, 1, 0], t: '五阳决阴' },
    { n: '乾', full: '乾为天', yao: [1, 1, 1, 1, 1, 1], t: '六阳纯乾' },
    { n: '姤', full: '天风姤', yao: [0, 1, 1, 1, 1, 1], t: '一阴始生' },
    { n: '遁', full: '天山遁', yao: [0, 0, 1, 1, 1, 1], t: '二阴浸长' },
    { n: '否', full: '天地否', yao: [0, 0, 0, 1, 1, 1], t: '三阴塞否' },
    { n: '观', full: '风地观', yao: [0, 0, 0, 0, 1, 1], t: '四阴可观' },
    { n: '剥', full: '山地剥', yao: [0, 0, 0, 0, 0, 1], t: '五阴剥阳' },
    { n: '坤', full: '坤为地', yao: [0, 0, 0, 0, 0, 0], t: '六阴纯坤' }
  ];

  let el = null, yaoEls = [], nameEl = null, fullEl = null, tipEl = null;
  let raf = 0, alive = false;
  let shown = -1;              /* 现在亮的是第几卦，-1 = 没显示 */
  let op = 0;                  /* 透明度 0..1，平滑开合 */

  function init() {
    if (alive) return true;
    if (MQ && !MQ.matches) return false;
    if (root.matchMedia && root.matchMedia('(pointer:coarse)').matches && root.innerWidth < 1000) return false;

    el = doc.getElementById('guaqi');
    if (!el) return false;
    yaoEls = Array.prototype.slice.call(el.querySelectorAll('.gq-yao'));
    nameEl = el.querySelector('.gq-name b');
    fullEl = el.querySelector('.gq-name i');
    tipEl = el.querySelector('.gq-tip');
    if (yaoEls.length !== 6) return false;

    alive = true;
    raf = requestAnimationFrame(frame);
    return true;
  }

  function stop() {
    alive = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  /* 按卦象刷六爻：阳爻一整条，阴爻断两段 */
  function paint(gi) {
    const g = GUI[gi];
    for (let k = 0; k < 6; k++) {
      const on = g.yao[k] === 1;
      const node = yaoEls[k];
      node.classList.toggle('yang', on);
      node.classList.toggle('yin', !on);
      node.classList.remove('lit');
    }
    /* 下一帧再点亮，才会一爻一爻地往上长。
       阴爻同样要点亮 —— 它也是这一卦的一部分，只是断成两段 */
    requestAnimationFrame(function () {
      for (let k = 0; k < 6; k++) yaoEls[k].classList.add('lit');
    });
    nameEl.textContent = g.n;
    fullEl.textContent = g.full;
    tipEl.textContent = g.t;
  }

  function frame() {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    if (window.SCENE_PAUSED) return;
    if (doc.hidden) return;

    /* 跟着盘心走：缩放、拖拽、转视角都要贴住 */
    if (typeof root.DIAL_SCREEN === 'function') {
      const d = root.DIAL_SCREEN();
      if (d && isFinite(d.x)) {
        el.style.transform = 'translate(' + d.x.toFixed(1) + 'px,' + d.y.toFixed(1) + 'px) translate(-50%,-50%)';
      }
    }

    const h = (typeof root.HOVER_TERM === 'function') ? root.HOVER_TERM() : -1;
    const inDetail = doc.body.classList.contains('detail-open');
    const want = (!inDetail && h >= 0) ? Math.floor(h / 2) : -1;

    if (want !== shown && want >= 0) {
      paint(want);
      shown = want;
    }

    const target = want >= 0 ? 1 : 0;
    op += (target - op) * 0.18;
    if (op < 0.004) op = 0;
    if (op > 0.996) op = 1;
    el.style.opacity = op.toFixed(3);
    el.classList.toggle('on', op > 0.02);
  }

  /* 自启：盘面建好（DIAL_SCREEN 有值）之后再挂上 */
  function boot(tries) {
    if (alive) return;
    if (typeof root.DIAL_SCREEN === 'function') {
      try { if (root.DIAL_SCREEN().r > 60) { init(); return; } } catch (e) {}
    }
    if ((tries || 0) < 30) setTimeout(function () { boot((tries || 0) + 1); }, 300);
  }
  root.addEventListener('load', function () { setTimeout(function () { boot(0); }, 800); });
  root.GUAQI = { init: init, stop: stop, list: GUI };
})(window, document);
