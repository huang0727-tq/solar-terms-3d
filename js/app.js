/* 二十四节气 · 三维八卦盘 —— 主脚本
 * 结构：数据 → 三维盘面 → 交互 → 介绍页路由
 * three.js 用动态 import 引入，因此本页可直接双击用浏览器打开（file://）
 */
(function () {

  /* 三方库：three.js 有一份随项目部署的本地副本（vendor/three.module.js），
     安卓壳里直接用它，没网也能出盘面；本地拿不到再回落 CDN。
     桌面双击 file:// 打开时浏览器会拦本地 module，那种情况直接用 CDN。 */
  const THREE_LOCAL = '../vendor/three.module.js';
  const THREE_CDN = 'https://fastly.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

  function loadThree() {
    const useLocal = location.protocol !== 'file:' || /Android/i.test(navigator.userAgent || '');
    if (useLocal) {
      return import(THREE_LOCAL).catch(function () { return import(THREE_CDN); });
    }
    return import(THREE_CDN);
  }

  loadThree().then(run).catch(function (err) {
    console.error('[three.js 加载失败]', err);
    const fb = document.getElementById('fallback');
    const ld = document.getElementById('loader');
    if (ld) ld.classList.add('done');
    if (fb) fb.style.display = 'grid';
  });

  function run(THREE) {

/* ================= 二十四节气 ================= */
/* 数据来自 js/data.js（浏览器与本地服务共用同一份） */
const TERMS   = window.TERMS   || [];
const DETAILS = window.DETAILS || [];
const WEATHER = window.WEATHER || [];

const COL = { spring:0x6fbf9b, summer:0xdd7f5f, autumn:0xe0b153, winter:0x8fb4d9 };
const SEASON_KEY = i => (i === 0 || i >= 21 || i <= 2) ? 'winter'
  : (i <= 8) ? 'spring' : (i <= 14) ? 'summer' : 'autumn';
const SEASON_CN = { spring:'春', summer:'夏', autumn:'秋', winter:'冬' };
const SEASON_RGB = { spring:'111,191,155', summer:'221,127,95', autumn:'224,177,83', winter:'143,180,217' };

const AMB = {
  spring: { color:0xffc4d2, size:.115, count:300, vy:-.22, sway:.85,  swaySpeed:.9,  blend:THREE.NormalBlending,   op:.72 },
  summer: { color:0xffb066, size:.075, count:320, vy:.34,  sway:.5,   swaySpeed:1.6, blend:THREE.AdditiveBlending, op:.85 },
  autumn: { color:0xe8b45a, size:.105, count:320, vy:-.36, sway:1.25, swaySpeed:.7,  blend:THREE.NormalBlending,   op:.7  },
  winter: { color:0xdfeeff, size:.085, count:430, vy:-.5,  sway:.3,   swaySpeed:.8,  blend:THREE.AdditiveBlending, op:.9  }
};

const rad = d => d * Math.PI / 180;
const rnd = (a,b) => a + Math.random()*(b-a);

/* 高清屏（DPR 2 / 2.5）按原尺寸渲染等于四倍多的像素填充，盘面又是大面积透明混合 +
   ACES 色调映射，实测 1440×900 / DPR2 只能跑 28fps。上限压到 1.5（像素量降到 56%），
   肉眼看不出差别，帧率回满；高 DPI 本身有抗锯齿效果，MSAA 也就没必要开了。 */
const DPR_CAP = 2.4e6;
function fitDPR(){
  const base = Math.min(window.devicePixelRatio || 1, 1.5);
  const area = Math.max(1, innerWidth * innerHeight);
  if (area * base * base <= DPR_CAP) return base;
  return Math.max(1, Math.sqrt(DPR_CAP / area));
}
const DPR = fitDPR();

/* ================= 渲染器 ================= */
const canvas = document.getElementById('scene');
canvas.setAttribute('tabindex', '-1');   /* 只为接得住焦点，不进入 Tab 序列 */
let renderer;
try{
  renderer = new THREE.WebGLRenderer({ canvas, antialias:DPR <= 1.5, alpha:true, powerPreference:'high-performance' });
}catch(e){
  document.getElementById('fallback').style.display = 'grid';
  document.getElementById('loader').classList.add('done');
  throw e;
}
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, innerWidth/innerHeight, .1, 200);

scene.add(new THREE.AmbientLight(0x8fa8bd, 1.1));
const key = new THREE.DirectionalLight(0xffe3b8, 2.6); key.position.set(-7, 9, 8); scene.add(key);
const rim = new THREE.DirectionalLight(0x6fa8ff, 1.5); rim.position.set(7, -5, -6); scene.add(rim);
const fill = new THREE.PointLight(0xffe0b8, 14, 30); fill.position.set(0, 3.5, 9); scene.add(fill);
const keyLightTarget = new THREE.Color(0xdce9ff);

const TILT = -0.04;             // 默认俯仰角：盘面立起、正面看正圆
const TILT_MIN = -1.45;          // 最小：盘面近乎平铺，看到很扁的椭圆
const TILT_MAX = 0.06;           // 最大：盘面略微仰起（再往后就翻到背面了）
const dial = new THREE.Group();
dial.rotation.x = TILT;
dial.position.y = 0.3;
scene.add(dial);

/* ================= 贴图 ================= */
function softDot(){
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32,32,0,32,32,32);
  g.addColorStop(0,'rgba(255,255,255,1)');
  g.addColorStop(.35,'rgba(255,255,255,.7)');
  g.addColorStop(1,'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0,0,64,64);
  return new THREE.CanvasTexture(c);
}
const DOT = softDot();

function taijiTexture(){
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d');
  const cx = S/2, cy = S/2, R = S*0.47;
  x.clearRect(0,0,S,S);
  x.fillStyle = '#e9dcc2';
  x.beginPath(); x.arc(cx,cy,R,0,Math.PI*2); x.fill();
  const p = new Path2D(`M${cx},${cy-R} A${R},${R} 0 0 1 ${cx},${cy+R} A${R/2},${R/2} 0 0 0 ${cx},${cy} A${R/2},${R/2} 0 0 1 ${cx},${cy-R} Z`);
  x.fillStyle = '#0c141b'; x.fill(p);
  x.beginPath(); x.arc(cx, cy-R/2, R*0.135, 0, Math.PI*2); x.fillStyle = '#e9dcc2'; x.fill();
  x.beginPath(); x.arc(cx, cy+R/2, R*0.135, 0, Math.PI*2); x.fillStyle = '#0c141b'; x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function labelTexture(txt){
  const W = 512, H = 180;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.clearRect(0,0,W,H);
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = '500 118px "Noto Serif SC", serif';
  x.shadowColor = 'rgba(255,235,190,.55)';
  x.shadowBlur = 13;
  x.fillStyle = '#ffffff';
  x.fillText(txt, W/2, H/2 + 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function glowTexture(){
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(S/2,S/2,0,S/2,S/2,S/2);
  g.addColorStop(0,'rgba(216,181,106,.85)');
  g.addColorStop(.28,'rgba(216,181,106,.32)');
  g.addColorStop(.62,'rgba(216,181,106,.08)');
  g.addColorStop(1,'rgba(216,181,106,0)');
  x.fillStyle = g; x.fillRect(0,0,S,S);
  return new THREE.CanvasTexture(c);
}

/* ================= 盘体 ================= */
const GOLD = 0xd8b56a, CREAM = 0xefe6d3;
const metal = (color, o={}) => new THREE.MeshStandardMaterial({
  color, metalness:.75, roughness:.34, emissive:0x1a1305, emissiveIntensity:1, ...o
});
const flatMat = (color, opacity) => new THREE.MeshBasicMaterial({
  color, transparent:true, opacity, depthWrite:false, side:THREE.DoubleSide
});
function torus(r, tube, color = GOLD, op = 1, z = 0){
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 150),
    new THREE.MeshStandardMaterial({ color, metalness:.85, roughness:.3,
      emissive:color, emissiveIntensity:.16, transparent:op < 1, opacity:op }));
  m.position.z = z;
  dial.add(m);
  return m;
}

const base = new THREE.Mesh(
  new THREE.CylinderGeometry(5.0, 4.86, .16, 96, 1, false),
  new THREE.MeshStandardMaterial({ color:0x0b141b, metalness:.32, roughness:.74 })
);
base.rotation.x = Math.PI/2;
base.position.z = -.1;
dial.add(base);

const innerDisc = new THREE.Mesh(new THREE.CircleGeometry(4.9, 96), flatMat(0x121e26, .55));
innerDisc.position.z = -.02;
innerDisc.renderOrder = 1;
dial.add(innerDisc);

const dummy = new THREE.Object3D();
const tickGeo = new THREE.BoxGeometry(.014, .3, .012);
const tickMat = metal(GOLD, { metalness:.6, emissive:0x3a2a0c, emissiveIntensity:.5 });
const ticks = new THREE.InstancedMesh(tickGeo, tickMat, 72);
for (let i = 0; i < 72; i++){
  const a = rad(i * 5), long = i % 3 === 0;
  const r = long ? 4.72 : 4.78;
  dummy.position.set(Math.sin(a)*r, Math.cos(a)*r, .02);
  dummy.rotation.set(0, 0, -a);
  dummy.scale.set(1, long ? 1.5 : .72, 1);
  dummy.updateMatrix();
  ticks.setMatrixAt(i, dummy.matrix);
}
ticks.instanceMatrix.needsUpdate = true;
dial.add(ticks);

torus(4.9, .016, GOLD, .55, .02);
torus(4.42, .02, GOLD, .85, .02);
torus(3.58, .015, CREAM, .3, .02);
torus(3.12, .018, GOLD, .6, .03);
torus(2.66, .012, CREAM, .22, .03);
torus(2.06, .008, CREAM, .13, .03);
torus(1.56, .006, CREAM, .1, .03);

/* 24 扇区 */
const sectors = [];
for (let i = 0; i < 24; i++){
  const k2 = SEASON_KEY(i);
  const geo = new THREE.RingGeometry(3.6, 4.4, 64, 1, rad(90 - (i*15 + 6.4)), rad(12.8));
  const m = new THREE.Mesh(geo, flatMat(COL[k2], .07));
  m.position.z = .012;
  m.renderOrder = 3;
  m.userData.i = i;
  dial.add(m);
  sectors.push(m);
}

const divGeo = new THREE.BoxGeometry(.012, .82, .008);
const divMat = metal(CREAM, { metalness:.4, emissive:0x241c10, emissiveIntensity:.6 });
const divs = new THREE.InstancedMesh(divGeo, divMat, 24);
for (let i = 0; i < 24; i++){
  const a = rad(i*15 + 7.5);
  dummy.position.set(Math.sin(a)*3.99, Math.cos(a)*3.99, .03);
  dummy.rotation.set(0,0,-a);
  dummy.scale.set(1,1,1);
  dummy.updateMatrix();
  divs.setMatrixAt(i, dummy.matrix);
}
divs.instanceMatrix.needsUpdate = true;
dial.add(divs);

/* 四季色带 */
[['spring',45,135],['summer',135,225],['autumn',225,315],['winter',315,405]].forEach(([k, a1, a2]) => {
  const g = new THREE.RingGeometry(3.16, 3.54, 64, 1, rad(90 - a2), rad(a2 - a1));
  const m = new THREE.Mesh(g, flatMat(COL[k], .2));
  m.position.z = .02;
  m.renderOrder = 2;
  dial.add(m);
});
[45,135,225,315].forEach(d => {
  const a = rad(d);
  const m = new THREE.Mesh(new THREE.BoxGeometry(.02, .9, .01),
    metal(GOLD, { emissive:0x4a340c, emissiveIntensity:.8 }));
  m.position.set(Math.sin(a)*3.5, Math.cos(a)*3.5, .035);
  m.rotation.z = -a;
  dial.add(m);
});

/* 八卦：后天（文王）方位，每卦统三个节气 */
const TRIGRAMS = [
  { bits:[0,1,0], deg:0,   n:'坎', sym:'☵', obj:'水', dir:'正北', seg:'冬至 · 小寒 · 大寒' },
  { bits:[0,0,1], deg:45,  n:'艮', sym:'☶', obj:'山', dir:'东北', seg:'立春 · 雨水 · 惊蛰' },
  { bits:[1,0,0], deg:90,  n:'震', sym:'☳', obj:'雷', dir:'正东', seg:'春分 · 清明 · 谷雨' },
  { bits:[0,1,1], deg:135, n:'巽', sym:'☴', obj:'风', dir:'东南', seg:'立夏 · 小满 · 芒种' },
  { bits:[1,0,1], deg:180, n:'离', sym:'☲', obj:'火', dir:'正南', seg:'夏至 · 小暑 · 大暑' },
  { bits:[0,0,0], deg:225, n:'坤', sym:'☷', obj:'地', dir:'西南', seg:'立秋 · 处暑 · 白露' },
  { bits:[1,1,0], deg:270, n:'兑', sym:'☱', obj:'泽', dir:'正西', seg:'秋分 · 寒露 · 霜降' },
  { bits:[1,1,1], deg:315, n:'乾', sym:'☰', obj:'天', dir:'西北', seg:'立冬 · 小雪 · 大雪' }
];
const barMat = new THREE.MeshStandardMaterial({ color:0xe8dcc2, metalness:.35, roughness:.45,
  emissive:0x2a2314, emissiveIntensity:.9 });
const barGeoFull = new THREE.BoxGeometry(.56, .062, .05);
const barGeoHalf = new THREE.BoxGeometry(.245, .062, .05);
const triGroups = [], triZones = [];
TRIGRAMS.forEach(tg => {
  const a = rad(tg.deg);
  const grp = new THREE.Group();
  grp.position.set(Math.sin(a)*2.92, Math.cos(a)*2.92, .05);
  grp.rotation.z = -a;
  tg.bits.forEach((bit, idx) => {
    const y = (idx - 1) * -0.145;
    if (bit){
      const b = new THREE.Mesh(barGeoFull, barMat); b.position.set(0, y, 0); grp.add(b);
    } else {
      const l = new THREE.Mesh(barGeoHalf, barMat); l.position.set(-.157, y, 0); grp.add(l);
      const r = new THREE.Mesh(barGeoHalf, barMat); r.position.set(.157, y, 0); grp.add(r);
    }
  });
  /* 透明圆形热区：只接悬停，不显示 */
  const zone = new THREE.Mesh(new THREE.CircleGeometry(.52, 24),
    new THREE.MeshBasicMaterial({ transparent:true, opacity:0, depthWrite:false }));
  zone.position.z = -.03;
  zone.userData.tri = tg;
  grp.add(zone);
  triZones.push(zone);
  triGroups.push(grp);
  dial.add(grp);
});

/* ================= 盘面装饰 ================= */
const ornGrp = new THREE.Group();
ornGrp.position.z = .035;
dial.add(ornGrp);

const ornGold  = new THREE.MeshBasicMaterial({ color:GOLD,  transparent:true, opacity:.34, side:THREE.DoubleSide, depthWrite:false });
const ornCream = new THREE.MeshBasicMaterial({ color:CREAM, transparent:true, opacity:.28, side:THREE.DoubleSide, depthWrite:false });
const ornFaint = new THREE.MeshBasicMaterial({ color:CREAM, transparent:true, opacity:.16, side:THREE.DoubleSide, depthWrite:false });

/* 24 段齿边弧：每 15° 一段，留 2.6° 缝 */
for (let i = 0; i < 24; i++){
  const a0 = rad(90 - (i * 15 + 14.7));
  const g = new THREE.RingGeometry(4.46, 4.53, 22, 1, a0, rad(12.4));
  const m = new THREE.Mesh(g, ornGold);
  m.renderOrder = 2;
  ornGrp.add(m);
}

/* 24 个节气外缘圆点 */
const ornDotGeo = new THREE.CircleGeometry(.026, 12);
for (let i = 0; i < 24; i++){
  const a = rad(i * 15);
  const m = new THREE.Mesh(ornDotGeo, ornCream);
  m.position.set(Math.sin(a) * 4.67, Math.cos(a) * 4.67, 0);
  ornGrp.add(m);
}

/* 72 候细点环（每 5° 一点） */
const houDotGeo = new THREE.CircleGeometry(.013, 8);
for (let i = 0; i < 72; i++){
  const a = rad(i * 5);
  const m = new THREE.Mesh(houDotGeo, i % 3 === 0 ? ornCream : ornFaint);
  m.position.set(Math.sin(a) * 2.44, Math.cos(a) * 2.44, 0);
  ornGrp.add(m);
}

/* 八方菱形（角朝外） */
const ornDiaGeo = new THREE.CircleGeometry(.078, 4);
for (let i = 0; i < 8; i++){
  const a = rad(i * 45);
  const m = new THREE.Mesh(ornDiaGeo, ornGold);
  m.position.set(Math.sin(a) * 2.28, Math.cos(a) * 2.28, 0);
  m.rotation.z = -a + Math.PI / 4;
  ornGrp.add(m);
}

/* 内圈 12 段小弧 */
for (let i = 0; i < 12; i++){
  const a0 = rad(90 - (i * 30 + 28.6));
  const g = new THREE.RingGeometry(.99, 1.05, 18, 1, a0, rad(27));
  const m = new THREE.Mesh(g, ornFaint);
  m.renderOrder = 2;
  ornGrp.add(m);
}

/* 几道新增细环 */
[[4.60, .005, CREAM, .34], [3.06, .004, CREAM, .24], [2.44, .004, GOLD, .16], [1.66, .004, GOLD, .24]].forEach(([r, tube, color, op]) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 140),
    new THREE.MeshBasicMaterial({ color, transparent:true, opacity:op, depthWrite:false }));
  ornGrp.add(m);
});

/* ================= 开场：粒子汇聚成盘 ================= */
const formaGrp = new THREE.Group();
formaGrp.rotation.x = TILT;
formaGrp.position.y = .3;
scene.add(formaGrp);

const INTRO = {
  on: !matchMedia('(prefers-reduced-motion: reduce)').matches, go: false,
  t: 0, dur: 2.3, hold: .35, fade: .5, settled: false
};
let forma = null;

/* 从盘面所有实体上取样，得到“粒子版八卦盘”的目标坐标 */
function buildFormation(){
  if (!INTRO.on) return;          /* 用户偏好减少动效时直接出盘面 */
  const pts = [];
  const v = new THREE.Vector3();
  const LIMIT = 5200;

  dial.updateMatrixWorld(true);
  dial.traverse(o => {
    if (pts.length / 3 >= LIMIT) return;
    if (!o.isMesh || o.isInstancedMesh) return;              // InstancedMesh 的矩阵不含实例位置，跳过
    const g = o.geometry;
    if (!g || !g.attributes || !g.attributes.position) return;
    if (g.type === 'PlaneGeometry') return;                   // 节气文字不取样

    const pos = g.attributes.position;
    const skip = Math.max(1, Math.ceil(pos.count / 70));
    for (let i = 0; i < pos.count && pts.length / 3 < LIMIT; i += skip){
      v.fromBufferAttribute(pos, i);
      o.localToWorld(v);
      dial.worldToLocal(v);
      pts.push(v.x, v.y, v.z);
    }
  });

  const n = Math.floor(pts.length / 3);
  const tgt = new Float32Array(pts);
  const start = new Float32Array(n * 3);
  const delay = new Float32Array(n);

  /* 初始态：沿盘面轮廓向外散开一圈、带厚度，像一团悬浮的星尘 */
  for (let i = 0; i < n; i++){
    const f = rnd(1.06, 1.46);
    start[i * 3]     = tgt[i * 3]     * f + rnd(-.55, .55);
    start[i * 3 + 1] = tgt[i * 3 + 1] * f + rnd(-.55, .55);
    start[i * 3 + 2] = tgt[i * 3 + 2] + rnd(-1.7, 1.7);
    delay[i] = rnd(0, .7);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(start.slice(), 3));

  forma = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xffe4ac, size: .088, map: DOT, transparent: true, opacity: .92,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true
  }));
  forma.frustumCulled = false;
  forma.userData = { tgt, start, delay, n };
  formaGrp.add(forma);
}

/* 每帧推进：散点盘旋收拢 → 成形 → 淡出并交棒给实体盘面 */
function updateIntro(dt){
  if (!INTRO.on || !INTRO.go) return;   /* 等开场遮罩退场后再开始汇聚 */
  if (!forma){ INTRO.on = false; dial.visible = true; return; }

  INTRO.t += dt;
  const { tgt, start, delay, n } = forma.userData;
  const arr = forma.geometry.attributes.position.array;
  const T = INTRO.t;

  /* 只有还在飞的粒子才值得算三角函数；已经落位的把目标值钉死一次就够了。
     5200 个点全量重算，收尾阶段其实只有几十个还在动。 */
  if (!INTRO.settled){
    let pending = 0, live = 0;
    for (let i = 0; i < n; i++){
      const p = (T - delay[i]) / INTRO.dur;
      if (p <= 0){ pending++; continue; }        /* 还没轮到，停在起点 */
      const i3 = i * 3;
      if (p >= 1){
        arr[i3] = tgt[i3]; arr[i3 + 1] = tgt[i3 + 1]; arr[i3 + 2] = tgt[i3 + 2];
        continue;
      }
      pending++; live++;
      const e = 1 - Math.pow(1 - p, 3);          // easeOutCubic
      const swirl = (1 - e) * 1.4;               // 螺旋收拢
      const cs = Math.cos(swirl), sn = Math.sin(swirl);

      const x = start[i3]     + (tgt[i3]     - start[i3])     * e;
      const y = start[i3 + 1] + (tgt[i3 + 1] - start[i3 + 1]) * e;

      arr[i3]     = x * cs - y * sn;
      arr[i3 + 1] = x * sn + y * cs;
      arr[i3 + 2] = start[i3 + 2] + (tgt[i3 + 2] - start[i3 + 2]) * e;
    }
    /* 全员就位后顶点不再变，省掉每帧那一整块重传 */
    if (pending === 0) INTRO.settled = true;
    else forma.geometry.attributes.position.needsUpdate = true;
  }

  const tail = T - (INTRO.dur + INTRO.hold);
  if (tail > 0){
    const f = Math.min(1, tail / INTRO.fade);
    forma.material.opacity = .92 * (1 - f * f);
    forma.material.size = .088 + f * .06;
    if (f >= 1){
      INTRO.on = false;
      formaGrp.visible = false;
      forma.geometry.dispose();
      forma.material.dispose();
      forma = null;
      dial.visible = true;
      dial.scale.setScalar(1.02);
      firePulse(GOLD);
    }
  }
}

/* 太极 */
const taijiGrp = new THREE.Group();
taijiGrp.position.z = .1;
dial.add(taijiGrp);
taijiGrp.add(new THREE.Mesh(new THREE.CircleGeometry(1.22, 96),
  new THREE.MeshBasicMaterial({ map: taijiTexture(), transparent:true })));
taijiGrp.add(new THREE.Mesh(new THREE.TorusGeometry(1.235, .02, 8, 110),
  new THREE.MeshStandardMaterial({ color:GOLD, metalness:.9, roughness:.25,
    emissive:GOLD, emissiveIntensity:.35, transparent:true })));
/* 太极光晕已取消 */

/* 抽签时鱼要从盘心游出去，这枚太极得让位：hide 0→1 淡出 */
const taijiMats = [];
taijiGrp.traverse(o => {
  if (o.material) {
    o.material.userData.baseOp = (o.material.opacity === undefined) ? 1 : o.material.opacity;
    taijiMats.push(o.material);
  }
});
window.TAIJI_HIDE = 0;
function applyTaijiHide(){
  const k = 1 - Math.max(0, Math.min(1, window.TAIJI_HIDE || 0));
  for (let i = 0; i < taijiMats.length; i++) taijiMats[i].opacity = taijiMats[i].userData.baseOp * k;
}

/* 盘面外圈光晕已取消 */

/* 节气文字 */
const LABEL_R = 3.99, LABEL_W = .88, LABEL_H = .31;
const labelGroup = new THREE.Group();
dial.add(labelGroup);
const labels = [];
function buildLabels(){
  TERMS.forEach((t, i) => {
    const a = rad(i*15);
    const mat = new THREE.MeshBasicMaterial({
      map: labelTexture(t.n), transparent:true, depthWrite:false, depthTest:false,
      color:0xffffff, opacity:.92
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(LABEL_W, LABEL_H), mat);
    m.position.set(Math.sin(a)*LABEL_R, Math.cos(a)*LABEL_R, .16);
    m.renderOrder = 10;
    m.userData.i = i;
    labelGroup.add(m);
    labels.push({ mesh:m, mat });
  });
}

/* 氛围粒子 */
const P_MAX = 460;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(P_MAX*3);
const pPhase = new Float32Array(P_MAX);
for (let i = 0; i < P_MAX; i++){
  pPos[i*3]   = rnd(-7, 7);
  pPos[i*3+1] = rnd(-6, 6);
  pPos[i*3+2] = rnd(-3.5, 4.5);
  pPhase[i]   = rnd(0, Math.PI*2);
}
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setDrawRange(0, 430);
const pMat = new THREE.PointsMaterial({
  size:.1, map:DOT, transparent:true, opacity:.85, depthWrite:false,
  blending:THREE.AdditiveBlending, color:0xdfeeff, sizeAttenuation:true
});
const particles = new THREE.Points(pGeo, pMat);
particles.frustumCulled = false;
scene.add(particles);

/* 星空 */
const starGeo = new THREE.BufferGeometry();
const starN = 700, starPos = new Float32Array(starN*3);
for (let i = 0; i < starN; i++){
  const r = rnd(24, 46), th = rnd(0, Math.PI*2), ph = Math.acos(rnd(-1, 1));
  starPos[i*3]   = r*Math.sin(ph)*Math.cos(th);
  starPos[i*3+1] = r*Math.cos(ph)*.7;
  starPos[i*3+2] = r*Math.sin(ph)*Math.sin(th) - 10;
}
starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
  size:.12, map:DOT, color:0xbfd4e8, transparent:true, opacity:.55,
  depthWrite:false, blending:THREE.AdditiveBlending, sizeAttenuation:true
}));
scene.add(stars);

/* 切换脉冲 */
const pulses = [];
for (let i = 0; i < 3; i++){
  const m = new THREE.Mesh(new THREE.RingGeometry(.9, 1.0, 96),
    new THREE.MeshBasicMaterial({ color:GOLD, transparent:true, opacity:0,
      side:THREE.DoubleSide, depthWrite:false, blending:THREE.AdditiveBlending }));
  m.position.z = .06;
  m.visible = false;
  dial.add(m);
  pulses.push({ mesh:m, t:1 });
}
function firePulse(color){
  const p = pulses.find(p => p.t >= 1) || pulses[0];
  p.t = 0;
  p.mesh.visible = true;
  p.mesh.material.color.setHex(color);
  p.mesh.scale.setScalar(1);
}

/* ================= 日期推算 ================= */
let nowIndex = 0, nextIndex = 1, daysToNext = 0, nextMs = 0;
/* 当前节气与下一个节气：按太阳视黄经实时推算，精确到分钟（见 solar.js） */
function computeToday(date = new Date()){
  const now = date.getTime();
  const sc = SOLAR.scan(now);
  nowIndex = sc.prev.i;
  nextIndex = sc.next.i;
  nextMs = sc.next.t;
  daysToNext = Math.ceil((nextMs - now) / 864e5);
}

/* ================= 状态 ================= */
const state = { angle:0, speed:1, paused:false, hover:false, selected:0, season:'winter', detail:false, spinTo:null, detailPushed:false, tilt:TILT, tiltTarget:TILT, live:null };
if (matchMedia('(prefers-reduced-motion: reduce)').matches) state.paused = true;

const $ = id => document.getElementById(id);
const iDot = $('iDot'), iSeason = $('iSeason'), iRange = $('iRange'), iName = $('iName'),
      iTag = $('iTag'), iRom = $('iRom'), iDesc = $('iDesc'), iNext = $('iNext'),
      iApi = $('iApi'), iApiText = $('iApiText'), iNow = $('iNow');

const infoEl = document.querySelector('.info');
let hoverIdx = -1;                       // 鼠标指着第几个节气（-1 = 没指）

/* 画布装饰层（时光长河）要知道“现在是哪个节气、鼠标指着哪个”，
   从这里读，不要去猜 DOM */
window.CURRENT_TERM = function(){ return state.selected; };
window.HOVER_TERM = function(){ return state.detail ? -1 : hoverIdx; };
window.SEASON_OF = function(i){ return (TERMS[i] && TERMS[i].season) || "winter"; };
/* 雨雪落盘要知道现在是什么天候（雨 / 雷雨 / 雪 才落） */
window.CURRENT_WEATHER = function(){ return state.weather || "cloud"; };

/* 这个节气「本该」的天候（典型天候），不掺实时天气。
   详情页的天候动画、盘面落雨落雪都跟它走：接了实时天气之后，
   盘面氛围色会切到当天的真实天候，但「点小雪该下雪」这件事不能被晴阴盖掉。 */
window.TERM_WEATHER = function(){
  const w = WEATHER[state.selected];
  return (w && w.type) || "cloud";
};

/* 当前这个节气走到几分（0 = 刚交节，1 = 下一个节气要来）：
   斗柄按它连续转，不会每个节气一跳 */
window.TERM_PHASE = function(){
  if (!nextMs) return 0;
  const left = nextMs - Date.now();
  const span = 15.22 * 864e5;      /* 一个节气约 15.2 天，够用了 */
  const p = 1 - left / span;
  return p < 0 ? 0 : p > 1 ? 1 : p;
};

/* 交节时刻每算一次要跑一遍天文级数，悬停快速划过会算很多次，按年缓存 */
const whenCache = new Map();
function termWhen(i){
  const y = new Date().getFullYear();
  const k = y * 100 + i;
  if (!whenCache.has(k)) whenCache.set(k, SOLAR.timeOf(y, i));
  return whenCache.get(k);
}

/* 只画左下卡片。preview=true 表示悬停预览：盘面、高亮、时间轴一律不动 */
function paintCard(i, preview){
  const t = TERMS[i], k = SEASON_KEY(i);
  iDot.style.setProperty('--c', '#' + COL[k].toString(16).padStart(6, '0'));
  iSeason.textContent = SEASON_CN[k];
  iRange.textContent = t.r;
  iName.textContent = t.n;
  iRom.textContent = t.p + ' · ' + t.en;
  iDesc.textContent = t.d;
  if (infoEl) infoEl.classList.toggle('preview', !!preview);
  iTag.classList.toggle('pv', !!preview);

  if (preview){
    iTag.textContent = '预览';
    const when = termWhen(i);
    const main = $('iNextMain'), sub = $('iNextSub');
    if (main && when instanceof Date){
      main.textContent = '交节 ' + (when.getMonth() + 1) + '.' + SOLAR.pad2(when.getDate()) +
        ' ' + SOLAR.pad2(when.getHours()) + ':' + SOLAR.pad2(when.getMinutes());
    }
    if (sub) sub.textContent = '太阳黄经 ' + (SOLAR.LON ? SOLAR.LON[i] : '') + '°';
    return;
  }
  iTag.textContent = (i === nowIndex) ? '当前' : '第' + (i + 1) + ' 位';
  renderNext();
}

function paintUI(i){
  paintCard(i, false);

  syncBench();
  if (window.TIMELINE) TIMELINE.setActive(i);   /* 时间轴高亮跟随盘面 */

  labels.forEach((l, idx) => {
    l.mesh.scale.setScalar(idx === i ? 1.2 : (idx === nowIndex ? 1.06 : 1));
    l.mat.color.setHex(idx === i ? 0xffe0a0 : (idx === nowIndex ? 0xf0c982 : 0xffffff));
    l.mat.opacity = idx === i ? 1 : (idx === nowIndex ? .98 : .78);
  });
  sectors.forEach((s, idx) => {
    s.userData.target = idx === i ? .36 : (idx === nowIndex ? .15 : .035);
  });
}


/* 悬停预览：指到哪个节气，卡片临时显示哪个；移开恢复当前选中 */
function setHoverTerm(i){
  if (i === hoverIdx) return;
  hoverIdx = i;
  if (state.detail) return;
  if (i >= 0 && i !== state.selected) paintCard(i, true);
  else paintCard(state.selected, false);
}

/* 卦位悬停小牌，跟着鼠标走 */
const triTip = document.getElementById('triTip');
let hoverTri = null;
let tipW = 0, tipH = 0;   /* 内容变化时才重量一次，避免每帧 reflow */
function moveTip(ev){
  if (!triTip || !ev) return;
  if (!tipW){ tipW = triTip.offsetWidth; tipH = triTip.offsetHeight; }
  const w = tipW, h = tipH;
  /* 放在指针正下方并水平居中：朝盘心一侧是空的，不会挡住正在看的卦位和外圈节气名 */
  let x = ev.clientX - w / 2, y = ev.clientY + 20;
  if (y + h > innerHeight - 12) y = ev.clientY - h - 20;
  x = Math.max(12, Math.min(innerWidth - w - 12, x));
  triTip.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
}
function setHoverTri(tg, ev){
  if (!triTip) return;
  if (tg && tg === hoverTri){ moveTip(ev); return; }
  hoverTri = tg;
  tipW = 0; tipH = 0;
  if (!tg){ triTip.classList.remove('on'); return; }
  triTip.innerHTML = '<b>' + tg.sym + ' ' + tg.n + '</b><span>' + tg.obj + ' · ' + tg.dir + '</span>' +
    '<em>' + tg.seg + '</em>';
  triTip.classList.add('on');
  moveTip(ev);
}

const camState = {
  base: new THREE.Vector3(0, 6, 9),
  mouse: new THREE.Vector2(0, 0),
  smooth: new THREE.Vector2(0, 0),
  targetTint: new THREE.Color(0xdfeeff),
  targetSway: .3, targetVy: -.5, targetSwaySpeed: .8,
  dist: 6,
  zoom: 1,
  zoomTarget: 1
};

function applySeason(k, quiet){
  state.season = k;
  document.documentElement.style.setProperty('--tint', SEASON_RGB[k]);
  const a = AMB[k];
  pMat.size = a.size;
  pMat.blending = a.blend;
  pMat.opacity = a.op;
  pMat.needsUpdate = true;
  pGeo.setDrawRange(0, a.count);
  camState.targetTint.setHex(a.color);
  camState.targetSway = a.sway;
  camState.targetVy = a.vy;
  camState.targetSwaySpeed = a.swaySpeed;
  keyLightTarget.setHex(k === 'winter' ? 0xdce9ff : k === 'spring' ? 0xffe9d8 : k === 'summer' ? 0xffd2a8 : 0xffdca8);
  if (!quiet) firePulse(COL[k]);
}

/* 不同天候的氛围粒子参数：晴 / 阴 / 雨 / 雷雨 / 雨雪 / 雾 */
const WXV = {
  sun:  { c:0xffd79a, size:.070, count:180, vy: .10, sway:.55, swaySpeed:.80, blend:THREE.AdditiveBlending, op:.80, tint:'224,186,132' },
  cloud:{ c:0xccd8e4, size:.160, count:130, vy:-.05, sway:.35, swaySpeed:.35, blend:THREE.NormalBlending,   op:.34, tint:'150,166,182' },
  rain: { c:0xa9c6e8, size:.045, count:420, vy:-1.9, sway:.12, swaySpeed:1.20, blend:THREE.NormalBlending,   op:.55, tint:'118,146,176' },
  storm:{ c:0xb6cfe8, size:.050, count:440, vy:-2.6, sway:.30, swaySpeed:2.00, blend:THREE.NormalBlending,   op:.60, tint:'104,122,150' },
  snow: { c:0xe8f3ff, size:.075, count:300, vy:-.42, sway:.45, swaySpeed:.70, blend:THREE.AdditiveBlending, op:.85, tint:'176,202,232' },
  fog:  { c:0xdfe8f2, size:.300, count:110, vy: .02, sway:.90, swaySpeed:.25, blend:THREE.NormalBlending,   op:.18, tint:'196,208,220' }
};

/* 把盘面的氛围粒子切到第 i 个节气对应的天候 */
function applyWeather(i, quiet){
  const w = WEATHER[i];
  /* 拿到实时天气时，盘面氛围跟真实天候；否则退回该节气的典型天候 */
  const liveType = (state.online && state.live && state.live.type) ? state.live.type : '';
  const type = liveType || (w && w.type) || 'cloud';
  const v = WXV[type] || WXV.cloud;
  document.documentElement.style.setProperty('--tint', v.tint);
  pMat.size = v.size;
  pMat.opacity = v.op;
  pMat.blending = v.blend;
  pMat.needsUpdate = true;
  pGeo.setDrawRange(0, Math.min(P_MAX, v.count));
  camState.targetTint.setHex(v.c);
  camState.targetSway = v.sway;
  camState.targetVy = v.vy;
  camState.targetSwaySpeed = v.swaySpeed;
  state.weather = type;
}
/* 卡片第二行：距下一个节气的倒计时，每秒刷新 */
function renderNext(){
  if (hoverIdx >= 0 && hoverIdx !== state.selected) return;   /* 预览态下保持预览内容 */
  const main = $('iNextMain'), sub = $('iNextSub');
  if (!main || !sub || !nextMs) return;
  const left = nextMs - Date.now();
  main.textContent = '距「' + (TERMS[nextIndex] ? TERMS[nextIndex].n : '') + '」' + SOLAR.human(left);
  const t = new Date(nextMs);
  sub.textContent = (t.getMonth() + 1) + '.' + SOLAR.pad2(t.getDate()) + ' ' +
                    SOLAR.pad2(t.getHours()) + ':' + SOLAR.pad2(t.getMinutes()) + ' 交节';
}

function tickCountdown(){
  if (!nextMs) return;
  if (nextMs - Date.now() <= 0){          /* 刚好跨过节气：整盘刷新 */
    computeToday();
    if (state.selected === nowIndex) state.selected = nowIndex;
    paintUI(state.selected);
    applyWeather(state.selected, true);
    if (state.detail) fillDetail(state.selected);
  }
  renderNext();
  refreshEve();
  refreshDayLight();
  tickSourceTime();                            /* 状态条时钟每秒跳一格 */
}

/* ================= 相机 ================= */
const CAM_EL = 0;               /* 相机与盘心等高，正对盘面 */
function fitCamera(){
  const aspect = innerWidth / innerHeight;
  const vFov = rad(camera.fov);
  const hFov = 2 * Math.atan(Math.tan(vFov/2) * aspect);
  const R = aspect < 1 ? 6.9 : 9.0;   /* 竖屏收窄到 6.9：盘+宿环撑满屏宽，上下不留大片空 */
  const d = Math.max(R / Math.tan(vFov/2), R / Math.tan(hFov/2));
  camState.dist = d;
  applyZoom();
  camera.position.copy(camState.base);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
}

/* 滚轮缩放：只改动机位距离，pitch 角不变 */
function applyZoom(){
  const d = camState.dist * camState.zoom;
  camState.base.set(0, Math.sin(CAM_EL) * d, Math.cos(CAM_EL) * d);
}

/* 盘心与盘缘的屏幕坐标（像素），供吸收动效定位 */
const _dp = new THREE.Vector3();
function toScreen(x, y, z){
  _dp.set(x, y, z).applyMatrix4(dial.matrixWorld).project(camera);
  return { x: (_dp.x * 0.5 + 0.5) * innerWidth, y: (-_dp.y * 0.5 + 0.5) * innerHeight };
}
/* 某个节气标签此刻的屏幕位置，搜索选中时拿它当动效起点 */
window.TERM_POINT = function(i){
  const a = rad(i * 15);
  return toScreen(Math.sin(a) * LABEL_R, Math.cos(a) * LABEL_R, .16);
};

/* 某个卦位此刻的屏幕位置（deg 为该卦的方位角） */
window.TRI_POINT = function(deg){
  const a = rad(deg);
  return toScreen(Math.sin(a) * 2.92, Math.cos(a) * 2.92, .05);
};

window.DIAL_SCREEN = function(){
  const c = toScreen(0, 0, 0);
  const a = toScreen(4.9, 0, 0);
  const b = toScreen(0, 4.9, 0);
  /* 盘的实际外缘（含最外圈刻度）约 5.88，比内盘 4.9 大一圈 */
  const ea = toScreen(5.88, 0, 0);
  const eb = toScreen(0, 5.88, 0);
  const r = (Math.hypot(a.x - c.x, a.y - c.y) + Math.hypot(b.x - c.x, b.y - c.y)) / 2;
  /* 水平 / 竖直半径分开给：上下转视角时椭圆会变扁，宽高比不是常数 */
  const rx = Math.hypot(ea.x - c.x, ea.y - c.y);
  const ry = Math.hypot(eb.x - c.x, eb.y - c.y);
  return {
    x: c.x, y: c.y,
    r: Math.max(40, r),
    rx: Math.max(24, rx),
    ry: Math.max(20, ry)
  };
};

const ZOOM_MIN = 0.58, ZOOM_MAX = 1.75;
function zoomBy(f){
  camState.zoomTarget = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, camState.zoomTarget * f));
}

/* ================= 节气介绍页 ================= */
const detailEl = $('detail');
const dEl = {
  season:$('dSeason'), index:$('dIndex'), lon:$('dLon'), range:$('dRange'),
  name:$('dName'), rom:$('dRom'), desc:$('dDesc'),
  h0:$('dH0'), h1:$('dH1'), h2:$('dH2'),
  t0:$('dT0'), t1:$('dT1'), t2:$('dT2'),
  i0:$('dI0'), i1:$('dI1'), i2:$('dI2'),
  custom:$('dCustom'), farm:$('dFarm'),
  poem:$('dPoem'), poemSrc:$('dPoemSrc'),
  wxUse:$('dWxUse'), wxSky:$('dWxSky'), wxTemp:$('dWxTemp'), wxRain:$('dWxRain'),
  wxHum:$('dWxHum'), wxWind:$('dWxWind'), wxSun:$('dWxSun'), wxTip:$('dWxTip'), wxSrc:$('dWxSrc'),
  prevN:$('dPrevN'), nextN:$('dNextN'),
  time:$('dTime'), years:$('dYears')
};

function fillDetail(i){
  const t = TERMS[i], dd = DETAILS[i] || { lon:'', hou:['','',''], custom:'', farm:'', poem:['',''] };
  const k = SEASON_KEY(i);
  detailEl.style.setProperty('--acc', '#' + COL[k].toString(16).padStart(6, '0'));
  dEl.season.textContent = SEASON_CN[k];
  dEl.index.textContent = i + 1;
  dEl.lon.textContent = dd.lon + '°';
  dEl.range.textContent = t.r;
  dEl.name.textContent = t.n;
  dEl.rom.textContent = t.p + ' · ' + t.en;
  dEl.desc.textContent = t.d;
  dEl.h0.textContent = dd.hou[0];
  dEl.h1.textContent = dd.hou[1];
  dEl.h2.textContent = dd.hou[2];

  /* 三候手札：候名之外，补一句意境描述和一个意象图形 */
  const hk = (window.HOUKA && window.HOUKA[i]) || [];
  const ico = window.HOU_ICON || function () { return "plant"; };
  const tEls = [dEl.t0, dEl.t1, dEl.t2];
  const iEls = [dEl.i0, dEl.i1, dEl.i2];
  for (let q = 0; q < 3; q++) {
    if (tEls[q]) tEls[q].textContent = hk[q] || "";
    if (iEls[q]) iEls[q].setAttribute("href", "#hk-" + ico(dd.hou[q]));
  }
  /* 三张卡依次浮上来，跟吸收动效一个节奏 */
  const hous = detailEl.querySelectorAll(".d-hou .hou");
  for (let q = 0; q < hous.length; q++) hous[q].classList.remove("in");
  requestAnimationFrame(function () {
    requestAnimationFrame(function () {
      for (let q = 0; q < hous.length; q++) hous[q].classList.add("in");
    });
  });
  dEl.custom.textContent = dd.custom;
  dEl.farm.textContent = dd.farm;
  dEl.poem.textContent = dd.poem[0];
  dEl.poemSrc.textContent = '—— ' + dd.poem[1];
  dEl.prevN.textContent = TERMS[(i + 23) % 24].n;
  dEl.nextN.textContent = TERMS[(i + 1) % 24].n;
  const w = WEATHER[i];
  if (w){
    dEl.wxUse.setAttribute('href', '#w-' + w.type);
    dEl.wxSky.textContent  = w.sky;
    dEl.wxTemp.textContent = w.lo + '℃ ~ ' + w.hi + '℃';
    dEl.wxRain.textContent = w.rain;
    dEl.wxHum.textContent  = w.hum;
    dEl.wxWind.textContent = w.wind;
    dEl.wxSun.textContent  = w.sun;
    dEl.wxTip.textContent  = w.tip;
    dEl.wxSrc.textContent  = state.live
      ? ('实时 ' + Math.round(state.live.temp) + '℃ ' + state.live.sky + ' · ' + state.live.place + ' ' + clockOf(state.live) + ' 观测')
      : '节气典型天候 · 四川盆地参考';
  }

  /* 交节时刻：天文算法推算，误差 ≤ 1 分钟 */
  const yy = new Date().getFullYear();
  if (dEl.time) dEl.time.textContent = '交节 ' + SOLAR.stamp(SOLAR.timeOf(yy, i)) + ' · 北京时间';
  if (dEl.years){
    let html = '';
    for (let y = yy - 3; y <= yy + 3; y++){
      html += '<li' + (y === yy ? ' class="on"' : '') + '><i>' + y + '</i><b>' +
              SOLAR.stamp(SOLAR.timeOf(y, i)) + '</b></li>';
    }
    dEl.years.innerHTML = html;
  }

  /* 天候动画：按这个节气自己的天气类型播放（晴/阴/雨/雷雨/雪/雾） */
  if (window.WEATHERFX) window.WEATHERFX.play(i);
}

function applyDetail(i){
  state.selected = i;
  paintUI(i);
  applySeason(SEASON_KEY(i));
  applyWeather(i);
  fillDetail(i);
  state.detail = true;
  if (window.SET_PAUSE) window.SET_PAUSE('detail', true);
  document.body.classList.add('detail-open');
  detailEl.classList.add('open');
  detailEl.setAttribute('aria-hidden', 'false');
  detailEl.querySelector('.d-panel').scrollTop = 0;
}

function closeDetail(){
  /* 键盘用户点「返回盘面」后，焦点还在那个马上要被 aria-hidden 的按钮上：
     先把它交还给画布，再收面板，否则既会触发 Chrome 的无障碍警告，
     也会把焦点困在一个看不见的按钮里。 */
  if (detailEl.contains(document.activeElement)) {
    if (canvas) { if (!canvas.hasAttribute('tabindex')) canvas.setAttribute('tabindex', '-1'); canvas.focus({ preventScroll: true }); }
    if (detailEl.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
  }
  state.detail = false;
  if (window.SET_PAUSE) window.SET_PAUSE('detail', false);
  document.body.classList.remove('detail-open');
  detailEl.classList.remove('open');
  detailEl.setAttribute('aria-hidden', 'true');
  if (window.WEATHERFX) window.WEATHERFX.stop();   /* 离开就停，别在后台空转 */
}

const hashIndex = () => {
  const m = /^#t(\d{1,2})$/.exec(location.hash);
  if (!m) return -1;
  const i = Number(m[1]) - 1;
  return (i >= 0 && i < 24) ? i : -1;
};

function openDetail(i, replace){
  if (i < 0 || i >= 24) return;
  const h = '#t' + (i + 1);
  if (location.hash === h){ applyDetail(i); return; }
  if (replace) location.replace(h);            // 翻页不写历史记录
  else { state.detailPushed = true; location.hash = h; }
}

/* 点节气：先播「字飞出 → 被太极吸收 → 光波」，再开详情 */
function absorbOpen(i, x, y){
  if (i < 0 || i >= 24) return;
  const term = TERMS[i] || {};
  const go = () => openDetail(i);
  if (!window.ABSORB) { go(); return; }
  window.ABSORB.play({
    name: term.n,
    pinyin: term.p,
    from: (typeof x === 'number' && typeof y === 'number') ? [x, y] : null,
    onDone: go
  });
}

/* 画布外来的入口（七十二候总历等）要用这条链路，从这里交出去 */
window.ABSORB_OPEN = absorbOpen;

/* 一键返回盘面：翻过多少节气都只按一次 */
function leaveDetail(){
  if (state.detailPushed){
    state.detailPushed = false;
    history.back();
    setTimeout(() => {
      if (state.detail){ history.replaceState(null, '', location.pathname + location.search); route(); }
    }, 180);
  } else {
    history.replaceState(null, '', location.pathname + location.search);
    route();
  }
}

function route(){
  const i = hashIndex();
  if (i >= 0) applyDetail(i);
  else closeDetail();
}
addEventListener('hashchange', route);

$('dClose').addEventListener('click', () => { leaveDetail(); });
$('dPrev').addEventListener('click', () => openDetail((state.selected + 23) % 24, true));
$('dNext').addEventListener('click', () => openDetail((state.selected + 1) % 24, true));
$('iEnter').addEventListener('click', () => {
  /* 以卡片此刻显示的那个为准：悬停预览时点它，打开的就是预览的那个 */
  let i = state.selected;
  if (infoEl && infoEl.classList.contains('preview')){
    const k = TERMS.findIndex(t => t.n === iName.textContent);
    if (k >= 0) i = k;
  }
  if (i !== state.selected) jumpTo(i);
  openDetail(i);
});
detailEl.addEventListener('click', ev => { if (ev.target === detailEl) leaveDetail(); });

addEventListener('keydown', ev => {
  const tg = ev.target;
  /* 搜索框里打字不抢键 */
  if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;
  if (ev.key === 'Escape'){ if (state.detail) leaveDetail(); return; }
  if (state.detail){
    if (ev.key === 'ArrowLeft') openDetail((state.selected + 23) % 24, true);
    if (ev.key === 'ArrowRight') openDetail((state.selected + 1) % 24, true);
    return;
  }
  if (ev.key === 'ArrowLeft'){ ev.preventDefault(); jumpTo((state.selected + 23) % 24); return; }
  if (ev.key === 'ArrowRight'){ ev.preventDefault(); jumpTo((state.selected + 1) % 24); return; }
  if (ev.key === ' ' || ev.code === 'Space'){
    ev.preventDefault();
    state.paused = !state.paused;
    const pb = document.querySelector('[data-pause]');
    if (pb) pb.classList.toggle('on', state.paused);
  }
});

/* ================= 交互 ================= */
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let pointerDown = null, dragMoved = false;
const pointers = new Map();      /* 多指追踪：用于双指捏合缩放 */
let pinch = null;                /* 捏合基准 { dist, zoom } */

function pick(ev){
  const r = canvas.getBoundingClientRect();
  ndc.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
  ndc.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects([...labels.map(l => l.mesh), ...sectors], false);
  if (!hits.length) return -1;
  const i = hits[0].object.userData.i;
  return typeof i === 'number' ? i : -1;
}

/* 只有没点到节气时才去问八卦热区，两者不会抢 */
function pickTri(ev){
  const r = canvas.getBoundingClientRect();
  ndc.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
  ndc.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(triZones, false);
  return hits.length ? hits[0].object.userData.tri : null;
}


canvas.addEventListener('pointermove', ev => {
  camState.mouse.set((ev.clientX / innerWidth) * 2 - 1, (ev.clientY / innerHeight) * 2 - 1);
  if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, { x:ev.clientX, y:ev.clientY });

  /* 双指捏合：两指间距变化直接映射成缩放，不触发旋转与点击 */
  if (pinch && pointers.size >= 2){
    const two = [...pointers.values()];
    const dist = Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y);
    if (dist > 0 && pinch.dist > 0){
      camState.zoomTarget = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, pinch.zoom * (pinch.dist / dist)));   /* 张开手指 = 靠近放大 */
    }
    dragMoved = true;
    return;
  }
  if (pointerDown){
    const dx = ev.clientX - pointerDown.x;
    const dy = ev.clientY - pointerDown.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
    if (dragMoved){
      state.spinTo = null;
      state.angle += dx * 0.0055;                 /* 左右拖：盘面自转 */
      state.tiltTarget -= dy * 0.0060;            /* 上下拖：盘面俯仰 */
      state.tiltTarget = Math.max(TILT_MIN, Math.min(TILT_MAX, state.tiltTarget));
      pointerDown.x = ev.clientX;
      pointerDown.y = ev.clientY;
      state.hover = true;
    }
    return;
  }
  const i = pick(ev);
  state.hover = i >= 0;
  canvas.style.cursor = i >= 0 ? 'pointer' : 'grab';
  setHoverTerm(i);
  setHoverTri(i >= 0 ? null : pickTri(ev), ev);
}, { passive:true });

/* 离开画布先留 900ms：足够把鼠标挪到卡片上点「查看详情」，
   真正的恢复时机是这句过期、或鼠标进了卡片又离开、或点了别处 */
let hoverClearTimer = 0;
canvas.addEventListener('pointerleave', () => {
  clearTimeout(hoverClearTimer);
  hoverClearTimer = setTimeout(() => { setHoverTerm(-1); setHoverTri(null); }, 900);
});
if (infoEl){
  infoEl.addEventListener('pointerenter', () => clearTimeout(hoverClearTimer));
  infoEl.addEventListener('pointerleave', () => setHoverTerm(-1));
}

/* 滚轮缩放：向上推放大、向下拉缩小（同时拦住页面滚动） */
canvas.addEventListener('wheel', ev => {
  ev.preventDefault();
  if (state.detail) return;
  const step = Math.exp(Math.max(-120, Math.min(120, ev.deltaY)) * 0.0016);
  zoomBy(step);
}, { passive:false });

canvas.addEventListener('pointerdown', ev => {
  pointers.set(ev.pointerId, { x:ev.clientX, y:ev.clientY });

  if (pointers.size === 2){
    const two = [...pointers.values()];
    pinch = { dist: Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y), zoom: camState.zoomTarget };
    pointerDown = null;          /* 捏合期间不做自转 */
    dragMoved = true;            /* 捏合结束不误触跳转 */
    return;
  }

  pointerDown = { x:ev.clientX, y:ev.clientY };
  dragMoved = false;
  setHoverTerm(-1); setHoverTri(null);   /* 一按下就当预览结束，别再挂着 */
  canvas.style.cursor = 'grabbing';
});

function releasePointer(ev){
  pointers.delete(ev.pointerId);
  if (pointers.size < 2) pinch = null;
}
window.addEventListener('pointercancel', releasePointer);

window.addEventListener('pointerup', ev => {
  releasePointer(ev);
  if (pinch) return;               /* 还有一指按着，仍在捏合 */
  const wasDrag = dragMoved;
  /* 按下时是否真的落在画布上：详情页 / 起卦面板 / 顶栏按钮都收不到 pointerdown */
  const startedOnCanvas = pointerDown !== null;
  pointerDown = null;
  dragMoved = false;
  state.hover = false;
  canvas.style.cursor = 'grab';
  /* 只在画布上松手才清预览：点卡片按钮时 pointerup 会先于 click 到达，
     提前清掉会让按钮打开错的节气 */
  if (ev.target === canvas){ setHoverTerm(-1); setHoverTri(null); }
  if (wasDrag) return;
  /* 按下的位置不在画布上（点的是详情页、起卦面板或顶栏按钮），就不能拿松手坐标
     去拾取节气，否则会「穿过」覆盖层，点到下面的盘面 */
  if (!startedOnCanvas) return;
  if (state.detail) return;
  const hit = pick(ev);
  if (hit >= 0) absorbOpen(hit, ev.clientX, ev.clientY);   // 点击节气 -> 飞出、吸收、光波，随后进详情
});

/* 双击盘面：视角回到默认俯仰 */
canvas.addEventListener('dblclick', () => { state.tiltTarget = TILT; });

document.querySelectorAll('[data-speed]').forEach(btn => {
  btn.addEventListener('click', () => {
    state.speed = parseFloat(btn.dataset.speed);
    state.paused = false;
    document.querySelector('[data-pause]').classList.remove('on');
    document.querySelectorAll('[data-speed]').forEach(b => b.classList.toggle('on', b === btn));
  });
});
document.querySelector('[data-pause]').addEventListener('click', ev => {
  state.paused = !state.paused;
  ev.currentTarget.classList.toggle('on', state.paused);
});
/* 全屏过渡期间 resize 会连发几十条，每条都 setSize 就要重新分配一次
   GPU 后备缓冲（200 万像素级），叠起来就是肉眼可见的长卡顿。
   合并到每帧一次，并且尺寸没变直接跳过。 */
let rzRaf = 0, rzW = innerWidth, rzH = innerHeight;
addEventListener('resize', () => {
  if (rzRaf) return;
  rzRaf = requestAnimationFrame(() => {
    rzRaf = 0;
    if (innerWidth === rzW && innerHeight === rzH) return;
    rzW = innerWidth; rzH = innerHeight;
    camera.aspect = innerWidth / innerHeight;
    fitCamera();
    /* 窗口 <-> 全屏切换时面积会变三倍多，pixelRatio 必须跟着重算 */
    renderer.setPixelRatio(fitDPR());
    renderer.setSize(innerWidth, innerHeight);
  });
});

/* ================= 数据来源：有本地服务走接口，没有就回退内置数据 ================= */
/* 把 '2026-12-04 14:15' 取成 '14:15' */
const clockOf = l => (l && l.time ? String(l.time).slice(11, 16) : '');

/* 本机当前时刻，秒级；状态条显示它，天气观测时刻放在悬停提示里 */
function nowClock(){
  const d = new Date();
  return SOLAR.pad2(d.getHours()) + ':' + SOLAR.pad2(d.getMinutes()) + ':' + SOLAR.pad2(d.getSeconds());
}
function tickSourceTime(){
  const l = state.live;
  if (!state.online || !l || !iApiText) return;
  iApiText.textContent = Math.round(l.temp) + '℃ ' + l.sky + ' · ' + nowClock();
}

function setSource(){
  const on = !!state.online, l = state.live;
  iApi.classList.toggle('live', on);
  /* 没连上后端（file:// 打开、或服务没起）时整条来源提示不显示，
     不再写「内置数据 · 离线可用」——展示时不需要让人看见这句话 */
  iApi.hidden = !on;
  if (!on){
    iApiText.textContent = '';
    iApi.removeAttribute('title');
  }
  else if (l){
    iApiText.textContent = Math.round(l.temp) + '℃ ' + l.sky + ' · ' + nowClock();
    iApi.title = '天气观测于 ' + clockOf(l) + ' · ' + (l.place || '泸州');
  }
  else {
    /* 线上后端在阿里云函数计算，本地才是 8787 */
    var remote = !/^(127\.0\.0\.1|localhost)$/.test(location.hostname);
    iApiText.textContent = remote ? '云端接口 · 已连接' : '本地服务 · Node 8787';
  }
  /* 窄屏状态条是隐藏的，温度放到卡片名字旁的小标签上 */
  if (iNow){
    if (on && l){ iNow.textContent = Math.round(l.temp) + '℃ ' + l.sky; iNow.hidden = false; }
    else { iNow.hidden = true; }
  }
}

/* ============ APP 内实时天气（file: 协议）：直连 Open-Meteo，不依赖本地服务 ============ */
/* 默认城市：四川泸州，和网页版一致；想换城市改这两行即可 */
const APP_GEO = { lat: 28.87, lon: 105.44, place: '泸州' };

const WMO_CN = {
  0:'晴', 1:'晴间多云', 2:'多云', 3:'阴',
  45:'有雾', 48:'雾凇',
  51:'毛毛雨', 53:'毛毛雨', 55:'细密毛毛雨', 56:'冻毛毛雨', 57:'冻毛毛雨',
  61:'小雨', 63:'中雨', 65:'大雨', 66:'冻雨', 67:'强冻雨',
  71:'小雪', 73:'中雪', 75:'大雪', 77:'米雪',
  80:'阵雨', 81:'强阵雨', 82:'暴雨', 85:'阵雪', 86:'强阵雪',
  95:'雷阵雨', 96:'雷阵雨伴冰雹', 99:'强雷雨伴冰雹'
};
/* 天气码 → 氛围粒子类型（晴 / 云 / 雾 / 雨 / 雪 / 雷） */
function wmoKind(c){
  if (c === 0 || c === 1) return 'sun';
  if (c <= 3) return 'cloud';
  if (c <= 48) return 'fog';
  if (c >= 95) return 'storm';
  if (c >= 85 || (c >= 71 && c <= 77)) return 'snow';
  if (c >= 51) return 'rain';
  return 'cloud';
}
const WIND8 = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
function windCN(deg, kmh){
  const dir = WIND8[Math.round((deg || 0) / 45) % 8];
  const lv = kmh < 1 ? '0 级' : kmh < 6 ? '1 级' : kmh < 12 ? '2 级' : kmh < 20 ? '3 级'
    : kmh < 29 ? '4 级' : kmh < 39 ? '5 级' : kmh < 50 ? '6 级' : '7 级以上';
  return dir + ' ' + lv;
}

/* 原生桥：安卓壳里注入 NativeWeather，异步回填 window.__nativeWeather(json) */
function nativeGet(url){
  if (!window.NativeWeather || typeof NativeWeather.get !== 'function') return Promise.resolve(null);
  return new Promise(res => {
    let done = false;
    const tm = setTimeout(() => finish(null), 9000);
    function finish(v){
      if (done) return;
      done = true;
      clearTimeout(tm);
      window.__nativeWeather = null;
      res(v);
    }
    window.__nativeWeather = finish;
    try{ NativeWeather.get(url); }catch(e){ finish(null); }
  });
}
/* 取 JSON：先试浏览器直连，被跨域或网络挡住时再走原生桥 */
async function getJSON(url){
  try{
    const ctl = new AbortController();
    const guard = setTimeout(() => ctl.abort(), 4500);
    const r = await fetch(url, { cache:'no-store', signal:ctl.signal });
    clearTimeout(guard);
    if (r.ok) return await r.json();
  }catch(e){}
  const raw = await nativeGet(url);
  if (typeof raw === 'string' && raw.length > 2){
    try{
      const d = JSON.parse(raw);
      if (d && !d.error) return d;
    }catch(e){}
  }
  return null;
}

async function loadAppLive(){
  const u = 'https://api.open-meteo.com/v1/forecast'
    + '?latitude=' + APP_GEO.lat + '&longitude=' + APP_GEO.lon
    + '&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m'
    + '&timezone=Asia/Shanghai';
  try{
    const raw = await getJSON(u);
    const c = raw && raw.current;
    if (!c || typeof c.temperature_2m !== 'number') return null;
    const code = c.weather_code;
    state.live = {
      place: APP_GEO.place,
      lat: raw.latitude, lon: raw.longitude,
      time: String(c.time).replace('T', ' '),
      temp: c.temperature_2m,
      feels: c.apparent_temperature,
      hum: c.relative_humidity_2m,
      rain: c.precipitation,
      code,
      sky: WMO_CN[code] || (code >= 95 ? '雷阵雨' : code >= 71 ? '降雪' : code >= 51 ? '降雨' : '阴'),
      type: wmoKind(code),
      wind: windCN(c.wind_direction_10m, c.wind_speed_10m),
      source: 'open-meteo'
    };
    state.online = true;
    return state.live;
  }catch(e){ return null; }
}

/* 实时天气：网页版走本地服务代理，APP 内直连上游；拿不到就静默跳过 */
async function loadLive(){
  if (location.protocol === 'file:') return loadAppLive();

  try{
    const r = await fetch('/api/live', { cache:'no-store' });
    if (!r.ok) return null;
    const d = await r.json();
    if (typeof d.temp !== 'number') return null;
    state.live = d;
    return d;
  }catch(e){ return null; }
}

async function loadServerData(){
  if (location.protocol === 'file:'){ state.online = false; return false; }
  try{
    const r = await fetch('/api/all', { cache:'no-store' });
    if (!r.ok) return false;
    const d = await r.json();
    if (!Array.isArray(d.terms) || d.terms.length !== 24) return false;
    TERMS.splice(0, TERMS.length, ...d.terms);
    DETAILS.splice(0, DETAILS.length, ...d.details);
    WEATHER.splice(0, WEATHER.length, ...d.weather);
    state.online = true;
    return true;
  }catch(e){ state.online = false; return false; }
}

setSource();

/* ================= 昼夜：按真实日出日落决定盘面明暗 ================= */
const DAY_GEO = { lat: 28.8576, lon: 105.4462 };
let dayLight = .5, dayLightTarget = .5, dayLightAt = 0;

/* 0 = 深夜，1 = 正午；日出日落前后各留 50 分钟的微亮过渡 */
function sunFactor(){
  const now = new Date();
  let info = null;
  try { info = window.SUN.dayInfo(now, DAY_GEO.lat, DAY_GEO.lon); } catch (e) { return .5; }
  if (!info || !isFinite(info.sunrise) || !isFinite(info.sunset)) return .5;
  const m = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  if (m <= info.sunrise){
    const pre = info.sunrise - m;
    return pre < 50 ? .18 * (1 - pre / 50) : 0;
  }
  if (m >= info.sunset){
    const post = m - info.sunset;
    return post < 50 ? .18 * (1 - post / 50) : 0;
  }
  return Math.pow(Math.sin(Math.PI * (m - info.sunrise) / (info.sunset - info.sunrise)), 1.3);
}

function refreshDayLight(force){
  if (!force && Date.now() - dayLightAt < 30000) return;
  dayLightAt = Date.now();
  dayLightTarget = sunFactor();
  /* 挂到 <html data-daylight> 上：方便排查，也留给 CSS 做夜间微调 */
  document.documentElement.dataset.daylight = dayLightTarget.toFixed(2);
}

/* ================= 交节前 24 小时：对应扇区极缓慢地亮一下 ================= */
const eveGlow = new THREE.Mesh(
  new THREE.RingGeometry(3.56, 4.46, 48, 1, rad(90 - 6.4), rad(12.8)),
  new THREE.MeshBasicMaterial({ color:GOLD, transparent:true, opacity:0,
    side:THREE.DoubleSide, depthWrite:false })
);
eveGlow.position.z = .055;
eveGlow.renderOrder = 5;
eveGlow.visible = false;
dial.add(eveGlow);
let eveIdx = -1, evePhase = 0;

function refreshEve(){
  const left = nextMs - Date.now();
  const on = nextMs > 0 && left > 0 && left <= 864e5;
  const idx = on ? nextIndex : -1;
  if (idx === eveIdx) return;
  eveIdx = idx;
  if (idx < 0){ eveGlow.visible = false; eveGlow.material.opacity = 0; return; }
  eveGlow.visible = true;
  eveGlow.rotation.z = -rad(idx * 15);
  evePhase = 0;
}

/* ================= 主循环 ================= */
/* ================= 主循环 ================= */
const clock = new THREE.Clock();
const parentQ = new THREE.Quaternion();
let elapsed = 0;

function frame(){
  requestAnimationFrame(frame);
  /* 被全屏层盖住时整帧跳过，只把时间基准吃掉，恢复后不会跳帧 */
  if (window.SCENE_PAUSED) { clock.getDelta(); return; }
  const dt = Math.min(clock.getDelta(), .05);
  elapsed += dt;

  if (!state.paused && !state.hover && !state.detail && state.spinTo === null){
    state.angle += dt * (Math.PI * 2 / 240) * state.speed;
  }
  if (state.spinTo !== null){
    const dd = state.spinTo - state.angle;
    state.angle += dd * Math.min(1, dt * 3.4);
    if (Math.abs(dd) < 0.004){ state.angle = state.spinTo; state.spinTo = null; }
  }

  state.tilt += (state.tiltTarget - state.tilt) * Math.min(1, dt * 9);
  updateIntro(dt);
  formaGrp.rotation.x = state.tilt;
  formaGrp.rotation.z = state.angle;
  if (Math.abs(dial.scale.x - 1) > .0005){
    dial.scale.setScalar(dial.scale.x + (1 - dial.scale.x) * Math.min(1, dt * 6));
  }
  dial.rotation.x = state.tilt;
  dial.rotation.z = state.angle;
  taijiGrp.rotation.z = -state.angle * 1.45;
applyTaijiHide();

  /* 详情页：盘被盖住了，标签朝向、扇区呼吸、粒子漂浮这些全都白算 ——
     尤其粒子的 needsUpdate 会每帧重传一整块顶点缓冲，白白吃掉帧。
     这几样一律跳过，只留相机和灯光，退出时靠 lerp 自然接上。 */
  if (!state.detail){
    dial.getWorldQuaternion(parentQ).invert();
    labels.forEach(l => {
      l.mesh.quaternion.copy(parentQ).multiply(camera.quaternion);
    });

    sectors.forEach(s => {
      const tgt = s.userData.target ?? .035;
      s.material.opacity += (tgt - s.material.opacity) * Math.min(1, dt * 8);
    });

    const pos = pGeo.attributes.position.array;
    pMat.color.lerp(camState.targetTint, Math.min(1, dt * 2));
    for (let i = 0; i < P_MAX; i++){
      const k = i * 3;
      pos[k+1] += camState.targetVy * dt;
      pos[k]   += Math.sin(elapsed * camState.targetSwaySpeed + pPhase[i]) * camState.targetSway * dt;
      pos[k+2] += Math.cos(elapsed * .5 + pPhase[i]) * .05 * dt;
      if (camState.targetVy < 0 && pos[k+1] < -6.5){
        pos[k+1] = 6.5; pos[k] = rnd(-7, 7); pos[k+2] = rnd(-3.5, 4.5);
      }
      if (camState.targetVy > 0 && pos[k+1] > 6.5){
        pos[k+1] = -6.5; pos[k] = rnd(-7, 7); pos[k+2] = rnd(-3.5, 4.5);
      }
    }
    pGeo.attributes.position.needsUpdate = true;

    stars.rotation.y += dt * .006;
    stars.rotation.x = Math.sin(elapsed * .05) * .04;

    pulses.forEach(p => {
      if (p.t >= 1) return;
      p.t = Math.min(1, p.t + dt * .85);
      p.mesh.scale.setScalar(1 + p.t * 5.2);
      p.mesh.material.opacity = (1 - p.t) * .55;
      if (p.t >= 1) p.mesh.visible = false;
    });
  }

  /* 昼夜：天光缓慢跟随真实时刻；夜里盘面更沉、星更亮 */
  dayLight += (dayLightTarget - dayLight) * Math.min(1, dt * .55);
  fill.intensity = 11.7 + dayLight * 3.3 + Math.sin(elapsed * .9) * 1.4;
  key.intensity  = 2.24 + dayLight * .52;
  if (stars.material) stars.material.opacity = .40 + (1 - dayLight) * .40;

  /* 交节前夜：扇区外缘慢慢亮、慢慢暗，周期约 6 秒 */
  if (eveIdx >= 0){
    evePhase += dt;
    eveGlow.material.opacity = .10 + .085 * (0.5 - 0.5 * Math.cos(evePhase * 1.05));
  }

  /* 滚轮缩放做缓动，避免一顿一顿 */
  if (Math.abs(camState.zoom - camState.zoomTarget) > 0.0005){
    camState.zoom += (camState.zoomTarget - camState.zoom) * Math.min(1, dt * 6);
    applyZoom();
  }

  camState.smooth.lerp(camState.mouse, Math.min(1, dt * 3));
  camera.position.set(
    camState.base.x + camState.smooth.x * .75,
    camState.base.y - camState.smooth.y * .5,
    camState.base.z
  );
  camera.lookAt(0, 0, 0);

  key.color.lerp(keyLightTarget, Math.min(1, dt * 1.2));
  /* 详情页把盘面整个盖住了（还叠了 blur + backdrop-filter），
     这时继续渲染只会让那层模糊每帧重算，白掉一半帧；
     画布保持最后一帧，退出详情后自然恢复。 */
  if (!state.detail) renderer.render(scene, camera);
}

/* ================= 启动 ================= */
async function boot(){
  await loadServerData();   /* 有本地服务时以后端数据为准 */
  await loadLive();         /* 实时天气，失败就跳过 */
  setSource();
  try{
    await document.fonts.load('500 118px "Noto Serif SC"');
    await document.fonts.ready;
  }catch(e){}
  buildLabels();
  buildFormation();
  if (INTRO.on) {
    /* 趁开场遮罩还盖着，先把盘面的着色器全部编译好。
       否则遮挡一撤、实体盘面入场的那一帧要现场编译几十个 program，
       实测能卡掉三四百毫秒，正好卡在粒子刚刚聚拢成形的地方。 */
    dial.visible = true;
    /* compile 只编译着色器，不传贴图；再真画一帧，把 24 张节气文字贴图
       和所有材质都上传到显存，交棒那一刻才不会现场做这一堆事 */
    try { renderer.compile(scene, camera); renderer.render(scene, camera); } catch (e) {}
    dial.visible = false;
  }
  computeToday();
  state.selected = nowIndex;
  paintUI(nowIndex);
  applySeason(SEASON_KEY(nowIndex), true);
  refreshDayLight(true);
  refreshEve();
  applyWeather(nowIndex, true);
  fitCamera();
  frame();
  route();

  /* 全年时间轴 + 昼长曲线：点节点直接转到该节气 */
  if (window.TIMELINE){
    TIMELINE.init({ onPick: i => jumpTo(i) });
    TIMELINE.setActive(state.selected);
  }
  setTimeout(() => {
    document.getElementById('loader').classList.add('done');
    INTRO.go = true;
  }, 420);
  setInterval(async () => { await loadLive(); setSource(); applyWeather(state.selected, true); }, 5 * 60 * 1000);
  setInterval(tickCountdown, 1000);   /* 倒计时每秒走一格 */

  /* 窄屏排版：把卡片实际高度同步给 --info-h，速度条据此贴在卡片上方，永不重叠 */
  const infoBox = document.querySelector('.info');
  if (infoBox && window.ResizeObserver){
    const syncInfoH = () => document.documentElement.style.setProperty('--info-h', infoBox.offsetHeight + 'px');
    new ResizeObserver(syncInfoH).observe(infoBox);
    syncInfoH();
  }
}
/* ================= 顶部工作台 ================= */
const SEASON_FIRST = { spring:3, summer:9, autumn:15, winter:21 };  // 立春 / 立夏 / 立秋 / 立冬

function syncBench(){
  document.querySelectorAll('.bench-season button').forEach(b => {
    b.classList.toggle('on', b.dataset.season === state.season);
  });
  const t = document.getElementById('bToday');
  if (t) t.classList.toggle('on', state.selected === nowIndex);
}

/* 把第 i 个节气转到正上方（走最短路径） */
function spinToTerm(i){
  const tau = Math.PI * 2;
  let target = -rad(i * 15);
  while (target - state.angle > Math.PI) target -= tau;
  while (state.angle - target > Math.PI) target += tau;
  state.spinTo = target;
}

function jumpTo(i){
  state.selected = i;
  applySeason(SEASON_KEY(i));
  applyWeather(i);
  paintUI(i);
  spinToTerm(i);
}

document.querySelectorAll('.bench-season button').forEach(b => {
  b.addEventListener('click', () => jumpTo(SEASON_FIRST[b.dataset.season]));
});

const bTodayBtn = document.getElementById('bToday');
const bDetailBtn = document.getElementById('bDetail');
const bCardBtn = document.getElementById('bCard');
const bFullBtn = document.getElementById('bFull');

if (bTodayBtn) bTodayBtn.addEventListener('click', () => jumpTo(nowIndex));
const bYearBtn = document.getElementById('bYear');
if (bYearBtn) bYearBtn.addEventListener('click', () => { if (window.TIMELINE) TIMELINE.toggle(); });
if (bDetailBtn) bDetailBtn.addEventListener('click', () => absorbOpen(state.selected));
/* 顶部搜索：选中节气与点击盘面走同一条链路（字飞出 → 吸收 → 光波 → 详情） */
if (window.SEARCH){
  window.SEARCH.init({
    onPick: i => {
      const p = window.TERM_POINT ? window.TERM_POINT(i) : null;
      absorbOpen(i, p && p.x, p && p.y);
    }
  });
}
if (bCardBtn) bCardBtn.addEventListener('click', () => {
  const off = document.body.classList.toggle('card-off');
  bCardBtn.classList.toggle('on', !off);
});
if (bFullBtn) bFullBtn.addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
});
document.addEventListener('fullscreenchange', () => {
  if (bFullBtn) bFullBtn.classList.toggle('on', !!document.fullscreenElement);
});

boot();  }

/* 七十二候总历、以及以后任何画布外的入口，都用这一句打开某个节气的介绍页；
   走的是和点击盘面、顶部搜索完全同一条吸收动效链路 */
window.OPEN_DETAIL = function (i, x, y) {
  if (i < 0 || i >= 24) return;
  const fn = window.ABSORB_OPEN;
  if (typeof fn === "function") { fn(i, x, y); return; }
  location.hash = "#t" + (i + 1);        /* 动效不在也照样进得去 */
};
})();


