﻿/* ============================================================
   liuyao.js · 铜钱起卦（六爻）
   点右下角「起卦」，掷三次铜钱成一爻，六爻自下而上成卦。
   三背为老阳(9)、两背一字为少阴(8)、一背两字为少阳(7)、三字为老阴(6)，
   老阳老阴为动爻，动则生变卦。本卦与变卦各出卦名与卦辞。

   不依赖 app.js，独立模块；对外 window.LIUYAO = { open, close, toggle, isOpen }
   ============================================================ */
(function (root, doc) {
  'use strict';

  const $ = id => doc.getElementById(id);

  /* ---------------- 六十四卦 ---------------- */
  /* 三爻从下往上，1 阳 0 阴 */
  const TRI_BITS = ['111', '110', '101', '100', '011', '010', '001', '000'];
  /* 行 = 下卦，列 = 上卦，行列顺序同为 乾 兑 离 震 巽 坎 艮 坤 */
  const GUA = [
    ['乾为天', '泽天夬', '火天大有', '雷天大壮', '风天小畜', '水天需', '山天大畜', '地天泰'],
    ['天泽履', '兑为泽', '火泽睽', '雷泽归妹', '风泽中孚', '水泽节', '山泽损', '地泽临'],
    ['天火同人', '泽火革', '离为火', '雷火丰', '风火家人', '水火既济', '山火贲', '地火明夷'],
    ['天雷无妄', '泽雷随', '火雷噬嗑', '震为雷', '风雷益', '水雷屯', '山雷颐', '地雷复'],
    ['天风姤', '泽风大过', '火风鼎', '雷风恒', '巽为风', '水风井', '山风蛊', '地风升'],
    ['天水讼', '泽水困', '火水未济', '雷水解', '风水涣', '坎为水', '山水蒙', '地水师'],
    ['天山遁', '泽山咸', '火山旅', '雷山小过', '风山渐', '水山蹇', '艮为山', '地山谦'],
    ['天地否', '泽地萃', '火地晋', '雷地豫', '风地观', '水地比', '山地剥', '坤为地']
  ];

  const JUDGE = {
    '乾为天': '元亨利贞。大吉 · 刚健不息，自强日新',
    '坤为地': '元亨，利牝马之贞。吉 · 厚德载物，顺势而承',
    '水雷屯': '元亨利贞，勿用有攸往。艰 · 事在草创，宜守不宜进',
    '山水蒙': '亨。匪我求童蒙，童蒙求我。平 · 蒙昧初开，宜求师问',
    '水天需': '有孚，光亨，贞吉。吉 · 云上于天，需时而动',
    '天水讼': '有孚窒惕，中吉终凶。凶 · 争讼之象，宜和解退让',
    '地水师': '贞，丈人吉，无咎。平 · 用众之道，在纪律与正名',
    '水地比': '吉。原筮元永贞，无咎。吉 · 亲比相辅，宜择善而从',
    '风天小畜': '亨。密云不雨，自我西郊。平 · 力量未足，宜积聚待时',
    '天泽履': '履虎尾，不咥人，亨。平 · 如履虎尾，谨慎则安',
    '地天泰': '小往大来，吉亨。大吉 · 天地交而万物通',
    '天地否': '否之匪人，不利君子贞。凶 · 天地不交，宜守正待时',
    '天火同人': '同人于野，亨。吉 · 与人同心，宜结伴共事',
    '火天大有': '元亨。大吉 · 盛大丰有，宜守成不骄',
    '地山谦': '亨，君子有终。吉 · 谦尊而光，卑而不可逾',
    '雷地豫': '利建侯行师。吉 · 顺时而动，宜举事',
    '泽雷随': '元亨利贞，无咎。吉 · 随时之义，宜随善而从',
    '山风蛊': '元亨，利涉大川。平 · 积弊待治，宜整饬旧事',
    '地泽临': '元亨利贞，至于八月有凶。吉 · 阳气渐长，宜进取',
    '风地观': '盥而不荐，有孚颙若。平 · 观民设教，宜静察',
    '火雷噬嗑': '亨，利用狱。平 · 咬合去梗，宜决断明罚',
    '山火贲': '亨，小利有攸往。平 · 文饰之美，宜修饰不宜大动',
    '山地剥': '不利有攸往。凶 · 剥落之象，宜止不宜行',
    '地雷复': '亨。出入无疾，朋来无咎。吉 · 一阳来复，宜回头',
    '天雷无妄': '元亨利贞，其匪正有眚。平 · 无妄而行，宜守本分',
    '山天大畜': '利贞，不家食吉。吉 · 大有蓄积，宜养贤待用',
    '山雷颐': '贞吉。观颐，自求口实。吉 · 颐养之道，宜节饮食慎言语',
    '泽风大过': '栋桡，利有攸往。凶 · 栋梁将折，宜减负',
    '坎为水': '习坎，有孚，维心亨。凶 · 重险之象，宜守正不乱',
    '离为火': '利贞，亨。吉 · 明两作离，宜附丽光明',
    '泽山咸': '亨，利贞，取女吉。吉 · 感应相通，宜以诚动人',
    '雷风恒': '亨，无咎，利贞。吉 · 恒久之道，宜守常不变',
    '天山遁': '亨，小利贞。平 · 遁世无闷，宜退避全身',
    '雷天大壮': '利贞。吉 · 大壮之时，宜止于礼',
    '火地晋': '康侯用锡马蕃庶。吉 · 明出地上，宜进而受赏',
    '地火明夷': '利艰贞。凶 · 明入地中，宜藏晦守拙',
    '风火家人': '利女贞。吉 · 齐家之道，宜正内',
    '火泽睽': '小事吉。平 · 睽违之象，宜求同存异',
    '水山蹇': '利西南，不利东北。凶 · 见险而止，宜反身修德',
    '雷水解': '利西南，无所往。吉 · 险难将解，宜速决',
    '山泽损': '有孚，元吉。平 · 损下益上，宜减损求益',
    '风雷益': '利有攸往，利涉大川。大吉 · 损上益下，宜进取',
    '泽天夬': '扬于王庭，孚号有厉。平 · 决断之象，宜果而慎',
    '天风姤': '女壮，勿用取女。平 · 不期而遇，宜防微杜渐',
    '泽地萃': '亨。王假有庙。吉 · 萃聚之象，宜合众',
    '地风升': '元亨，用见大人。吉 · 柔以时升，宜渐进',
    '泽水困': '亨，贞，大人吉。凶 · 困而不失其所亨，宜忍耐',
    '水风井': '改邑不改井，无丧无得。平 · 井养不穷，宜守本业',
    '泽火革': '己日乃孚，元亨利贞。吉 · 革故鼎新，宜顺时而变',
    '火风鼎': '元吉，亨。大吉 · 鼎新之象，宜更新图远',
    '震为雷': '亨。震来虩虩，笑言哑哑。平 · 震惊百里，宜警醒',
    '艮为山': '艮其背，不获其身。平 · 时止则止，宜静止',
    '风山渐': '女归吉，利贞。吉 · 渐进之象，宜循序渐进',
    '雷泽归妹': '征凶，无攸利。凶 · 归妹之象，宜慎婚慎动',
    '雷火丰': '亨，王假之，勿忧。吉 · 丰大之象，宜日中守成',
    '火山旅': '小亨，旅贞吉。平 · 羁旅在外，宜谨慎谦和',
    '巽为风': '小亨，利有攸往。平 · 随风巽入，宜顺以申命',
    '兑为泽': '亨，利贞。吉 · 丽泽相兑，宜和悦讲习',
    '风水涣': '亨。王假有庙。吉 · 涣散之象，宜聚人心',
    '水泽节': '亨。苦节不可贞。平 · 节制之道，宜有度',
    '风泽中孚': '豚鱼吉，利涉大川。吉 · 中孚诚信，宜以诚感人',
    '雷山小过': '亨，利贞，可小事。平 · 小有过越，宜小事不宜大',
    '水火既济': '亨小，利贞，初吉终乱。吉 · 事已成，宜守成防变',
    '火水未济': '亨。小狐汔济，濡其尾。平 · 事未成，宜慎终如始'
  };

  const CN = ['', '二', '三', '四', '五', '六'];
  /* 六格占位：自下而上 */
  const POS = ['初', '二', '三', '四', '五', '上'];

  /* ---------------- 状态 ---------------- */
  let yaos = [];          /* [{ sum, yin, dong }] 自下而上 */
  let busy = false;
  let built = false;
  const els = {};

  /* ---------------- 工具 ---------------- */
  function yaoName(i, yin) {
    const num = yin ? '六' : '九';
    if (i === 0) return '初' + num;
    if (i === 5) return '上' + num;
    return num + CN[i];
  }

  function guaOf(list) {
    const b = k => (list[k].yin ? '0' : '1');
    const low = b(0) + b(1) + b(2);
    const up = b(3) + b(4) + b(5);
    return GUA[TRI_BITS.indexOf(low)][TRI_BITS.indexOf(up)];
  }

  function sumText(s) {
    if (s === 6) return '老阴';
    if (s === 7) return '少阳';
    if (s === 8) return '少阴';
    return '老阳';
  }

  /* ---------------- 构建 DOM ---------------- */
  function build() {
    if (built) return;
    const layer = $('liuyao');
    if (!layer) return;

    els.layer = layer;
    els.panel = $('lyPanel');
    els.coins = [$('lyC0'), $('lyC1'), $('lyC2')];
    els.yaoBox = $('lyYao');
    els.res = $('lyRes');
    els.go = $('lyGo');
    els.sub = $('lySub');
    els.stage = $('lyStage');

    /* 六行爻 */
    let html = '';
    for (let i = 0; i <= 5; i++) {
      html += '<div class="ly-line" data-i="' + i + '">' +
              '<span class="ly-nm">' + POS[i] + '</span>' +
              '<i class="ly-bar"></i>' +
              '<span class="ly-mark"></span>' +
              '</div>';
    }
    els.yaoBox.innerHTML = html;

    /* 事件 */
    $('lyClose').addEventListener('click', close);
    els.go.addEventListener('click', toss);

    /* 点铜钱也能掷 */
    els.coins.forEach(function (c) {
      if (c) c.addEventListener('click', function () { if (!busy) toss(); });
    });

    layer.addEventListener('click', function (e) {
      if (e.target === layer) close();
    });

    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && layer.classList.contains('on')) close();
    });

    built = true;
  }

  /* ---------------- 开合 ---------------- */
  function open() {
    build();
    if (!els.layer) return;
    if (window.SET_PAUSE) window.SET_PAUSE('liuyao', true);
    reset();
    els.layer.classList.add('on');
    els.layer.setAttribute('aria-hidden', 'false');
  }

  function close() {
    if (!els.layer) return;
    if (window.SET_PAUSE) window.SET_PAUSE('liuyao', false);
    els.layer.classList.remove('on');
    els.layer.setAttribute('aria-hidden', 'true');
  }

  function toggle() {
    if (!els.layer) build();
    if (!els.layer) return;
    if (els.layer.classList.contains('on')) close(); else open();
  }

  function isOpen() {
    return !!(els.layer && els.layer.classList.contains('on'));
  }

  /* ---------------- 复位 ---------------- */
  function reset() {
    yaos = [];
    busy = false;
    els.res.innerHTML = '';
    els.res.classList.remove('on');
    els.go.disabled = false;
    els.go.textContent = '掷 卦';
    els.go.classList.remove('again');
    els.sub.textContent = '静心默念所问之事，掷三次铜钱为一爻';
    els.panel.classList.remove('done');

    els.coins.forEach(function (c) {
      if (!c) return;
      c.classList.remove('yang', 'yin', 'spin', 'settle');
      const inner = c.querySelector('.ly-inner');
      if (inner) {
        inner.style.transition = 'none';
        inner.style.transform = 'rotateY(0deg)';
      }
    });

    [].forEach.call(els.yaoBox.children, function (row) {
      row.classList.remove('set', 'yin', 'dong');
      row.querySelector('.ly-nm').textContent = POS[+row.dataset.i];
      row.querySelector('.ly-mark').textContent = '';
    });
  }

  /* ---------------- 掷一爻 ---------------- */
  function toss() {
    if (busy) return;
    if (yaos.length >= 6) reset();

    busy = true;
    els.go.disabled = true;
    els.sub.textContent = '第 ' + (yaos.length + 1) + ' 爻';

    const vals = [0, 1, 2].map(function () {
      return Math.random() < 0.5 ? 2 : 3;   /* 2 字（阴面）  3 背（阳面） */
    });

    /* 先复位，再翻转 */
    els.coins.forEach(function (c, i) {
      if (!c) return;
      c.classList.remove('yang', 'yin', 'settle');
      const inner = c.querySelector('.ly-inner');
      if (!inner) return;
      inner.style.transition = 'none';
      inner.style.transform = 'rotateY(0deg)';
    });

    root.requestAnimationFrame(function () {
      els.coins.forEach(function (c, i) {
        if (!c) return;
        const inner = c.querySelector('.ly-inner');
        if (!inner) return;
        const showBack = vals[i] === 3;          /* 阳面朝外 */
        const spin = 720 + (showBack ? 180 : 0);
        inner.style.transition = 'transform .82s cubic-bezier(.22,.9,.24,1)';
        setTimeout(function () {
          inner.style.transform = 'rotateY(' + spin + 'deg)';
          c.classList.add('spin');
        }, i * 90);
      });
    });

    setTimeout(function () {
      els.coins.forEach(function (c, i) {
        if (!c) return;
        c.classList.remove('spin');
        c.classList.add('settle', vals[i] === 3 ? 'yang' : 'yin');
      });

      const sum = vals[0] + vals[1] + vals[2];
      const yin = sum === 6 || sum === 8;
      const dong = sum === 6 || sum === 9;

      yaos.push({ sum: sum, yin: yin, dong: dong });
      paintYao(yaos.length - 1);

      els.sub.textContent = '背 ' + vals.filter(function (v) { return v === 3; }).length +
                            ' · 字 ' + vals.filter(function (v) { return v === 2; }).length +
                            ' → ' + sumText(sum) + (dong ? '（动）' : '');

      busy = false;

      if (yaos.length >= 6) {
        setTimeout(finish, 420);
      } else {
        els.go.disabled = false;
        els.sub.textContent += '，第 ' + (yaos.length + 1) + ' 爻';
      }
    }, 760 + 180);
  }

  function paintYao(i) {
    const row = els.yaoBox.querySelector('[data-i="' + i + '"]');
    if (!row) return;
    const y = yaos[i];
    row.classList.add('set');
    row.classList.toggle('yin', y.yin);
    row.classList.toggle('dong', y.dong);
    row.querySelector('.ly-nm').textContent = yaoName(i, y.yin);
    row.querySelector('.ly-mark').textContent = y.dong ? (y.yin ? '×' : '○') : '';
  }

  /* ---------------- 成卦 ---------------- */
  function finish() {
    const ben = guaOf(yaos);
    const dongIdx = [];
    yaos.forEach(function (y, i) { if (y.dong) dongIdx.push(i); });

    let bian = null;
    if (dongIdx.length) {
      const flip = yaos.map(function (y) { return { yin: y.dong ? !y.yin : y.yin }; });
      bian = guaOf(flip);
    }

    let h = '<div class="ly-gua">';
    h += '<span class="ly-tag">本卦</span>';
    h += '<h3 class="ly-name">' + ben + '</h3>';
    h += '<p class="ly-judge">' + (JUDGE[ben] || '') + '</p>';

    if (dongIdx.length) {
      h += '<div class="ly-dong">动爻 ' +
           dongIdx.map(function (i) { return yaoName(i, yaos[i].yin); }).join(' · ') +
           '</div>';
      h += '</div><div class="ly-arrow">↓</div><div class="ly-gua ly-gua-bian">';
      h += '<span class="ly-tag">变卦</span>';
      h += '<h3 class="ly-name">' + bian + '</h3>';
      h += '<p class="ly-judge">' + (JUDGE[bian] || '') + '</p>';
    } else {
      h += '<div class="ly-dong">六爻皆静，无变卦 · 守本卦而行</div>';
    }
    h += '</div>';

    els.res.innerHTML = h;
    els.res.classList.add('on');
    els.panel.classList.add('done');
    els.go.textContent = '再摇一卦';
    els.go.disabled = false;
    els.sub.textContent = '卦已成';

    /* 存进账号的卦历：未登录时 ACCOUNT.saveCast 自己会跳过 */
    if (root.ACCOUNT && root.ACCOUNT.saveCast) {
      const vals = yaos.map(function (y) {
        return y.yin ? (y.dong ? 6 : 8) : (y.dong ? 9 : 7);
      });
      root.ACCOUNT.saveCast({
        lines: vals.join(','),
        guaName: ben,
        bianName: bian || ''
      });
    }
  }

  root.LIUYAO = {
    open: open, close: close, toggle: toggle, isOpen: isOpen,
    /* 图鉴要按 8×8 铺卦、点开看卦辞，所以把这两张表一并给出 */
    GUA: GUA, JUDGE: JUDGE
  };

  /* 入口按钮在脚本加载时立刻绑定，不能等 build() */
  function boot() {
    const b = $('lyBtn');
    if (b) b.addEventListener('click', toggle);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();

})(window, document);
