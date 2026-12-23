/* Kick the Professor — application bootstrap. */

import { store } from "./store.js?v=9";
import {
  initTelegram,
  tgUser,
  initData,
  haptic,
  platform,
  previewGuestId,
} from "./telegram.js?v=9";
import { setLang, applyTranslations, t, fmt } from "./i18n.js?v=9";
import { fetchConfig, loadImage, findAsset } from "./assets.js?v=9";
import { Game } from "./game.js?v=9";
import { audio } from "./audio.js?v=9";
import { WEAPONS, WEAPON_BY_ID, BUILTIN_VOICES, weaponLabel } from "./content.js?v=9";
import { weaponIcon } from "./weaponry.js?v=9";
import { openModal, closeModal, initModal, toast, el, modalOpen } from "./ui.js?v=9";
import { buildShop } from "./shop.js?v=9";
import { buildStudio, cancelRecording } from "./studio.js?v=9";
import { buildSettings } from "./settings.js?v=9";
import { buildBoard } from "./board.js?v=9";

const dom = {
  canvas: document.getElementById("game"),
  hpFill: document.getElementById("hpFill"),
  hpText: document.getElementById("hpText"),
  comboBadge: document.getElementById("comboBadge"),
  round: document.getElementById("hudRound"),
  coinCount: document.getElementById("coinCount"),
  coinPill: document.getElementById("coinPill"),
  rageBanner: document.getElementById("rageBanner"),
  weaponLabel: document.getElementById("weaponLabel"),
  dock: document.getElementById("dock"),
  stageHint: document.getElementById("stageHint"),
  shopDot: document.getElementById("shopDot"),
  avatar: document.getElementById("hudAvatar"),
  splash: document.getElementById("splash"),
  splashHint: document.getElementById("splashHint"),
};

let manifest = { backgrounds: [], faces: [], dolls: [], voicePacks: [] };
let demoMode = true;
let game = null;
let playerId = null;
let lastCoins = 0;
let bestSeen = 0;
let currentLang = "en";

/* ── boot ───────────────────────────────────────────────────────────────── */

async function boot() {
  initTelegram();
  initModal();
  store.load();

  currentLang = localStorage.getItem("ktp.lang") || "auto";
  store.state.settings.lang = currentLang;
  const activeLang =
    currentLang === "auto"
      ? (tgUser()?.language_code || navigator.language || "en").slice(0, 2)
      : currentLang;
  setLang(activeLang);
  applyTranslations();

  const cfg = await fetchConfig();
  manifest = cfg.assets;
  demoMode = cfg.demoMode;
  if (store.isFresh && Number.isFinite(cfg.startCoins)) {
    store.state.coins = Math.max(0, Math.round(cfg.startCoins));
    store.save();
  }

  game = new Game(dom.canvas, {
    store,
    onHud: updateHud,
    onRoundEnd: handleRoundEnd,
    onMilestone: handleMilestone,
  }).mount();

  applySettings();
  renderDock();
  bindActions();
  await applyCosmetics();
  await applyVoice();

  lastCoins = store.state.coins;
  bestSeen = store.state.stats.bestRound;
  updateCoins(true);
  game.start();
  startSession();

  // splash out
  setTimeout(() => {
    dom.splash.classList.add("hidden");
    if (store.state.seen.intro) dom.stageHint?.classList.add("gone");
    else {
      setTimeout(() => dom.stageHint?.classList.add("gone"), 8000);
    }
  }, 550);
  if (dom.splashHint) dom.splashHint.textContent = demoMode ? "Preview mode · no bot configured" : "Connected to Telegram";

  window.addEventListener("beforeunload", () => store.save());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) store.save();
  });

  // first interaction unlocks audio + marks the tutorial as seen
  let unlocked = false;
  const unlock = () => {
    audio.init();
    if (unlocked) return;
    unlocked = true;
    audio.setEnabled(store.state.settings.sound !== false);
    if (store.state.settings.music !== false) audio.setMusicEnabled(true);
    store.state.seen.intro = true;
    store.save();
    dom.stageHint?.classList.add("gone");
  };
  for (const ev of ["pointerdown", "touchend", "click", "keydown"]) {
    window.addEventListener(ev, unlock, { passive: true });
  }
  // keep audio alive if the OS suspended it (tab switch, Telegram overlay)
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) audio.init();
  });

  // Telegram resizes the viewport when the sheet expands or the keyboard closes.
  const resync = () => requestAnimationFrame(() => game?.resize());
  try {
    const tg = window.Telegram?.WebApp;
    tg?.onEvent?.("viewportChanged", resync);
    tg?.onEvent?.("fullscreenChanged", resync);
  } catch {
    /* older clients */
  }
  window.addEventListener("resize", resync);
  window.addEventListener("orientationchange", () => setTimeout(resync, 220));
  window.visualViewport?.addEventListener("resize", resync);

  // stop browser double-tap zoom and pinch zoom over the game.
  const isFormTarget = (target) =>
    Boolean(target?.closest?.("input, textarea, select, button, a, label"));
  const stop = (event) => event.preventDefault();
  for (const ev of ["gesturestart", "gesturechange", "gestureend", "dblclick"]) {
    document.addEventListener(ev, stop, { passive: false });
  }
  document.addEventListener(
    "touchmove",
    (event) => {
      if (event.touches && event.touches.length > 1) event.preventDefault();
    },
    { passive: false }
  );
  let lastTouchEnd = 0;
  document.addEventListener(
    "touchend",
    (event) => {
      const now = Date.now();
      if (now - lastTouchEnd < 340 && !isFormTarget(event.target)) event.preventDefault();
      lastTouchEnd = now;
    },
    { passive: false }
  );

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modalOpen()) return;
  });
}

/* ── HUD ────────────────────────────────────────────────────────────────── */

function updateHud(state) {
  const pct = Math.max(0, Math.min(100, (state.hp / state.maxHp) * 100));
  dom.hpFill.style.width = `${pct}%`;
  dom.hpFill.classList.toggle("low", pct < 25);
  dom.hpText.textContent = `${Math.ceil(state.hp)} / ${Math.round(state.maxHp)}`;

  const comboOn = state.combo > 1;
  dom.comboBadge.classList.toggle("on", comboOn);
  if (comboOn) {
    dom.comboBadge.innerHTML = `${t("combo")} <b>×${state.combo}</b>`;
    dom.comboBadge.classList.toggle("big", state.combo % 10 === 0);
  }

  dom.round.textContent = t("round", { n: state.round });
  dom.rageBanner.hidden = !state.rageActive;

  const weapon = WEAPON_BY_ID[state.weapon];
  if (weapon) {
    dom.weaponLabel.textContent = `${weapon.emoji} ${weaponLabel(weapon, currentLang === "auto" ? document.documentElement.lang : currentLang)}`;
  }

  updateCoins();
  for (const button of dom.dock.querySelectorAll("[data-weapon]")) {
    const id = button.dataset.weapon;
    const ratio = state.cooldowns?.[id] || 0;
    const fill = button.querySelector(".cool");
    if (fill) fill.style.height = `${Math.round(ratio * 100)}%`;
  }
}

function updateCoins(force = false) {
  const coins = store.state.coins;
  dom.coinCount.textContent = fmt(coins);
  if (coins !== lastCoins || force) {
    if (coins > lastCoins && !force) {
      dom.coinPill.classList.remove("bump");
      void dom.coinPill.offsetWidth;
      dom.coinPill.classList.add("bump");
    }
    lastCoins = coins;
    renderDockStates();
  }
}

/* ── weapon dock ────────────────────────────────────────────────────────── */

function renderDock() {
  dom.dock.innerHTML = "";
  for (const weapon of WEAPONS) {
    const button = el("button", {
      class: "weapon",
      dataset: { weapon: weapon.id },
      "aria-label": weapon.name,
      onclick: () => onWeaponClick(weapon.id),
    });
    const icon = weaponIcon(weapon.rig, 72);
    button.innerHTML = `
      ${icon
        ? `<img class="wicon" src="${icon}" alt="" draggable="false" />`
        : `<span class="emoji">${weapon.emoji}</span>`}
      <span class="wname">${weaponLabel(weapon, displayLang())}</span>
      <div class="cool"></div>
    `;
    dom.dock.append(button);
  }
  renderDockStates();
}

function renderDockStates() {
  const equipped = game?.weaponId || store.state.equipped;
  for (const button of dom.dock.querySelectorAll("[data-weapon]")) {
    const id = button.dataset.weapon;
    const owned = store.owns(id);
    const weapon = WEAPON_BY_ID[id];
    button.classList.toggle("active", id === equipped);
    button.classList.toggle("locked", !owned);
    button.classList.toggle("affordable", !owned && store.coins >= weapon.price);
  }
  const anyAffordable = WEAPONS.some((w) => !store.owns(w.id) && store.coins >= w.price);
  if (dom.shopDot) dom.shopDot.hidden = !anyAffordable;
}

function onWeaponClick(id) {
  const weapon = WEAPON_BY_ID[id];
  if (!owned(id)) {
    audio.sfx("click");
    haptic("select");
    openShop();
    return;
  }
  game.setWeapon(id);
  store.equip(id);
  audio.sfx("click");
  haptic("select");
  renderDockStates();
  game.previewWeapon(id);
  if (dom.weaponLabel) dom.weaponLabel.textContent = `${weapon.emoji} ${weaponLabel(weapon, displayLang())}`;
}

const owned = (id) => store.state.owned.includes(id);
const displayLang = () =>
  currentLang === "auto" ? document.documentElement.lang.slice(0, 2) : currentLang;

/* ── cosmetics ──────────────────────────────────────────────────────────── */

/** HUD bubble: custom upload → chosen face → the plush's own head crop. */
function updateAvatar(faceId) {
  if (!dom.avatar) return;
  const custom = store.state.customAssets || {};
  let src = null;
  if (store.state.cosmetics.face === "custom" && custom.face) {
    src = custom.face;
  } else if (faceId && faceId !== "cartoon") {
    src = findAsset(manifest, "face", faceId)?.url || null;
  }
  dom.avatar.innerHTML = "";
  if (src) dom.avatar.append(el("img", { src, alt: "" }));
  else dom.avatar.textContent = "👨‍🏫";
}

async function applyCosmetics() {
  const cosmetics = store.state.cosmetics || {};
  const custom = store.state.customAssets || {};

  // face
  let faceImage = null;
  let faceMeta = null;
  let avatarFaceId = cosmetics.face;
  if (cosmetics.doll && cosmetics.face === "cartoon") {
    // a cut-out body ships its own head crop — use it for the HUD bubble
    const dollAsset = findAsset(manifest, "doll", cosmetics.doll);
    if (dollAsset?.avatar) avatarFaceId = dollAsset.avatar;
  }
  if (cosmetics.face === "custom" && custom.face) {
    faceImage = await loadImage(custom.face);
    faceMeta = { scale: 1 };
  } else if (cosmetics.face && cosmetics.face !== "cartoon") {
    const asset = findAsset(manifest, "face", cosmetics.face);
    if (asset) {
      faceImage = await loadImage(asset.url);
      faceMeta = asset;
    }
  }
  game.setFace(faceImage, faceMeta);
  updateAvatar(avatarFaceId);

  // body image
  let dollImage = null;
  let dollMeta = null;
  if (cosmetics.doll === "custom" && custom.doll) {
    dollImage = await loadImage(custom.doll);
    dollMeta = { height: 520, pivotY: 0.5 };
  } else if (cosmetics.doll) {
    const asset = findAsset(manifest, "doll", cosmetics.doll);
    if (asset) {
      dollImage = await loadImage(asset.url);
      dollMeta = asset;
    }
  }
  game.setDoll(dollImage, dollMeta);

  // background
  let bgImage = null;
  let bgMeta = null;
  if (cosmetics.background === "custom" && custom.background) {
    bgImage = await loadImage(custom.background);
  } else if (cosmetics.background && cosmetics.background !== "classroom") {
    const asset = findAsset(manifest, "background", cosmetics.background);
    if (asset) {
      bgImage = await loadImage(asset.url);
      bgMeta = asset;
    }
  }
  game.setBackground(bgImage, bgMeta);
}

async function applyVoice() {
  const choice = store.state.cosmetics?.voice || "builtin:professor";
  if (choice === "custom") {
    audio.configureVoice({
      type: "custom",
      useCustom: true,
      fallback: "builtin",
      id: "professor",
      pitch: 0.78,
      rate: 0.92,
    });
    audio.setPackClips({});
    return;
  }
  if (choice.startsWith("pack:")) {
    const id = choice.slice(5);
    const pack = (manifest.voicePacks || []).find((item) => item.id === id);
    if (pack) {
      audio.configureVoice({
        type: "pack",
        id: pack.id,
        pitch: pack.pitch || 1,
        fallback: "builtin",
      });
      audio.setPackClips(pack.clips || {});
      return;
    }
  }
  const builtinId = choice.replace("builtin:", "");
  const preset = BUILTIN_VOICES.find((item) => item.id === builtinId) || BUILTIN_VOICES[0];
  const pitchScale = store.state.cosmetics?.voicePitch || 1;
  audio.configureVoice({
    type: "builtin",
    id: preset.id,
    pitch: preset.pitch * pitchScale,
    rate: preset.rate,
    useCustom: false,
  });
  audio.setPackClips({});
}

function applySettings() {
  game.applySettings(store.state.settings);
  game.refreshStats();
  audio.setEnabled(store.state.settings.sound !== false);
  if (store.state.settings.music === false) audio.stopMusic();
  else if (audio.ctx) audio.setMusicEnabled(true);
}

async function applyLanguage(code) {
  currentLang = code;
  store.setSetting("lang", code);
  localStorage.setItem("ktp.lang", code);
  const active =
    code === "auto" ? (tgUser()?.language_code || navigator.language || "en").slice(0, 2) : code;
  setLang(active);
  applyTranslations();
  if (game) game.weaponId = game.weaponId;
  renderDock();
  updateCoins(true);
  if (game) game.refreshStats();
}

/* ── modals ─────────────────────────────────────────────────────────────── */

const baseCtx = () => ({
  store,
  manifest,
  demoMode,
  game,
  playerId,
  applyCosmetics,
  applyVoice,
  applySettings,
  applyLanguage,
  refresh: () => {
    updateCoins();
    renderDockStates();
  },
});

function openShop() {
  audio.sfx("open");
  haptic("select");
  openModal({
    title: `🛒 ${t("shop")}`,
    body: buildShop({
      ...baseCtx(),
      refresh: () => {
        updateCoins();
        renderDockStates();
        applySettings();
      },
      onEquip: (id) => {
        game.setWeapon(id);
        renderDockStates();
      },
    }),
  });
}

function openStudio() {
  audio.sfx("open");
  haptic("select");
  openModal({
    title: `🎨 ${t("studio")}`,
    body: buildStudio({
      ...baseCtx(),
      refresh: () => {
        updateCoins();
        renderDockStates();
      },
    }),
    onClose: () => cancelRecording(),
  });
}

function openSettings() {
  audio.sfx("open");
  haptic("select");
  openModal({
    title: `⚙️ ${t("settings")}`,
    body: buildSettings(baseCtx()),
  });
}

function openBoard() {
  audio.sfx("open");
  haptic("select");
  openModal({ title: `🏆 ${t("leaderboard")}`, body: buildBoard(baseCtx()) });
}

function bindActions() {
  document.getElementById("btnShop")?.addEventListener("click", openShop);
  document.getElementById("btnStudio")?.addEventListener("click", openStudio);
  document.getElementById("btnSettings")?.addEventListener("click", openSettings);
  document.getElementById("btnBoard")?.addEventListener("click", openBoard);
  dom.canvas.addEventListener("pointerdown", () => {
    if (store.state.seen.intro) dom.stageHint?.classList.add("gone");
  });
}

/* ── rounds, scoring, telemetry ─────────────────────────────────────────── */

function handleRoundEnd(result) {
  const previousBest = store.state.stats.bestRound;
  store.recordRound({ damage: result.damage, combo: result.combo, ko: true });
  toast(`${t("roundOver", { n: result.round })} · +${fmt(result.coins)} 🪙`, "good");
  if (result.damage > previousBest && result.damage > 0) {
    setTimeout(() => toast(`🏅 ${t("best")}`, "good"), 900);
  }
  bestSeen = Math.max(bestSeen, result.damage);
  submitScore(result);
  updateCoins(true);
}

function handleMilestone(event) {
  if (event.type === "rage") {
    toast(`🔥 ${t("rage")}`, "good");
  }
}

async function submitScore(result) {
  if (!result?.damage) return;
  try {
    await fetch("/api/score", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Init-Data": initData(),
      },
      body: JSON.stringify({
        damage: result.damage,
        combo: result.combo,
        kos: result.kos || 0,
        lang: displayLang(),
        ...(demoMode ? { guestId: previewGuestId() } : {}),
      }),
    });
  } catch {
    /* offline — keep playing */
  }
}

async function startSession() {
  try {
    const res = await fetch("/api/session", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Init-Data": initData(),
      },
      body: JSON.stringify({
        lang: displayLang(),
        ...(demoMode ? { guestId: previewGuestId() } : {}),
      }),
    });
    if (!res.ok) return;
    const data = await res.json();
    playerId = data.player?.id ?? null;
    if (!demoMode && data.player?.name) {
      const nameEl = document.getElementById("hudName");
      if (nameEl) nameEl.textContent = data.player.name;
    }
  } catch {
    /* preview mode */
  }
}

/* ── go ─────────────────────────────────────────────────────────────────── */

boot().catch((error) => {
  console.error("[boot]", error);
  if (dom.splashHint) dom.splashHint.textContent = "Something went wrong — tap to retry";
  dom.splash?.addEventListener("click", () => location.reload());
});

// expose a few handles for debugging / automated checks
window.__KTP__ = {
  get game() {
    return game;
  },
  store,
  audio,
  get manifest() {
    return manifest;
  },
  get playerId() {
    return playerId;
  },
  platform,
  closeModal,
};
