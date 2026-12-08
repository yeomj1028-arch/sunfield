// 키보드·마우스·터치 입력
import * as THREE from 'three';
import { G } from './state.js';

export const I = {
  keys: new Set(),
  pressed: new Set(),     // 이번 프레임에 눌린 동작
  held: new Set(),        // 누르고 있는 동작
  mouse: new THREE.Vector2(0, 0),
  aim: new THREE.Vector3(),   // 지면 조준점
  aimValid: false,
  touch: false,
  stick: { x: 0, y: 0, active: false, id: null, ox: 0, oy: 0 },
};

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'dash', ShiftLeft: 'dash', KeyQ: 'cast', KeyE: 'special', KeyJ: 'attack', KeyK: 'special', KeyL: 'dash',
  Escape: 'pause', KeyP: 'pause',
};

function press(a) { if (!I.held.has(a)) I.pressed.add(a); I.held.add(a); }
function release(a) { I.held.delete(a); }

export function initInput(canvas) {
  addEventListener('keydown', (e) => {
    const a = KEYMAP[e.code]; if (!a) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    I.touch = false; press(a);
  });
  addEventListener('keyup', (e) => { const a = KEYMAP[e.code]; if (a) release(a); });
  addEventListener('blur', () => { I.held.clear(); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    I.mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    I.touch = false;
    I.mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    if (e.button === 0) press('attack');
    if (e.button === 2) press('special');
  });
  addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') return;
    if (e.button === 0) release('attack');
    if (e.button === 2) release('special');
  });
  initTouch();
}

function initTouch() {
  const zone = document.getElementById('touch');
  const stickEl = document.getElementById('stick'), knob = document.getElementById('knob');
  const showTouch = () => { if (!I.touch) { I.touch = true; } document.body.classList.add('is-touch'); };
  addEventListener('touchstart', showTouch, { passive: true });
  const left = document.getElementById('touch-left');
  left.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    showTouch();
    const s = I.stick; s.active = true; s.id = e.pointerId; s.ox = e.clientX; s.oy = e.clientY; s.x = s.y = 0;
    stickEl.style.left = e.clientX + 'px'; stickEl.style.top = e.clientY + 'px'; stickEl.classList.add('on');
    try { left.setPointerCapture(e.pointerId); } catch (_) {}
  });
  left.addEventListener('pointermove', (e) => {
    const s = I.stick; if (!s.active || e.pointerId !== s.id) return;
    let dx = e.clientX - s.ox, dy = e.clientY - s.oy; const L = Math.hypot(dx, dy), R = 55;
    if (L > R) { dx *= R / L; dy *= R / L; }
    s.x = dx / R; s.y = -dy / R;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  });
  const end = (e) => { const s = I.stick; if (e.pointerId !== s.id) return; s.active = false; s.x = s.y = 0; knob.style.transform = ''; stickEl.classList.remove('on'); };
  left.addEventListener('pointerup', end); left.addEventListener('pointercancel', end);
  for (const b of zone.querySelectorAll('[data-act]')) {
    const act = b.dataset.act;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); showTouch(); press(act); b.classList.add("down"); try { b.setPointerCapture(e.pointerId); } catch (_) {} });
    const up = () => { release(act); b.classList.remove('down'); };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  }
}

const ray = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.9);
export function updateAim() {
  if (I.touch) { I.aimValid = false; return; }
  ray.setFromCamera(I.mouse, G.camera);
  I.aimValid = !!ray.ray.intersectPlane(plane, I.aim);
}

// 화면 기준 이동 입력 → 월드 방향
const fwd = new THREE.Vector3(), right = new THREE.Vector3();
export function moveVector(out) {
  let x = 0, y = 0;
  if (I.held.has('left')) x -= 1; if (I.held.has('right')) x += 1;
  if (I.held.has('up')) y += 1; if (I.held.has('down')) y -= 1;
  if (I.stick.active) { x = I.stick.x; y = I.stick.y; }
  G.camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  right.set(-fwd.z, 0, fwd.x);
  out.x = right.x * x + fwd.x * y; out.z = right.z * x + fwd.z * y;
  const L = Math.hypot(out.x, out.z);
  if (L > 1) { out.x /= L; out.z /= L; }
  return L > 0.15;
}

export function endFrame() { I.pressed.clear(); }
