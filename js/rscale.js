/* ============================================================
   rscale.js · 画布分辨率上限
   全屏后视口面积是分屏窗口的三倍多，各层 2D 画布若还按
   min(dpr, 1.5) 分配像素，六层叠下来就是三倍多的填充量，
   主线程立刻打满、掉帧明显。
   这里按「单层像素总量上限」反算 dpr：
   小窗口照旧原分辨率，全屏时自动降采样到刚好够清晰。
   对外：window.RENDER_DPR(maxPx, minDpr)
   ============================================================ */
(function (root) {
  'use strict';
  root.RENDER_DPR = function (maxPx, minDpr) {
    const base = Math.min(1.5, root.devicePixelRatio || 1);
    const area = (root.innerWidth || 1) * (root.innerHeight || 1);
    const cap = maxPx || 1.8e6;
    const floor = minDpr || 0.85;
    if (area * base * base <= cap) return base;
    return Math.max(floor, Math.sqrt(cap / area));
  };
  /* 全屏切换时浏览器会连发几十条 resize，每条都重建一次画布，
     一次全屏能卡上好几百毫秒。这里按帧合并：一帧最多执行一次，
     尺寸没变就完全跳过。 */
  root.ON_RESIZE = function (fn) {
    let raf = 0, lw = root.innerWidth, lh = root.innerHeight;
    root.addEventListener('resize', function () {
      if (raf) return;
      raf = root.requestAnimationFrame(function () {
        raf = 0;
        const w = root.innerWidth, h = root.innerHeight;
        if (w === lw && h === lh) return;
        lw = w; lh = h;
        fn();
      });
    });
  };
})(window);
