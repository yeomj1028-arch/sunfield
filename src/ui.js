// 한국어 UI: 화면 전환, HUD, 선택창, 토스트, 일시정지, 결과
import { SPIRITS, RARITY, allBoons, describe } from './boons.js';
import { WEAPONS } from './weapons.js';

const $ = (id) => document.getElementById(id);
const cache = {};
function set(id, prop, val) { const k = id + prop; if (cache[k] === val) return; cache[k] = val; const el = $(id); if (prop === 'text') el.textContent = val; else if (prop === 'html') el.innerHTML = val; else if (prop === 'w') el.style.width = val; else if (prop === 'cls') el.className = val; }

let choiceCb = null; let choiceKeys = null;
let toastTimer = 0;

export const UI = {
  showScreen(id) {
    for (const s of document.querySelectorAll('.screen')) s.classList.toggle('show', s.id === id || (id === 'hud' && false));
    if (id === 'hud') $('hud').classList.add('show');
    document.body.classList.toggle('playing', id === 'hud');
  },
  overlay(id, on) { $(id).classList.toggle('show', on); },
  loading(p) { $('loadfill').style.width = Math.round(p * 100) + '%'; $('loadtxt').textContent = `초원을 준비하는 중… ${Math.round(p * 100)}%`; },

  buildSelect(heroes, onPick) {
    const box = $('sel-cards'); box.innerHTML = '';
    for (const id in heroes) {
      const h = heroes[id];
      const c = document.createElement('div'); c.className = 'card'; c.dataset.id = id;
      c.innerHTML = `<h3 style="color:${h.color};text-shadow:0 1px 0 #0003">${h.name}</h3><div class="role">${h.role}</div><p>${h.desc}</p>
        <div class="st"><span>❤️ ${h.hp}</span><span>👟 ${h.speed}</span><span>💨 대시 ${h.dashes}회</span></div><div class="st"><span>특수: ${h.special.label}</span></div>`;
      c.onclick = () => onPick(id);
      box.appendChild(c);
    }
  },
  markSelect(id) { for (const c of document.querySelectorAll('.card')) c.classList.toggle('sel', c.dataset.id === id); },

  showChoice({ title, subtitle, color, options, onPick }) {
    $('c-title').textContent = title; $('c-title').style.color = color || ''; $('c-sub').textContent = subtitle || '';
    const box = $('c-opts'); box.innerHTML = '';
    options.forEach((o, i) => {
      const b = document.createElement('button'); b.className = 'opt';
      b.style.borderColor = o.rarity ? o.rarity.color : (o.color || '#e5dccb');
      b.innerHTML = `<span class="key">${i + 1}</span><div class="ic">${o.icon}</div><div class="ot" style="color:${o.color || 'inherit'};filter:brightness(.75)">${o.title}</div>
        <span class="tag">${o.tag}</span>${o.rarity ? `<span class="rar" style="background:${o.rarity.color === '#e8e8e8' ? '#9a9a9a' : o.rarity.color}">${o.rarity.name}</span>` : ''}<div class="od">${o.desc}</div>`;
      b.onclick = () => pick(i);
      box.appendChild(b);
    });
    let picked = false;
    const pick = (i) => { if (picked) return; picked = true; this.overlay('choice', false); choiceCb = null; onPick(i); };
    choiceCb = pick; choiceKeys = options.length;
    this.overlay('choice', true);
  },
  choiceKey(n) { if (choiceCb && n >= 1 && n <= choiceKeys) choiceCb(n - 1); },
  choiceOpen() { return !!choiceCb; },

  toast(t1, t2 = '', color = '#fff', dur = 2.2) {
    const el = $('toast'); el.querySelector('.t1').textContent = t1; el.querySelector('.t1').style.color = color; el.querySelector('.t2').textContent = t2;
    el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), dur * 1000);
  },
  bossBar(on, name, frac) {
    set('bossbar', 'cls', on ? '' : 'hidden');
    if (on) { set('b-name', 'text', name); set('b-fill', 'w', Math.max(0, frac * 100).toFixed(1) + '%'); }
  },
  fade(mid) {
    const f = $('fade'); f.style.opacity = '1';
    setTimeout(() => { mid(); setTimeout(() => (f.style.opacity = '0'), 60); }, 320);
  },

  hud(p, run, room) {
    set('h-hero', 'text', p.def.name); set('h-lv', 'text', String(p.level));
    set('h-hp', 'text', `${Math.ceil(p.hp)} / ${p.maxHp}`); set('h-hpfill', 'w', ((p.hp / p.maxHp) * 100).toFixed(1) + '%');
    set('h-gauge', 'w', p.gauge.toFixed(0) + '%'); set('h-gaugetxt', 'text', p.gauge >= 100 ? '필살 준비! (Q)' : `필살 ${p.gauge | 0}%`);
    set('h-gauge', 'cls', ''); $('h-gauge').parentElement.classList.toggle('full', p.gauge >= 100);
    let pips = ''; for (let i = 0; i < p.dashMax; i++) pips += `<i class="${i < p.dashCharges ? 'on' : ''}"></i>`; set('h-dash', 'html', pips);
    set('h-special', 'cls', p.specialCd > 0 ? 'cd wait' : 'cd'); set('h-special', 'text', p.specialCd > 0 ? `특수 ${p.specialCd.toFixed(1)}` : '특수');
    set('h-room', 'text', room.kind === 'boss' ? '보스의 방' : `방 ${room.depth} / 10`);
    const t = run.time | 0; set('h-time', 'text', `${(t / 60) | 0}:${String(t % 60).padStart(2, '0')}`); set('h-kills', 'text', String(run.kills));
    set('h-xp', 'w', ((p.xp / p.xpNext) * 100).toFixed(1) + '%');
    const bs = allBoons(p).map((b) => `<span title="${describe(b).title}" style="border-color:${RARITY[b.rarity].color}">${SPIRITS[b.sp].icon}</span>`).join('');
    set('h-boons', 'html', bs);
    set('h-weapons', 'html', Object.entries(p.weapons).map(([id, l]) => `<span>${WEAPONS[id].icon}<sub>${l}</sub></span>`).join(''));
    if (run.depth >= 2) $('keyhint').style.opacity = '0';
  },

  showPause(p, run) {
    $('p-stats').textContent = `${p.def.name} · Lv.${p.level} · 방 ${run.depth}/10 · 처치 ${run.kills}`;
    const items = allBoons(p).map((b) => { const d = describe(b); return `<div class="chip" style="border-color:${RARITY[b.rarity].color}" title="${d.desc}">${SPIRITS[b.sp].icon} <b>${d.title}</b> <small>${d.tag}${b.lv > 1 ? ' Lv.' + b.lv : ''}</small><br><small>${d.desc}</small></div>`; });
    for (const [id, l] of Object.entries(p.weapons)) items.push(`<div class="chip">${WEAPONS[id].icon} <b>${WEAPONS[id].name}</b> <small>Lv.${l}</small><br><small>${WEAPONS[id].desc(l)}</small></div>`);
    $('p-list').innerHTML = items.length ? items.join('') : '<div class="small">아직 받은 축복이 없습니다.</div>';
    this.overlay('pause', true);
  },
  hidePause() { this.overlay('pause', false); },

  showResult(r) {
    $('r-title').textContent = r.win ? '🌻 승리! 들판을 되찾았다' : '💀 쓰러졌다…';
    $('r-title').style.color = r.win ? '#d98a00' : '#b23a3a';
    $('r-sub').textContent = `${r.hero} · ${r.win ? '모든 방을 정리했습니다' : `방 ${r.depth} / ${r.total}에서 쓰러짐`}`;
    const t = r.time | 0;
    $('r-stats').innerHTML = [
      ['플레이 시간', `${(t / 60) | 0}:${String(t % 60).padStart(2, '0')}`], ['처치 수', r.kills], ['도달한 방', `${r.depth} / ${r.total}`], ['레벨', r.level],
      ['가한 피해', r.dmg.toLocaleString()], ['받은 피해', r.taken.toLocaleString()], ['축복', r.boons.length], ['자동 무기', r.weapons.length],
    ].map(([a, b]) => `<div class="stat"><b>${b}</b><span>${a}</span></div>`).join('');
    const chips = r.boons.map((b) => `<div class="chip" style="border-color:${b.color}">${b.icon} ${b.title}</div>`);
    for (const [id, l] of r.weapons) chips.push(`<div class="chip">${WEAPONS[id].icon} ${WEAPONS[id].name} Lv.${l}</div>`);
    $('r-boons').innerHTML = chips.join('');
    this.overlay('result', true);
  },
};
