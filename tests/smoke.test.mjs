/**
 * Headless smoke test: boots the whole client in jsdom with a stub canvas,
 * audio and network so we catch import errors, DOM id mismatches and
 * exceptions thrown from the game loop or the UI sheets.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { JSDOM, VirtualConsole } from "jsdom";
import { performance as nodePerformance } from "node:perf_hooks";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

function fakeContext() {
  const gradient = { addColorStop() {} };
  const target = {
    canvas: null,
    measureText: () => ({ width: 42 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createPattern: () => null,
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData() {},
    setTransform() {},
    save() {},
    restore() {},
  };
  return new Proxy(target, {
    get(obj, key) {
      if (key in obj) return obj[key];
      return () => {};
    },
    set(obj, key, value) {
      obj[key] = value;
      return true;
    },
  });
}

test("client boots, renders frames and opens every sheet", async () => {
  const html = fs.readFileSync(path.join(root, "web/index.html"), "utf8");
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (error) => errors.push(error));
  virtualConsole.on("error", (...args) => errors.push(new Error(args.join(" "))));

  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ""), {
    url: "https://example.test/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
    virtualConsole,
  });
  const { window } = dom;

  // jsdom does not decode images; a stub keeps asset loading synchronous-ish
  window.Image = class FakeImage {
    constructor() {
      this.naturalWidth = 645;
      this.naturalHeight = 900;
      this.width = 645;
      this.height = 900;
      this.complete = true;
      this.src = "";
      setTimeout(() => this.onload && this.onload(), 0);
    }
  };

  // canvas stub
  window.HTMLCanvasElement.prototype.getContext = () => fakeContext();
  window.HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,AAA";

  // minimal Web Audio stub
  class FakeParam {
    constructor() {
      this.value = 0;
    }
    setValueAtTime() {}
    linearRampToValueAtTime() {}
    exponentialRampToValueAtTime() {}
    setTargetAtTime() {}
    cancelScheduledValues() {}
  }
  class FakeNode {
    constructor() {
      this.gain = new FakeParam();
      this.frequency = new FakeParam();
      this.detune = new FakeParam();
      this.Q = new FakeParam();
      this.threshold = new FakeParam();
      this.knee = new FakeParam();
      this.ratio = new FakeParam();
      this.playbackRate = new FakeParam();
    }
    connect() {
      return this;
    }
    disconnect() {}
    start() {}
    stop() {}
  }
  window.AudioContext = class {
    constructor() {
      this.currentTime = 0;
      this.sampleRate = 48000;
      this.state = "running";
      this.destination = new FakeNode();
    }
    createGain() {
      return new FakeNode();
    }
    createOscillator() {
      return new FakeNode();
    }
    createBiquadFilter() {
      return new FakeNode();
    }
    createBufferSource() {
      return new FakeNode();
    }
    createDynamicsCompressor() {
      return new FakeNode();
    }
    createBuffer(channels, length) {
      return { getChannelData: () => new Float32Array(length) };
    }
    decodeAudioData() {
      return Promise.resolve({});
    }
    resume() {
      return Promise.resolve();
    }
  };

  // network stub
  const config = {
    ok: true,
    demoMode: true,
    startCoins: 250,
    assets: {
      backgrounds: [{ id: "auditorium", name: "Auditorium", url: "/assets/backgrounds/auditorium.png" }],
      faces: [
        { id: "dean", name: "Dean", url: "/assets/faces/dean.png", scale: 1 },
        { id: "professor-head", name: "Professor (plush)", url: "/assets/faces/professor-head.png" },
      ],
      dolls: [
        {
          id: "professor-plush",
          name: "Professor Plush",
          url: "/assets/dolls/professor-plush.png",
          height: 0.6,
          pivotY: 0.5,
          avatar: "professor-head",
          tip: 0.92,
        },
      ],
      voicePacks: [
        { id: "prof", name: "Prof Pack", language: "en", clips: { hit: ["/assets/voice/prof/hit-1.mp3"] } },
      ],
    },
  };
  const responses = {
    "/api/config": config,
    "/api/session": { ok: true, demo: true, player: { id: -123, name: "Guest 123" }, rank: 1 },
    "/api/score": { ok: true, demo: true, accepted: true },
    "/api/leaderboard": { ok: true, rows: [{ place: 1, id: -123, name: "Guest 123", totalDamage: 10, bestRound: 10, bestCombo: 3 }] },
    "/api/stats": { ok: true, stats: { players: 1, damage: 10, kos: 0, rounds: 1 } },
  };
  window.fetch = async (url) => ({
    ok: true,
    status: 200,
    json: async () => responses[String(url).split("?")[0]] || { ok: true },
  });

  const raf = window.requestAnimationFrame.bind(window);
  const globals = {
    window,
    document: window.document,
    navigator: window.navigator,
    localStorage: window.localStorage,
    HTMLElement: window.HTMLElement,
    Image: window.Image,
    AudioContext: window.AudioContext,
    requestAnimationFrame: raf,
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    getComputedStyle: window.getComputedStyle.bind(window),
    performance: nodePerformance,
    PointerEvent: window.MouseEvent,
    Event: window.Event,
    fetch: window.fetch,
  };
  const previous = {};
  for (const [key, value] of Object.entries(globals)) {
    if (value === undefined) continue;
    previous[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
      enumerable: false,
    });
  }
  window.addEventListener("error", (event) => errors.push(event.error || new Error(event.message)));
  window.addEventListener("unhandledrejection", (event) => errors.push(event.reason));

  try {
    await import(pathToFileURL(path.join(root, "web/js/main.js")).href);
    // let boot() + a handful of render frames run
    await new Promise((resolve) => setTimeout(resolve, 700));

    const app = window.__KTP__;
    assert.ok(app, "app handle is exposed");
    assert.ok(app.game, "game instance exists");
    assert.equal(app.store.state.coins, 250);
    assert.equal(app.playerId, -123, "preview session receives a stable anonymous leaderboard profile");

    // the plush character is the default body
    assert.equal(app.store.state.cosmetics.doll, "professor-plush", "plush doll is default");
    assert.equal(app.game.weaponId, app.store.state.equipped);
    const hud = window.document.getElementById("hudAvatar");
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.equal(app.store.state.cosmetics.doll, "professor-plush");
    assert.ok(
      hud.querySelector("img"),
      `HUD avatar uses the plush head crop (html: ${hud.innerHTML.slice(0, 80)})`
    );

    const game = app.game;
    const { x, y } = game.doll.basePosition;

    // attack a few times with different weapons — damage lands when the rig hits
    for (const id of ["kick", "punch", "slap", "bat", "pan"]) {
      game.cooldowns[id] = 0;
      const hit = game.attack(id, x, y - 80);
      assert.equal(hit, true, `${id} should launch`);
      assert.ok(game.attacker.active, `${id} rig is on screen`);
      await new Promise((resolve) => setTimeout(resolve, 620));
    }
    assert.ok(game.hp < game.maxHp, "hp decreased");
    assert.ok(game.round.damage > 0, "damage recorded");
    assert.ok(game.store.state.coins > 250, "coins earned");

    // force a knockout and let the round-end path run
    game.hp = 1;
    game.cooldowns.kick = 0;
    game.attack("kick", x, y - 120);
    await new Promise((resolve) => setTimeout(resolve, 700));
    assert.equal(game.koActive, true, "KO started");
    await new Promise((resolve) => setTimeout(resolve, 3200));
    assert.equal(game.koActive, false, "round restarted after KO");
    assert.equal(game.hp, game.maxHp, "hp refilled");
    assert.ok(game.roundNumber >= 2, "round counter advanced");
    assert.ok(game.difficulty.hp > 1, "the next round is tougher");
    assert.ok(game.maxHp > 1000, "the Professor's HP pool grew with the round");
    assert.ok(game.difficulty.guard > 0.05, "later rounds also guard");

    // a preview swing must never deal damage
    const hpBefore = game.hp;
    game.previewWeapon("saw");
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(game.hp, hpBefore, "preview swing deals no damage");

    // pointer gesture: tap still attacks; a body drag follows the finger and release flings it
    const torso = game.doll.shapes.find((shape) => shape.part === "torso");
    assert.ok(torso, "doll exposes draggable hit shapes");
    const pointer = (type, x, y) => {
      const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
      Object.defineProperty(event, "pointerId", { value: 91 });
      return event;
    };
    dom.window.document.getElementById("game").dispatchEvent(pointer("pointerdown", torso.x, torso.y));
    dom.window.document.getElementById("game").dispatchEvent(pointer("pointermove", torso.x + 70, torso.y - 35));
    dom.window.document.getElementById("game").dispatchEvent(pointer("pointermove", torso.x + 145, torso.y - 75));
    dom.window.document.getElementById("game").dispatchEvent(pointer("pointerup", torso.x + 145, torso.y - 75));
    assert.equal(game.pointer.down, false, "pointer is released after the gesture");
    assert.equal(game.doll.dragging, false, "doll is released after the gesture");
    assert.equal(game.doll.ragdoll, true, "dragging switches the doll into ragdoll flight");
    assert.ok(game.doll.root.vx > 0 && game.doll.root.vy < 0, "flick velocity is carried into the throw");

    // every sheet builds without throwing
    for (const id of ["btnShop", "btnStudio", "btnSettings", "btnBoard"]) {
      const button = window.document.getElementById(id);
      assert.ok(button, `${id} exists`);
      button.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 120));
      const root = window.document.getElementById("modalRoot");
      const body = window.document.getElementById("modalBody");
      assert.equal(root.hidden, false, `${id} opens the sheet`);
      assert.ok(body.children.length > 0, `${id} renders content`);

      if (id === "btnBoard") {
        assert.ok(body.querySelector(".lb-row.me"), "preview leaderboard highlights this browser's guest row");
      }

      if (id === "btnShop") {
        // the long list that used to be un-scrollable
        const cards = body.querySelectorAll(".card");
        const { WEAPONS } = await import("../web/js/content.js");
        assert.equal(cards.length, WEAPONS.length, "every weapon is listed in the shop");
        const upgradesTab = [...body.querySelectorAll(".tab")].find(
          (tab) => tab.textContent === "Upgrades"
        );
        assert.ok(upgradesTab, "upgrades tab exists");
        upgradesTab.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 80));
        assert.equal(body.querySelectorAll(".field").length, 4, "four upgrade tracks render");
      }

      app.closeModal();
      await new Promise((resolve) => setTimeout(resolve, 60));
    }

    // resize path
    window.dispatchEvent(new window.Event("resize"));
    await new Promise((resolve) => setTimeout(resolve, 60));

    const fatal = errors.filter((error) => error && !/Not implemented: (HTMLCanvasElement|window\.scrollTo)/.test(String(error.message)));
    assert.deepEqual(fatal.map((error) => error.message), [], "no runtime errors");
  } finally {
    // Stop the canvas RAF loop explicitly so Node's test worker can exit cleanly.
    try {
      window.__KTP__?.game?.stop();
      window.__KTP__?.audio?.stopMusic();
    } catch {
      // boot may have failed before the game was constructed
    }
    for (const [key, descriptor] of Object.entries(previous)) {
      if (!descriptor) delete globalThis[key];
      else Object.defineProperty(globalThis, key, descriptor);
    }
    dom.window.close();
  }
});
