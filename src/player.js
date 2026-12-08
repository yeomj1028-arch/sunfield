// 플레이어 캐릭터: 정의, 이동, 공격 콤보, 특수, 대시, 필살
import * as THREE from 'three';
import { G } from './state.js';
import { A, instantiate } from './assets.js';
import { Anim } from './anim.js';
import { I, moveVector } from './input.js';
import { clamp, damp, angleDiff, dist2, TAU, rand } from './util.js';
import { dealDamage, hitArc, hitCircle, firePlayer, nearestEnemy, SP_COLOR, passivePower, hasDuo } from './combat.js';
import { slashArc, shockwave, burst, shake, hitstop, screenFlash, damageNumber, lightning, sparks } from './fx.js';
import { boonPower } from './boons.js';

export const HEROES = {
  knight: {
    name: '기사 레온', role: '균형형 · 검과 방패', color: '#7fb2ff',
    desc: '3연속 검술 콤보. 특수: 방패 돌진으로 적을 꿰뚫고 밀쳐낸다.',
    hp: 110, speed: 6.2, dashes: 1, scale: 1,
    combo: [
      { anim: '1H_Melee_Attack_Slice_Diagonal', dmg: 13, range: 2.6, arc: 140, wind: 0.09, rec: 0.2, lunge: 2.2, knock: 5 },
      { anim: '1H_Melee_Attack_Slice_Horizontal', dmg: 13, range: 2.6, arc: 150, wind: 0.09, rec: 0.2, lunge: 2.2, knock: 5 },
      { anim: '1H_Melee_Attack_Chop', dmg: 24, range: 3.0, arc: 110, wind: 0.15, rec: 0.36, lunge: 4, knock: 11, hs: 0.07, shake: 0.25 },
    ],
    special: { kind: 'bash', cd: 2.2, dmg: 22, anim: 'Block_Attack', label: '방패 돌진' },
  },
  barbarian: {
    name: '광전사 브란', role: '파워형 · 양손 도끼', color: '#ff9a6b',
    desc: '느리지만 묵직한 도끼질. 특수: 회오리 베기로 주변을 쓸어버린다. 체력이 높다.',
    hp: 140, speed: 5.7, dashes: 1, scale: 1.05,
    combo: [
      { anim: '2H_Melee_Attack_Slice', dmg: 24, range: 3.1, arc: 170, wind: 0.17, rec: 0.32, lunge: 2.5, knock: 8, hs: 0.05, shake: 0.15 },
      { anim: '2H_Melee_Attack_Chop', dmg: 38, range: 3.3, arc: 100, wind: 0.24, rec: 0.42, lunge: 3.5, knock: 14, hs: 0.1, shake: 0.4 },
    ],
    special: { kind: 'spin', cd: 4, dmg: 11, anim: '2H_Melee_Attack_Spinning', label: '회오리 베기' },
  },
  mage: {
    name: '마법사 이리스', role: '원거리형 · 마력탄', color: '#c79bff',
    desc: '멀리서 마력탄을 연사한다. 특수: 주변을 날려버리는 마력 폭발. 체력이 낮다.',
    hp: 80, speed: 6.0, dashes: 1, scale: 1,
    ranged: { anim: 'Spellcast_Shoot', dmg: 12, speed: 24, wind: 0.06, rec: 0.2, r: 0.4, pierce: 0, color: 0xd6a8ff },
    special: { kind: 'nova', cd: 3, dmg: 34, anim: 'Spellcast_Raise', label: '마력 폭발' },
  },
  rogue: {
    name: '도적 카이', role: '속도형 · 쌍단검', color: '#7ee0a0',
    desc: '아주 빠른 연속 찌르기. 특수: 단검 부채꼴 투척. 대시를 2번 쓸 수 있다.',
    hp: 90, speed: 7.0, dashes: 2, scale: 1,
    combo: [
      { anim: 'Dualwield_Melee_Attack_Stab', dmg: 9, range: 2.2, arc: 100, wind: 0.05, rec: 0.12, lunge: 2.4, knock: 3 },
      { anim: 'Dualwield_Melee_Attack_Slice', dmg: 9, range: 2.3, arc: 130, wind: 0.05, rec: 0.12, lunge: 2.4, knock: 3 },
      { anim: 'Dualwield_Melee_Attack_Chop', dmg: 16, range: 2.5, arc: 120, wind: 0.08, rec: 0.25, lunge: 3.2, knock: 8, hs: 0.05, shake: 0.15 },
    ],
    special: { kind: 'knives', cd: 1.5, dmg: 11, anim: 'Throw', label: '단검 투척' },
  },
};

const _v = { x: 0, z: 0 };

export class Player {
  constructor(heroId) {
    this.id = heroId; this.def = HEROES[heroId];
    const tpl = A.heroes[heroId];
    const { obj, meshes } = instantiate(tpl);
    this.obj = obj; this.meshes = meshes;
    const s = (2.0 / tpl.height) * this.def.scale; obj.scale.setScalar(s);
    this.mats = [];
    for (const m of meshes) { m.castShadow = true; if (!m.userData.glow) { m.material = m.material.clone(); this.mats.push(m.material); } }
    this.anim = new Anim(obj, tpl.clips);
    this.anim.play('Idle');
    G.scene.add(obj);
    // 발밑 링 + 조준 화살표
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: this.def.color, transparent: true, opacity: 0.7, depthWrite: false }));
    const tri = new THREE.Shape(); tri.moveTo(0, 1.25); tri.lineTo(-0.28, 0.85); tri.lineTo(0.28, 0.85); tri.closePath();
    this.arrow = new THREE.Mesh(new THREE.ShapeGeometry(tri).rotateX(-Math.PI / 2).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
    G.scene.add(this.ring, this.arrow);

    this.x = 0; this.z = 0; this.vx = 0; this.vz = 0; this.yaw = 0; this.aimYaw = 0;
    this.level = 1; this.xp = 0; this.xpNext = 8; this.pendingLevels = 0;
    this.bonusMaxHp = 0; this.lvlStats = { dmg: 0, speed: 0, crit: 0, magnet: 0, cd: 0, hp: 0, xp: 0, armor: 0 };
    this.boons = { slots: { attack: null, special: null, dash: null, cast: null }, passives: {}, duos: {} };
    this.weapons = {}; // id -> level
    this.recompute();
    this.hp = this.maxHp;
    this.gauge = 0;
    this.state = 'move'; this.stT = 0; this.combo = 0; this.comboT = 0; this.buffer = false; this.hitDone = false;
    this.dashCharges = this.dashMax; this.dashRecharge = 0; this.dashCd = 0;
    this.specialCd = 0; this.invuln = 0; this.flashT = 0; this.dead = false; this.healAcc = 0; this.lifeT = 0; this.regenAcc = 0;
    this.spinTick = 0; this.bashHit = null;
  }

  recompute() {
    const d = this.def, L = this.lvlStats;
    const oldMax = this.maxHp || d.hp;
    this.maxHp = Math.round(d.hp + this.bonusMaxHp + L.hp);
    if (this.hp !== undefined && this.maxHp > oldMax) this.hp += 0;
    this.hp = Math.min(this.hp ?? this.maxHp, this.maxHp);
    this.speed = d.speed * (1 + L.speed + 0.08 * passivePower('tailwind'));
    this.dmgMul = 1 + L.dmg;
    this.crit = 0.05 + L.crit + 0.05 * passivePower('mark');
    this.critMul = 2;
    this.magnet = 2.6 * (1 + L.magnet);
    this.cdMul = Math.max(0.5, 1 - L.cd);
    this.xpMul = 1 + L.xp;
    this.armor = Math.min(0.5, L.armor);
    const sw = passivePower('secondwind');
    this.dashMax = d.dashes + (sw ? 1 : 0);
    this.dashRechargeTime = 0.85 * (1 - 0.1 * sw);
    this.regen = 0.5 * passivePower('spring');
  }

  place(x, z) { this.x = x; this.z = z; this.vx = this.vz = 0; this.sync(); }

  slotInfo(slot) { const b = this.boons.slots[slot]; return b ? { sp: b.sp, p: boonPower(b) } : { sp: null, p: 0 }; }

  heal(v) {
    if (this.dead || v <= 0) return;
    const before = this.hp; this.hp = Math.min(this.maxHp, this.hp + v);
    const got = this.hp - before;
    if (got >= 1) damageNumber(this.x, 2.4, this.z, '+' + Math.round(got), 'heal');
  }
  lifesteal(v) {
    this.healAcc += v;
    if (this.healAcc >= 1) { const n = Math.floor(this.healAcc); this.healAcc -= n; this.hp = Math.min(this.maxHp, this.hp + n); }
  }
  gainGauge(v) { this.gauge = Math.min(100, this.gauge + v * 0.5); }
  addXp(v) {
    this.xp += v * this.xpMul;
    while (this.xp >= this.xpNext) { this.xp -= this.xpNext; this.level++; this.pendingLevels++; this.xpNext = Math.round(8 + this.level * 5 + Math.pow(this.level, 1.6)); }
  }

  aimDir() {
    if (I.aimValid && !I.touch) {
      const dx = I.aim.x - this.x, dz = I.aim.z - this.z;
      if (dx * dx + dz * dz > 0.01) return Math.atan2(dx, dz);
    }
    const e = nearestEnemy(this.x, this.z, 14);
    if (e) return Math.atan2(e.x - this.x, e.z - this.z);
    if (I.touch && (I.stick.active)) { moveVector(_v); return Math.atan2(_v.x, _v.z); }
    return this.yaw;
  }

  hurt(dmg, sx, sz) {
    if (this.dead || this.invuln > 0 || this.state === 'dash') return false;
    if (G.debugGod) return false;
    dmg = Math.round(dmg * (1 - this.armor) * (G.run ? G.run.enemyDmgMul || 1 : 1));
    this.hp -= dmg;
    G.run && (G.run.dmgTaken += dmg);
    this.invuln = 0.7; this.flashT = 0.15;
    damageNumber(this.x, 2.4, this.z, dmg, 'hurt');
    shake(0.45); hitstop(0.06); screenFlash();
    burst(this.x, 1.1, this.z, 0xff5050, 10, 5, 0.15, 0.4);
    const dx = this.x - sx, dz = this.z - sz, L = Math.hypot(dx, dz) || 1;
    this.vx += (dx / L) * 7; this.vz += (dz / L) * 7;
    const th = passivePower('thorns');
    if (th) { shockwave(this.x, this.z, 3, 0x7fdc6a); hitCircle(this.x, this.z, 3, (e, nx, nz) => dealDamage(e, 20 * th, { src: 'thorns', noCrit: true, knock: 5, dx: nx, dz: nz })); }
    if (this.hp <= 0) this.die();
    else if (this.state === 'move') this.anim.play('Hit_A', { loop: false, fade: 0.05 });
    return true;
  }

  die() {
    this.hp = 0; this.dead = true; this.state = 'dead'; this.stT = 0;
    this.anim.play('Death_A', { loop: false, fade: 0.1 });
    shake(0.8); hitstop(0.25);
  }

  // ---------- 행동 ----------
  startAttack() {
    const d = this.def;
    this.aimYaw = this.aimDir(); this.yaw = this.aimYaw;
    this.state = 'attack'; this.stT = 0; this.hitDone = false; this.buffer = false;
    if (d.ranged) {
      const r = d.ranged;
      this.curStep = r;
      this.anim.play(r.anim, { loop: false, fade: 0.05, force: true, speed: 2.6 });
    } else {
      if (this.comboT <= 0) this.combo = 0;
      const st = d.combo[this.combo % d.combo.length];
      this.curStep = st;
      const dur = this.anim.duration(st.anim);
      this.anim.play(st.anim, { loop: false, fade: 0.05, force: true, speed: clamp(dur / ((st.wind + st.rec) * 1.5), 1, 4) });
    }
  }
  attackHit() {
    const st = this.curStep; const d = this.def;
    const { sp, p } = this.slotInfo('attack');
    const bonus = 1 + 0.1 * p;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    if (d.ranged) {
      firePlayer({ x: this.x + fx * 0.8, z: this.z + fz * 0.8, y: 1.2, vx: fx * st.speed, vz: fz * st.speed, dmg: st.dmg * bonus, r: st.r, pierce: st.pierce, color: sp ? SP_COLOR[sp] : st.color, sp, p, src: 'attack', life: 0.9, knock: 3, sx: 0.22, sy: 0.22, sz: 0.4 });
      burst(this.x + fx * 0.9, 1.2, this.z + fz * 0.9, sp ? SP_COLOR[sp] : st.color, 3, 2, 0.1, 0.2, 0, 0);
      return;
    }
    const col = sp ? SP_COLOR[sp] : 0xffffff;
    slashArc(this.x, this.z, this.yaw, st.range, st.arc, col);
    const n = hitArc(this.x, this.z, this.yaw, st.range, st.arc, (e, nx, nz) => {
      dealDamage(e, st.dmg * bonus, { src: 'attack', sp, p, knock: st.knock, dx: nx, dz: nz });
    });
    if (n > 0) { hitstop(st.hs || 0.035); shake(st.shake || 0.12); }
  }
  startSpecial() {
    const sd = this.def.special;
    this.aimYaw = this.aimDir(); this.yaw = this.aimYaw;
    this.state = 'special'; this.stT = 0; this.hitDone = false;
    this.specialCd = sd.cd * this.cdMul;
    if (sd.kind === 'spin') this.anim.play(sd.anim, { loop: true, fade: 0.05, speed: 1.6 });
    else this.anim.play(sd.anim, { loop: false, fade: 0.05, force: true, speed: sd.kind === 'knives' ? 2.4 : 1.8 });
    this.bashHit = new Set(); this.spinTick = 0;
  }
  specialUpdate(dt) {
    const sd = this.def.special; const t = this.stT;
    const { sp, p } = this.slotInfo('special');
    const bonus = 1 + 0.15 * p; const col = sp ? SP_COLOR[sp] : 0xffffff;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    if (sd.kind === 'bash') {
      if (t < 0.28) {
        this.vx = fx * 20; this.vz = fz * 20;
        hitCircle(this.x + fx * 0.6, this.z + fz * 0.6, 1.3, (e, nx, nz) => {
          if (this.bashHit.has(e)) return; this.bashHit.add(e);
          dealDamage(e, sd.dmg * bonus, { src: 'special', sp, p, knock: 14, dx: fx * 0.7 + nx * 0.3, dz: fz * 0.7 + nz * 0.3 });
          hitstop(0.05); shake(0.25);
        });
        if (Math.random() < 0.5) burst(this.x, 0.3, this.z, 0xd9c7a0, 2, 2, 0.15, 0.4);
      } else if (!this.hitDone) { this.hitDone = true; this.vx *= 0.2; this.vz *= 0.2; shockwave(this.x + fx, this.z + fz, 2.2, col); }
      return t > 0.42;
    }
    if (sd.kind === 'spin') {
      this.spinTick -= dt;
      if (this.spinTick <= 0) {
        this.spinTick = 0.18;
        slashArc(this.x, this.z, this.stT * 20, 3.2, 300, col, 0.15);
        const n = hitCircle(this.x, this.z, 3.2, (e, nx, nz) => dealDamage(e, sd.dmg * bonus, { src: 'special', sp, p, knock: 4, dx: nx, dz: nz }));
        if (n) { shake(0.1); hitstop(0.02); }
      }
      return t > 1.2 || (!I.held.has('special') && t > 0.5);
    }
    if (sd.kind === 'nova') {
      if (!this.hitDone && t > 0.2) {
        this.hitDone = true;
        shockwave(this.x, this.z, 4.8, sp ? col : 0xd6a8ff, 0.4); shockwave(this.x, this.z, 3.2, 0xffffff, 0.3);
        burst(this.x, 0.8, this.z, sp ? col : 0xd6a8ff, 24, 9, 0.2, 0.5);
        const n = hitCircle(this.x, this.z, 4.8, (e, nx, nz) => dealDamage(e, sd.dmg * bonus, { src: 'special', sp, p, knock: 13, dx: nx, dz: nz }));
        shake(0.35); if (n) hitstop(0.07);
      }
      return t > 0.5;
    }
    if (sd.kind === 'knives') {
      if (!this.hitDone && t > 0.1) {
        this.hitDone = true;
        for (let k = -2; k <= 2; k++) {
          const a = this.yaw + k * 0.17;
          firePlayer({ x: this.x, z: this.z, y: 1.1, vx: Math.sin(a) * 26, vz: Math.cos(a) * 26, dmg: sd.dmg * bonus, r: 0.35, pierce: 1, color: sp ? SP_COLOR[sp] : 0xe8f0ff, sp, p, src: 'special', life: 0.6, knock: 4, sx: 0.08, sy: 0.08, sz: 0.5 });
        }
        shake(0.08);
      }
      return t > 0.3;
    }
    return true;
  }
  startDash() {
    let dx = 0, dz = 0;
    if (moveVector(_v)) { dx = _v.x; dz = _v.z; } else { dx = Math.sin(this.yaw); dz = Math.cos(this.yaw); }
    const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const { sp, p } = this.slotInfo('dash');
    const spd = 25 * (sp === 'wind' ? 1 + 0.15 * p : 1);
    this.vx = dx * spd; this.vz = dz * spd; this.yaw = Math.atan2(dx, dz);
    this.state = 'dash'; this.stT = 0;
    this.dashCharges--; this.dashCd = 0.12; if (this.dashRecharge <= 0) this.dashRecharge = this.dashRechargeTime;
    this.anim.play('Dodge_Forward', { loop: false, fade: 0.04, force: true, speed: 1.6 });
    burst(this.x, 0.3, this.z, 0xe9f5d0, 8, 3, 0.18, 0.4, -4, 1);
    if (hasDuo('tempest')) {
      const hit = new Set();
      for (let k = 0; k < 3; k++) { const e = nearestEnemy(this.x, this.z, 8, null); if (!e || hit.has(e)) break; hit.add(e); lightning(e.x, e.z); dealDamage(e, 15, { src: 'chain', noCrit: true }); }
    }
  }
  dashEnd() {
    const { sp, p } = this.slotInfo('dash');
    if (sp) {
      const col = SP_COLOR[sp];
      shockwave(this.x, this.z, 2.8, col); burst(this.x, 0.6, this.z, col, 14, 6, 0.16, 0.4);
      hitCircle(this.x, this.z, 2.8, (e, nx, nz) => dealDamage(e, 12 * p, { src: 'dash', sp, p, knock: 8, dx: nx, dz: nz, noCrit: true }));
      if (sp === 'bloom') this.heal(2 * p);
    }
  }
  startCast() {
    this.gauge = 0;
    this.state = 'cast'; this.stT = 0; this.hitDone = false;
    this.anim.play('Spellcast_Long', { loop: false, fade: 0.05, force: true, speed: 2.2 });
    this.invuln = Math.max(this.invuln, 0.6);
  }
  castHit() {
    const { sp, p } = this.slotInfo('cast');
    const col = sp ? SP_COLOR[sp] : 0xfff1b8;
    const R = sp ? 6.5 : 5.5, dmg = sp ? 60 * p : 45;
    shockwave(this.x, this.z, R, col, 0.5); shockwave(this.x, this.z, R * 0.6, 0xffffff, 0.35);
    burst(this.x, 0.5, this.z, col, 40, 12, 0.25, 0.7);
    shake(0.8); hitstop(0.12); screenFlash('rgba(255,250,210,0.35)');
    hitCircle(this.x, this.z, R, (e, nx, nz) => dealDamage(e, dmg, { src: 'cast', sp, p, knock: sp === 'wind' ? 26 : 16, dx: nx, dz: nz }));
    if (sp === 'storm') {
      let k = 0; for (const e of G.enemies) { if (e.dead || k >= 8 || dist2(e.x, e.z, this.x, this.z) > 144) continue; k++; lightning(e.x, e.z); dealDamage(e, 20 * p, { src: 'chain', noCrit: true }); }
    }
    if (sp === 'brook') hitCircle(this.x, this.z, R, (e) => { e.freezeT = Math.max(e.freezeT, e.boss ? 0.8 : 2.2); });
    if (sp === 'bloom') this.heal(this.maxHp * 0.2);
    if (sp === 'sun') hitCircle(this.x, this.z, R + 2, (e) => { e.burnDps = Math.max(e.burnDps, 10 * p); e.burnT = 4; });
  }

  // ---------- 매 프레임 ----------
  update(dt) {
    this.anim.update(dt);
    this.stT += dt;
    if (this.flashT > 0) this.flashT -= dt;
    const fl = this.flashT > 0 ? 0.8 : 0;
    for (const m of this.mats) m.emissive.setRGB(fl, fl * 0.3, fl * 0.3);
    if (this.dead) { this.sync(); return; }
    this.invuln -= dt; this.specialCd -= dt; this.dashCd -= dt; this.comboT -= dt;
    if (this.dashCharges < this.dashMax) { this.dashRecharge -= dt; if (this.dashRecharge <= 0) { this.dashCharges++; this.dashRecharge = this.dashCharges < this.dashMax ? this.dashRechargeTime : 0; } }
    if (this.regen) { this.regenAcc += this.regen * dt; if (this.regenAcc >= 1) { this.hp = Math.min(this.maxHp, this.hp + 1); this.regenAcc -= 1; } }

    const moving = moveVector(_v);
    const canAct = G.state === 'play';
    // 대시는 거의 모든 동작을 취소 (하데스식)
    if (canAct && I.pressed.has('dash') && this.dashCharges > 0 && this.dashCd <= 0 && this.state !== 'cast' && this.state !== 'dash') {
      if (this.state === 'special' && this.def.special.kind === 'spin') this.anim.play('Idle');
      this.startDash();
    }
    if (canAct && I.pressed.has('cast') && this.gauge >= 100 && (this.state === 'move' || this.state === 'attack')) this.startCast();

    let mvMul = 1;
    switch (this.state) {
      case 'move': {
        if (canAct && (I.pressed.has('special')) && this.specialCd <= 0) { this.startSpecial(); break; }
        if (canAct && (I.pressed.has('attack') || I.held.has('attack'))) { this.startAttack(); break; }
        break;
      }
      case 'attack': {
        const st = this.curStep; mvMul = 0.25;
        if (I.pressed.has('attack')) this.buffer = true;
        if (I.pressed.has('special') && this.specialCd <= 0 && this.hitDone) { this.startSpecial(); break; }
        if (!this.hitDone && this.stT < st.wind && st.lunge) { this.vx = Math.sin(this.yaw) * st.lunge * 2.2; this.vz = Math.cos(this.yaw) * st.lunge * 2.2; }
        if (!this.hitDone && this.stT >= st.wind) { this.hitDone = true; this.attackHit(); }
        if (this.stT >= st.wind + st.rec * (this.buffer || I.held.has('attack') ? 0.7 : 1)) {
          if (!this.def.ranged) { this.combo = (this.combo + 1) % this.def.combo.length; this.comboT = 0.45; }
          if (this.buffer || I.held.has('attack')) this.startAttack();
          else this.state = 'move';
        }
        break;
      }
      case 'special': {
        mvMul = this.def.special.kind === 'spin' ? 0.75 : 0.1;
        if (this.def.special.kind === 'bash') mvMul = 0;
        if (this.specialUpdate(dt)) this.state = 'move';
        break;
      }
      case 'dash': {
        mvMul = 0;
        if (this.stT > 0.17) { this.state = 'move'; this.vx *= 0.25; this.vz *= 0.25; this.invuln = Math.max(this.invuln, 0.08); this.dashEnd(); }
        else if (Math.random() < 0.6) burst(this.x, 0.4, this.z, 0xffffff, 1, 1, 0.12, 0.25, 0, 0.5);
        break;
      }
      case 'cast': {
        mvMul = 0;
        if (!this.hitDone && this.stT > 0.3) { this.hitDone = true; this.castHit(); }
        if (this.stT > 0.55) this.state = 'move';
        break;
      }
    }

    // 이동
    if (this.state !== 'dash' && !(this.state === 'special' && this.def.special.kind === 'bash' && this.stT < 0.28)) {
      const tx = moving ? _v.x * this.speed * mvMul : 0, tz = moving ? _v.z * this.speed * mvMul : 0;
      const k = moving ? 14 : 10;
      if (this.state === 'attack' && !this.hitDone && this.curStep.lunge) { /* 돌진 속도 유지 */ }
      else { this.vx = damp(this.vx, tx, k, dt); this.vz = damp(this.vz, tz, k, dt); }
    }
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.collide();

    // 방향
    let targetYaw = this.yaw;
    if (this.state === 'move' && moving) targetYaw = Math.atan2(_v.x, _v.z);
    if (this.state === 'special' && this.def.special.kind === 'spin') targetYaw = this.yaw;
    this.yaw += angleDiff(this.yaw, targetYaw) * Math.min(1, dt * 18);

    // 이동 애니메이션
    if (this.state === 'move') {
      const sp = Math.hypot(this.vx, this.vz);
      const hitPlaying = this.anim.curName === 'Hit_A' && this.anim.cur.isRunning();
      if (!hitPlaying) {
        if (sp > 0.8) this.anim.play('Running_A', { speed: clamp(sp / 5.5, 0.7, 1.5) });
        else this.anim.play('Idle');
      }
    }
    this.sync();
  }

  collide() {
    const room = G.room; if (!room) return;
    const h = room.half - 0.5;
    // 열린 문 통과 허용
    let inDoor = null;
    for (const d of room.doors) if (d.open && Math.hypot(d.x - this.x, d.z - this.z) < 2.0) inDoor = d;
    if (!inDoor) { this.x = clamp(this.x, -h, h); this.z = clamp(this.z, -h, h); }
    for (const o of room.obstacles) {
      const dx = this.x - o.x, dz = this.z - o.z, rr = o.r + 0.45, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr) { const d = Math.sqrt(d2) || 1; this.x = o.x + (dx / d) * rr; this.z = o.z + (dz / d) * rr; }
    }
  }

  sync() {
    this.obj.position.set(this.x, 0, this.z);
    this.obj.rotation.y = this.yaw;
    const blink = this.invuln > 0 && this.state !== 'dash' && !this.dead && Math.floor(this.invuln * 20) % 2 === 0;
    this.obj.visible = !blink;
    this.ring.position.set(this.x, 0.05, this.z);
    this.arrow.position.set(this.x, 0.06, this.z);
    this.arrow.rotation.y = this.aimDir();
    this.arrow.visible = !this.dead && G.state === 'play';
    this.ring.visible = !this.dead;
  }

  dispose() {
    G.scene.remove(this.obj, this.ring, this.arrow);
    this.anim.mixer.stopAllAction();
  }
}
