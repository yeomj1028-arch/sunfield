// 뱀서류 자동 무기 + 레벨업 선택지
import * as THREE from 'three';
import { G } from './state.js';
import { dealDamage, hitCircle, firePlayer, nearestEnemy } from './combat.js';
import { lightning, beamLine, burst, shockwave } from './fx.js';
import { shuffle, TAU, dist2, pick } from './util.js';

export const WEAPONS = {
  leaf: { name: '회전 잎사귀', icon: '🍀', desc: (l) => `잎사귀 ${2 + l}장이 주변을 돌며 ${6 + l * 3} 피해` },
  seed: { name: '유도 씨앗', icon: '🌰', desc: (l) => `${(1.3 - l * 0.12).toFixed(2)}초마다 씨앗 ${Math.ceil(l / 2)}발이 적을 쫓아 ${10 + l * 4} 피해` },
  bolt: { name: '하늘 낙뢰', icon: '🌩️', desc: (l) => `${(2.4 - l * 0.25).toFixed(2)}초마다 낙뢰 ${l >= 4 ? 2 : 1}번, 범위 ${18 + l * 8} 피해` },
  spear: { name: '햇살 창', icon: '🔆', desc: (l) => `2초마다 꿰뚫는 햇살 ${l >= 3 ? 2 : 1}줄기, ${14 + l * 6} 피해` },
  pollen: { name: '꽃가루 장판', icon: '🌼', desc: (l) => `주변 ${(2.2 + l * 0.35).toFixed(1)}m에 0.5초마다 ${3 + l * 2} 피해 + 둔화` },
  boomerang: { name: '나무 부메랑', icon: '🪃', desc: (l) => `1.6초마다 부메랑 ${1 + Math.floor(l / 2)}개, 왕복하며 ${12 + l * 5} 피해` },
};
export const MAX_WEAPON_LV = 5, MAX_WEAPONS = 4;

const STATS = [
  { id: 'hp', name: '튼튼한 몸', icon: '❤️', desc: '최대 체력 +20, 즉시 20 회복', apply: (p) => { p.lvlStats.hp += 20; p.recompute(); p.heal(20); } },
  { id: 'dmg', name: '힘 단련', icon: '💪', desc: '모든 피해 +10%', apply: (p) => { p.lvlStats.dmg += 0.1; p.recompute(); } },
  { id: 'speed', name: '가벼운 발', icon: '👟', desc: '이동 속도 +8%', apply: (p) => { p.lvlStats.speed += 0.08; p.recompute(); } },
  { id: 'crit', name: '날카로운 눈', icon: '🎯', desc: '치명타 확률 +6%', apply: (p) => { p.lvlStats.crit += 0.06; p.recompute(); } },
  { id: 'magnet', name: '별빛 자석', icon: '🧲', desc: '경험치 획득 범위 +35%', apply: (p) => { p.lvlStats.magnet += 0.35; p.recompute(); } },
  { id: 'cd', name: '집중', icon: '⏳', desc: '특수 공격·자동 무기 재사용 대기 -8%', apply: (p) => { p.lvlStats.cd += 0.08; p.recompute(); } },
  { id: 'armor', name: '단단한 피부', icon: '🛡️', desc: '받는 피해 -6%', apply: (p) => { p.lvlStats.armor += 0.06; p.recompute(); } },
  { id: 'xp', name: '배움의 기쁨', icon: '📖', desc: '경험치 획득 +15%', apply: (p) => { p.lvlStats.xp += 0.15; p.recompute(); } },
];
const HEAL = { id: 'rest', name: '잠깐 휴식', icon: '🍎', desc: '체력 40% 회복', apply: (p) => p.heal(p.maxHp * 0.4) };

export function levelUpOptions(p) {
  const owned = Object.keys(p.weapons);
  const opts = [];
  for (const id in WEAPONS) {
    const lv = p.weapons[id] || 0;
    if (lv >= MAX_WEAPON_LV) continue;
    if (!lv && owned.length >= MAX_WEAPONS) continue;
    opts.push({ kind: 'weapon', id, lv: lv + 1, w: lv ? 1.3 : 1 });
  }
  for (const s of STATS) opts.push({ kind: 'stat', id: s.id, w: 0.8 });
  // 가중치 섞기
  const out = []; const pool = opts.slice();
  while (out.length < 3 && pool.length) {
    let tot = 0; for (const o of pool) tot += o.w; let r = Math.random() * tot; let k = 0;
    for (; k < pool.length; k++) { r -= pool[k].w; if (r <= 0) break; }
    out.push(pool.splice(Math.min(k, pool.length - 1), 1)[0]);
  }
  if (out.length < 3) out.push({ kind: 'stat', id: 'rest' });
  return out.map((o) => {
    if (o.kind === 'weapon') {
      const w = WEAPONS[o.id];
      return { ...o, icon: w.icon, title: w.name, tag: o.lv === 1 ? '새 무기' : `Lv.${o.lv}`, desc: w.desc(o.lv) };
    }
    const s = STATS.find((x) => x.id === o.id) || HEAL;
    return { ...o, icon: s.icon, title: s.name, tag: '능력치', desc: s.desc };
  });
}
export function applyLevelOption(p, o) {
  if (o.kind === 'weapon') { p.weapons[o.id] = o.lv; return; }
  const s = STATS.find((x) => x.id === o.id) || HEAL; s.apply(p);
}

// ---------- 자동 무기 동작 ----------
const T = {}; // 타이머
let leafMesh, pollenDisc;
const leafHit = new Map();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();

export function initWeapons(scene) {
  const g = new THREE.SphereGeometry(0.5, 8, 4); g.scale(0.55, 0.12, 1);
  leafMesh = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0x5fd35a, emissive: 0x1c5a10 }), 8);
  leafMesh.count = 0; leafMesh.frustumCulled = false; scene.add(leafMesh);
  pollenDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe36b, transparent: true, opacity: 0.22, depthWrite: false }));
  pollenDisc.visible = false; scene.add(pollenDisc);
}
export function resetWeapons() { for (const k in T) delete T[k]; leafHit.clear(); if (leafMesh) leafMesh.count = 0; if (pollenDisc) pollenDisc.visible = false; }

function timer(id, period, dt) { T[id] = (T[id] ?? period * 0.5) - dt; if (T[id] <= 0) { T[id] += period; return true; } return false; }

export function updateWeapons(dt) {
  const p = G.player; if (!p || p.dead) return;
  const W = p.weapons, cd = p.cdMul;
  // 잎사귀
  if (W.leaf) {
    const l = W.leaf, n = 2 + l, R = 2.6, dmg = 6 + l * 3;
    leafMesh.count = n;
    for (let i = 0; i < n; i++) {
      const a = G.time * 3.2 + (i / n) * TAU, x = p.x + Math.cos(a) * R, z = p.z + Math.sin(a) * R;
      _p.set(x, 1.0, z); _e.set(0, -a, Math.sin(G.time * 8 + i) * 0.4); _q.setFromEuler(_e); _s.set(1.2, 1.2, 1.2);
      _m.compose(_p, _q, _s); leafMesh.setMatrixAt(i, _m);
      for (const e of G.enemies) {
        if (e.dead) continue;
        const rr = 0.55 + e.radius;
        if (dist2(x, z, e.x, e.z) < rr * rr) {
          const last = leafHit.get(e) || -9;
          if (G.time - last > 0.45) { leafHit.set(e, G.time); dealDamage(e, dmg, { src: 'weapon', knock: 3, dx: e.x - p.x, dz: e.z - p.z }); burst(x, 1, z, 0x6fe36a, 3, 3, 0.1, 0.3); }
        }
      }
    }
    leafMesh.instanceMatrix.needsUpdate = true;
  }
  // 씨앗
  if (W.seed && timer('seed', (1.3 - W.seed * 0.12) * cd, dt)) {
    const k = Math.ceil(W.seed / 2);
    for (let i = 0; i < k; i++) {
      const t = nearestEnemy(p.x, p.z, 14); if (!t) break;
      const a = Math.atan2(t.x - p.x, t.z - p.z) + (i - (k - 1) / 2) * 0.5;
      firePlayer({ x: p.x, z: p.z, y: 1.3, vx: Math.sin(a) * 13, vz: Math.cos(a) * 13, dmg: 10 + W.seed * 4, r: 0.35, color: 0x9bd35a, src: 'weapon', homing: 6, life: 2, knock: 3, sx: 0.16, sy: 0.16, sz: 0.24 });
    }
  }
  // 낙뢰
  if (W.bolt && timer('bolt', (2.4 - W.bolt * 0.25) * cd, dt)) {
    const k = W.bolt >= 4 ? 2 : 1;
    const cands = G.enemies.filter((e) => !e.dead && dist2(e.x, e.z, p.x, p.z) < 196);
    for (let i = 0; i < k && cands.length; i++) {
      const e = cands.splice(Math.floor(Math.random() * cands.length), 1)[0];
      lightning(e.x, e.z); shockwave(e.x, e.z, 2, 0xcfe0ff, 0.25);
      hitCircle(e.x, e.z, 2, (t, nx, nz) => dealDamage(t, 18 + W.bolt * 8, { src: 'weapon', knock: 4, dx: nx, dz: nz }));
    }
  }
  // 햇살 창
  if (W.spear && timer('spear', 2 * cd, dt)) {
    const t = nearestEnemy(p.x, p.z, 14);
    const base = t ? Math.atan2(t.x - p.x, t.z - p.z) : p.yaw;
    const k = W.spear >= 3 ? 2 : 1;
    for (let i = 0; i < k; i++) {
      const a = base + (i === 1 ? Math.PI : 0), L = 11, fx = Math.sin(a), fz = Math.cos(a);
      beamLine(p.x, p.z, p.x + fx * L, p.z + fz * L, 0xfff08a, 0.45, 0.25);
      for (const e of G.enemies) {
        if (e.dead) continue;
        const dx = e.x - p.x, dz = e.z - p.z, along = dx * fx + dz * fz; if (along < 0 || along > L) continue;
        const perp = Math.abs(dx * fz - dz * fx); if (perp > 0.7 + e.radius) continue;
        dealDamage(e, 14 + W.spear * 6, { src: 'weapon', knock: 5, dx: fx, dz: fz, sp: 'sun', p: 0.5 });
      }
    }
  }
  // 꽃가루
  if (W.pollen) {
    const R = 2.2 + W.pollen * 0.35;
    pollenDisc.visible = true; pollenDisc.position.set(p.x, 0.07, p.z); pollenDisc.scale.set(R, 1, R);
    pollenDisc.material.opacity = 0.18 + Math.sin(G.time * 4) * 0.05;
    if (timer('pollen', 0.5, dt)) {
      hitCircle(p.x, p.z, R, (e) => { e.slowT = Math.max(e.slowT, 0.6); dealDamage(e, 3 + W.pollen * 2, { src: 'weapon', noCrit: true, stagger: false }); });
      burst(p.x + (Math.random() - 0.5) * R, 0.5, p.z + (Math.random() - 0.5) * R, 0xfff0a0, 3, 1, 0.08, 0.6, -1, 1);
    }
  }
  // 부메랑
  if (W.boomerang && timer('boomerang', 1.6 * cd, dt)) {
    const k = 1 + Math.floor(W.boomerang / 2);
    const base = p.aimDir();
    for (let i = 0; i < k; i++) {
      const a = base + (i - (k - 1) / 2) * 0.6;
      firePlayer({ x: p.x, z: p.z, y: 1.0, vx: Math.sin(a) * 15, vz: Math.cos(a) * 15, speed: 15, dmg: 12 + W.boomerang * 5, r: 0.55, pierce: 99, color: 0xc08040, src: 'weapon', boomerang: true, outTime: 0.5, life: 3, knock: 5, sx: 0.55, sy: 0.1, sz: 0.25, spin: 0 });
    }
  }
}
