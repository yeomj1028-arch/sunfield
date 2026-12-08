// 전역 게임 상태 (모듈 간 공유)
export const G = {
  renderer: null, scene: null, camera: null,
  state: 'loading',          // loading | title | select | play | choice | pause | result
  time: 0,                   // 게임 시간(초, 일시정지 제외)
  realTime: 0,
  hitstop: 0,                // 남은 히트스톱(초)
  player: null,
  enemies: [],               // 살아있는/죽는 중인 적
  room: null,                // 현재 방 정보
  run: null,                 // 이번 판 정보
  camTarget: { x: 0, z: 0 },
  shake: 0,
  quality: { shadows: true, grass: 1 },
  perf: { frameMs: 0, updMs: 0, renMs: 0 },
};
