import { CAMERA_UNIFORMS, Renderer } from './gl.js?v=bb30a77';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const isJump = params.has('jump');
const isAuto = params.get('auto') === '1';
const teacherSlot = isJump || isAuto;
const STUDENT_SAVE_KEY = 'gasIsland_v1';
const TEACHER_SAVE_KEY = 'gasIsland_v1_jump';
const STUDENT_NAME_KEY = 'gasIsland_name';
const TEACHER_NAME_KEY = 'gasIsland_name_jump';
const PENDING_INTRO_KEY = 'gasIsland_pendingIntro';
const SAVE_KEY = teacherSlot ? TEACHER_SAVE_KEY : STUDENT_SAVE_KEY;
const INTRO_SAVE_KEY = teacherSlot ? PENDING_INTRO_KEY + '_jump' : PENDING_INTRO_KEY;
const NAME_KEY = teacherSlot ? TEACHER_NAME_KEY : STUDENT_NAME_KEY;
const STORAGE_NOTICE = '이 창에서는 저장이 되지 않아요. 이어하기를 하려면 개인 정보 보호(시크릿) 창이 아닌 일반 창에서 열어 주세요.';
const BAD_SAVE_NOTICE = '저장된 기록을 불러오지 못했어요. 새로 시작해 주세요.';
let storageAvailable = false;
let saveWarningShown = false;
let savingPreIntro = false;
let restarting = false;

function withStorage(operation, fallback) {
  try {
    return operation(window.localStorage);
  } catch {
    return fallback;
  }
}

const readStorage = (key) => withStorage((storage) => storage.getItem(key), null);

function probeStorage() {
  const key = 'gasIsland_storageProbe';
  return withStorage((storage) => {
    storage.setItem(key, '1');
    try {
      return storage.getItem(key) === '1';
    } finally {
      storage.removeItem(key);
    }
  }, false);
}

function clearSave(all = false) {
  const keys = all
    ? [STUDENT_SAVE_KEY, TEACHER_SAVE_KEY, PENDING_INTRO_KEY, PENDING_INTRO_KEY + '_jump', STUDENT_NAME_KEY, TEACHER_NAME_KEY]
    : [SAVE_KEY, INTRO_SAVE_KEY];
  for (const key of keys) withStorage((storage) => storage.removeItem(key));
  $('btnCont').classList.add('off');
}

function titleNotice(message) {
  $('saveNotice').textContent = message;
  $('saveNotice').classList.toggle('off', !message);
}

function persistSave(value) {
  if (!storageAvailable || restarting) return;
  const saved = withStorage((storage) => {
    storage.setItem(SAVE_KEY, value);
    if (savingPreIntro) storage.setItem(INTRO_SAVE_KEY, '1');
    else storage.removeItem(INTRO_SAVE_KEY);
    return true;
  }, false);
  if (!saved && !saveWarningShown) {
    saveWarningShown = true;
    onUi(10, 0, 0, '저장 공간이 없어 저장하지 못했어요.');
  }
}

const CAM_KEY = 'gasIsland_cam';
const SENS_KEY = 'gasIsland_sens';
const SENSITIVITY = [
  ['slow', '느리게', 0.0015],
  ['normal', '보통', 0.0025],
  ['fast', '빠르게', 0.004],
];
let mouseSensitivity = 1;
function cameraMode() {
  const mode = params.get('cam');
  if (mode === 'top' || mode === '3p') {
    withStorage((storage) => storage.setItem(CAM_KEY, mode));
    return mode;
  }
  return readStorage(CAM_KEY);
}

// ------------------------------------------------------------------ data
const GAS = [
  { name: '산소', sym: 'O₂', c: '#48a9f2', img: 'g_o2', prop: '숨 쉬는 데 꼭 필요하고, 다른 물질이 타는 것을 도와요.', uses: ['휴대용 산소통 · 고압 산소 치료 장치', '어항 산소 발생기', '불이 잘 타도록 도와요'] },
  { name: '이산화 탄소', sym: 'CO₂', c: '#8fa4b8', img: 'g_co2', prop: '공기보다 무거워 아래로 가라앉고, 불이 타는 것을 막아요.', uses: ['소화기 (불을 덮어 공기를 막아요)', '탄산음료의 톡 쏘는 맛'] },
  { name: '질소', sym: 'N₂', c: '#a58be6', img: 'g_n2', prop: '식품을 신선하게 보존하고, 에어백을 채워 충격을 줄여요.', uses: ['과자 봉지 · 식품 포장', '자동차 에어백'] },
  { name: '수소', sym: 'H₂', c: '#36c58f', img: 'g_h2', prop: '친환경 연료예요. 연료로 쓰면 물만 생겨요.', uses: ['수소 연료 전지 드론', '수소 자동차'] },
  { name: '헬륨', sym: 'He', c: '#f26aa9', img: 'g_he', prop: '공기보다 가벼워서 위로 뜨고, 불에 타지 않아 안전해요.', uses: ['풍선', '비행선'] },
];
const SPARK = { name: '불꽃 점화기', sym: 'C', c: '#ff8a3d', img: 'i_spark', prop: 'C를 누르면 불꽃이 튀어요. 산소를 만나면 펑! 수소를 만나면 쾅!', uses: ['C: 불꽃 튀기기', '산소 + 불꽃 = 펑!', '수소 + 불꽃 = 쾅!'] };
// stamp index -> [gas, use index]
const STAMPS = [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [2, 0], [2, 1], [3, 0], [3, 1], [4, 0], [4, 1]];
const CARD = [
  { title: '활활 산소 씨', line: '나는 숨 쉬는 데 꼭 필요해!\n불이 잘 타도록 도와주기도 하지.' },
  { title: '톡톡 이산화 탄소 씨', line: '나는 공기보다 무거워서 아래로 가라앉아.\n불을 끄고, 탄산음료를 톡 쏘게 해!' },
  { title: '빵빵 질소 씨', line: '나는 과자를 신선하게 지키고,\n에어백 속에서 너를 보호해!' },
  { title: '반짝 수소 씨', line: '나는 친환경 연료야.\n나를 연료로 쓰면 물만 남아!' },
  { title: '둥실둥실 헬륨 씨', line: '나는 공기보다 가벼워서\n풍선과 비행선을 하늘로 띄워!' },
];
const SPK = [
  { n: '후후', img: 'p_huhu', c: '#7fc8f0' },
  { n: '고래 선장', img: 'p_captain', c: '#2f4a8a' },
  { n: '하나 의사', img: 'p_doctor', c: '#3fa7d6' },
  { n: '불끄미 대장', img: 'p_chief', c: '#e0573a' },
  { n: '톡톡 사장', img: 'p_soda', c: '#e8423f' },
  { n: '바삭 할머니', img: 'p_grandma', c: '#8f78d4' },
  { n: '발명가 수아', img: 'p_inventor', c: '#3f9a4a' },
  { n: '둥실 할아버지', img: 'p_balloon', c: '#f26aa9' },
  { n: '광부 돌쇠', img: 'p_miner', c: '#c9a227' },
  { n: '어부 아저씨', img: null, c: '#3f6fa8', i: '어' },
  { n: '새롬', img: null, c: '#f26d8a', i: '새' },
  { n: '다온', img: null, c: '#4f8fd6', i: '다' },
  { n: '하람', img: null, c: '#d9a520', i: '하' },
  { n: '', img: null, c: '#b98a4e', i: '', sign: true },
  { n: '정비공 볼트', img: null, c: '#586387', i: '볼' },
  { n: '잡화점 주인 모아', img: null, c: '#297b78', i: '모' },
  { n: '옷가게 주인 실비', img: null, c: '#97517d', i: '실' },
];
// preload portraits
SPK.forEach((s) => { if (s.img) { const im = new Image(); im.src = `assets/art/${s.img}.webp?v=bb30a77`; } });
GAS.forEach((g) => { const im = new Image(); im.src = `assets/art/${g.img}.webp?v=bb30a77`; });

// ------------------------------------------------------------------ engine
const canvas = $('gl');
let R;
try { R = new Renderer(canvas); } catch (e) { fatal('이 브라우저에서는 게임을 실행할 수 없어요.<br>크롬이나 엣지 최신 버전으로 열어 주세요.<br><small>' + e.message + '</small>'); throw e; }
const oldSound = readStorage('gasIsland_sound');
const soundPreferences = {
  music: (readStorage('gasIsland_music') ?? oldSound) !== 'off',
  effects: (readStorage('gasIsland_effects') ?? oldSound) !== 'off',
};
let snd, earlySoundContext, pendingSong;
function initSound() {
  if (snd) {
    snd.init();
    return;
  }
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  earlySoundContext ??= new Audio();
  if (earlySoundContext.state === 'suspended') earlySoundContext.resume().catch(() => {});
}
function playMusic(id) {
  pendingSong = id;
  snd?.music(id);
}
function loadSound() {
  import('./audio.js?v=bb30a77').then(({ Sound }) => {
    snd = new Sound(soundPreferences);
    if (pendingSong != null) snd.music(pendingSong);
    if (earlySoundContext) {
      snd.init(earlySoundContext);
      earlySoundContext = null;
    }
  }).catch(() => {});
}
let ex = null, mem = null;
const dec = new TextDecoder();
const str = (p, n) => dec.decode(new Uint8Array(mem.buffer, p, n));
const state = { started: false, paused: false, dialogOpen: false, itemOpen: false, dexOpen: false, mapOpen: false, closetOpen: false, shopOpen: false, menuOpen: false, ending: false, low: { w: 320, h: 180, scale: 4 }, gases: 0, sel: 0, stamps: 0, bubbles: 0, coins: 0, iron: 0, hearts: 6, maxh: 6, mapId: 0 };

function fatal(html) { const f = $('fatal'); f.innerHTML = html; f.classList.remove('off'); }

const imports = {
  env: {
    js_log: (p, n) => console.log('[wasm]', str(p, n)),
    js_say: (s, p, n) => Dialog.say(s, str(p, n)),
    js_ui: (k, a, b, p, n) => onUi(k, a, b, str(p, n)),
    js_sfx: (id, v, pi) => snd?.sfx(id, v, pi),
    js_music: playMusic,
  },
};

async function boot() {
  const res = await fetch('game.wasm?v=bb30a77');
  const buf = await res.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(buf, imports);
  ex = instance.exports;
  mem = ex.memory;
  ex.init(params.has('seed') ? (+params.get('seed') | 0) || 1 : (Math.random() * 1e9) | 0 || 1);
  ex.set_cam_mode?.(cameraMode() === 'top' ? 1 : 0);
  const storedSensitivity = readStorage(SENS_KEY);
  const savedSensitivity = SENSITIVITY.findIndex(([key]) => key === storedSensitivity);
  mouseSensitivity = savedSensitivity < 0 ? 1 : savedSensitivity;
  $('loading').textContent = '';
  document.querySelector('[data-m="closet"]').classList.toggle('off', !ex.look_count);
  storageAvailable = probeStorage();
  if (params.has('reset')) {
    clearSave(true);
    const url = new URL(location.href);
    url.searchParams.delete('reset');
    history.replaceState(history.state, '', url);
  }
  $('btnCont').classList.toggle('off', !storageAvailable || !readStorage(SAVE_KEY));
  if (!storageAvailable) titleNotice(STORAGE_NOTICE);
  requestAnimationFrame(loop);
  loadSound();
  // Teacher/testing fast path, after the engine has finished booting.
  if (isAuto) setTimeout(() => { state.name = '선생님'; startGame(false); }, 600);
}

// ------------------------------------------------------------------ input
const keys = new Set();
const K = { up: 1, down: 2, left: 4, right: 8, a: 16, dodge: 32, sprint: 64, rotl: 256, rotr: 512, spark: 32768, gas: 65536, self: 131072, bike: 262144, hint: 1 << 20 };
const MOVEMENT = K.up | K.down | K.left | K.right;
const FORGE_OBJECTIVE = 111;
const KEYMAP = {
  ArrowUp: K.up, KeyW: K.up, ArrowDown: K.down, KeyS: K.down, ArrowLeft: K.left, KeyA: K.left, ArrowRight: K.right, KeyD: K.right,
  KeyF: K.a, Enter: K.a, NumpadEnter: K.a,
  Space: K.dodge, ShiftLeft: K.sprint, ShiftRight: K.sprint,
  KeyQ: K.rotl, KeyE: K.rotr,
  KeyX: K.gas, KeyC: K.spark, KeyR: K.self, KeyB: K.bike, KeyH: K.hint,
  Digit1: 1024, Digit2: 2048, Digit3: 4096, Digit4: 8192, Digit5: 16384,
  Numpad1: 1024, Numpad2: 2048, Numpad3: 4096, Numpad4: 8192, Numpad5: 16384,
};
let touchBits = 0;
let latchBits = 0; // presses that happened since the last frame (so quick taps are never lost)
let mouseBits = 0;
let objectiveCode = 0;
let forgeTapAim = false;
const mouse = { x: 0, y: 0, in: false };
const joy = { x: 0, y: 0 };
function keyBits() {
  let b = touchBits | latchBits | mouseBits;
  for (const k of keys) b |= KEYMAP[k] || 0;
  latchBits = 0;
  return b;
}
const playing = () => state.started && !state.ending && !state.dexOpen && !state.mapOpen && !state.menuOpen && !state.itemOpen && !state.closetOpen && !state.shopOpen && !portraitBlocked();
const thirdPerson = () => ex?.cam_mode?.() === 0;
const cameraPlayable = () => playing() && !state.dialogOpen && $('help').classList.contains('off');
const pointerLocked = () => document.pointerLockElement === canvas;
let wasLocked = false;
let lockPending = null;
let lockRefused = false;
let resumeCameraAfterDialogue = false;
let releaseForModal = false;
let escapeUnlockUntil = 0;
let fullscreenExitUntil = 0;
const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement;
let wasFullscreen = !!fullscreenElement();

function setupFullscreen() {
  const root = document.documentElement;
  const standard = root.requestFullscreen && document.exitFullscreen && document.fullscreenEnabled !== false;
  const webkit = root.webkitRequestFullscreen && document.webkitExitFullscreen && document.webkitFullscreenEnabled !== false;
  const supported = !!(standard || webkit);
  const buttons = [...document.querySelectorAll('[data-fullscreen]')];

  function syncButtons() {
    const active = !!fullscreenElement();
    const label = active ? '전체 화면 끝내기' : '전체 화면';
    for (const button of buttons) {
      if (button.id === 'btnFullscreenHud') {
        button.title = label;
        button.setAttribute('aria-label', label);
        button.firstElementChild.textContent = active ? '×' : '⛶';
      } else {
        button.textContent = label;
      }
      button.classList.toggle('off', !supported);
    }
  }

  async function changeFullscreen() {
    const active = !!fullscreenElement();
    if (active === wasFullscreen) return;
    // Fullscreen and pointer-lock events can arrive on either side of Escape.
    if (!active) fullscreenExitUntil = performance.now() + 250;
    wasFullscreen = active;
    lockRefused = false;
    syncButtons();
    queueViewportUpdate();
    if (active) {
      try { await window.screen.orientation?.lock?.('landscape'); } catch { /* optional on Android */ }
    }
  }

  for (const event of ['fullscreenchange', 'webkitfullscreenchange']) {
    document.addEventListener(event, changeFullscreen);
  }
  for (const button of buttons) {
    button.addEventListener('click', async () => {
      if (!supported) return;
      try {
        if (fullscreenElement()) {
          if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
          else await document.webkitExitFullscreen();
        } else if (standard) await root.requestFullscreen({ navigationUI: 'hide' });
        else await root.webkitRequestFullscreen();
      } catch { /* The browser can refuse fullscreen. */ }
    });
  }
  syncButtons();

  const standalone = navigator.standalone || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  const safariOnIPhone = /iPhone.*Version\/[\d.]+.*Safari\//.test(navigator.userAgent);
  const tipKey = 'gasIsland_homeScreenTipDismissed';
  if (!supported && safariOnIPhone && !standalone && !readStorage(tipKey)) {
    $('homeScreenTip').classList.remove('off');
    $('dismissHomeScreenTip').onclick = () => {
      $('homeScreenTip').classList.add('off');
      withStorage((storage) => storage.setItem(tipKey, '1'));
    };
  }
}

function releaseCameraLock() {
  if (!lockPending && !pointerLocked()) return;
  releaseForModal = true;
  if (pointerLocked()) document.exitPointerLock();
}

function rejectCameraLock() {
  if (!lockPending) return;
  if (lockPending === 'canvas') lockRefused = true;
  lockPending = null;
  releaseForModal = false;
}

function requestCameraLock(source) {
  if (!cameraPlayable() || !thirdPerson() || pointerLocked() || !canvas.requestPointerLock) return false;
  if (lockRefused) return false;
  if (lockPending) return true;
  lockPending = source;
  try {
    canvas.requestPointerLock()?.catch(rejectCameraLock);
  } catch {
    rejectCameraLock();
  }
  return true;
}

function desktopCameraGesture(event) {
  return event?.isTrusted === true
    && (!isTouch || hasMouse.matches)
    && (!event.pointerType || event.pointerType === 'mouse')
    && navigator.userActivation?.isActive !== false;
}

function withResumeCamera(action) {
  return (event) => {
    const wasPlayable = cameraPlayable();
    action(event);
    if (!wasPlayable && !resumeCameraAfterDialogue && desktopCameraGesture(event)) requestCameraLock('resume');
  };
}

document.addEventListener('pointerlockerror', () => {
  if (lockPending) rejectCameraLock();
});
document.addEventListener('pointerlockchange', () => {
  const locked = pointerLocked();
  lockPending = null;
  if (locked) {
    wasLocked = true;
    if (releaseForModal || !cameraPlayable() || !thirdPerson()) releaseCameraLock();
    return;
  }
  if (!wasLocked) return;
  wasLocked = false;
  mouseBits = 0;
  latchBits &= ~(K.gas | K.spark);
  const openMenu = !releaseForModal && !wasFullscreen && performance.now() >= fullscreenExitUntil && cameraPlayable();
  releaseForModal = false;
  if (openMenu) {
    // Chromium can deliver the unlocking Esc on either side of this event.
    escapeUnlockUntil = performance.now() + 250;
    toggleMenu(true);
  }
});

addEventListener('keydown', withResumeCamera((e) => {
  if (portraitBlocked()) return;
  if (e.code === 'Escape' && (pointerLocked() || wasFullscreen || performance.now() < Math.max(escapeUnlockUntil, fullscreenExitUntil))) return;
  if (state.shopOpen) { shopKeydown(e); return; }
  if (state.closetOpen) { closetKeydown(e); return; }
  if (!$('help').classList.contains('off')) {
    if (e.code === 'Escape') closeHelp();
    return;
  }
  if (!state.started || e.target?.tagName === 'INPUT') return;
  if (state.mapOpen) {
    if (e.code === 'Tab') e.preventDefault();
    if (!e.repeat && (e.code === 'KeyM' || e.code === 'Escape')) toggleMap(false);
    return;
  }
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  initSound();
  if (e.repeat) return;
  if (e.code === 'KeyM') { toggleMap(); return; }
  if (e.code === 'Tab' || e.code === 'KeyI') { if (state.started && !state.ending) toggleDex(); return; }
  if (e.code === 'Escape') { if (state.dexOpen) toggleDex(false); else if (state.started && !state.ending) toggleMenu(); return; }
  if (state.dexOpen || state.menuOpen) return;
  if (state.itemOpen) { if (['KeyF', 'Enter', 'Space'].includes(e.code)) ItemGet.close(e); return; }
  if (state.dialogOpen) { if (['KeyF', 'Enter', 'Space', 'NumpadEnter'].includes(e.code)) Dialog.advance(e); return; }
  if (KEYMAP[e.code] & MOVEMENT) forgeTapAim = false;
  keys.add(e.code);
  latchBits |= KEYMAP[e.code] || 0;
}));
addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Escape') escapeUnlockUntil = 0;
});
addEventListener('blur', () => { keys.clear(); mouseBits = 0; forgeTapAim = false; });
// mouse: aim with the cursor, left = gas gun, right = spark, wheel = zoom
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; mouse.in = true; } });
canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') mouse.in = false; });
document.addEventListener('mousemove', (e) => {
  if (!pointerLocked() || !cameraPlayable() || !thirdPerson() || !(e.movementX || e.movementY)) return;
  const radiansPerPixel = SENSITIVITY[mouseSensitivity][2];
  ex.cam_orbit(-e.movementX * radiansPerPixel, e.movementY * radiansPerPixel * 180 / Math.PI);
});
canvas.addEventListener('pointerdown', withResumeCamera((e) => {
  if (e.pointerType !== 'mouse') return;
  initSound();
  touchCamera = false;
  forgeTapAim = false;
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.in = true;
  if (state.itemOpen) { ItemGet.close(e); return; }
  if (state.dialogOpen) { Dialog.advance(e); return; }
  if (!cameraPlayable()) return;
  const bit = e.button === 0 ? K.gas : e.button === 2 ? K.spark : 0;
  if (!bit) return;
  if (requestCameraLock('canvas')) return;
  if (!pointerLocked()) canvas.setPointerCapture(e.pointerId);
  mouseBits |= bit; latchBits |= bit;
}));
addEventListener('mouseup', (e) => {
  const bit = e.button === 0 ? K.gas : e.button === 2 ? K.spark : 0;
  mouseBits &= ~bit;
});
canvas.addEventListener('pointercancel', () => { mouseBits = 0; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!ex || !state.started) return;
  const factor = e.deltaY > 0 ? 1.08 : 1 / 1.08;
  if (!ex.cam_mode || ex.cam_mode() === 1) ex.zoom_by(factor);
  else ex.cam_zoom_by(factor);
}, { passive: false });
function sendAim() {
  const active = cameraPlayable();
  const locked = pointerLocked();
  const mouseLook = active && thirdPerson();
  const crosshair = mouseLook && (locked || touchCamera);
  $('crosshair').classList.toggle('off', !crosshair);
  $('mouseLookHint').classList.toggle('off', !(mouseLook && !locked && (!isTouch || hasMouse.matches)));
  ex.set_aim_mode?.(touchCamera && !locked ? 2 : crosshair ? 1 : 0);
  document.body.classList.toggle('aiming', active && mouse.in && !crosshair);
  const lw = state.low.w, lh = state.low.h;
  if (crosshair) {
    ex.aim(0, (0.42 - 0.5) * lh, 1);
    return;
  }
  if (joy.x || joy.y) forgeTapAim = false;
  if (active && touchCamera && !thirdPerson() && forgeTapAim && state.sel === 0 && ((touchBits | latchBits) & K.gas)) {
    const point = forgeScreenPoint(-1);
    if (point) {
      ex.aim(point[0], point[1], 1);
      return;
    }
  }
  const r = canvas.getBoundingClientRect();
  const x = (mouse.x - r.left) / r.width * lw - lw / 2;
  const y = (mouse.y - r.top) / r.height * lh - lh / 2;
  ex.aim(x, y, mouse.in && active ? 1 : 0);
}

// touch controls
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const hasMouse = matchMedia('(any-pointer: fine)');
let touchCamera = isTouch && !hasMouse.matches;
if (isTouch) {
  document.body.classList.add('touch');
  $('sparkhint').querySelector('.spk').textContent = 'C';
  const selfHelp = document.createElement('div');
  selfHelp.innerHTML = '<kbd>나에게:</kbd><span>산소 숨쉬기 · 질소 방석 · 헬륨 풍선</span>';
  $('touchHelp').append(selfHelp);
}
function setupTouch() {
  const stick = $('stick'), knob = $('knob'), touch = $('touch'), minimap = $('minimap');
  const topHud = [...document.querySelectorAll('.hud-left, .hud-right, #objective')];
  let sid = null, cx = 0, cy = 0, knobRadius = 0;
  const inputRadius = 60;
  const move = (x, y) => {
    const dx = x - cx, dy = y - cy;
    const radius = Math.max(inputRadius, Math.hypot(dx, dy));
    const nx = dx / radius, ny = dy / radius;
    knob.style.transform = `translate(${nx * knobRadius}px, ${ny * knobRadius}px)`;
    const m = Math.hypot(nx, ny);
    joy.x = m < 0.18 ? 0 : nx; joy.y = m < 0.18 ? 0 : ny;
  };
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const begin = (event, floating) => {
    if (sid !== null) return false;
    const field = touch.getBoundingClientRect();
    // A touch with no usable position or a hidden control layer must not leave the stick at the corner.
    if (floating && !(Number.isFinite(event.clientX) && Number.isFinite(event.clientY) && field.width > 0 && field.height > 0)) return false;
    initSound();
    sid = event.pointerId;
    if (floating) {
      // Plain left/top, kept fully on screen; the stylesheet never has to resolve a variable for the position.
      const half = stick.offsetWidth / 2 + 4;
      stick.style.left = `${clamp(event.clientX - field.left, half, field.width - half)}px`;
      stick.style.top = `${clamp(event.clientY - field.top, half, field.height - half)}px`;
      stick.classList.add('floating');
    }
    const r = stick.getBoundingClientRect();
    cx = r.left + r.width / 2;
    cy = r.top + r.height / 2;
    knobRadius = (stick.clientWidth - knob.offsetWidth) / 2;
    move(event.clientX, event.clientY);
    return true;
  };
  stick.addEventListener('pointerdown', (event) => begin(event, false));
  const reset = () => {
    sid = null;
    joy.x = joy.y = 0;
    knob.style.transform = '';
    stick.classList.remove('floating');
    stick.style.removeProperty('left');
    stick.style.removeProperty('top');
  };
  // The finger is followed on the window, not on the stick: a floating stick ignores pointer events, and a
  // lifted finger whose pointerup went to another element used to leave the stick pinned where it began.
  const track = (type, fn) => window.addEventListener(type, (e) => { if (sid !== null && e.pointerId === sid) fn(e); }, true);
  track('pointermove', (e) => move(e.clientX, e.clientY));
  track('pointerup', reset);
  track('pointercancel', reset);
  const noTouches = (e) => { if (sid !== null && e.touches.length === 0) reset(); };
  document.addEventListener('touchend', noTouches, true);
  document.addEventListener('touchcancel', noTouches, true);
  window.addEventListener('blur', reset);
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); });
  const btn = (el, bit, onDown) => {
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); initSound(); el.setPointerCapture(e.pointerId); if (onDown && onDown()) return; touchBits |= bit; latchBits |= bit; });
    const up = () => { touchBits &= ~bit; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
  };
  btn($('tA'), K.a, () => { if (state.itemOpen) { ItemGet.close(); return true; } if (state.dialogOpen) { Dialog.advance(); return true; } return false; });
  btn($('tB'), K.gas, () => state.itemOpen);
  btn($('tSw'), 0, () => { cycleGas(); return true; });
  btn($('tC'), K.spark);
  btn($('tE'), K.self);
  btn($('tBike'), K.bike);
  if ($('tD')) btn($('tD'), K.dodge);
  const tryFloatingStick = (event) => {
    if (!cameraPlayable() || touch.classList.contains('off')) return false;
    const field = canvas.getBoundingClientRect();
    if (event.clientX >= field.left + field.width * 0.4) return false;
    if (topHud.some((el) => event.clientY < el.getBoundingClientRect().bottom)) return false;
    // The minimap passes pointer events through to the canvas.
    const map = minimap.getBoundingClientRect();
    if (event.clientX >= map.left && event.clientX < map.right && event.clientY < map.bottom) return false;
    return begin(event, true);
  };
  return { reset, tryFloatingStick };
}
const { reset: resetStick, tryFloatingStick } = setupTouch();
setupTouchOrbit();

// A phone's soft keyboard leaves one short band of a landscape screen. While a text field has focus the
// registration card shows number, name and start in one row (CSS `body.typing`), and the page is put back
// at the top when the keyboard goes away so no screen stays pushed up.
const textField = (el) => el instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range', 'submit', 'reset'].includes(el.type);
const updateTyping = () => document.body.classList.toggle('typing', isTouch && textField(document.activeElement));
document.addEventListener('focusin', updateTyping);
document.addEventListener('focusout', () => setTimeout(() => {
  updateTyping();
  if (!document.body.classList.contains('typing')) scrollTo(0, 0);
}, 60));

// iOS reports the band above the keyboard's form bar (^ v ✓) as `visualViewport.height`: about 50 px in a
// landscape Safari with one tab, about 4 px with two or more tabs (tab bar). The one-row card needs
// TYPING_BAND_MIN px; below that no layout can show it, so the field is typed in the system's own prompt.
const TYPING_BAND_MIN = 44;
const FIELD_PROMPT = { inNum: '번호를 적고 ↵ 를 눌러요 (숫자)', inName: '이름을 적고 ↵ 를 눌러요' };
let typingRoomTimer = 0;
function typedInPrompt(el, answer) {
  const text = el.id === 'inNum' ? answer.replace(/\D/g, '') : answer.trim();
  return el.maxLength > 0 ? text.slice(0, el.maxLength) : text;
}
function checkTypingRoom() {
  clearTimeout(typingRoomTimer);
  // Wait until the keyboard has finished opening; the band shrinks in steps while it slides up.
  typingRoomTimer = setTimeout(() => {
    const el = document.activeElement;
    const vv = window.visualViewport;
    if (!isTouch || !vv || !textField(el) || !FIELD_PROMPT[el.id] || vv.height >= TYPING_BAND_MIN) return;
    el.blur();
    const answer = prompt(FIELD_PROMPT[el.id], el.value);
    if (answer !== null) el.value = typedInPrompt(el, answer);
  }, 450);
}
document.addEventListener('focusin', checkTypingRoom);
window.visualViewport?.addEventListener('resize', checkTypingRoom);

const narrowPortrait = matchMedia('(orientation: portrait) and (max-width: 600px)');
const portraitBlocked = () => isTouch && narrowPortrait.matches;
narrowPortrait.addEventListener('change', () => {
  if (!portraitBlocked()) return;
  keys.clear();
  touchBits = latchBits = 0;
  resetStick();
  releaseCameraLock();
});
if (isTouch) {
  for (const event of ['contextmenu', 'gesturestart', 'gesturechange']) {
    document.addEventListener(event, (e) => {
      if (event !== 'contextmenu' || !e.target.closest?.('#inName')) e.preventDefault();
    }, { passive: false });
  }
}

function setupTouchOrbit() {
  const fingers = new Map();
  let forgeTap;
  const pinchSpan = () => {
    const [a, b] = fingers.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const canOrbit = () => thirdPerson() && cameraPlayable() && !pointerLocked();
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') touchCamera = true;
  }, true);
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    if (!thirdPerson() && objectiveCode === FORGE_OBJECTIVE && cameraPlayable()) {
      forgeTapAim = false;
      const point = forgeScreenPoint(7);
      const r = canvas.getBoundingClientRect();
      if (point && Math.hypot(
        e.clientX - r.left - (point[0] / state.low.w + 0.5) * r.width,
        e.clientY - r.top - (point[1] / state.low.h + 0.5) * r.height,
      ) <= 24) {
        forgeTap = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }
    }
    if (!fingers.size && tryFloatingStick(e)) return;
    if (!canOrbit() || fingers.size >= 2) return;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  canvas.addEventListener('pointermove', (e) => {
    const previous = fingers.get(e.pointerId);
    if (!previous) return;
    const span = fingers.size === 2 ? pinchSpan() : 0;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!canOrbit()) return;
    if (fingers.size === 2) {
      const nextSpan = pinchSpan();
      if (span > 0 && nextSpan > 0) ex.cam_zoom_by(span / nextSpan);
    } else {
      const radiansPerPixel = 0.006;
      const dx = e.clientX - previous.x, dy = e.clientY - previous.y;
      if (dx || dy) ex.cam_orbit(dx * radiansPerPixel, -dy * radiansPerPixel * 180 / Math.PI);
    }
  });
  const end = (e) => {
    fingers.delete(e.pointerId);
    if (forgeTap?.id === e.pointerId) forgeTap = undefined;
  };
  canvas.addEventListener('pointerup', (e) => {
    if (forgeTap?.id === e.pointerId) {
      forgeTapAim = cameraPlayable() && !thirdPerson() && objectiveCode === FORGE_OBJECTIVE &&
        Math.hypot(e.clientX - forgeTap.x, e.clientY - forgeTap.y) <= 12;
    }
    end(e);
  });
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('lostpointercapture', end);
}

function cycleGas() {
  for (let k = 1; k <= 5; k++) {
    const g = (state.sel + k) % 5;
    if (state.gases & (1 << g)) { latchBits |= 1024 << g; return; }
  }
}

const TOUCH_CONTROL_WORDING = [
  ['WASD로 움직이고 F로 말을 걸어. 마우스로 겨누고, 스페이스는 구르기, 쉬프트는 달리기! Q·E로 화면을 돌려 봐.', '왼쪽 동그라미로 움직이고 A 버튼을 눌러 말을 걸어. 구르기 버튼으로 위험을 피하고, 기체를 쓸 때는 화면을 보고 방향을 맞춰.'],
  ["기체 도감은 Tab 키나 화면의 '도감' 버튼으로 볼 수 있대!", "기체 도감은 화면의 '도감' 버튼으로 볼 수 있대!"],
  ["기체 도감(Tab)에서", "기체 도감('도감' 버튼)에서"],
  ['기체 도감 (Tab)', '기체 도감'],
  ['기체를 바꿀 땐 숫자 키 1~5! 꾹 누르는 Q·E로는 화면을 돌릴 수 있어.', "기체를 바꿀 땐 '기체 바꾸기' 버튼을 눌러!"],
  ['WASD로 움직이고, 내려가고 싶으면 스페이스!', '왼쪽 동그라미로 움직이고, 내려가고 싶으면 구르기 버튼!'],
  ['스페이스 / 터치로 계속', '터치로 계속'],
  ['스페이스를 누르면', '구르기 버튼을 누르면'],
  ['스페이스는 헬륨 글라이더', '구르기 버튼은 헬륨 글라이더'],
  ['한 번 더 스페이스!', '한 번 더 구르기 버튼을 눌러요!'],
  ['E는 질소 에어백', "'나에게' 버튼은 질소 에어백"],
  ['R은 질소 에어백', "'나에게' 버튼은 질소 에어백"],
  ['B로 타고 내려.', '바이크 버튼을 눌러 타고 내려.'],
  ['B로 타고 달려서 점프대', '바이크 버튼을 눌러 타고 점프대를 향해 달리기'],
  ['B로 바이크에 타.', '바이크 버튼을 눌러 타.'],
  ['W·S로 앞으로·뒤로, A·D로 핸들', '스틱을 위·아래로 밀면 앞으로·뒤로, 옆으로 밀면 핸들'],
  ['드론 조종 중 · 방향키로 날기 · F (터치 A)로 집기/내려놓기', '드론 조종 중 · 왼쪽 동그라미로 날기 · A 버튼으로 집기/내려놓기'],
  ['방향키를 꾹 눌러 달려', '왼쪽 동그라미를 갈 방향으로 밀어 달려'],
  ['F로 부품을 집어 봐. 터치 화면에서는 A야.', 'A 버튼으로 부품을 집어 봐.'],
  ['F로 부품을 내려놔. 터치 화면에서는 A야.', 'A 버튼으로 부품을 내려놔.'],
  ['방향키나 WASD로 조종해 부품 바로 위에서 F를 눌러. 터치 화면에서는 조이스틱으로 날고 A로 집어.', '왼쪽 동그라미로 날아가 부품 바로 위에서 A 버튼을 눌러 집어.'],
  ['방향키나 WASD로 착륙장 바로 위까지 날아가 F를 눌러. 터치 화면에서는 조이스틱으로 날고 A로 내려놔.', '왼쪽 동그라미로 착륙장 바로 위까지 날아가 A 버튼을 눌러 내려놔.'],
  ['F를 여러 번 눌러', 'A 버튼을 여러 번 눌러'],
  ['F를 눌러', 'A 버튼을 눌러'],
  ['F를 누르면', 'A 버튼을 누르면'],
  ['F를 누르고', 'A 버튼을 누르고'],
  ['F를 연타해서', 'A 버튼을 여러 번 눌러서'],
  ['F를 연타해', 'A 버튼을 여러 번 눌러'],
  ['F 연타로 흔들기', 'A 버튼을 여러 번 눌러 흔들기'],
  ['알맞은 기체를 숫자 키(1~5)로 고르고', "'기체 바꾸기'로 알맞은 기체를 고르고"],
  ['알맞은 기체를 숫자 키로 골라', "'기체 바꾸기'로 알맞은 기체를 골라"],
  ['숫자 1~5로 기체를 바꾸고', "'기체 바꾸기' 버튼으로 기체를 바꾸고"],
  ['마우스 오른쪽 버튼을 누르면', 'C 버튼을 누르면'],
  ['왼쪽 클릭으로 이산화 탄소(2)를 뿌려', "'기체 바꾸기'로 이산화 탄소를 고르고 X 버튼으로 뿌려"],
  ['마우스로 겨누고', '겨누고'],
  ['(오른쪽 클릭)', '(C 버튼)'],
  ['오른쪽 클릭해서', 'C 버튼을 눌러'],
  ['오른쪽 클릭으로', 'C 버튼으로'],
  ['(왼쪽 클릭)', '(X 버튼)'],
  ['왼쪽 클릭으로', 'X 버튼으로'],
  ['왼쪽 클릭!', 'X 버튼을 눌러!'],
  ['왼쪽 클릭,', 'X 버튼,'],
  ['왼쪽 버튼을', 'X 버튼을'],
  ['왼쪽 버튼으로', 'X 버튼으로'],
  ['산소(1)를 고르고', "'기체 바꾸기'로 산소를 고르고"],
  ['산소(1)를 골라', "'기체 바꾸기'로 산소를 골라"],
  ['산소(1)를 뿌린', "'기체 바꾸기'로 산소를 고르고 뿌린"],
  ['이산화 탄소(2)를 고르고', "'기체 바꾸기'로 이산화 탄소를 고르고"],
  ['이산화 탄소(2)를 뿌려', "'기체 바꾸기'로 이산화 탄소를 고르고 뿌려"],
  ['질소(3)를 고르고', "'기체 바꾸기'로 질소를 고르고"],
  ['질소(3)를 골라', "'기체 바꾸기'로 질소를 골라"],
  ['수소(4)를 고르고', "'기체 바꾸기'로 수소를 고르고"],
  ['수소(4)를 골라', "'기체 바꾸기'로 수소를 골라"],
  ['수소(4)를 뿌리고', "'기체 바꾸기'로 수소를 고르고 뿌리고"],
  ['헬륨(5)을 고르고', "'기체 바꾸기'로 헬륨을 고르고"],
  ['헬륨(5)을 뿌려', "'기체 바꾸기'로 헬륨을 고르고 뿌려"],
  ['R로 산소 호흡', "'나에게' 버튼으로 산소 호흡"],
  ['R로 질소 에어백', "'나에게' 버튼으로 질소 에어백"],
  ['(R)', "('나에게' 버튼)"],
  ['한 번 더 R!', "한 번 더 '나에게'!"],
  ['나에게 쓸 때는 R!', "나에게 쓸 때는 '나에게' 버튼!"],
  ['R을 꾹 누르세요', "'나에게' 버튼을 꾹 누르세요"],
  ['R을 꾹 누르고', "'나에게' 버튼을 꾹 누르고"],
  ['R을 누르면', "'나에게' 버튼을 누르면"],
  ['R을 눌러', "'나에게' 버튼을 눌러"],
  ['R 을 눌러', "'나에게'를 눌러"],
  ['다쳤을 때 R 꾹', "다쳤을 때 '나에게' 버튼 꾹"],
];

function touchControlText(text) {
  if (!isTouch) return text;
  for (const [keyPhrase, buttonPhrase] of TOUCH_CONTROL_WORDING) {
    text = text.replaceAll(keyPhrase, buttonPhrase);
  }
  return text;
}

if (isTouch) {
  for (const text of document.querySelectorAll('#cueText, #gasTip, #droneHelp, .ig-hint')) {
    text.textContent = touchControlText(text.textContent);
  }
  const dexButton = $('btnDex');
  dexButton.title = touchControlText(dexButton.title);
}

// tap on dialog/item to advance
$('dialog').addEventListener('pointerdown', withResumeCamera((e) => {
  e.preventDefault();
  initSound();
  Dialog.advance(e);
}));
$('itemget').addEventListener('pointerdown', withResumeCamera((e) => {
  e.preventDefault();
  ItemGet.close(e);
}));

// ------------------------------------------------------------------ dialog
const Dialog = {
  full: '', shown: 0, spk: 0, typing: false, acc: 0, waiting: false,
  say(spk, text) {
    const s = SPK[spk] || SPK[13];
    this.spk = spk; this.full = touchControlText(text); this.shown = 0; this.typing = true; this.waiting = true;
    state.dialogOpen = true;
    releaseCameraLock();
    const d = $('dialog');
    d.classList.remove('off');
    $('dlgName').textContent = s.n;
    $('dlgName').style.background = s.c;
    const pt = $('dlgPortrait');
    pt.classList.toggle('sign', !!s.sign);
    if (s.img) { $('dlgImg').src = `assets/art/${s.img}.webp?v=bb30a77`; $('dlgImg').style.display = ''; $('dlgInitial').textContent = ''; pt.style.background = '#fff'; }
    else { $('dlgImg').style.display = 'none'; $('dlgInitial').textContent = s.i || ''; pt.style.background = s.sign ? '#e8d2a6' : s.c; }
    if (s.sign) { $('dlgInitial').innerHTML = '<svg width="70" height="70" viewBox="0 0 16 16"><rect x="2" y="3" width="12" height="7" fill="#c9965a" stroke="#7a5230"/><rect x="7" y="10" width="2" height="5" fill="#7a5230"/><rect x="4" y="5" width="8" height="1" fill="#7a5230"/><rect x="4" y="7" width="6" height="1" fill="#7a5230"/></svg>'; }
    $('dlgText').textContent = '';
    $('dlgNext').classList.remove('show');
    pt.classList.add('talk');
  },
  tick(dt) {
    if (!this.typing) return;
    this.acc += dt * 38;
    let changed = false;
    while (this.acc >= 1 && this.shown < this.full.length) {
      this.acc -= 1;
      const ch = this.full[this.shown++];
      changed = true;
      if (!SPK[this.spk]?.sign && this.shown % 2 === 1 && /[가-힣A-Za-z0-9]/.test(ch)) snd?.voice(this.spk, ch);
    }
    if (changed) $('dlgText').textContent = this.full.slice(0, this.shown);
    if (this.shown >= this.full.length) this.finish();
  },
  finish() {
    this.typing = false;
    this.shown = this.full.length;
    $('dlgText').textContent = this.full;
    $('dlgNext').classList.add('show');
    $('dlgPortrait').classList.remove('talk');
  },
  advance(event) {
    if (!state.dialogOpen) return;
    if (this.typing) { this.finish(); return; }
    if (!this.waiting) return;
    this.waiting = false;
    snd?.sfx(41);
    $('dlgNext').classList.remove('show');
    ex.dialog_next();
    resumeCameraAfterDialogue = desktopCameraGesture(event);
  },
  close() {
    state.dialogOpen = false;
    this.typing = false; this.waiting = false;
    $('dialog').classList.add('off');
  },
};

// ------------------------------------------------------------------ item get
const ItemGet = {
  open(g) {
    const d = g >= 5 ? SPARK : GAS[g];
    state.itemOpen = true;
    releaseCameraLock();
    Dialog.close();
    $('igImg').src = `assets/art/${d.img}.webp?v=bb30a77`;
    document.querySelector('.ig-top').textContent = g >= 5 ? '새 도구를 얻었다!' : '기체 캡슐을 얻었다!';
    $('igName').textContent = d.name;
    $('igSym').textContent = d.sym;
    $('igSym').style.background = d.c;
    $('igProp').textContent = d.prop;
    $('igUses').innerHTML = d.uses.map((u) => `<span>${u}</span>`).join('');
    document.querySelector('.ig-card').style.borderColor = d.c;
    $('itemget').classList.remove('off');
    snd?.jingle('item');
    this.t0 = performance.now();
  },
  close(event) {
    if (!state.itemOpen || performance.now() - this.t0 < 700) return;
    state.itemOpen = false;
    $('itemget').classList.add('off');
    ex.dialog_next();
    resumeCameraAfterDialogue = desktopCameraGesture(event);
  },
};

// ------------------------------------------------------------------ HUD
const heartSvg = (fill) => {
  const c = fill === 2 ? '#ff4f6d' : fill === 1 ? 'url(#hh)' : '#3a3550';
  return `<svg viewBox="0 0 13 12" shape-rendering="crispEdges"><defs><linearGradient id="hh"><stop offset="50%" stop-color="#ff4f6d"/><stop offset="50%" stop-color="#3a3550"/></linearGradient></defs><path d="M2 0h3v1h1v1h1V1h1V0h3v1h1v1h1v4h-1v1h-1v1h-1v1h-1v1h-1v1h-1v1H6v-1H5v-1H4V9H3V8H2V7H1V6H0V2h1V1h1z" fill="#2b2a3d"/><path d="M2 1h3v1h1v1h1V2h1V1h3v1h1v4h-1v1h-1v1h-1v1h-1v1H8v1H5v-1H4V9H3V8H2V7H1V2h1z" fill="${c}"/><rect x="2" y="2" width="2" height="1" fill="#fff" opacity=".7"/></svg>`;
};
function renderHud() {
  let h = '';
  for (let i = 0; i < state.maxh / 2; i++) {
    const v = state.hearts - i * 2;
    h += heartSvg(v >= 2 ? 2 : v === 1 ? 1 : 0);
  }
  $('hearts').innerHTML = h;
  let g = '';
  GAS.forEach((d, i) => {
    const has = state.gases & (1 << i);
    const sel = has && state.sel === i;
    g += `<div class="gslot ${has ? '' : 'locked'} ${sel ? 'sel' : ''}" data-g="${i}" style="${has ? `background:${d.c};color:#fff` : ''}" title="${d.name}">${has ? '<i class="ring"></i>' : ''}${has ? d.sym : '?'}<small>${i + 1}</small></div>`;
  });
  $('gasbar').innerHTML = g;
  const sg = GAS[state.sel];
  const controls = isTouch ? '<b>X</b> 뿌리기 · 나에게 버튼' : '1~5 바꾸기 · <b>왼쪽 클릭</b> 뿌리기 · <b>R</b> 나에게';
  $('gashint').innerHTML = state.gases ? `<span style="color:${sg.c};text-shadow:0 1px 2px #000">${sg.name}</span> · ${controls}` : '';
  $('bubN').textContent = state.bubbles;
}
$('gasbar').addEventListener('pointerdown', (e) => {
  const s = e.target.closest('.gslot');
  if (!s) return;
  const g = +s.dataset.g;
  if (state.gases & (1 << g)) { touchBits |= 1024 << g; setTimeout(() => { touchBits &= ~(1024 << g); }, 120); }
});

function updateBalance(coins, iron) {
  const gain = coins > state.coins || iron > state.iron;
  state.coins = coins;
  state.iron = iron;
  $('coinN').textContent = coins;
  $('ironN').textContent = iron;
  $('ironHud').classList.toggle('off', iron === 0);
  if (gain) {
    const hud = $('coinHud');
    hud.classList.remove('gain');
    void hud.offsetWidth;
    hud.classList.add('gain');
  }
}

const ACTION_PROMPTS = ['', '말하기', '살펴보기', '기체 뿌리기', '수소 충전'];
let bannerT = null, toastT = null, stampT = null;
function onUi(k, a, b, s) {
  switch (k) {
    case 1: Dialog.close(); break;
    case 2: ItemGet.open(a); break;
    case 3: {
      state.hearts = a; state.maxh = (b >> 4) & 15; state.gases = (b >> 8) & 255; state.sel = (b >> 16) & 15; state.bubbles = b >>> 20;
      renderHud();
      break;
    }
    case 4: {
      const el = $('banner');
      el.textContent = s; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
      break;
    }
    case 5: {
      const el = $('objective');
      const text = $('objText');
      if (objectiveCode !== a) forgeTapAim = false;
      objectiveCode = a;
      if (!s) { el.classList.add('hide'); delete text.dataset.objective; break; }
      el.classList.remove('hide');
      text.textContent = touchControlText(s) + (a === FORGE_OBJECTIVE ? (b < 0 ? ' · 화덕 가까이' : ` · ${b}/10초`) : '');
      if (text.dataset.objective !== s) {
        text.dataset.objective = s;
        el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
      }
      break;
    }
    case 6: {
      state.stamps |= 1 << a;
      const [g, u] = STAMPS[a];
      const el = $('stamp');
      el.innerHTML = `<img src="assets/art/${GAS[g].img}.webp?v=bb30a77" alt=""><div class="st-t">기체 도감에 기록했어요!</div><div class="st-b" style="color:${GAS[g].c}">${GAS[g].name}</div><div>${GAS[g].uses[u]}</div>`;
      el.classList.add('show');
      clearTimeout(stampT); stampT = setTimeout(() => el.classList.remove('show'), 3600);
      break;
    }
    case 7: persistSave(s); break;
    case 8: {
      const el = $('prompt');
      const action = ACTION_PROMPTS[a] || '';
      const gasAction = a === 3;
      const key = gasAction ? (isTouch ? 'X' : '왼쪽 클릭') : (isTouch ? 'A' : 'F');
      el.innerHTML = action ? `<kbd>${key}</kbd>${action}` : '';
      el.classList.toggle('show', !!action);
      el.classList.toggle('touch-action-prompt', isTouch && !gasAction);
      const aAction = !!action && !gasAction;
      $('tALabel').textContent = aAction ? action : 'A';
      $('tAKey').classList.toggle('off', !aAction);
      break;
    }
    case 9: startEnding(a, b); break;
    case 10: {
      const el = $('toast');
      el.textContent = touchControlText(s);
      el.classList.add('show');
      clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 1800);
      break;
    }
    case 11: state.fav = a; break;
    case 13: $('cue').classList.toggle('show', a === 1); break;
    case 14: $('droneHelp').classList.toggle('show', a === 1); break;
    case 15: state.bubbles = a; $('bubN').textContent = a; break;
    case 16: popText(a, b, s); break;
    case 17: bossUi(a, b); break;
    case 18:
      mapRegions = s.split(';').map((record) => {
        const [id, , name, x0, y0, x1, y1] = record.split('|');
        return { id: +id, name, x0: +x0, y0: +y0, x1: +x1, y1: +y1 };
      });
      break;
    case 19: updateBalance(a >>> 0, b); break;
    case 20:
      // Finish the engine script and close its dialogue before querying Wasm.
      queueMicrotask(() => {
        if (a === 3) { clearShopInput(); openCloset(); }
        else openShop(a);
      });
      break;
  }
}

// ------------------------------------------------------------------ pops & boss
const POP_CLASS = { '펑!': 'burst', '쾅!': 'boom', '픽…': 'fizz', '치익…': 'fizz', '폭신!': 'soft', '팅!': 'ting', '둥실~': 'he', '둥실!': 'he', '둥실둥실~!': 'he', '후~ 하~': 'o2', '탄산 가득!': 'cola', '흔들흔들!': 'cola', '부글부글!': 'cola', '슝~!': 'cola', '불꽃 갑옷!': 'warn', '갑옷 파괴!': 'boom', '철갑이 깨졌다!': 'boom', '불씨 소환!': 'warn' };
function lowToCss(a, b) {
  const r = canvas.getBoundingClientRect();
  return [r.left + (a + state.low.w / 2) / state.low.w * r.width, r.top + (b + state.low.h / 2) / state.low.h * r.height];
}
function popText(a, b, s) {
  // UI_POP carries low-res pixels from the top left. HUD placement uses center offsets.
  const [x, y] = lowToCss(a - state.low.w / 2, b - state.low.h / 2);
  if (x < -40 || y < -40 || x > innerWidth + 40 || y > innerHeight + 40) return;
  const el = document.createElement('div');
  el.className = 'pop ' + (POP_CLASS[s] || '');
  el.textContent = s;
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  $('pops').appendChild(el);
  setTimeout(() => el.remove(), 1200);
}
function bossUi(st, b) {
  const el = $('boss');
  if (st < 0 || st >= 3) { el.classList.add('off'); return; }
  el.classList.remove('off');
  const flame = b & 255, plates = (b >> 8) & 15, lift = (b >> 12) & 1023;
  $('bossFlame').style.width = flame + '%';
  [...$('bossPlates').children].forEach((x, i) => x.classList.toggle('gone', i >= plates));
  $('bossLiftRow').style.display = st === 2 ? '' : 'none';
  $('bossLift').style.width = Math.min(100, lift) + '%';
  el.classList.toggle('core', st === 2);
  $('bossHint').textContent = st === 2 ? '지금! 헬륨을 꾹!' : flame > 25 ? '이산화 탄소로 불꽃 끄기' : '수소 + 불꽃(C)으로 쾅!';
}
let gaugeKey = '';
function updateGauges(U) {
  const parts = [];
  for (let i = 0; i < 5; i++) parts.push(Math.round(U[40 + i] * 20));
  const key = parts.join(',') + '|' + U[48];
  if (key === gaugeKey) return;
  gaugeKey = key;
  document.querySelectorAll('#gasbar .gslot').forEach((el) => {
    const g = +el.dataset.g;
    el.style.setProperty('--p', U[40 + g].toFixed(3));
    el.classList.toggle('low', U[40 + g] < 0.25);
  });
  $('sparkhint').classList.toggle('off', U[48] < 0.5);
}

// ------------------------------------------------------------------ dex
function buildDex() {
  const st = ex ? ex.stat(2) | 0 : state.stamps;
  const gases = ex ? ex.stat(3) | 0 : state.gases;
  let n = 0;
  const html = GAS.map((g, i) => {
    const has = gases & (1 << i);
    const lis = g.uses.map((u, j) => {
      const si = STAMPS.findIndex(([gg, uu]) => gg === i && uu === j);
      const ok = st & (1 << si);
      if (ok) n++;
      return `<li class="${ok ? 'ok' : 'no'}">${ok ? u : '???'}</li>`;
    }).join('');
    return `<div class="dcard ${has ? '' : 'lock'}" style="--c:${g.c}"><img src="assets/art/${g.img}.webp?v=bb30a77" alt=""><h3>${has ? g.name : '???'} <span class="sym">${has ? g.sym : '?'}</span></h3><p>${has ? g.prop : '아직 만나지 못한 기체예요.'}</p><ul>${lis}</ul></div>`;
  }).join('');
  $('dexCards').innerHTML = html;
  $('dexCount').textContent = `쓰임새 ${n} / 11`;
}
function toggleDex(force) {
  const open = force !== undefined ? force : !state.dexOpen;
  state.dexOpen = open;
  if (open) releaseCameraLock();
  if (open) { buildDex(); snd?.sfx(40); }
  $('dex').classList.toggle('off', !open);
}
$('btnDex').onclick = withResumeCamera(() => toggleDex());
$('dexClose').onclick = withResumeCamera(() => toggleDex(false));
$('dex').addEventListener('pointerdown', withResumeCamera((e) => {
  if (e.target.id === 'dex') toggleDex(false);
}));

// ------------------------------------------------------------------ island map
const mapPixels = document.createElement('canvas');
const minimap = $('minimap');
const fullMap = $('fullMap');
let mapRegions = [];
let showMapRegions = false;
let fullMapDrawn = '';

function uploadMapPixels() {
  // The checked-in wasm gains these exports when the integrated build is published.
  if (!ex.minimap_ptr) return;
  const w = ex.minimap_w(), h = ex.minimap_h();
  mapPixels.width = w;
  mapPixels.height = h;
  const bytes = new Uint8ClampedArray(mem.buffer, ex.minimap_ptr(), w * h * 4);
  mapPixels.getContext('2d').putImageData(new ImageData(bytes, w, h), 0, 0);
  for (const view of [minimap, fullMap]) view.style.setProperty('--map-ratio', w / h);
  // Until the v3 terrain lands, v3 region labels would mark the wrong places.
  showMapRegions = mapRegions.length > 0 && mapRegions.every((r) => r.x1 <= w && r.y1 <= h);
  fullMapDrawn = '';
  $('btnMap').classList.remove('off');
  if (state.mapId !== 0 && state.mapOpen) toggleMap(false);
}

function toggleMap(force = !state.mapOpen) {
  if (force) {
    if (!playing() || !ex?.minimap_ptr || !$('help').classList.contains('off')) return;
    if (ex.stat(6) !== 0) {
      onUi(10, 0, 0, '실내에서는 지도를 볼 수 없어요');
      return;
    }
    keys.clear();
    latchBits = mouseBits = 0;
    snd?.sfx(40);
  } else if (!state.mapOpen) {
    return;
  }
  state.mapOpen = force;
  if (force) releaseCameraLock();
  $('mapScreen').classList.toggle('off', !force);
  $(force ? 'mapClose' : 'btnMap').focus();
}
$('btnMap').onclick = withResumeCamera(() => toggleMap());
$('mapClose').onclick = withResumeCamera(() => toggleMap(false));
$('mapScreen').addEventListener('pointerdown', withResumeCamera((e) => {
  if (e.target.id === 'mapScreen') toggleMap(false);
}));

function paintMap(view, full, player, yaw, goal, current, visited) {
  const w = view.clientWidth, h = view.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  if (full) {
    const key = [w, h, dpr, ...player, yaw, ...(goal || []), current, visited].join(',');
    if (key === fullMapDrawn) return;
    fullMapDrawn = key;
  }
  const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (view.width !== pw || view.height !== ph) {
    view.width = pw; view.height = ph;
  }
  const ctx = view.getContext('2d');
  ctx.setTransform(pw / w, 0, 0, ph / h, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(mapPixels, 0, 0, w, h);
  const sx = w / mapPixels.width, sy = h / mapPixels.height;
  if (showMapRegions) {
    const labelSize = Math.max(9, Math.min(20, w / 37));
    ctx.font = `${labelSize}px Jua, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const r of mapRegions) {
      const x = r.x0 * sx, y = r.y0 * sy;
      const rw = (r.x1 - r.x0) * sx, rh = (r.y1 - r.y0) * sy;
      const seen = (visited & (1 << r.id)) !== 0;
      if (full && !seen) {
        ctx.fillStyle = 'rgba(27, 27, 47, .55)';
        ctx.fillRect(x, y, rw, rh);
      }
      if (full || r.id === current) {
        ctx.strokeStyle = r.id === current ? '#ffd166' : 'rgba(255, 250, 240, .48)';
        ctx.lineWidth = r.id === current ? 2 : 1;
        ctx.strokeRect(x + 1, y + 1, rw - 2, rh - 2);
      }
      if (full) {
        const centerX = x + rw / 2, centerY = y + rh / 2;
        ctx.strokeStyle = '#2b2a3d';
        ctx.fillStyle = seen ? '#fffaf0' : '#c4bfcd';
        ctx.lineWidth = 3;
        ctx.strokeText(r.name, centerX, centerY, rw - 5);
        ctx.fillText(r.name, centerX, centerY, rw - 5);
      }
    }
  }
  if (goal) {
    ctx.font = `${full ? 23 : 15}px Jua, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#2b2a3d';
    ctx.lineWidth = 3;
    ctx.fillStyle = '#ffd166';
    ctx.strokeText('★', goal[0] * sx, goal[1] * sy);
    ctx.fillText('★', goal[0] * sx, goal[1] * sy);
  }
  ctx.save();
  ctx.translate(player[0] * sx, player[1] * sy);
  ctx.rotate(yaw);
  ctx.beginPath();
  ctx.arc(0, 0, full ? 5 : 3.5, 0, 2 * Math.PI);
  ctx.moveTo(0, full ? 11 : 8);
  ctx.lineTo(0, full ? 4 : 3);
  ctx.fillStyle = '#fffaf0';
  ctx.fill();
  ctx.strokeStyle = '#2b2a3d';
  ctx.lineWidth = full ? 2 : 1.25;
  ctx.stroke();
  ctx.restore();
}

function groundHeight(U, x, y) {
  const w = U[11], h = U[12];
  const ix = Math.floor(x), iy = Math.floor(y);
  if (ix < 0 || ix >= w || iy < 0 || iy >= h) return 0;
  // The packed heightmap stores terrain height in the low byte of each pixel.
  return new Uint8Array(mem.buffer, ex.hm_ptr() + (iy * w + ix) * 4, 1)[0];
}

function cameraPoint(x, y, z) {
  const offset = ex.project_world(x, y, z);
  return Array.from(new Float32Array(mem.buffer, offset, 3));
}

// In the overhead touch view a tap on the model can select the forge, even
// when the player is still facing Bolt. Keep aiming at its world position.
function forgeScreenPoint(height) {
  if (!ex.stat(14)) return null;
  const x = ex.stat(12), y = ex.stat(13);
  const U = new Float32Array(mem.buffer, ex.uni_ptr(), 13);
  const point = cameraPoint(x, y, groundHeight(U, x, y) + height);
  return point[2] ? point : null;
}

function updateGoalMarker(U, goal) {
  const marker = $('goalMarker');
  marker.classList.toggle('off', !goal || state.mapOpen);
  if (!goal || state.mapOpen) return;

  const [x, y] = goal;
  const z = groundHeight(U, x, y);
  let sx, sy, inView = true;
  if (ex.cam_mode?.() === 0) {
    [sx, sy, inView] = cameraPoint(x, y, z);
    if (!inView && Math.hypot(sx, sy) < 1) sy = state.low.h;
  } else {
    const dx = x - U[0], dy = y - U[1];
    const cos = Math.cos(U[2]), sin = Math.sin(U[2]);
    sx = (dx * cos - dy * sin) * U[3];
    sy = ((dx * sin + dy * cos) * U[4] - z) * U[3];
  }
  const rect = canvas.getBoundingClientRect();
  const px = sx * rect.width / state.low.w, py = sy * rect.height / state.low.h;
  const hw = rect.width / 2, hh = rect.height / 2;
  const offscreen = !inView || Math.abs(px) > hw || Math.abs(py) > hh;
  const inset = 24;
  const scale = offscreen ? Math.min((hw - inset) / Math.abs(px), (hh - inset) / Math.abs(py)) : 1;
  const mx = Math.max(inset, Math.min(rect.width - inset, hw + px * scale));
  const my = Math.max(inset, Math.min(rect.height - inset, hh + py * scale - (offscreen ? 0 : 18)));
  marker.style.left = `${rect.left + mx}px`;
  marker.style.top = `${rect.top + my}px`;
  marker.style.setProperty('--goal-angle', `${Math.atan2(py, px)}rad`);
  marker.classList.toggle('edge', offscreen);
  marker.firstElementChild.textContent = offscreen ? '➜' : '★';
}

function updateBubbleCompass(U) {
  const compass = $('bubbleCompass');
  const visible = state.started && !state.ending && ex.stat(24) === 1;
  compass.classList.toggle('off', !visible);
  if (!visible) return;
  const bx = ex.stat(22), by = ex.stat(23), px = ex.stat(7), py = ex.stat(8);
  let x, y;
  if (ex.cam_mode?.() === 0) {
    const [sx, sy] = cameraPoint(px, py, groundHeight(U, px, py));
    const [tx, ty] = cameraPoint(bx, by, groundHeight(U, bx, by));
    x = tx - sx;
    y = ty - sy;
  } else {
    const dx = bx - px, dy = by - py;
    const cos = Math.cos(U[2]), sin = Math.sin(U[2]);
    x = dx * cos - dy * sin;
    y = (dx * sin + dy * cos) * U[4];
  }
  compass.style.setProperty('--needle-angle', `${Math.atan2(y, x)}rad`);
}

function updateMapHud(U) {
  const visible = state.started && !state.ending && state.mapId === 0 && !$('btnMap').classList.contains('off');
  minimap.classList.toggle('off', !visible);
  const goal = visible && ex.stat(14) ? [ex.stat(12), ex.stat(13)] : null;
  updateGoalMarker(U, goal);
  if (!visible) return;

  const w = mapPixels.width, h = mapPixels.height;
  const tileX = w / U[11], tileY = h / U[12];
  const mapX = ex.map_pose ? ex.map_pose(0) : ex.stat(7);
  const mapY = ex.map_pose ? ex.map_pose(1) : ex.stat(8);
  const player = [mapX * tileX, mapY * tileY];
  const goalTile = goal && [goal[0] * tileX, goal[1] * tileY];
  const yaw = ex.map_pose ? ex.map_pose(2) : ex.player_yaw();
  const current = ex.stat(15);
  const stamina = $('stamina');
  let overlapsWheel = false;
  if (stamina.classList.contains('show')) {
    const ring = stamina.getBoundingClientRect();
    const map = minimap.getBoundingClientRect();
    overlapsWheel = ring.right > map.left && ring.left < map.right
      && ring.bottom > map.top && ring.top < map.bottom;
  }
  minimap.style.visibility = overlapsWheel ? 'hidden' : '';
  if (!overlapsWheel) paintMap(minimap, false, player, yaw, goalTile, current, 0);
  if (state.mapOpen) paintMap(fullMap, true, player, yaw, goalTile, current, ex.stat(16));
}

// ------------------------------------------------------------------ village shops
const shopTitles = ['공방', '잡화점', '옷가게'];
const shopGoods = [
  [
    ['기체 탱크', '기체를 더 많이 담아요 (100 → 150 → 200)'],
    ['노즐', '기체를 더 멀리, 더 많이 뿜어요'],
    ['점화기', '불꽃이 더 멀리 날아가요 · Lv3 세 갈래'],
    ['방호복', '최대 체력 +1칸'],
    ['운동화', '더 오래 달리고 오를 수 있어요'],
    ['바이크 엔진', '더 빨라지고 부스트가 생겨요'],
  ],
  [
    ['헤드램프', '어두운 곳을 밝혀요'],
    ['방울 나침반', '가까운 기체 방울 쪽을 알려 줘요'],
    ['바이크 색칠', '바이크 색을 고를 수 있어요'],
  ],
];
const shopStates = ['살 수 있어요', '동전이 모자라요', '가지고 있어요', '최고 단계', '바이크가 있어야 해요'];
const shop = { id: 0, selected: 0 };
const shopPanel = $('shop'), shopRows = $('shopRows');

function clearShopInput() {
  keys.clear();
  touchBits = latchBits = mouseBits = 0;
  resetStick();
}

function openShop(id) {
  if (!playing() || !ex?.shop_count || !shopTitles[id]) return;
  shop.id = id;
  shop.selected = 0;
  state.shopOpen = true;
  releaseCameraLock();
  clearShopInput();
  $('shopTitle').textContent = shopTitles[id];
  $('shopMirror').classList.toggle('off', id !== 2);
  renderShop();
  shopPanel.classList.remove('off');
  shopRows.scrollTop = 0;
  shopPanel.focus();
  snd?.sfx(40);
}

function closeShop() {
  state.shopOpen = false;
  clearShopInput();
  shopPanel.classList.add('off');
  $('btnMenu').focus();
}

function renderShop() {
  $('shopBalance').textContent = `🐚 ${state.coins} · 철갑 ${state.iron}`;
  const scroll = shopRows.scrollTop;
  const keyboardRow = shopRows.contains(document.activeElement);
  const count = ex.shop_count(shop.id);
  const rows = [];
  for (let i = 0; i < count; i++) {
    const packed = ex.shop_item(shop.id, i);
    const coins = packed & 4095, iron = (packed >> 12) & 255;
    const level = (packed >> 20) & 15, code = packed >>> 24;
    const label = code === 1 && state.coins >= coins ? '철갑이 모자라요' : shopStates[code];
    let name, detail;
    if (shop.id === 2) {
      const look = ex.shop_tailor_item(i);
      const [slot, options] = closetOptions[look >> 8];
      name = options[look & 255];
      detail = slot;
    } else {
      [name, detail] = shopGoods[shop.id][i];
    }
    const step = shop.id === 0 ? (code === 3 ? ` · Lv ${level}` : ` · Lv ${level} → ${level + 1}`) : '';
    const price = coins || code < 2 ? `🐚 ${coins}` : '';
    rows.push(`<button class="shop-row" type="button" data-index="${i}" data-state="${code}" aria-pressed="false">
      <span><strong>${name}${step}</strong><small>${detail}</small></span>
      <span class="shop-price"><strong>${price}${iron ? ` · 철갑 ${iron}` : ''}</strong><small>${label}</small></span>
    </button>`);
  }
  shopRows.innerHTML = rows.join('');
  shopRows.scrollTop = scroll;
  selectShopRow(shop.selected, keyboardRow);
}

function selectShopRow(index, focus = false) {
  const rows = shopRows.children;
  if (!rows.length) return;
  shop.selected = (index + rows.length) % rows.length;
  for (const row of rows) {
    row.setAttribute('aria-pressed', +row.dataset.index === shop.selected);
  }
  const row = rows[shop.selected];
  if (focus) {
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'nearest' });
  }
}

function buyShopRow() {
  const row = shopRows.children[shop.selected];
  if (!row) return;
  if (ex.shop_buy(shop.id, shop.selected)) {
    snd?.sfx(27);
    renderShop();
  } else {
    row.scrollIntoView({ block: 'nearest' });
    row.classList.remove('refused');
    void row.offsetWidth;
    row.classList.add('refused');
  }
}

function shopKeydown(e) {
  const { code } = e;
  if (code === 'Tab') {
    const buttons = [...shopPanel.querySelectorAll('button:not(.off)')];
    const edge = e.shiftKey ? buttons[0] : buttons.at(-1);
    if (e.target === edge || !buttons.includes(e.target)) {
      e.preventDefault();
      (e.shiftKey ? buttons.at(-1) : buttons[0]).focus();
    }
  } else if (code === 'ArrowUp' || code === 'ArrowDown') {
    e.preventDefault();
    selectShopRow(shop.selected + (code === 'ArrowDown' ? 1 : -1), true);
  } else if (code === 'Escape') {
    e.preventDefault();
    if (!e.repeat) closeShop();
  } else if (['KeyF', 'Enter', 'NumpadEnter'].includes(code)) {
    if (e.repeat || code === 'KeyF' || !e.target.closest('.shop-actions')) {
      e.preventDefault();
      if (!e.repeat) buyShopRow();
    }
  }
}

function chooseShopRow(e) {
  const row = e.target.closest('.shop-row');
  if (row) selectShopRow(+row.dataset.index);
}
shopRows.addEventListener('click', chooseShopRow);
shopRows.addEventListener('focusin', chooseShopRow);
$('shopBuy').onclick = buyShopRow;
$('shopClose').onclick = withResumeCamera(closeShop);
$('shopMirror').onclick = withResumeCamera(() => { closeShop(); openCloset(); });

// ------------------------------------------------------------------ wardrobe
const closetOptions = [
  ['머리 모양', ['짧은 머리', '단발', '묶은 머리', '곱슬머리', '양갈래']],
  ['머리색', ['진한 갈색', '검정', '밝은 갈색', '붉은색', '금발', '청회색']],
  ['피부색', ['밝은색', '따뜻한색', '짙은색']],
  ['윗옷 색', ['청록', '주홍', '노랑', '초록', '하늘색', '보라', '분홍', '아이보리']],
  ['바지 색', ['갈색', '남색', '파랑', '숲색', '보라', '자주', '모래색', '검정']],
  ['모자', ['주황 탐험 모자', '모자 없음', '비니', '꽃 화관', '파티 모자', '레이서 헬멧', '왕관']],
  ['바이크 색', ['하늘색', '민트', '해바라기색', '산호색', '연보라', '차콜']],
];
const closetSheet = document.createElement('canvas');
const closetMotion = matchMedia('(prefers-reduced-motion: reduce)');
const closet = { first: false, active: 0, shown: [], counts: [], slices: [], angle: 0 };

export function openCloset(first = false) {
  if (!ex?.look_count || state.ending || state.closetOpen || (!first && !playing())) return false;
  closet.first = first;
  closet.active = 0;
  closet.angle = 0.35;
  const options = ex.look_count(6) && ex.stat(17) > 0 ? closetOptions : closetOptions.slice(0, 6);
  closet.counts = options.map((_, slot) => ex.look_count(slot));
  closet.shown = options.map((_, slot) => ex.look_get(slot));
  $('closetRows').innerHTML = options.map(([label], slot) => `
    <div class="closet-row" data-slot="${slot}">
      <div class="closet-label">${label}</div>
      <div class="closet-choice">
        <button type="button" data-step="-1" aria-label="${label} 이전">◀</button>
        <div class="closet-value"><span></span><small aria-live="polite"></small></div>
        <button type="button" data-step="1" aria-label="${label} 다음">▶</button>
      </div>
    </div>`).join('');
  state.closetOpen = true;
  releaseCameraLock();
  keys.clear();
  latchBits = mouseBits = 0;
  updateClosetRows();
  refreshClosetPreview();
  $('closet').classList.remove('off');
  $('closet').focus();
  return true;
}

function closeCloset() {
  if (!state.closetOpen) return;
  state.closetOpen = false;
  $('closet').classList.add('off');
  // Keep the pre-prologue save resumable until the intro emits its own save.
  savingPreIntro = closet.first || Boolean(readStorage(INTRO_SAVE_KEY));
  ex.save_now();
  savingPreIntro = false;
  if (closet.first) startGame(false);
  else $('btnMenu').focus();
}

function updateClosetRows() {
  [...$('closetRows').children].forEach((row, slot) => {
    const option = closet.shown[slot];
    const locked = !ex.look_usable(slot, option);
    row.classList.toggle('selected', slot === closet.active);
    row.classList.toggle('locked', locked);
    row.querySelector('.closet-value span').textContent = closetOptions[slot][1][option];
    row.querySelector('.closet-value small').textContent = locked
      ? `🔒 옷가게에서 살 수 있어요 (🐚 ${ex.look_price(slot, option)})` : '';
  });
}

function stepCloset(slot, step) {
  closet.active = slot;
  const count = closet.counts[slot];
  const option = (closet.shown[slot] + step + count) % count;
  closet.shown[slot] = option;
  if (ex.set_look(slot, option)) refreshClosetPreview();
  updateClosetRows();
}

function closetKeydown(e) {
  if (e.code === 'Tab') {
    const buttons = Array.from($('closet').querySelectorAll('button'));
    const edge = e.shiftKey ? buttons[0] : buttons.at(-1);
    if (e.target === edge || !buttons.includes(e.target)) {
      e.preventDefault();
      (e.shiftKey ? buttons.at(-1) : buttons[0]).focus();
    }
    return;
  }
  const done = ['KeyF', 'Enter', 'NumpadEnter', 'Escape'].includes(e.code);
  if (!done && !e.code.startsWith('Arrow')) return;
  e.preventDefault();
  if (e.repeat) return;
  if (done) { closeCloset(); return; }
  if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    stepCloset(closet.active, e.code === 'ArrowRight' ? 1 : -1);
  } else {
    const step = e.code === 'ArrowDown' ? 1 : -1;
    closet.active = (closet.active + step + closet.counts.length) % closet.counts.length;
    $('closet').focus();
    updateClosetRows();
  }
}

$('closetRows').addEventListener('click', (e) => {
  const button = e.target.closest('button[data-step]');
  if (button) stepCloset(+button.closest('[data-slot]').dataset.slot, +button.dataset.step);
});
$('closetRows').addEventListener('focusin', (e) => {
  const row = e.target.closest('[data-slot]');
  if (row) {
    closet.active = +row.dataset.slot;
    updateClosetRows();
  }
});
$('closetRandom').onclick = () => {
  for (let slot = 0; slot < closet.counts.length; slot++) {
    const usable = [];
    for (let option = 0; option < closet.counts[slot]; option++) {
      if (ex.look_usable(slot, option)) usable.push(option);
    }
    const option = usable[Math.floor(Math.random() * usable.length)];
    if (option !== ex.look_get(slot)) ex.set_look(slot, option);
    closet.shown[slot] = option;
  }
  refreshClosetPreview();
  updateClosetRows();
};
$('closetDone').onclick = withResumeCamera(closeCloset);

function refreshClosetPreview() {
  const size = ex.look_preview_size();
  const w = size & 255, d = (size >>> 8) & 255, h = size >>> 16;
  const atlasW = ex.atlas_w();
  const atlas = new Uint8ClampedArray(mem.buffer, ex.atlas_ptr(), atlasW * ex.atlas_h() * 4);
  closetSheet.width = w;
  closetSheet.height = d * h;
  const ctx = closetSheet.getContext('2d');
  const image = ctx.createImageData(w, d * h);
  closet.slices = [];
  for (let z = 0; z < h; z++) {
    const cell = ex.look_preview_layer(z) >>> 0;
    if (cell === 0xffffffff) continue;
    closet.slices.push(z);
    const x = cell & 0xffff, y = cell >>> 16;
    for (let row = 0; row < d; row++) {
      const start = ((y + row) * atlasW + x) * 4;
      const dest = (z * d + row) * w * 4;
      image.data.set(atlas.subarray(start, start + w * 4), dest);
      // A nonzero alpha also carries the emissive marker used by WebGL.
      for (let alpha = dest + 3; alpha < dest + w * 4; alpha += 4) {
        if (image.data[alpha]) image.data[alpha] = 255;
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  closet.sliceDepth = d;
}

function drawClosetPreview(dt) {
  const view = $('closetPreview');
  if (!closetMotion.matches) closet.angle += dt * 0.68;
  const turnSteps = 128;
  const stepAngle = 2 * Math.PI / turnSteps;
  const angle = closetMotion.matches ? closet.angle
    : (Math.round(closet.angle / stepAngle) % turnSteps) * stepAngle;

  // A wardrobe selection replaces the slice list and invalidates the cached angles.
  if (closet.previewSlices !== closet.slices) {
    closet.previewSlices = closet.slices;
    closet.previewFrames = new Map();
  }
  let frame = closet.previewFrames.get(angle);
  if (!frame) {
    frame = document.createElement('canvas');
    const scale = 8, tilt = 0.68;
    const w = closetSheet.width, d = closet.sliceDepth;
    const halfWidth = Math.max(56, Math.ceil(Math.hypot(w, d) * scale / 2) + 1);
    frame.width = halfWidth * 2;
    frame.height = view.height;
    // Rasterize each cached angle on the CPU to avoid hundreds of queued GPU draws.
    const ctx = frame.getContext('2d', { willReadFrequently: true });
    const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
    const cx = frame.width / 2, cy = view.height * 0.84;
    ctx.fillStyle = 'rgba(43, 42, 61, .18)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 7, 55, 15, 0, 0, 2 * Math.PI);
    ctx.fill();
    ctx.imageSmoothingEnabled = false;
    for (const z of closet.slices) {
      for (let step = 0; step < scale; step++) {
        ctx.setTransform(c, s * tilt, -s, c * tilt, cx, cy - z * scale - step);
        ctx.drawImage(closetSheet, 0, z * d, w, d, -w / 2, -d / 2, w, d);
      }
    }
    closet.previewFrames.set(angle, frame);
  }
  if (!view.style.filter) view.style.filter = 'brightness(1.27)';
  const ctx = view.getContext('2d');
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.drawImage(frame, Math.floor((view.width - frame.width) / 2), 0);
}

// ------------------------------------------------------------------ menu
function updateCameraMenu() {
  $('cameraMode').textContent = '시점: ' + (thirdPerson() ? '3인칭' : '위에서 보기');
  $('mouseSensitivity').textContent = '마우스 감도: ' + SENSITIVITY[mouseSensitivity][1];
  $('mouseSensitivity').classList.toggle('off', isTouch && !hasMouse.matches);
}

const soundOptions = document.querySelectorAll('[data-sound]');
function updateSoundOptions() {
  for (const button of soundOptions) {
    const channel = button.dataset.sound;
    const name = channel === 'music' ? '배경음악' : '효과음';
    button.textContent = name + (soundPreferences[channel] ? ' 끄기' : ' 켜기');
  }
}
for (const button of soundOptions) {
  button.addEventListener('click', () => {
    const channel = button.dataset.sound;
    const on = soundPreferences[channel] = !soundPreferences[channel];
    withStorage((storage) => storage.setItem('gasIsland_' + channel, on ? 'on' : 'off'));
    if (channel === 'music') snd?.setMusic(on);
    else snd?.setEffects(on);
    updateSoundOptions();
  });
}
updateSoundOptions();

function firstSoundGesture(event) {
  if (!event.isTrusted || portraitBlocked()) return;
  document.removeEventListener('click', firstSoundGesture);
  document.removeEventListener('keydown', firstSoundGesture);
  initSound();
  if (!state.started && pendingSong == null) playMusic(1);
}
document.addEventListener('click', firstSoundGesture);
document.addEventListener('keydown', firstSoundGesture);

function toggleMenu(force) {
  const open = force !== undefined ? force : !state.menuOpen;
  state.menuOpen = open;
  if (open) {
    releaseCameraLock();
    updateCameraMenu();
  } else {
    escapeUnlockUntil = 0;
  }
  $('menu').classList.toggle('off', !open);
}
$('btnMenu').onclick = withResumeCamera(() => toggleMenu());
$('btnHint').onclick = () => {
  if (playing() && !state.dialogOpen) latchBits |= K.hint;
};
$('menu').addEventListener('click', withResumeCamera((e) => {
  const m = e.target.dataset && e.target.dataset.m;
  if (!m) return;
  if (m === 'resume') toggleMenu(false);
  if (m === 'dex') { toggleMenu(false); toggleDex(true); }
  if (m === 'closet') { toggleMenu(false); openCloset(); }
  if (m === 'help') openHelp();
  if (m === 'camera') {
    const mode = thirdPerson() ? 1 : 0;
    forgeTapAim = false;
    ex.set_cam_mode?.(mode);
    withStorage((storage) => storage.setItem(CAM_KEY, mode === 1 ? 'top' : '3p'));
    updateCameraMenu();
  }
  if (m === 'sensitivity') {
    mouseSensitivity = (mouseSensitivity + 1) % SENSITIVITY.length;
    withStorage((storage) => storage.setItem(SENS_KEY, SENSITIVITY[mouseSensitivity][0]));
    updateCameraMenu();
  }
  if (m === 'restart') {
    if (confirm('처음부터 다시 시작할까요? 지금까지의 탐험 기록이 지워져요.')) {
      // The outgoing page can still receive a save event while it reloads.
      restarting = true;
      clearSave();
      location.reload();
    }
  }
}));
function openHelp() {
  $('help').classList.remove('off');
  releaseCameraLock();
  const touchHelp = isTouch && (touchCamera || !hasMouse.matches);
  $('keyboardHelp').classList.toggle('off', touchHelp);
  $('touchHelp').classList.toggle('off', !touchHelp);
  for (const line of $('help').querySelectorAll('[data-camera-help]')) {
    line.classList.toggle('off', line.dataset.cameraHelp !== (thirdPerson() ? '3p' : 'top'));
  }
  if (!state.started) $('title').inert = true;
  document.querySelector('[data-m="closehelp"]').focus();
}

function closeHelp() {
  $('help').classList.add('off');
  $('title').inert = false;
  const trigger = state.started ? document.querySelector('[data-m="help"]') : $('btnHelp2');
  trigger.focus();
}

$('help').addEventListener('click', withResumeCamera((e) => {
  if (e.target.dataset.m === 'closehelp' || e.target.id === 'help') closeHelp();
}));
$('btnHelp2').onclick = openHelp;

// ------------------------------------------------------------------ title / start
function showName(cont) {
  initSound();
  playMusic(1);
  let saved;
  try {
    saved = JSON.parse(readStorage(NAME_KEY));
  } catch {
    // A malformed name preference should not prevent opening the form.
  }
  $('inNum').value = saved?.num || '';
  $('inName').value = saved?.name || '';
  $('nameForm').classList.remove('off');
  $('nameForm').dataset.cont = cont ? '1' : '';
  $('title').inert = true;
  // On a phone the keyboard would cover the form the moment it opens; the player taps a field to type.
  if (isTouch) $('btnGo').focus({ preventScroll: true });
  else $('inName').focus();
}
$('btnNew').onclick = () => {
  if (!ex) return;
  if (storageAvailable && readStorage(SAVE_KEY) && !confirm('새로 시작하면 이어하기 기록이 지워져요. 새로 시작할까요?')) return;
  clearSave();
  showName(false);
};
$('btnCont').onclick = () => showName(true);
$('nameForm').querySelector('form').addEventListener('submit', withResumeCamera((event) => {
  event.preventDefault();
  const name = $('inName').value.trim();
  const num = $('inNum').value.trim();
  if (!name) { $('inName').focus(); $('inName').placeholder = '이름을 꼭 적어 주세요!'; return; }
  // Close the keyboard first so the closet and the game open on the full screen.
  $('inName').blur(); $('inNum').blur();
  withStorage((storage) => storage.setItem(NAME_KEY, JSON.stringify({ name, num })));
  state.name = name; state.num = num;
  $('nameForm').classList.add('off');
  $('title').inert = false;
  const cont = $('nameForm').dataset.cont === '1';
  if (!cont && !isJump && openCloset(true)) return;
  startGame(cont);
}));

function restoreSave() {
  const saved = readStorage(SAVE_KEY);
  if (!saved) return false;
  const bytes = new TextEncoder().encode(saved);
  const p = ex.alloc(bytes.length);
  new Uint8Array(mem.buffer, p, bytes.length).set(bytes);
  return ex.load_save(p, bytes.length) === 1;
}

function startGame(cont) {
  if (cont && !restoreSave()) {
    titleNotice(BAD_SAVE_NOTICE);
    $('btnCont').classList.add('off');
    $('btnNew').focus();
    return;
  }
  initSound();
  $('title').classList.add('off');
  $('hud').classList.remove('off');
  if (isTouch) $('touch').classList.remove('off');
  state.started = true;
  if (cont) ex.start(readStorage(INTRO_SAVE_KEY) ? 0 : 1);
  else if (isJump) { ex.jump(+params.get('jump')); playMusic(2); }
  else ex.start(0);
  if (params.has('bike')) ex.debug_bike?.();
  renderHud();
  updateBikeHud();
}

function saveOnLeave() {
  if (ex && ex.stat(5) === 1 && ex.stat(10) === 0) ex.save_now();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveOnLeave();
});
addEventListener('pagehide', saveOnLeave);

// ------------------------------------------------------------------ ending + card
function fmtTime(sec) {
  const minutes = Math.floor(sec / 60);
  return minutes ? `${minutes}분` : '1분 미만';
}
async function startEnding(fav, stamps) {
  state.ending = true;
  releaseCameraLock();
  setTimeout(async () => {
    $('hud').classList.add('off'); $('touch').classList.add('off'); Dialog.close();
    const el = $('ending'); el.classList.remove('off');
    const cr = $('endCredits');
    const lines = ['구름고래호는 다섯 기체의 힘으로\n하늘 높이 떠올랐어요.', '산소 · 이산화 탄소 · 질소 · 수소 · 헬륨\n기체마다 성질과 쓰임새가 달랐지요.', `수고했어요, ${state.name || '탐험대원'}!`];
    for (const l of lines) { cr.textContent = l; cr.style.animation = 'none'; void cr.offsetWidth; cr.style.animation = ''; await sleep(3600); }
    cr.textContent = '';
    await drawCard(fav < 0 ? 4 : fav, stamps);
    $('endCard').classList.remove('off');
    snd?.sfx(42);
  }, 3500);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function loadImg(src) { return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; }); }
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
async function drawCard(fav, stamps) {
  const BUBBLE_TOTAL = 32;
  try { await document.fonts.load('40px Jua'); } catch (e) {}
  const cv = $('cardCanvas');
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const g = GAS[fav], cd = CARD[fav];
  const F = (s) => `${s}px Jua, 'Malgun Gothic', sans-serif`;
  // background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, g.c); bg.addColorStop(0.55, '#fff6e6'); bg.addColorStop(1, '#fffaf0');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.25; ctx.fillStyle = '#fff';
  for (let i = 0; i < 60; i++) { const x = (i * 197) % W, y = (i * 311) % (H * 0.5); ctx.beginPath(); ctx.arc(x, y, 3 + (i % 4) * 2, 0, Math.PI * 2); ctx.fill(); }
  ctx.globalAlpha = 1;
  // header
  ctx.fillStyle = '#2b2a3d'; rr(ctx, 60, 50, W - 120, 92, 30); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = F(46); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('기체섬 탐험 인증서', W / 2, 97);
  // mascot
  const im = await loadImg(`assets/art/${g.img}.webp?v=bb30a77`);
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12;
  ctx.fillStyle = '#fff'; rr(ctx, W / 2 - 185, 166, 370, 370, 54); ctx.fill(); ctx.restore();
  if (im) { ctx.save(); rr(ctx, W / 2 - 172, 179, 344, 344, 44); ctx.clip(); ctx.drawImage(im, W / 2 - 172, 179, 344, 344); ctx.restore(); }
  // title + name
  ctx.fillStyle = g.c; ctx.font = F(70);
  ctx.lineWidth = 12; ctx.strokeStyle = '#fff'; ctx.strokeText(cd.title, W / 2, 596); ctx.fillText(cd.title, W / 2, 596);
  ctx.fillStyle = '#2b2a3d'; ctx.font = F(34);
  const who = `${state.num ? state.num + '번 ' : ''}${state.name || '탐험대원'} 탐험대원이 소개하는 기체`;
  ctx.fillText(who, W / 2, 648, W - 180);
  // speech bubble
  ctx.fillStyle = '#fff'; rr(ctx, 90, 684, W - 180, 134, 36); ctx.fill();
  ctx.strokeStyle = g.c; ctx.lineWidth = 6; ctx.stroke();
  ctx.fillStyle = '#2b2a3d'; ctx.font = F(38);
  cd.line.split('\n').forEach((l, i) => ctx.fillText(l, W / 2, 726 + i * 50, W - 240));
  // uses
  ctx.font = F(30); ctx.fillStyle = '#5a5470';
  ctx.fillText('쓰임새: ' + g.uses.join(' · '), W / 2, 856, W - 180);
  // five gas badges
  const learned = [0, 1, 2, 3, 4].map((i) => STAMPS.filter(([gg], si) => gg === i && stamps & (1 << si)).length);
  const total = learned.reduce((a, b) => a + b, 0);
  GAS.forEach((d, i) => {
    const x = W / 2 + (i - 2) * 170, y = 938;
    ctx.fillStyle = d.c; ctx.beginPath(); ctx.arc(x, y, 51, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = F(36); ctx.fillText(d.sym, x, y - 6);
    ctx.font = F(20); ctx.fillText(d.name, x, y + 25, 78);
  });
  // stats
  ctx.fillStyle = '#2b2a3d'; ctx.font = F(30);
  ctx.fillText(`배운 쓰임새 ${total}/11  ·  기체 방울 ${ex.stat(1)}/${BUBBLE_TOTAL}`, W / 2, 1021);

  ctx.fillStyle = '#fff'; rr(ctx, 90, 1058, W - 180, 190, 36); ctx.fill();
  ctx.save();
  const savedAngle = closet.angle;
  closet.angle = 0;
  refreshClosetPreview();
  drawClosetPreview(0);
  closet.angle = savedAngle;
  // Canvas pixels omit the closet's CSS brightness filter.
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage($('closetPreview'), 111, 1068, 142, 167);
  ctx.restore();

  const equipment = ['탱크', '노즐', '점화기', '방호복', '운동화', '바이크']
    .map((name, i) => ({ name, level: ex.stat(26 + i) }))
    .filter(({ level }) => level > 0)
    .map(({ name, level }) => `${name} Lv${level}`);
  ctx.textAlign = 'left'; ctx.fillStyle = '#2b2a3d'; ctx.font = F(29);
  ctx.fillText(`플레이 시간 ${fmtTime(ex.stat(0))}  ·  모은 조개 동전 ${ex.stat(25).toLocaleString('ko-KR')}`, 280, 1103, W - 400);
  ctx.font = F(28);
  ctx.fillText(equipment.slice(0, 3).join(' · '), 280, 1156, W - 400);
  ctx.fillText(equipment.slice(3).join(' · '), 280, 1204, W - 400);

  const dt = new Date();
  ctx.textAlign = 'center'; ctx.font = F(24); ctx.fillStyle = '#8a8296';
  ctx.fillText(`${dt.getFullYear()}. ${dt.getMonth() + 1}. ${dt.getDate()}.  ·  4학년 2학기 과학 3. 여러 가지 기체  ·  기체섬 대모험`, W / 2, 1296);
}
$('btnSaveCard').onclick = () => {
  snd?.sfx(42);
  $('cardCanvas').toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `기체섬_인증서_${state.num || ''}${state.name || '탐험대원'}.png`;
    document.body.appendChild(a); a.click(); a.remove();
  }, 'image/png');
};
$('btnAgain').onclick = () => { location.href = location.pathname; };

// ------------------------------------------------------------------ main loop
let last = performance.now();
// render scale adapts to the device so the game stays smooth (high resolution when possible)
const Q = { rs: params.has('rs') ? +params.get('rs') : 1, ema: 16, t: 0, maxH: params.has('maxh') ? +params.get('maxh') : 900 };
let viewportUpdatePending = false;
let viewportSize = '';
function updateViewport() {
  const vv = window.visualViewport;
  const width = Math.floor(vv?.width ?? innerWidth);
  const height = Math.floor(vv?.height ?? innerHeight);
  const root = document.documentElement.style;
  root.setProperty('--view-width', `${width}px`);
  root.setProperty('--view-height', `${height}px`);
  root.setProperty('--view-bottom', `${Math.max(0, innerHeight - height)}px`);
  // With a phone's soft keyboard open, iOS pans the visible band away from the top of the fixed layer
  // (offsetTop was 180 px in landscape), so the screens follow the visible band instead of sitting above it.
  root.setProperty('--view-left', `${Math.max(0, Math.round(vv?.offsetLeft ?? 0))}px`);
  root.setProperty('--view-top', `${Math.max(0, Math.round(vv?.offsetTop ?? 0))}px`);
  document.body.classList.toggle('compact-touch', isTouch && width > height && height <= 500);
  // Panning alone must not drop a held stick; a size change (rotation, keyboard) does.
  if (viewportSize !== `${width}x${height}`) {
    viewportSize = `${width}x${height}`;
    resetStick();
  }
}
function queueViewportUpdate() {
  viewportUpdatePending = true;
  // The running game applies this at the start of its next frame.
  if (!ex) requestAnimationFrame(applyViewportUpdate);
}
function applyViewportUpdate() {
  if (!viewportUpdatePending) return;
  viewportUpdatePending = false;
  updateViewport();
}
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.floor(canvas.clientWidth * dpr), ch = Math.floor(canvas.clientHeight * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const rs = Math.min(Q.rs, Q.maxH / ch);
  const lw = Math.max(320, Math.round(cw * rs)), lh = Math.max(180, Math.round(ch * rs));
  R.ensureLow(lw, lh);
  state.low = { w: lw, h: lh, scale: cw / lw };
}
function tuneQuality(dt) {
  if (params.has('rs')) return;
  Q.ema = Q.ema * 0.95 + dt * 1000 * 0.05;
  Q.t += dt;
  if (Q.t < 1.5) return;
  if (Q.ema > 21 && Q.rs > 0.55) { Q.rs = Math.max(0.55, Q.rs - 0.1); Q.t = 0; }
  else if (Q.ema < 13 && Q.rs < 1) { Q.rs = Math.min(1, Q.rs + 0.05); Q.t = 0; }
}
function render() {
  const U = new Float32Array(mem.buffer, ex.uni_ptr(), ex.cam_mode ? CAMERA_UNIFORMS : 64);
  if (U[18] !== R.atlasVer) {
    R.atlasW = ex.atlas_w(); R.atlasH = ex.atlas_h();
    R.upload('atlas', R.atlasW, R.atlasH, new Uint8Array(mem.buffer, ex.atlas_ptr(), R.atlasW * R.atlasH * 4));
    R.atlasVer = U[18];
  }
  if (U[17] !== R.mapVer) {
    const w = ex.map_w(), h = ex.map_h();
    R.upload('ground', w, h, new Uint8Array(mem.buffer, ex.ground_ptr(), w * h * 4));
    R.upload('hm', w, h, new Uint8Array(mem.buffer, ex.hm_ptr(), w * h * 4));
    const bw = ex.hmax_w(), bh = ex.hmax_h();
    R.upload('hmax', bw, bh, new Uint8Array(mem.buffer, ex.hmax_ptr(), bw * bh * 4));
    R.mapVer = U[17];
    state.mapId = ex.stat(6) | 0;
    uploadMapPixels();
  }
  const n1 = ex.objs_len(), n2 = ex.decals_len(), n3 = ex.parts_len();
  R.setInst('objs', new Uint8Array(mem.buffer, ex.objs_ptr(), n1 * 52), params.has('noobj') ? 0 : n1);
  R.setInst('decals', new Uint8Array(mem.buffer, ex.decals_ptr(), n2 * 52), n2);
  R.setInst('parts', new Uint8Array(mem.buffer, ex.parts_ptr(), n3 * 52), n3);
  const nl = ex.lights_len();
  const lights = new Float32Array(mem.buffer, ex.lights_ptr(), Math.max(nl * 8, 1));
  updateGauges(U);
  updateStamina(U);
  updateMapHud(U);
  updateBubbleCompass(U);
  if (params.has('noshadow')) U[22] = 0;
  R.draw(U, lights, nl, { water: state.mapId !== 1, ocean: state.mapId === 0, noterr: params.has('noterr') });
}
// BotW-style stamina wheel next to the player
let stamKey = '';
function updateStamina(U) {
  const el = $('stamina');
  if (!el) return;
  const show = U[38] > 0.5 && state.started && !state.ending;
  const p = Math.max(0, Math.min(1, U[36]));
  const [x, y] = lowToCss(U[15] + 26 * (state.low.h / 300), U[16] - 34 * (state.low.h / 300));
  const key = (show ? 1 : 0) + '|' + Math.round(p * 60) + '|' + U[37] + '|' + Math.round(x) + '|' + Math.round(y);
  if (key === stamKey) return;
  stamKey = key;
  el.classList.toggle('show', show);
  el.classList.toggle('tired', U[37] > 0.5);
  el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  el.style.setProperty('--p', p.toFixed(3));
}
let shownBikeState = 0, shownBikeFuel = -1;
function updateBikeHud() {
  const bikeState = ex.stat(17);
  if (bikeState !== shownBikeState) {
    shownBikeState = bikeState;
    $('bikeHud').classList.toggle('off', bikeState === 0);
    $('bikeHud').classList.toggle('riding', bikeState >= 2);
    $('tBike').classList.toggle('off', bikeState === 0);
  }
  if (bikeState === 0) return;
  const fuel = Math.ceil(ex.stat(18));
  if (fuel !== shownBikeFuel) {
    shownBikeFuel = fuel;
    $('bikeFuel').value = fuel;
    $('bikeHud').classList.toggle('low', fuel <= 20);
  }
}

let fpsT = 0, fpsN = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  applyViewportUpdate();
  if (portraitBlocked()) {
    requestAnimationFrame(loop);
    return;
  }
  resize();
  const paused = state.dexOpen || state.mapOpen || state.menuOpen || state.itemOpen || state.closetOpen || state.shopOpen;
  tuneQuality(dt);
  sendAim();
  const bits = paused || state.dialogOpen ? 0 : keyBits();
  ex.frame(paused ? 0 : dt, bits, paused ? 0 : joy.x, paused ? 0 : joy.y, state.low.w, state.low.h);
  // WASM reports whether dialogue or an item returned to play in this frame.
  if (resumeCameraAfterDialogue) {
    resumeCameraAfterDialogue = false;
    if (navigator.userActivation?.isActive !== false) requestCameraLock('resume');
  }
  render();
  if (state.started && !state.ending) updateBikeHud();
  if (state.closetOpen) drawClosetPreview(dt);
  Dialog.tick(dt);
  fpsT += dt; fpsN++;
  if (fpsT > 2) { window.__fps = Math.round(fpsN / fpsT); fpsT = 0; fpsN = 0; }
  requestAnimationFrame(loop);
}
for (const event of ['resize', 'orientationchange']) addEventListener(event, queueViewportUpdate);
window.visualViewport?.addEventListener('resize', queueViewportUpdate);
window.visualViewport?.addEventListener('scroll', queueViewportUpdate);
updateViewport();
setupFullscreen();
window.__game = { get ex() { return ex; }, state, get snd() { return snd; }, R };
boot().catch((e) => { console.error(e); fatal('게임을 불러오지 못했어요.<br><small>' + e.message + '</small>'); });
