/* ==========================================================================
   干支 · 年柱 / 月柱 / 日柱
   --------------------------------------------------------------------------
   年柱：以「立春」交节时刻为界，不是元旦。
   月柱：以「节」为界（立春→寅、惊蛰→卯 … 大雪→子、小寒→丑）。
        这里直接借用 SOLAR 算出的交节时刻，所以和盘面上的节气是同一套。
   日柱：儒略日数 JDN，序号 = (JDN + 49) mod 60。
        校验：2026-12-05 的 JDN = 2461380 → 49 → 癸丑日（与多家万年历一致）。

   用法：
     GANZHI.now()              → { year, month, day, short, full, animal }
     GANZHI.now(new Date(...)) → 指定某天
   ========================================================================== */
(function (g) {
  const GAN = '甲乙丙丁戊己庚辛壬癸';
  const ZHI = '子丑寅卯辰巳午未申酉戌亥';
  const ANI = '鼠牛虎兔龙蛇马羊猴鸡狗猪';

  /* 公历 → 儒略日数（该日正午的整数） */
  function jdn(y, m, d) {
    const a = Math.floor((14 - m) / 12), yy = y + 4800 - a, mm = m + 12 * a - 3;
    return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4)
         - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
  }
  const n60 = v => ((v % 60) + 60) % 60;

  function dayOf(date) {
    const n = n60(jdn(date.getFullYear(), date.getMonth() + 1, date.getDate()) + 49);
    return { n: n, g: GAN[n % 10], z: ZHI[n % 12] };
  }

  function yearOf(date) {
    const y = date.getFullYear();
    let gy = y;
    if (g.SOLAR && g.SOLAR.timeOf) {
      const lc = g.SOLAR.timeOf(y, 3);              /* 3 = 立春 */
      if (date.getTime() < lc.getTime()) gy = y - 1;
    } else if (date.getMonth() < 1) {
      gy = y - 1;
    }
    const n = n60(gy - 4);
    return { n: n, g: GAN[n % 10], z: ZHI[n % 12], ani: ANI[n % 12], solarYear: gy };
  }

  function monthOf(date) {
    const yr = yearOf(date);
    let j = 23;                                     /* 兜底：大雪 */
    if (g.SOLAR && g.SOLAR.scan) {
      const p = g.SOLAR.scan(date.getTime()).prev;
      if (p) {
        j = p.i;
        if (j % 2 === 0) j = (j + 23) % 24;         /* 偶数是「气」，月首是它前面那个「节」 */
      }
    }
    const branch = ((j - 3) / 2 + 2 + 12) % 12;     /* 立春(3) → 寅 */
    const firstGan = (GAN.indexOf(yr.g) % 5) * 2 + 2;  /* 五虎遁：丙年正月建庚寅 */
    const gan = (firstGan + ((branch - 2 + 12) % 12)) % 10;
    return { g: GAN[gan], z: ZHI[branch], branch: branch };
  }

  function now(when) {
    const d = when ? new Date(when) : new Date();
    const y = yearOf(d), m = monthOf(d), dd = dayOf(d);
    return {
      year: y, month: m, day: dd,
      animal: y.ani,
      short: y.g + y.z + ' · ' + m.g + m.z + ' · ' + dd.g + dd.z,
      full: y.g + y.z + '年（' + y.ani + '）' + m.g + m.z + '月 ' + dd.g + dd.z + '日'
    };
  }

  g.GANZHI = { now: now, dayOf: dayOf, yearOf: yearOf, monthOf: monthOf, jdn: jdn };

  /* ---------- 填到界面上（信息卡一行 + 详情页 meta） ---------- */
  function paint() {
    const gz = now();
    const a = document.getElementById('gzText');
    if (a) a.textContent = gz.short;
    const b = document.getElementById('dGZ');
    if (b) b.textContent = gz.year.g + gz.year.z + '年 ' + gz.month.g + gz.month.z + '月 ' + gz.day.g + gz.day.z + '日';
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', paint);
    } else {
      paint();
    }
    setInterval(paint, 1800e3);   /* 跨零点自动换日柱 */
  }

})(typeof window !== 'undefined' ? window : globalThis);
