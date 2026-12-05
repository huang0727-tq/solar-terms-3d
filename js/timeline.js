/* ============================================================
   timeline.js · 全年节气时间轴 + 日出日落 / 昼长曲线
   时间轴以「节气年」为尺度：上一个冬至 → 这一个冬至，
   首尾都是冬至，24 个节气正好铺满，没有断头。
   依赖：data.js（TERMS）、solar.js（SOLAR）、sun.js（SUN）
   对外：window.TIMELINE = { init, setActive, refresh, toggle, open, close, setView }
   ============================================================ */
(function () {
  const GEO = { lat: 28.8576, lon: 105.4462, place: '泸州' };
  const EDGE = 3;                 /* 轨道首尾留白百分比，节点不贴边被裁 */

  let cfg = { onPick: null };
  let root, axis, trackInner, curveWrap, svg, tip, dayText, mask, foldBtn;
  let year = new Date().getFullYear();
  let curveData = null;
  let activeI = -1;
  let built = false;
  let isMobile = false;
  let resizeTimer = 0;

  const $ = id => document.getElementById(id);
  const pad2 = v => (v < 10 ? '0' : '') + v;

  /* 季节映射与配色自己带一份，不依赖 app.js 的内部常量 */
  const seasonKeyOf = i => (i === 0 || i >= 21 || i <= 2) ? 'winter'
    : (i <= 8 ? 'spring' : (i <= 14 ? 'summer' : 'autumn'));
  const COLHEX = { spring: 0x6fbf9b, summer: 0xdd7f5f, autumn: 0xe0b153, winter: 0x8fb4d9 };
  const SEASON_RGB = {
    spring: '111,191,155', summer: '221,127,95',
    autumn: '224,177,83', winter: '143,180,217'
  };

  /* 节气年的起止：上一个冬至（上年 12 月）→ 这一个冬至（本年 12 月） */
  function range() {
    /* SOLAR.timeOf 返回 Date，统一转成毫秒数，避免被当成字符串拼接 */
    const num = v => (v instanceof Date ? v.getTime() : Number(v));
    return [num(SOLAR.timeOf(year - 1, 0)), num(SOLAR.timeOf(year, 0))];
  }

  function posOf(ts) {
    const r = range();
    return Math.max(0, Math.min(1, (ts - r[0]) / (r[1] - r[0])));
  }

  const xOf = p => EDGE + p * (100 - EDGE * 2);

  /* 25 个落点：0=上个冬至，1..23=本年小寒…大雪，24=本年冬至（与起点同一天） */
  function points() {
    const out = [{ t: SOLAR.timeOf(year - 1, 0), i: 0 }];
    for (let i = 1; i <= 23; i++) out.push({ t: SOLAR.timeOf(year, i), i });
    out.push({ t: SOLAR.timeOf(year, 0), i: 0 });
    return out;
  }

  /* ================= 时间轴 ================= */
  function buildAxis() {
    const pts = points();

    /* 四季底色：第 k 段 = 第 k 个节气到下一个节气 */
    let segs = '';
    for (let k = 0; k < 24; k++) {
      const p1 = xOf(posOf(pts[k].t));
      const p2 = xOf(posOf(pts[k + 1].t));
      const rgb = SEASON_RGB[seasonKeyOf(k)];
      segs += '<i class="tl-seg" style="left:' + p1.toFixed(3) + '%;width:' + Math.max(0.1, p2 - p1).toFixed(3) +
              '%;background:linear-gradient(180deg, rgba(' + rgb + ',.15), rgba(' + rgb + ',.02))"></i>';
    }

    /* 25 个节点（首尾同为冬至，轴闭合） */
    let nodes = '';
    pts.forEach((pt, k) => {
      const d = new Date(pt.t);
      const col = '#' + COLHEX[seasonKeyOf(pt.i)].toString(16).padStart(6, '0');
      const edge = (k === 0 || k === pts.length - 1) ? ' is-edge' : '';
      nodes += '<button type="button" class="tl-node' + edge + '" data-i="' + pt.i + '" style="left:' +
        xOf(posOf(pt.t)).toFixed(3) + '%" title="' + TERMS[pt.i].n + ' · ' +
        (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) +
        ' 交节（黄经 ' + SOLAR.LON[pt.i] + '°）">' +
        '<i class="tl-pin" style="--c:' + col + '"></i>' +
        '<b class="tl-nm">' + TERMS[pt.i].n + '</b>' +
        '<em class="tl-dt">' + (d.getMonth() + 1) + '.' + pad2(d.getDate()) + '</em>' +
        '</button>';
    });

    trackInner.innerHTML = segs + nodes +
      '<i class="tl-rail"></i><span class="tl-today" id="tlToday"><i></i><b></b></span>';
  }

  /* 内容宽度：至少让每个节气占 38px（窄屏 46px），不够就横向滚动 */
  function layoutAxis() {
    if (!axis || !trackInner) return;
    const w = Math.max(axis.clientWidth, 24 * (isMobile ? 46 : 38));
    trackInner.style.width = w + 'px';
  }

  /* ================= 昼长曲线（同一节气年，与时间轴横轴对齐） ================= */
  function buildCurve() {
    if (!curveWrap || !svg) return;

    const r = range();
    const days = Math.round((r[1] - r[0]) / 864e5);
    curveData = [];
    for (let k = 0; k <= days; k++) {
      const d = new Date(r[0] + k * 864e5);
      const info = SUN.dayInfo(d, GEO.lat, GEO.lon);
      curveData.push({ k, ts: d.getTime(), dayLen: info.dayLen / 60, alt: info.noonAlt, date: d });
    }

    const host = curveWrap.parentElement || curveWrap;
    const W = Math.max(300, Math.round(curveWrap.clientWidth || host.clientWidth || 720));
    /* 优先取真实渲染高度，并夹紧在合理区间：面板展开动画期间 clientHeight 可能是中间态 */
    const rectH = Math.round(curveWrap.getBoundingClientRect().height);
    const H = Math.max(56, Math.min(rectH || curveWrap.clientHeight || host.clientHeight || 120, 220));
    const PADL = 32, PADR = 14, PADT = 14, PADB = 20;
    const iw = W - PADL - PADR;
    const ih = H - PADT - PADB;

    const lens = curveData.map(d => d.dayLen);
    const lo = Math.min.apply(null, lens) - 0.25;
    const hi = Math.max.apply(null, lens) + 0.25;
    const x = k => PADL + (k / days) * iw;
    const y = v => PADT + ih - ((v - lo) / (hi - lo)) * ih;

    let line = '';
    curveData.forEach((d, idx) => {
      line += (idx ? 'L' : 'M') + x(d.k).toFixed(2) + ' ' + y(d.dayLen).toFixed(2) + ' ';
    });
    const area = line + 'L' + x(days).toFixed(2) + ' ' + (PADT + ih) +
                 ' L' + x(0).toFixed(2) + ' ' + (PADT + ih) + ' Z';

    /* 正午太阳高度角（虚线，独立标度） */
    const aLo = 20, aHi = 92;
    const ya = v => PADT + ih - ((v - aLo) / (aHi - aLo)) * ih;
    let altPath = '';
    curveData.forEach((d, idx) => {
      altPath += (idx ? 'L' : 'M') + x(d.k).toFixed(2) + ' ' + ya(Math.max(aLo, d.alt)).toFixed(2) + ' ';
    });

    /* 四立刻度 */
    let markSvg = '';
    [3, 9, 15, 21].forEach(i => {
      const k = Math.round((SOLAR.timeOf(year, i) - r[0]) / 864e5);
      const sx = x(k).toFixed(1);
      markSvg += '<line class="c-mark" x1="' + sx + '" y1="' + PADT + '" x2="' + sx + '" y2="' + (PADT + ih) + '"/>' +
                 '<text class="c-mt" x="' + sx + '" y="' + (H - 6) + '">' + TERMS[i].n + '</text>';
    });

    /* 季度月份刻度：跨年区间里每月 1 日 */
    let monSvg = '';
    curveData.forEach(d => {
      if (d.date.getDate() === 1 && [1, 4, 7, 10].indexOf(d.date.getMonth() + 1) >= 0) {
        monSvg += '<text class="c-mon" x="' + x(d.k).toFixed(1) + '" y="' + (H - 6) + '">' +
                  (d.date.getMonth() + 1) + '月</text>';
      }
    });

    /* 纵轴刻度 */
    let ySvg = '';
    for (let v = Math.ceil(lo); v <= Math.floor(hi); v++) {
      ySvg += '<line class="c-grid" x1="' + PADL + '" y1="' + y(v).toFixed(1) + '" x2="' + (W - PADR) +
              '" y2="' + y(v).toFixed(1) + '"/>' +
              '<text class="c-yl" x="' + (PADL - 5) + '" y="' + (y(v) + 3).toFixed(1) + '">' + v + 'h</text>';
    }

    const minD = curveData.reduce((a, b) => (b.dayLen < a.dayLen ? b : a));
    const maxD = curveData.reduce((a, b) => (b.dayLen > a.dayLen ? b : a));

    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.removeAttribute('viewBox');
    svg.innerHTML =
      '<defs><linearGradient id="cFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="rgba(224,177,83,.26)"/>' +
      '<stop offset="100%" stop-color="rgba(224,177,83,0)"/>' +
      '</linearGradient></defs>' +
      ySvg + monSvg + markSvg +
      '<path d="' + area + '" fill="url(#cFill)"/>' +
      '<path class="c-alt" d="' + altPath + '"/>' +
      '<path class="c-line" d="' + line + '"/>' +
      '<line class="c-now" id="cNowLine" x1="0" y1="' + PADT + '" x2="0" y2="' + (PADT + ih) + '"/>' +
      '<circle class="c-dot" id="cNowDot" r="3.6"/>' +
      '<text class="c-ext" x="' + x(maxD.k).toFixed(1) + '" y="' + (y(maxD.dayLen) - 6).toFixed(1) +
      '" text-anchor="middle">夏至 ' + SUN.span(maxD.dayLen * 60) + '</text>' +
      '<text class="c-ext" x="' + (x(minD.k) + 6).toFixed(1) + '" y="' + (y(minD.dayLen) - 6).toFixed(1) +
      '" text-anchor="start">冬至 ' + SUN.span(minD.dayLen * 60) + '</text>';

    svg.setAttribute('data-geo', JSON.stringify({ W, H, PADL, PADR, PADT, PADB, iw, ih, lo, hi, days }));

    svg.onpointermove = ev => {
      if (isMobile) return;
      const box = svg.getBoundingClientRect();
      const rx = (ev.clientX - box.left) / box.width * W;
      const ratio = (rx - PADL) / iw;
      const idx = Math.max(0, Math.min(curveData.length - 1, Math.round(ratio * days)));
      const d = curveData[idx];
      tip.style.opacity = '1';
      tip.style.left = (ev.clientX - box.left) + 'px';
      tip.style.top = (ev.clientY - box.top - 30) + 'px';
      tip.innerHTML = (d.date.getMonth() + 1) + '.' + d.date.getDate() + ' · 昼 ' + SUN.span(d.dayLen * 60) +
                      ' · 正午 ' + d.alt.toFixed(0) + '°';
    };
    svg.onpointerleave = () => { tip.style.opacity = '0'; };

    paintCurveToday();
    requestAnimationFrame(paintCurveToday);
  }

  function paintCurveToday() {
    if (!svg || !curveData) return;
    const meta = JSON.parse(svg.getAttribute('data-geo') || 'null');
    if (!meta) return;
    const r = range();
    const ratio = Math.max(0, Math.min(1, (Date.now() - r[0]) / (r[1] - r[0])));
    const px = meta.PADL + ratio * meta.iw;
    const idx = Math.max(0, Math.min(curveData.length - 1, Math.round(ratio * meta.days)));
    const d = curveData[idx];
    const py = meta.PADT + meta.ih - ((d.dayLen - meta.lo) / (meta.hi - meta.lo)) * meta.ih;
    const ln = $('cNowLine'), dot = $('cNowDot');
    if (ln) { ln.setAttribute('x1', px.toFixed(2)); ln.setAttribute('x2', px.toFixed(2)); }
    if (dot) { dot.setAttribute('cx', px.toFixed(2)); dot.setAttribute('cy', py.toFixed(2)); }
  }

  /* ================= 今天 & 读数 ================= */
  function paintToday() {
    const now = new Date();
    const el = $('tlToday');
    if (el) {
      el.style.left = xOf(posOf(now.getTime())).toFixed(3) + '%';
      const b = el.querySelector('b');
      if (b) b.textContent = '今天';
    }
    const info = SUN.dayInfo(now, GEO.lat, GEO.lon);
    if (dayText) {
      dayText.innerHTML =
        '<span>今天 <b>' + (now.getMonth() + 1) + '.' + pad2(now.getDate()) + '</b></span>' +
        '<span>日出 <b>' + info.sunriseText + '</b></span>' +
        '<span>日落 <b>' + info.sunsetText + '</b></span>' +
        '<span>昼长 <b>' + info.dayLenText + '</b></span>' +
        '<span>正午 <b>' + info.noonAltText + '</b></span>';
    }
    paintCurveToday();
  }

  /* ================= 选中态 ================= */
  function setActive(i) {
    if (!built || activeI === i) return;
    activeI = i;
    trackInner.querySelectorAll('.tl-node').forEach(n => {
      n.classList.toggle('on', Number(n.dataset.i) === i);
    });
    const node = trackInner.querySelector('.tl-node.on');
    if (node && axis.scrollWidth > axis.clientWidth + 4) {
      const nr = node.getBoundingClientRect(), ar = axis.getBoundingClientRect();
      if (nr.left < ar.left + 30 || nr.right > ar.right - 30) {
        axis.scrollTo({ left: axis.scrollLeft + (nr.left - ar.left) - ar.width / 2, behavior: 'smooth' });
      }
    }
  }

  /* ================= 视图 / 开关 ================= */
  function setView(v) {
    if (!isMobile && root.classList.contains('folded')) open();
    root.dataset.view = v;
    root.querySelectorAll('.tl-tabs button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
    if (v === 'sun') {
      /* 此刻曲线才可见，按真实尺寸重画一次 */
      requestAnimationFrame(() => { buildCurve(); });
      /* 面板展开/收起有过渡，动画结束后按稳定尺寸再画一次 */
      setTimeout(buildCurve, 260);
    } else {
      paintCurveToday();
    }
  }

  function open() {
    root.classList.add('open');
    root.classList.remove('folded');
    document.body.classList.add('tl-open');
    if (isMobile && mask) mask.classList.add('on');
    if (foldBtn) foldBtn.textContent = '收起';
    layoutAxis();
    paintToday();
  }

  function close() {
    if (isMobile) {
      root.classList.remove('open');
      document.body.classList.remove('tl-open');
      if (mask) mask.classList.remove('on');
    } else {
      root.classList.add('folded');
      if (foldBtn) foldBtn.textContent = '展开';
    }
  }

  function toggle() {
    if (isMobile) {
      if (root.classList.contains('open')) close(); else open();
    } else if (root.classList.contains('folded')) {
      open();
    } else {
      close();
    }
  }

  /* ================= 拖动 ================= */
  function bindDrag() {
    let down = false, sx = 0, sl = 0, moved = 0;

    axis.addEventListener('pointerdown', ev => {
      if (ev.pointerType !== 'mouse') return;
      if (axis.scrollWidth <= axis.clientWidth + 4) return;
      down = true; moved = 0;
      sx = ev.clientX; sl = axis.scrollLeft;
      axis.classList.add('grabbing');
    });
    axis.addEventListener('pointermove', ev => {
      if (!down) return;
      const dx = ev.clientX - sx;
      moved = Math.max(moved, Math.abs(dx));
      axis.scrollLeft = sl - dx;
    });
    const up = () => { down = false; axis.classList.remove('grabbing'); };
    axis.addEventListener('pointerup', up);
    axis.addEventListener('pointercancel', up);
    axis.addEventListener('pointerleave', up);

    /* 拖动过就别顺带选中节气 */
    axis.addEventListener('click', ev => {
      if (moved > 6) { ev.preventDefault(); ev.stopPropagation(); moved = 0; }
    }, true);

    axis.addEventListener('wheel', ev => {
      if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) {
        axis.scrollLeft += ev.deltaY;
        ev.preventDefault();
      }
    }, { passive: false });
  }

  /* ================= 初始化 ================= */
  function init(opts) {
    cfg.onPick = (opts && opts.onPick) || null;
    root = $('timeline');
    if (!root || built) return;

    isMobile = matchMedia('(max-width: 720px)').matches;
    root.dataset.view = 'axis';
    if (!isMobile) root.classList.add('open');

    axis = $('tlAxis');
    trackInner = $('tlTrack');
    curveWrap = $('tlSun');
    svg = $('tlSvg');
    tip = $('tlTip');
    dayText = $('tlDay');
    mask = $('tlMask');
    foldBtn = $('tlFold');

    const ye = root.querySelector('.tl-title em');
    if (ye) ye.textContent = year;
    const tt = root.querySelector('.tl-title');
    if (tt) tt.title = (year - 1) + ' 冬至 → ' + year + ' 冬至（一个完整节气年，首尾相接）';

    layoutAxis();
    buildAxis();
    layoutAxis();
    paintToday();

    trackInner.addEventListener('click', ev => {
      const n = ev.target.closest('.tl-node');
      if (!n) return;
      const i = Number(n.dataset.i);
      setActive(i);
      if (cfg.onPick) cfg.onPick(i);
    });

    root.querySelectorAll('.tl-tabs button').forEach(b => {
      b.addEventListener('click', () => setView(b.dataset.view));
    });

    /* 折叠按钮：桌面是「收起 / 展开」开关，窄屏是关闭抽屉 */
    if (foldBtn) foldBtn.addEventListener('click', () => { if (isMobile) close(); else toggle(); });
    if (mask) mask.addEventListener('click', close);

    bindDrag();
    built = true;

    addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const m = matchMedia('(max-width: 720px)').matches;
        if (m !== isMobile) {
          isMobile = m;
          root.classList.toggle('open', !m);
          if (!m && mask) mask.classList.remove('on');
        }
        layoutAxis();
        buildCurve();
        paintToday();
      }, 220);
    });

    if (!isMobile) open();
    paintToday();

    requestAnimationFrame(() => { layoutAxis(); buildCurve(); paintToday(); });
  }

  /* 每分钟检查跨日 */
  let lastDay = new Date().getDate();
  setInterval(() => {
    if (!built) return;
    const d = new Date().getDate();
    if (d !== lastDay) { lastDay = d; paintToday(); }
    else paintCurveToday();
  }, 60 * 1000);

  window.TIMELINE = {
    init, setActive, refresh: paintToday, toggle, open, close, setView,
    get year() { return year; },
    geo: GEO
  };
})();
