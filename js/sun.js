/* ============================================================
   sun.js · 日出 / 日落 / 昼长 / 正午太阳高度角
   算法：NOAA Solar Calculator 简化式（含大气折射修正 90.833°）
   输入：Date、纬度、经度；输出北京时间（UTC+8）的分秒
   说明：中国全境用东八区，中央经线 120°E，经度差会平移日出日落
   ============================================================ */
(function () {
  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;

  /* 年内日序：1 月 1 日 = 1（含当日小数，0.5 表示正午） */
  function dayOfYear(d) {
    const start = Date.UTC(d.getFullYear(), 0, 1);
    const now = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
    return (now - start) / 864e5 + 1;
  }

  /* 太阳赤纬（弧度）与均时差（分钟） */
  function solarGeo(n) {
    const g = (2 * Math.PI / 365.24) * (n - 1 + 0.5);
    const decl = 0.006918
      - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g)
      - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
      - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const eot = 229.18 * (0.000075
      + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
      - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    return { decl, eot };
  }

  const pad2 = v => (v < 10 ? '0' : '') + v;

  /* 分钟数 -> "HH:MM" */
  function clock(min) {
    if (!isFinite(min)) return '--:--';
    let m = Math.round(((min % 1440) + 1440) % 1440);
    return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
  }

  /* 分钟数 -> "10h35m" */
  function span(min) {
    if (!isFinite(min)) return '--';
    const m = Math.round(min);
    return Math.floor(m / 60) + 'h' + pad2(m % 60) + 'm';
  }

  /**
   * 某一天的日照信息
   * @param {Date} date
   * @param {number} lat 纬度（北正）
   * @param {number} lon 经度（东正）
   */
  function dayInfo(date, lat, lon) {
    const n = dayOfYear(date);
    const { decl, eot } = solarGeo(n);
    const phi = lat * RAD;

    /* 时角：日出日落时太阳中心在地平线下 0.833° */
    const cosH = (Math.cos(90.833 * RAD) - Math.sin(phi) * Math.sin(decl)) /
                 (Math.cos(phi) * Math.cos(decl));

    /* 应用经度与均时差，换算到北京时间 */
    const noonUTC = 720 - 4 * lon - eot;      /* 太阳正午（UTC 分钟） */
    const noonBJ = noonUTC + 480;

    let sunrise = NaN, sunset = NaN, dayLen = NaN;
    if (cosH > 1) {                            /* 极夜 */
      dayLen = 0;
    } else if (cosH < -1) {                    /* 极昼 */
      dayLen = 1440;
    } else {
      const H = Math.acos(cosH) * DEG;         /* 时角（度） */
      dayLen = 8 * H;                          /* 昼长（分钟） */
      sunrise = noonBJ - 4 * H;
      sunset = noonBJ + 4 * H;
    }

    return {
      sunrise, sunset, dayLen, noonBJ,
      noonAlt: 90 - Math.abs(lat - decl * DEG),  /* 正午太阳高度角（度） */
      decl: decl * DEG,
      doy: n,
      sunriseText: clock(sunrise),
      sunsetText: clock(sunset),
      dayLenText: span(dayLen),
      noonAltText: (90 - Math.abs(lat - decl * DEG)).toFixed(1) + '°'
    };
  }

  /* 全年采样：给曲线用 */
  function yearCurve(year, lat, lon, step) {
    step = step || 1;
    const out = [];
    const d = new Date(year, 0, 1, 12, 0, 0);
    const days = ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0) ? 366 : 365;
    for (let n = 1; n <= days; n += step) {
      d.setMonth(0, n);
      const info = dayInfo(d, lat, lon);
      out.push({ n, dayLen: info.dayLen / 60, alt: info.noonAlt });
    }
    return out;
  }

  window.SUN = { dayInfo, yearCurve, solarGeo, dayOfYear, clock, span, pad2 };
})();
