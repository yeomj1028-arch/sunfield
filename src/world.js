// 초원 월드: 하늘·조명·지면·풀·꽃·울타리·소품·문
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { A } from './assets.js';
import { G } from './state.js';
import { mulberry, TAU } from './util.js';

export const W = {
  sun: null, hemi: null, grassUniform: { value: 0 }, roomGroup: null, doors: [],
};
const SKY = 0xa8dcff;

export function initWorld(scene, renderer) {
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 48, 105);
  W.hemi = new THREE.HemisphereLight(0xdff2ff, 0x86b45a, 1.55);
  scene.add(W.hemi);
  const sun = new THREE.DirectionalLight(0xfff0cf, 2.4);
  sun.position.set(-14, 26, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -26; sc.right = 26; sc.top = 26; sc.bottom = -26; sc.near = 1; sc.far = 80;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun); scene.add(sun.target);
  W.sun = sun;

  // 지면 (정점 색 노이즈)
  const size = 220, seg = 110;
  const gg = new THREE.PlaneGeometry(size, size, seg, seg); gg.rotateX(-Math.PI / 2);
  const pos = gg.attributes.position; const col = new Float32Array(pos.count * 3);
  const c1 = new THREE.Color(0x8fcf5e), c2 = new THREE.Color(0xb3df6a), c3 = new THREE.Color(0x74b853), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const n = Math.sin(x * 0.11) * Math.cos(z * 0.13) * 0.5 + Math.sin(x * 0.37 + z * 0.23) * 0.25 + Math.sin(x * 0.05 - z * 0.07) * 0.4;
    tmp.copy(c1).lerp(n > 0 ? c2 : c3, Math.min(1, Math.abs(n)));
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  gg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ground = new THREE.Mesh(gg, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.receiveShadow = true;
  scene.add(ground);

  buildGrass(scene);
  buildFlowers(scene);
}

function windPatch(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = W.grassUniform;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
       vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
       float sway = sin(uTime * 1.8 + ip.x * 0.35 + ip.z * 0.22) * 0.5 + sin(uTime * 3.1 + ip.x * 0.9) * 0.2;
       transformed.x += sway * 0.22 * position.y;
       transformed.z += sway * 0.12 * position.y;
       #endif`);
  };
}

function buildGrass(scene) {
  // 풀 한 포기 = 얇은 잎 5장
  const blades = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.BufferGeometry();
    const a = (i / 5) * TAU + Math.random() * 0.5, r = 0.08 + Math.random() * 0.1;
    const h = 0.2 + Math.random() * 0.2, w = 0.05;
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r, tx = Math.cos(a) * (r + 0.12), tz = Math.sin(a) * (r + 0.12);
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    g.setAttribute('position', new THREE.Float32BufferAttribute([cx - px, 0, cz - pz, cx + px, 0, cz + pz, tx, h, tz], 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute([0.35, 0.55, 0.25, 0.35, 0.55, 0.25, 0.85, 1.0, 0.55], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    blades.push(g);
  }
  const geo = mergeGeometries(blades);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  windPatch(mat);
  const N = 11000;
  const im = new THREE.InstancedMesh(geo, mat, N);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const x = (Math.random() - 0.5) * 90, z = (Math.random() - 0.5) * 90;
    p.set(x, 0, z); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * TAU);
    const sc = 0.7 + Math.random() * 0.7; s.set(sc, sc * (0.7 + Math.random() * 0.5), sc);
    m.compose(p, q, s); im.setMatrixAt(i, m);
    c.setHSL(0.24 + Math.random() * 0.06, 0.55 + Math.random() * 0.2, 0.42 + Math.random() * 0.12); im.setColorAt(i, c);
  }
  im.receiveShadow = true; im.frustumCulled = false;
  scene.add(im);
  W.grass = im;
}

function buildFlowers(scene) {
  const stem = new THREE.CylinderGeometry(0.015, 0.02, 0.4, 4); stem.translate(0, 0.2, 0);
  const head = new THREE.IcosahedronGeometry(0.09, 0); head.scale(1, 0.55, 1); head.translate(0, 0.42, 0);
  const petals = [];
  for (let i = 0; i < 5; i++) {
    const p = new THREE.SphereGeometry(0.07, 5, 3); p.scale(1, 0.3, 0.6);
    const a = (i / 5) * TAU; p.translate(Math.cos(a) * 0.09, 0.42, Math.sin(a) * 0.09); petals.push(p);
  }
  const N = 1400;
  const stemM = new THREE.InstancedMesh(stem, new THREE.MeshLambertMaterial({ color: 0x4f9a3a }), N);
  const petalG = mergeGeometries(petals.map((g) => { g.deleteAttribute('uv'); return g; }));
  const petalM = new THREE.InstancedMesh(petalG, new THREE.MeshLambertMaterial({ color: 0xffffff }), N);
  head.deleteAttribute('uv');
  const centerM = new THREE.InstancedMesh(head, new THREE.MeshLambertMaterial({ color: 0xffd23f }), N);
  windPatch(stemM.material); windPatch(petalM.material); windPatch(centerM.material);
  const cols = [0xffffff, 0xfff27a, 0xff9ec7, 0xc9a6ff, 0x8fd3ff, 0xff8a5c];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  // 꽃밭 군락
  let i = 0;
  while (i < N) {
    const cx = (Math.random() - 0.5) * 84, cz = (Math.random() - 0.5) * 84;
    const col = cols[Math.floor(Math.random() * cols.length)];
    const k = 6 + Math.floor(Math.random() * 14);
    for (let j = 0; j < k && i < N; j++, i++) {
      p.set(cx + (Math.random() - 0.5) * 3.5, 0, cz + (Math.random() - 0.5) * 3.5);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * TAU);
      const sc = 0.8 + Math.random() * 0.8; s.set(sc, sc, sc);
      m.compose(p, q, s);
      stemM.setMatrixAt(i, m); petalM.setMatrixAt(i, m); centerM.setMatrixAt(i, m);
      c.set(col).offsetHSL(0, 0, (Math.random() - 0.5) * 0.08); petalM.setColorAt(i, c);
    }
  }
  for (const im of [stemM, petalM, centerM]) { im.frustumCulled = false; scene.add(im); }
}

// ---------- 방 ----------
function placeGeo(list, name, x, z, rot, sc, y = 0) {
  const pr = A.props[name]; if (!pr) return;
  const g = pr.geo.clone();
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot), new THREE.Vector3(sc, sc, sc));
  g.applyMatrix4(m); list.push(g);
}

function fenceGeo(half, gaps) {
  // 나무 울타리 (기둥 + 가로대)
  const geos = [];
  const post = new THREE.BoxGeometry(0.22, 1.1, 0.22); post.translate(0, 0.55, 0);
  const sides = [
    { a: [-half, -half], b: [half, -half] }, { a: [half, -half], b: [half, half] },
    { a: [half, half], b: [-half, half] }, { a: [-half, half], b: [-half, -half] },
  ];
  const inGap = (x, z) => gaps.some((g) => Math.hypot(g.x - x, g.z - z) < g.w);
  for (const s of sides) {
    const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    const n = Math.round(len / 2.2);
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = s.a[0] + (s.b[0] - s.a[0]) * t, z = s.a[1] + (s.b[1] - s.a[1]) * t;
      if (inGap(x, z)) continue;
      geos.push(post.clone().translate(x, 0, z));
      if (i < n) {
        const t2 = (i + 0.5) / n, mx = s.a[0] + (s.b[0] - s.a[0]) * t2, mz = s.a[1] + (s.b[1] - s.a[1]) * t2;
        const nx = s.a[0] + (s.b[0] - s.a[0]) * ((i + 1) / n), nz = s.a[1] + (s.b[1] - s.a[1]) * ((i + 1) / n);
        if (inGap(mx, mz) || inGap(nx, nz)) continue;
        const seg = len / n;
        for (const h of [0.45, 0.85]) {
          const rail = new THREE.BoxGeometry(seg, 0.12, 0.08);
          rail.rotateY(-Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]));
          rail.translate(mx, h, mz); geos.push(rail);
        }
      }
    }
  }
  return mergeGeometries(geos.map((g) => { g.deleteAttribute('uv'); return g; }));
}

function makeIconTexture(icon, color) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const x = cv.getContext('2d');
  const grd = x.createRadialGradient(64, 64, 10, 64, 64, 62);
  grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.55, color); grd.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = grd; x.beginPath(); x.arc(64, 64, 62, 0, TAU); x.fill();
  x.font = '64px "Segoe UI Emoji","Apple Color Emoji",sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(icon, 64, 70);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function iconSprite(icon, color, size = 1.6) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeIconTexture(icon, color), depthWrite: false, transparent: true }));
  sp.scale.set(size, size, size);
  return sp;
}

function makeDoor(x, z, rotY) {
  const g = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0x9a6a3c });
  const stone = new THREE.MeshLambertMaterial({ color: 0xd8d2c0 });
  const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.2, 0.5), stone); p1.position.set(-1.7, 1.6, 0);
  const p2 = p1.clone(); p2.position.x = 1.7;
  const top = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.45, 0.6), wood); top.position.y = 3.3;
  const portal = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 3.0), new THREE.MeshBasicMaterial({ color: 0x777777, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
  portal.position.y = 1.5;
  for (const o of [p1, p2, top]) { o.castShadow = true; g.add(o); }
  g.add(portal);
  g.position.set(x, 0, z); g.rotation.y = rotY;
  return { group: g, portal, x, z, open: false, reward: null, sprite: null };
}

/**
 * 방 생성. kind: 'normal' | 'elite' | 'boss'
 * 반환: { half, obstacles, doors, spawnPoint }
 */
export function buildRoom(seed, kind) {
  const scene = G.scene;
  if (W.roomGroup) {
    W.roomGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map && o.material.map.isCanvasTexture) o.material.map.dispose(); });
    scene.remove(W.roomGroup);
  }
  const rnd = mulberry(seed);
  const R = (a, b) => a + rnd() * (b - a);
  const half = kind === 'boss' ? 19 : 16;
  const grp = new THREE.Group(); W.roomGroup = grp; scene.add(grp);
  const obstacles = [];
  const geos = [];
  // 문 위치: 화면 위쪽(카메라 반대편 = -x, -z) 두 변
  const doors = kind === 'boss' ? [] : [
    { x: -half * 0.3, z: -half, rot: 0 },
    { x: -half, z: -half * 0.3, rot: Math.PI / 2 },
  ];
  const gaps = doors.map((d) => ({ x: d.x, z: d.z, w: 2.2 }));
  const fence = new THREE.Mesh(fenceGeo(half, gaps), new THREE.MeshLambertMaterial({ color: 0xb98450 }));
  fence.castShadow = true; fence.receiveShadow = true; grp.add(fence);

  // 바깥 나무 띠
  const trees = ['tree_single_A', 'tree_single_B', 'trees_A_large', 'trees_A_medium', 'trees_B_large', 'trees_B_medium', 'trees_A_small', 'trees_B_small'];
  for (let i = 0; i < 70; i++) {
    const a = rnd() * TAU, r = half + 3 + rnd() * 18;
    let x = Math.cos(a) * r, z = Math.sin(a) * r;
    x = Math.max(-half - 26, Math.min(half + 26, x)); z = Math.max(-half - 26, Math.min(half + 26, z));
    if (Math.abs(x) < half + 2 && Math.abs(z) < half + 2) continue;
    // 문 앞 길은 비움
    if (doors.some((d) => Math.hypot(d.x - x, d.z - z) < 6)) continue;
    // 카메라 쪽 가까운 나무는 시야를 가리므로 생략
    if (x + z > 0 && (x > half || z > half) && Math.max(x, z) < half + 10) continue;
    placeGeo(geos, trees[Math.floor(rnd() * trees.length)], x, z, rnd() * TAU, R(3.6, 5.2));
  }
  // 언덕
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * 0.75 + rnd() * Math.PI, r = half + 14 + rnd() * 14; // 카메라 반대편만
    placeGeo(geos, ['hill_single_A', 'hill_single_B', 'hill_single_C'][i % 3], Math.cos(a) * r, Math.sin(a) * r, rnd() * TAU, R(7, 11), -0.2);
  }
  // 바깥 소품 (캠프)
  const camp = ['tent', 'barrel', 'crate_A_big', 'sack', 'wheelbarrow', 'flag_red', 'flag_yellow', 'resource_lumber', 'target', 'weaponrack', 'bucket_water'];
  for (let i = 0; i < 9; i++) {
    const side = Math.floor(rnd() * 2);
    const t = R(-half, half), off = half + R(2.5, 6);
    const x = side ? -off : t, z = side ? t : -off; // 카메라 반대편 두 변
    if (doors.some((d) => Math.hypot(d.x - x, d.z - z) < 5)) continue;
    placeGeo(geos, camp[Math.floor(rnd() * camp.length)], x, z, rnd() * TAU, R(3, 4));
  }
  // 아레나 안 장애물
  const nObs = kind === 'boss' ? 4 : 4 + Math.floor(rnd() * 4);
  const insideProps = [
    { n: 'rock_single_A', r: 1.0, s: 6.5 }, { n: 'rock_single_B', r: 1.1, s: 6.5 }, { n: 'rock_single_C', r: 1.0, s: 6.5 },
    { n: 'rock_single_D', r: 0.9, s: 6 }, { n: 'rock_single_E', r: 1.1, s: 6.5 }, { n: 'barrel', r: 0.7, s: 3.4 },
    { n: 'crate_A_big', r: 0.9, s: 3.4 }, { n: 'tree_single_A', r: 0.8, s: 4.2 }, { n: 'tree_single_B', r: 0.8, s: 4.2 },
  ];
  for (let i = 0, tries = 0; i < nObs && tries < 80; tries++) {
    const x = R(-half + 3, half - 3), z = R(-half + 3, half - 3);
    if (Math.hypot(x - half * 0.55, z - half * 0.55) < 6) continue; // 시작 지점
    if (Math.hypot(x, z) < 4) continue; // 중앙(보상)
    if (doors.some((d) => Math.hypot(d.x - x, d.z - z) < 5)) continue;
    if (obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 4)) continue;
    const p = insideProps[Math.floor(rnd() * insideProps.length)];
    placeGeo(geos, p.n, x, z, rnd() * TAU, p.s);
    obstacles.push({ x, z, r: p.r });
    // 주변 작은 돌
    if (rnd() < 0.6) placeGeo(geos, 'rock_single_D', x + R(-1.6, 1.6), z + R(-1.6, 1.6), rnd() * TAU, R(2.5, 3.5));
    i++;
  }
  const merged = new THREE.Mesh(mergeGeometries(geos), A.propMat);
  merged.castShadow = true; merged.receiveShadow = true;
  grp.add(merged);

  // 구름 (하늘 위 떠다님)
  W.clouds = [];
  for (let i = 0; i < 7; i++) {
    const c = new THREE.Mesh(A.props[i % 2 ? 'cloud_big' : 'cloud_small'].geo, new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9aaabb, transparent: true, opacity: 0.92 }));
    c.position.set(R(-70, -30), R(10, 15), R(-70, -30)); c.scale.setScalar(R(3, 5));
    c.userData.v = R(0.4, 0.9); grp.add(c); W.clouds.push(c);
  }

  // 바닥 길(흙길) 장식 - 시작점에서 중앙으로
  const path = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshLambertMaterial({ color: 0xc9b27c, transparent: true, opacity: 0.55, depthWrite: false }));
  path.rotation.x = -Math.PI / 2; path.position.set(0, 0.02, 0); path.scale.set(3.2, 3.2, 1); grp.add(path);

  // 문
  W.doors = doors.map((d) => { const dd = makeDoor(d.x, d.z, d.rot); grp.add(dd.group); return dd; });

  return {
    kind, half, obstacles, doors: W.doors,
    spawnPoint: { x: half * 0.55, z: half * 0.55 },
  };
}

export function setDoorReward(door, reward) {
  door.reward = reward;
  if (door.sprite) door.group.remove(door.sprite);
  const sp = iconSprite(reward.icon, reward.color, 1.8);
  sp.position.set(0, 4.6, 0);
  door.group.add(sp); door.sprite = sp;
}
export function openDoor(door) {
  door.open = true;
  door.portal.material.color.set(door.reward ? door.reward.color : '#ffffff');
  door.portal.material.opacity = 0.6;
}

export function updateWorld(dt, t) {
  W.grassUniform.value = t;
  if (W.clouds) for (const c of W.clouds) { c.position.x += c.userData.v * dt; c.position.z += c.userData.v * 0.4 * dt; if (c.position.x > -20) c.position.x = -75; if (c.position.z > -20) c.position.z = -75; }
  for (const d of W.doors) {
    if (d.sprite) d.sprite.position.y = 4.6 + Math.sin(t * 2.5 + d.x) * 0.2;
    if (d.open) d.portal.material.opacity = 0.5 + Math.sin(t * 4) * 0.15;
  }
  // 그림자 카메라가 플레이어를 따라감
  const tx = G.camTarget.x, tz = G.camTarget.z;
  W.sun.position.set(tx - 14, 26, tz + 9); W.sun.target.position.set(tx, 0, tz);
}
