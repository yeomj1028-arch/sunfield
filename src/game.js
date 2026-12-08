// 한 판의 흐름: 방 → 웨이브 → 보상 → 문 → 다음 방 → 보스 → 결과
import * as THREE from 'three';
import { G } from './state.js';
import { Player, HEROES } from './player.js';
import { buildRoom, setDoorReward, openDoor, iconSprite } from './world.js';
import { spawnLater, aliveCount, clearEnemies, updateEnemies, ENEMY_DEFS } from './enemies.js';
import { clearProjectiles, clearDrops, collectAllGems, updateCombat } from './combat.js';
import { clearFx, burst, shockwave, shake } from './fx.js';
import { offerBoons, applyBoon, randomReward, allBoons, describe, SPIRITS, RARITY, boonPower } from './boons.js';
import { levelUpOptions, applyLevelOption, updateWeapons, resetWeapons } from './weapons.js';
import { UI } from './ui.js';
import { rand, pick, weighted, dist2, TAU } from './util.js';

export const TOTAL_ROOMS = 10, ELITE_ROOM = 5;

export function startRun(heroId) {
  if (G.player) G.player.dispose();
  clearEnemies(); clearProjectiles(); clearDrops(); clearFx(); resetWeapons();
  G.run = { hero: heroId, depth: 0, kills: 0, time: 0, dmgDealt: 0, dmgTaken: 0, hpMul: 1, dmgMul: 1, rooms: [] };
  G.player = new Player(heroId);
  G.time = 0;
  const sp = pick(Object.keys(SPIRITS));
  enterRoom(1, { type: 'boon', sp, icon: SPIRITS[sp].icon, color: SPIRITS[sp].color, label: `${SPIRITS[sp].name}의 축복` });
  G.state = 'play';
  UI.showScreen('hud');
}

function makeWaves(d, kind) {
  const types = ['minion'];
  if (d >= 2) types.push('archer');
  if (d >= 3) types.push('rogue');
  if (d >= 4) types.push('mage');
  if (d >= 6 || kind === 'elite') types.push('warrior');
  const nW = kind === 'elite' ? 3 : 2 + (d >= 3 ? 1 : 0) + (d >= 7 ? 1 : 0);
  const waves = [];
  for (let w = 0; w < nW; w++) {
    const list = [];
    if (kind === 'elite' && w === 1) { list.push({ type: 'warrior', miniboss: true }); for (let i = 0; i < 6; i++) list.push({ type: 'minion' }); waves.push(list); continue; }
    let budget = 7 + d * 2.4 + w * 2.5;
    const swarm = d >= 2 && Math.random() < 0.35; // 뱀서류 물량 웨이브
    if (swarm) { const n = Math.round(10 + d * 3); for (let i = 0; i < n; i++) list.push({ type: 'minion', swarm: true }); budget *= 0.4; }
    while (budget > 0) {
      const t = weighted(types, (x) => (x === 'minion' ? 3 : x === 'warrior' ? 0.8 : 1.4));
      const elite = d >= 3 && Math.random() < 0.06 + d * 0.01;
      list.push({ type: t, elite });
      budget -= ENEMY_DEFS[t].cost * (elite ? 3 : 1);
    }
    waves.push(list);
  }
  return waves;
}

export function enterRoom(depth, reward) {
  clearEnemies(); clearProjectiles(); clearDrops(); clearFx();
  const run = G.run; run.depth = depth;
  const kind = depth === TOTAL_ROOMS ? 'boss' : depth === ELITE_ROOM ? 'elite' : 'normal';
  run.hpMul = 1 + 0.15 * (depth - 1); run.dmgMul = 1 + 0.07 * (depth - 1);
  const room = buildRoom((Math.random() * 1e9) | 0, kind);
  G.room = room;
  room.depth = depth; room.reward = reward; room.phase = 'intro'; room.t = 0;
  room.waves = kind === 'boss' ? [] : makeWaves(depth, kind); room.waveIdx = -1; room.waveT = 0;
  if (reward && reward.type === 'boss') room.reward = null;
  const pl = G.player;
  pl.place(room.spawnPoint.x, room.spawnPoint.z); pl.yaw = Math.atan2(-1, -1);
  G.camTarget.x = pl.x; G.camTarget.z = pl.z;
  if (pl.boons.duos.lotus) pl.heal(10);
  // 플레이어가 문으로 들어오는 연출
  burst(pl.x, 0.4, pl.z, 0xffffff, 16, 4, 0.2, 0.5);
  if (kind === 'boss') UI.toast('최종 결전', ENEMY_DEFS.boss.name, '#ff8a7a');
  else if (kind === 'elite') UI.toast(`방 ${depth} / ${TOTAL_ROOMS}`, '정예 해골 기사단장이 기다린다', '#ffcf5a');
  else UI.toast(`방 ${depth} / ${TOTAL_ROOMS}`, reward ? `보상: ${reward.label}` : '', reward ? reward.color : '#fff');
  run.rooms.push(kind);
}

function spawnWave(list) {
  const h = G.room.half - 2, pl = G.player;
  let i = 0;
  for (const s of list) {
    let x, z, tries = 0;
    do {
      // 가장자리 또는 무작위 위치, 플레이어와 거리 유지
      if (Math.random() < 0.6) { const side = Math.floor(Math.random() * 4); const t = rand(-h, h); x = side === 0 ? -h : side === 1 ? h : t; z = side === 2 ? -h : side === 3 ? h : t; }
      else { x = rand(-h, h); z = rand(-h, h); }
      tries++;
    } while ((dist2(x, z, pl.x, pl.z) < 49 || G.room.obstacles.some((o) => dist2(x, z, o.x, o.z) < (o.r + 1) ** 2)) && tries < 20);
    spawnLater(s.type, x, z, 0.9 + (i++ % 8) * 0.12 + (s.swarm ? Math.random() * 1.5 : 0), { elite: s.elite, miniboss: s.miniboss });
  }
}

function roomCleared() {
  const room = G.room;
  room.phase = 'reward';
  collectAllGems();
  if (room.kind === 'boss') { room.phase = 'victory'; room.t = 0; UI.toast('승리!', '들판에 다시 햇살이 비친다', '#ffe066'); UI.bossBar(false); return; }
  UI.toast('방 정리 완료!', room.reward ? '보상을 획득하세요' : '', '#9dff9d');
  UI.bossBar(false);
  if (room.reward) {
    const g = new THREE.Group();
    const sp = iconSprite(room.reward.icon, room.reward.color, 1.6); sp.position.y = 1.6; g.add(sp);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: room.reward.color, transparent: true, opacity: 0.8, depthWrite: false }));
    ring.position.y = 0.06; g.add(ring);
    g.position.set(0, 0, 0); G.scene.add(g); room.pickup = g; room.pickupSprite = sp;
    shockwave(0, 0, 3, room.reward.color); burst(0, 1.2, 0, room.reward.color, 20, 5, 0.2, 0.6);
  } else openDoors();
}

function openDoors() {
  const room = G.room; room.phase = 'doors';
  const next = room.depth + 1;
  const used = new Set();
  for (const d of room.doors) {
    let r;
    if (next === TOTAL_ROOMS) r = { type: 'boss', icon: '💀', color: '#ff6b6b', label: '최종 보스' };
    else { let k = 0; do { r = randomReward(G.player, next); k++; } while (used.has(r.type + (r.sp || '')) && k < 10); used.add(r.type + (r.sp || '')); }
    setDoorReward(d, r); openDoor(d);
  }
  UI.toast('길이 열렸다', '원하는 보상의 문으로 들어가세요', '#bde7ff');
}

function claimReward() {
  const room = G.room, r = room.reward, pl = G.player;
  G.scene.remove(room.pickup); room.pickup = null;
  burst(0, 1, 0, r.color, 30, 7, 0.2, 0.6); shockwave(0, 0, 4, r.color);
  const done = () => openDoors();
  if (r.type === 'boon') openBoonChoice(r.sp, done);
  else if (r.type === 'heal') { pl.heal(pl.maxHp * 0.4); UI.toast('회복의 샘', '체력 40% 회복', r.color); done(); }
  else if (r.type === 'maxhp') { pl.bonusMaxHp += 20; pl.recompute(); pl.heal(20); UI.toast('생명의 열매', '최대 체력 +20', r.color); done(); }
  else if (r.type === 'levelup') { pl.pendingLevels++; done(); }
  else if (r.type === 'upgrade') openUpgradeChoice(done);
  else done();
}

export function openBoonChoice(sp, done) {
  const pl = G.player; const S = SPIRITS[sp];
  const offers = offerBoons(pl, sp, G.run.depth);
  if (!offers.length) { pl.heal(30); done && done(); return; }
  G.state = 'choice';
  UI.showChoice({
    title: `${S.icon} ${S.name}의 축복`, subtitle: S.title + ' — 하나를 고르세요', color: S.color,
    options: offers.map((b) => {
      const d = describe(b);
      return { icon: S.icon, title: d.title, tag: d.tag, desc: d.desc + (b.replaces ? `  (교체: ${describe(b.replaces).title})` : ''), rarity: RARITY[b.rarity], color: S.color };
    }),
    onPick: (i) => { applyBoon(pl, offers[i]); G.state = 'play'; done && done(); },
  });
}

function openUpgradeChoice(done) {
  const pl = G.player; const owned = allBoons(pl);
  if (!owned.length) { pl.pendingLevels++; done(); return; }
  const picks = owned.sort(() => Math.random() - 0.5).slice(0, 3);
  G.state = 'choice';
  UI.showChoice({
    title: '🔆 정령의 이슬', subtitle: '강화할 축복을 고르세요 (위력 +0.5)', color: '#ffd36e',
    options: picks.map((b) => { const d = describe({ ...b, lv: b.lv + 1 }); return { icon: SPIRITS[b.sp].icon, title: `${d.title} Lv.${b.lv + 1}`, tag: d.tag, desc: d.desc, rarity: RARITY[b.rarity], color: SPIRITS[b.sp].color }; }),
    onPick: (i) => { picks[i].lv++; pl.recompute(); G.state = 'play'; done(); },
  });
}

function openLevelUp() {
  const pl = G.player;
  pl.pendingLevels--;
  const opts = levelUpOptions(pl);
  G.state = 'choice';
  UI.showChoice({
    title: `⭐ 레벨 업! (Lv.${pl.level - pl.pendingLevels})`, subtitle: '무기나 능력을 하나 고르세요', color: '#ffe066',
    options: opts.map((o) => ({ icon: o.icon, title: o.title, tag: o.tag, desc: o.desc, color: o.kind === 'weapon' ? '#7fd1ff' : '#ffe066' })),
    onPick: (i) => { applyLevelOption(pl, opts[i]); G.state = 'play'; },
  });
}

export function endRun(win) {
  const run = G.run, pl = G.player;
  G.state = 'result';
  UI.bossBar(false);
  UI.showResult({
    win, hero: HEROES[run.hero].name, time: run.time, kills: run.kills, depth: run.depth, total: TOTAL_ROOMS, level: pl.level,
    dmg: Math.round(run.dmgDealt), taken: Math.round(run.dmgTaken),
    boons: allBoons(pl).map((b) => ({ icon: SPIRITS[b.sp].icon, title: describe(b).title, color: RARITY[b.rarity].color })),
    weapons: Object.entries(pl.weapons),
  });
}

// ---------- 전투 상태 매 프레임 ----------
export function updatePlay(dt) {
  const run = G.run, room = G.room, pl = G.player;
  run.time += dt; room.t += dt;
  pl.update(dt);
  updateWeapons(dt);
  updateEnemies(dt);
  updateCombat(dt);

  if (room.phase === 'intro' && room.t > 1.0) {
    room.phase = 'fight';
    if (room.kind === 'boss') {
      spawnLater('boss', 0, -2, 1.6);
      room.bossSpawned = true;
    }
  }
  if (room.phase === 'fight') {
    if (room.kind === 'boss') {
      const boss = G.enemies.find((e) => e.boss);
      if (boss) UI.bossBar(true, ENEMY_DEFS.boss.name + (boss.phase === 2 ? ' — 분노' : ''), boss.hp / boss.maxHp);
      if (boss && boss.dead) {
        for (const e of G.enemies) if (!e.dead) e.kill({});
        roomCleared();
      }
    } else {
      room.waveT += dt;
      const alive = aliveCount();
      const mb = G.enemies.find((e) => e.miniboss && !e.dead);
      if (mb) UI.bossBar(true, '정예 해골 기사단장', mb.hp / mb.maxHp); else if (room.kind === 'elite') UI.bossBar(false);
      const cur = room.waves[room.waveIdx];
      const thresh = cur ? Math.max(2, Math.floor(cur.length * 0.25)) : 0;
      if (room.waveIdx < room.waves.length - 1 && (room.waveIdx < 0 || alive <= thresh || room.waveT > 22) && alive < 55) {
        room.waveIdx++; room.waveT = 0; spawnWave(room.waves[room.waveIdx]);
        if (room.waveIdx > 0) UI.toast(`웨이브 ${room.waveIdx + 1} / ${room.waves.length}`, '', '#ffd0a0', 1.2);
      } else if (room.waveIdx === room.waves.length - 1 && alive === 0) roomCleared();
    }
  }
  if (room.phase === 'reward' && room.pickup) {
    room.pickupSprite.position.y = 1.6 + Math.sin(G.time * 3) * 0.2;
    room.pickup.rotation.y += dt;
    if (dist2(pl.x, pl.z, 0, 0) < 1.8 * 1.8) claimReward();
  }
  if (room.phase === 'doors') {
    for (const d of room.doors) {
      if (d.open && dist2(pl.x, pl.z, d.x, d.z) < 1.4 * 1.4) { room.phase = 'leaving'; UI.fade(() => enterRoom(room.depth + 1, d.reward)); break; }
    }
  }
  if (room.phase === 'victory' && room.t > 2.8) { room.phase = 'done'; endRun(true); }
  if (pl.dead && pl.stT > 2.0 && G.state === 'play') endRun(false);
  // 레벨업 대기
  if (G.state === 'play' && pl.pendingLevels > 0 && !pl.dead && !['leaving', 'victory', 'done'].includes(room.phase)) openLevelUp();
  UI.hud(pl, run, room);
}
