/* ============================================================
   pause.js · 遮挡暂停
   详情页、起卦面板这些全屏层打开时，盘面被整个盖住，
   各模块的 rAF 循环空转只会白烧 CPU。这里用一个引用计数开关，
   谁打开谁登记，全部关掉才恢复，避免互相覆盖。
   对外：window.SCENE_PAUSED（只读布尔）、window.SET_PAUSE(key, on)
   ============================================================ */
(function (root) {
  'use strict';
  const holders = new Set();
  root.SCENE_PAUSED = false;
  root.SET_PAUSE = function (key, on) {
    if (on) holders.add(key); else holders.delete(key);
    root.SCENE_PAUSED = holders.size > 0;
  };
})(window);
