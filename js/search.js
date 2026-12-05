/* ============================================================
   节气搜索
   支持汉字、拼音（不论声调）、英文；↑↓ 选择、回车确认、Esc 关闭。
   选中后只回调索引，具体动作由 app.js 决定，保证与点击盘面走同一条动效链路。
   对外：window.SEARCH.init({ onPick })
   ============================================================ */
(function (root, doc) {
  'use strict';

  const MAX = 8;
  const BLUR_DELAY = 130;

  let input = null;
  let list = null;
  let onPick = null;
  let rows = [];
  let cursor = -1;
  let blurTimer = 0;
  let wrap = null;          /* .bench-search 容器 */
  let bench = null;         /* 顶部工作台 */
  let toggleBtn = null;     /* 手机上的放大镜按钮 */

  /* 拼音去声调：ǎ → a */
  const plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function terms() {
    return Array.isArray(root.TERMS) ? root.TERMS : [];
  }

  function search(q) {
    const raw = String(q || '').trim();
    if (!raw) return [];
    const low = plain(raw);
    const lowNS = low.replace(/[\s-]+/g, '');
    const out = [];
    terms().forEach((d, i) => {
      const name = d.n || '';
      const py = plain(d.p);
      const pyNS = py.replace(/[\s-]+/g, '');
      const en = String(d.en || '').toLowerCase();
      let hit = -1;
      let at = -1;
      if (name.indexOf(raw) >= 0) { hit = 0; at = name.indexOf(raw); }
      else if (py.indexOf(low) >= 0 || (lowNS && pyNS.indexOf(lowNS) >= 0)) hit = 1;
      else if (en.indexOf(low) >= 0) hit = 2;
      if (hit >= 0) out.push({ i: i, d: d, hit: hit, at: at });
    });
    out.sort((a, b) => (a.hit - b.hit) || (a.i - b.i));
    return out.slice(0, MAX);
  }

  function nameHtml(d, at, q) {
    const name = d.n || '';
    if (at < 0 || !q) return '<span class="s-n">' + name + '</span>';
    const head = name.slice(0, at);
    const mid = name.slice(at, at + q.length);
    const tail = name.slice(at + q.length);
    return '<span class="s-n">' + head + '<em>' + mid + '</em>' + tail + '</span>';
  }

  function paintCursor() {
    if (!list) return;
    const lis = list.children;
    for (let k = 0; k < lis.length; k++) {
      lis[k].classList.toggle('on', k === cursor && lis[k].hasAttribute('data-i'));
    }
    const cur = lis[cursor];
    if (cur && cur.scrollIntoView) {
      const box = list.getBoundingClientRect();
      const r = cur.getBoundingClientRect();
      if (r.top < box.top) list.scrollTop -= (box.top - r.top);
      else if (r.bottom > box.bottom) list.scrollTop += (r.bottom - box.bottom);
    }
  }

  function render() {
    if (!list || !input) return;
    const q = input.value.trim();
    rows = q ? search(q) : [];
    cursor = rows.length ? 0 : -1;
    list.innerHTML = '';

    if (!q) { close(); return; }

    if (!rows.length) {
      const li = doc.createElement('li');
      li.className = 'search-empty';
      li.textContent = '没有匹配的节气';
      list.appendChild(li);
      list.removeAttribute('hidden');
      return;
    }

    rows.forEach(r => {
      const li = doc.createElement('li');
      li.setAttribute('data-i', String(r.i));
      li.innerHTML = nameHtml(r.d, r.at, q) +
        '<span class="s-py">' + plain(r.d.p).toUpperCase() + '</span>' +
        '<span class="s-d">' + String(r.d.r || '').split(' ')[0] + '</span>';
      li.addEventListener('mousedown', ev => { ev.preventDefault(); commit(r.i); });
      list.appendChild(li);
    });
    list.removeAttribute('hidden');
    paintCursor();
  }

  function close() {
    if (!list) return;
    list.setAttribute('hidden', '');
    list.innerHTML = '';
    rows = [];
    cursor = -1;
  }

  /* 手机浮层：展开 / 收起（桌面永远展开，这里只管窄屏那份） */
  function expand() {
    if (wrap) wrap.classList.add('open');
    if (bench) bench.classList.add('search-open');
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'true');
  }

  function collapse() {
    if (wrap) wrap.classList.remove('open');
    if (bench) bench.classList.remove('search-open');
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
  }

  function commit(i) {
    if (!(i >= 0)) return;
    if (input) input.value = '';
    close();
    collapse();
    if (input) input.blur();
    if (typeof onPick === 'function') onPick(i);
  }

  function move(step) {
    if (!rows.length) return;
    cursor = (cursor + step + rows.length) % rows.length;
    paintCursor();
  }

  function bind() {
    /* 手机上点放大镜开合；桌面上这个按钮不显示 */
    if (toggleBtn && wrap) {
      toggleBtn.addEventListener('click', function () {
        clearTimeout(blurTimer);
        if (wrap.classList.contains('open')) {
          input.value = '';
          close();
          collapse();
          input.blur();
        } else {
          expand();
          input.focus();
          if (input.value.trim()) render();
        }
      });
    }

    input.addEventListener('input', render);

    input.addEventListener('keydown', ev => {
      const k = ev.key;
      if (k === 'ArrowDown') { ev.preventDefault(); move(1); return; }
      if (k === 'ArrowUp') { ev.preventDefault(); move(-1); return; }
      if (k === 'Enter') {
        ev.preventDefault();
        if (cursor >= 0 && rows[cursor]) commit(rows[cursor].i);
        return;
      }
      if (k === 'Escape') {
        ev.preventDefault();
        if (input.value) { input.value = ''; close(); }
        else { input.blur(); collapse(); }
      }
    });

    input.addEventListener('focus', () => {
      clearTimeout(blurTimer);
      if (input.value.trim()) render();
    });

    input.addEventListener('blur', () => {
      clearTimeout(blurTimer);
      blurTimer = setTimeout(close, BLUR_DELAY);
    });

    /* 点输入框以外的地方收起 */
    doc.addEventListener('pointerdown', ev => {
      if (!input || !list) return;
      if (ev.target === input || list.contains(ev.target)) return;
      if (toggleBtn && (ev.target === toggleBtn || toggleBtn.contains(ev.target))) return;
      close();
      collapse();
    });

    /* 详情页打开时工作台整体淡出，搜索也一并收起 */
    root.addEventListener('hashchange', function () { close(); collapse(); });
  }

  function init(opt) {
    opt = opt || {};
    onPick = opt.onPick;
    input = doc.getElementById('searchInput');
    list = doc.getElementById('searchList');
    if (!input || !list) return false;
    wrap = input.closest('.bench-search');
    bench = doc.querySelector('.bench');
    toggleBtn = doc.getElementById('sToggle');
    bind();
    return true;
  }

  root.SEARCH = { init: init, close: close };
})(window, document);
