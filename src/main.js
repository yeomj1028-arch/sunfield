// 진입점: 렌더러, 카메라, 메인 루프, 화면 상태, 디버그 핸들
import * as THREE from 'three';
import { G } from './state.js';
import { A, loadAll, instantiate } from './assets.js';
import { initWorld, buildRoom, updateWorld } from './world.js';
import { initInput, I, updateAim, endFrame } from './input.js';
import { initFx, updateFx, clearFx } from './fx.js';
import { initCombat, clearProjectiles, clearDrops, projCount } from './combat.js';
import { initEnemies, prewarm, endPrewarm, clearEnemies, spawnLater, ENEMY_DEFS, Enemy } from './enemies.js';
import { initWeapons, resetWeapons } from './weapons.js';
import { HEROES } from './player.js';
import { Anim } from './anim.js';
import { UI } from './ui.js';
import { startRun, updatePlay, enterRoom, endRun, openBoonChoice } from './game.js';
import { damp, clamp } from './util.js';

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 0.5, 220);
G.renderer = renderer; G.scene = scene; G.camera = camera;

addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

// 쿼터뷰 카메라 (45° 회전, 약 52° 내려다봄)
const CAM_DIST = 30, CAM_PITCH = (52 * Math.PI) / 180, CAM_YAW = Math.PI / 4;
const camOff = new THREE.Vector3(Math.sin(CAM_YAW) * Math.cos(CAM_PITCH), Math.sin(CAM_PITCH), Math.cos(CAM_YAW) * Math.cos(CAM_PITCH)).multiplyScalar(CAM_DIST);
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();

// 타이틀/선택 화면의 영웅 줄
const lineup = []; let selected = 'knight';
function makeLineup() {
  const ids = Object.keys(HEROES);
  const dir = new THREE.Vector3(1, 0, -1).normalize();
  ids.forEach((id, i) => {
    const tpl = A.heroes[id];
    const { obj, meshes } = instantiate(tpl);
    obj.scale.setScalar((2.0 / tpl.height) * HEROES[id].scale);
    for (const m of meshes) m.castShadow = true;
    const t = (i - 1.5) * 2.3;
    obj.position.set(dir.x * t, 0, dir.z * t);
    obj.rotation.y = Math.PI / 4;
    const anim = new Anim(obj, tpl.clips); anim.play('Idle');
    anim.mixer.setTime(Math.random() * 2);
    scene.add(obj);
    lineup.push({ id, obj, anim });
  });
}
function showLineup(on) { for (const l of lineup) l.obj.visible = on; }
function selectHero(id) {
  selected = id; UI.markSelect(id);
  for (const l of lineup) l.anim.play(l.id === id ? 'Cheer' : 'Idle', { fade: 0.2 });
}

// ---------- 상태 전환 ----------
function toTitle() {
  if (G.player) { G.player.dispose(); G.player = null; }
  clearEnemies(); clearProjectiles(); clearDrops(); clearFx(); resetWeapons();
  G.room = buildRoom(12345, 'normal'); G.run = null;
  showLineup(true);
  G.state = 'title'; UI.showScreen('title'); UI.bossBar(false);
}
function toSelect() { G.state = 'select'; UI.showScreen('select'); selectHero(selected); }
function beginRun() { showLineup(false); UI.fade(() => startRun(selected)); }

function togglePause() {
  if (G.state === 'play') { G.state = 'pause'; UI.showPause(G.player, G.run); }
  else if (G.state === 'pause') { G.state = 'play'; UI.hidePause(); }
}

function bindUI() {
  document.getElementById('btn-start').onclick = toSelect;
  document.getElementById('btn-help').onclick = () => document.getElementById('help').classList.toggle('hidden');
  document.getElementById('btn-back').onclick = toTitle;
  document.getElementById('btn-go').onclick = beginRun;
  document.getElementById('btn-resume').onclick = togglePause;
  document.getElementById('btn-quit').onclick = () => { UI.hidePause(); G.player.hp = 0; G.player.dead = true; endRun(false); };
  document.getElementById('btn-retry').onclick = () => { UI.overlay('result', false); UI.fade(() => startRun(G.run.hero)); };
  document.getElementById('btn-totitle').onclick = () => { UI.overlay('result', false); UI.fade(toTitle); };
  UI.buildSelect(HEROES, selectHero);
  addEventListener('keydown', (e) => {
    if (G.state === 'choice' && /^Digit[1-3]$/.test(e.code)) UI.choiceKey(+e.code.slice(5));
    if (G.state === 'select') {
      const ids = Object.keys(HEROES); const i = ids.indexOf(selected);
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') selectHero(ids[(i + 3) % 4]);
      if (e.code === 'ArrowRight' || e.code === 'KeyD') selectHero(ids[(i + 1) % 4]);
      if (e.code === 'Enter' || e.code === 'Space') beginRun();
    } else if (G.state === 'title' && e.code === 'Enter') toSelect();
  });
}

// ---------- 루프 ----------
function update(dt, realDt) {
  G.realTime += realDt;
  if (I.pressed.has('pause') && (G.state === 'play' || G.state === 'pause')) togglePause();
  updateAim();
  let gdt = dt;
  if (G.hitstop > 0) { G.hitstop -= realDt; gdt = dt * 0.05; }
  if (G.state === 'play') {
    G.time += gdt;
    updatePlay(gdt);
    updateFx(gdt, realDt);
  } else if (G.state === 'title' || G.state === 'select') {
    for (const l of lineup) l.anim.update(realDt);
    G.time += realDt;
    updateFx(realDt, realDt);
  } else {
    updateFx(0, realDt);
  }
  updateWorld(realDt, G.realTime);
  updateCamera(realDt);
  endFrame();
}

function updateCamera(dt) {
  if (G.state === 'title') {
    const a = G.realTime * 0.06 + 0.6;
    camPos.set(Math.sin(a) * 26, 13, Math.cos(a) * 26); camLook.set(0, 1, 0);
    G.camTarget.x = 0; G.camTarget.z = 0;
    camera.position.copy(camPos); camera.lookAt(camLook); return;
  }
  if (G.state === 'select') {
    // 화면 비율에 맞춰 영웅 4명이 모두 보이도록 거리 조절, 카드 위쪽에 배치
    const hf = 2 * Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
    const dist = Math.max(10, 5.4 / Math.tan(hf / 2));
    const k = dist / Math.SQRT2;
    camPos.lerp(new THREE.Vector3(k, 2.6, k), 1 - Math.exp(-4 * dt)); camLook.set(0, -0.5, 0);
    camera.position.copy(camPos); camera.lookAt(camLook); return;
  }
  const p = G.player; if (!p) return;
  // 조준 방향으로 살짝 앞을 보여줌
  let lx = p.x, lz = p.z;
  if (I.aimValid && !I.touch && G.state === 'play') { lx += clamp((I.aim.x - p.x) * 0.15, -2.5, 2.5); lz += clamp((I.aim.z - p.z) * 0.15, -2.5, 2.5); }
  G.camTarget.x = damp(G.camTarget.x, lx, 6, dt); G.camTarget.z = damp(G.camTarget.z, lz, 6, dt);
  let sx = 0, sy = 0, sz = 0;
  if (G.shake > 0) { const s = G.shake * G.shake * 0.8; sx = (Math.random() - 0.5) * s; sy = (Math.random() - 0.5) * s; sz = (Math.random() - 0.5) * s; G.shake = Math.max(0, G.shake - dt * 2.2); }
  // 세로 화면(모바일)에서는 더 멀리서 비춤
  const zf = clamp(1.25 / camera.aspect, 1, 1.8);
  scene.fog.near = 48 * zf; scene.fog.far = 105 * zf;
  camera.position.set(G.camTarget.x + camOff.x * zf + sx, camOff.y * zf + sy, G.camTarget.z + camOff.z * zf + sz);
  camera.lookAt(G.camTarget.x + sx * 0.5, 0.8, G.camTarget.z + sz * 0.5);
}

let last = performance.now();
let fpsAcc = 0, fpsN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const realDt = Math.min(0.05, (now - last) / 1000); last = now;
  const t0 = performance.now();
  update(realDt, realDt);
  const t1 = performance.now();
  renderer.render(scene, camera);
  const t2 = performance.now();
  G.perf.updMs = t1 - t0; G.perf.renMs = t2 - t1; G.perf.frameMs = realDt * 1000;
  fpsAcc += realDt; fpsN++; if (fpsAcc > 1) { G.perf.fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
}

// ---------- 시작 ----------
async function boot() {
  initInput(canvas);
  initWorld(scene, renderer);
  initFx(scene); initCombat(scene); initEnemies(scene); initWeapons(scene);
  await loadAll((p) => UI.loading(p));
  UI.loading(1);
  G.room = buildRoom(12345, 'normal');
  makeLineup();
  // 셰이더 미리 컴파일 + 적 풀 예열
  prewarm({ minion: 24, archer: 6, rogue: 6, mage: 6, warrior: 6 });
  await renderer.compileAsync(scene, camera).catch(() => {});
  renderer.render(scene, camera);
  endPrewarm();
  bindUI();
  toTitle();
  requestAnimationFrame(frame);
}
boot().catch((e) => { console.error(e); document.getElementById('loadtxt').textContent = '로딩 실패: ' + e.message; });

// ---------- 디버그 핸들 (검증용) ----------
window.__dbg = {
  G, A, UI,
  step(dt = 1 / 60, n = 1) { for (let i = 0; i < n; i++) update(dt, dt); renderer.render(scene, camera); return G.state; },
  render() { const t = performance.now(); renderer.render(scene, camera); return performance.now() - t; },
  toSelect, beginRun, selectHero, toTitle,
  start(hero = 'knight') { showLineup(false); startRun(hero); return G.state; },
  killAll() { for (const e of G.enemies) if (!e.dead) e.kill({}); },
  clearRoom() { const r = G.room; r.waveIdx = r.waves.length - 1; for (const e of G.enemies) if (!e.dead) e.kill({}); },
  gotoRoom(d) { enterRoom(d, null); G.state = 'play'; },
  spawn(type = 'minion', n = 10) { const h = G.room.half - 2; for (let i = 0; i < n; i++) spawnLater(type, (Math.random() * 2 - 1) * h, (Math.random() * 2 - 1) * h, 0.1); },
  pick(i = 0) { UI.choiceKey(i + 1); return G.state; },
  boon(sp = 'sun') { openBoonChoice(sp, () => {}); },
  god(on = true) { G.debugGod = on; },
  info() {
    const p = G.player, r = G.room;
    return { state: G.state, hp: p && Math.round(p.hp), lv: p && p.level, depth: r && r.depth, phase: r && r.phase, wave: r && r.waveIdx, waves: r && r.waves && r.waves.length,
      enemies: G.enemies.filter((e) => !e.dead).length, proj: projCount(), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, perf: G.perf, kills: G.run && G.run.kills };
  },
  press(a) { I.pressed.add(a); I.held.add(a); }, release(a) { I.held.delete(a); },
};
