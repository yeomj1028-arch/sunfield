// 피해 처리, 원소 효과, 투사체, 경험치 보석/회복 아이템
import * as THREE from 'three';
import { G } from './state.js';
import { burst, sparks, damageNumber, beamLine, shockwave, hitstop } from './fx.js';
import { dist2, rand, TAU } from './util.js';
import { SPIRITS, boonPower } from './boons.js';

export const SP_COLOR = { sun: 0xffa23a, wind: 0x7ff0cf, bloom: 0xff8fc8, storm: 0xb9c6ff, brook: 0x7fd4ff };

// ---------------- 피해 ----------------
export function passivePower(id) { const b = G.player && (G.player.boons.passives[id] || G.player.boons.duos[id]); return b ? boonPower(b) : 0; }
export function hasDuo(id) { return !!(G.player && G.player.boons.duos[id]); }

/**
 * o: { src, sp, p, knock, dx, dz, noCrit, color, hs }
 */
export function dealDamage(e, base, o = {}) {
  if (!e || e.dead || e.spawning > 0.25) return 0;
  const pl = G.player;
  let dmg = base * (o.src === 'burn' || o.src === 'thorns' ? 1 : pl.dmgMul);
  let crit = false;
  if (!o.noCrit && Math.random() < pl.crit) { crit = true; dmg *= pl.critMul; }
  if (e.freezeT > 0) { const fp = passivePower('frostbite'); if (fp) dmg *= 1 + 0.2 * fp; }
  if (o.sp === 'wind') dmg *= 1 + 0.12 * (o.p || 1);
  // 방패 정면 막기
  let blocked = false;
  if (e.def.shield && (o.src === 'attack' || o.src === 'weapon') && e.state !== 'charge' && e.freezeT <= 0) {
    const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
    const tx = pl.x - e.x, tz = pl.z - e.z, L = Math.hypot(tx, tz) || 1;
    if ((fx * tx + fz * tz) / L > 0.55) { dmg *= 0.35; blocked = true; }
  }
  if (e.boss && e.armorT > 0) dmg *= 0.5;
  dmg = Math.max(1, dmg);
  e.hp -= dmg;
  e.flash = 0.1;
  const knock = (o.knock || 0) * (o.sp === 'wind' ? 1 + 0.8 * (o.p || 1) : 1) * (blocked ? 0.3 : 1);
  if (knock && (o.dx || o.dz)) { e.kx += (o.dx * knock) / e.def.mass; e.kz += (o.dz * knock) / e.def.mass; }
  if (!e.boss && o.stagger !== false && e.def.staggerable && base >= 6) e.stagger = Math.max(e.stagger, 0.18);
  const kind = blocked ? 'block' : crit ? 'crit' : o.src === 'burn' ? 'burn' : o.src === 'chain' ? 'chain' : 'normal';
  damageNumber(e.x, e.height + 0.4, e.z, blocked ? Math.round(dmg) + ' 막힘' : dmg, kind);
  if (o.src !== 'burn' && o.src !== 'chain') {
    const col = o.sp ? SP_COLOR[o.sp] : (crit ? 0xffe066 : 0xffffff);
    sparks(e.x, 1.0, e.z, o.dx || 0, o.dz || 0, col, crit ? 12 : 7);
    if (blocked) sparks(e.x, 1.1, e.z, -(o.dx || 0), -(o.dz || 0), 0xcfcfcf, 6);
    if (o.src !== 'cast' && o.src !== 'weapon') pl.gainGauge(dmg * 0.4);
  }
  if (crit) hitstop(0.05);
  if (o.sp) applyElem(e, o.sp, o.p || 1, dmg, o);
  if (e.hp <= 0) e.kill(o);
  G.run && (G.run.dmgDealt += dmg);
  return dmg;
}

export function applyElem(e, sp, p, dmg, o) {
  const pl = G.player;
  switch (sp) {
    case 'sun': e.burnDps = Math.max(e.burnDps, 5 * p * (1 + 0.4 * passivePower('ember'))); e.burnT = 3; break;
    case 'bloom': pl.lifesteal(1 * p); break;
    case 'storm': if (o.src !== 'chain') chainLightning(e, 6 * p, p >= 2 ? 3 : 2); break;
    case 'brook': {
      e.slowT = 2.5;
      if (e.freezeT <= 0) {
        e.brookStacks++;
        const need = passivePower('frostbite') ? 2 : 3;
        if (e.brookStacks >= need) { e.brookStacks = 0; e.freezeT = (e.boss ? 0.4 : 1) * p; burst(e.x, 1, e.z, 0xbfefff, 10, 4, 0.2, 0.6); }
      }
      break;
    }
  }
}

export function chainLightning(from, dmg, n) {
  const sp = passivePower('staticc');
  n += sp ? 1 : 0; dmg *= 1 + 0.25 * sp;
  let cur = from; const hit = new Set([from]);
  for (let k = 0; k < n; k++) {
    let best = null, bd = 36;
    for (const e of G.enemies) { if (e.dead || hit.has(e)) continue; const d = dist2(cur.x, cur.z, e.x, e.z); if (d < bd) { bd = d; best = e; } }
    if (!best) break;
    hit.add(best);
    beamLine(cur.x, cur.z, best.x, best.z, 0xcfe0ff, 0.12, 0.15, 1.1);
    const mult = hasDuo('icebolt') && (best.slowT > 0 || best.freezeT > 0) ? 2 : 1;
    dealDamage(best, dmg * mult, { src: 'chain', noCrit: true });
    cur = best;
  }
}

// 범위 판정 도우미
export function hitArc(x, z, yaw, range, arcDeg, fn) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw), cosA = Math.cos((arcDeg * Math.PI) / 360);
  let n = 0;
  for (const e of G.enemies) {
    if (e.dead) continue;
    const dx = e.x - x, dz = e.z - z, d = Math.hypot(dx, dz);
    if (d > range + e.radius) continue;
    if (d > 0.6 && (dx * fx + dz * fz) / d < cosA) continue;
    fn(e, dx / (d || 1), dz / (d || 1)); n++;
  }
  return n;
}
export function hitCircle(x, z, r, fn) {
  let n = 0;
  for (const e of G.enemies) {
    if (e.dead) continue;
    const dx = e.x - x, dz = e.z - z, d = Math.hypot(dx, dz);
    if (d > r + e.radius) continue;
    fn(e, dx / (d || 1), dz / (d || 1)); n++;
  }
  return n;
}
export function nearestEnemy(x, z, maxD = 1e9, exclude) {
  let best = null, bd = maxD * maxD;
  for (const e of G.enemies) {
    if (e.dead || e === exclude || e.spawning > 0) continue;
    const d = dist2(x, z, e.x, e.z); if (d < bd) { bd = d; best = e; }
  }
  return best;
}

// ---------------- 투사체 ----------------
const CAP = 400;
const PJ = { player: [], enemy: [] };
let meshP, meshE;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color(), _e = new THREE.Euler();

export function initCombat(scene) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  meshP = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), CAP);
  meshE = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), CAP);
  for (const m of [meshP, meshE]) { m.setColorAt(0, _c.set(0xffffff)); m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); }
  initDrops(scene);
}

export function firePlayer(p) {
  if (PJ.player.length >= CAP) return null;
  const pr = Object.assign({ y: 1.0, life: 1.5, r: 0.35, pierce: 0, hit: new Set(), sx: 0.18, sy: 0.18, sz: 0.18, spin: 0, knock: 4, t: 0, homing: 0 }, p);
  PJ.player.push(pr); return pr;
}
export function fireEnemy(p) {
  if (PJ.enemy.length >= CAP) return null;
  const pr = Object.assign({ y: 1.0, life: 4, r: 0.35, sx: 0.28, sy: 0.28, sz: 0.28, color: 0xc06bff, t: 0 }, p);
  PJ.enemy.push(pr); return pr;
}
export function clearProjectiles() { PJ.player.length = 0; PJ.enemy.length = 0; meshP.count = 0; meshE.count = 0; }

function blockedByWorld(x, z) {
  const room = G.room; if (!room) return false;
  const h = room.half + 0.5;
  if (x < -h || x > h || z < -h || z > h) return true;
  for (const o of room.obstacles) if (dist2(x, z, o.x, o.z) < o.r * o.r) return true;
  return false;
}

function updatePlayerProj(dt) {
  const arr = PJ.player; const pl = G.player;
  for (let i = arr.length - 1; i >= 0; i--) {
    const p = arr[i];
    p.t += dt; p.life -= dt;
    if (p.homing && p.t > 0.08) {
      if (!p.target || p.target.dead) p.target = nearestEnemy(p.x, p.z, 14);
      if (p.target) {
        const sp = Math.hypot(p.vx, p.vz); const tx = p.target.x - p.x, tz = p.target.z - p.z, L = Math.hypot(tx, tz) || 1;
        const k = Math.min(1, p.homing * dt);
        p.vx += ((tx / L) * sp - p.vx) * k; p.vz += ((tz / L) * sp - p.vz) * k;
        const s2 = Math.hypot(p.vx, p.vz) || 1; p.vx *= sp / s2; p.vz *= sp / s2;
      }
    }
    if (p.boomerang) {
      if (!p.returning && p.t > p.outTime) { p.returning = true; p.hit.clear(); }
      if (p.returning) {
        const tx = pl.x - p.x, tz = pl.z - p.z, L = Math.hypot(tx, tz) || 1;
        p.vx = (tx / L) * p.speed; p.vz = (tz / L) * p.speed;
        if (L < 0.8) { arr.splice(i, 1); continue; }
      }
    }
    p.x += p.vx * dt; p.z += p.vz * dt;
    if (p.life <= 0 || (!p.boomerang && blockedByWorld(p.x, p.z))) {
      if (p.onEnd) p.onEnd(p);
      burst(p.x, p.y, p.z, p.color, 4, 3, 0.1, 0.25); arr.splice(i, 1); continue;
    }
    let dead = false;
    for (const e of G.enemies) {
      if (e.dead || p.hit.has(e) || e.spawning > 0.25) continue;
      const rr = p.r + e.radius;
      if (dist2(p.x, p.z, e.x, e.z) < rr * rr) {
        p.hit.add(e);
        const L = Math.hypot(p.vx, p.vz) || 1;
        dealDamage(e, p.dmg, { src: p.src || 'attack', sp: p.sp, p: p.p, knock: p.knock, dx: p.vx / L, dz: p.vz / L });
        if (p.onHit) p.onHit(p, e);
        if (p.pierce-- <= 0) { dead = true; break; }
      }
    }
    if (dead) { if (p.onEnd) p.onEnd(p); arr.splice(i, 1); }
  }
}

function updateEnemyProj(dt) {
  const arr = PJ.enemy; const pl = G.player;
  for (let i = arr.length - 1; i >= 0; i--) {
    const p = arr[i];
    p.t += dt; p.life -= dt;
    if (p.accel) { p.vx *= 1 + p.accel * dt; p.vz *= 1 + p.accel * dt; }
    p.x += p.vx * dt; p.z += p.vz * dt;
    if (p.life <= 0 || blockedByWorld(p.x, p.z)) { burst(p.x, p.y, p.z, p.color, 4, 3, 0.1, 0.25); arr.splice(i, 1); continue; }
    if (pl && !pl.dead) {
      const rr = p.r + 0.45;
      if (dist2(p.x, p.z, pl.x, pl.z) < rr * rr) {
        if (pl.hurt(p.dmg, p.x, p.z)) { burst(p.x, p.y, p.z, p.color, 8, 4, 0.14, 0.35); arr.splice(i, 1); }
      }
    }
  }
}

function renderProj(mesh, arr, t) {
  const n = Math.min(arr.length, CAP);
  for (let i = 0; i < n; i++) {
    const p = arr[i];
    _p.set(p.x, p.y, p.z);
    const yaw = Math.atan2(p.vx, p.vz);
    _e.set(0, yaw, p.spin ? p.t * p.spin : 0, 'YXZ'); _q.setFromEuler(_e);
    const pulse = 1 + Math.sin(t * 20 + i) * 0.1;
    _s.set(p.sx * pulse, p.sy * pulse, p.sz * pulse);
    _m.compose(_p, _q, _s); mesh.setMatrixAt(i, _m); mesh.setColorAt(i, _c.set(p.color));
  }
  mesh.count = n; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

export function updateCombat(dt) {
  updatePlayerProj(dt);
  updateEnemyProj(dt);
  renderProj(meshP, PJ.player, G.time);
  renderProj(meshE, PJ.enemy, G.time);
  updateDrops(dt);
}
export const projCount = () => PJ.player.length + PJ.enemy.length;

// ---------------- 경험치 보석 / 회복 ----------------
const GCAP = 700;
const gems = [];
let gemMesh; const hearts = [];
function initDrops(scene) {
  gemMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x224422 }), GCAP);
  gemMesh.setColorAt(0, _c.set(0xffffff)); gemMesh.count = 0; gemMesh.frustumCulled = false; gemMesh.castShadow = false;
  scene.add(gemMesh);
}
export function dropGem(x, z, v) {
  if (gems.length >= GCAP) { gems[0].v += v; return; }
  const a = Math.random() * TAU;
  gems.push({ x, z, y: 0.5, vx: Math.cos(a) * 2, vz: Math.sin(a) * 2, vy: 4, v, mag: false, t: 0 });
}
const heartGeo = new THREE.SphereGeometry(0.28, 10, 8);
const heartMat = new THREE.MeshLambertMaterial({ color: 0xff4f6d, emissive: 0x661020 });
export function dropHeart(x, z, v = 8) {
  const m = new THREE.Mesh(heartGeo, heartMat); m.position.set(x, 0.5, z); G.scene.add(m);
  hearts.push({ m, x, z, v, t: 0 });
}
export function clearDrops() { gems.length = 0; for (const h of hearts) G.scene.remove(h.m); hearts.length = 0; gemMesh.count = 0; }
export function collectAllGems() { for (const g of gems) g.mag = true; }

function updateDrops(dt) {
  const pl = G.player;
  for (let i = gems.length - 1; i >= 0; i--) {
    const g = gems[i]; g.t += dt;
    if (g.y > 0.35 || g.vy > 0) { g.vy -= 18 * dt; g.y += g.vy * dt; g.x += g.vx * dt; g.z += g.vz * dt; if (g.y < 0.35) { g.y = 0.35; g.vy = 0; } }
    if (pl && !pl.dead) {
      const d2 = dist2(g.x, g.z, pl.x, pl.z);
      if (!g.mag && d2 < pl.magnet * pl.magnet && g.t > 0.3) g.mag = true;
      if (g.mag) {
        const d = Math.sqrt(d2) || 1, sp = 14 + g.t * 4;
        g.x += ((pl.x - g.x) / d) * sp * dt; g.z += ((pl.z - g.z) / d) * sp * dt;
        if (d < 0.6) { pl.addXp(g.v); gems.splice(i, 1); continue; }
      }
    }
  }
  const n = gems.length;
  for (let i = 0; i < n; i++) {
    const g = gems[i];
    _p.set(g.x, g.y + Math.sin(G.time * 4 + i) * 0.08, g.z); _e.set(0, G.time * 2 + i, 0); _q.setFromEuler(_e);
    const s = g.v >= 10 ? 1.7 : g.v >= 3 ? 1.25 : 1; _s.set(s, s * 1.3, s);
    _m.compose(_p, _q, _s); gemMesh.setMatrixAt(i, _m);
    gemMesh.setColorAt(i, _c.set(g.v >= 10 ? 0xff5fd2 : g.v >= 3 ? 0x5fb8ff : 0x6dff8a));
  }
  gemMesh.count = n; gemMesh.instanceMatrix.needsUpdate = true; if (gemMesh.instanceColor) gemMesh.instanceColor.needsUpdate = true;
  for (let i = hearts.length - 1; i >= 0; i--) {
    const h = hearts[i]; h.t += dt;
    h.m.position.y = 0.5 + Math.sin(h.t * 3) * 0.12; h.m.scale.setScalar(1 + Math.sin(h.t * 6) * 0.08);
    if (pl && !pl.dead && dist2(h.x, h.z, pl.x, pl.z) < 1.3 * 1.3) {
      pl.heal(h.v); burst(h.x, 0.8, h.z, 0xff6b8a, 10, 3, 0.15, 0.5);
      G.scene.remove(h.m); hearts.splice(i, 1);
    }
  }
}
export { shockwave };
export const spiritColor = (sp) => (sp ? SPIRITS[sp].color : '#ffffff');
