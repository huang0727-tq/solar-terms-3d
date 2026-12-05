/* ============================================================
   houcal.js · 七十二候总历
   二十四节气各三候，共七十二候，铺成时间轴上方的一条细带。
   每一格就是一候，宽窄按实际天数；横轴与时间轴共用同一套「节气年」百分比，
   所以候的分界正好落在节气节点的三分之一处，两行对齐。

   当前所处的这一候亮起金光；鼠标划过看候名、日程与那三句白话；
   点一下直接进该节气的介绍页（走和搜索一样的那条吸收动效）。

   依赖：data.js（TERMS / DETAILS.hou）、solar.js（SOLAR）、houka.js（HOUKA 描述）、
         timeline.js（节气年宽度与滚动）
   对外：window.HOUCAL = { init, refresh, stop, list }
   ============================================================ */
(function (root, doc) {
  'use strict';

  const EDGE = 3;                 /* 与 timeline.js 一致：轨道首尾留白百分比 */
  const $ = id => doc.getElementById(id);
  const pad2 = v => (v < 10 ? '0' : '') + v;

  let host = null, clip = null, track = null, axis = null, tip = null;
  let built = false;
  let year = new Date().getFullYear();
  let cells = [];                 /* [{ i, k, s, e }]，共 72 条 */
  let curN = -1;                  /* 当前候在 cells 里的下标 */
  let ro = null, widthTimer = 0, tickTimer = 0;
  let tipIdx = -1;

  /* ---------------- 节气年与候的起止 ---------------- */
  const num = v => (v instanceof Date ? v.getTime() : Number(v));

  function syncYear() {
    if (root.TIMELINE && root.TIMELINE.year) year = root.TIMELINE.year;
    else year = new Date().getFullYear();
  }

  function range() {
    if (!root.SOLAR) return null;
    return [num(root.SOLAR.timeOf(year - 1, 0)), num(root.SOLAR.timeOf(year, 0))];
  }

  /* 第 i 个节气的交节时刻：0 = 冬至（上年 12 月），23 = 大雪 */
  function termStart(i) {
    return i === 0 ? num(root.SOLAR.timeOf(year - 1, 0)) : num(root.SOLAR.timeOf(year, i));
  }

  /* 大寒之后……大雪的下一个节气就是本年冬至，一个节气年在此闭合 */
  function termEnd(i) {
    return i === 23 ? num(root.SOLAR.timeOf(year, 0)) : num(root.SOLAR.timeOf(year, i + 1));
  }

  function houName(i, k) {
    const d = root.DETAILS && root.DETAILS[i];
    return (d && d.hou && d.hou[k]) || '—';
  }

  function houText(i, k) {
    const t = root.HOUKA && root.HOUKA[i];
    return (t && t[k]) || '';
  }

  function dateText(ts) {
    const d = new Date(ts);
    return (d.getMonth() + 1) + '.' + pad2(d.getDate());
  }

  /* ---------------- 建带 ---------------- */
  function build() {
    const r = range();
    if (!r || !(r[1] > r[0]) || !root.TERMS) return false;

    const span = r[1] - r[0];
    const X = ts => EDGE + Math.max(0, Math.min(1, (ts - r[0]) / span)) * (100 - EDGE * 2);

    cells = [];
    let html = '';

    for (let i = 0; i < 24; i++) {
      const t0 = termStart(i);
      const t1 = termEnd(i);
      const seg = (t1 - t0) / 3;
      const season = root.SEASON_OF ? root.SEASON_OF(i) : 'winter';

      for (let k = 0; k < 3; k++) {
        const s = t0 + seg * k;
        const e = t0 + seg * (k + 1);
        const n = cells.length;
        cells.push({ i, k, s, e });

        const x1 = X(s), x2 = X(e);
        const w = Math.max(0.05, x2 - x1);
        const label = root.TERMS[i].n + '·' + ['初候', '二候', '三候'][k] + ' ' + houName(i, k) +
                      '（' + dateText(s) + '–' + dateText(e - 1) + '）';

        html += '<button type="button" class="hc-seg s-' + season + (k === 0 ? ' is-first' : '') +
                '" data-n="' + n + '" style="left:' + x1.toFixed(3) + '%;width:' + w.toFixed(3) +
                '%;--k:' + k + '" aria-label="' + label + '"></button>';
      }
    }

    track.innerHTML = html;
    return true;
  }

  /* ---------------- 当前候 ---------------- */
  function findNow() {
    const now = Date.now();
    for (let n = 0; n < cells.length; n++) {
      if (now >= cells[n].s && now < cells[n].e) return n;
    }
    return -1;
  }

  function paintNow() {
    const n = findNow();
    if (n === curN) return;
    curN = n;
    track.querySelectorAll('.hc-seg').forEach(el => {
      el.classList.toggle('now', Number(el.dataset.n) === n);
    });

    /* 今天所在的这一候，若滚出视野就把它带回来（只在用户没在拖的时候） */
    if (n >= 0 && axis && host && !host.classList.contains('folded')) {
      const el = track.querySelector('.hc-seg.now');
      if (el) {
        const er = el.getBoundingClientRect();
        const cr = clip.getBoundingClientRect();
        if (er.left < cr.left + 40 || er.right > cr.right - 40) {
          axis.scrollTo({ left: axis.scrollLeft + (er.left - cr.left) - cr.width / 2, behavior: 'smooth' });
        }
      }
    }
  }

  /* ---------------- 宽度 / 滚动对齐 ---------------- */
  function syncWidth() {
    const t = $('tlTrack');
    if (!t || !track) return;
    const w = parseInt(t.style.width, 10);
    if (w > 0) track.style.width = w + 'px';
    else track.style.width = t.clientWidth + 'px';
  }

  function syncScroll() {
    if (!axis || !track) return;
    track.style.transform = 'translateX(' + (-axis.scrollLeft).toFixed(1) + 'px)';
  }

  /* ---------------- 悬停气泡 ---------------- */
function showTip(n, cx, cy) {
    if (!tip || n < 0 || n >= cells.length) return;
    const c = cells[n];
    const t = root.TERMS[c.i];
    const kName = ["初候", "二候", "三候"][c.k];

    tip.innerHTML =
      "<b>" + t.n + " · " + kName + "</b>" +
      "<em>" + houName(c.i, c.k) + "</em>" +
      "<span>" + dateText(c.s) + " – " + dateText(c.e - 1) + "</span>" +
      "<p>" + houText(c.i, c.k) + "</p>";

    /* 气泡是 fixed 的，坐标直接用视口；横向别让它跑出窗口 */
    const w = tip.offsetWidth || 226;
    const vw = root.innerWidth || 1440;
    const left = Math.max(w / 2 + 8, Math.min(vw - w / 2 - 8, cx));
    tip.style.left = left + "px";
    /* 停在时间轴面板上沿之上，横向跟手，纵向不遮面板里的日出日落读数 */
    const panel = doc.getElementById("timeline");
    const baseY = panel ? panel.getBoundingClientRect().top - 6 : (cy - 12);
    tip.style.top = baseY + "px";
    tip.classList.add("on");
    tipIdx = n;
  }

  function hideTip() {
    if (tip) tip.classList.remove('on');
    tipIdx = -1;
  }

  /* ---------------- 事件 ---------------- */
  function bind() {
    track.addEventListener('pointerover', ev => {
      const el = ev.target.closest('.hc-seg');
      if (!el) return;
      showTip(Number(el.dataset.n), ev.clientX, ev.clientY);
    });
    track.addEventListener('pointermove', ev => {
      const el = ev.target.closest('.hc-seg');
      if (!el) { hideTip(); return; }
      showTip(Number(el.dataset.n), ev.clientX, ev.clientY);
    });
    track.addEventListener('pointerleave', hideTip);

    track.addEventListener('focusin', ev => {
      const el = ev.target.closest('.hc-seg');
      if (!el) return;
      const r = el.getBoundingClientRect();
      showTip(Number(el.dataset.n), r.left + r.width / 2, r.top);
    });
    track.addEventListener('focusout', hideTip);

    track.addEventListener('click', ev => {
      const el = ev.target.closest('.hc-seg');
      if (!el) return;
      const c = cells[Number(el.dataset.n)];
      if (!c) return;
      hideTip();
      if (root.TIMELINE) root.TIMELINE.setActive(c.i);
      if (root.OPEN_DETAIL) root.OPEN_DETAIL(c.i);
      else if (root.location) root.location.hash = '#t' + (c.i + 1);
    });

    if (axis) axis.addEventListener('scroll', syncScroll, { passive: true });
  }

  /* ---------------- 初始化 ---------------- */
  function init() {
    if (built) { refresh(); return true; }
    host = $('timeline');
    clip = $('hcStrip');
    track = $('hcTrack');
    tip = $('hcTip');
    axis = $('tlAxis');
    if (!host || !clip || !track || !axis) return false;
    if (!root.SOLAR) return false;

    syncYear();
    if (!build()) return false;
    bind();

    syncWidth();
    syncScroll();
    paintNow();

    /* 时间轴换宽度（窗口缩放、窄屏切换）时跟着变 */
    const t = $('tlTrack');
    if (t && root.ResizeObserver) {
      ro = new root.ResizeObserver(() => {
        clearTimeout(widthTimer);
        widthTimer = setTimeout(syncWidth, 60);
      });
      ro.observe(t);
    }

    /* 每分钟看一次是不是换候了；换节气年就整条重建 */
    tickTimer = setInterval(() => {
      const y = (root.TIMELINE && root.TIMELINE.year) || new Date().getFullYear();
      if (y !== year) {
        year = y;
        if (build()) { syncWidth(); syncScroll(); curN = -1; paintNow(); }
        return;
      }
      paintNow();
    }, 30 * 1000);

    built = true;
    return true;
  }

  function refresh() {
    if (!built) return init();
    syncWidth();
    syncScroll();
    paintNow();
  }

  function stop() {
    if (ro) { ro.disconnect(); ro = null; }
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = 0;
  }

  /* 自启：等 timeline 与 solar 都就位 */
  function boot(tries) {
    if (built) return;
    if (init()) return;
    if ((tries || 0) < 40) setTimeout(() => boot((tries || 0) + 1), 250);
  }

  root.addEventListener('load', () => setTimeout(() => boot(0), 700));

  root.HOUCAL = {
    init, refresh, stop,
    get list() { return cells.slice(); },
    get now() { return curN; }
  };
})(window, document);
