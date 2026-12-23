/* Physical particle system.
 *
 * Impacts read as real contact instead of comic art: displaced dust, sweat
 * spray, cloth flecks, glowing debris, metal sparks, soft pressure rings and
 * short camera-lens flashes. Every soft shape is drawn from a cached sprite so
 * the gradients cost almost nothing per frame.
 */

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

const MAX = 520;
const SPRITE = 64;

function parseColor(color) {
  const text = String(color || "#ffffff").trim();
  if (text[0] === "#") {
    let hex = text.slice(1);
    if (hex.length === 3) {
      hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    const n = Number.parseInt(hex.slice(0, 6), 16);
    if (Number.isFinite(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const match = text.match(/rgba?\(([^)]+)\)/i);
  if (match) {
    const parts = match[1].split(",").map((part) => Number.parseFloat(part));
    if (parts.length >= 3) return [parts[0] | 0, parts[1] | 0, parts[2] | 0];
  }
  if (text.startsWith("rgb(")) return parseColor(text);
  return [255, 255, 255];
}

function rgba(color, alpha) {
  const [r, g, b] = parseColor(color);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r},${g},${b},${a.toFixed(3)})`;
}

export class Effects {
  constructor() {
    this.items = [];
    this.reduceMotion = false;
    this.showNumbers = true;
    this.time = 0;
    this._sprites = new Map();
  }

  clear() {
    this.items.length = 0;
  }

  _push(item) {
    if (this.items.length > MAX) this.items.shift();
    item.life = item.life ?? 0.6;
    item.age = 0;
    item.vx = item.vx ?? 0;
    item.vy = item.vy ?? 0;
    item.g = item.g ?? 0;
    item.rot = item.rot ?? 0;
    item.spin = item.spin ?? 0;
    item.drag = item.drag ?? 0;
    item.seed = item.seed ?? Math.random() * 100;
    this.items.push(item);
    return item;
  }

  /* ── cached soft sprites ─────────────────────────────────────────────── */

  _sprite(kind, color) {
    const key = `${kind}|${color}`;
    const cached = this._sprites.get(key);
    if (cached) return cached;
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = SPRITE;
    canvas.height = SPRITE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const r = SPRITE / 2;
    if (kind === "ring") {
      // soft pressure ring: clear core, bright shell, fully faded rim
      const grad = ctx.createRadialGradient(r, r, 0, r, r, r);
      grad.addColorStop(0, rgba(color, 0));
      grad.addColorStop(0.52, rgba(color, 0));
      grad.addColorStop(0.7, rgba(color, 0.95));
      grad.addColorStop(0.86, rgba(color, 0.32));
      grad.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, SPRITE, SPRITE);
    } else {
      // soft volumetric puff / light bloom
      const grad = ctx.createRadialGradient(r, r, 0, r, r, r);
      grad.addColorStop(0, rgba(color, 1));
      grad.addColorStop(0.32, rgba(color, 0.62));
      grad.addColorStop(0.62, rgba(color, 0.24));
      grad.addColorStop(0.85, rgba(color, 0.06));
      grad.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, SPRITE, SPRITE);
    }
    this._sprites.set(key, canvas);
    return canvas;
  }

  _drawSprite(ctx, kind, color, x, y, width, height, alpha) {
    const sprite = this._sprite(kind, color);
    if (!sprite) return false;
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.drawImage(sprite, x - width / 2, y - height / 2, width, height);
    return true;
  }

  /* ── emitters ────────────────────────────────────────────────────────── */

  impact(x, y, { power = 1, color = "#ffd166", angle = -Math.PI / 2 } = {}) {
    const p = Math.max(0.2, Math.min(3.4, power));
    const soft = this.reduceMotion;

    this.flash(x, y, { power: p, tint: "255,222,182" });

    // displaced dust: real contact pushes a puff of powder off the surface
    const puffs = soft ? 2 : Math.round(3 + p * 2.2);
    for (let i = 0; i < puffs; i += 1) {
      const a = angle + rand(-0.95, 0.95);
      const speed = rand(28, 120) * (0.55 + p * 0.45);
      this._push({
        type: "puff",
        x: x + rand(-4, 4),
        y: y + rand(-4, 4),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - rand(4, 26),
        g: -14,
        drag: 3.4,
        life: rand(0.5, 1.15),
        size: rand(15, 28) * (0.8 + p * 0.25),
        grow: 1.9,
        opacity: rand(0.16, 0.3) + Math.min(0.12, p * 0.04),
        color: "#d8cdbd",
      });
    }

    // perspiration spray flying with the blow
    if (!soft) this.sweat(x, y, angle, p);

    // airborne dust motes catching the hall light
    const motes = soft ? 3 : Math.round(6 + p * 4);
    for (let i = 0; i < motes; i += 1) {
      const a = angle + rand(-1.25, 1.25);
      const speed = rand(80, 340) * Math.min(1.7, 0.6 + p * 0.4);
      this._push({
        type: "mote",
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - rand(10, 42),
        g: 280,
        drag: 1.8,
        life: rand(0.35, 0.9),
        size: rand(0.7, 1.9) * (0.9 + p * 0.16),
        color: "#fff0d2",
      });
    }

    // cloth and surface flecks tumbling away
    if (!soft) {
      const flecks = Math.round(2 + p * 1.8);
      for (let i = 0; i < flecks; i += 1) {
        const a = angle + rand(-1.05, 1.05);
        const speed = rand(110, 400) * Math.min(1.6, 0.7 + p * 0.35);
        this._push({
          type: "debris",
          x: x + rand(-3, 3),
          y: y + rand(-3, 3),
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - rand(16, 70),
          g: 1150,
          drag: 1.5,
          life: rand(0.4, 0.85),
          size: rand(1.3, 3.2),
          color: pick(["#3a3038", "#55483f", "#2b2f3a", "#6b5b4c"]),
          spin: rand(-16, 16),
          rot: rand(0, TAU),
        });
      }
    }

    // air only visibly ripples on a truly massive blow
    if (p > 2.8) this.shockwave(x, y, "rgba(255,238,212,0.42)");
  }

  /** Short additive core flash, like a light hitting the lens for a moment. */
  flash(x, y, { power = 1, tint = "255,214,150" } = {}) {
    this._push({
      type: "flash",
      x,
      y,
      life: 0.085 + Math.min(0.06, power * 0.022),
      size: 11 + power * 10,
      color: `rgb(${tint})`,
      streak: power > 1.4 ? 1 : 0,
      power,
    });
  }

  /** Thin air streaks dragged behind fast contact. */
  streaks(x, y, { angle = 0, power = 1, color = "rgba(255,240,210,0.7)" } = {}) {
    const count = this.reduceMotion ? 2 : Math.round(3 + power * 2);
    for (let i = 0; i < count; i += 1) {
      const a = angle + rand(-1.3, 1.3);
      this._push({
        type: "streak",
        x,
        y,
        rot: a,
        len: rand(26, 66) * Math.min(1.6, power),
        size: rand(1, 2.4),
        color,
        life: rand(0.12, 0.26),
      });
    }
  }

  /** Clear, glossy droplets of sweat thrown off the skin. */
  sweat(x, y, angle = -Math.PI / 2, power = 1) {
    const count = this.reduceMotion ? 3 : Math.round(5 + power * 3.5);
    for (let i = 0; i < count; i += 1) {
      const a = angle + rand(-0.85, 0.85);
      const speed = rand(120, 430) * Math.min(1.5, 0.65 + power * 0.35);
      this._push({
        type: "sweat",
        x: x + rand(-5, 5),
        y: y + rand(-5, 5),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - rand(8, 44),
        g: 1250,
        drag: 2.1,
        life: rand(0.32, 0.72),
        size: rand(1.1, 2.5),
        opacity: rand(0.5, 0.85),
      });
    }
  }

  dust(x, y, count = 8) {
    const n = Math.max(1, Math.round(count));
    for (let i = 0; i < n; i += 1) {
      this._push({
        type: "puff",
        x: x + rand(-16, 16),
        y: y + rand(-5, 5),
        vx: rand(-70, 70),
        vy: rand(-40, -4),
        g: -8,
        drag: 2.8,
        life: rand(0.55, 1.25),
        size: rand(10, 23),
        grow: 2.1,
        opacity: rand(0.14, 0.3),
        color: "#cfc4b2",
      });
    }
    const motes = Math.max(1, Math.round(n * 0.5));
    for (let i = 0; i < motes; i += 1) {
      this._push({
        type: "mote",
        x: x + rand(-14, 14),
        y: y + rand(-4, 4),
        vx: rand(-70, 70),
        vy: rand(-60, -10),
        g: 200,
        drag: 2,
        life: rand(0.4, 0.9),
        size: rand(0.6, 1.6),
        color: "#f2e6d0",
      });
    }
  }

  shockwave(x, y, color = "#ffe0a0") {
    for (let i = 0; i < 2; i += 1) {
      this._push({
        type: "ring",
        x,
        y,
        life: 0.4 + i * 0.16,
        size: 8 + i * 10,
        growth: 290 + i * 130,
        color: rgba(color, 0.5 - i * 0.16),
        additive: true,
        alpha: 0.7 - i * 0.22,
      });
    }
  }

  /** A thin, slightly curved cut with a fine red line under the bright edge. */
  cut(x, y, angle = 0, power = 1) {
    this._push({
      type: "cut",
      x,
      y,
      rot: angle,
      life: 0.22,
      size: 2 + Math.min(1.8, power) * 1.2,
      width: 30 + power * 24,
    });
    for (let i = 0; i < 3; i += 1) {
      this._push({
        type: "spark",
        x,
        y,
        vx: Math.cos(angle + rand(-0.6, 0.6)) * rand(140, 340),
        vy: Math.sin(angle + rand(-0.6, 0.6)) * rand(140, 340),
        g: 800,
        life: rand(0.14, 0.3),
        size: rand(1, 2.2),
        color: "#fff2d0",
        drag: 3,
      });
    }
  }

  /** Metal-on-metal shower for pans, bells and anvils. */
  sparks(x, y, angle = -Math.PI / 2, power = 1, count = 10) {
    for (let i = 0; i < count; i += 1) {
      const a = angle + rand(-1.2, 1.2);
      const speed = rand(170, 600) * Math.min(1.8, power);
      this._push({
        type: "spark",
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        g: 980,
        life: rand(0.18, 0.48),
        size: rand(1, 2.6),
        color: pick(["#fff3c4", "#ffd166", "#ffb347"]),
        drag: 2.1,
      });
    }
  }

  smoke(x, y, count = 6) {
    for (let i = 0; i < count; i += 1) {
      this._push({
        type: "puff",
        x: x + rand(-20, 20),
        y: y + rand(-14, 14),
        vx: rand(-50, 50),
        vy: rand(-95, -24),
        g: -26,
        drag: 1.8,
        life: rand(0.6, 1.25),
        size: rand(14, 28),
        grow: 2.3,
        opacity: rand(0.18, 0.34),
        color: "#4a4750",
      });
    }
  }

  zap(x, y, targetX, targetY) {
    this._push({
      type: "bolt",
      x,
      y,
      x2: targetX,
      y2: targetY,
      life: 0.15,
      color: "#bfeaff",
      seed: Math.random() * 1000,
    });
    for (let i = 0; i < 7; i += 1) {
      this._push({
        type: "spark",
        x: targetX + rand(-7, 7),
        y: targetY + rand(-7, 7),
        vx: rand(-240, 240),
        vy: rand(-280, 100),
        g: 520,
        life: rand(0.18, 0.42),
        size: rand(1, 2.4),
        color: "#c8efff",
        drag: 1.8,
      });
    }
  }

  /** Dark, glossy droplets with a soft mist on heavy hits; kept tasteful. */
  splatter(x, y, count = 5) {
    for (let i = 0; i < count; i += 1) {
      const a = rand(-Math.PI * 0.92, Math.PI * 0.92);
      const speed = rand(110, 320);
      this._push({
        type: "blood",
        x: x + rand(-4, 4),
        y: y + rand(-4, 4),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 60,
        g: 1250,
        drag: 1.6,
        life: rand(0.3, 0.62),
        size: rand(1.3, 3.4),
        color: pick(["#8f1226", "#a8162c", "#6f0e1f"]),
      });
    }
    const mist = this.reduceMotion ? 1 : Math.max(1, Math.round(count / 3));
    for (let i = 0; i < mist; i += 1) {
      this._push({
        type: "mist",
        x: x + rand(-6, 6),
        y: y + rand(-6, 6),
        vx: rand(-50, 50),
        vy: rand(-60, -10),
        g: 120,
        drag: 2.6,
        life: rand(0.25, 0.5),
        size: rand(7, 14),
        grow: 2.2,
        opacity: rand(0.1, 0.2),
        color: "#8f1226",
      });
    }
  }

  foam(x, y) {
    for (let i = 0; i < 18; i += 1) {
      this._push({
        type: "foam",
        x: x + rand(-14, 14),
        y: y + rand(-14, 14),
        vx: rand(-140, 140),
        vy: rand(-190, -20),
        g: 160,
        drag: 2.2,
        life: rand(0.5, 1.1),
        size: rand(4, 12),
        color: "#eaf8ff",
      });
    }
    this._push({
      type: "ring",
      x,
      y,
      life: 0.36,
      size: 8,
      growth: 200,
      color: "rgba(216,244,255,0.7)",
      additive: true,
      alpha: 0.6,
    });
  }

  confetti(x, y, count = 28) {
    const colors = ["#ffd166", "#ff6b6b", "#4da3ff", "#3ddc97", "#a06bff", "#fff"];
    for (let i = 0; i < count; i += 1) {
      this._push({
        type: "confetti",
        x: x + rand(-40, 40),
        y: y + rand(-20, 20),
        vx: rand(-220, 220),
        vy: rand(-460, -120),
        g: 720,
        life: rand(0.9, 1.7),
        size: rand(4, 9),
        color: pick(colors),
        spin: rand(-10, 10),
        rot: rand(0, TAU),
        drag: 0.6,
      });
    }
  }

  coin(x, y) {
    for (let i = 0; i < 5; i += 1) {
      this._push({
        type: "coin",
        x: x + rand(-16, 16),
        y: y + rand(-8, 8),
        vx: rand(-60, 60),
        vy: rand(-230, -140),
        g: 380,
        life: rand(0.55, 0.9),
        size: rand(7, 11),
        color: "#ffd54a",
        spin: rand(-6, 6),
      });
    }
  }

  word(x, y, text, { color = "#fff", size = 22, life = 0.9, vy = -150, weight = 900 } = {}) {
    this._push({ type: "word", x, y, text, color, size, weight, vy, life, drag: 1.2 });
  }

  damageNumber(x, y, value, { crit = false } = {}) {
    if (!this.showNumbers) return;
    this._push({
      type: "number",
      x: x + rand(-12, 12),
      y,
      text: crit ? `CRIT ${Math.round(value)}` : String(Math.round(value)),
      color: crit ? "#ffde59" : "#ffffff",
      size: crit ? 30 : 21,
      vy: crit ? -210 : -160,
      life: crit ? 1.1 : 0.85,
      drag: 1.5,
      shadow: crit ? "#ff7a1a" : "rgba(0,0,0,0.55)",
      crit,
    });
  }

  /* ── simulation ──────────────────────────────────────────────────────── */

  update(dt) {
    this.time += dt;
    const list = this.items;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const p = list[i];
      p.age += dt;
      if (p.age >= p.life) {
        list.splice(i, 1);
        continue;
      }
      p.vy += p.g * dt;
      if (p.drag) {
        const damp = 1 - Math.min(0.95, p.drag * dt);
        p.vx *= damp;
        p.vy *= damp;
      }
      if (p.type === "puff" || p.type === "mist") {
        // slow curling drift so dust never rises in a straight line
        p.vx += Math.sin(p.age * 5 + p.seed) * 26 * dt;
      }
      if (p.type === "sweat" || p.type === "blood") {
        p.rot = Math.atan2(p.vy, p.vx);
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
    }
  }

  draw(ctx) {
    for (const p of this.items) {
      const t = p.age / p.life;
      const base = Math.pow(1 - t, 1.25);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, base));
      ctx.globalCompositeOperation = "source-over";
      switch (p.type) {
        case "spark": {
          const speed = Math.hypot(p.vx, p.vy) || 1;
          const nx = p.vx / speed;
          const ny = p.vy / speed;
          const len = Math.min(38, Math.max(5, speed * 0.045));
          const tailX = p.x - nx * len;
          const tailY = p.y - ny * len;
          ctx.lineCap = "round";
          ctx.globalCompositeOperation = "lighter";
          const grad = ctx.createLinearGradient(p.x, p.y, tailX, tailY);
          grad.addColorStop(0, rgba(p.color, 1));
          grad.addColorStop(0.35, rgba(p.color, 0.55));
          grad.addColorStop(1, rgba(p.color, 0));
          ctx.strokeStyle = grad;
          ctx.lineWidth = p.size * (1 - t * 0.45);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(tailX, tailY);
          ctx.stroke();
          // white-hot head
          ctx.globalAlpha = Math.max(0, base * 0.9);
          ctx.fillStyle = "rgba(255,252,238,0.95)";
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.5, 0, TAU);
          ctx.fill();
          break;
        }
        case "flash": {
          const fade = Math.pow(1 - t, 2.2);
          const r = p.size * (1 + t * 1.4);
          ctx.globalCompositeOperation = "lighter";
          if (this._drawSprite(ctx, "soft", p.color, p.x, p.y, r * 2.1, r * 2.1, fade * 0.5)) break;
          ctx.globalAlpha = fade * 0.7;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r * 0.5, 0, TAU);
          ctx.fill();
          if (p.streak) {
            // anamorphic lens glint on a heavy hit
            ctx.globalAlpha = fade * 0.22;
            ctx.globalCompositeOperation = "lighter";
            const w = r * 5.2;
            const grad = ctx.createLinearGradient(p.x - w, p.y, p.x + w, p.y);
            grad.addColorStop(0, "rgba(255,236,200,0)");
            grad.addColorStop(0.5, "rgba(255,244,220,0.9)");
            grad.addColorStop(1, "rgba(255,236,200,0)");
            ctx.fillStyle = grad;
            ctx.fillRect(p.x - w, p.y - 1.1, w * 2, 2.2);
          }
          break;
        }
        case "streak": {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalCompositeOperation = "lighter";
          ctx.lineCap = "round";
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size * (1 - t * 0.6);
          ctx.beginPath();
          ctx.moveTo(p.len * 0.28, 0);
          ctx.lineTo(p.len * (0.7 + t * 0.5), 0);
          ctx.stroke();
          break;
        }
        case "ring": {
          const r = p.size + t * p.growth;
          const alpha = (1 - t) * (1 - t) * (p.alpha ?? 0.75);
          if (p.additive) ctx.globalCompositeOperation = "lighter";
          if (!this._drawSprite(ctx, "ring", p.color, p.x, p.y, r * 2, r * 2, alpha)) break;
          break;
        }
        case "puff":
        case "mist": {
          const size = p.size * (1 + t * (p.grow ?? 1.8));
          const alpha = p.opacity * Math.min(1, p.age / 0.045) * Math.pow(1 - t, 1.35);
          this._drawSprite(ctx, "soft", p.color, p.x, p.y, size, size, alpha);
          break;
        }
        case "foam": {
          const size = p.size * (1 + t * 1.6);
          const alpha = 0.85 * Math.pow(1 - t, 1.3);
          if (this._drawSprite(ctx, "soft", p.color, p.x, p.y, size, size, alpha)) break;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, size * 0.4, 0, TAU);
          ctx.fill();
          break;
        }
        case "mote": {
          const twinkle = 0.55 + 0.45 * Math.sin(p.age * 34 + p.seed);
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = Math.max(0, base * twinkle * 0.8);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, TAU);
          ctx.fill();
          break;
        }
        case "debris": {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          // fake a tumbling flat flake by squashing one axis over time
          ctx.scale(Math.max(0.25, Math.abs(Math.cos(p.rot * 1.7))), 1);
          ctx.globalAlpha = Math.max(0, base);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size, -p.size * 0.45, p.size * 2, p.size * 0.9);
          ctx.fillStyle = "rgba(255,235,210,0.22)";
          ctx.fillRect(-p.size, -p.size * 0.45, p.size * 2, p.size * 0.28);
          break;
        }
        case "sweat": {
          const stretch = 1 + Math.min(1.6, Math.hypot(p.vx, p.vy) / 420);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = Math.max(0, base * p.opacity);
          ctx.fillStyle = "rgba(214,238,255,0.72)";
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * stretch, p.size * 0.78, 0, 0, TAU);
          ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.9)";
          ctx.beginPath();
          ctx.ellipse(p.size * 0.3 * stretch, -p.size * 0.22, p.size * 0.42, p.size * 0.2, 0, 0, TAU);
          ctx.fill();
          break;
        }
        case "blood": {
          const stretch = 1 + Math.min(1.8, Math.hypot(p.vx, p.vy) / 300);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = Math.max(0, base);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * stretch, p.size * 0.72, 0, 0, TAU);
          ctx.fill();
          ctx.fillStyle = "rgba(255,200,200,0.5)";
          ctx.beginPath();
          ctx.ellipse(p.size * 0.32 * stretch, -p.size * 0.2, p.size * 0.3, p.size * 0.16, 0, 0, TAU);
          ctx.fill();
          break;
        }
        case "cut": {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.lineCap = "round";
          const grad = ctx.createLinearGradient(-p.width, 0, p.width, 0);
          grad.addColorStop(0, "rgba(255,248,225,0)");
          grad.addColorStop(0.5, "rgba(255,250,238,0.96)");
          grad.addColorStop(1, "rgba(255,248,225,0)");
          ctx.globalCompositeOperation = "lighter";
          ctx.strokeStyle = grad;
          ctx.lineWidth = p.size * 0.55;
          ctx.beginPath();
          ctx.moveTo(-p.width, 0);
          ctx.lineTo(p.width, 0);
          ctx.stroke();
          ctx.globalCompositeOperation = "source-over";
          ctx.strokeStyle = rgba("#8f1226", 0.5 * (1 - t));
          ctx.lineWidth = p.size * 0.9;
          ctx.beginPath();
          ctx.moveTo(-p.width * 0.72, p.size * 0.55);
          ctx.lineTo(p.width * 0.72, p.size * 0.55);
          ctx.stroke();
          break;
        }
        case "confetti": {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
          break;
        }
        case "coin": {
          ctx.translate(p.x, p.y);
          const squish = Math.abs(Math.cos(p.rot));
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * (0.35 + squish * 0.65), p.size, 0, 0, TAU);
          ctx.fillStyle = p.color;
          ctx.fill();
          ctx.strokeStyle = "#b8860b";
          ctx.lineWidth = 1.4;
          ctx.stroke();
          break;
        }
        case "number": {
          const pop = t < 0.16 ? 0.7 + (t / 0.16) * 0.42 : 1.12 - (t - 0.16) * 0.14;
          ctx.translate(p.x, p.y);
          ctx.scale(pop, pop);
          ctx.rotate((1 - Math.min(1, t * 3)) * (p.crit ? -0.1 : -0.04));
          ctx.font = `900 ${p.size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
          ctx.textAlign = "center";
          ctx.lineWidth = 5;
          ctx.strokeStyle = "rgba(8,10,18,0.8)";
          ctx.strokeText(p.text, 0, 0);
          if (p.crit) {
            ctx.shadowColor = p.shadow;
            ctx.shadowBlur = 18;
          }
          const fill = ctx.createLinearGradient(0, -p.size * 0.8, 0, p.size * 0.5);
          fill.addColorStop(0, "#ffffff");
          fill.addColorStop(0.55, p.color);
          fill.addColorStop(1, p.crit ? "#ff8a2e" : "#ffc36b");
          ctx.fillStyle = fill;
          ctx.fillText(p.text, 0, 0);
          ctx.shadowBlur = 0;
          if (p.crit) {
            ctx.globalAlpha = base * 0.6;
            ctx.fillStyle = "#ff9d2e";
            ctx.font = `900 ${p.size * 1.3}px system-ui, sans-serif`;
            ctx.fillText("!", ctx.measureText(p.text).width / 2 + 9, 0);
          }
          break;
        }
        case "word": {
          const pop = t < 0.2 ? 0.7 + (t / 0.2) * 0.35 : 1.05 - (t - 0.2) * 0.06;
          ctx.translate(p.x, p.y);
          ctx.scale(pop, pop);
          ctx.font = `${p.weight} ${p.size}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = "center";
          ctx.lineWidth = 5;
          ctx.strokeStyle = "rgba(8,10,18,0.7)";
          ctx.strokeText(p.text, 0, 0);
          ctx.fillStyle = p.color;
          ctx.fillText(p.text, 0, 0);
          break;
        }
        case "bolt": {
          ctx.globalCompositeOperation = "lighter";
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          // soft plasma halo first, white core second
          for (let pass = 0; pass < 2; pass += 1) {
            ctx.strokeStyle = pass === 0 ? rgba(p.color, 0.35) : "#ffffff";
            ctx.lineWidth = pass === 0 ? 9 : 2.2;
            ctx.shadowColor = p.color;
            ctx.shadowBlur = pass === 0 ? 20 : 10;
            ctx.beginPath();
            const segments = 8;
            ctx.moveTo(p.x, p.y);
            for (let i = 1; i <= segments; i += 1) {
              const f = i / segments;
              const nx = p.x + (p.x2 - p.x) * f + (i < segments ? Math.sin(p.seed + i * 2.7) * 24 : 0);
              const ny = p.y + (p.y2 - p.y) * f + (i < segments ? Math.cos(p.seed + i * 3.1) * 18 : 0);
              ctx.lineTo(nx, ny);
            }
            ctx.stroke();
          }
          ctx.shadowBlur = 0;
          break;
        }
        case "swipe": {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.arc(0, 0, p.radius, -0.9, 0.9);
          ctx.stroke();
          break;
        }
        default:
          break;
      }
      ctx.restore();
    }
  }
}
