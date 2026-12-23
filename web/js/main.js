/* Kick the Professor — application bootstrap. */

import { store } from "./store.js?v=2";
import {
  initTelegram,
  tgUser,
  initData,
  haptic,
  platform,
  previewGuestId,
} from "./telegram.js?v=2";
import { setLang, applyTranslations, t, fmt } from "./i18n.js?v=2";
import { fetchConfig, loadImage, findAsset } from "./assets.js?v=2";
import { Game } from "./game.js?v=2";
import { audio } from "./audio.js?v=2";
import { WEAPONS, WEAPON_BY_ID, BUILTIN_VOICES, weaponLabel } from "./content.js?v=2";
import { weaponIcon } from "./weaponry.js?v=2";
import { openModal, closeModal, initModal, toast, el, modalOpen } from "./ui.js?v=2";
import { buildShop } from "./shop.js?v=2";
import { buildStudio, cancelRecording } from "./studio.js?v=2";
import { buildSettings } from "./settings.js?v=2";
import { buildBoard } from "./board.js?v=2";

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
  const unlock = () => {
    audio.init();
    audio.setEnabled(store.state.settings.sound !== false);
    if (store.state.settings.music !== false) audio.setMusicEnabled(true);
    store.state.seen.intro = true;
    store.save();
    dom.stageHint?.classList.add("gone");
    window.removeEventListener("pointerdown", unlock);
  };
  window.addEventListener("pointerdown", unlock, { once: true });

  window.addEventListener("pointerdown", () => audio.init());
  window.addEventListener("touchend", () => audio.init(), { passive: true });
  window.addEventListener("keydown", () => audio.init());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) audio.init();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modalOpen()) return;
  });

  // The Telegram sheet changes height without a window resize event.
  window.Telegram?.WebApp?.onEvent?.("viewportChanged", () => game?.resize());
  window.Telegram?.WebApp?.onEvent?.("fullscreenChanged", () => game?.resize());

  // iOS WebView ignores user-scalable=no, so a quick tapping streak triggers
  // double-tap or pinch zoom. Block those gestures outside real controls.
  let lastTouchEnd = 0;
  document.addEventListener("gesturestart", (event) => event.preventDefault());
  document.addEventListener("gesturechange", (event) => event.preventDefault());
  document.addEventListener("dblclick", (event) => event.preventDefault());
  document.addEventListener(
    "touchend",
    (event) => {
      const now = Date.now();
      const target = event.target;
      const interactive =
        target && target.closest && target.closest("button, a, input, textarea, select, [contenteditable]");
      if (!interactive && now - lastTouchEnd < 340) event.preventDefault();
      lastTouchEnd = now;
    },
    { passive: false }
  );
  document.addEventListener(
    "touchmove",
    (event) => {
      if (event.touches && event.touches.length > 1) event.preventDefault();
    },
    { passive: false }
  );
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

let koBannerTimer = null;

function showKoBanner(result) {
  const banner = document.getElementById("koBanner");
  if (!banner) return;
  banner.classList.toggle("calm", Boolean(store.state.settings.reduceGlow));
  banner.innerHTML = `
    <div class="ko-burst" aria-hidden="true"></div>
    <div class="ko-stack">
      <span class="ko-kicker">${t("roundOver", { n: result.round })}</span>
      <strong class="ko-word">K.O.</strong>
      <span class="ko-stats">${fmt(result.damage)} DMG${result.combo > 1 ? ` · ×${result.combo} COMBO` : ""}</span>
      <span class="ko-coins">+${fmt(result.coins)} <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#b0691a"/><circle cx="12" cy="12" r="9.4" fill="#ffe27a"/><path d="M12 7.4l1.4 3 3.2.4-2.4 2.2.6 3.2L12 14.7l-2.8 1.5.6-3.2-2.4-2.2 3.2-.4z" fill="#fff8dc" stroke="#a35f13" stroke-width="0.6"/></svg></span>
    </div>`;
  banner.hidden = false;
  banner.classList.remove("play");
  void banner.offsetWidth;
  banner.classList.add("play");
  clearTimeout(koBannerTimer);
  koBannerTimer = setTimeout(() => {
    banner.hidden = true;
    banner.classList.remove("play");
  }, 1850);
}

function handleRoundEnd(result) {
  const previousBest = store.state.stats.bestRound;
  store.recordRound({ damage: result.damage, combo: result.combo, ko: true });
  showKoBanner(result);
  if (result.damage > previousBest && result.damage > 0) {
    setTimeout(() => toast(`🏅 ${t("best")}`, "good"), 1100);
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
