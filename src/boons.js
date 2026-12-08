// 축복(들판의 정령) 데이터와 선택지 생성
import { shuffle, pick } from './util.js';

export const SPIRITS = {
  sun: { name: '해랑', title: '햇살의 정령', color: '#ffb23f', icon: '☀️' },
  wind: { name: '산들', title: '바람의 정령', color: '#5fdcb8', icon: '🍃' },
  bloom: { name: '꽃님', title: '꽃의 정령', color: '#ff8fc8', icon: '🌸' },
  storm: { name: '우레', title: '먹구름의 정령', color: '#9fb0ff', icon: '⚡' },
  brook: { name: '여울', title: '시냇물의 정령', color: '#58c4ff', icon: '💧' },
};
export const SPIRIT_IDS = Object.keys(SPIRITS);
export const RARITY = [
  { id: 'common', name: '일반', mult: 1, color: '#e8e8e8' },
  { id: 'rare', name: '희귀', mult: 1.5, color: '#58a6ff' },
  { id: 'epic', name: '영웅', mult: 2, color: '#c77dff' },
];
export const SLOT_NAMES = { attack: '공격', special: '특수', dash: '대시', cast: '필살' };

const SLOT_TITLES = {
  sun: { attack: '햇살 베기', special: '불씨 기술', dash: '타오르는 발걸음', cast: '한낮의 태양' },
  wind: { attack: '돌풍 베기', special: '회오리 기술', dash: '바람 걸음', cast: '폭풍 돌개' },
  bloom: { attack: '꽃잎 베기', special: '덩굴 기술', dash: '꽃길 걸음', cast: '만개' },
  storm: { attack: '번개 베기', special: '천둥 기술', dash: '번개 발자국', cast: '천둥벼락' },
  brook: { attack: '물살 베기', special: '서리 기술', dash: '안개 걸음', cast: '얼음 샘' },
};
// 원소 효과 설명 (p = 위력)
export function elemDesc(sp, p) {
  switch (sp) {
    case 'sun': return `적중 시 화상 (3초간 초당 ${Math.round(5 * p)} 피해)`;
    case 'wind': return `피해 +${Math.round(12 * p)}%, 적을 강하게 밀쳐냄`;
    case 'bloom': return `적중 시 체력 ${(1 * p).toFixed(1)} 회복`;
    case 'storm': return `적중 시 주변 ${p >= 2 ? 3 : 2}명에게 연쇄 번개 (${Math.round(6 * p)} 피해)`;
    case 'brook': return `적중 시 둔화, 3번 쌓이면 ${(1 * p).toFixed(1)}초 빙결`;
  }
  return '';
}
function slotDesc(sp, slot, p) {
  const e = elemDesc(sp, p);
  if (slot === 'attack') return `기본 공격 피해 +${Math.round(10 * p)}%. ${e}.`;
  if (slot === 'special') return `특수 공격 피해 +${Math.round(15 * p)}%. ${e}.`;
  if (slot === 'dash') return `대시가 끝나면 주변에 ${Math.round(12 * p)} 피해 폭발. ${e}.`;
  return `필살기(Q)가 ${SPIRITS[sp].name}의 힘으로 바뀜: 넓은 범위 ${Math.round(60 * p)} 피해. ${e}.`;
}

export const PASSIVES = {
  ember: { sp: 'sun', name: '이글거림', desc: (p) => `화상 피해 +${Math.round(40 * p)}%` },
  sunburst: { sp: 'sun', name: '햇볕 폭발', desc: (p) => `화상 중인 적이 죽으면 폭발해 주변에 ${Math.round(15 * p)} 피해` },
  tailwind: { sp: 'wind', name: '순풍', desc: (p) => `이동 속도 +${Math.round(8 * p)}%` },
  secondwind: { sp: 'wind', name: '두 번째 바람', desc: (p) => `대시 횟수 +1, 대시 재충전 ${Math.round(10 * p)}% 빨라짐` },
  sprout: { sp: 'bloom', name: '새싹', desc: (p) => `최대 체력 +${Math.round(15 * p)}, 즉시 그만큼 회복` },
  thorns: { sp: 'bloom', name: '가시 덩굴', desc: (p) => `피격 시 주변 적에게 ${Math.round(20 * p)} 피해` },
  staticc: { sp: 'storm', name: '정전기', desc: (p) => `연쇄 번개 대상 +1, 연쇄 피해 +${Math.round(25 * p)}%` },
  mark: { sp: 'storm', name: '천둥 표식', desc: (p) => `치명타 확률 +${Math.round(5 * p)}%` },
  frostbite: { sp: 'brook', name: '서리 손길', desc: (p) => `빙결에 필요한 둔화 2번, 빙결된 적이 받는 피해 +${Math.round(20 * p)}%` },
  spring: { sp: 'brook', name: '맑은 샘', desc: (p) => `초당 체력 ${(0.5 * p).toFixed(1)} 회복` },
};
export const DUOS = {
  wildfire: { sps: ['sun', 'wind'], name: '들불', desc: () => '화상 입은 적이 죽으면 주변 적에게 화상이 번짐' },
  icebolt: { sps: ['storm', 'brook'], name: '얼음 번개', desc: () => '둔화·빙결된 적에게 연쇄 번개 피해 2배' },
  sunflower: { sps: ['bloom', 'sun'], name: '해바라기 정원', desc: () => '화상 입은 적을 처치할 때마다 체력 1 회복' },
  tempest: { sps: ['wind', 'storm'], name: '폭풍우', desc: () => '대시할 때 주변 적 3명에게 낙뢰' },
  lotus: { sps: ['bloom', 'brook'], name: '연꽃 샘', desc: () => '최대 체력 +20, 방에 들어설 때 체력 10 회복' },
};

export function boonPower(b) { return RARITY[b.rarity].mult + 0.5 * (b.lv - 1); }

export function describe(b) {
  const p = boonPower(b);
  if (b.kind === 'slot') return { title: SLOT_TITLES[b.sp][b.slot], tag: SLOT_NAMES[b.slot], desc: slotDesc(b.sp, b.slot, p) };
  if (b.kind === 'passive') return { title: PASSIVES[b.id].name, tag: '패시브', desc: PASSIVES[b.id].desc(p) };
  return { title: DUOS[b.id].name, tag: '합동', desc: DUOS[b.id].desc(p) };
}

function rollRarity(luck = 0) {
  const r = Math.random();
  if (r < 0.08 + luck) return 2;
  if (r < 0.33 + luck * 2) return 1;
  return 0;
}

/** player.boons: { slots: {attack, special, dash, cast}, passives: {id: boon}, duos: {id: boon} } */
export function offerBoons(player, sp, depth) {
  const opts = [];
  const pb = player.boons;
  for (const slot of ['attack', 'special', 'dash', 'cast']) {
    const cur = pb.slots[slot];
    if (cur && cur.sp === sp) continue;
    opts.push({ kind: 'slot', sp, slot, replaces: cur || null });
  }
  for (const id in PASSIVES) if (PASSIVES[id].sp === sp && !pb.passives[id]) opts.push({ kind: 'passive', sp, id });
  const owned = ownedSpirits(player);
  for (const id in DUOS) {
    const d = DUOS[id];
    if (pb.duos[id] || !d.sps.includes(sp)) continue;
    const other = d.sps[0] === sp ? d.sps[1] : d.sps[0];
    if (owned.has(other) && owned.has(sp)) opts.push({ kind: 'duo', sp, id });
  }
  // 합동 축복은 우선 노출
  const duo = opts.filter((o) => o.kind === 'duo');
  const rest = shuffle(opts.filter((o) => o.kind !== 'duo'));
  const pickN = [...duo.slice(0, 1), ...rest].slice(0, 3);
  const luck = Math.min(0.1, depth * 0.01);
  return pickN.map((o) => ({ ...o, rarity: o.kind === 'duo' ? 2 : rollRarity(luck), lv: 1 }));
}

export function ownedSpirits(player) {
  const s = new Set(); const pb = player.boons;
  for (const k in pb.slots) if (pb.slots[k]) s.add(pb.slots[k].sp);
  for (const k in pb.passives) s.add(pb.passives[k].sp);
  return s;
}
export function allBoons(player) {
  const pb = player.boons; const out = [];
  for (const k of ['attack', 'special', 'dash', 'cast']) if (pb.slots[k]) out.push(pb.slots[k]);
  for (const k in pb.passives) out.push(pb.passives[k]);
  for (const k in pb.duos) out.push(pb.duos[k]);
  return out;
}

export function applyBoon(player, b) {
  const pb = player.boons;
  if (b.kind === 'slot') pb.slots[b.slot] = b;
  else if (b.kind === 'passive') {
    pb.passives[b.id] = b;
    if (b.id === 'sprout') { const v = Math.round(15 * boonPower(b)); player.bonusMaxHp += v; player.recompute(); player.heal(v); return; }
  } else {
    pb.duos[b.id] = b;
    if (b.id === 'lotus') { player.bonusMaxHp += 20; player.recompute(); player.heal(20); return; }
  }
  player.recompute();
}

// 보상 종류
export function randomReward(player, depth) {
  const r = Math.random();
  const hasBoons = allBoons(player).length > 0;
  if (r < 0.62 || depth <= 1) { const sp = pick(SPIRIT_IDS); return { type: 'boon', sp, icon: SPIRITS[sp].icon, color: SPIRITS[sp].color, label: `${SPIRITS[sp].name}의 축복` }; }
  if (r < 0.72) return { type: 'heal', icon: '❤️', color: '#ff6b6b', label: '회복의 샘 (체력 40% 회복)' };
  if (r < 0.81) return { type: 'maxhp', icon: '💚', color: '#7ee081', label: '생명의 열매 (최대 체력 +20)' };
  if (r < 0.90 || !hasBoons) return { type: 'levelup', icon: '⭐', color: '#ffe066', label: '별빛 조각 (즉시 레벨 업)' };
  return { type: 'upgrade', icon: '🔆', color: '#ffd36e', label: '정령의 이슬 (축복 강화)' };
}
