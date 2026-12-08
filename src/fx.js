// 타격감: 파티클, 충격파, 베기 궤적, 경고 표시, 번개, 데미지 숫자, 흔들림, 히트스톱
import * as THREE from 'three';
import { G } from './state.js';
import { rand, TAU } from './util.js';

const MAXP = 2500;
const P = { mesh: null, n: 0, x: new Float32Array(MAXP), y: new Float32Array(MAXP), z: new Float32Array(MAXP),
  vx: new Float32Array(MAXP), vy: new Float32Array(MAXP), vz: new Float32Array(MAXP), life: new Float32Array(MAXP), max: new Float32Array(MAXP),
  size: new Float32Array(MAXP), grav: new Float32Array(MAXP), rot: new Float32Array(MAXP), col: [] };
const pools = { ring: [], arc: [], tele: [], beam: [], disc: [] };
const active = [];
const dmgEls = []; let dmgLayer;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color(), _e = new THREE.Euler();

export function initFx(scene) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  P.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), MAXP);
  P.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  P.mesh.setColorAt(0, _c.set(0xffffff));
  P.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  P.mesh.count = 0; P.mesh.frustumCulled = false;
  scene.add(P.mesh);
  for (let i = 0; i < MAXP; i++) P.col.push(new THREE.Color());
  dmgLayer = document.getElementById('dmg');
  for (let i = 0; i < 90; i++) {
    const d = document.createElement('div'); d.className = 'dn'; d.style.display = 'none'; dmgLayer.appendChild(d);
    dmgEls.push({ el: d, life: 0, x: 0, y: 0, z: 0, vy: 0 });
  }
}

export function burst(x, y, z, color, n = 10, speed = 5, size = 0.18, life = 0.5, grav = -14, up = 3) {
  const c = _c.set(color);
  for (let k = 0; k < n; k++) {
    if (P.n >= MAXP) return;
    const i = P.n++;
    const a = Math.random() * TAU, s = speed * (0.4 + Math.random() * 0.8);
    P.x[i] = x; P.y[i] = y; P.z[i] = z;
    P.vx[i] = Math.cos(a) * s; P.vz[i] = Math.sin(a) * s; P.vy[i] = up * (0.5 + Math.random());
    P.life[i] = P.max[i] = life * (0.6 + Math.random() * 0.6);
    P.size[i] = size * (0.6 + Math.random() * 0.8); P.grav[i] = grav; P.rot[i] = Math.random() * TAU;
    P.col[i].copy(c).offsetHSL(0, 0, (Math.random() - 0.5) * 0.15);
  }
}
// 방향성 불꽃 (베기 방향으로 튐)
export function sparks(x, y, z, dx, dz, color, n = 8, speed = 9) {
  const c = _c.set(color);
  for (let k = 0; k < n; k++) {
    if (P.n >= MAXP) return;
    const i = P.n++;
    const a = Math.atan2(dz, dx) + (Math.random() - 0.5) * 1.6, s = speed * (0.5 + Math.random());
    P.x[i] = x; P.y[i] = y; P.z[i] = z;
    P.vx[i] = Math.cos(a) * s; P.vz[i] = Math.sin(a) * s; P.vy[i] = 2 + Math.random() * 4;
    P.life[i] = P.max[i] = 0.25 + Math.random() * 0.2; P.size[i] = 0.1 + Math.random() * 0.08; P.grav[i] = -20; P.rot[i] = 0;
    P.col[i].copy(c);
  }
}

function updateParticles(dt) {
  let n = P.n;
  for (let i = 0; i < n; i++) {
    P.life[i] -= dt;
    if (P.life[i] <= 0) {
      n--; // swap remove
      P.x[i] = P.x[n]; P.y[i] = P.y[n]; P.z[i] = P.z[n]; P.vx[i] = P.vx[n]; P.vy[i] = P.vy[n]; P.vz[i] = P.vz[n];
      P.life[i] = P.life[n]; P.max[i] = P.max[n]; P.size[i] = P.size[n]; P.grav[i] = P.grav[n]; P.rot[i] = P.rot[n]; P.col[i].copy(P.col[n]);
      i--; continue;
    }
    P.vy[i] += P.grav[i] * dt;
    const drag = Math.exp(-2.5 * dt);
    P.vx[i] *= drag; P.vz[i] *= drag;
    P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.z[i] += P.vz[i] * dt;
    if (P.y[i] < 0.05) { P.y[i] = 0.05; P.vy[i] *= -0.3; P.vx[i] *= 0.6; P.vz[i] *= 0.6; }
    P.rot[i] += dt * 6;
  }
  P.n = n;
  for (let i = 0; i < n; i++) {
    const k = P.life[i] / P.max[i], s = P.size[i] * Math.min(1, k * 2);
    _p.set(P.x[i], P.y[i], P.z[i]); _e.set(P.rot[i], P.rot[i] * 0.7, 0); _q.setFromEuler(_e); _s.set(s, s, s);
    _m.compose(_p, _q, _s); P.mesh.setMatrixAt(i, _m); P.mesh.setColorAt(i, P.col[i]);
  }
  P.mesh.count = n;
  P.mesh.instanceMatrix.needsUpdate = true;
  if (P.mesh.instanceColor) P.mesh.instanceColor.needsUpdate = true;
}

// ---- 풀링된 메시 효과 ----
function getPooled(kind, make) {
  const p = pools[kind];
  for (const o of p) if (!o.userData.busy) { o.userData.busy = true; o.visible = true; return o; }
  const o = make(); o.userData.busy = true; G.scene.add(o); p.push(o); return o;
}
function release(o) { o.userData.busy = false; o.visible = false; }

const ringGeo = new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2);
export function shockwave(x, z, radius, color = 0xffffff, life = 0.35) {
  const o = getPooled('ring', () => new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })));
  o.material.color.set(color); o.position.set(x, 0.08, z); o.scale.setScalar(0.1);
  active.push({ o, t: 0, life, upd: (k) => { o.scale.setScalar(0.2 + radius * Math.pow(k, 0.5)); o.material.opacity = (1 - k) * 0.9; } });
}

const arcGeos = {};
// 베기 궤적: 플레이어 앞 부채꼴
export function slashArc(x, z, yaw, range, arcDeg, color = 0xffffff, life = 0.16, y = 0.9) {
  const key = range.toFixed(1) + '_' + arcDeg;
  if (!arcGeos[key]) {
    const th = (arcDeg * Math.PI) / 180;
    const g = new THREE.RingGeometry(range * 0.45, range, 24, 1, -th / 2, th);
    g.rotateX(-Math.PI / 2); g.rotateY(-Math.PI / 2); // 부채꼴 중심이 +Z를 향하게
    arcGeos[key] = g;
  }
  const o = getPooled('arc', () => new THREE.Mesh(arcGeos[key], new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })));
  o.geometry = arcGeos[key];
  o.material.color.set(color); o.position.set(x, y, z); o.rotation.set(0, yaw, 0);
  active.push({ o, t: 0, life, upd: (k) => { o.material.opacity = (1 - k) * 0.85; o.scale.setScalar(0.85 + k * 0.25); } });
}

const discGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
const rectGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
/** 경고 표시 (원 또는 직선). 반환 객체의 .done=true 로 제거 */
export function telegraph(opt) {
  const kind = opt.rect ? 'tele_r' : 'tele';
  const o = getPooled(kind === 'tele' ? 'tele' : 'disc', () => {
    const g = new THREE.Group();
    const outer = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.18, depthWrite: false }));
    const inner = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.35, depthWrite: false }));
    g.add(outer, inner); g.userData.outer = outer; g.userData.inner = inner; return g;
  });
  const { outer, inner } = o.userData;
  const geo = opt.rect ? rectGeo : discGeo;
  outer.geometry = geo; inner.geometry = geo;
  const col = opt.color || 0xff3b30;
  outer.material.color.set(col); inner.material.color.set(col);
  o.position.set(opt.x, 0.06 + Math.random() * 0.01, opt.z);
  o.rotation.set(0, opt.yaw || 0, 0);
  const h = { done: false, o };
  const dur = opt.time;
  if (opt.rect) { outer.scale.set(opt.w, 1, opt.len); }
  else outer.scale.set(opt.r, 1, opt.r);
  active.push({ o, t: 0, life: dur, h, upd: (k) => {
    if (opt.follow) { o.position.x = opt.follow.x; o.position.z = opt.follow.z; }
    if (opt.rect) inner.scale.set(opt.w, 1, opt.len * k); else inner.scale.set(opt.r * k, 1, opt.r * k);
    outer.material.opacity = 0.16 + Math.sin(k * 30) * 0.05;
  } });
  return h;
}

const beamGeo = new THREE.CylinderGeometry(0.35, 0.35, 1, 8, 1, true).translate(0, 0.5, 0);
export function lightning(x, z, color = 0xbfe4ff) {
  const o = getPooled('beam', () => new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending })));
  o.material.color.set(color); o.position.set(x, 0, z); o.scale.set(1, 18, 1); o.rotation.set(0, 0, 0);
  active.push({ o, t: 0, life: 0.22, upd: (k) => { o.material.opacity = 1 - k; o.scale.x = o.scale.z = 1.2 - k; } });
  burst(x, 0.3, z, color, 12, 6, 0.15, 0.4);
}
// 두 점 사이 광선 (연쇄 번개, 햇살 창)
export function beamLine(x1, z1, x2, z2, color = 0xfff3a0, width = 0.25, life = 0.18, y = 1.0) {
  const o = getPooled('beam', () => new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending })));
  const L = Math.hypot(x2 - x1, z2 - z1);
  o.material.color.set(color); o.position.set(x1, y, z1);
  o.rotation.set(Math.PI / 2, 0, 0); o.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.atan2(x2 - x1, z2 - z1));
  o.scale.set(width / 0.35, L, width / 0.35);
  active.push({ o, t: 0, life, upd: (k) => { o.material.opacity = 1 - k; } });
}

function updateActive(dt) {
  for (let i = active.length - 1; i >= 0; i--) {
    const a = active[i];
    a.t += dt;
    const k = Math.min(1, a.t / a.life);
    if (a.h && a.h.done) { release(a.o); active.splice(i, 1); continue; }
    a.upd(k);
    if (k >= 1) { if (a.h) a.h.done = true; release(a.o); active.splice(i, 1); }
  }
}
export function clearFx() {
  for (const a of active) { if (a.h) a.h.done = true; release(a.o); }
  active.length = 0; P.n = 0; P.mesh.count = 0;
  for (const d of dmgEls) { d.life = 0; d.el.style.display = 'none'; }
}

// ---- 데미지 숫자 ----
let dmgIdx = 0;
export function damageNumber(x, y, z, value, kind = 'normal') {
  const d = dmgEls[dmgIdx]; dmgIdx = (dmgIdx + 1) % dmgEls.length;
  d.x = x + rand(-0.3, 0.3); d.y = y; d.z = z + rand(-0.3, 0.3); d.life = d.max = kind === 'crit' ? 0.9 : 0.7; d.vy = kind === 'crit' ? 3.4 : 2.6;
  d.el.className = 'dn ' + kind;
  d.el.textContent = typeof value === 'number' ? Math.round(value) : value;
  d.el.style.display = 'block';
}
const _v = new THREE.Vector3();
function updateDmg(dt) {
  const w = innerWidth, h = innerHeight;
  for (const d of dmgEls) {
    if (d.life <= 0) continue;
    d.life -= dt;
    if (d.life <= 0) { d.el.style.display = 'none'; continue; }
    d.y += d.vy * dt; d.vy -= 5 * dt;
    _v.set(d.x, d.y, d.z).project(G.camera);
    const sx = (_v.x * 0.5 + 0.5) * w, sy = (-_v.y * 0.5 + 0.5) * h;
    const k = d.life / d.max;
    const sc = k > 0.8 ? 1 + (k - 0.8) * 3 : 1;
    d.el.style.transform = `translate(${sx | 0}px, ${sy | 0}px) translate(-50%, -50%) scale(${sc.toFixed(2)})`;
    d.el.style.opacity = Math.min(1, k * 2.5).toFixed(2);
  }
}

// ---- 흔들림 / 히트스톱 / 화면 번쩍 ----
export function shake(amount) { G.shake = Math.min(1.2, Math.max(G.shake, amount)); }
export function hitstop(sec) { G.hitstop = Math.max(G.hitstop, sec); }
let flashEl;
export function screenFlash(color = 'rgba(255,60,60,0.35)') {
  flashEl = flashEl || document.getElementById('flash');
  flashEl.style.transition = 'none'; flashEl.style.background = color; flashEl.style.opacity = '1';
  requestAnimationFrame(() => { flashEl.style.transition = 'opacity 0.35s'; flashEl.style.opacity = '0'; });
}

export function updateFx(dt, realDt) {
  updateParticles(dt);
  updateActive(dt);
  updateDmg(realDt);
}
