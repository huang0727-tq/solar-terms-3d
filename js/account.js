/* ============================================================
   account.js · 账号与我的卦历
   纯原生实现，不依赖任何库。对外 window.ACCOUNT：
     user          当前用户（未登录为 null）
     open(tab)     打开登录 / 注册弹窗
     saveCast(o)   把一卦存到账号下（未登录时静默跳过）
     refresh()     重新拉一次登录态
   后端不可用时（例如纯静态托管）自动降级为提示，不影响盘面。
   ============================================================ */
(function (root, doc) {
  'use strict';

  var user = null;
  var offline = false;
  var busy = false;
  var tab = 'login';
  var lastFocus = null;

  function $(id) { return doc.getElementById(id); }

  /* 线上：页面在 GitHub Pages，接口跑在阿里云函数计算，跨域访问 */
  /* 云端函数计算已停用（作业改为本机 node server.js 演示）。
     线上 GitHub Pages 只作展示，登录入口在本机以外自动隐藏。 */
  var FC_API = '';
  var API_BASE = (location.hostname === '127.0.0.1' || location.hostname === 'localhost') ? '' : FC_API;

  function api(path, opt) {
    opt = opt || {};
    return fetch(API_BASE + path, {
      method: opt.method || 'GET',
      headers: opt.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opt.body ? JSON.stringify(opt.body) : undefined,
      credentials: 'include',
      cache: 'no-store'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw new Error(d && d.error ? d.error : '请求失败（' + r.status + '）');
        return d;
      });
    });
  }

  function pause(on) {
    if (root.SET_PAUSE) root.SET_PAUSE('account', on);
  }

  /* ---------------- 登录态 ---------------- */

  function paint() {
    var b = $('bUser'), n = $('bUserName');
    if (!b) return;
    if (user) {
      b.classList.add('on');
      b.title = '我的卦历';
      if (n) n.textContent = user.nickname || user.username;
    } else {
      b.classList.remove('on');
      b.title = '登录 / 注册';
      if (n) n.textContent = '登录';
    }
  }

  function setUser(u) {
    user = u || null;
    paint();
    if (user) fillMenu();
  }

  function refresh(retried) {
    return api('/api/auth/me').then(function (d) {
      offline = false;
      setUser(d.user);
      return user;
    }).catch(function () {
      /* 云端函数会冷启动（首次约 7 秒），超时一次不代表没有后端：
         隔 1.2 秒再试一遍，还不行才真正降级。 */
      if (!retried && API_BASE) {
        return new Promise(function (res) { setTimeout(res, 1200); })
          .then(function () { return refresh(true); });
      }
      offline = true;
      setUser(null);
      return null;
    });
  }

  /* ---------------- 弹窗通用 ---------------- */

  function openLayer(el) {
    if (!el) return;
    lastFocus = doc.activeElement;
    el.classList.add('on');
    el.setAttribute('aria-hidden', 'false');
    pause(true);
    doc.body.classList.add('layer-open');
  }

  function closeLayer(el) {
    if (!el) return;
    el.classList.remove('on');
    el.setAttribute('aria-hidden', 'true');
    pause(false);
    if (!doc.querySelector('.layer-open-mark')) doc.body.classList.remove('layer-open');
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
  }

  function closeAuth() { closeLayer($('authLayer')); }

  function openAuth(which) {
    if (offline) {
      /* 连不上后端：线上多半是函数在冷启动，本地才是真没有服务 */
      setTab('login');
      openLayer($('authLayer'));
      if (API_BASE) {
        showErr('云端接口正在唤醒（首次约需 7 秒），稍等一下再点一次');
        refresh().then(function () {
          if (!offline) {
            var e = $('auErr');
            if (e) { e.textContent = ''; e.classList.remove('on'); }
          }
        });
      } else {
        showErr('当前是纯静态部署，登录需要本地服务：node server.js 后访问 127.0.0.1:8787');
        var sub = $('auSubmit');
        if (sub) sub.disabled = true;
      }
      return;
    }
    setTab(which || 'login');
    var err = $('auErr');
    if (err) { err.textContent = ''; err.classList.remove('on'); }
    openLayer($('authLayer'));
    var first = $('auForm') && $('auForm').querySelector('input[name="username"]');
    if (first) setTimeout(function () { try { first.focus(); } catch (e) {} }, 60);
  }

  function setTab(which) {
    tab = which === 'reg' ? 'reg' : 'login';
    var tabs = doc.querySelectorAll('.au-tabs button');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('on', tabs[i].dataset.tab === tab);
    }
    var nick = $('auNickWrap');
    if (nick) nick.hidden = tab !== 'reg';
    var t = $('auTitle'), d = $('auDesc'), s = $('auSubmit');
    if (t) t.textContent = tab === 'reg' ? '注 册' : '登 录';
    if (d) d.textContent = tab === 'reg'
      ? '注册后，起卦记录会存进你的账号'
      : '登录后可以保存和回看自己的卦';
    if (s) s.textContent = tab === 'reg' ? '注册并进入' : '进入';
    var pwd = $('auForm') && $('auForm').querySelector('input[name="password"]');
    if (pwd) pwd.autocomplete = tab === 'reg' ? 'new-password' : 'current-password';
    var sub2 = $('auSubmit');
    if (sub2 && !offline) sub2.disabled = false;
  }

  function showErr(msg) {
    var el = $('auErr');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('on');
  }

  /* ---------------- 提交 ---------------- */

  function submit(ev) {
    if (ev) ev.preventDefault();
    if (busy) return;

    var f = $('auForm');
    if (!f) return;
    var username = (f.username.value || '').trim();
    var password = f.password.value || '';
    var nickname = tab === 'reg' ? (f.nickname.value || '').trim() : '';

    var el = $('auErr');
    if (el) { el.textContent = ''; el.classList.remove('on'); }

    if (!username) return showErr('请填写用户名');
    if (!password) return showErr('请填写密码');
    if (tab === 'reg' && password.length < 6) return showErr('密码至少 6 位');

    busy = true;
    var btn = $('auSubmit');
    if (btn) { btn.disabled = true; btn.textContent = tab === 'reg' ? '注册中…' : '登录中…'; }

    var path = tab === 'reg' ? '/api/auth/register' : '/api/auth/login';
    var body = tab === 'reg'
      ? { username: username, password: password, nickname: nickname }
      : { username: username, password: password };

    api(path, { method: 'POST', body: body }).then(function (d) {
      offline = false;
      setUser(d.user);
      f.reset();
      closeAuth();
    }).catch(function (e) {
      showErr(e.message || '出错了');
    }).then(function () {
      busy = false;
      if (btn) { btn.disabled = false; btn.textContent = tab === 'reg' ? '注册并进入' : '进入'; }
    });
  }

  /* ---------------- 用户菜单 ---------------- */

  function fillMenu() {
    var n = $('umName'), u = $('umUser');
    if (n) n.textContent = user ? (user.nickname || user.username) : '';
    if (u) u.textContent = user ? '@' + user.username : '';
  }

  function toggleMenu(force) {
    var m = $('userMenu'), b = $('bUser');
    if (!m || !b) return;
    var want = typeof force === 'boolean' ? force : !m.classList.contains('on');
    if (!want) { m.classList.remove('on'); return; }

    fillMenu();
    m.classList.add('on');
    var r = b.getBoundingClientRect();
    var w = m.offsetWidth || 206;
    var left = Math.min(root.innerWidth - w - 10, Math.max(10, r.right - w));
    m.style.left = left + 'px';
    m.style.top = (r.bottom + 8) + 'px';
  }

  function logout() {
    toggleMenu(false);
    api('/api/auth/logout', { method: 'POST' }).catch(function () {}).then(function () {
      setUser(null);
      var body = $('ctBody');
      if (body) body.innerHTML = '<div class="ct-empty">已退出登录</div>';
    });
  }

  /* ---------------- 我的卦历 ---------------- */

  function fmt(at) {
    var d = new Date(at);
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return {
      date: p(d.getMonth() + 1) + '.' + p(d.getDate()),
      time: p(d.getHours()) + ':' + p(d.getMinutes())
    };
  }

  function renderCasts(lists) {
    var body = $('ctBody');
    if (!body) return;
    if (!lists || !lists.length) {
      body.innerHTML = '<div class="ct-empty">还没有存过卦<br>摇一卦，卦成后会自动记在这里</div>';
      return;
    }
    var h = '';
    lists.forEach(function (c) {
      var t = fmt(c.at);
      h += '<div class="ct-item" data-id="' + c.id + '">' +
             '<div class="ct-when">' + t.date + '<br>' + t.time + '</div>' +
             '<div class="ct-gua">' +
               '<b>' + esc(c.guaName || '未名') + '</b>' +
               (c.bianName ? '<i>变 · ' + esc(c.bianName) + '</i>' : '<i>六爻皆静</i>') +
             '</div>' +
             '<button class="ct-del" type="button" title="删除这一条" aria-label="删除这一条">×</button>' +
           '</div>';
    });
    body.innerHTML = h;
    var dels = body.querySelectorAll('.ct-del');
    for (var i = 0; i < dels.length; i++) {
      dels[i].addEventListener('click', function (ev) {
        var item = ev.currentTarget.closest('.ct-item');
        if (!item) return;
        var id = item.dataset.id;
        api('/api/casts/' + id, { method: 'DELETE' }).then(function () {
          item.parentNode && item.parentNode.removeChild(item);
          if (!body.querySelector('.ct-item')) {
            body.innerHTML = '<div class="ct-empty">还没有存过卦<br>摇一卦，卦成后会自动记在这里</div>';
          }
        }).catch(function () {});
      });
    }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function openCasts() {
    toggleMenu(false);
    if (!user) { openAuth('login'); return; }
    var body = $('ctBody');
    if (body) body.innerHTML = '<div class="ct-empty">读取中…</div>';
    openLayer($('castLayer'));
    api('/api/casts?limit=60').then(function (d) {
      renderCasts(d.lists);
    }).catch(function (e) {
      if (body) body.innerHTML = '<div class="ct-empty">' + esc(e.message) + '</div>';
    });
  }

  function saveCast(o) {
    if (!user || !o) return;
    api('/api/casts', {
      method: 'POST',
      body: { lines: o.lines, guaName: o.guaName, bianName: o.bianName, note: o.note }
    }).then(function () {
      /* 新存的卦立刻反映到图鉴，下次打开重新拉一次 */
      if (root.ATLAS) root.ATLAS.invalidate();
    }).catch(function () {});
  }

  /* ---------------- 事件 ---------------- */

  function bind() {
    var b = $('bUser');
    if (b) b.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (user) toggleMenu();
      else openAuth('login');
    });

    var x = $('auClose');
    if (x) x.addEventListener('click', closeAuth);
    var cx = $('ctClose');
    if (cx) cx.addEventListener('click', function () { closeLayer($('castLayer')); });

    var tabs = doc.querySelectorAll('.au-tabs button');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function (ev) {
        setTab(ev.currentTarget.dataset.tab);
        var err = $('auErr');
        if (err) { err.textContent = ''; err.classList.remove('on'); }
      });
    }

    var f = $('auForm');
    if (f) f.addEventListener('submit', submit);

    var u1 = $('umCasts'), u2 = $('umOut');
    if (u1) u1.addEventListener('click', openCasts);
    if (u2) u2.addEventListener('click', logout);

    /* 点空白处关闭 */
    ['authLayer', 'castLayer'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('click', function (ev) {
        if (ev.target === el) closeLayer(el);
      });
    });

    doc.addEventListener('click', function (ev) {
      var m = $('userMenu');
      if (!m || !m.classList.contains('on')) return;
      if (m.contains(ev.target)) return;
      if (ev.target.closest && ev.target.closest('#bUser')) return;
      toggleMenu(false);
    });

    doc.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      var al = $('authLayer'), cl = $('castLayer');
      if (al && al.classList.contains('on')) { closeAuth(); return; }
      if (cl && cl.classList.contains('on')) { closeLayer(cl); return; }
      toggleMenu(false);
    });

    root.addEventListener('resize', function () {
      var m = $('userMenu');
      if (m && m.classList.contains('on')) toggleMenu(true);
    });
  }

  root.ACCOUNT = {
    FC_API: FC_API,
    get user() { return user; },
    open: openAuth,
    closeMenu: function () { toggleMenu(false); },
    saveCast: saveCast,
    refresh: refresh
  };

  function boot() {
    bind();
    /* 没有后端又不是本机：隐藏登录入口，不让它点了才报错 */
    var isLocal = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
    if (!API_BASE && !isLocal) {
      var ub = $('bUser');
      if (ub) ub.style.display = 'none';
    }
    paint();
    refresh();
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();

})(window, document);
