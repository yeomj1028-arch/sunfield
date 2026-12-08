// 적: 정의, 풀링, AI, 보스 패턴, 등장 연출
import * as THREE from 'three';
import { G } from './state.js';
import { A, instantiate } from './assets.js';
import { Anim } from './anim.js';
import { dealDamage, fireEnemy, dropGem, dropHeart, passivePower, hasDuo, hitCircle } from './combat.js';
import { telegraph, burst, shockwave, shake, hitstop, damageNumber, sparks } from './fx.js';
import { clamp, angleDiff, dist2, rand, TAU, chance, pick } from './util.js';

export const ENEMY_DEFS = {
  minion: { name: '해골 졸병', model: 'minion', hp: 22, speed: 3.4, dmg: 8, radius: 0.5, mass: 1, xp: 1, size: 1.9, staggerable: true, ai: 'melee', cost: 1 },
  archer: { name: '해골 석궁병', model: 'archer', hp: 18, speed: 3.0, dmg: 7, radius: 0.5, mass: 1, xp: 2, size: 1.9, staggerable: true, ai: 'archer', cost: 1.5 },
  rogue: { name: '해골 도적', model: 'rogue', hp: 26, speed: 5.0, dmg: 9, radius: 0.5, mass: 1, xp: 2, size: 1.9, staggerable: true, ai: 'leaper', cost: 1.6 },
  mage: { name: '해골 술사', model: 'mage', hp: 32, speed: 2.6, dmg: 10, radius: 0.5, mass: 1.2, xp: 3, size: 1.95, staggerable: true, ai: 'caster', cost: 2.2 },
  warrior: { name: '해골 전사', model: 'warrior', hp: 75, speed: 2.6, dmg: 15, radius: 0.65, mass: 2.6, xp: 4, size: 2.15, staggerable: false, shield: true, ai: 'charger', cost: 3.2 },
  boss: { name: '들판을 삼킨 해골왕', model: 'warrior', hp: 1500, speed: 2.5, dmg: 22, radius: 1.5, mass: 30, xp: 60, size: 4.8, staggerable: false, ai: 'boss', cost: 0 },
};

const pools = {};
let blobMesh; const BLOB_CAP = 220;
const pending = []; // 등장 대기
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
let frameIdx = 0;

export function initEnemies(scene) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const x = cv.getContext('2d'); const g = x.createRadialGradient(32, 32, 4, 32, 32, 31);
  g.addColorStop(0, 'rgba(0,0,0,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  blobMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }), BLOB_CAP);
  blobMesh.count = 0; blobMesh.frustumCulled = false; blobMesh.renderOrder = 1;
  scene.add(blobMesh);
}

function acquire(model) {
  const p = pools[model] || (pools[model] = []);
  let inst = p.pop();
  if (!inst) {
    const tpl = A.enemies[model];
    const { obj, meshes } = instantiate(tpl);
    const mats = [];
    for (const m of meshes) { if (!m.userData.glow) { m.material = m.material.clone(); mats.push(m.material); } }
    inst = { obj, meshes, mats, anim: new Anim(obj, tpl.clips), model, h: tpl.height };
  }
  G.scene.add(inst.obj); inst.obj.visible = true;
  return inst;
}
function releaseInst(inst) { G.scene.remove(inst.obj); inst.anim.mixer.stopAllAction(); inst.anim.cur = null; inst.anim.curName = ''; pools[inst.model].push(inst); }

/** 미리 만들어 두기 (첫 등장 프레임 끊김 방지) */
export function prewarm(counts) {
  for (const model in counts) {
    const tmp = [];
    for (let i = 0; i < counts[model]; i++) tmp.push(acquire(model));
    for (const t of tmp) { t.obj.position.set(0, -50, 0); }
    G._prewarm = (G._prewarm || []).concat(tmp);
  }
}
export function endPrewarm() { for (const t of G._prewarm || []) releaseInst(t); G._prewarm = []; }

export class Enemy {
  constructor(type, x, z, opts = {}) {
    const def = ENEMY_DEFS[type];
    this.type = type; this.def = def; this.elite = !!opts.elite; this.boss = def.ai === 'boss'; this.miniboss = !!opts.miniboss;
    this.inst = acquire(def.model);
    this.obj = this.inst.obj; this.anim = this.inst.anim; this.mats = this.inst.mats;
    const run = G.run || { hpMul: 1, dmgMul: 1 };
    const em = this.miniboss ? 9 : this.elite ? 3.5 : 1;
    this.maxHp = this.hp = def.hp * run.hpMul * em * (opts.hpMul || 1);
    this.dmg = def.dmg * run.dmgMul * (this.elite ? 1.3 : 1);
    this.speed = def.speed * (this.elite ? 1.1 : 1) * rand(0.92, 1.08);
    this.radius = def.radius * (this.elite ? 1.3 : 1) * (this.miniboss ? 1.3 : 1);
    this.scale = (def.size / this.inst.h) * (this.elite ? 1.3 : 1) * (this.miniboss ? 1.35 : 1);
    this.height = def.size * (this.elite ? 1.3 : 1) * (this.miniboss ? 1.35 : 1);
    this.obj.scale.setScalar(this.scale);
    this.x = x; this.z = z; this.kx = 0; this.kz = 0; this.yaw = Math.atan2(G.player.x - x, G.player.z - z);
    this.state = 'spawn'; this.t = 0; this.spawning = 0.6; this.cd = rand(0.4, 1.4); this.dead = false; this.deathT = 0;
    this.flash = 0; this.stagger = 0; this.slowT = 0; this.freezeT = 0; this.brookStacks = 0; this.burnDps = 0; this.burnT = 0; this.burnAcc = 0;
    this.armorT = 0; this.tele = null; this.phase = 1; this.pattern = null; this.idx = Math.floor(Math.random() * 1000);
    this.tint = new THREE.Color(this.boss ? 0x5a1030 : this.elite || this.miniboss ? 0x6a4a00 : 0x000000);
    for (const m of this.mats) { m.color.set(this.boss ? 0xffd0c0 : 0xffffff); }
    for (const m of this.inst.meshes) m.castShadow = this.boss || this.miniboss;
    this.anim.play('Spawn_Ground', { loop: false, fade: 0, force: true, speed: 1.6 });
    this.sync();
    burst(x, 0.3, z, 0x7a6a50, 10, 3, 0.18, 0.5);
  }

  kill(o = {}) {
    if (this.dead) return;
    this.dead = true; this.deathT = 0; this.hp = 0;
    if (this.tele) { this.tele.done = true; this.tele = null; }
    this.anim.play(chance(0.5) ? 'Death_A' : 'Death_B', { loop: false, fade: 0.05, force: true, speed: 1.4 });
    burst(this.x, 1.0, this.z, 0xf2ecd8, this.boss ? 60 : 12, 6, 0.18, 0.7);
    if (this.burnT > 0) {
      const sb = passivePower('sunburst');
      if (sb) { shockwave(this.x, this.z, 2.6, 0xffa23a); burst(this.x, 0.8, this.z, 0xffa23a, 14, 7, 0.16, 0.4); hitCircle(this.x, this.z, 2.6, (e) => e !== this && dealDamage(e, 15 * sb, { src: 'burn', noCrit: true })); }
      if (hasDuo('wildfire')) hitCircle(this.x, this.z, 3.5, (e) => { if (e !== this) { e.burnDps = Math.max(e.burnDps, this.burnDps); e.burnT = 3; } });
      if (hasDuo('sunflower')) G.player.heal(1);
    }
    let xp = this.def.xp * (this.elite ? 5 : 1) * (this.miniboss ? 6 : 1);
    while (xp > 0) { const v = xp >= 10 ? 10 : xp >= 3 ? 3 : 1; dropGem(this.x + rand(-0.4, 0.4), this.z + rand(-0.4, 0.4), v); xp -= v; }
    if (chance(this.elite || this.miniboss ? 0.6 : 0.025)) dropHeart(this.x, this.z, 10);
    if (G.run) G.run.kills++;
    hitstop(this.boss ? 0.4 : this.elite || this.miniboss ? 0.1 : 0.025);
    if (this.boss || this.miniboss) shake(1);
  }

  meleeHit(range, arcDeg, dmg) {
    const pl = G.player; if (pl.dead) return;
    const dx = pl.x - this.x, dz = pl.z - this.z, d = Math.hypot(dx, dz);
    if (d > range + 0.4) return;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    if (d > 0.5 && (dx * fx + dz * fz) / d < Math.cos((arcDeg * Math.PI) / 360)) return;
    pl.hurt(dmg, this.x, this.z);
  }

  faceTo(tx, tz, dt, k = 8) { const ty = Math.atan2(tx - this.x, tz - this.z); this.yaw += angleDiff(this.yaw, ty) * Math.min(1, dt * k); }

  move(dirx, dirz, sp, dt) { this.x += dirx * sp * dt; this.z += dirz * sp * dt; }

  update(dt) {
    const pl = G.player;
    this.t += dt;
    // 애니메이션 (적이 많으면 절반씩 번갈아 갱신)
    const frozen = this.freezeT > 0;
    const animDt = frozen ? 0 : dt * (this.slowT > 0 ? 0.6 : 1);
    this.animAcc = (this.animAcc || 0) + animDt;
    if (!(G.enemies.length > 45 && (frameIdx + this.idx) % 2)) { this.anim.update(this.animAcc); this.animAcc = 0; }
    // 번쩍임 / 상태 색
    if (this.flash > 0) this.flash -= dt;
    const f = this.flash > 0 ? 1 : 0;
    for (const m of this.mats) {
      if (f) m.emissive.setRGB(1, 1, 1);
      else if (frozen) m.emissive.setRGB(0.15, 0.45, 0.8);
      else if (this.burnT > 0) m.emissive.setRGB(0.45, 0.15, 0);
      else m.emissive.copy(this.tint);
    }
    if (this.dead) {
      this.deathT += dt;
      if (this.deathT > 0.9) this.obj.position.y = -(this.deathT - 0.9) * 2;
      if (this.deathT > 1.6) { this.remove = true; }
      return;
    }
    // 상태이상
    if (this.burnT > 0) {
      this.burnT -= dt; this.burnAcc += dt;
      if (this.burnAcc >= 0.5) { this.burnAcc -= 0.5; dealDamage(this, this.burnDps * 0.5, { src: 'burn', noCrit: true }); if (Math.random() < 0.7) burst(this.x, 1.2, this.z, 0xff8a2a, 2, 1.5, 0.12, 0.5, 3, 2); }
      if (this.burnT <= 0) this.burnDps = 0;
      if (this.dead) return;
    }
    this.slowT -= dt; this.armorT -= dt;
    if (frozen) { this.freezeT -= dt; this.physics(dt); this.sync(); return; }
    const spMul = this.slowT > 0 ? 0.6 : 1;
    if (this.spawning > 0) { this.spawning -= dt; this.physics(dt); this.sync(); return; }
    if (this.stagger > 0) {
      this.stagger -= dt;
      if (this.state === 'windup' && this.def.staggerable) { this.state = 'chase'; this.cd = 0.6; if (this.tele) { this.tele.done = true; this.tele = null; } }
      this.physics(dt); this.sync(); return;
    }
    this.cd -= dt;
    const dx = pl.x - this.x, dz = pl.z - this.z, d = Math.hypot(dx, dz) || 0.001, nx = dx / d, nz = dz / d;
    AI[this.def.ai](this, dt, d, nx, nz, spMul);
    this.physics(dt);
    this.sync();
  }

  physics(dt) {
    this.x += this.kx * dt; this.z += this.kz * dt;
    const k = Math.exp(-7 * dt); this.kx *= k; this.kz *= k;
    const room = G.room; if (!room) return;
    const h = room.half - this.radius * 0.6;
    if (this.x < -h || this.x > h) { this.x = clamp(this.x, -h, h); this.kx *= -0.3; }
    if (this.z < -h || this.z > h) { this.z = clamp(this.z, -h, h); this.kz *= -0.3; }
    for (const o of room.obstacles) {
      const dx = this.x - o.x, dz = this.z - o.z, rr = o.r + this.radius * 0.8, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr) { const d = Math.sqrt(d2) || 1; this.x = o.x + (dx / d) * rr; this.z = o.z + (dz / d) * rr; }
    }
  }

  sync() {
    this.obj.position.x = this.x; this.obj.position.z = this.z;
    if (!this.dead) this.obj.position.y = 0;
    this.obj.rotation.y = this.yaw;
    if (this.spawning > 0) this.obj.scale.setScalar(this.scale * clamp(1 - this.spawning / 0.6 + 0.3, 0.3, 1));
    else this.obj.scale.setScalar(this.scale * (this.flash > 0 ? 1.06 : 1));
  }

  destroy() { if (this.tele) this.tele.done = true; releaseInst(this.inst); }
}

// ---------------- AI ----------------
function chaseAnim(e, spMul) { e.anim.play('Running_A', { speed: 0.9 * spMul * (e.speed / 3.4) }); }

const AI = {
  melee(e, dt, d, nx, nz, sm) {
    if (e.state === 'spawn') e.state = 'chase';
    if (e.state === 'chase') {
      e.faceTo(e.x + nx, e.z + nz, dt, 6);
      if (d > 1.4) { e.move(Math.sin(e.yaw), Math.cos(e.yaw), e.speed * sm, dt); chaseAnim(e, sm); }
      else e.anim.play('Idle');
      if (d < 1.8 && e.cd <= 0) { e.state = 'windup'; e.t = 0; e.anim.play('1H_Melee_Attack_Chop', { loop: false, force: true, speed: 1.3 }); }
    } else if (e.state === 'windup') {
      e.faceTo(e.x + nx, e.z + nz, dt, 3);
      if (e.t > 0.5 / sm) { e.meleeHit(1.7, 110, e.dmg); sparks(e.x + Math.sin(e.yaw), 1, e.z + Math.cos(e.yaw), Math.sin(e.yaw), Math.cos(e.yaw), 0xdddddd, 3, 4); e.state = 'recover'; e.t = 0; }
    } else if (e.state === 'recover') {
      if (e.t > 0.55) { e.state = 'chase'; e.cd = rand(0.8, 1.5); }
    }
  },
  archer(e, dt, d, nx, nz, sm) {
    if (e.state === 'spawn') e.state = 'chase';
    if (e.state === 'chase') {
      e.faceTo(e.x + nx, e.z + nz, dt, 6);
      let mv = 0;
      if (d > 11) mv = 1; else if (d < 6.5) mv = -1;
      if (mv) { e.move(nx * mv, nz * mv, e.speed * sm * (mv < 0 ? 0.8 : 1), dt); chaseAnim(e, sm); }
      else { // 옆으로 걷기
        const s = (e.idx % 2 ? 1 : -1); e.move(-nz * s, nx * s, e.speed * 0.4 * sm, dt); e.anim.play('1H_Ranged_Aiming');
      }
      if (e.cd <= 0 && d < 15) {
        e.state = 'windup'; e.t = 0; e.anim.play('1H_Ranged_Aiming', { force: false });
        e.tele = telegraph({ x: e.x, z: e.z, yaw: e.yaw, rect: true, w: 0.35, len: 14, time: 0.75 / sm, color: 0xff7040 });
      }
    } else if (e.state === 'windup') {
      e.faceTo(e.x + nx, e.z + nz, dt, 4);
      if (e.tele) { e.tele.o.position.set(e.x, 0.06, e.z); e.tele.o.rotation.y = e.yaw; }
      if (e.t > 0.75 / sm) {
        e.tele = null;
        e.anim.play('1H_Ranged_Shoot', { loop: false, force: true, speed: 1.5 });
        const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
        fireEnemy({ x: e.x + fx * 0.8, z: e.z + fz * 0.8, vx: fx * 16, vz: fz * 16, dmg: e.dmg, r: 0.3, sx: 0.08, sy: 0.08, sz: 0.55, color: 0xffb070, y: 1.2 });
        e.state = 'recover'; e.t = 0;
      }
    } else if (e.state === 'recover') { if (e.t > 0.6) { e.state = 'chase'; e.cd = rand(1.8, 2.8); } }
  },
  leaper(e, dt, d, nx, nz, sm) {
    if (e.state === 'spawn') e.state = 'chase';
    if (e.state === 'chase') {
      // 지그재그로 접근
      const wob = Math.sin(e.t * 3 + e.idx) * 0.6;
      const mx = nx + -nz * wob, mz = nz + nx * wob, L = Math.hypot(mx, mz);
      e.faceTo(e.x + mx, e.z + mz, dt, 8);
      if (d > 2.2) { e.move(mx / L, mz / L, e.speed * sm, dt); chaseAnim(e, sm); }
      if (d < 5.5 && e.cd <= 0) {
        e.state = 'windup'; e.t = 0; e.anim.play('Dualwield_Melee_Attack_Stab', { loop: false, force: true, speed: 0.6 });
        e.faceTo(e.x + nx, e.z + nz, 1, 100);
        e.tele = telegraph({ x: e.x, z: e.z, yaw: e.yaw, rect: true, w: 1.0, len: 6, time: 0.45 / sm });
      }
    } else if (e.state === 'windup') {
      if (e.t > 0.45 / sm) { e.state = 'lunge'; e.t = 0; e.tele = null; e.hitOnce = false; e.anim.play('Dualwield_Melee_Attack_Slice', { loop: false, force: true, speed: 1.6 }); }
    } else if (e.state === 'lunge') {
      e.move(Math.sin(e.yaw), Math.cos(e.yaw), 15, dt);
      if (!e.hitOnce && d < 1.3) { e.hitOnce = true; G.player.hurt(e.dmg, e.x, e.z); }
      if (e.t > 0.32) { e.state = 'recover'; e.t = 0; }
    } else if (e.state === 'recover') { e.anim.play('Idle'); if (e.t > 0.7) { e.state = 'chase'; e.cd = rand(1.2, 2.2); } }
  },
  caster(e, dt, d, nx, nz, sm) {
    if (e.state === 'spawn') e.state = 'chase';
    if (e.state === 'chase') {
      e.faceTo(e.x + nx, e.z + nz, dt, 5);
      let mv = 0; if (d > 12) mv = 1; else if (d < 7) mv = -1;
      if (mv) { e.move(nx * mv, nz * mv, e.speed * sm, dt); e.anim.play(mv > 0 ? 'Running_A' : 'Walking_Backwards', { speed: 0.8 }); }
      else e.anim.play('Idle');
      if (e.cd <= 0 && d < 16) { e.state = 'windup'; e.t = 0; e.anim.play('Spellcast_Shoot', { loop: false, force: true, speed: 0.8 }); burst(e.x, 2, e.z, 0xc06bff, 8, 2, 0.12, 0.6, 0, 1); }
    } else if (e.state === 'windup') {
      e.faceTo(e.x + nx, e.z + nz, dt, 5);
      if (e.t > 0.75 / sm) {
        for (let k = -1; k <= 1; k++) {
          const a = e.yaw + k * 0.28;
          fireEnemy({ x: e.x + Math.sin(a), z: e.z + Math.cos(a), vx: Math.sin(a) * 8, vz: Math.cos(a) * 8, dmg: e.dmg, r: 0.35, color: 0xc06bff, y: 1.3, sx: 0.3, sy: 0.3, sz: 0.3 });
        }
        e.state = 'recover'; e.t = 0;
      }
    } else if (e.state === 'recover') { if (e.t > 0.6) { e.state = 'chase'; e.cd = rand(2.4, 3.4); } }
  },
  charger(e, dt, d, nx, nz, sm) {
    if (e.state === 'spawn') e.state = 'chase';
    if (e.state === 'chase') {
      e.faceTo(e.x + nx, e.z + nz, dt, 4);
      if (d > 1.8) { e.move(Math.sin(e.yaw), Math.cos(e.yaw), e.speed * sm, dt); e.anim.play('Walking_B', { speed: 1.2 * sm }); }
      if (d < 2.2 && e.cd <= 0) { e.state = 'windup'; e.mode = 'chop'; e.t = 0; e.anim.play('1H_Melee_Attack_Chop', { loop: false, force: true, speed: 0.9 }); e.tele = telegraph({ x: e.x, z: e.z, yaw: e.yaw, rect: true, w: 2.0, len: 2.6, time: 0.7 / sm }); }
      else if (d < 9 && d > 4 && e.cd <= 0) {
        e.state = 'windup'; e.mode = 'charge'; e.t = 0; e.anim.play('Block', { loop: true, force: true });
        e.faceTo(e.x + nx, e.z + nz, 1, 100);
        e.tele = telegraph({ x: e.x, z: e.z, yaw: e.yaw, rect: true, w: 1.6, len: 11, time: 0.85 / sm });
      }
    } else if (e.state === 'windup') {
      if (e.mode === 'chop') {
        if (e.tele) { e.tele.o.position.set(e.x, 0.06, e.z); }
        if (e.t > 0.7 / sm) { e.tele = null; e.meleeHit(2.6, 90, e.dmg); shockwave(e.x + Math.sin(e.yaw) * 1.5, e.z + Math.cos(e.yaw) * 1.5, 1.4, 0xd8c7a0); e.state = 'recover'; e.t = 0; }
      } else if (e.t > 0.85 / sm) { e.state = 'charge'; e.t = 0; e.tele = null; e.hitOnce = false; e.anim.play('Running_B', { speed: 1.6 }); }
    } else if (e.state === 'charge') {
      e.move(Math.sin(e.yaw), Math.cos(e.yaw), 13, dt);
      if (Math.random() < 0.5) burst(e.x, 0.2, e.z, 0xc9b27c, 1, 2, 0.2, 0.4);
      if (!e.hitOnce && d < 1.5) { e.hitOnce = true; G.player.hurt(e.dmg, e.x, e.z); }
      if (e.t > 0.6) { e.state = 'recover'; e.t = 0; e.anim.play('Idle'); }
    } else if (e.state === 'recover') { if (e.t > 0.9) { e.state = 'chase'; e.cd = rand(1.5, 2.5); } }
  },
  boss: bossAI,
};

// ---------------- 보스 ----------------
function bossAI(e, dt, d, nx, nz, sm) {
  const pl = G.player;
  if (e.state === 'spawn') { e.state = 'intro'; e.t = 0; e.anim.play('Taunt', { loop: false, force: true }); e.armorT = 2; }
  if (e.state === 'intro') { if (e.t > 1.8) { e.state = 'chase'; e.cd = 1; } return; }
  if (e.phase === 1 && e.hp < e.maxHp * 0.5) {
    e.phase = 2; e.state = 'rage'; e.t = 0; e.armorT = 1.6; if (e.tele) { e.tele.done = true; e.tele = null; }
    e.anim.play('Taunt_Longer', { loop: false, force: true, speed: 1.3 }); shockwave(e.x, e.z, 8, 0xff5050, 0.6); shake(0.9);
    e.tint.set(0x7a0010); damageNumber(e.x, e.height + 1, e.z, '분노!', 'crit');
  }
  const fast = e.phase === 2 ? 1.3 : 1;
  if (e.state === 'rage') { if (e.t > 1.4) { e.state = 'chase'; e.cd = 0.5; } return; }
  if (e.state === 'chase') {
    e.faceTo(pl.x, pl.z, dt, 3);
    if (d > 3) { e.move(Math.sin(e.yaw), Math.cos(e.yaw), e.speed * fast * sm, dt); e.anim.play('Walking_B', { speed: 1.0 * fast }); }
    else e.anim.play('Idle_Combat');
    if (e.cd <= 0) {
      const opts = ['slam', 'slam', 'charge', 'ring'];
      const alive = G.enemies.filter((x) => !x.dead && !x.boss).length;
      if (alive < 6) opts.push('summon');
      if (e.phase === 2) opts.push('leap', 'leap', 'ring');
      if (d < 4.5) opts.push('slam', 'slam');
      let p = pick(opts); if (p === e.lastPattern && Math.random() < 0.6) p = pick(opts);
      e.lastPattern = p; e.pattern = p; e.state = 'windup'; e.t = 0; startPattern(e, p, nx, nz);
    }
    return;
  }
  const P = e.pattern;
  if (e.state === 'windup') {
    if (P === 'slam') {
      if (e.t < 0.5) e.faceTo(pl.x, pl.z, dt, 4);
      if (e.tele) { const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw); e.tele.o.position.set(e.x + fx * 2.8, 0.06, e.z + fz * 2.8); }
      if (e.t > 0.95 / fast) {
        const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw), cx = e.x + fx * 2.8, cz = e.z + fz * 2.8;
        e.tele = null; shockwave(cx, cz, 4.3, 0xffd9a0, 0.45); burst(cx, 0.3, cz, 0xc9b27c, 30, 9, 0.25, 0.7); shake(0.7);
        if (dist2(pl.x, pl.z, cx, cz) < 4.3 * 4.3) pl.hurt(e.dmg, cx, cz);
        if (e.phase === 2) ringShot(e, 10, 7, e.yaw, 0xff7a5a);
        e.state = 'recover'; e.t = 0; e.rec = 0.9 / fast;
      }
    } else if (P === 'charge') {
      if (e.t < 0.6) { e.faceTo(pl.x, pl.z, dt, 6); if (e.tele) e.tele.o.rotation.y = e.yaw; if (e.tele) e.tele.o.position.set(e.x, 0.06, e.z); }
      if (e.t > 1.05 / fast) { e.state = 'act'; e.t = 0; e.tele = null; e.hitOnce = false; e.anim.play('Running_B', { speed: 1.8 }); }
    } else if (P === 'ring') {
      if (e.t > 0.7 / fast) {
        ringShot(e, 18, 7.5, e.t * 3, 0xc06bff);
        if (e.phase === 2) { e.state = 'act'; e.t = 0; e.shots = 2; } else { e.state = 'recover'; e.t = 0; e.rec = 0.9; }
      }
    } else if (P === 'summon') {
      if (e.t > 1.0) {
        const n = e.phase === 2 ? 6 : 4;
        for (let k = 0; k < n; k++) { const a = (k / n) * TAU; spawnLater(k % 3 === 2 && e.phase === 2 ? 'archer' : 'minion', clampIn(e.x + Math.cos(a) * 4), clampIn(e.z + Math.sin(a) * 4), 0.6); }
        e.state = 'recover'; e.t = 0; e.rec = 0.8;
      }
    } else if (P === 'leap') {
      if (e.tele) { e.tele.o.position.set(pl.x, 0.06, pl.z); }
      if (e.t > 0.6) { e.lx = pl.x; e.lz = pl.z; e.sx = e.x; e.sz = e.z; e.state = 'act'; e.t = 0; e.anim.play('Jump_Full_Short', { loop: false, force: true, speed: 1.4 }); if (e.tele) e.tele.done = true; e.tele = telegraph({ x: e.lx, z: e.lz, r: 3.6, time: 0.65 }); }
    }
    return;
  }
  if (e.state === 'act') {
    if (P === 'charge') {
      e.move(Math.sin(e.yaw), Math.cos(e.yaw), 17 * fast, dt);
      if (Math.random() < 0.7) burst(e.x, 0.2, e.z, 0xc9b27c, 2, 3, 0.25, 0.5);
      if (!e.hitOnce && d < 2.2) { e.hitOnce = true; pl.hurt(e.dmg, e.x, e.z); }
      const h = G.room.half - 2;
      if (Math.abs(e.x) > h || Math.abs(e.z) > h || e.t > 1.1) {
        shake(0.6); shockwave(e.x, e.z, 3, 0xffd9a0);
        e.state = 'recover'; e.t = 0; e.rec = Math.abs(e.x) > h || Math.abs(e.z) > h ? 1.6 : 0.8; // 벽에 부딪히면 기절
        e.anim.play(e.rec > 1 ? 'Hit_B' : 'Idle', { loop: false });
        if (e.rec > 1) damageNumber(e.x, e.height, e.z, '기절!', 'crit');
      }
    } else if (P === 'ring') {
      if (e.t > 0.35) { ringShot(e, 18, 7.5, e.t * 5 + e.shots, 0xff7a5a); e.shots--; e.t = 0; if (e.shots <= 0) { e.state = 'recover'; e.rec = 0.8; } }
    } else if (P === 'leap') {
      const k = Math.min(1, e.t / 0.65);
      e.x = e.sx + (e.lx - e.sx) * k; e.z = e.sz + (e.lz - e.sz) * k;
      e.obj.position.y = Math.sin(k * Math.PI) * 4;
      if (k >= 1) {
        e.tele = null; shockwave(e.x, e.z, 3.6, 0xffd9a0, 0.45); burst(e.x, 0.3, e.z, 0xc9b27c, 30, 9, 0.25, 0.7); shake(0.8);
        if (dist2(pl.x, pl.z, e.x, e.z) < 3.6 * 3.6) pl.hurt(e.dmg * 1.2, e.x, e.z);
        ringShot(e, 12, 6, 0, 0xff7a5a);
        e.state = 'recover'; e.t = 0; e.rec = 1.0;
      }
    }
    return;
  }
  if (e.state === 'recover') {
    if (e.t > (e.rec || 0.8)) { e.state = 'chase'; e.cd = (e.phase === 2 ? rand(0.4, 0.9) : rand(0.9, 1.6)); }
  }
}
function clampIn(v) { const h = G.room.half - 1.5; return clamp(v, -h, h); }
function startPattern(e, p, nx, nz) {
  const fast = e.phase === 2 ? 1.3 : 1;
  if (p === 'slam') { e.anim.play('2H_Melee_Attack_Chop', { loop: false, force: true, speed: 0.9 * fast }); e.tele = telegraph({ x: e.x, z: e.z, r: 4.3, time: 0.95 / fast }); }
  else if (p === 'charge') { e.anim.play('Block', { loop: true, force: true }); e.tele = telegraph({ x: e.x, z: e.z, yaw: e.yaw, rect: true, w: 3, len: 20, time: 1.05 / fast }); }
  else if (p === 'ring') { e.anim.play('Spellcast_Raise', { loop: false, force: true }); burst(e.x, 3, e.z, 0xc06bff, 20, 4, 0.2, 0.7, 0, 2); }
  else if (p === 'summon') { e.anim.play('Spellcast_Summon', { loop: false, force: true }); damageNumber(e.x, e.height + 0.5, e.z, '부하 소환!', 'block'); }
  else if (p === 'leap') { e.anim.play('Jump_Start', { loop: false, force: true }); e.tele = telegraph({ x: G.player.x, z: G.player.z, r: 3.6, time: 0.6 }); }
}
function ringShot(e, n, speed, off, color) {
  for (let k = 0; k < n; k++) {
    const a = off + (k / n) * TAU;
    fireEnemy({ x: e.x + Math.sin(a) * 1.6, z: e.z + Math.cos(a) * 1.6, vx: Math.sin(a) * speed, vz: Math.cos(a) * speed, dmg: e.dmg * 0.6, r: 0.4, color, y: 1.2, sx: 0.32, sy: 0.32, sz: 0.32, life: 5 });
  }
}

// ---------------- 등장 / 관리 ----------------
export function spawnLater(type, x, z, delay = 0.9, opts = {}) {
  const t = telegraph({ x, z, r: (opts.elite || opts.miniboss ? 1.5 : 0.9) * (type === 'boss' ? 2 : 1), time: delay, color: opts.elite || opts.miniboss ? 0xffb020 : 0xff5030 });
  pending.push({ type, x, z, t: delay, opts, tele: t });
}
export function pendingCount() { return pending.length; }
export function aliveCount() { let n = 0; for (const e of G.enemies) if (!e.dead) n++; return n + pending.length; }

export function updateEnemies(dt) {
  frameIdx++;
  for (let i = pending.length - 1; i >= 0; i--) {
    const p = pending[i]; p.t -= dt;
    if (p.t <= 0) { pending.splice(i, 1); p.tele.done = true; G.enemies.push(new Enemy(p.type, p.x, p.z, p.opts)); }
  }
  const es = G.enemies;
  for (const e of es) e.update(dt);
  // 서로 밀어내기
  for (let i = 0; i < es.length; i++) {
    const a = es[i]; if (a.dead) continue;
    for (let j = i + 1; j < es.length; j++) {
      const b = es[j]; if (b.dead) continue;
      const dx = b.x - a.x, dz = b.z - a.z, rr = (a.radius + b.radius) * 0.9, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) {
        const d = Math.sqrt(d2), push = (rr - d) * 0.5, ux = dx / d, uz = dz / d;
        const wa = b.def.mass / (a.def.mass + b.def.mass), wb = 1 - wa;
        a.x -= ux * push * wa * 2; a.z -= uz * push * wa * 2; b.x += ux * push * wb * 2; b.z += uz * push * wb * 2;
      }
    }
    // 플레이어와 겹침 방지
    const pl = G.player;
    if (pl && !pl.dead && pl.state !== 'dash') {
      const dx = a.x - pl.x, dz = a.z - pl.z, rr = a.radius + 0.4, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) { const d = Math.sqrt(d2); a.x = pl.x + (dx / d) * rr; a.z = pl.z + (dz / d) * rr; }
    }
  }
  for (let i = es.length - 1; i >= 0; i--) if (es[i].remove) { es[i].destroy(); es.splice(i, 1); }
  // 그림자 블롭
  let n = 0;
  for (const e of es) {
    if (n >= BLOB_CAP) break;
    const s = e.radius * 2.6 * (e.dead ? Math.max(0, 1 - e.deathT) : 1);
    _p.set(e.x, 0.04, e.z); _s.set(s, 1, s); _q.identity(); _m.compose(_p, _q, _s); blobMesh.setMatrixAt(n++, _m);
  }
  blobMesh.count = n; blobMesh.instanceMatrix.needsUpdate = true;
}

export function clearEnemies() {
  for (const e of G.enemies) e.destroy();
  G.enemies.length = 0;
  for (const p of pending) p.tele.done = true;
  pending.length = 0;
}
