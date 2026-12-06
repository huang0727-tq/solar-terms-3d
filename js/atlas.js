/* ============================================================
   atlas.js · 卦象图鉴
   六十四卦铺成 8×8：行 = 下卦，列 = 上卦，顺序同为 乾兑离震巽坎艮坤。
   起过的卦点亮，点亮的可以点开看卦辞。

   数据来自 /api/gua/collection（服务端 collected 表），
   不用卦历反算——卦历会删、也只留最近 60 条，图鉴得是"起过就永远留着"。

   对外：window.ATLAS = { open, close, toggle, isOpen, invalidate }
   ============================================================ */
(function (root, doc) {
  'use strict';

  const $ = id => doc.getElementById(id);

  /* 本地服务走同源；线上走函数计算 */
  const BASE = (location.hostname === '127.0.0.1' || location.hostname === 'localhost')
    ? ''
    : ((root.ACCOUNT && root.ACCOUNT.FC_API) || '');

  let opened = false;
  let fetched = false;
  let data = null;
  let picked = null;

  function gua() {
    const g = root.LIUYAO && root.LIUYAO.GUA;
    return Array.isArray(g) ? g : [];
  }
  function judgeOf(name) {
    const j = root.LIUYAO && root.LIUYAO.JUDGE;
    return (j && j[name]) || '';
  }
  function setFoot(html) {
    const f = $('atlasFoot');
    if (f) f.innerHTML = html;
  }

  /* ---------------- 铺格 ---------------- */
  function build() {
    const grid = $('atlasGrid');
    if (!grid || grid.childElementCount) return;
    const G = gua();
    const cells = [];
    for (let d = 0; d < 8; d++) {
      for (let u = 0; u < 8; u++) {
        const name = (G[d] && G[d][u]) || '';
        cells.push('<button type="button" class="atlas-cell" data-name="' + name + '">' + name + '</button>');
      }
    }
    grid.innerHTML = cells.join('');
    grid.addEventListener('click', ev => {
      const c = ev.target.closest('.atlas-cell');
      if (!c || !c.classList.contains('lit')) return;
      pick(c.getAttribute('data-name'));
    });
  }

  /* ---------------- 上色 ---------------- */
  function paint() {
    const grid = $('atlasGrid');
    if (!grid) return;
    const map = Object.create(null);
    ((data && data.list) || []).forEach(x => { map[x.name] = x; });

    let lit = 0;
    const cells = grid.children;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const name = c.getAttribute('data-name');
      const hit = map[name];
      c.classList.toggle('lit', !!hit);
      if (hit) { lit++; c.title = name + ' · 起过 ' + hit.times + ' 次'; }
      else c.title = name + ' · 尚未起出';
    }

    const cnt = $('atlasCount');
    if (cnt) cnt.textContent = lit + ' / 64';
    const pct = $('atlasPct');
    if (pct) pct.textContent = (lit / 64 * 100).toFixed(0) + '%';
    const bar = $('atlasBar');
    if (bar) bar.style.width = (lit / 64 * 100).toFixed(2) + '%';
  }

  function pick(name) {
    picked = name;
    const grid = $('atlasGrid');
    if (grid) {
      for (const c of grid.children) c.classList.toggle('picked', c.getAttribute('data-name') === name);
    }
    const row = ((data && data.list) || []).find(x => x.name === name) || {};
    const times = row.times ? ' · 起过 ' + row.times + ' 次' : '';
    const j = judgeOf(name);
    setFoot('<b>' + name + times + '</b>' + (j ? '　' + j : '　（暂无卦辞）'));
  }

  /* ---------------- 取数 ---------------- */
  function load() {
    fetched = true;
    setFoot('读取中…');
    return fetch(BASE + '/api/gua/collection', { credentials: 'include', cache: 'no-store' })
      .then(r => r.json())
      .then(d => {
        if (!d || d.error) throw new Error((d && d.error) || '读取失败');
        data = d;
      })
      .catch(e => {
        data = null;
        fetched = false;
        setFoot('图鉴暂时读不到：' + (e.message || '网络异常'));
      });
  }

  /* ---------------- 开关 ---------------- */
  function open() {
    const layer = $('atlas');
    if (!layer) return;

    /* 图鉴要账号才有意义，没登录直接引到登录卡 */
    if (!(root.ACCOUNT && root.ACCOUNT.user)) {
      if (root.ACCOUNT) root.ACCOUNT.open('login');
      return;
    }

    build();
    picked = null;
    opened = true;
    layer.classList.add('on');
    layer.setAttribute('aria-hidden', 'false');
    if (root.SET_PAUSE) root.SET_PAUSE('atlas', true);

    const grid = $('atlasGrid');
    if (grid) for (const c of grid.children) c.classList.remove('picked');

    const run = fetched && data ? Promise.resolve() : load();
    run.then(() => {
      if (!data) return;                 /* 读不到时 foot 已经写好原因 */
      paint();
      setFoot('点亮的卦可以点开看卦辞 · 已集 ' + data.total + ' 卦');
    });
  }

  function close() {
    const layer = $('atlas');
    if (!layer || !opened) return;
    opened = false;
    layer.classList.remove('on');
    layer.setAttribute('aria-hidden', 'true');
    if (root.SET_PAUSE) root.SET_PAUSE('atlas', false);
  }

  function toggle() { opened ? close() : open(); }
  function invalidate() { fetched = false; data = null; }

  /* ---------------- 绑定 ---------------- */
  function boot() {
    const layer = $('atlas');
    if (!layer) return;

    const x = $('atlasClose');
    if (x) x.addEventListener('click', close);
    const mask = layer.querySelector('.atlas-mask');
    if (mask) mask.addEventListener('click', close);

    doc.addEventListener('keydown', ev => {
      if (ev.key === 'Escape' && opened) {
        ev.stopPropagation();
        close();
      }
    }, true);

    const btn = $('umAtlas');
    if (btn) btn.addEventListener('click', () => {
      if (root.ACCOUNT && root.ACCOUNT.closeMenu) root.ACCOUNT.closeMenu();
      open();
    });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();

  root.ATLAS = {
    open: open, close: close, toggle: toggle,
    isOpen: () => opened, invalidate: invalidate
  };
})(window, document);
