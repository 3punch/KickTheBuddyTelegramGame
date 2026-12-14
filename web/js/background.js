/* Stage backdrop: a painted night lecture hall, or any image the player uploads.
 *
 * The room is painted once into an offscreen layer, then lit every frame with
 * a swaying lamp, a moonbeam through the window and drifting chalk dust.
 */

const TAU = Math.PI * 2;

export class Background {
  constructor() {
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.layer = null;
    this.image = null;
    this.imageMeta = null;
    this.t = 0;
    this.pointer = { x: 0, y: 0 };
    this.motes = [];
    this.stars = [];
    this.dust = [];
  }

  setImage(image, meta) {
    this.image = image || null;
    this.imageMeta = meta || null;
  }

  resize(width, height, dpr = 1) {
    this.width = width;
    this.height = height;
    this.dpr = Math.min(dpr, 2.5);
    this.motes = Array.from({ length: 46 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.6 + Math.random() * 1.9,
      vy: -3 - Math.random() * 9,
      vx: (Math.random() - 0.5) * 7,
      a: 0.1 + Math.random() * 0.36,
      phase: Math.random() * TAU,
    }));
    this.stars = Array.from({ length: 34 }, () => ({
      x: 0.02 + Math.random() * 0.96,
      y: 0.04 + Math.random() * 0.82,
      r: 0.4 + Math.random() * 1.2,
      phase: Math.random() * TAU,
      speed: 0.6 + Math.random() * 1.8,
    }));
    this.dust = Array.from({ length: 22 }, () => ({
      x: 0.5 + Math.random() * 0.5,
      y: 0.55 + Math.random() * 0.42,
      r: 1 + Math.random() * 2.6,
      phase: Math.random() * TAU,
      drift: 0.2 + Math.random() * 0.5,
    }));
    this._paintLayer();
  }

  update(dt, pointer) {
    this.t += dt;
    if (pointer) {
      this.pointer.x += (pointer.x - this.width / 2 - this.pointer.x) * Math.min(1, dt * 2);
      this.pointer.y += (pointer.y - this.height / 2 - this.pointer.y) * Math.min(1, dt * 2);
    }
    for (const m of this.motes) {
      m.y += m.vy * dt;
      m.x += m.vx * dt + Math.sin(this.t + m.phase) * 0.15;
      if (m.y < -10) {
        m.y = this.height + 10;
        m.x = Math.random() * this.width;
      }
    }
  }

  draw(ctx) {
    const { width: w, height: h } = this;
    const px = (this.pointer.x / Math.max(1, w)) * 10;
    const py = (this.pointer.y / Math.max(1, h)) * 6;

    if (this.image) {
      this._drawImage(ctx, w, h, px, py);
      this._drawMotes(ctx);
      return;
    }

    ctx.save();
    ctx.translate(px, py);
    if (this.layer) {
      ctx.drawImage(this.layer, -10, -10, w + 20, h + 20);
    } else {
      this._paintBackground(ctx, w, h);
    }
    ctx.restore();

    this._drawBeam(ctx, w, h, px);
    this._drawLamp(ctx, w, h, px);
    this._drawDust(ctx, w, h);
    this._drawNightExtras(ctx, w, h);
    this._drawMotes(ctx);
  }

  _drawImage(ctx, w, h, px, py) {
    const img = this.image;
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const scale = Math.max((w + 24) / iw, (h + 24) / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (w - dw) / 2 + px * 0.6;
    const dy = (h - dh) / 2 + py * 0.6;
    ctx.save();
    ctx.drawImage(img, dx, dy, dw, dh);
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "rgba(6,9,18,0.42)");
    grad.addColorStop(0.35, "rgba(6,9,18,0.06)");
    grad.addColorStop(0.72, "rgba(6,9,18,0.42)");
    grad.addColorStop(1, "rgba(6,9,18,0.88)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // ground shadow so the doll is anchored to the photo
    const g = ctx.createRadialGradient(w / 2, h * 0.78, 10, w / 2, h * 0.78, w * 0.5);
    g.addColorStop(0, "rgba(0,0,0,0.5)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, h * 0.55, w, h * 0.45);
  }

  _paintLayer() {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(this.width * this.dpr));
    canvas.height = Math.max(1, Math.floor(this.height * this.dpr));
    const ctx = canvas.getContext("2d");
    ctx.scale(this.dpr, this.dpr);
    this._paintBackground(ctx, this.width, this.height);
    this.layer = canvas;
  }

  /* ── the painted room ────────────────────────────────────────────────── */

  _paintBackground(ctx, w, h) {
    if (!w || !h) return;
    const floorY = h * 0.68;

    this._paintWall(ctx, w, h, floorY);
    this._paintShelf(ctx, w, h, floorY);
    this._paintBoard(ctx, w, h);
    this._paintWindow(ctx, w, h);
    this._paintPoster(ctx, w, h);
    this._paintFloor(ctx, w, h, floorY);
    this._paintDesks(ctx, w, floorY);
    this._paintLighting(ctx, w, h);
  }

  _paintWall(ctx, w, h, floorY) {
    const wall = ctx.createLinearGradient(0, 0, 0, floorY);
    wall.addColorStop(0, "#161d38");
    wall.addColorStop(0.45, "#121a30");
    wall.addColorStop(1, "#0b1020");
    ctx.fillStyle = wall;
    ctx.fillRect(0, 0, w, floorY);

    // wallpaper stripes, barely there but they break the flat field
    for (let i = 0; i < 10; i += 1) {
      const x = (i / 10) * w;
      const stripe = ctx.createLinearGradient(x, 0, x + w / 10, 0);
      stripe.addColorStop(0, "rgba(255,255,255,0.018)");
      stripe.addColorStop(0.5, "rgba(255,255,255,0)");
      stripe.addColorStop(1, "rgba(0,0,0,0.05)");
      ctx.fillStyle = stripe;
      ctx.fillRect(x, 0, w / 10, floorY);
    }

    // wainscoting: a darker band with a brass rail, gives the room height
    const band = ctx.createLinearGradient(0, floorY - h * 0.2, 0, floorY);
    band.addColorStop(0, "rgba(10,14,26,0.15)");
    band.addColorStop(1, "rgba(6,9,18,0.7)");
    ctx.fillStyle = band;
    ctx.fillRect(0, floorY - h * 0.2, w, h * 0.2);
    ctx.fillStyle = "rgba(196,150,86,0.16)";
    ctx.fillRect(0, floorY - h * 0.2, w, 2);
    for (let i = 0; i < 7; i += 1) {
      const x = (i / 6) * w - w * 0.04;
      ctx.strokeStyle = "rgba(255,255,255,0.03)";
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x, floorY - h * 0.185, w * 0.14, h * 0.16);
    }
  }

  _paintShelf(ctx, w, h, floorY) {
    const sw = Math.min(w * 0.26, 132);
    const sx = w * 0.02;
    const sy = floorY - h * 0.34;
    const sh = h * 0.3;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    this._rr(ctx, sx, sy, sw, sh, 6);
    const wood = ctx.createLinearGradient(sx, sy, sx + sw, sy + sh);
    wood.addColorStop(0, "#3b2a20");
    wood.addColorStop(1, "#241a15");
    ctx.fillStyle = wood;
    ctx.fill();
    ctx.restore();

    const shelves = 4;
    for (let s = 0; s <= shelves; s += 1) {
      const y = sy + (sh / shelves) * s;
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(sx, y, sw, 3);
      if (s === shelves) break;
      let bx = sx + 5;
      while (bx < sx + sw - 6) {
        const bw = 4 + Math.random() * 7;
        const bh = 12 + Math.random() * 13;
        const hue = 20 + Math.random() * 40;
        ctx.fillStyle = `hsla(${hue}, ${28 + Math.random() * 30}%, ${22 + Math.random() * 20}%, 0.95)`;
        ctx.fillRect(bx, y - bh, bw, bh);
        ctx.fillStyle = "rgba(255,220,160,0.14)";
        ctx.fillRect(bx, y - bh, bw, 1.6);
        bx += bw + 1.2;
      }
    }
    // shelf edge light from the lamp
    ctx.fillStyle = "rgba(255,205,140,0.08)";
    ctx.fillRect(sx, sy, sw, 2);
  }

  _paintBoard(ctx, w, h) {
    const bw = Math.min(w * 0.64, 440);
    const bh = bw * 0.56;
    const bx = w * 0.5 - bw / 2 - w * 0.03;
    const by = h * 0.1;

    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 12;
    const frame = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    frame.addColorStop(0, "#6d4a30");
    frame.addColorStop(0.5, "#54371f");
    frame.addColorStop(1, "#3c2717");
    ctx.fillStyle = frame;
    this._rr(ctx, bx - 12, by - 12, bw + 24, bh + 24, 10);
    ctx.fill();
    ctx.restore();

    const board = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    board.addColorStop(0, "#1f4238");
    board.addColorStop(0.55, "#1a3830");
    board.addColorStop(1, "#122922");
    ctx.fillStyle = board;
    this._rr(ctx, bx, by, bw, bh, 5);
    ctx.fill();

    ctx.save();
    this._rr(ctx, bx, by, bw, bh, 5);
    ctx.clip();

    // chalk haze + smudges
    for (let i = 0; i < 22; i += 1) {
      ctx.beginPath();
      ctx.ellipse(
        bx + Math.random() * bw,
        by + Math.random() * bh,
        10 + Math.random() * 70,
        4 + Math.random() * 26,
        Math.random() * TAU,
        0,
        TAU
      );
      ctx.fillStyle = `rgba(235,246,238,${0.012 + Math.random() * 0.022})`;
      ctx.fill();
    }

    // lesson content
    ctx.fillStyle = "rgba(238,248,240,0.8)";
    ctx.font = `700 ${Math.round(bh * 0.135)}px "Segoe Print", "Bradley Hand", cursive, sans-serif`;
    ctx.fillText("E = m c²", bx + bw * 0.07, by + bh * 0.27);
    ctx.fillStyle = "rgba(232,244,236,0.55)";
    ctx.font = `600 ${Math.round(bh * 0.078)}px "Segoe Print", "Bradley Hand", cursive, sans-serif`;
    ctx.fillText("F = m a", bx + bw * 0.1, by + bh * 0.44);
    ctx.fillText("∫ f(x) dx = ?", bx + bw * 0.46, by + bh * 0.41);
    ctx.fillText("Homework: p.42 — no excuses", bx + bw * 0.07, by + bh * 0.63);

    // axis sketch
    ctx.strokeStyle = "rgba(210,240,220,0.35)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(bx + bw * 0.58, by + bh * 0.16);
    ctx.lineTo(bx + bw * 0.71, by + bh * 0.16);
    ctx.moveTo(bx + bw * 0.58, by + bh * 0.16);
    ctx.lineTo(bx + bw * 0.58, by + bh * 0.44);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx + bw * 0.58, by + bh * 0.44);
    ctx.quadraticCurveTo(bx + bw * 0.64, by + bh * 0.17, bx + bw * 0.71, by + bh * 0.2);
    ctx.stroke();

    // the honest diagram
    ctx.strokeStyle = "rgba(255,214,150,0.6)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(bx + bw * 0.84, by + bh * 0.25, bh * 0.05, 0, TAU);
    ctx.moveTo(bx + bw * 0.84, by + bh * 0.3);
    ctx.lineTo(bx + bw * 0.84, by + bh * 0.42);
    ctx.moveTo(bx + bw * 0.84, by + bh * 0.42);
    ctx.lineTo(bx + bw * 0.8, by + bh * 0.52);
    ctx.moveTo(bx + bw * 0.84, by + bh * 0.42);
    ctx.lineTo(bx + bw * 0.89, by + bh * 0.49);
    ctx.stroke();

    // chalk glow from above
    const glow = ctx.createRadialGradient(bx + bw * 0.5, by - bh * 0.1, 5, bx + bw * 0.5, by + bh * 0.4, bw * 0.62);
    glow.addColorStop(0, "rgba(220,255,235,0.1)");
    glow.addColorStop(1, "rgba(220,255,235,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(bx, by, bw, bh);
    ctx.restore();

    // chalk tray
    ctx.fillStyle = "#7b5638";
    this._rr(ctx, bx - 8, by + bh, bw + 16, 10, 4);
    ctx.fill();
    ctx.fillStyle = "#e8efe6";
    for (let i = 0; i < 3; i += 1) {
      this._rr(ctx, bx + 20 + i * 26, by + bh + 2, 16, 4.5, 2);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(255,235,190,0.5)";
    for (let i = 0; i < 3; i += 1) {
      this._rr(ctx, bx + 20 + i * 26, by + bh + 1.6, 16, 1.6, 1);
      ctx.fill();
    }
  }

  _paintWindow(ctx, w, h) {
    const ww = Math.min(w * 0.3, 178);
    const wh = ww * 1.5;
    const wx = w - ww - w * 0.07;
    const wy = h * 0.09;

    ctx.save();
    this._rr(ctx, wx - 9, wy - 9, ww + 18, wh + 18, 9);
    ctx.fillStyle = "#2b3454";
    ctx.fill();
    ctx.restore();

    const sky = ctx.createLinearGradient(wx, wy, wx, wy + wh);
    sky.addColorStop(0, "#0b1430");
    sky.addColorStop(0.55, "#12213f");
    sky.addColorStop(1, "#16345c");
    this._rr(ctx, wx, wy, ww, wh, 5);
    ctx.fillStyle = sky;
    ctx.fill();

    const glow = ctx.createRadialGradient(
      wx + ww * 0.68,
      wy + wh * 0.22,
      2,
      wx + ww * 0.68,
      wy + wh * 0.22,
      ww * 0.85
    );
    glow.addColorStop(0, "rgba(180,214,255,0.3)");
    glow.addColorStop(0.4, "rgba(120,170,255,0.08)");
    glow.addColorStop(1, "rgba(120,170,255,0)");
    this._rr(ctx, wx, wy, ww, wh, 5);
    ctx.fillStyle = glow;
    ctx.fill();

    // moon with a soft halo
    const mx = wx + ww * 0.68;
    const my = wy + wh * 0.2;
    const halo = ctx.createRadialGradient(mx, my, ww * 0.1, mx, my, ww * 0.46);
    halo.addColorStop(0, "rgba(246,241,214,0.5)");
    halo.addColorStop(1, "rgba(246,241,214,0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(mx, my, ww * 0.46, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(mx, my, ww * 0.14, 0, TAU);
    ctx.fillStyle = "#f8f3da";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(mx + ww * 0.055, my - ww * 0.03, ww * 0.115, 0, TAU);
    ctx.fillStyle = "#0f1f3d";
    ctx.fill();

    // skyline, with a few windows still lit
    ctx.fillStyle = "rgba(5,10,20,0.9)";
    let cx2 = wx;
    while (cx2 < wx + ww) {
      const bw2 = 11 + Math.random() * 22;
      const bh2 = 18 + Math.random() * wh * 0.3;
      ctx.fillRect(cx2, wy + wh - bh2, bw2, bh2);
      for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < 2; c += 1) {
          if (Math.random() > 0.45) continue;
          ctx.fillStyle = `rgba(255,206,130,${0.2 + Math.random() * 0.4})`;
          ctx.fillRect(cx2 + 3 + c * 8, wy + wh - bh2 + 5 + r * 11, 3.4, 4.2);
          ctx.fillStyle = "rgba(5,10,20,0.9)";
        }
      }
      cx2 += bw2 + 3;
    }

    // frame cross + sill
    ctx.strokeStyle = "#39456a";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(wx + ww / 2, wy);
    ctx.lineTo(wx + ww / 2, wy + wh);
    ctx.moveTo(wx, wy + wh * 0.52);
    ctx.lineTo(wx + ww, wy + wh * 0.52);
    ctx.stroke();

    const sill = ctx.createLinearGradient(wx, wy + wh, wx, wy + wh + 12);
    sill.addColorStop(0, "#4a5578");
    sill.addColorStop(1, "#222a44");
    ctx.fillStyle = sill;
    this._rr(ctx, wx - 12, wy + wh, ww + 24, 12, 3);
    ctx.fill();
  }

  _paintPoster(ctx, w, h) {
    const pw = Math.min(w * 0.19, 104);
    const ph = pw * 1.28;
    const x = w * 0.055;
    const y = h * 0.13;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.035);
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    this._rr(ctx, 0, 0, pw, ph, 4);
    ctx.fillStyle = "rgba(238,241,250,0.88)";
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = "rgba(38,56,88,0.85)";
    ctx.font = `800 ${Math.round(pw * 0.13)}px system-ui, sans-serif`;
    ctx.fillText("PERIODIC", pw * 0.1, ph * 0.2);
    ctx.fillText("TABLE", pw * 0.1, ph * 0.34);
    for (let r = 0; r < 5; r += 1) {
      for (let c = 0; c < 4; c += 1) {
        ctx.fillStyle = `rgba(${90 + r * 20},${130 + c * 18},${190 - r * 10},0.5)`;
        ctx.fillRect(pw * 0.1 + c * pw * 0.2, ph * 0.42 + r * ph * 0.1, pw * 0.17, ph * 0.072);
      }
    }
    ctx.restore();
  }

  _paintFloor(ctx, w, h, floorY) {
    const floor = ctx.createLinearGradient(0, floorY, 0, h);
    floor.addColorStop(0, "#2c2138");
    floor.addColorStop(0.3, "#1d1727");
    floor.addColorStop(1, "#090710");
    ctx.fillStyle = floor;
    ctx.fillRect(0, floorY, w, h - floorY);

    // perspective planks
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1.4;
    for (let i = 0; i <= 12; i += 1) {
      const t = i / 12;
      const xTop = w * 0.5 + (t - 0.5) * w * 0.62;
      const xBot = w * 0.5 + (t - 0.5) * w * 1.85;
      ctx.beginPath();
      ctx.moveTo(xTop, floorY);
      ctx.lineTo(xBot, h);
      ctx.stroke();
    }
    for (let i = 1; i < 7; i += 1) {
      const y = floorY + (h - floorY) * Math.pow(i / 7, 1.65);
      ctx.strokeStyle = `rgba(255,255,255,${0.045 - i * 0.004})`;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // wet-looking sheen: warm band under the lamp, cool band under the window
    const warm = ctx.createRadialGradient(w * 0.5, floorY + 12, 8, w * 0.5, h * 0.9, w * 0.62);
    warm.addColorStop(0, "rgba(255,196,130,0.2)");
    warm.addColorStop(0.5, "rgba(255,176,110,0.06)");
    warm.addColorStop(1, "rgba(255,170,100,0)");
    ctx.fillStyle = warm;
    ctx.fillRect(0, floorY, w, h - floorY);

    const cool = ctx.createLinearGradient(w * 0.78, floorY, w * 0.55, h);
    cool.addColorStop(0, "rgba(120,170,255,0.16)");
    cool.addColorStop(1, "rgba(90,140,255,0)");
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = cool;
    ctx.fillRect(w * 0.3, floorY, w * 0.7, h - floorY);
    ctx.globalCompositeOperation = "source-over";

    // skirting board
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(0, floorY - 9, w, 9);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(0, floorY, w, 3);
  }

  _paintDesks(ctx, w, floorY) {
    ctx.save();
    ctx.fillStyle = "rgba(7,9,17,0.88)";
    ctx.fillRect(-26, floorY - 62, w * 0.27, 13);
    ctx.fillRect(w * 0.04, floorY - 49, 8, 54);
    ctx.fillRect(w * 0.19, floorY - 49, 8, 54);
    ctx.fillRect(w * 0.75, floorY - 56, w * 0.32, 13);
    ctx.fillRect(w * 0.81, floorY - 43, 8, 50);
    ctx.fillRect(w * 0.93, floorY - 43, 8, 50);
    // rim light on the desk tops
    ctx.fillStyle = "rgba(255,205,150,0.22)";
    ctx.fillRect(-26, floorY - 62, w * 0.27, 2);
    ctx.fillRect(w * 0.75, floorY - 56, w * 0.32, 2);
    ctx.restore();
  }

  _paintLighting(ctx, w, h) {
    // vignette
    const vig = ctx.createRadialGradient(
      w * 0.5,
      h * 0.44,
      Math.min(w, h) * 0.22,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.8
    );
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(0.6, "rgba(3,5,12,0.28)");
    vig.addColorStop(1, "rgba(2,4,10,0.82)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // pool of warm lamplight on the stage
    const light = ctx.createRadialGradient(w * 0.5, h * 0.52, 16, w * 0.5, h * 0.6, Math.min(w, h) * 0.66);
    light.addColorStop(0, "rgba(255,214,150,0.2)");
    light.addColorStop(0.4, "rgba(255,190,120,0.08)");
    light.addColorStop(1, "rgba(255,180,120,0)");
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, w, h);
  }

  /* ── live light ──────────────────────────────────────────────────────── */

  _drawBeam(ctx, w, h, px) {
    // moonlight spilling from the window across the room
    const ww = Math.min(w * 0.3, 178);
    const wx = w - ww - w * 0.07;
    const sway = Math.sin(this.t * 0.5) * 6 + px * 0.4;
    const fade = 0.5 + Math.sin(this.t * 0.7) * 0.06;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const beam = ctx.createLinearGradient(wx, h * 0.12, w * 0.42, h * 0.78);
    beam.addColorStop(0, `rgba(150,190,255,${0.075 * fade})`);
    beam.addColorStop(0.55, `rgba(120,165,245,${0.028 * fade})`);
    beam.addColorStop(1, "rgba(110,150,240,0)");
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(wx + ww * 0.1, h * 0.14);
    ctx.lineTo(wx + ww * 0.95, h * 0.14);
    ctx.lineTo(w * 0.78 + sway, h * 0.82);
    ctx.lineTo(w * 0.26 + sway, h * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawLamp(ctx, w, h, px) {
    const x = w * 0.5 + px * 1.4;
    const y = h * 0.03;
    const sway = Math.sin(this.t * 0.9) * 0.02 + px * 0.0006;
    const flicker = 0.9 + Math.sin(this.t * 7.3) * 0.012 + Math.sin(this.t * 2.1) * 0.02;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(sway);
    // cord
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(0, 22);
    ctx.stroke();

    // shade
    ctx.beginPath();
    ctx.moveTo(-27, 35);
    ctx.lineTo(-9, 12);
    ctx.lineTo(9, 12);
    ctx.lineTo(27, 35);
    ctx.closePath();
    const shade = ctx.createLinearGradient(-27, 12, 27, 35);
    shade.addColorStop(0, "#48506c");
    shade.addColorStop(0.5, "#333a52");
    shade.addColorStop(1, "#1b2132");
    ctx.fillStyle = shade;
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.5)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = "rgba(255,214,150,0.18)";
    ctx.fillRect(-27, 34, 54, 2);

    // bulb + its glow
    ctx.beginPath();
    ctx.arc(0, 37, 5, 0, TAU);
    ctx.fillStyle = `rgba(255,240,196,${flicker})`;
    ctx.fill();
    ctx.globalCompositeOperation = "lighter";
    const halo = ctx.createRadialGradient(0, 37, 1, 0, 37, 90);
    halo.addColorStop(0, `rgba(255,226,160,${0.3 * flicker})`);
    halo.addColorStop(0.35, `rgba(255,200,120,${0.09 * flicker})`);
    halo.addColorStop(1, "rgba(255,190,110,0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 37, 90, 0, TAU);
    ctx.fill();
    ctx.restore();

    // light cone
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const cone = ctx.createLinearGradient(x, y + 36, x, h * 0.85);
    cone.addColorStop(0, `rgba(255,226,160,${0.1 * flicker})`);
    cone.addColorStop(0.45, `rgba(255,214,140,${0.03 * flicker})`);
    cone.addColorStop(1, "rgba(255,210,140,0)");
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(x - 24, y + 36);
    ctx.lineTo(x + 24, y + 36);
    ctx.lineTo(x + w * 0.36, h * 0.85);
    ctx.lineTo(x - w * 0.36, h * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawDust(ctx, w, h) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const d of this.dust) {
      const t = this.t * d.drift + d.phase;
      const x = d.x * w + Math.sin(t) * 16;
      const y = d.y * h + Math.cos(t * 0.7) * 12;
      const a = 0.05 + 0.09 * (0.5 + 0.5 * Math.sin(t * 1.9));
      ctx.globalAlpha = a;
      ctx.fillStyle = "#ffd9a0";
      ctx.beginPath();
      ctx.arc(x, y, d.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawNightExtras(ctx, w, h) {
    const ww = Math.min(w * 0.3, 178);
    const wh = ww * 1.5;
    const wx = w - ww - w * 0.07;
    const wy = h * 0.09;
    ctx.save();
    this._rr(ctx, wx, wy, ww, wh, 5);
    ctx.clip();
    for (const st of this.stars) {
      const x = wx + st.x * ww;
      const y = wy + st.y * wh * 0.9;
      if (x < wx || x > wx + ww || y < wy || y > wy + wh) continue;
      const twinkle = 0.3 + 0.7 * Math.abs(Math.sin(this.t * st.speed + st.phase));
      ctx.globalAlpha = twinkle;
      ctx.fillStyle = "#e8f1ff";
      ctx.beginPath();
      ctx.arc(x, y, st.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawMotes(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const m of this.motes) {
      ctx.globalAlpha = m.a * (0.55 + 0.45 * Math.sin(this.t * 1.6 + m.phase));
      ctx.fillStyle = "#ffe6b0";
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  _rr(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
}
