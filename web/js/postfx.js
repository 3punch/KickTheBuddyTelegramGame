/* Screen-space finishing pass.
 *
 * Only things that change every frame are drawn on the canvas: a small
 * thresholded bloom, impact energy, flash and the knockout grade. The static
 * colour grade, vignette and film grain live in CSS layers (see index.html),
 * so they cost nothing per frame.
 */

const TAU = Math.PI * 2;

export class PostFX {
  constructor() {
    this.width = 1;
    this.height = 1;
    this.enabled = true;
    this.reduceMotion = false;
    this.bloom = null;
    this.grainEl = null;
    this.time = 0;
    this.frames = 0;
    this.flash = 0;
    this.quality = 0;
    this._frameEma = 0.016;
    this._qualityCooldown = 2;
    this.grainOpacity = 0.045;
    this.rage = 0;
    this.ko = 0;
    this.aberration = 0;
    this._koTarget = 0;
    this._grainBuilt = false;
    // per-hit lens response: the frame smears and fringes along the blow
    this.kick = 0;
    this.kickAngle = 0;
  }

  /** Register the direction and force of a fresh hit. */
  pulse(x, y, dirX = 1, dirY = 0, power = 1) {
    const mag = Math.hypot(dirX, dirY) || 1;
    this.kickAngle = Math.atan2(dirY / mag, dirX / mag);
    this.kick = Math.min(1.6, Math.max(this.kick, 0.4 + power * 0.45));
    void x;
    void y;
  }

  resize(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this._buildBloom();
  }

  _bloomScale() {
    return this.quality === 0 ? 0.24 : this.quality === 1 ? 0.18 : 0.12;
  }

  _buildBloom() {
    const scale = this._bloomScale();
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(8, Math.round(this.width * scale));
    canvas.height = Math.max(8, Math.round(this.height * scale));
    let ctx = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    this.bloom = { canvas, ctx };
  }

  _setQuality(q) {
    this.quality = Math.max(0, Math.min(2, q));
    this._buildBloom();
    this.grainOpacity = this.quality === 0 ? 0.045 : this.quality === 1 ? 0.03 : 0;
    if (this.grainEl && !this.reduceMotion) this.grainEl.style.opacity = String(this.grainOpacity);
  }

  /** Wire the CSS grain layer and give it a noise tile. Safe to call twice. */
  attachDom() {
    if (this._grainBuilt) return;
    const el = document.getElementById("fxGrain");
    if (!el) return;
    this.grainEl = el;
    this._grainBuilt = true;
    el.style.opacity = String(this.grainOpacity);
    try {
      const tile = document.createElement("canvas");
      tile.width = 110;
      tile.height = 110;
      const g = tile.getContext("2d");
      const img = g.createImageData(110, 110);
      for (let i = 0; i < img.data.length; i += 4) {
        const value = 108 + Math.random() * 96;
        img.data[i] = value;
        img.data[i + 1] = value;
        img.data[i + 2] = value;
        img.data[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      el.style.backgroundImage = `url(${tile.toDataURL("image/png")})`;
    } catch {
      el.style.display = "none";
    }
  }

  setReduceMotion(reduceMotion) {
    this.reduceMotion = Boolean(reduceMotion);
    if (this.grainEl) {
      this.grainEl.style.display = this.reduceMotion ? "none" : "";
      if (!this.reduceMotion) this.grainEl.style.opacity = String(this.grainOpacity);
    }
  }

  update(dt, { flash = 0, rage = 0, ko = 0, shake = 0 } = {}) {
    this.time += dt;
    this.flash = flash;
    this.rage = rage;
    this._koTarget = ko > 0.5 ? 1 : 0;
    const target = Math.min(1, Math.max(0, shake / 13));
    this.aberration += (target - this.aberration) * Math.min(1, dt * 12);
    if (this.aberration < 0.004) this.aberration = 0;
    this.ko += (this._koTarget - this.ko) * Math.min(1, dt * 4);
    this.kick += (0 - this.kick) * Math.min(1, dt * 11);
    if (this.kick < 0.01) this.kick = 0;

    // adaptive quality: if frames stay slow, drop bloom resolution and grain;
    // if they stay fast, climb back up. cooldown prevents thrashing.
    this._frameEma = this._frameEma * 0.9 + dt * 0.1;
    this._qualityCooldown = Math.max(0, this._qualityCooldown - dt);
    if (this._qualityCooldown <= 0) {
      if (this._frameEma > 0.04 && this.quality < 2) {
        this._setQuality(this.quality + 1);
        this._qualityCooldown = 3;
      } else if (this._frameEma < 0.026 && this.quality > 0) {
        this._setQuality(this.quality - 1);
        this._qualityCooldown = 4;
      }
    }
  }

  draw(ctx, source) {
    if (!this.enabled || !source || !ctx) return;
    this.frames += 1;
    this._bloom(ctx, source);
    // impact energy is per-hit, not per-frame; skip it on the lowest tier
    if (!this.reduceMotion && this.quality < 2 && (this.aberration > 0.04 || this.kick > 0.02)) this._impact(ctx);
    if (this.rage > 0.01) this._rage(ctx);
    if (this.flash > 0.01) this._flash(ctx);
    if (this.ko > 0.01) this._knockout(ctx);
  }

  /* ── bloom: one small thresholded buffer, refreshed every other frame ─── */

  _bloom(ctx, source) {
    const buf = this.bloom;
    if (!buf || !buf.ctx) return;
    const interval = this.quality === 0 ? 2 : this.quality === 1 ? 3 : 4;
    if (this.frames % interval === 0) {
      try {
        const bctx = buf.ctx;
        bctx.setTransform(1, 0, 0, 1, 0, 0);
        bctx.globalCompositeOperation = "source-over";
        bctx.globalAlpha = 1;
        bctx.clearRect(0, 0, buf.canvas.width, buf.canvas.height);
        // brightness + hard contrast is a cheap threshold: only the brightest
        // pixels survive, so the glow hugs highlights instead of fogging the set
        bctx.filter = "brightness(0.5) contrast(4) saturate(1.15) blur(2px)";
        const sw = source.width || 0;
        const sh = source.height || 0;
        if (!sw || !sh) return;
        bctx.drawImage(source, 0, 0, sw, sh, 0, 0, buf.canvas.width, buf.canvas.height);
        bctx.filter = "none";
      } catch {
        return;
      }
    }
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = this.reduceMotion ? 0.18 : (this.quality === 0 ? 0.34 : this.quality === 1 ? 0.28 : 0.22);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(buf.canvas, 0, 0, this.width, this.height);
    ctx.restore();
  }

  /* ── impact response: directional smear, lens fringing, vignette pulse ─ */

  _impact(ctx) {
    const a = Math.min(1, this.aberration);
    const k = Math.min(1.6, this.kick);
    const w = this.width;
    const h = this.height;
    const buf = this.bloom && this.bloom.canvas;
    const cx = w * 0.5;
    const cy = h * 0.5;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    if (buf) {
      // 1. smooth bloom push, as before, but quieter: the lens breathes a
      //    little instead of exploding into streaks
      const push = Math.max(a * 0.7, k * 0.6);
      if (push > 0.01) {
        ctx.globalAlpha = Math.min(0.3, 0.06 * push);
        ctx.drawImage(buf, -w * 0.012, -h * 0.012, w * 1.024, h * 1.024);
        ctx.globalAlpha = Math.min(0.24, 0.045 * push);
        ctx.drawImage(buf, -w * 0.035, -h * 0.035, w * 1.07, h * 1.07);
      }

      // 2. directional smear: bright areas drag along the blow like a slow
      //    shutter drag on a real camera
      if (k > 0.03) {
        const ux = Math.cos(this.kickAngle);
        const uy = Math.sin(this.kickAngle);
        const steps = 5;
        for (let i = 1; i <= steps; i += 1) {
          const f = i / steps;
          const shift = f * 0.026 * k;
          ctx.globalAlpha = 0.055 * k * (1 - f * 0.75);
          ctx.drawImage(buf, ux * shift * w - w * 0.02, uy * shift * h - h * 0.02, w * 1.04, h * 1.04);
        }
      }

      // 3. chromatic fringing: highlights split into warm and cool copies
      //    along the axis of the blow, like a cheap lens under strain
      if (a > 0.04) {
        const ux = Math.cos(this.kickAngle + Math.PI / 2);
        const uy = Math.sin(this.kickAngle + Math.PI / 2);
        const off = 2 + 7 * a;
        ctx.globalAlpha = 0.11 * a;
        ctx.drawImage(buf, ux * off, uy * off, w, h);
        ctx.globalAlpha = 0.09 * a;
        ctx.drawImage(buf, -ux * off, -uy * off, w, h);
      }
    }

    // 4. exposure squeeze: corners darken for a frame as the iris closes
    const squeeze = Math.min(1, Math.max(a, k));
    if (squeeze > 0.02) {
      const grad = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.38, cx, cy, Math.hypot(w, h) * 0.62);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, `rgba(0,0,0,${(0.14 * squeeze).toFixed(3)})`);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  _rage(ctx) {
    const w = this.width;
    const h = this.height;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 7);
    ctx.save();
    ctx.globalCompositeOperation = "overlay";
    const grad = ctx.createRadialGradient(w / 2, h * 0.58, 20, w / 2, h * 0.58, Math.max(w, h) * 0.85);
    grad.addColorStop(0, `rgba(255,140,60,${(0.08 + 0.05 * pulse) * this.rage})`);
    grad.addColorStop(1, `rgba(255,50,0,${(0.3 + 0.14 * pulse) * this.rage})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  _flash(ctx) {
    const w = this.width;
    const h = this.height;
    ctx.save();
    ctx.globalAlpha = Math.min(0.4, this.flash * 0.62);
    ctx.fillStyle = "#fff6e2";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.min(0.28, this.flash * 0.5);
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.7);
    grad.addColorStop(0, "rgba(255,214,150,0.9)");
    grad.addColorStop(1, "rgba(255,180,110,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  _knockout(ctx) {
    const w = this.width;
    const h = this.height;
    ctx.save();
    ctx.globalCompositeOperation = "saturation";
    ctx.globalAlpha = 0.55 * this.ko;
    ctx.fillStyle = "#8c8c8c";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 0.14 * this.ko;
    ctx.fillStyle = "#070912";
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}
