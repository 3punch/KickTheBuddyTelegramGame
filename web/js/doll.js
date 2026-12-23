/* The Professor — a hand-drawn, spring-driven 2D ragdoll.
 *
 * No sprite sheets: every limb is a capsule with its own spring, so hits feel
 * physical and the face can be swapped for any photo at runtime.
 */

const TAU = Math.PI * 2;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/* Mass and flinch behaviour per body part: light limbs flail, the torso absorbs. */
const PART_PHYSICS = {
  head: { mass: 0.78, gain: 1.45, arm: 1.35 },
  torso: { mass: 1.15, gain: 1, arm: 1 },
  hips: { mass: 1.35, gain: 0.72, arm: 0.55 },
  armL: { mass: 0.4, gain: 1.45, arm: 0.9 },
  foreL: { mass: 0.28, gain: 1.7, arm: 0.9 },
  armR: { mass: 0.4, gain: 1.45, arm: 0.9 },
  foreR: { mass: 0.28, gain: 1.7, arm: 0.9 },
  legL: { mass: 0.85, gain: 0.95, arm: 0.5 },
  shinL: { mass: 0.6, gain: 0.85, arm: 0.4 },
  legR: { mass: 0.85, gain: 0.95, arm: 0.5 },
  shinR: { mass: 0.6, gain: 0.85, arm: 0.4 },
};

const COLORS = {
  skin: "#f7c9a3",
  skinShade: "#e2a97e",
  skinLine: "#8c5a3a",
  coat: "#f6f9ff",
  coatShade: "#d3dcec",
  shirt: "#a8caf5",
  tie: "#e0524a",
  trouser: "#39415f",
  trouserShade: "#2b3249",
  shoe: "#4b3327",
  hair: "#e6e9f2",
  hairShade: "#c3c9d9",
  ink: "#2a1c15",
  glass: "#2f3a52",
  lens: "rgba(150, 205, 255, 0.28)",
  blush: "rgba(255, 120, 110, 0.32)",
};

export class Doll {
  constructor(options = {}) {
    this.basePosition = { x: 0, y: 0 };
    this.root = { x: 0, y: 0, ox: 0, oy: 0, vx: 0, vy: 0, angle: 0, vAngle: 0 };
    this.scale = 1;
    this.time = 0;
    this.pointer = { x: 0, y: 0 };
    this.lookAt = { x: 0, y: 0 };
    this.blink = 0;
    this.nextBlink = 2 + Math.random() * 3;

    this.expression = "idle";
    this.expressionTimer = 0;
    this.stun = 0;
    this.ragdoll = false;
    this.knockedOut = false;
    this.reviveTimer = 0;
    this.squash = { x: 1, y: 1, vx: 0, vy: 0 };
    this.bandaids = [];
    this.injuries = [];
    this.dragging = false;
    this.dragTarget = null;
    this.dragAnchor = null;
    this.dragState = null;
    this.dragVel = { x: 0, y: 0 };
    this._dragPrev = null;
    this.faceImage = null;
    this.faceMeta = null;
    this.dollImage = null;
    this.dollMeta = null;
    this.hitFlash = 0;
    // Physical state that sells the weight of a hit: off-balance meter,
    // spectacles knocked out of place, and held breath after a gut shot.
    this.stagger = 0;
    this.breathHold = 0;
    this.glasses = { x: 0, y: 0, rot: 0, vx: 0, vy: 0, vrot: 0 };
    this.onImpact = options.onImpact || (() => {});
    this.groundY = 0;
    this._buildSkeleton();
  }

  _buildSkeleton() {
    const B = {
      headR: 39,
      torso: 74,
      neck: 10,
      shoulderX: 31,
      shoulderDrop: 14,
      hipX: 19,
      upperArm: 40,
      foreArm: 37,
      hand: 11,
      thigh: 52,
      shin: 50,
      foot: 26,
      limbW: 20,
    };
    this.B = B;

    const node = (name, parent, px, py, rest, opts = {}) => ({
      name,
      parent,
      px,
      py,
      angle: rest,
      rest,
      vel: 0,
      k: opts.k ?? 180,
      d: opts.d ?? 16,
      min: opts.min ?? -1.4,
      max: opts.max ?? 1.4,
      len: opts.len ?? 0,
      w: opts.w ?? B.limbW,
      wx: 0,
      wy: 0,
      wa: 0,
    });

    this.nodes = {
      torso: node("torso", null, 0, 0, 0, {
        k: 150,
        d: 14,
        min: -0.7,
        max: 0.7,
        len: B.torso,
      }),
      head: node("head", "torso", 0, -B.torso, 0, { k: 130, d: 12, min: -0.75, max: 0.75 }),
      armL: node("armL", "torso", -B.shoulderX, -B.torso + B.shoulderDrop, 0.16, {
        len: B.upperArm,
        w: B.limbW + 2,
        min: -1.9,
        max: 1.1,
      }),
      foreL: node("foreL", "armL", 0, B.upperArm, 0.12, {
        len: B.foreArm,
        w: B.limbW,
        min: -1.9,
        max: 0.6,
      }),
      armR: node("armR", "torso", B.shoulderX, -B.torso + B.shoulderDrop, -0.16, {
        len: B.upperArm,
        w: B.limbW + 2,
        min: -1.1,
        max: 1.9,
      }),
      foreR: node("foreR", "armR", 0, B.upperArm, -0.12, {
        len: B.foreArm,
        w: B.limbW,
        min: -0.6,
        max: 1.9,
      }),
      legL: node("legL", null, -B.hipX, 0, 0.055, {
        len: B.thigh,
        w: B.limbW + 6,
        k: 210,
        d: 18,
        min: -0.9,
        max: 0.9,
      }),
      shinL: node("shinL", "legL", 0, B.thigh, 0.02, {
        len: B.shin,
        w: B.limbW + 3,
        k: 230,
        d: 20,
        min: -0.5,
        max: 1.1,
      }),
      legR: node("legR", null, B.hipX, 0, -0.055, {
        len: B.thigh,
        w: B.limbW + 6,
        k: 210,
        d: 18,
        min: -0.9,
        max: 0.9,
      }),
      shinR: node("shinR", "legR", 0, B.thigh, -0.02, {
        len: B.shin,
        w: B.limbW + 3,
        k: 230,
        d: 20,
        min: -1.1,
        max: 0.5,
      }),
    };
    this.order = ["torso", "head", "armL", "foreL", "armR", "foreR", "legL", "shinL", "legR", "shinR"];
    for (const key of this.order) this.nodes[key].base = { ...this.nodes[key] };
  }

  /* ── layout ──────────────────────────────────────────────────────────── */

  resize(width, height) {
    this.canvasWidth = width;
    this.canvasHeight = height;
    const targetHeight = clamp(height * 0.55, 250, 600);
    const natural = this.B.headR * 2 + this.B.torso + this.B.thigh + this.B.shin;
    this.scale = targetHeight / natural;
    this.basePosition.x = width / 2;
    this.basePosition.y = height * 0.475;
    // Feet level: hips + thigh + shin + a sliver of shoe, so both the drawn
    // body and a cut-out photo stand on the classroom floor line.
    this.groundY =
      this.basePosition.y + (this.B.thigh + this.B.shin + this.B.foot * 0.35) * this.scale;
    this._updateWorld();
  }

  reset() {
    const r = this.root;
    r.ox = 0;
    r.oy = 0;
    r.vx = 0;
    r.vy = 0;
    r.angle = 0;
    r.vAngle = 0;
    this.ragdoll = false;
    this.knockedOut = false;
    this.reviveTimer = 0;
    this.dragging = false;
    this.dragTarget = null;
    this.dragAnchor = null;
    this.dragState = null;
    this.dragVel = { x: 0, y: 0 };
    this._dragPrev = null;
    this.expression = "idle";
    this.expressionTimer = 0;
    this.stun = 0;
    this.bandaids = [];
    this.injuries = [];
    this.squash = { x: 1, y: 1, vx: 0, vy: 0 };
    this.stagger = 0;
    this.breathHold = 0;
    this.glasses = { x: 0, y: 0, rot: 0, vx: 0, vy: 0, vrot: 0 };
    for (const key of this.order) {
      const n = this.nodes[key];
      n.angle = n.base.angle;
      n.vel = 0;
    }
  }

  setFace(image, meta) {
    this.faceImage = image || null;
    this.faceMeta = meta || null;
  }

  setDollImage(image, meta) {
    this.dollImage = image || null;
    this.dollMeta = meta || null;
    this._updateWorld();
  }

  setPointer(x, y) {
    this.pointer.x = x;
    this.pointer.y = y;
    const head = this.world?.head;
    if (head) {
      const dx = x - head.wx;
      const dy = y - head.wy;
      const len = Math.hypot(dx, dy) || 1;
      this.lookAt.x = clamp(dx / len, -1, 1);
      this.lookAt.y = clamp(dy / len, -1, 1);
    }
  }

  /** Grab the body at its current angle. The hit point stays under the finger. */
  beginDrag(x, y) {
    this._updateWorld();
    const transform = this.dollImage ? this._imageTransform() : null;
    const pivot = transform
      ? { x: transform.pivotX, y: transform.pivotY }
      : { x: this.basePosition.x + this.root.ox, y: this.basePosition.y + this.root.oy };
    const angle = transform ? transform.angle : this.root.angle;
    const dx = x - pivot.x;
    const dy = y - pivot.y;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    this.dragAnchor = { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
    this.dragTarget = { x, y };
    this.dragState = {
      root: { ...this.root },
      ragdoll: this.ragdoll,
      knockedOut: this.knockedOut,
      reviveTimer: this.reviveTimer,
      expression: this.expression,
      expressionTimer: this.expressionTimer,
    };
    this.dragging = true;
    this.dragVel.x = 0;
    this.dragVel.y = 0;
    this._dragPrev = null;
    return true;
  }

  /** Move a grabbed doll without losing the point held by the player. */
  dragTo(x, y) {
    if (!this.dragging || !this.dragAnchor) return false;
    this.dragTarget = { x, y };
    this.ragdoll = true;
    if (!this.knockedOut) {
      this.reviveTimer = Math.max(this.reviveTimer, 1.4);
      this.expression = "dizzy";
      this.expressionTimer = Math.max(this.expressionTimer, 0.6);
    }

    const transform = this.dollImage ? this._imageTransform() : null;
    const angle = transform ? transform.angle : this.root.angle;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const anchorX = this.dragAnchor.x * cos - this.dragAnchor.y * sin;
    const anchorY = this.dragAnchor.x * sin + this.dragAnchor.y * cos;
    let pivotX = x - anchorX;
    let pivotY = y - anchorY;
    const margin = 18;
    pivotX = clamp(pivotX, margin, (this.canvasWidth || 430) - margin);
    pivotY = clamp(pivotY, margin, (this.canvasHeight || 780) - margin);

    const now = performance.now();
    if (this._dragPrev) {
      const dt = Math.max(0.008, (now - this._dragPrev.t) / 1000);
      const nvx = clamp((pivotX - this._dragPrev.x) / dt, -1800, 1800);
      const nvy = clamp((pivotY - this._dragPrev.y) / dt, -1800, 1800);
      this.dragVel.x += (nvx - this.dragVel.x) * 0.55;
      this.dragVel.y += (nvy - this.dragVel.y) * 0.55;
    }
    this._dragPrev = { x: pivotX, y: pivotY, t: now };

    if (transform) {
      this.root.ox = (pivotX - this.basePosition.x) / 1.15;
      this.root.oy = pivotY - this.groundY + transform.rect.h * 0.14;
    } else {
      this.root.ox = pivotX - this.basePosition.x;
      this.root.oy = pivotY - this.basePosition.y;
    }
    this.root.vx = 0;
    this.root.vy = 0;
    this.root.vAngle = 0;
    this._updateWorld();
    return true;
  }

  /** Undo a press that turned out to be a tap rather than a drag. */
  cancelDrag() {
    if (!this.dragging) return false;
    const state = this.dragState;
    if (state) {
      Object.assign(this.root, state.root);
      this.ragdoll = state.ragdoll;
      this.knockedOut = state.knockedOut;
      this.reviveTimer = state.reviveTimer;
      this.expression = state.expression;
      this.expressionTimer = state.expressionTimer;
    }
    this.dragging = false;
    this.dragTarget = null;
    this.dragAnchor = null;
    this.dragState = null;
    this._dragPrev = null;
    this._updateWorld();
    return true;
  }

  /** Release a drag with the pointer's measured velocity. */
  fling(vx = 0, vy = 0) {
    if (!this.dragging) return false;
    const state = this.dragState;
    const anchor = this.dragAnchor || { x: 0, y: -40 * this.scale };
    this.dragging = false;
    this.dragTarget = null;
    this.dragAnchor = null;
    this.dragState = null;
    this._dragPrev = null;
    this.dragVel.x = 0;
    this.dragVel.y = 0;
    this.ragdoll = true;
    this.knockedOut = Boolean(state?.knockedOut || this.knockedOut);
    this.expression = this.knockedOut ? "ko" : "dizzy";
    this.expressionTimer = this.knockedOut ? 999 : 1.2;
    this.root.vx = clamp(vx, -1800, 1800);
    this.root.vy = clamp(vy, -1800, 1800);
    // Torque from where the body was grabbed: dragging a foot flips it fast,
    // grabbing the chest throws it in a steady arc.
    const cross = anchor.x * vy - anchor.y * vx;
    const spin = clamp(cross / 70000, -4, 4);
    this.root.vAngle = clamp(this.root.vx * 0.0022 + spin + (Math.random() - 0.5) * 0.9, -8.5, 8.5);
    if (!this.knockedOut) this.reviveTimer = Math.max(1.3, Math.min(2.3, 1.25 + Math.hypot(vx, vy) / 1400));
    this._updateWorld();
    return true;
  }

  /* ── simulation ──────────────────────────────────────────────────────── */

  update(dt) {
    const frame = Math.min(dt, 1 / 15);
    const steps = Math.max(1, Math.ceil(frame / (1 / 60)));
    const h = frame / steps;
    for (let i = 0; i < steps; i += 1) this._step(h);
  }

  _step(step) {
    this.time += step;

    // blink loop
    this.nextBlink -= step;
    if (this.nextBlink <= 0) {
      this.blink = 0.14;
      this.nextBlink = 2.2 + Math.random() * 3.4;
    }
    this.blink = Math.max(0, this.blink - step);
    if (this.expressionTimer > 0) {
      this.expressionTimer -= step;
      if (this.expressionTimer <= 0 && this.expression !== "ko") this.expression = "idle";
    }
    this.stun = Math.max(0, this.stun - step);
    this.hitFlash = Math.max(0, this.hitFlash - step * 3.4);
    this.stagger = Math.max(0, this.stagger - step * 1.6);
    this.breathHold = Math.max(0, this.breathHold - step);
    for (const injury of this.injuries) injury.age += step;

    // spectacles are a separate little spring: they slide, tilt, then settle
    const g = this.glasses;
    g.vx += (-g.x * 120 - g.vx * 14) * step;
    g.vy += (-g.y * 120 - g.vy * 14) * step;
    g.vrot += (-g.rot * 90 - g.vrot * 10) * step;
    g.x = clamp(g.x + g.vx * step, -0.18, 0.18);
    g.y = clamp(g.y + g.vy * step, -0.1, 0.18);
    g.rot = clamp(g.rot + g.vrot * step, -0.35, 0.35);

    // squash & stretch spring
    const sq = this.squash;
    sq.vx += (1 - sq.x) * 190 * step;
    sq.vy += (1 - sq.y) * 190 * step;
    sq.vx *= 1 - Math.min(1, 10 * step);
    sq.vy *= 1 - Math.min(1, 10 * step);
    sq.x = clamp(sq.x + sq.vx * step, 0.72, 1.34);
    sq.y = clamp(sq.y + sq.vy * step, 0.72, 1.34);

    const r = this.root;
    if (this.dragging) {
      // Pointer events place the pivot directly; stop springs while held.
      r.vx = 0;
      r.vy = 0;
      r.vAngle = 0;
    } else if (this.ragdoll) {
      r.vy += 2900 * step;
      r.oy += r.vy * step;
      r.ox += r.vx * step;
      r.vx *= 1 - Math.min(1, 0.85 * step);
      r.angle += r.vAngle * step;
      r.vAngle *= 1 - Math.min(1, 0.75 * step);
      const cutout = Boolean(this.dollImage);
      const groundLimit = cutout
        ? 14 * this.scale
        : this.groundY - this.basePosition.y - this.B.torso * this.scale * 0.1;
      if (r.oy > groundLimit) {
        const impactSpeed = Math.abs(r.vy);
        r.oy = groundLimit;
        if (impactSpeed > 110) {
          r.vy = -impactSpeed * 0.42;
          this.onImpact("ground", this.basePosition.x + r.ox, this.groundY, impactSpeed);
        } else {
          r.vy = 0;
        }
        r.vx *= 1 - Math.min(1, 7 * step);
        r.vAngle *= 1 - Math.min(1, 5 * step);
        if (Math.abs(r.vx) < 520) {
          const rest = cutout ? 0.95 : 1.48;
          const target = r.angle > 0 ? rest : -rest;
          r.angle = lerp(r.angle, target, Math.min(1, 5 * step));
        }
      }

      // Bounce off the stage edges rather than clamping the doll near center.
      const width = this.canvasWidth || 430;
      const xFactor = cutout ? 1.15 : 1;
      const imageWidth = cutout ? this.imageRect()?.w || 180 : 110 * this.scale;
      const margin = Math.min(
        width * (cutout ? 0.24 : 0.34),
        Math.max(24, imageWidth * (cutout ? 0.28 : 0.36))
      );
      const worldX = this.basePosition.x + r.ox * xFactor;
      if (worldX < margin) {
        r.ox = (margin - this.basePosition.x) / xFactor;
        if (r.vx < 0) {
          r.vx = -r.vx * 0.55;
          r.vAngle *= -0.8;
        }
      } else if (worldX > width - margin) {
        r.ox = (width - margin - this.basePosition.x) / xFactor;
        if (r.vx > 0) {
          r.vx = -r.vx * 0.55;
          r.vAngle *= -0.8;
        }
      }

      const bodyHeight = cutout ? this.imageRect()?.h || 300 : this.B.headR * 3 * this.scale;
      const topLimit = cutout ? bodyHeight * 0.68 : this.B.headR * 2.8 * this.scale;
      const worldY = cutout ? this.groundY + r.oy : this.basePosition.y + r.oy;
      if (worldY < topLimit) {
        r.oy = topLimit - (cutout ? this.groundY : this.basePosition.y);
        if (r.vy < 0) r.vy = -r.vy * 0.45;
      }
      if (cutout) {
        // Allow real flips in the air; the body spins around its middle.
        const limit = 2.1;
        if (r.angle > limit) {
          r.angle = limit;
          r.vAngle *= -0.35;
        } else if (r.angle < -limit) {
          r.angle = -limit;
          r.vAngle *= -0.35;
        }
      } else {
        const limit = 2.7;
        if (r.angle > limit) {
          r.angle = limit;
          r.vAngle *= -0.35;
        } else if (r.angle < -limit) {
          r.angle = -limit;
          r.vAngle *= -0.35;
        }
      }
    } else {
      // Light hits settle back to the standing spot; thrown dolls use ragdoll gravity.
      r.vx += (-r.ox * 260 - r.vx * 17) * step;
      r.vy += (-r.oy * 260 - r.vy * 17) * step;
      r.ox += r.vx * step;
      r.oy += r.vy * step;
      r.vAngle += (-r.angle * 240 - r.vAngle * 15) * step;
      r.angle += r.vAngle * step;
      r.ox = clamp(r.ox, -125 * this.scale, 125 * this.scale);
      r.oy = clamp(r.oy, -85 * this.scale, 125 * this.scale);
    }

    // limb springs
    for (const key of this.order) {
      const n = this.nodes[key];
      if (this.ragdoll) {
        const fall = key === "head" ? 0.45 : key.startsWith("fore") || key.startsWith("shin") ? 0.8 : 1;
        const lag = clamp(
          (r.vx * 0.0052 - r.vAngle * 1.1) * fall + (this.dragging ? this.dragVel.x * 0.003 : 0),
          -14,
          14
        );
        n.vel += (lag - n.vel * 2.1 + Math.sin(this.time * 6 + n.px * 0.2) * 2.4) * step;
      } else {
        const breathe = Math.sin(this.time * 1.9) * 0.012;
        const extra = key.startsWith("arm") ? breathe * 2 : breathe;
        const target = n.rest + extra + (key === "head" ? Math.sin(this.time * 0.8) * 0.03 : 0);
        const accel = -n.k * (n.angle - target) - n.d * n.vel;
        n.vel += accel * step;
      }
      n.angle += n.vel * step;
      if (this.stun > 0) n.angle += Math.sin(this.time * 22 + n.px) * 0.006;
      if (n.angle < n.min) {
        n.angle = n.min;
        n.vel *= this.ragdoll ? -0.42 : -0.3;
      } else if (n.angle > n.max) {
        n.angle = n.max;
        n.vel *= this.ragdoll ? -0.42 : -0.3;
      }
    }

    // Recovery waits for the body to land; long throws never stand up mid-air.
    if (this.ragdoll && this.reviveTimer > 0 && !this.dragging) {
      this.reviveTimer -= step;
      const groundLimit = this.dollImage
        ? 14 * this.scale
        : this.groundY - this.basePosition.y - this.B.torso * this.scale * 0.1;
      const landed = this.root.oy >= groundLimit - 10 && Math.abs(this.root.vy) < 230;
      if (this.reviveTimer <= 0 && landed) this._standUp();
      else if (this.reviveTimer <= 0) this.reviveTimer = 0.12;
    }
    this._updateWorld();
  }

  _updateWorld() {
    const s = this.scale;
    const r = this.root;
    const rootX = this.basePosition.x + r.ox;
    const rootY = this.basePosition.y + r.oy;
    const world = {
      root: { wx: rootX, wy: rootY, wa: r.angle, len: 0, w: 0 },
    };
    for (const key of this.order) {
      const n = this.nodes[key];
      const parent = n.parent ? world[n.parent] : world.root;
      const cos = Math.cos(parent.wa);
      const sin = Math.sin(parent.wa);
      const px = n.px * s;
      const py = n.py * s;
      n.wx = parent.wx + px * cos - py * sin;
      n.wy = parent.wy + px * sin + py * cos;
      n.wa = parent.wa + n.angle;
      n.lenPx = n.len * s;
      world[key] = n;
    }
    this.world = world;
    this.shapes = this.dollImage ? this._imageShapes() || this._buildShapes() : this._buildShapes();
  }

  _buildShapes() {
    const w = this.world;
    const s = this.scale;
    const shapes = [];
    const along = (node, fractions, radius, part) => {
      for (const f of fractions) {
        shapes.push({
          x: node.wx - Math.sin(node.wa) * node.lenPx * f,
          y: node.wy + Math.cos(node.wa) * node.lenPx * f,
          r: radius * s,
          part,
        });
      }
    };
    const headCenter = this._localToWorld(w.head, 0, -this.B.headR * 0.95);
    shapes.push({ x: headCenter.x, y: headCenter.y, r: this.B.headR * 1.02 * s, part: "head" });
    along(w.torso, [0.2, 0.55, 0.9], this.B.torso * 0.27, "torso");
    shapes.push({ x: w.root.wx, y: w.root.wy, r: 26 * s, part: "hips" });
    along(w.armL, [0.3, 0.7, 1], 13 * s, "armL");
    along(w.foreL, [0.45, 0.95], 14 * s, "foreL");
    along(w.armR, [0.3, 0.7, 1], 13 * s, "armR");
    along(w.foreR, [0.45, 0.95], 14 * s, "foreR");
    along(w.legL, [0.35, 0.8], 17 * s, "legL");
    along(w.shinL, [0.4, 0.95], 15 * s, "shinL");
    along(w.legR, [0.35, 0.8], 17 * s, "legR");
    along(w.shinR, [0.4, 0.95], 15 * s, "shinR");
    return shapes;
  }

  _localToWorld(node, lx, ly) {
    const s = this.scale;
    const cos = Math.cos(node.wa);
    const sin = Math.sin(node.wa);
    return {
      x: node.wx + lx * s * cos - ly * s * sin,
      y: node.wy + lx * s * sin + ly * s * cos,
    };
  }

  /** Nearest body part to a point. `tolerance` lets near-misses count. */
  hitTest(x, y, tolerance = 24) {
    let best = null;
    let bestDist = Infinity;
    for (const shape of this.shapes || []) {
      const d = Math.hypot(x - shape.x, y - shape.y) - shape.r;
      if (d < tolerance && d < bestDist) {
        bestDist = d;
        best = shape;
      }
    }
    return best;
  }

  /* ── reactions ───────────────────────────────────────────────────────── */

  /**
   * Apply a hit.
   *
   * `dirX`/`dirY` is the direction the striking weapon is travelling at the
   * instant of contact, so a downward hammer flattens him while a bat coming
   * from the right drives him right. When omitted it falls back to the old
   * "away from the touched side" rule.
   */
  hurt(amount, point, impulse = 1, { heavy = false, dirX = null, dirY = 0 } = {}) {
    if (this.knockedOut) return null;
    const shape = point?.part ? point : this.hitTest(point?.x ?? 0, point?.y ?? 0, 40);
    const part = shape?.part || "torso";
    const node = this.nodes[part] || this.nodes.torso;
    const bodyX = this.dollImage ? this.basePosition.x + this.root.ox * 1.15 : this.basePosition.x + this.root.ox;
    let dx = Number.isFinite(dirX) ? dirX : (point?.x ?? this.basePosition.x) < bodyX ? 1 : -1;
    let dy = Number.isFinite(dirY) ? dirY : 0;
    const mag = Math.hypot(dx, dy) || 1;
    dx /= mag;
    dy /= mag;

    const phys = PART_PHYSICS[part] || PART_PHYSICS.torso;
    const force = clamp(impulse, 0, 8) * phys.gain;

    // torque on the struck limb: light parts fly, heavy parts absorb
    node.vel += dx * force * 5.6 + (Math.random() - 0.5) * 1.6;

    if (part === "head") {
      this.nodes.torso.vel -= dx * force * 0.3;
      this.nodes.armL.vel -= dx * force * 0.95;
      this.nodes.armR.vel -= dx * force * 0.95;
      this.nodes.foreL.vel -= dx * force * 0.65;
      this.nodes.foreR.vel -= dx * force * 0.65;
      if (impulse > 0.5) {
        this.glasses.vx += dx * 2.6 * Math.min(1.6, impulse);
        this.glasses.vrot += dx * 2.9 * Math.min(1.6, impulse);
        this.glasses.vy += 0.9 * Math.min(1.4, impulse);
      }
      this.stun = Math.max(this.stun, 0.12 + (heavy ? 0.45 : 0));
    } else if (part === "torso" || part === "hips") {
      // whiplash: the head and arms lag behind the chest
      this.nodes.head.vel -= dx * force * 1.05;
      this.nodes.armL.vel -= dx * force * 1.25;
      this.nodes.armR.vel -= dx * force * 1.25;
      this.nodes.foreL.vel -= dx * force * 0.7;
      this.nodes.foreR.vel -= dx * force * 0.7;
      this.nodes.legL.vel -= dx * force * 0.4;
      this.nodes.legR.vel -= dx * force * 0.4;
      this.breathHold = 0.6;
    } else {
      // a limb passes the blow on to the joint above it
      const joint = {
        armL: "torso", foreL: "armL", armR: "torso", foreR: "armR",
        legL: "torso", shinL: "legL", legR: "torso", shinR: "legR",
      }[part];
      if (joint) this.nodes[joint].vel -= dx * force * 0.55;
      const mirror = { armL: "armR", foreL: "foreR", armR: "armL", foreR: "foreL" }[part];
      if (mirror) this.nodes[mirror].vel -= dx * force * 0.9;
      if (part.startsWith("leg")) {
        // knees buckle under a low hit
        this.nodes[part.replace("leg", "shin")].vel += dx * force * 1.5;
      } else if (part.startsWith("shin")) {
        this.nodes[part.replace("shin", "leg")].vel -= dx * force * 1.2;
      }
    }

    // a blow from above compresses the whole body instead of shoving it
    if (dy > 0.4) {
      this.nodes.legL.vel -= dy * force * 0.8;
      this.nodes.legR.vel -= dy * force * 0.8;
      this.nodes.shinL.vel += dy * force * 1.1;
      this.nodes.shinR.vel += dy * force * 1.1;
    }

    this.expression = heavy ? "dizzy" : part === "head" || this.breathHold > 0 ? "hurt" : Math.random() < 0.4 ? "hurt" : "annoyed";
    this.expressionTimer = heavy ? 1.1 : part === "head" ? 0.6 : 0.45;
    this.hitFlash = 1;

    const r = this.root;
    // only the mass actually behind the blow moves the whole body; a slapped
    // forearm mostly spins the arm instead of launching the Professor
    const transfer = phys.mass;
    // a solid hit knocks him off his feet into a short ragdoll tumble;
    // light taps only shove the standing body
    const loose = this.ragdoll || heavy || impulse >= 1.05 || (part === "head" && impulse >= 0.8);
    const push = loose ? 255 : 160;
    const lift = loose ? 235 : 70;
    r.vx += dx * impulse * push * transfer;
    // downward blows drive him into the floor instead of popping him upward
    const pop = dy > 0.35 ? 0.15 : 1;
    r.vy += dy * impulse * (loose ? 240 : 130) * transfer - impulse * lift * transfer * pop;
    const spinArm = part === "head" ? phys.arm * 1.45 : phys.arm;
    r.vAngle += (dx + dy * 0.25) * impulse * 2.1 * spinArm * transfer;

    this.squash.vx += dx * 2.4 * Math.min(1.8, impulse);
    this.squash.vy -= (2.2 + Math.max(0, dy) * 2.6) * Math.min(1.8, impulse);

    if (loose && !this.knockedOut) {
      if (!this.ragdoll) {
        this.ragdoll = true;
        this.dragState = null;
        this.expression = "dizzy";
        this.expressionTimer = Math.max(this.expressionTimer, 0.7);
      }
      this.stun = Math.max(this.stun, 0.2);
      const air = Math.min(1.15, 0.55 + impulse * 0.26);
      this.reviveTimer = Math.max(this.reviveTimer || 0, air);
    }

    // enough accumulated force in a short window makes him take a step back
    this.stagger = Math.min(6, this.stagger + force * (part === "head" ? 1.15 : 0.9));
    if (!loose && !this.dragging && this.stagger > 2.4) {
      r.ox = clamp(r.ox + dx * 30 * this.scale, -125 * this.scale, 125 * this.scale);
      this.stagger = 0.9;
      this.stun = Math.max(this.stun, 0.22);
      this.nodes.legL.vel += dx * 1.8;
      this.nodes.legR.vel += dx * 1.8;
      this.onImpact("stumble", this.basePosition.x + r.ox, this.groundY, 130);
    }

    const injury = this._addInjury(amount, point || {}, part, { heavy });

    if (this.dollImage) {
      // a cut-out body has no physics limbs, so the whole image carries the blow
      r.vx *= 1.05;
      r.vy *= 1.1;
      r.vAngle *= 1.2;
      this.squash.vx += (Math.random() < 0.5 ? -1 : 1) * 2.2;
      this.squash.vy -= 1.6;
    }

    if (heavy) this.stun = Math.max(this.stun, 0.5);
    return injury;
  }

  _addInjury(amount, point, part, { heavy = false } = {}) {
    const strength = clamp(Number(amount) / 520, 0.25, 1);
    let injury;
    if (this.dollImage) {
      const rect = this.imageRect();
      const local = this._imageLocalPoint(point.x ?? rect.footX, point.y ?? rect.footY, rect);
      let u = (local.x - rect.x) / rect.w;
      let v = (local.y - rect.y) / rect.h;
      if (!Number.isFinite(u) || !Number.isFinite(v) || u < 0.02 || u > 0.98 || v < 0.02 || v > 0.98) {
        const fallback = {
          head: [0.5, 0.2], torso: [0.5, 0.5], hips: [0.5, 0.68],
          armL: [0.16, 0.5], foreL: [0.1, 0.6], armR: [0.84, 0.5], foreR: [0.9, 0.6],
          legL: [0.38, 0.8], shinL: [0.37, 0.93], legR: [0.62, 0.8], shinR: [0.63, 0.93],
        }[part] || [0.5, 0.5];
        [u, v] = fallback;
      }
      u = clamp(u, 0.04, 0.96);
      v = clamp(v, 0.04, 0.96);
      injury = this.injuries.find((item) => item.space === "image" && item.part === part &&
        Math.hypot(item.u - u, item.v - v) < 0.085);
      if (!injury) {
        injury = { space: "image", part, u, v, rot: (Math.random() - 0.5) * 1.1, hits: 0, age: 0 };
        this.injuries.push(injury);
      }
    } else {
      const map = {
        head: { nodeKey: "head", face: true }, torso: { nodeKey: "torso" }, hips: { nodeKey: "torso" },
        armL: { nodeKey: "armL" }, foreL: { nodeKey: "foreL" },
        armR: { nodeKey: "armR" }, foreR: { nodeKey: "foreR" },
        legL: { nodeKey: "legL" }, shinL: { nodeKey: "shinL" },
        legR: { nodeKey: "legR" }, shinR: { nodeKey: "shinR" },
      };
      const mapping = map[part] || map.torso;
      const node = this.world?.[mapping.nodeKey] || this.nodes.torso;
      const dx = (point.x ?? node.wx) - node.wx;
      const dy = (point.y ?? node.wy) - node.wy;
      const cos = Math.cos(node.wa);
      const sin = Math.sin(node.wa);
      let localX = (dx * cos + dy * sin) / this.scale;
      let localY = (-dx * sin + dy * cos) / this.scale;
      if (mapping.face) localY += this.B.headR * 0.95;
      const bounds = mapping.face
        ? { x: this.B.headR * 0.68, minY: -this.B.headR * 0.48, maxY: this.B.headR * 0.5 }
        : mapping.nodeKey === "torso"
          ? { x: 27, minY: -this.B.torso * 0.94, maxY: -2 }
          : { x: 17, minY: 0, maxY: Math.max(12, node.len || 40) };
      localX = clamp(localX, -bounds.x, bounds.x);
      localY = clamp(localY, bounds.minY, bounds.maxY);
      injury = this.injuries.find((item) => item.space === "rig" && item.nodeKey === mapping.nodeKey &&
        Math.hypot(item.localX - localX, item.localY - localY) < 13);
      if (!injury) {
        injury = {
          space: "rig", part, nodeKey: mapping.nodeKey, face: Boolean(mapping.face),
          localX, localY, rot: (Math.random() - 0.5) * 1.1, hits: 0, age: 0,
        };
        this.injuries.push(injury);
      }
    }

    const hadBlood = Boolean(injury.blood);
    injury.hits += 1;
    injury.age = 0;
    injury.intensity = Math.max(injury.intensity || 0, strength);
    injury.redness = Math.min(1, (injury.redness || 0) + 0.38 + strength * 0.25);
    injury.bruise = Boolean(injury.bruise || injury.hits >= 2 || amount >= 180 || heavy);
    injury.blood = Boolean(injury.blood || injury.hits >= 3 || amount >= 520 || heavy);
    injury.bloodBurst = injury.blood && (!hadBlood || injury.hits % 3 === 0);
    while (this.injuries.length > 24) this.injuries.shift();
    return injury;
  }

  ko(duration = 2.4, dir = {}) {
    this.ragdoll = true;
    this.knockedOut = true;
    this.dragging = false;
    this.dragState = null;
    this._dragPrev = null;
    this.expression = "ko";
    this.expressionTimer = 999;
    this.reviveTimer = duration;
    this.stun = 0;
    const r = this.root;
    const cutout = Boolean(this.dollImage);
    const dx = Number.isFinite(dir.dirX) ? dir.dirX : 0;
    const dy = Number.isFinite(dir.dirY) ? dir.dirY : 0;
    const hasDir = Math.abs(dx) + Math.abs(dy) > 0.05;
    const sign = hasDir ? Math.sign(dx || 0.001) || 1 : Math.random() < 0.5 ? -1 : 1;
    r.vy = (cutout ? -330 : -520) + Math.min(0, dy) * 140;
    r.vx = clamp(sign * (cutout ? 170 : 300) + dx * 60, -520, 520);
    r.vAngle = clamp(sign * (cutout ? 4.2 : 6.4) + dx * 1.2, -8.5, 8.5);
    for (const key of this.order) {
      const n = this.nodes[key];
      n.vel += (Math.random() - 0.5) * 15;
    }
  }

  finishKnockout() {
    this.knockedOut = false;
    if (this.dragState) this.dragState.knockedOut = false;
    if (this.ragdoll) this.reviveTimer = Math.max(this.reviveTimer, 0.7);
  }

  _standUp() {
    this.ragdoll = false;
    this.knockedOut = false;
    this.dragging = false;
    this.dragState = null;
    this.expression = "dizzy";
    this.expressionTimer = 0.9;
    const r = this.root;
    r.angle = 0;
    r.oy = 0;
    r.ox = 0;
    r.vy = -260;
    r.vx = 0;
    r.vAngle = 0;
    this.squash.vy -= 3;
    this.stagger = 0;
    this.breathHold = 0;
    this.glasses = { x: 0, y: 0, rot: 0, vx: 0, vy: 0, vrot: 0 };
    for (const key of this.order) this.nodes[key].vel = (Math.random() - 0.5) * 4;
  }

  /* ── drawing ─────────────────────────────────────────────────────────── */

  draw(ctx) {
    const s = this.scale;
    const w = this.world;
    const r = this.root;

    // shadow (a cut-out body draws its own, tight to its feet)
    if (this.dollImage) {
      ctx.save();
      this._drawImageDoll(ctx);
      ctx.restore();
      this._drawStunStars(ctx);
      return;
    }
    const shadowAlpha = this.ragdoll ? 0.3 : 0.34;
    ctx.save();
    ctx.globalAlpha = shadowAlpha;
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.ellipse(
      this.basePosition.x + r.ox * 0.6,
      this.groundY + 8,
      52 * s * (1 - Math.min(0.4, Math.abs(r.oy) / (200 * s))),
      13 * s,
      0,
      0,
      TAU
    );
    ctx.fill();
    ctx.restore();

    ctx.save();

    // global squash & stretch anchored at the hips
    ctx.translate(w.root.wx, w.root.wy);
    ctx.scale(this.squash.x, this.squash.y);
    ctx.translate(-w.root.wx, -w.root.wy);

    const outline = Math.max(2, 2.6 * s);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    // Legs (behind the body)
    this._drawLeg(ctx, w.legL, w.shinL, outline, true);
    this._drawLeg(ctx, w.legR, w.shinR, outline, false);

    // Back arm first for depth
    this._drawArm(ctx, w.armL, w.foreL, outline);
    this._drawArm(ctx, w.armR, w.foreR, outline);

    this._drawTorso(ctx, outline);
    this._drawHead(ctx, outline);
    this._drawRigInjuries(ctx);

    if (this.hitFlash > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = this.hitFlash * 0.35;
      ctx.fillStyle = "#ff8a6a";
      const c = this._localToWorld(w.head, 0, -this.B.headR * 0.95);
      ctx.beginPath();
      ctx.arc(c.x, c.y, this.B.headR * 1.6 * s, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
    this._drawStunStars(ctx);
  }

  _limbPath(ctx, len, width) {
    roundRect(ctx, -width / 2, -width * 0.35, width, len + width * 0.7, width / 2);
  }

  _drawLeg(ctx, thigh, shin, outline, isLeft) {
    const s = this.scale;
    const legW = thigh.w * s;
    const shinW = shin.w * s;

    // thigh (trousers)
    ctx.save();
    ctx.translate(thigh.wx, thigh.wy);
    ctx.rotate(thigh.wa);
    this._limbPath(ctx, thigh.lenPx, legW);
    ctx.fillStyle = isLeft ? COLORS.trouser : COLORS.trouserShade;
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = outline;
    ctx.stroke();
    ctx.restore();

    // shin
    ctx.save();
    ctx.translate(shin.wx, shin.wy);
    ctx.rotate(shin.wa);
    this._limbPath(ctx, shin.lenPx, shinW);
    ctx.fillStyle = COLORS.trouser;
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = outline;
    ctx.stroke();

    // sock
    roundRect(ctx, -shinW / 2, shin.lenPx - shinW * 0.72, shinW, shinW * 0.75, shinW * 0.3);
    ctx.fillStyle = "#e8edf7";
    ctx.fill();

    // shoe
    ctx.save();
    ctx.translate(0, shin.lenPx);
    roundRect(ctx, -shinW * 0.72, -shinW * 0.2, shinW * 1.7, shinW * 0.72, shinW * 0.32);
    ctx.fillStyle = COLORS.shoe;
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();
    ctx.globalAlpha = 0.35;
    roundRect(ctx, -shinW * 0.6, -shinW * 0.14, shinW * 1.3, shinW * 0.14, shinW * 0.1);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();

    ctx.restore();
  }

  _drawArm(ctx, upper, fore, outline) {
    const s = this.scale;
    const wUpper = upper.w * s;
    const wFore = fore.w * s;
    const skin = this.expression === "ko" ? COLORS.skinShade : COLORS.skin;

    ctx.save();
    ctx.translate(upper.wx, upper.wy);
    ctx.rotate(upper.wa);
    this._limbPath(ctx, upper.lenPx, wUpper);
    ctx.fillStyle = COLORS.coat;
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = outline;
    ctx.stroke();
    // sleeve cuff
    roundRect(ctx, -wUpper / 2, upper.lenPx - wUpper * 0.5, wUpper, wUpper * 0.5, wUpper * 0.22);
    ctx.fillStyle = COLORS.coatShade;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(fore.wx, fore.wy);
    ctx.rotate(fore.wa);
    this._limbPath(ctx, fore.lenPx, wFore * 0.88);
    ctx.fillStyle = skin;
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = outline;
    ctx.stroke();
    // hand
    const handR = this.B.hand * s;
    ctx.beginPath();
    ctx.arc(0, fore.lenPx + handR * 0.35, handR, 0, TAU);
    ctx.fillStyle = skin;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _drawTorso(ctx, outline) {
    const s = this.scale;
    const torso = this.world.torso;
    const len = torso.lenPx;
    const w = 64 * s;

    ctx.save();
    ctx.translate(torso.wx, torso.wy);
    ctx.rotate(torso.wa);
    // local space: hips at (0,0), shoulders at (0,-len)

    // shirt underneath
    roundRect(ctx, -w * 0.44, -len * 0.99, w * 0.88, len * 1.03, w * 0.4);
    ctx.fillStyle = COLORS.shirt;
    ctx.fill();

    // lab coat: one clean silhouette from shoulders to hem
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, -len * 0.94);
    ctx.quadraticCurveTo(-w * 0.62, -len * 0.5, -w * 0.56, -len * 0.02);
    ctx.quadraticCurveTo(0, len * 0.06, w * 0.56, -len * 0.02);
    ctx.quadraticCurveTo(w * 0.62, -len * 0.5, w * 0.5, -len * 0.94);
    ctx.quadraticCurveTo(w * 0.2, -len * 1.02, 0, -len * 1.0);
    ctx.quadraticCurveTo(-w * 0.2, -len * 1.02, -w * 0.5, -len * 0.94);
    ctx.closePath();
    ctx.fillStyle = COLORS.coat;
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = outline;
    ctx.stroke();

    // open front + shirt V
    ctx.beginPath();
    ctx.moveTo(-w * 0.22, -len * 0.97);
    ctx.lineTo(0, -len * 0.66);
    ctx.lineTo(w * 0.22, -len * 0.97);
    ctx.closePath();
    ctx.fillStyle = COLORS.shirt;
    ctx.fill();

    // lapels
    ctx.beginPath();
    ctx.moveTo(-w * 0.26, -len * 0.99);
    ctx.lineTo(-w * 0.05, -len * 0.52);
    ctx.lineTo(-w * 0.3, -len * 0.58);
    ctx.closePath();
    ctx.fillStyle = COLORS.coatShade;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(w * 0.26, -len * 0.99);
    ctx.lineTo(w * 0.05, -len * 0.52);
    ctx.lineTo(w * 0.3, -len * 0.58);
    ctx.closePath();
    ctx.fill();

    // tie
    ctx.beginPath();
    ctx.moveTo(-w * 0.07, -len * 0.9);
    ctx.lineTo(w * 0.07, -len * 0.9);
    ctx.lineTo(w * 0.1, -len * 0.34);
    ctx.lineTo(0, -len * 0.18);
    ctx.lineTo(-w * 0.1, -len * 0.34);
    ctx.closePath();
    ctx.fillStyle = COLORS.tie;
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.25)";
    ctx.lineWidth = outline * 0.5;
    ctx.stroke();
    // tie knot
    ctx.beginPath();
    ctx.moveTo(-w * 0.06, -len * 0.98);
    ctx.lineTo(w * 0.06, -len * 0.98);
    ctx.lineTo(0, -len * 0.88);
    ctx.closePath();
    ctx.fillStyle = "#c03f38";
    ctx.fill();

    // buttons
    for (let i = 0; i < 3; i += 1) {
      ctx.beginPath();
      ctx.arc(w * 0.3, -len * (0.66 - i * 0.18), 2.2 * s, 0, TAU);
      ctx.fillStyle = COLORS.ink;
      ctx.fill();
    }

    // breast pocket with pens
    roundRect(ctx, -w * 0.44, -len * 0.72, w * 0.28, len * 0.2, 4 * s);
    ctx.fillStyle = "rgba(0,0,0,0.05)";
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.18)";
    ctx.lineWidth = 1.2 * s;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-w * 0.4, -len * 0.72);
    ctx.lineTo(-w * 0.42, -len * 0.84);
    ctx.moveTo(-w * 0.28, -len * 0.72);
    ctx.lineTo(-w * 0.26, -len * 0.8);
    ctx.strokeStyle = "#3f7ad6";
    ctx.lineWidth = 2 * s;
    ctx.stroke();

    // name badge
    roundRect(ctx, w * 0.12, -len * 0.5, w * 0.26, len * 0.12, 3 * s);
    ctx.fillStyle = "rgba(120,170,255,0.35)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.4)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // band-aids on the chest
    for (const b of this.bandaids.filter((x) => x.where === "chest")) {
      this._drawBandaid(ctx, b.u * w * 0.4, -len * b.v, b.rot, s);
    }

    ctx.restore();
  }

  _drawBandaid(ctx, x, y, rot, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    roundRect(ctx, -9 * s, -3.6 * s, 18 * s, 7.2 * s, 3 * s);
    ctx.fillStyle = "#f3d7b4";
    ctx.fill();
    ctx.strokeStyle = "rgba(120,80,50,0.5)";
    ctx.lineWidth = 1 * s;
    ctx.stroke();
    ctx.fillStyle = "#e8bf95";
    ctx.fillRect(-2.4 * s, -3.4 * s, 4.8 * s, 6.8 * s);
    ctx.restore();
  }

  _drawHead(ctx, outline) {
    const s = this.scale;
    const head = this.world.head;
    const R = this.B.headR * s;

    ctx.save();
    ctx.translate(head.wx, head.wy);
    ctx.rotate(head.wa);

    // neck
    roundRect(ctx, -9 * s, -12 * s, 18 * s, 16 * s, 6 * s);
    ctx.fillStyle = COLORS.skinShade;
    ctx.fill();

    const cx = 0;
    const cy = -this.B.headR * 0.95 * s;

    // ears
    ctx.beginPath();
    ctx.arc(cx - R * 0.94, cy + R * 0.08, R * 0.22, 0, TAU);
    ctx.arc(cx + R * 0.94, cy + R * 0.08, R * 0.22, 0, TAU);
    ctx.fillStyle = COLORS.skin;
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = outline;
    ctx.stroke();

    // head base
    ctx.beginPath();
    ctx.ellipse(cx, cy, R, R * 1.03, 0, 0, TAU);
    ctx.fillStyle = COLORS.skin;
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = outline;
    ctx.stroke();

    // hair — swept white fringe with a cheeky cowlick
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.99, cy + R * 0.02);
    ctx.bezierCurveTo(cx - R * 1.05, cy - R * 0.72, cx - R * 0.62, cy - R * 1.02, cx - R * 0.02, cy - R * 1.02);
    ctx.bezierCurveTo(cx + R * 0.6, cy - R * 1.02, cx + R * 1.05, cy - R * 0.7, cx + R * 0.99, cy + R * 0.04);
    // inner edge: temples then a swept fringe with tips
    ctx.quadraticCurveTo(cx + R * 0.94, cy - R * 0.26, cx + R * 0.8, cy - R * 0.28);
    ctx.quadraticCurveTo(cx + R * 0.74, cy - R * 0.56, cx + R * 0.44, cy - R * 0.5);
    ctx.quadraticCurveTo(cx + R * 0.22, cy - R * 0.46, cx + R * 0.12, cy - R * 0.62);
    ctx.quadraticCurveTo(cx - R * 0.06, cy - R * 0.44, cx - R * 0.28, cy - R * 0.6);
    ctx.quadraticCurveTo(cx - R * 0.46, cy - R * 0.4, cx - R * 0.62, cy - R * 0.44);
    ctx.quadraticCurveTo(cx - R * 0.8, cy - R * 0.4, cx - R * 0.86, cy - R * 0.1);
    ctx.quadraticCurveTo(cx - R * 0.94, cy - R * 0.02, cx - R * 0.99, cy + R * 0.02);
    ctx.closePath();
    const hairGrad = ctx.createLinearGradient(cx, cy - R * 1.0, cx, cy - R * 0.2);
    hairGrad.addColorStop(0, "#ffffff");
    hairGrad.addColorStop(1, "#dbe1ee");
    ctx.fillStyle = hairGrad;
    ctx.fill();
    ctx.strokeStyle = "rgba(74,84,108,0.5)";
    ctx.lineWidth = outline * 0.45;
    ctx.stroke();

    // cowlick
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.42, cy - R * 0.96);
    ctx.quadraticCurveTo(cx - R * 0.6, cy - R * 1.24, cx - R * 0.24, cy - R * 1.18);
    ctx.quadraticCurveTo(cx - R * 0.34, cy - R * 1.05, cx - R * 0.2, cy - R * 0.96);
    ctx.closePath();
    ctx.fillStyle = "#f2f5fb";
    ctx.fill();

    // strand detail
    ctx.strokeStyle = "rgba(126,136,160,0.35)";
    ctx.lineWidth = Math.max(1, R * 0.03);
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.6, cy - R * 0.78);
    ctx.quadraticCurveTo(cx - R * 0.2, cy - R * 0.94, cx + R * 0.24, cy - R * 0.84);
    ctx.moveTo(cx - R * 0.5, cy - R * 0.6);
    ctx.quadraticCurveTo(cx - R * 0.1, cy - R * 0.76, cx + R * 0.5, cy - R * 0.66);
    ctx.stroke();
    ctx.restore();

    if (this.faceImage) {
      this._drawFaceImage(ctx, cx, cy, R);
    } else {
      this._drawCartoonFace(ctx, cx, cy, R, s);
    }

    // blush
    if (this.expression === "rage" || this.stun > 0) {
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.ellipse(cx - R * 0.55, cy + R * 0.3, R * 0.2, R * 0.12, 0, 0, TAU);
      ctx.ellipse(cx + R * 0.55, cy + R * 0.3, R * 0.2, R * 0.12, 0, 0, TAU);
      ctx.fillStyle = COLORS.blush;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // band-aids on the face
    for (const b of this.bandaids.filter((x) => x.where === "head")) {
      this._drawBandaid(ctx, cx + b.u * R * 0.8, cy + (b.v - 0.5) * R * 1.1, b.rot, s);
    }

    ctx.restore();
  }

  _drawFaceImage(ctx, cx, cy, R) {
    const meta = this.faceMeta || {};
    const scale = meta.scale || 1;
    const img = this.faceImage;
    const side = (R * 2.02) / scale;
    const dx = (meta.offsetX || 0) * R;
    const dy = (meta.offsetY || 0) * R;

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, R * 0.98, R * 1.01, 0, 0, TAU);
    ctx.closePath();
    ctx.clip();
    ctx.translate(cx + dx, cy + dy);
    ctx.rotate(meta.rotate || 0);
    if (img && img.complete !== false && (img.naturalWidth || img.width)) {
      ctx.drawImage(img, -side / 2, -side / 2, side, side);
    } else {
      ctx.fillStyle = COLORS.skinShade;
      ctx.fillRect(-side, -side, side * 2, side * 2);
    }
    // subtle vignette so photos blend into the cartoon body
    const grad = ctx.createRadialGradient(0, 0, R * 0.55, 0, 0, R * 1.05);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, "rgba(40,20,10,0.32)");
    ctx.fillStyle = grad;
    ctx.fillRect(-R * 1.2, -R * 1.2, R * 2.4, R * 2.4);
    ctx.restore();

    ctx.beginPath();
    ctx.ellipse(cx, cy, R * 0.98, R * 1.01, 0, 0, TAU);
    ctx.strokeStyle = "rgba(42,28,21,0.85)";
    ctx.lineWidth = Math.max(2, R * 0.07);
    ctx.stroke();
  }

  _drawCartoonFace(ctx, cx, cy, R, s) {
    const expr = this.expression;
    const ko = expr === "ko";
    const dizzy = expr === "dizzy" || this.stun > 0;
    const hurt = expr === "hurt" || expr === "annoyed" || expr === "rage";
    const blinkAmt = this.blink > 0 ? 1 : 0;
    const lookX = this.lookAt.x * R * 0.09;
    const lookY = this.lookAt.y * R * 0.07;

    // eyebrows
    ctx.strokeStyle = COLORS.hairShade;
    ctx.lineWidth = R * 0.1;
    ctx.lineCap = "round";
    const browY = cy - R * 0.36;
    ctx.beginPath();
    if (hurt || dizzy) {
      ctx.moveTo(cx - R * 0.55, browY - R * 0.06);
      ctx.lineTo(cx - R * 0.2, browY + R * 0.05);
      ctx.moveTo(cx + R * 0.55, browY - R * 0.06);
      ctx.lineTo(cx + R * 0.2, browY + R * 0.05);
    } else {
      ctx.moveTo(cx - R * 0.56, browY);
      ctx.quadraticCurveTo(cx - R * 0.38, browY - R * 0.12, cx - R * 0.18, browY);
      ctx.moveTo(cx + R * 0.56, browY);
      ctx.quadraticCurveTo(cx + R * 0.38, browY - R * 0.12, cx + R * 0.18, browY);
    }
    ctx.stroke();

    // eyes
    const eyeY = cy - R * 0.1;
    const eyeDX = R * 0.34;
    if (ko) {
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = R * 0.075;
      for (const dir of [-1, 1]) {
        const ex = cx + dir * eyeDX;
        const r2 = R * 0.16;
        ctx.beginPath();
        ctx.moveTo(ex - r2, eyeY - r2);
        ctx.lineTo(ex + r2, eyeY + r2);
        ctx.moveTo(ex + r2, eyeY - r2);
        ctx.lineTo(ex - r2, eyeY + r2);
        ctx.stroke();
      }
    } else if (dizzy) {
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = R * 0.055;
      for (const dir of [-1, 1]) {
        const ex = cx + dir * eyeDX;
        ctx.beginPath();
        for (let a = 0; a < 3.4; a += 0.22) {
          const rr = R * 0.03 + a * R * 0.045;
          const px = ex + Math.cos(a + this.time * 5) * rr;
          const py = eyeY + Math.sin(a + this.time * 5) * rr;
          if (a === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    } else if (hurt) {
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = R * 0.06;
      for (const dir of [-1, 1]) {
        const ex = cx + dir * eyeDX;
        ctx.beginPath();
        ctx.moveTo(ex - R * 0.12, eyeY + R * 0.08);
        ctx.lineTo(ex + R * 0.02, eyeY - R * 0.05);
        ctx.lineTo(ex + R * 0.14, eyeY + R * 0.08);
        ctx.stroke();
      }
    } else {
      // eye whites
      for (const dir of [-1, 1]) {
        const ex = cx + dir * eyeDX;
        ctx.beginPath();
        ctx.ellipse(ex, eyeY, R * 0.175, R * 0.205 * (1 - blinkAmt * 0.92), 0, 0, TAU);
        ctx.fillStyle = "#fff";
        ctx.fill();
        ctx.strokeStyle = "rgba(42,28,21,0.7)";
        ctx.lineWidth = R * 0.03;
        ctx.stroke();
        if (blinkAmt < 0.5) {
          ctx.beginPath();
          ctx.arc(ex + lookX, eyeY + lookY, R * 0.085, 0, TAU);
          ctx.fillStyle = COLORS.ink;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(ex + lookX - R * 0.025, eyeY + lookY - R * 0.03, R * 0.025, 0, TAU);
          ctx.fillStyle = "#fff";
          ctx.fill();
        }
      }
    }

    // glasses — knocked crooked by head shots, then settling back
    const gy = eyeY - R * 0.02;
    const gw = R * 0.42;
    const gh = R * 0.38;
    ctx.save();
    const specs = this.glasses;
    if (specs && (specs.x || specs.y || specs.rot)) {
      ctx.translate(cx + specs.x * R, gy + specs.y * R);
      ctx.rotate(specs.rot);
      ctx.translate(-cx, -gy);
    }
    for (const dir of [-1, 1]) {
      const gx = cx + dir * eyeDX;
      roundRect(ctx, gx - gw / 2, gy - gh / 2, gw, gh, R * 0.14);
      ctx.fillStyle = COLORS.lens;
      ctx.fill();
      ctx.strokeStyle = COLORS.glass;
      ctx.lineWidth = R * 0.065;
      ctx.stroke();
      // lens highlight
      ctx.beginPath();
      ctx.moveTo(gx - gw * 0.26, gy + gh * 0.18);
      ctx.lineTo(gx - gw * 0.02, gy - gh * 0.22);
      ctx.strokeStyle = "rgba(255,255,255,0.75)";
      ctx.lineWidth = R * 0.04;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - eyeDX + gw / 2, gy - R * 0.02);
    ctx.quadraticCurveTo(cx, gy - R * 0.12, cx + eyeDX - gw / 2, gy - R * 0.02);
    ctx.strokeStyle = COLORS.glass;
    ctx.lineWidth = R * 0.05;
    ctx.stroke();
    ctx.restore();

    // nose
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.03, cy + R * 0.16);
    ctx.quadraticCurveTo(cx + R * 0.16, cy + R * 0.3, cx + R * 0.02, cy + R * 0.34);
    ctx.strokeStyle = COLORS.skinLine;
    ctx.lineWidth = R * 0.045;
    ctx.stroke();

    // moustache
    ctx.beginPath();
    ctx.moveTo(cx, cy + R * 0.36);
    ctx.quadraticCurveTo(cx - R * 0.3, cy + R * 0.28, cx - R * 0.42, cy + R * 0.44);
    ctx.quadraticCurveTo(cx - R * 0.2, cy + R * 0.52, cx, cy + R * 0.44);
    ctx.quadraticCurveTo(cx + R * 0.2, cy + R * 0.52, cx + R * 0.42, cy + R * 0.44);
    ctx.quadraticCurveTo(cx + R * 0.3, cy + R * 0.28, cx, cy + R * 0.36);
    ctx.closePath();
    ctx.fillStyle = COLORS.hairShade;
    ctx.fill();
    ctx.strokeStyle = "rgba(60,45,35,0.5)";
    ctx.lineWidth = R * 0.02;
    ctx.stroke();

    // mouth
    const my = cy + R * 0.6;
    ctx.beginPath();
    if (ko) {
      ctx.ellipse(cx, my, R * 0.16, R * 0.22, 0, 0, TAU);
      ctx.fillStyle = "#7d2f36";
      ctx.fill();
      // tongue
      ctx.beginPath();
      ctx.ellipse(cx + R * 0.02, my + R * 0.12, R * 0.1, R * 0.08, 0, 0, TAU);
      ctx.fillStyle = "#e8757f";
      ctx.fill();
    } else if (hurt) {
      ctx.ellipse(cx, my, R * 0.17, R * 0.21, 0, 0, TAU);
      ctx.fillStyle = "#7d2f36";
      ctx.fill();
    } else {
      ctx.moveTo(cx - R * 0.2, my - R * 0.02);
      ctx.quadraticCurveTo(cx, my + R * 0.16, cx + R * 0.2, my - R * 0.02);
      ctx.strokeStyle = COLORS.skinLine;
      ctx.lineWidth = R * 0.055;
      ctx.stroke();
    }

    // sweat drops when hurt
    if (hurt && this.expressionTimer > 0.1) {
      ctx.beginPath();
      ctx.ellipse(cx + R * 0.8, cy - R * 0.35, R * 0.07, R * 0.11, 0.4, 0, TAU);
      ctx.fillStyle = "rgba(140,200,255,0.9)";
      ctx.fill();
    }
  }

  /** Geometry of the cut-out body in canvas space (feet-anchored). */
  imageRect() {
    const img = this.dollImage;
    if (!img) return null;
    const meta = this.dollMeta || {};
    const naturalRatio =
      (img.naturalWidth || img.width || 1) / (img.naturalHeight || img.height || 1);
    const ratio = meta.aspect || naturalRatio;
    // `height` may be a fraction of the canvas (<= 2) or legacy design units.
    const h =
      meta.height !== undefined && meta.height <= 2
        ? meta.height * (this.canvasHeight || 780)
        : (meta.height || 520) * this.scale * 0.72;
    const w = h * ratio;
    const footY = this.groundY + this.root.oy;
    const footX = this.basePosition.x + this.root.ox * 1.15;
    return { img, w, h, x: footX - w / 2, y: footY - h, footX, footY, ratio };
  }

  _imageTransform(rect = this.imageRect()) {
    if (!rect) return null;
    const angle = this.root.angle * ((this.dollMeta || {}).tip ?? 0.9);
    const breath = Math.sin(this.time * 2.1) * 0.008;
    return {
      rect,
      pivotX: rect.footX,
      // spin around the plush's middle so hits and throws tumble naturally
      pivotY: rect.footY - rect.h * 0.5,
      angle,
      scaleX: 1 + breath,
      scaleY: 1 + breath * 1.7,
      shiftX: Math.sin(angle) * rect.h * 0.05,
    };
  }

  _imagePoint(x, y, transform = this._imageTransform()) {
    if (!transform) return { x, y };
    const { rect, pivotX, pivotY, angle, scaleX, scaleY, shiftX } = transform;
    const sx = rect.footX + (x - rect.footX) * scaleX;
    const sy = rect.footY + (y - rect.footY) * scaleY;
    const dx = sx - pivotX;
    const dy = sy - pivotY;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return { x: pivotX + dx * cos - dy * sin + shiftX, y: pivotY + dx * sin + dy * cos };
  }

  _imageLocalPoint(screenX, screenY, rect = this.imageRect()) {
    const transform = this._imageTransform(rect);
    if (!transform) return { x: screenX, y: screenY };
    const { pivotX, pivotY, angle, scaleX, scaleY, shiftX } = transform;
    const dx = screenX - shiftX - pivotX;
    const dy = screenY - pivotY;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const rotatedX = pivotX + dx * cos + dy * sin;
    const rotatedY = pivotY - dx * sin + dy * cos;
    return {
      x: rect.footX + (rotatedX - rect.footX) / scaleX,
      y: rect.footY + (rotatedY - rect.footY) / scaleY,
    };
  }

  _imageShapes() {
    const rect = this.imageRect();
    if (!rect) return null;
    const { x, y, w, h } = rect;
    const transform = this._imageTransform(rect);
    const radiusScale = Math.max(transform.scaleX, transform.scaleY);
    const shapes = [];
    const at = (part, fx, fy, fr) => {
      const point = this._imagePoint(x + w * fx, y + h * fy, transform);
      shapes.push({ x: point.x, y: point.y, r: h * fr * radiusScale, part });
    };
    at("head", 0.5, 0.16, 0.15);
    at("head", 0.5, 0.24, 0.1);
    at("torso", 0.5, 0.44, 0.15);
    at("torso", 0.5, 0.58, 0.14);
    at("hips", 0.5, 0.68, 0.12);
    at("armL", 0.16, 0.5, 0.09);
    at("foreL", 0.09, 0.6, 0.08);
    at("armR", 0.84, 0.5, 0.09);
    at("foreR", 0.91, 0.6, 0.08);
    at("legL", 0.38, 0.8, 0.09);
    at("shinL", 0.37, 0.93, 0.08);
    at("legR", 0.62, 0.8, 0.09);
    at("shinR", 0.63, 0.93, 0.08);
    return shapes;
  }

  _drawImageDoll(ctx) {
    const transform = this._imageTransform();
    if (!transform) {
      ctx.fillStyle = "rgba(255,255,255,0.2)";
      ctx.fillRect(-40, -200, 80, 200);
      return;
    }
    const { rect, pivotX, pivotY, angle, scaleX, scaleY, shiftX } = transform;
    const { img, w, h, x, y, footX, footY } = rect;
    const meta = this.dollMeta || {};

    if (meta.shadow !== false) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.ellipse(footX, footY + 6, w * 0.34, h * 0.028, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    // Apply the same transform to the cut-out, its hit shapes and each injury decal.
    ctx.translate(footX, footY);
    ctx.scale(scaleX, scaleY);
    ctx.translate(-footX, -footY);
    ctx.translate(pivotX, pivotY);
    ctx.rotate(angle);
    ctx.translate(-pivotX, -pivotY);
    ctx.translate(shiftX, 0);

    const flash = this.hitFlash;
    if (flash > 0.02 && "filter" in ctx) {
      ctx.filter = `brightness(${1 + flash * 0.55}) saturate(${1 + flash * 0.6})`;
    }
    ctx.drawImage(img, x, y, w, h);
    if ("filter" in ctx) ctx.filter = "none";

    if (meta.rim !== false && !this.reduceGlow) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.1;
      ctx.drawImage(img, x, y, w, h);
      ctx.restore();
    }
    this._drawImageInjuries(ctx, rect);
    ctx.restore();
  }

  _drawImageInjuries(ctx, rect) {
    for (const injury of this.injuries) {
      if (injury.space !== "image") continue;
      const x = rect.x + rect.w * injury.u;
      const y = rect.y + rect.h * injury.v;
      const radius = clamp(rect.h * (injury.part === "head" ? 0.045 : 0.036), 9, 25);
      this._drawInjuryMark(ctx, x, y, radius, injury);
    }
  }

  _drawRigInjuries(ctx) {
    for (const injury of this.injuries) {
      if (injury.space !== "rig") continue;
      const node = this.world[injury.nodeKey];
      if (!node) continue;
      const localY = injury.localY - (injury.face ? this.B.headR * 0.95 : 0);
      const point = this._localToWorld(node, injury.localX, localY);
      const radius = injury.face ? this.B.headR * this.scale * 0.32 : 10 * this.scale;
      this._drawInjuryMark(ctx, point.x, point.y, radius, injury, node.wa);
    }
  }

  /** Soft red swelling, purple bruises and tiny cartoon blood marks. */
  _drawInjuryMark(ctx, x, y, radius, injury, angle = injury.rot || 0) {
    const fade = Math.max(0.38, 1 - (injury.age || 0) / 50);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    const redAlpha = (0.18 + (injury.redness || 0) * 0.22) * fade;
    const red = ctx.createRadialGradient(-radius * 0.18, -radius * 0.08, radius * 0.08, 0, 0, radius * 1.35);
    red.addColorStop(0, `rgba(239,54,65,${redAlpha})`);
    red.addColorStop(0.6, `rgba(224,54,65,${redAlpha * 0.58})`);
    red.addColorStop(1, "rgba(224,54,65,0)");
    ctx.fillStyle = red;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.3, radius * 0.82, 0, 0, TAU);
    ctx.fill();

    if (injury.bruise) {
      const bruiseAlpha = (0.28 + (injury.intensity || 0.3) * 0.38) * fade;
      const bruise = ctx.createRadialGradient(0, 0, radius * 0.08, 0, 0, radius);
      bruise.addColorStop(0, `rgba(80,24,76,${bruiseAlpha})`);
      bruise.addColorStop(0.58, `rgba(143,39,83,${bruiseAlpha * 0.8})`);
      bruise.addColorStop(1, "rgba(175,45,73,0)");
      ctx.fillStyle = bruise;
      ctx.beginPath();
      ctx.ellipse(0, 0, radius, radius * 0.68, 0.08, 0, TAU);
      ctx.fill();
      ctx.fillStyle = `rgba(56,20,65,${bruiseAlpha * 0.45})`;
      ctx.beginPath();
      ctx.ellipse(-radius * 0.12, radius * 0.08, radius * 0.36, radius * 0.2, -0.2, 0, TAU);
      ctx.fill();
    }

    if (injury.blood) {
      const bloodAlpha = fade * 0.92;
      ctx.lineCap = "round";
      ctx.strokeStyle = `rgba(112,12,31,${bloodAlpha})`;
      ctx.lineWidth = Math.max(2.2, radius * 0.2);
      ctx.beginPath();
      ctx.moveTo(-radius * 0.42, -radius * 0.08);
      ctx.quadraticCurveTo(-radius * 0.04, radius * 0.28, radius * 0.42, -radius * 0.12);
      ctx.stroke();
      ctx.strokeStyle = `rgba(245,87,101,${bloodAlpha * 0.78})`;
      ctx.lineWidth = Math.max(1.1, radius * 0.075);
      ctx.beginPath();
      ctx.moveTo(-radius * 0.3, -radius * 0.12);
      ctx.quadraticCurveTo(0, radius * 0.1, radius * 0.28, -radius * 0.14);
      ctx.stroke();
      for (const [dx, dy, size] of [[radius * 0.48, radius * 0.54, 0.26], [-radius * 0.46, radius * 0.42, 0.2]]) {
        ctx.fillStyle = `rgba(160,18,42,${bloodAlpha})`;
        ctx.beginPath();
        ctx.moveTo(dx, dy - radius * size);
        ctx.quadraticCurveTo(dx + radius * size, dy, dx, dy + radius * size * 1.4);
        ctx.quadraticCurveTo(dx - radius * size, dy, dx, dy - radius * size);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _drawStunStars(ctx) {
    const show = this.stun > 0 || this.expression === "dizzy" || this.expression === "ko";
    if (!show) return;
    const head = this.world?.head;
    if (!head) return;
    const R = this.B.headR * this.scale;
    const c = this._localToWorld(head, 0, -this.B.headR * 1.5);
    ctx.save();
    ctx.globalAlpha = 0.95;
    for (let i = 0; i < 3; i += 1) {
      const a = this.time * 3.2 + (i * TAU) / 3;
      const x = c.x + Math.cos(a) * R * 0.95;
      const y = c.y + Math.sin(a) * R * 0.34;
      this._star(ctx, x, y, R * 0.17, a);
    }
    ctx.restore();
  }

  _star(ctx, x, y, r, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const rr = i % 2 === 0 ? r : r * 0.45;
      const a = (i / 10) * TAU - Math.PI / 2;
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = "#ffd84d";
    ctx.fill();
    ctx.strokeStyle = "rgba(140,90,0,0.6)";
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.stroke();
    ctx.restore();
  }
}
