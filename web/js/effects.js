/* Physical particle effects: dust puffs, sparks, debris, droplets and smoke.
 * Kept deliberately non-neon: no cartoon stars, no glowing shock rings.
 */

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

const MAX = 420;

const SPARK_COLORS = ["#fff4d2", "#ffe3a6", "#ffc978", "#fff9ea"];
const DUST_COLORS = ["#d8c9b4", "#c9b9a2", "#b8a892", "#e2d6c4"];
const DEBRIS_COLORS = ["#8a7c69", "#6f6657", "#a89680", "#5c5347"];

function parseRgb(color) {
  const text = String(color || "").trim();
  if (text[0] === "#") {
    const hex = text.slice(1);
    if (hex.length === 3) {
      return [parseInt(hex[0] + hex[0], 16), parseInt(hex[1] + hex[1], 16), parseInt(hex[2] + hex[2], 16)];
    }
    if (hex.length >= 6) {
      return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
    }
  }
  const match = text.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (match) return [Number(match[1]), Number(match[2]), Number(match[3])];
  return [215, 205, 190];
}

export class Effects {
  constructor() {
    this.items = [];
    this.reduceMotion = false;
    this.showNumbers = true;
    this._sprites = new Map();
  }

  clear() {
    this.items.length = 0;
  }

  _push(item) {
    if (this.items.length >= MAX) this.items.shift();
    item.life = item.life ?? 0.6;
    item.age = 0;
    item.vx = item.vx ?? 0;
    item.vy = item.vy ?? 0;
    item.g = item.g ?? 0;
    item.rot = item.rot ?? 0;
    item.spin = item.spin ?? 0;
    item.drag = item.drag ?? 0;
    this.items.push(item);
    return item;
  }

  /** Soft irregular puff sprite, cached per colour. */
  _puff(color) {
    if (this._sprites.has(color)) return this._sprites.get(color);
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx || !ctx.createRadialGradient) {
      this._sprites.set(color, null);
      return null;
    }
    const [r, g, b] = parseRgb(color);
    const blob = (cx, cy, radius) => {
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      grad.addColorStop(0, `rgba(${r},${g},${b},0.82)`);
      grad.addColorStop(0.45, `rgba(${r},${g},${b},0.36)`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      ctx.fill();
    };
    blob(32, 32, 27);
    blob(23, 25, 17);
    blob(43, 37, 16);
    blob(28, 43, 15);
    this._sprites.set(color, canvas);
    return canvas;
  }

  /* ── emitters ────────────────────────────────────────────────────────── */

  impact(x, y, { power = 1, color = "#ffd166", angle = -Math.PI / 2 } = {}) {
    const p = Math.max(0.25, power);
    const rm = this.reduceMotion;
    const count = rm ? 3 : Math.round(4 + p * 3);

    // sharp hot sparks thrown along the weapon's travel
    for (let i = 0; i < count; i += 1) {
      const a = angle + rand(-0.95, 0.95);
      const speed = rand(160, 520) * Math.min(1.7, 0.75 + p * 0.35);
      this._push({
        type: "spark",
        x: x + rand(-3, 3),
        y: y + rand(-3, 3),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        g: 1250,
        drag: 2.8,
        life: rand(0.15, 0.36),
        size: rand(1, 2.4),
        color: pick(SPARK_COLORS),
        trail: rand(0.012, 0.022),
      });
    }

    // soft dust kicked out behind the contact point
    const puffs = rm ? 2 : Math.round(3 + p * 1.6);
    for (let i = 0; i < puffs; i += 1) {
      const a = angle + rand(-1.25, 1.25);
      const speed = rand(26, 120) * Math.min(1.5, 0.7 + p * 0.3);
      this._push({
        type: "puff",
        x: x + rand(-7, 7) + Math.cos(angle) * 4,
        y: y + rand(-7, 7) + Math.sin(angle) * 4,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - rand(4, 26),
        g: 20,
        drag: 2.3,
        life: rand(0.34, 0.68),
        size: rand(8, 16) * Math.min(1.5, 0.8 + p * 0.2),
        grow: rand(20, 46),
        alpha: rand(0.34, 0.56),
        color: pick(DUST_COLORS),
      });
    }

    // tiny hard debris chips
    const chips = rm ? 2 : Math.round(2 + p * 1.5);
    const chipPalette = [color, ...DEBRIS_COLORS];
    for (let i = 0; i < chips; i += 1) {
      const a = angle + rand(-1.15, 1.15);
      const speed = rand(120, 380) * Math.min(1.5, 0.75 + p * 0.3);
      this._push({
        type: "chip",
        x: x + rand(-4, 4),
        y: y + rand(-4, 4),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - rand(20, 80),
        g: 1500,
        drag: 1.5,
        life: rand(0.28, 0.62),
        size: rand(1.6, 4),
        rot: rand(0, TAU),
        spin: rand(-14, 14),
        color: pick(chipPalette),
        alpha: rand(0.55, 0.85),
      });
    }

    // a few pale sweat/oil droplets on heavier hits
    if (p > 0.55) {
      const drops = rm ? 1 : Math.round(1 + p);
      for (let i = 0; i < drops; i += 1) {
        const a = angle + rand(-1.35, 1.35);
        const speed = rand(90, 280);
        this._push({
          type: "drop",
          x: x + rand(-5, 5),
          y: y + rand(-5, 5),
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - rand(10, 60),
          g: 1100,
          drag: 2.1,
          life: rand(0.24, 0.46),
          size: rand(1.2, 2.4),
          color: "rgba(224,240,255,0.85)",
          alpha: 0.8,
        });
      }
    }

    // short-lived contact haze; replaces the old neon ring and cartoon stars
    this._push({
      type: "puff",
      x,
      y,
      vx: Math.cos(angle) * 20,
      vy: Math.sin(angle) * 20,
      life: 0.18,
      size: 9 + Math.min(10, p * 3.5),
      grow: 48,
      alpha: 0.26,
      color: pick(DUST_COLORS),
    });

    if (p > 2.6 && !rm) this.shockwave(x, y, "#e7d6b8");
  }

  dust(x, y, count = 8) {
    const amount = this.reduceMotion ? Math.ceil(count * 0.5) : count;
    for (let i = 0; i < amount; i += 1) {
      this._push({
        type: "puff",
        x: x + rand(-14, 14),
        y: y + rand(-6, 4),
        vx: rand(-85, 85),
        vy: rand(-64, -8),
        g: 12,
        drag: 2,
        life: rand(0.42, 0.9),
        size: rand(8, 16),
        grow: rand(16, 34),
        alpha: rand(0.28, 0.5),
        color: pick(DUST_COLORS),
      });
    }
  }

  /** A muted low-alpha dust ring, not a glowing shockwave. */
  shockwave(x, y, color = "#e6d6bd") {
    this._push({
      type: "ring",
      x,
      y,
      life: 0.36,
      size: 10,
      growth: 250,
      color,
      width: 2.2,
      alpha: 0.24,
    });
    const puffs = this.reduceMotion ? 3 : 6;
    for (let i = 0; i < puffs; i += 1) {
      const a = (i / puffs) * TAU + rand(-0.3, 0.3);
      const speed = rand(80, 210);
      this._push({
        type: "puff",
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed * 0.72,
        g: 14,
        drag: 2.6,
        life: rand(0.32, 0.58),
        size: rand(8, 15),
        grow: rand(22, 38),
        alpha: rand(0.2, 0.34),
        color: pick(DUST_COLORS),
      });
    }
  }

  /** Thin pale slash with a few tiny droplets — no glow. */
  cut(x, y, angle = 0, power = 1) {
    this._push({
      type: "cut",
      x,
      y,
      rot: angle,
      life: 0.17,
      size: 1.3 + Math.min(1.4, power) * 0.8,
      width: 22 + Math.min(1.6, power) * 18,
      alpha: 0.8,
      color: "#fff6e2",
    });
    for (let i = 0; i < 3; i += 1) {
      const a = angle + rand(-0.8, 0.8);
      const speed = rand(100, 290);
      this._push({
        type: "spark",
        x: x + rand(-6, 6),
        y: y + rand(-6, 6),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        g: 1000,
        drag: 2.6,
        life: rand(0.12, 0.26),
        size: rand(0.8, 1.6),
        color: "#fff2d6",
        trail: 0.014,
      });
    }
    this._push({
      type: "drop",
      x: x + rand(-4, 4),
      y: y + rand(-4, 4),
      vx: Math.cos(angle + 1.3) * rand(40, 120),
      vy: Math.sin(angle + 1.3) * rand(40, 120) - 20,
      g: 900,
      life: 0.38,
      size: rand(1.1, 2),
      color: "rgba(176,40,52,0.72)",
      alpha: 0.7,
    });
  }

  /** Metal-on-metal shower for pans, bells and anvils. */
  sparks(x, y, angle = -Math.PI / 2, power = 1, count = 10) {
    const n = this.reduceMotion ? Math.ceil(count * 0.5) : count;
    for (let i = 0; i < n; i += 1) {
      const a = angle + rand(-1.05, 1.05);
      const speed = rand(150, 520) * Math.min(1.6, 0.7 + power * 0.35);
      this._push({
        type: "spark",
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        g: 1300,
        drag: 2.5,
        life: rand(0.15, 0.36),
        size: rand(0.9, 2.2),
        color: pick(SPARK_COLORS),
        trail: rand(0.012, 0.02),
      });
    }
    // one or two slow glowing chips that tumble down
    const chips = this.reduceMotion ? 1 : 2;
    for (let i = 0; i < chips; i += 1) {
      const a = angle + rand(-0.8, 0.8);
      this._push({
        type: "chip",
        x,
        y,
        vx: Math.cos(a) * rand(60, 170),
        vy: Math.sin(a) * rand(60, 170) - 50,
        g: 1400,
        drag: 1.2,
        life: rand(0.35, 0.6),
        size: rand(1.4, 2.6),
        rot: rand(0, TAU),
        spin: rand(-12, 12),
        color: "#d9b27a",
        alpha: 0.8,
      });
    }
  }

  smoke(x, y, count = 6) {
    const n = this.reduceMotion ? Math.ceil(count * 0.5) : count;
    for (let i = 0; i < n; i += 1) {
      this._push({
        type: "puff",
        x: x + rand(-16, 16),
        y: y + rand(-12, 12),
        vx: rand(-42, 42),
        vy: rand(-70, -18),
        g: -18,
        drag: 1.7,
        life: rand(0.55, 1.05),
        size: rand(9, 18),
        grow: rand(22, 40),
        alpha: rand(0.24, 0.4),
        color: pick(["#5c5b60", "#6a686c", "#777369", "#4f4e54"]),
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
      life: 0.13,
      color: "#d7ebff",
      seed: Math.random() * 1000,
    });
    const n = this.reduceMotion ? 3 : 5;
    for (let i = 0; i < n; i += 1) {
      this._push({
        type: "spark",
        x: targetX + rand(-6, 6),
        y: targetY + rand(-6, 6),
        vx: rand(-190, 190),
        vy: rand(-240, 70),
        g: 900,
        drag: 2.4,
        life: rand(0.15, 0.34),
        size: rand(1, 2),
        color: pick(["#e8f4ff", "#b9dcff", "#fff4d6"]),
        trail: 0.014,
      });
    }
  }

  /** Small stylised droplets on heavy/repeated hits; never neon. */
  splatter(x, y, count = 5) {
    const n = this.reduceMotion ? Math.ceil(count * 0.5) : count;
    for (let i = 0; i < n; i += 1) {
      const a = rand(-Math.PI * 0.94, Math.PI * 0.94);
      const speed = rand(90, 290);
      this._push({
        type: "drop",
        x: x + rand(-4, 4),
        y: y + rand(-4, 4),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 55,
        g: 1250,
        drag: 1.8,
        life: rand(0.28, 0.58),
        size: rand(1.6, 4),
        color: pick(["#8f1d30", "#a8243a", "#b93145", "#7d1728"]),
        alpha: rand(0.72, 0.92),
      });
    }
  }

  foam(x, y) {
    const n = this.reduceMotion ? 8 : 16;
    for (let i = 0; i < n; i += 1) {
      this._push({
        type: "puff",
        x: x + rand(-12, 12),
        y: y + rand(-12, 12),
        vx: rand(-95, 95),
        vy: rand(-135, -18),
        g: 40,
        drag: 2.2,
        life: rand(0.42, 0.95),
        size: rand(4, 9),
        grow: 10,
        alpha: rand(0.42, 0.68),
        color: pick(["#eef6f7", "#dbe8ea", "#cddfe2", "#f7fbfb"]),
      });
    }
    for (let i = 0; i < 4; i += 1) {
      const a = rand(0, TAU);
      this._push({
        type: "drop",
        x: x + rand(-6, 6),
        y: y + rand(-6, 6),
        vx: Math.cos(a) * rand(40, 150),
        vy: Math.sin(a) * rand(40, 150) - 30,
        g: 800,
        drag: 2.2,
        life: rand(0.25, 0.45),
        size: rand(1, 2),
        color: "rgba(225,240,242,0.8)",
        alpha: 0.75,
      });
    }
  }

  confetti(x, y, count = 28) {
    const colors = ["#e8c86a", "#d97b6c", "#6f9bd1", "#6fc29a", "#a58bd6", "#f2efe6"];
    for (let i = 0; i < count; i += 1) {
      this._push({
        type: "confetti",
        x: x + rand(-40, 40),
        y: y + rand(-20, 20),
        vx: rand(-200, 200),
        vy: rand(-420, -110),
        g: 760,
        life: rand(0.9, 1.6),
        size: rand(4, 8),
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
        g: 420,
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
      color: crit ? "#ffe28a" : "#ffffff",
      size: crit ? 30 : 21,
      vy: crit ? -200 : -155,
      life: crit ? 1.05 : 0.82,
      drag: 1.5,
      shadow: crit ? "rgba(120,54,0,0.65)" : "rgba(0,0,0,0.55)",
      crit,
    });
  }

  /* ── simulation ──────────────────────────────────────────────────────── */

  update(dt) {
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
        const damp = Math.exp(-Math.min(8, p.drag * dt));
        p.vx *= damp;
        p.vy *= damp;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.grow) p.size += p.grow * dt;
      p.rot += p.spin * dt;
    }
  }

  draw(ctx) {
    for (const p of this.items) {
      const t = p.age / p.life;
      ctx.save();
      switch (p.type) {
        case "puff": {
          const alpha = Math.max(0, Math.pow(1 - t, 1.5) * (p.alpha ?? 0.35));
          ctx.globalAlpha = alpha;
          const sprite = this._puff(p.color);
          if (sprite) {
            ctx.drawImage(sprite, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
          } else {
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * 0.8, 0, TAU);
            ctx.fill();
          }
          break;
        }
        case "spark": {
          ctx.globalAlpha = Math.max(0, Math.pow(1 - t, 1.1));
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * (p.trail || 0.016), p.y - p.vy * (p.trail || 0.016));
          ctx.stroke();
          break;
        }
        case "chip": {
          ctx.globalAlpha = Math.max(0, (1 - t) * (p.alpha ?? 0.75));
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size, -p.size * 0.55, p.size * 2, p.size * 1.1);
          break;
        }
        case "drop": {
          ctx.globalAlpha = Math.max(0, (1 - t) * (p.alpha ?? 0.8));
          ctx.translate(p.x, p.y);
          ctx.rotate(Math.atan2(p.vy, p.vx));
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * 1.8, p.size, 0, 0, TAU);
          ctx.fill();
          break;
        }
        case "ring": {
          const r = p.size + t * p.growth;
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = Math.max(0, Math.pow(1 - t, 1.4) * (p.alpha ?? 0.25));
          ctx.lineWidth = Math.max(0.5, p.width * (1 - t));
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, TAU);
          ctx.stroke();
          break;
        }
        case "confetti": {
          ctx.globalAlpha = Math.max(0, 1 - t * t);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
          break;
        }
        case "coin": {
          ctx.globalAlpha = Math.max(0, 1 - t * t);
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
          ctx.globalAlpha = Math.max(0, 1 - t * t);
          ctx.font = `900 ${p.size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
          ctx.textAlign = "center";
          ctx.lineWidth = 4;
          ctx.strokeStyle = "rgba(10,12,20,0.75)";
          ctx.strokeText(p.text, p.x, p.y);
          ctx.fillStyle = p.color;
          ctx.fillText(p.text, p.x, p.y);
          break;
        }
        case "cut": {
          ctx.globalAlpha = Math.max(0, (1 - t) * (p.alpha ?? 0.8));
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.lineCap = "round";
          ctx.strokeStyle = p.color || "rgba(255,246,226,0.9)";
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(-p.width, 0);
          ctx.lineTo(p.width, 0);
          ctx.stroke();
          break;
        }
        case "word": {
          ctx.globalAlpha = Math.max(0, 1 - t * t);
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
          ctx.globalAlpha = Math.max(0, Math.pow(1 - t, 0.8));
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 2;
          ctx.lineCap = "round";
          ctx.beginPath();
          const segments = 6;
          let sx = p.x;
          let sy = p.y;
          ctx.moveTo(sx, sy);
          for (let i = 1; i <= segments; i += 1) {
            const f = i / segments;
            const nx = p.x + (p.x2 - p.x) * f + (i < segments ? Math.sin(p.seed + i * 2.7) * 16 : 0);
            const ny = p.y + (p.y2 - p.y) * f + (i < segments ? Math.cos(p.seed + i * 3.1) * 12 : 0);
            ctx.lineTo(nx, ny);
            sx = nx;
            sy = ny;
          }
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
