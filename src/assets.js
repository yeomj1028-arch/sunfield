// 에셋 로딩 + 캐릭터 메시 합치기(드로우콜 절감) + 복제
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const loader = new GLTFLoader();
const M = 'assets/models/';

export const A = {
  heroes: {},     // id -> { template, clips, height }
  enemies: {},    // id -> { template, clips }
  props: {},      // name -> { geo, size }
  propMat: null,
};

export const HERO_MODELS = {
  knight: { file: 'characters/Knight.glb', drop: ['1H_Sword_Offhand', 'Badge_Shield', 'Rectangle_Shield', 'Spike_Shield', '2H_Sword'] },
  barbarian: { file: 'characters/Barbarian.glb', drop: ['1H_Axe_Offhand', 'Barbarian_Round_Shield', '1H_Axe', 'Mug'] },
  mage: { file: 'characters/Mage.glb', drop: ['Spellbook', 'Spellbook_open', '1H_Wand'] },
  rogue: { file: 'characters/Rogue.glb', drop: ['1H_Crossbow', '2H_Crossbow', 'Throwable'] },
};
const ENEMY_MODELS = {
  minion: { file: 'enemies/Skeleton_Minion.glb', r: 'Skeleton_Blade' },
  archer: { file: 'enemies/Skeleton_Minion.glb', r: 'Skeleton_Crossbow' },
  warrior: { file: 'enemies/Skeleton_Warrior.glb', r: 'Skeleton_Axe', l: 'Skeleton_Shield_Small_A' },
  rogue: { file: 'enemies/Skeleton_Rogue.glb', r: 'Skeleton_Blade' },
  mage: { file: 'enemies/Skeleton_Mage.glb', r: 'Skeleton_Staff' },
};
const NATURE = ['tree_single_A', 'tree_single_B', 'trees_A_large', 'trees_A_medium', 'trees_A_small', 'trees_B_large', 'trees_B_medium', 'trees_B_small',
  'rock_single_A', 'rock_single_B', 'rock_single_C', 'rock_single_D', 'rock_single_E', 'hill_single_A', 'hill_single_B', 'hill_single_C', 'cloud_big', 'cloud_small'];
const PROPS = ['barrel', 'crate_A_big', 'crate_B_small', 'sack', 'tent', 'target', 'weaponrack', 'wheelbarrow', 'flag_red', 'flag_yellow', 'resource_lumber', 'bucket_water'];
const WEAPONS = ['Skeleton_Blade', 'Skeleton_Crossbow', 'Skeleton_Axe', 'Skeleton_Shield_Small_A', 'Skeleton_Staff'];

function toLambert(mat) {
  if (!mat) return new THREE.MeshLambertMaterial({ color: 0xffffff });
  const glow = /glow/i.test(mat.name);
  if (glow) {
    const c = mat.emissive && mat.emissive.getHex() ? mat.emissive.clone() : (mat.color ? mat.color.clone() : new THREE.Color(0xff4040));
    const m = new THREE.MeshBasicMaterial({ color: c, map: mat.map || null });
    m.name = mat.name; return m;
  }
  const m = new THREE.MeshLambertMaterial({ map: mat.map || null, color: mat.color ? mat.color.clone() : 0xffffff });
  if (m.map) m.map.anisotropy = 4;
  m.name = mat.name || 'mat';
  return m;
}

// 지오메트리 속성을 position/normal/uv(+skin)로 통일
function normalizeGeo(g, skin) {
  for (const k of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
  }
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.index) {
    const n = g.attributes.position.count; const idx = new (n > 65535 ? Uint32Array : Uint16Array)(n);
    for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  if (skin) {
    const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const n = g.attributes.position.count;
    const a = new Uint16Array(n * 4), w = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) { a[i * 4 + j] = si.getComponent(i, j); w[i * 4 + j] = sw.getComponent(i, j); }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(a, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
  }
  // morph 등 제거
  g.morphAttributes = {};
  return g;
}

/**
 * 리깅된 캐릭터의 여러 메시(스킨+뼈에 붙은 고정 메시)를 재질별 SkinnedMesh 하나로 합친다.
 * 적 70마리 기준 드로우콜이 ~10배 줄어든다.
 */
function bakeCharacter(root, drop = []) {
  root.updateMatrixWorld(true);
  const skinned = [], rigid = [];
  root.traverse((o) => {
    if (o.isSkinnedMesh) skinned.push(o);
    else if (o.isMesh) {
      let dropped = false; let p = o;
      while (p) { if (drop.includes(p.name)) { dropped = true; break; } p = p.parent; }
      if (!dropped) rigid.push(o);
    }
  });
  const base = skinned[0];
  const skeleton = base.skeleton;
  const bones = skeleton.bones;
  const bind0 = base.bindMatrix.clone();
  const bind0Inv = bind0.clone().invert();
  const groups = new Map(); // matName -> { mat, geos: [] }
  const add = (mat, g) => {
    const key = /glow/i.test(mat.name) ? 'glow' : 'main';
    if (!groups.has(key)) groups.set(key, { mat: toLambert(mat), geos: [] });
    groups.get(key).geos.push(g);
  };
  for (const m of skinned) {
    const g = normalizeGeo(m.geometry.clone(), true);
    // 다른 스켈레톤이면 인덱스 재매핑
    if (m.skeleton !== skeleton) {
      const si = g.attributes.skinIndex;
      for (let i = 0; i < si.array.length; i++) {
        const b = m.skeleton.bones[si.array[i]];
        si.array[i] = Math.max(0, bones.findIndex((x) => x.name === b.name));
      }
    }
    g.applyMatrix4(bind0Inv.clone().multiply(m.bindMatrix));
    add(m.material, g);
  }
  for (const r of rigid) {
    let b = r.parent;
    while (b && !b.isBone) b = b.parent;
    if (!b) continue;
    const idx = bones.indexOf(b);
    if (idx < 0) continue;
    const g = normalizeGeo(r.geometry.clone(), false);
    const mtx = bind0Inv.clone()
      .multiply(skeleton.boneInverses[idx].clone().invert())
      .multiply(b.matrixWorld.clone().invert())
      .multiply(r.matrixWorld);
    g.applyMatrix4(mtx);
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = idx; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    add(r.material, g);
  }
  const parent = base.parent;
  // 기존 메시 제거
  for (const o of [...skinned, ...rigid.filter(() => true)]) o.parent && o.parent.remove(o);
  root.traverse((o) => { if (o.isMesh && o.parent) o.visible = false; });
  const out = [];
  for (const [key, { mat, geos }] of groups) {
    const geo = mergeGeometries(geos, false);
    geo.computeBoundingSphere();
    const sm = new THREE.SkinnedMesh(geo, mat);
    sm.name = 'baked_' + key;
    sm.position.copy(base.position); sm.quaternion.copy(base.quaternion); sm.scale.copy(base.scale);
    parent.add(sm);
    sm.bind(skeleton, bind0);
    sm.frustumCulled = false;
    sm.userData.glow = key === 'glow';
    out.push(sm);
  }
  // 남아있는 보이지 않는 메시 제거(남은 드롭 메시 등)
  const leftovers = [];
  root.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) leftovers.push(o); });
  for (const o of leftovers) o.parent.remove(o);
  return out;
}

function measureHeight(root) {
  // 바인드 포즈 기준 높이 (지오메트리 바운딩)
  let maxY = 0;
  root.traverse((o) => { if (o.isSkinnedMesh) { o.geometry.computeBoundingBox(); maxY = Math.max(maxY, o.geometry.boundingBox.max.y); } });
  return maxY || 2;
}

function clipMap(clips) { const m = {}; for (const c of clips) m[c.name] = c; return m; }

export function clipsOf(kind, id) { return (kind === 'hero' ? A.heroes : A.enemies)[id].clips; }

// 템플릿 복제: { obj, meshes, mixer }
export function instantiate(tpl) {
  const obj = skClone(tpl.template);
  const meshes = [];
  obj.traverse((o) => { if (o.isSkinnedMesh) { o.frustumCulled = false; meshes.push(o); } });
  return { obj, meshes };
}

export async function loadAll(onProgress) {
  const jobs = [];
  const files = new Set();
  for (const k in HERO_MODELS) files.add(HERO_MODELS[k].file);
  for (const k in ENEMY_MODELS) files.add(ENEMY_MODELS[k].file);
  const total = files.size + NATURE.length + PROPS.length + WEAPONS.length;
  let done = 0;
  const tick = () => { done++; onProgress && onProgress(done / total); };
  const gltfs = {};
  const load = (url) => loader.loadAsync(url).then((g) => { tick(); return g; });
  for (const f of files) jobs.push(load(M + f).then((g) => (gltfs[f] = g)));
  const weapons = {};
  for (const w of WEAPONS) jobs.push(load(M + 'weapons/' + w + '.gltf').then((g) => (weapons[w] = g.scene)));
  const propScenes = {};
  for (const n of NATURE) jobs.push(load(M + 'nature/' + n + '.gltf').then((g) => (propScenes[n] = g.scene)));
  for (const n of PROPS) jobs.push(load(M + 'props/' + n + '.gltf').then((g) => (propScenes[n] = g.scene)));
  await Promise.all(jobs);

  // 영웅
  for (const id in HERO_MODELS) {
    const d = HERO_MODELS[id];
    const g = gltfs[d.file];
    const root = skClone(g.scene);
    bakeCharacter(root, d.drop);
    const h = measureHeight(root);
    A.heroes[id] = { template: root, clips: clipMap(g.animations), height: h };
  }
  // 적
  for (const id in ENEMY_MODELS) {
    const d = ENEMY_MODELS[id];
    const g = gltfs[d.file];
    const root = skClone(g.scene);
    const attach = (slot, wname) => {
      if (!wname) return;
      let bone = null; root.traverse((o) => { if (o.name === slot) bone = o; });
      if (!bone) return;
      const w = weapons[wname].clone(true);
      bone.add(w);
    };
    attach('handslot.r', d.r); attach('handslot.l', d.l);
    bakeCharacter(root, []);
    A.enemies[id] = { template: root, clips: clipMap(g.animations), height: measureHeight(root) };
  }
  // 소품: 하나의 지오메트리로
  let propMap = null;
  for (const name in propScenes) {
    const sc = propScenes[name];
    sc.updateMatrixWorld(true);
    const geos = [];
    sc.traverse((o) => {
      if (o.isMesh) {
        if (!propMap && o.material && o.material.map) propMap = o.material.map;
        const g = normalizeGeo(o.geometry.clone(), false);
        g.applyMatrix4(o.matrixWorld);
        geos.push(g);
      }
    });
    const geo = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    A.props[name] = { geo, size: new THREE.Vector3().subVectors(bb.max, bb.min), min: bb.min.clone() };
  }
  A.propMat = new THREE.MeshLambertMaterial({ map: propMap });
}
