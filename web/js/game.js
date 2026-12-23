/* Game engine: input, combat maths, physics loop and rendering. */

import { Doll } from "./doll.js?v=7";
import { Attacker } from "./attacker.js?v=7";
import { Effects } from "./effects.js?v=7";
import { Background } from "./background.js?v=7";
import { audio } from "./audio.js?v=7";
import { haptic } from "./telegram.js?v=7";
import { WEAPON_BY_ID, coinReward, impactKind, roundDifficulty, ROUND_CURVE } from "./content.js?v=7";

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* Aiming at a body part changes what a hit is worth and how it reads. */
const PART_DAMAGE = {
  head: 1.45,
  torso: 1.05,
  hips: 0.95,
  armL: 0.62,
  armR: 0.62,
  foreL: 0.5,
  foreR: 0.5,
  legL: 0.68,
  legR: 0.68,
  shinL: 0.55,
  shinR: 0.55,
};


export class Game {
  constructor(canvas, { store, onHud, onRoundEnd, onMilestone } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.store = store;
    this.onHud = onHud || (() => {});
    this.onRoundEnd = onRoundEnd || (() => {});
    this.onMilestone = onMilestone || (() => {});

    this.doll = new Doll({
      onImpact: (kind, x, y, force) => {
        if (kind === "ground") {
          this.effects.dust(x, y, Math.min(18, 6 + force / 90));
          this.shake = Math.max(this.shake, Math.min(10, force / 60));
          audio.sfx("thud", { volume: Math.min(0.85, 0.22 + force / 900), pitch: 0.92 + Math.random() * 0.14 });
        } else if (kind === "stumble") {
          this.effects.dust(x, y, 4);
        }
      },
    });
    this.effects = new Effects();
    this.attacker = new Attacker();
    this.background = new Background();

    this.weaponId = store.state.equipped || "kick";
    this.cooldowns = {};
    this.roundNumber = 1;
    this.difficulty = roundDifficulty(this.roundNumber);
    this.maxHp = this._roundHp();
    this.hp = this.maxHp;
    this.combo = 0;
    this.comboTimer = 0;
    this.bestCombo = 0;
    this.rage = 0;
    this.rageTime = 0;
    this.round = this._freshRound();
    this.shake = 0;
    this.hitStop = 0;
    this.timeScale = 1;
    this.koActive = false;
    this.koDelay = 0;
    this.taunt = null;
    this.tauntTimer = 6 + Math.random() * 4;
    this.flash = 0;
    this.camKick = { x: 0, y: 0 };
    this.camZoom = 0;
    // smooth framing camera that follows and widens the view during ragdoll
    this.camFrame = { x: 0, zoom: 0 };
    this.running = false;
    this.paused = false;
    this.lastTime = 0;
    this.raf = 0;
    this.hudTimer = 0;
    this.hudDirty = true;
    this.pointer = {
      x: 0,
      y: 0,
      down: false,
      pointerId: null,
      grabbed: false,
      dragging: false,
      startX: 0,
      startY: 0,
      samples: [],
    };
    this.dpr = 1;
    this.maxDpr = 1;
    this.renderScale = 1;
    this._frameAvg = 16.7;
    this._perfTimer = 0;
    this.width = 0;
    this.height = 0;
    this.started = false;
    this.reduceMotion = false;
    this.queuedAttack = null;
    this.lastHitDir = { dirX: 1, dirY: 0 };
    this._bindInput();
  }

  _freshRound() {
    return { damage: 0, hits: 0, maxCombo: 0, coins: 0, kos: 0, crits: 0 };
  }

  /** HP for the current round, on top of the player's Toughness upgrades. */
  _roundHp(round = this.roundNumber) {
    return Math.round(this.store.maxHp * roundDifficulty(round).hp);
  }

  /* ── lifecycle ───────────────────────────────────────────────────────── */

  mount() {
    this.resize();
    window.addEventListener("resize", () => this.resize());
    window.addEventListener("orientationchange", () => setTimeout(() => this.resize(), 220));
    window.addEventListener("keydown", (event) => this._onKey(event));
    if (window.ResizeObserver) {
      this._resizeObserver = new ResizeObserver(() => this.resize());
      this._resizeObserver.observe(this.canvas);
    }
    if (window.visualViewport) {
      this._vvResize = () => this.resize();
      window.visualViewport.addEventListener("resize", this._vvResize);
    }
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.pause();
      else {
        this.resize();
        this.resume();
      }
    });
    this._loop = (time) => this._frame(time);
    return this;
  }

  resize(force = false) {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width || window.innerWidth);
    const height = Math.max(1, rect.height || window.innerHeight);
    const maxDpr = Math.min(window.devicePixelRatio || 1, 3);
    const dpr = Math.max(1, maxDpr * this.renderScale);
    if (!force && this.maxDpr === maxDpr && this.width === width && this.height === height && this.dpr === dpr && this.canvas.width) {
      return;
    }
    this.maxDpr = maxDpr;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.canvas.width = Math.floor(width * this.dpr);
    this.canvas.height = Math.floor(height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = "high";
    this.background.resize(width, height, this.dpr);
    this.doll.resize(width, height);
    this.hudDirty = true;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.raf = requestAnimationFrame(this._loop);
    this.setWeapon(this.store.state.equipped || "kick");
  }

  pause() {
    this.paused = true;
  }

  resume() {
    if (!this.running) return;
    this.paused = false;
    this.lastTime = performance.now();
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /* ── configuration ───────────────────────────────────────────────────── */

  applySettings(settings) {
    this.reduceMotion = Boolean(settings.reduceGlow);
    this.effects.reduceMotion = this.reduceMotion;
    this.effects.showNumbers = settings.damageNumbers !== false;
    audio.setEnabled(settings.sound !== false);
    this.hudDirty = true;
  }

  refreshStats() {
    const previousMax = this.maxHp;
    this.maxHp = this._roundHp();
    if (this.hp > this.maxHp) this.hp = this.maxHp;
    if (this.hp <= 0) this.hp = this.maxHp;
    if (previousMax !== this.maxHp) this.hudDirty = true;
  }

  setWeapon(id) {
    if (!WEAPON_BY_ID[id]) return false;
    this.weaponId = id;
    this.hudDirty = true;
    return true;
  }

  /** Play the equipped weapon once, without damage (weapon preview). */
  showWeapon(id) {
    return this.previewWeapon(id);
  }

  setFace(image, meta) {
    this.doll.setFace(image, meta);
  }

  setDoll(image, meta) {
    this.doll.setDollImage(image, meta);
  }

  setBackground(image, meta) {
    this.background.setImage(image, meta);
  }

  setVoice(voice) {
    audio.configureVoice(voice);
  }

  /* ── input ───────────────────────────────────────────────────────────── */

  _bindInput() {
    const canvas = this.canvas;
    const pos = (event) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const addSample = (x, y) => {
      const now = performance.now();
      const samples = this.pointer.samples;
      samples.push({ x, y, time: now });
      while (samples.length > 2 && now - samples[0].time > 140) samples.shift();
      if (samples.length > 7) samples.shift();
    };
    const samePointer = (event) =>
      this.pointer.pointerId === null || event.pointerId === undefined || event.pointerId === this.pointer.pointerId;

    canvas.addEventListener("pointerdown", (event) => {
      if (this.pointer.down) return;
      event.preventDefault();
      canvas.setPointerCapture?.(event.pointerId);
      const { x, y } = pos(event);
      Object.assign(this.pointer, {
        down: true,
        pointerId: event.pointerId ?? null,
        grabbed: false,
        dragging: false,
        startX: x,
        startY: y,
        x,
        y,
        samples: [],
      });
      addSample(x, y);
      this.doll.setPointer(x, y);
      this.started = true;

      const hit = this.doll.hitTest(x, y, 54);
      if (hit) {
        this.pointer.grabbed = true;
        this.pointer.part = hit.part;
        this.doll.beginDrag(x, y);
      } else {
        this.attack(this.weaponId, x, y);
      }
    });

    canvas.addEventListener("pointermove", (event) => {
      const { x, y } = pos(event);
      this.pointer.x = x;
      this.pointer.y = y;
      this.doll.setPointer(x, y);
      if (!this.pointer.down || !samePointer(event)) return;
      addSample(x, y);

      if (this.pointer.grabbed) {
        const distance = Math.hypot(x - this.pointer.startX, y - this.pointer.startY);
        if (!this.pointer.dragging && distance > 7) this.pointer.dragging = true;
        if (this.pointer.dragging) this.doll.dragTo(x, y);
      } else {
        this.attack(this.weaponId, x, y, { dragging: true });
      }
    });

    const release = (event, cancelled = false) => {
      if (!this.pointer.down || (event && !samePointer(event))) return;
      const { x, y } = event ? pos(event) : this.pointer;
      this.pointer.x = x;
      this.pointer.y = y;
      this.doll.setPointer(x, y);
      if (this.pointer.grabbed) {
        if (this.pointer.dragging) {
          addSample(x, y);
          const samples = this.pointer.samples;
          const end = samples[samples.length - 1] || { x, y, time: performance.now() };
          const cutoff = end.time - 110;
          const start = samples.find((sample) => sample.time >= cutoff) || samples[Math.max(0, samples.length - 2)] || end;
          const seconds = Math.max(0.016, (end.time - start.time) / 1000);
          let vx = ((end.x - start.x) / seconds) * 0.92;
          let vy = ((end.y - start.y) / seconds) * 0.92;
          const speed = Math.hypot(vx, vy);
          if (speed > 1700) {
            const ratio = 1700 / speed;
            vx *= ratio;
            vy *= ratio;
          }
          this.doll.fling(cancelled ? vx * 0.65 : vx, cancelled ? vy * 0.65 : vy);
          haptic(speed > 500 ? "medium" : "light");
        } else {
          this.doll.cancelDrag();
          if (!cancelled && !this.koActive) this.attack(this.weaponId, x, y);
        }
      }
      this.pointer.down = false;
      this.pointer.pointerId = null;
      this.pointer.grabbed = false;
      this.pointer.dragging = false;
      this.pointer.samples = [];
    };

    // Pointer capture keeps a flick alive outside the canvas; window listeners
    // are the fallback for browsers that do not implement capture.
    window.addEventListener("pointerup", (event) => release(event));
    window.addEventListener("pointercancel", (event) => release(event, true));
    canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  }

  _onKey(event) {
    if (event.repeat) return;
    const digit = Number(event.key);
    if (digit >= 1 && digit <= 9) {
      const owned = this.store.state.owned;
      const weapons = ["kick", "punch", "slap", "flipflop", "ruler", "bat", "pan", "taser", "bomb"];
      const id = weapons[digit - 1];
      if (id && owned.includes(id)) this.setWeapon(id);
      return;
    }
    if (event.code === "Space") {
      event.preventDefault();
      this.attack(this.weaponId, this.doll.basePosition.x, this.doll.basePosition.y - 60 * this.doll.scale);
    }
  }

  /* ── combat ──────────────────────────────────────────────────────────── */

  cooldownRemaining(id) {
    return Math.max(0, this.cooldowns[id] || 0);
  }

  cooldownRatio(id) {
    const weapon = WEAPON_BY_ID[id];
    if (!weapon) return 0;
    return clamp(this.cooldownRemaining(id) / weapon.cooldown, 0, 1);
  }

  /** Screen-space scale so weapon rigs look identical on every device. */
  get unit() {
    return Math.min(this.width || 430, this.height || 780) / 430;
  }

  /** Resolve what the player aimed at, or null when they tapped the void. */
  _resolveTarget(x, y, { dragging = false } = {}) {
    const shape = this.doll.hitTest(x, y, 46);
    if (shape) return { x: shape.x, y: shape.y, part: shape.part };

    const cx = this.doll.basePosition.x + this.doll.root.ox;
    const cy = this.doll.basePosition.y - 60 * this.doll.scale;
    if (dragging || Math.hypot(x - cx, y - cy) > 240 * this.doll.scale) return null;

    let nearest = null;
    let best = Infinity;
    for (const s of this.doll.shapes || []) {
      const d = Math.hypot(x - s.x, y - s.y);
      if (d < best) {
        best = d;
        nearest = s;
      }
    }
    if (nearest) return { x: nearest.x, y: nearest.y, part: nearest.part };
    const torso = this.doll.world?.torso;
    if (!torso) return null;
    return { x: torso.wx, y: torso.wy - 20 * this.doll.scale, part: "torso" };
  }

  /**
   * Swing a weapon. The rig is animated in first; damage is applied by
   * `_landHit` when the weapon actually reaches the target.
   */
  attack(id, x, y, { dragging = false, preview = false } = {}) {
    const weapon = WEAPON_BY_ID[id];
    if (!weapon) return false;
    if (this.koActive) return false;
    if (!preview && this.cooldownRemaining(id) > 0) {
      // rapid taps are remembered, so the next swing fires the moment the
      // current cooldown ends instead of being swallowed
      const now = performance.now();
      if (!this.queuedAttack || dragging || now - this.queuedAttack.time > 90) {
        this.queuedAttack = { id, x, y, dragging, time: now };
      }
      return false;
    }

    const target = this._resolveTarget(x, y, { dragging });
    if (!target) return false;

    if (!preview) {
      this.cooldowns[id] = weapon.cooldown * (this.rageTime > 0 ? 0.55 : 0.88);
    }
    this.started = true;
    this.hudDirty = true;

    this.attacker.start(weapon, target, {
      width: this.width,
      height: this.height,
      unit: this.unit,
      onHit: (event) => {
        if (preview) {
          this.effects.dust(event.x, event.y, 4);
          this.shake = Math.max(this.shake, 2);
          return;
        }
        this._landHit(weapon, target, event);
      },
    });

    // wind-up feedback: the swing whoosh before the impact
    audio.sfx(weapon.motion === "projectile" ? "rocket" : "whoosh", { volume: 0.42 });
    if (!preview) haptic(weapon.swing && weapon.swing > 700 ? "medium" : "light");
    return true;
  }

  /** Show a weapon without dealing damage (used when equipping in the dock). */
  previewWeapon(id) {
    const weapon = WEAPON_BY_ID[id];
    if (!weapon || this.koActive) return false;
    const x = this.doll.basePosition.x + this.doll.root.ox;
    const y = this.doll.basePosition.y - 40 * this.doll.scale;
    return this.attack(id, x, y, { preview: true, dragging: true });
  }

  /** Damage maths + feedback, fired the moment the rig connects. */
  _landHit(weapon, target, event) {
    if (this.koActive) return;
    const mult = event.mult ?? 1;
    const part = target.part || "torso";
    // sparks and numbers appear where the weapon really landed, not where the finger was
    const hitX = Number.isFinite(event.hitX) ? event.hitX : event.x;
    const hitY = Number.isFinite(event.hitY) ? event.hitY : event.y;
    const dirX = Number.isFinite(event.dirX) ? event.dirX : hitX < this.doll.basePosition.x ? 1 : -1;
    const dirY = Number.isFinite(event.dirY) ? event.dirY : 0;
    this.lastHitDir = { dirX, dirY };
    const kind = impactKind(weapon);
    const zone = PART_DAMAGE[part] ?? 1;

    const stunned = this.doll.stun > 0;
    // later rounds: he reads the swing and raises a forearm — rarely against a
    // head shot, and never while he is still dazed
    const guardChance = this.difficulty.guard * (part === "head" ? 0.35 : 1);
    const guarded = !stunned && Math.random() < guardChance;
    const crit = !guarded && Math.random() < this.store.critChance + (part === "head" ? 0.07 : 0);
    let damage = weapon.damage * mult * this.store.damageMultiplier * zone;
    if (this.rageTime > 0) damage *= 2;
    if (stunned) damage *= 1.15;
    if (crit) damage *= 2.5;
    damage *= 1 + Math.min(0.8, this.combo * 0.008);
    if (guarded) damage *= ROUND_CURVE.guardFactor;
    // no two swings land identically
    damage *= 0.94 + Math.random() * 0.12;
    damage = Math.max(1, Math.round(damage));

    this.hp = Math.max(0, this.hp - damage);
    this.round.damage += damage;
    this.round.hits += 1;
    if (crit) this.round.crits += 1;
    if (!guarded) {
      this.combo += 1;
      this.comboTimer = this.difficulty.comboWindow;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.round.maxCombo = Math.max(this.round.maxCombo, this.combo);
    }
    this.rage = clamp(this.rage + (crit ? 5.5 : guarded ? 1 : 3.1), 0, 100);
    if (this.rage >= 100 && this.rageTime <= 0) this._activateRage();

    const coinGain = (damage / 14) * this.store.coinMultiplier;
    this._coinBuffer = (this._coinBuffer || 0) + coinGain;
    if (this._coinBuffer >= 1) {
      const whole = Math.floor(this._coinBuffer);
      this._coinBuffer -= whole;
      this.store.addCoins(whole);
      this.round.coins += whole;
    }

    const power = clamp(damage / 220, 0.5, 3.2);
    const impulse =
      (weapon.knock || 1) * mult * (0.9 + Math.min(0.8, power * 0.18)) * (guarded ? 0.35 : 1);
    const injury = this.doll.hurt(damage, { x: hitX, y: hitY, part }, impulse, {
      heavy: Boolean(weapon.stun) && !guarded,
      dirX,
      dirY,
    });
    if (injury?.bloodBurst) this.effects.splatter(hitX, hitY, Math.min(9, 3 + Math.ceil(power * 2)));
    if (weapon.stun) this.doll.stun = Math.max(this.doll.stun, weapon.stun);

    const angle = Math.atan2(dirY, dirX);
    const colors = {
      kick: "#ffe08a",
      punch: "#ffd9a0",
      slap: "#ffc2d1",
      swing: "#ffd166",
      zap: "#a9e6ff",
      foam: "#d8f4ff",
      boom: "#ffb37a",
      sonic: "#88e7ff",
    };
    const color = colors[weapon.style] || "#ffd166";
    // debris sprays along the weapon's travel, not away from the body centre
    this.effects.impact(hitX, hitY, { power: guarded ? power * 0.5 : power, color, angle });
    if (guarded) {
      this.effects.word(hitX, hitY - 34, "BLOCKED", { color: "#cfd8ea", size: 14, life: 0.55 });
      this.effects.sparks(hitX, hitY, angle, power * 0.6, 5);
    }
    if (kind === "blade") this.effects.cut(hitX, hitY, angle, power);
    if (kind === "metal" || kind === "shock") this.effects.sparks(hitX, hitY, angle, power, kind === "shock" ? 8 : 12);
    if (kind === "blast") this.effects.smoke(hitX, hitY, 7);
    if (kind === "blunt" && power > 1.4) this.effects.dust(hitX, hitY, Math.round(3 + power * 2));

    // a real camera takes the hit: a small directional kick plus a punch-in on head shots
    const kick = clamp(damage / 340, 0.4, 4.5) * (this.reduceMotion ? 0.3 : 1);
    this.camKick.x += dirX * kick * 4.5;
    this.camKick.y += dirY * kick * 4.5;
    this.camZoom = Math.max(this.camZoom, part === "head" ? Math.min(0.018, damage / 45000) : 0);
    this.effects.damageNumber(hitX, hitY - 22, damage, { crit });
    if (crit) {
      this.effects.word(hitX, hitY - 58, "CRIT!", { color: "#ffd84d", size: 16, life: 0.8 });
    }
    if (weapon.style === "zap") this.effects.zap(hitX + 150, this.height * 0.2, hitX, hitY);
    if (weapon.style === "foam") this.effects.foam(hitX, hitY);
    if (weapon.style === "sonic") {
      this.effects.shockwave(hitX, hitY, colors.sonic);
      if (weapon.id === "bell") this.effects.word(hitX, hitY - 38, "DING!", { color: colors.sonic, size: 18, life: 0.7 });
    }
    if (weapon.style === "boom") {
      this.effects.shockwave(hitX, hitY, "#ffcf7a");
      this.effects.confetti(hitX, hitY, 16);
    }
    if (weapon.id === "saw") {
      this.effects.zap(hitX + 90, hitY - 40, hitX, hitY);
    }

    this.shake = Math.max(this.shake, clamp(damage / 80, 2, 11) * (this.reduceMotion ? 0.35 : 1));
    const stop = clamp(damage / 3200, 0.008, 0.03) * (part === "head" ? 1.2 : 1);
    this.hitStop = Math.max(this.hitStop, weapon.style === "boom" ? 0.06 : stop);

    // the same weapon sounds thicker on a torso hit and tighter on a skull
    const pitchByPart = part === "head" ? 1.1 : part.startsWith("leg") || part.startsWith("shin") ? 0.92 : 1;
    audio.sfx(weapon.sound, { volume: 0.95, pitch: (0.94 + Math.random() * 0.14) * pitchByPart });
    if (weapon.stun) audio.voice("special", { chance: 0.65 });
    else audio.voice("hit", { chance: part === "head" ? 0.55 : 0.32 });

    haptic(power > 1.8 ? "heavy" : power > 1 ? "medium" : "light");

    if (this.hp <= 0) this._beginKo();
    this.hudDirty = true;
  }

  _activateRage() {
    this.rage = 100;
    this.rageTime = 8;
    this.flash = 0.7;
    this.shake = Math.max(this.shake, 12);
    audio.sfx("rage", { volume: 1 });
    audio.voice("special", { chance: 1 });
    this.onMilestone({ type: "rage" });
    this.hudDirty = true;
  }

  _beginKo() {
    this.koActive = true;
    this.koDelay = this.difficulty.koDelay;
    this.round.kos += 1;
    this.doll.ko(2.35, this.lastHitDir);
    this.timeScale = 0.35;
    this.hitStop = 0.18;
    this.shake = Math.max(this.shake, 15);
    this.flash = 0.55;
    this.effects.confetti(this.doll.basePosition.x, this.doll.basePosition.y - 120 * this.doll.scale, 34);
    this.effects.shockwave(this.doll.basePosition.x, this.doll.basePosition.y, "#ffe6a8");
    this.effects.word(this.doll.basePosition.x, this.height * 0.3, "K.O.!", {
      color: "#ffd84d",
      size: 46,
      life: 1.4,
      vy: -40,
    });
    audio.sfx("ko", { volume: 1 });
    audio.voice("ko", { chance: 1 });
    haptic("success");

    const bonus = coinReward(0, 0, 120 + Math.min(400, this.roundNumber * 15));
    this.store.addCoins(bonus);
    this.round.coins += bonus;
    this.effects.coin(this.doll.basePosition.x, this.doll.basePosition.y - 40);

    this.onRoundEnd({
      round: this.roundNumber,
      damage: this.round.damage,
      combo: this.round.maxCombo,
      kos: 1,
      coins: this.round.coins,
      crits: this.round.crits,
      bestCombo: this.bestCombo,
    });
    this.round.damage = 0;
    this.round.coins = 0;
    this.round.maxCombo = 0;
    this.round.crits = 0;
  }

  _endKo() {
    this.koActive = false;
    this.doll.finishKnockout();
    this.roundNumber += 1;
    this.difficulty = roundDifficulty(this.roundNumber);
    this.maxHp = this._roundHp();
    this.round = this._freshRound();
    this.hp = this.maxHp;
    this.combo = 0;
    this.rage = Math.min(this.rage, 35);
    this.tauntTimer = 3;
    this.hudDirty = true;
    // announce the step up so the ramp is visible, not just felt
    this.effects.word(this.doll.basePosition.x, this.height * 0.34, `ROUND ${this.roundNumber}`, {
      color: "#ffe6a8",
      size: 26,
      life: 1.3,
      vy: -26,
    });
  }

  /* ── loop ────────────────────────────────────────────────────────────── */

  _frame(time) {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this._loop);
    if (this.paused) {
      this.lastTime = time;
      return;
    }
    const raw = (time - this.lastTime) / 1000;
    this.lastTime = time;
    const dt = clamp(raw, 0, 1 / 15);

    // Adaptive resolution: keep 3x sharpness on fast phones, step the backing
    // resolution down only when frames stay slow so hits and throws stay fluid.
    if (raw > 0 && raw < 0.25) this._frameAvg += (raw * 1000 - this._frameAvg) * 0.06;
    this._perfTimer += raw;
    if (this._perfTimer > 1.4) {
      this._perfTimer = 0;
      if (!document.hidden && this._frameAvg > 24 && this.renderScale > 0.55) {
        this.renderScale = Math.max(0.55, this.renderScale - 0.15);
        this.resize(true);
      }
    }

    let scale = this.timeScale;
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      scale = 0.06;
    }
    if (this.koActive) {
      scale = Math.min(scale, 0.55);
    }
    if (this.rageTime > 0) scale = Math.min(1.15, scale + 0.05);
    scale = clamp(scale, 0.04, 1.2);

    this._update(dt * scale, dt);
    this._render();
  }

  _update(dt, realDt) {
    const step = Math.min(dt, 1 / 30);

    for (const id of Object.keys(this.cooldowns)) {
      this.cooldowns[id] = Math.max(0, this.cooldowns[id] - realDt * 1000);
    }

    // replay the buffered tap as soon as the weapon is ready again
    if (this.queuedAttack) {
      const queued = this.queuedAttack;
      if (this.koActive || performance.now() - queued.time > 260) {
        this.queuedAttack = null;
      } else if (this.cooldownRemaining(queued.id) <= 0) {
        this.queuedAttack = null;
        this.attack(queued.id, queued.x, queued.y, { dragging: queued.dragging });
      }
    }

    if (this.comboTimer > 0) {
      this.comboTimer -= realDt;
      if (this.comboTimer <= 0 && this.combo > 0) {
        this.combo = 0;
        this.hudDirty = true;
      }
    }

    if (this.rageTime > 0) {
      this.rageTime = Math.max(0, this.rageTime - realDt);
      this.rage = (this.rageTime / 8) * 100;
      if (this.rageTime <= 0) {
        this.rage = 0;
        this.onMilestone({ type: "rageEnd" });
      }
      this.hudDirty = true;
    }

    if (this.koActive) {
      this.koDelay -= realDt;
      if (this.koDelay <= 0) this._endKo();
    }

    // idle taunts
    if (!this.koActive) {
      this.tauntTimer -= realDt;
      if (this.tauntTimer <= 0) {
        this.tauntTimer = 8 + Math.random() * 7;
        // university, not high school: he is a lecturer with tenure and a grudge
        const bank = {
          en: [
            "See me after the lecture.",
            "This is a university, not a playground!",
            "Your thesis is due Monday.",
            "Attendance is mandatory.",
            "I have tenure. You do not.",
          ],
          ar: [
            "راجعني بعد المحاضرة.",
            "هذه جامعة، ليست ملعباً!",
            "بحثك موعده يوم الاثنين.",
            "الحضور إلزامي.",
          ],
          de: [
            "Kommen Sie nach der Vorlesung zu mir.",
            "Das ist eine Universität, kein Spielplatz!",
            "Ihre Hausarbeit ist am Montag fällig.",
            "Anwesenheitspflicht!",
          ],
          es: [
            "Nos vemos después de la clase.",
            "¡Esto es una universidad, no un patio de recreo!",
            "Su tesis vence el lunes.",
            "La asistencia es obligatoria.",
          ],
        };
        const lang = (document.documentElement.lang || "en").slice(0, 2);
        const list = bank[lang] || bank.en;
        this.taunt = { text: list[(Math.random() * list.length) | 0], life: 2.4 };
        audio.voice("taunt", { chance: 0.8 });
      }
    }
    if (this.taunt) {
      this.taunt.life -= realDt;
      if (this.taunt.life <= 0) this.taunt = null;
    }

    this.camKick.x *= Math.pow(0.0009, realDt);
    this.camKick.y *= Math.pow(0.0009, realDt);
    this.camZoom *= Math.pow(0.03, realDt);

    this.doll.update(step);
    {
      const d = this.doll;
      const framed = d.ragdoll && !d.dragging;
      const tx = framed ? clamp(d.root.ox * 0.45, -52, 52) : 0;
      const tz = framed
        ? clamp((Math.abs(d.root.ox) / (this.width || 390)) * 0.35 + Math.abs(d.root.angle) * 0.06, 0, 0.1)
        : 0;
      const k = Math.min(1, realDt * 7);
      this.camFrame.x += (tx - this.camFrame.x) * k;
      this.camFrame.zoom += (tz - this.camFrame.zoom) * k;
    }
    this.attacker.update(realDt);
    this.effects.update(dt);
    this.background.update(realDt, this.pointer);

    this.shake *= Math.pow(0.0016, realDt);
    if (this.shake < 0.15) this.shake = 0;
    this.flash = Math.max(0, this.flash - realDt * 1.6);
    this.timeScale += (1 - this.timeScale) * Math.min(1, realDt * 3.2);

    this.hudTimer += realDt;
    if (this.hudDirty || this.hudTimer > 0.1) {
      this.hudTimer = 0;
      this.hudDirty = false;
      this._emitHud();
    }
  }

  _emitHud() {
    this.onHud({
      hp: this.hp,
      maxHp: this.maxHp,
      combo: this.combo,
      comboMultiplier: 1 + Math.min(0.8, this.combo * 0.008),
      rage: this.rage,
      rageActive: this.rageTime > 0,
      round: this.roundNumber,
      weapon: this.weaponId,
      coins: this.store.state.coins,
      ko: this.koActive,
      cooldowns: Object.fromEntries(
        Object.keys(this.cooldowns).map((id) => [id, this.cooldownRatio(id)])
      ),
    });
  }

  /* ── render ──────────────────────────────────────────────────────────── */

  _render() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const shakeX = this.shake > 0.1 ? (Math.random() - 0.5) * this.shake : 0;
    const shakeY = this.shake > 0.1 ? (Math.random() - 0.5) * this.shake : 0;

    ctx.save();
    ctx.translate(shakeX, shakeY);
    this.background.draw(ctx);
    ctx.restore();

    ctx.save();
    ctx.translate(shakeX, shakeY);
    // follow a thrown body and pull back a little so nothing flies off-screen
    if (this.camFrame.zoom > 0.0005 || Math.abs(this.camFrame.x) > 0.1) {
      const frameZoom = 1 - this.camFrame.zoom;
      ctx.translate(w / 2, h * 0.52);
      ctx.scale(frameZoom, frameZoom);
      ctx.translate(-w / 2 - this.camFrame.x, -h * 0.52);
    }
    // impact zoom stays tiny so the stage never feels seasick
    if (this.camZoom > 0.0005) {
      const zoom = 1 + this.camZoom;
      ctx.translate(w / 2, h * 0.52);
      ctx.scale(zoom, zoom);
      ctx.translate(-w / 2, -h * 0.52);
    }
    ctx.translate(this.camKick.x, this.camKick.y);

    this.doll.draw(ctx);
    this.attacker.draw(ctx, { unit: this.unit });
    this.effects.draw(ctx);
    this._drawTaunt(ctx);
    ctx.restore();

    if (this.rageTime > 0) {
      const pulse = 0.1 + Math.sin(performance.now() / 160) * 0.03;
      ctx.save();
      ctx.globalCompositeOperation = "overlay";
      const grad = ctx.createRadialGradient(w / 2, h * 0.6, 20, w / 2, h * 0.6, Math.max(w, h) * 0.8);
      grad.addColorStop(0, `rgba(255,120,40,${pulse})`);
      grad.addColorStop(1, `rgba(255,60,0,${pulse * 1.8})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    if (this.flash > 0.01) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.5, this.flash);
      ctx.fillStyle = "#fff4d6";
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    if (this.koActive) {
      // desaturate + vignette while he's down
      ctx.save();
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = "#0a0b14";
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  _drawTaunt(ctx) {
    if (!this.taunt || !this.doll.world) return;
    const head = this.doll.world.head;
    const x = clamp(head.wx, 90, this.width - 90);
    const y = head.wy - this.doll.B.headR * this.doll.scale * 1.9;
    const text = this.taunt.text;
    ctx.save();
    ctx.font = `800 13px system-ui, -apple-system, "Segoe UI", sans-serif`;
    const metrics = ctx.measureText(text);
    const w = Math.min(this.width - 24, metrics.width + 30);
    const h = 38;
    const alpha = Math.min(1, this.taunt.life * 2);
    ctx.globalAlpha = alpha;
    ctx.translate(x, y - h);
    ctx.rotate(-0.02);
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = "rgba(250,250,255,0.97)";
    roundRectPath(ctx, -w / 2, 0, w, h, 15);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.beginPath();
    ctx.moveTo(14, h - 1);
    ctx.lineTo(34, h + 12);
    ctx.lineTo(44, h - 1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#20263b";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 0, h / 2 + 1, w - 20);
    ctx.restore();
  }
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}
