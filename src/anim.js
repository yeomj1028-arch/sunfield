// 애니메이션 믹서 래퍼 (크로스페이드)
import * as THREE from 'three';

export class Anim {
  constructor(root, clips) {
    this.mixer = new THREE.AnimationMixer(root);
    this.clips = clips; this.actions = {}; this.cur = null; this.curName = '';
  }
  action(name) {
    let a = this.actions[name];
    if (!a) { const c = this.clips[name]; if (!c) return null; a = this.mixer.clipAction(c); this.actions[name] = a; }
    return a;
  }
  duration(name) { const c = this.clips[name]; return c ? c.duration : 1; }
  play(name, { loop = true, fade = 0.12, speed = 1, force = false } = {}) {
    if (!force && this.curName === name && this.cur) { this.cur.timeScale = speed; return this.cur; }
    const a = this.action(name); if (!a) return null;
    const prev = this.cur;
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !loop;
    a.timeScale = speed;
    a.setEffectiveWeight(1);
    if (prev && prev !== a && fade > 0) { prev.fadeOut(fade); a.fadeIn(fade); }
    else if (prev && prev !== a) prev.stop();
    a.play();
    this.cur = a; this.curName = name;
    return a;
  }
  update(dt) { this.mixer.update(dt); }
}
