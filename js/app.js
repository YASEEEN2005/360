import { Viewer } from '@photo-sphere-viewer/core';
import { MarkersPlugin } from '@photo-sphere-viewer/markers-plugin';
import { AutorotatePlugin } from '@photo-sphere-viewer/autorotate-plugin';
import { GyroscopePlugin } from '@photo-sphere-viewer/gyroscope-plugin';
import { RESORT_CONFIG, CATEGORIES, SCENES } from './tour-data.js';

// ===== Fast Adaptive Resolution Selection (Mobile-first!) =====
const prefersLight = () => {
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (conn && (conn.saveData || /2g|slow-2g/.test(conn.effectiveType || ''))) return true;
  return Math.max(window.innerWidth, window.innerHeight) <= 920 || (window.devicePixelRatio <= 1 && window.innerWidth < 1100);
};

const PANO_VERSION = 'v2';
const getPreviewUrl = (id) => `./assets/panos/${id}_preview.webp?${PANO_VERSION}`;
const getHiResUrl = (id) => `./assets/panos/${id}_${prefersLight() ? '2k' : '4k'}.webp?${PANO_VERSION}`;
const getThumbUrl = (id) => `./assets/thumbs/${id}.webp?${PANO_VERSION}`;

const sceneMap = new Map(SCENES.map((s) => [s.id, s]));
const visibleScenes = SCENES.filter((s) => !s.hideFromStrip);
const loadedHiRes = new Set();
const preloadingUrls = new Set();

let currentSceneId = RESORT_CONFIG.defaultSceneId;
let viewer = null;
let markersPlugin = null;
let autorotatePlugin = null;
let gyroPlugin = null;
let switchToken = 0;
let isWalking = false;

// ===== DOM References =====
const $ = (id) => document.getElementById(id);
const splash = $('splash');
const splashBar = $('splash-progress');
const splashStatus = $('splash-status');
const badgeCat = $('badge-cat');
const badgeTitle = $('badge-title');
const mBadgeCat = $('m-badge-cat');
const mBadgeTitle = $('m-badge-title');
const hdBadge = $('hd-badge');
const hdText = $('hd-text');
const thumbStrip = $('thumb-strip');
const menuList = $('menu-list');
const menuDrawer = $('menu-drawer');
const drawerBackdrop = $('drawer-backdrop');
const btnMenu = $('btn-menu');
const btnStripToggle = $('btn-strip-toggle');
const stripToggleLabel = $('strip-toggle-label');
const infoPopover = $('info-popover');
const mapModal = $('map-modal');
const bookModal = $('book-modal');
const toastEl = $('toast');
const viewerEl = $('viewer');
const ghostCanvas = $('sv-ghost');
const dayNightSwitch = $('daynight-switch');
const btnDnDay = $('btn-dn-day');
const btnDnNight = $('btn-dn-night');

// ===== Ambient Nature Sound (Zero-download Web Audio API breeze + soft chime) =====
let audioCtx = null;
let audioGain = null;
let audioActive = false;
let chimeTimer = null;

function createAmbientAudio() {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);

  // Soft forest breeze (filtered brown/pink-ish noise)
  const bufSize = ctx.sampleRate * 4;
  const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
  const out = noiseBuf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < bufSize; i++) {
    const white = Math.random() * 2 - 1;
    out[i] = (last + 0.025 * white) / 1.025;
    last = out[i];
    out[i] *= 2.8;
  }
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;
  noise.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 340;
  filter.Q.value = 0.55;

  // Gentle wind swell LFO
  const lfo = ctx.createOscillator();
  const lfoGain = ctx.createGain();
  lfo.frequency.value = 0.09;
  lfoGain.gain.value = 140;
  lfo.connect(lfoGain);
  lfoGain.connect(filter.frequency);

  const breezeGain = ctx.createGain();
  breezeGain.gain.value = 0.34;
  noise.connect(filter).connect(breezeGain).connect(master);
  noise.start();
  lfo.start();

  audioCtx = ctx;
  audioGain = master;
}

function playSoftChime() {
  if (!audioActive || !audioCtx) return;
  const notes = [523.25, 587.33, 659.25, 783.99, 880.0];
  const freq = notes[Math.floor(Math.random() * notes.length)];
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  const now = audioCtx.currentTime;
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(0.045, now + 0.08);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);
  osc.connect(g).connect(audioGain);
  osc.start(now);
  osc.stop(now + 2.9);
}

function toggleAudio() {
  if (!audioCtx) createAmbientAudio();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  audioActive = !audioActive;
  const now = audioCtx.currentTime;
  audioGain.gain.cancelScheduledValues(now);
  audioGain.gain.setTargetAtTime(audioActive ? 0.55 : 0, now, 0.35);

  $('btn-audio').classList.toggle('active', audioActive);
  $('btn-audio').setAttribute('aria-pressed', String(audioActive));
  $('icon-audio-off').hidden = audioActive;
  $('icon-audio-on').hidden = !audioActive;

  if (audioActive) {
    playSoftChime();
    chimeTimer = setInterval(playSoftChime, 6500);
    showToast('Ambient nature sound on');
  } else {
    clearInterval(chimeTimer);
    showToast('Sound muted');
  }
}

// ===== Helpers =====
let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2200);
}

let hdHideTimer = null;
function showHdStatus(text, isDone = false) {
  hdText.textContent = text;
  hdBadge.classList.add('show');
  hdBadge.classList.toggle('done', isDone);
  clearTimeout(hdHideTimer);
  if (isDone) {
    hdHideTimer = setTimeout(() => hdBadge.classList.remove('show'), 1400);
  }
}

function getInitialSceneFromHash() {
  const m = window.location.hash.match(/scene=([a-z0-9_]+)/i);
  return m && sceneMap.has(m[1]) ? m[1] : RESORT_CONFIG.defaultSceneId;
}

function preloadImage(url) {
  if (preloadingUrls.has(url)) return Promise.resolve();
  preloadingUrls.add(url);
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

function preloadNeighbors(sceneId) {
  const scene = sceneMap.get(sceneId);
  if (!scene) return;
  const run = () => {
    // Preload preview + hi-res for ALL linked scenes so Street View glides never stall!
    scene.links.forEach((l) => {
      preloadImage(getPreviewUrl(l.targetId));
      const hi = getHiResUrl(l.targetId);
      preloadImage(hi).then((ok) => { if (ok) loadedHiRes.add(l.targetId); });
    });
  };
  if ('requestIdleCallback' in window) {
    requestIdleCallback(run, { timeout: 1200 });
  } else {
    setTimeout(run, 250);
  }
}

// ===== Build UI: Thumbnails, Categorized Menu, Interactive SVG Estate Map =====
function buildThumbnails() {
  thumbStrip.innerHTML = visibleScenes.map((s) => `
    <button type="button" class="thumb-item" data-scene="${s.id}" title="${s.title}">
      <img src="${getThumbUrl(s.id)}" alt="${s.title}" loading="lazy" decoding="async">
      <span class="thumb-label"><span class="cat-dot ${s.category}"></span><span class="thumb-label-text">${s.title}</span></span>
    </button>
  `).join('');

  thumbStrip.querySelectorAll('.thumb-item').forEach((btn) => {
    btn.addEventListener('click', () => goToScene(btn.dataset.scene));
  });
}

function buildMenu() {
  menuList.innerHTML = CATEGORIES.map((cat) => {
    const items = visibleScenes.filter((s) => s.category === cat.key);
    return `
      <div class="menu-group">
        <div class="menu-group-label"><span class="cat-dot ${cat.key}"></span>${cat.label} (${items.length})</div>
        ${items.map((s) => `
          <button type="button" class="menu-scene" data-scene="${s.id}">
            <img src="${getThumbUrl(s.id)}" alt="${s.title}" loading="lazy" decoding="async">
            <span class="menu-scene-info">
              <span class="menu-scene-name">${s.title}</span>
              <span class="menu-scene-sub">${s.subtitle}</span>
            </span>
          </button>
        `).join('')}
      </div>
    `;
  }).join('');

  menuList.querySelectorAll('.menu-scene').forEach((btn) => {
    btn.addEventListener('click', () => {
      goToScene(btn.dataset.scene);
      setMenuOpen(false);
    });
  });

  const waMsg = encodeURIComponent(`Hi ${RESORT_CONFIG.brand}, I just explored your 360° virtual tour and would like to enquire about availability & tariffs.`);
  $('drawer-wa-link').href = `https://wa.me/${RESORT_CONFIG.whatsappNumber}?text=${waMsg}`;
}

function buildEstateMap() {
  const pinsLayer = $('map-pins');
  const colorByCat = { exterior: '#d9b36c', lodge: '#4cc99c', dining: '#f0956a' };
  pinsLayer.innerHTML = visibleScenes.map((s) => {
    const c = colorByCat[s.category] || '#d9b36c';
    const labelY = s.mapPos.y > 270 ? s.mapPos.y + 28 : s.mapPos.y - 18;
    return `
      <g class="map-pin" data-scene="${s.id}" role="button" tabindex="0" aria-label="Jump to ${s.title}">
        <circle class="pulse-ring" cx="${s.mapPos.x}" cy="${s.mapPos.y}" r="22" fill="${c}" opacity="0"/>
        <circle class="core" cx="${s.mapPos.x}" cy="${s.mapPos.y}" r="10" fill="${c}" stroke="#0b1914" stroke-width="3"/>
        <text class="map-pin-label" x="${s.mapPos.x}" y="${labelY}" text-anchor="middle">${s.title.replace('Main Lodge ', '').replace('Timber ', '')}</text>
      </g>
    `;
  }).join('');

  pinsLayer.querySelectorAll('.map-pin').forEach((pin) => {
    const jump = () => {
      goToScene(pin.dataset.scene);
      closeModal(mapModal);
    };
    pin.addEventListener('click', jump);
    pin.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') jump(); });
  });
}

function syncActiveUI(sceneId) {
  const scene = sceneMap.get(sceneId);
  if (!scene) return;

  badgeCat.textContent = scene.categoryLabel;
  badgeTitle.textContent = scene.title;
  mBadgeCat.textContent = scene.categoryLabel;
  mBadgeTitle.textContent = scene.title;

  // Highlight Dining Hall thumbnail/pin for both Day & Night modes
  const activeUiId = scene.hideFromStrip && scene.dayNightPair ? scene.dayNightPair.otherId : sceneId;

  document.querySelectorAll('.thumb-item').forEach((el) => {
    const isAct = el.dataset.scene === activeUiId;
    el.classList.toggle('active', isAct);
    if (isAct && thumbStrip.scrollWidth > thumbStrip.clientWidth + 4) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  });
  document.querySelectorAll('.menu-scene').forEach((el) => {
    el.classList.toggle('active', el.dataset.scene === activeUiId);
  });
  document.querySelectorAll('.map-pin').forEach((pin) => {
    const active = pin.dataset.scene === activeUiId;
    const ring = pin.querySelector('.pulse-ring');
    const core = pin.querySelector('.core');
    if (ring) ring.setAttribute('opacity', active ? '0.34' : '0');
    if (core) core.setAttribute('r', active ? '13' : '9.5');
  });

  // Show Day / Night switcher only inside pixel-aligned scenes
  if (scene.dayNightPair) {
    dayNightSwitch.hidden = false;
    btnDnDay.classList.toggle('active', scene.dayNightPair.mode === 'day');
    btnDnNight.classList.toggle('active', scene.dayNightPair.mode === 'night');
    // Quietly preload the paired lighting panorama for zero-delay toggle
    const pairHi = getHiResUrl(scene.dayNightPair.otherId);
    preloadImage(pairHi).then((ok) => { if (ok) loadedHiRes.add(scene.dayNightPair.otherId); });
  } else {
    dayNightSwitch.hidden = true;
  }

  history.replaceState(null, '', `#scene=${sceneId}`);
  const bookRoom = $('book-room');
  if (bookRoom && scene.bookOption) bookRoom.value = scene.bookOption;
}

// ===== Build Hotspots for a Scene =====
function buildMarkers(scene) {
  const markers = [];

  scene.links.forEach((link, idx) => {
    const pitchNum = parseFloat(link.pitch) || -18;
    const html = `
      <div class="hotspot-nav" role="button" aria-label="Walk to ${link.label}" data-pitch="${pitchNum}" data-yaw="${parseFloat(link.yaw) || 0}">
        <span class="hotspot-tag">${link.label}</span>
        <div class="ground-puck-wrap">
          <div class="ground-shadow"></div>
          <div class="ground-ripple"></div>
          <div class="ground-disc">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="5 15 12 8 19 15"/>
              <polyline points="7.5 19.5 12 15 16.5 19.5"/>
            </svg>
          </div>
        </div>
      </div>
    `;
    // Anchor puck center directly onto the floor spot
    markers.push({
      id: `link_${scene.id}_${idx}`,
      position: { yaw: link.yaw, pitch: link.pitch },
      html,
      anchor: '50% 66%',
      data: { type: 'link', targetId: link.targetId, link },
    });
  });

  (scene.infos || []).forEach((info) => {
    markers.push({
      id: info.id,
      position: { yaw: info.yaw, pitch: info.pitch },
      html: `<button type="button" class="hotspot-info" aria-label="${info.title}">i</button>`,
      anchor: 'center center',
      data: { type: 'info', info },
    });
  });

  return markers;
}

function showInfoPopover(info) {
  $('info-cat').textContent = info.category || 'Highlight';
  $('info-title').textContent = info.title;
  $('info-desc').textContent = info.description;
  $('info-facts').innerHTML = (info.facts || []).map((f) => `<li>${f}</li>`).join('');
  infoPopover.hidden = false;
}

// ===== True Google Street View Dual-Layer Optical Forward Glide =====
function captureWebGLFrame() {
  try {
    const r = viewer.renderer;
    const src = r.renderer.domElement;
    if (!src || !src.width || !src.height) return false;
    // Render exact fresh frame right before copying (zero normal-frame GPU cost!)
    r.renderer.render(r.scene, r.camera);
    ghostCanvas.width = src.width;
    ghostCanvas.height = src.height;
    const ctx = ghostCanvas.getContext('2d');
    if (!ctx) return false;
    ctx.clearRect(0, 0, ghostCanvas.width, ghostCanvas.height);
    ctx.drawImage(src, 0, 0, ghostCanvas.width, ghostCanvas.height);
    return true;
  } catch {
    return false;
  }
}

function animateStreetViewGlide(duration = 760) {
  return new Promise((resolve) => {
    const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const start = performance.now();

    function frame(now) {
      const rawT = Math.min(1, (now - start) / duration);
      const t = easeInOutCubic(rawT);

      // Outgoing old place zooms continuously FORWARD right past the camera (1.0 -> 2.35)
      const ghostScale = 1 + 1.35 * t;
      // Smooth dissolve starting at 12% so you literally see the next room grow out of the doorway!
      const fadeT = Math.max(0, Math.min(1, (rawT - 0.12) / 0.88));
      const ghostOpacity = 1 - easeInOutCubic(fadeT);
      // Tiny optical speed-blur peak at mid-stride (crisp at start & end!)
      const blurPx = Math.sin(rawT * Math.PI) * 1.4;

      ghostCanvas.style.transform = `scale(${ghostScale.toFixed(4)})`;
      ghostCanvas.style.opacity = ghostOpacity.toFixed(4);
      ghostCanvas.style.filter = blurPx > 0.08 ? `blur(${blurPx.toFixed(2)}px)` : 'none';

      // Incoming live WebGL next room rises forward cleanly into place (0.90 -> 1.0)
      const nextScale = 0.90 + 0.10 * t;
      viewerEl.style.transform = `scale(${nextScale.toFixed(4)})`;

      if (rawT < 1) {
        requestAnimationFrame(frame);
      } else {
        ghostCanvas.style.opacity = '0';
        ghostCanvas.style.transform = 'scale(1)';
        ghostCanvas.style.filter = 'none';
        viewerEl.style.transform = 'scale(1)';
        resolve();
      }
    }

    ghostCanvas.style.opacity = '1';
    ghostCanvas.style.transform = 'scale(1)';
    ghostCanvas.style.filter = 'none';
    viewerEl.style.transform = 'scale(0.90)';
    requestAnimationFrame(frame);
  });
}

async function goToScene(sceneId, walkLink = null) {
  if (!viewer || !sceneMap.has(sceneId) || sceneId === currentSceneId || isWalking) return;
  const scene = sceneMap.get(sceneId);
  const myToken = ++switchToken;
  isWalking = Boolean(walkLink);
  currentSceneId = sceneId;
  infoPopover.hidden = true;
  syncActiveUI(sceneId);

  const hasHiRes = loadedHiRes.has(sceneId);
  const hiUrl = getHiResUrl(sceneId);
  const initialUrl = hasHiRes ? hiUrl : getPreviewUrl(sceneId);
  const targetYaw = walkLink?.arrivalYaw || scene.defaultYaw;
  const targetPitch = walkLink?.arrivalPitch || scene.defaultPitch;
  const hdLabel = prefersLight() ? '2K HD Ready' : '4K HD Ready';

  showHdStatus(hasHiRes ? hdLabel : 'Loading HD…', hasHiRes);

  const wasRotating = autorotatePlugin && autorotatePlugin.isEnabled();
  if (wasRotating && walkLink) autorotatePlugin.stop();

  try {
    if (walkLink) {
      document.body.classList.add('sv-transitioning');

      // Step 1: Smoothly turn straight toward the clicked arrow/doorway (zero pause!)
      await Promise.resolve(
        viewer.animate({
          yaw: walkLink.yaw,
          pitch: walkLink.pitch,
          zoom: Math.max(viewer.getZoomLevel(), 52),
          speed: 340,
        })
      ).catch(() => {});
      if (myToken !== switchToken) return;

      // Ensure destination image is already decoded so swap underneath ghost is 100% instant!
      if (!hasHiRes) {
        await preloadImage(initialUrl);
        if (myToken !== switchToken) return;
      }

      // Step 2: Grab zero-latency exact GPU frame onto ghost canvas (covering screen seamlessly)
      const captured = captureWebGLFrame();

      if (captured) {
        // Swap underlying WebGL scene immediately while ghost canvas keeps old frame visible
        ghostCanvas.style.opacity = '1';
        ghostCanvas.style.transform = 'scale(1)';
        await viewer.setPanorama(initialUrl, {
          position: { yaw: targetYaw, pitch: targetPitch },
          zoom: scene.defaultZoom,
          showLoader: false,
          transition: false,
        });
        if (myToken !== switchToken) return;

        // Ensure destination panorama is rendered on GPU underneath ghost canvas before glide starts
        const r = viewer.renderer;
        r.renderer.render(r.scene, r.camera);
        // Pre-install destination markers (hidden by .sv-transitioning until glide finishes)
        markersPlugin.setMarkers(buildMarkers(scene));

        // Step 3: Silky 60fps dual-layer Google Street View forward glide!
        await animateStreetViewGlide(780);
      } else {
        // Fallback if WebGL readback isn't available
        await viewer.setPanorama(initialUrl, {
          position: { yaw: targetYaw, pitch: targetPitch },
          zoom: scene.defaultZoom,
          showLoader: false,
          transition: { effect: 'fade', speed: 680, rotation: false },
        });
        markersPlugin.setMarkers(buildMarkers(scene));
      }

      document.body.classList.remove('sv-transitioning');
      if (wasRotating && $('btn-autorotate').classList.contains('active')) {
        autorotatePlugin.setOptions({ autostartOnIdle: true });
      }
      isWalking = false;
    } else {
      await viewer.setPanorama(initialUrl, {
        position: { yaw: targetYaw, pitch: targetPitch },
        zoom: scene.defaultZoom,
        showLoader: false,
        transition: { effect: 'fade', speed: 620, rotation: false },
      });
      if (myToken !== switchToken) return;
      markersPlugin.setMarkers(buildMarkers(scene));
    }

    if (!hasHiRes) {
      await preloadImage(hiUrl);
      if (myToken !== switchToken) return;
      loadedHiRes.add(sceneId);
      const pos = viewer.getPosition();
      const zoom = viewer.getZoomLevel();
      await viewer.setPanorama(hiUrl, {
        position: pos,
        zoom,
        showLoader: false,
        transition: false,
      });
      if (myToken !== switchToken) return;
      showHdStatus(hdLabel, true);
    }

    preloadNeighbors(sceneId);
  } catch (err) {
    isWalking = false;
    document.body.classList.remove('sv-transitioning');
    ghostCanvas.style.opacity = '0';
    ghostCanvas.style.transform = 'scale(1)';
    ghostCanvas.style.filter = 'none';
    viewerEl.style.transform = 'scale(1)';
    console.warn('Scene switch issue:', err);
  }
}

// ===== Instant Pixel-Aligned Day / Night Dissolve =====
async function switchDayNight(mode) {
  const cur = sceneMap.get(currentSceneId);
  if (!cur?.dayNightPair || cur.dayNightPair.mode === mode || isWalking) return;
  const targetId = cur.dayNightPair.otherId;
  const targetScene = sceneMap.get(targetId);
  if (!targetScene) return;

  const myToken = ++switchToken;
  currentSceneId = targetId;
  syncActiveUI(targetId);

  const pos = viewer.getPosition();
  const zoom = viewer.getZoomLevel();
  const hasHiRes = loadedHiRes.has(targetId);
  const url = hasHiRes ? getHiResUrl(targetId) : getPreviewUrl(targetId);

  await viewer.setPanorama(url, {
    position: pos,
    zoom,
    showLoader: false,
    transition: { effect: 'fade', speed: 750, rotation: false },
  });
  if (myToken !== switchToken) return;
  markersPlugin.setMarkers(buildMarkers(targetScene));
  requestAnimationFrame(updateGroundMarkers);
  showToast(mode === 'night' ? 'Switched to Evening Ambiance' : 'Switched to Daytime View');

  if (!hasHiRes) {
    const hi = getHiResUrl(targetId);
    const ok = await preloadImage(hi);
    if (ok && myToken === switchToken) {
      loadedHiRes.add(targetId);
      await viewer.setPanorama(hi, { position: viewer.getPosition(), zoom: viewer.getZoomLevel(), showLoader: false, transition: false });
    }
  }
}

// ===== UI Drawers & Modals =====
function setMenuOpen(open) {
  menuDrawer.classList.toggle('open', open);
  menuDrawer.setAttribute('aria-hidden', String(!open));
  btnMenu.setAttribute('aria-expanded', String(open));
  drawerBackdrop.hidden = !open;
  if (open) infoPopover.hidden = true;
}

function openModal(el) {
  setMenuOpen(false);
  infoPopover.hidden = true;
  el.hidden = false;
}

function closeModal(el) {
  el.hidden = true;
}

function setupBookingDefaults() {
  const fmt = (d) => d.toISOString().split('T')[0];
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const checkout = new Date(tomorrow);
  checkout.setDate(checkout.getDate() + 2);
  $('book-checkin').min = fmt(new Date());
  $('book-checkin').value = fmt(tomorrow);
  $('book-checkout').min = fmt(tomorrow);
  $('book-checkout').value = fmt(checkout);

  $('book-checkin').addEventListener('change', () => {
    const ci = new Date($('book-checkin').value);
    if (Number.isNaN(ci.getTime())) return;
    const minOut = new Date(ci);
    minOut.setDate(minOut.getDate() + 1);
    $('book-checkout').min = fmt(minOut);
    if (new Date($('book-checkout').value) <= ci) {
      $('book-checkout').value = fmt(minOut);
    }
  });

  $('book-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const room = $('book-room').value;
    const ci = $('book-checkin').value;
    const co = $('book-checkout').value;
    const guests = $('book-guests').value;
    const name = $('book-name').value.trim();
    const phone = $('book-phone').value.trim();
    const text = `Hello ${RESORT_CONFIG.brand},\n\nI would like to enquire via your 360° Virtual Tour:\n• Room/Experience: ${room}\n• Check-in: ${ci}\n• Check-out: ${co}\n• Guests: ${guests}\n• Name: ${name}\n• Phone: ${phone}`;
    window.open(`https://wa.me/${RESORT_CONFIG.whatsappNumber}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    closeModal(bookModal);
    showToast('Opening WhatsApp enquiry…');
  });
}

// ===== Bind All Controls =====
function bindControls() {
  $('btn-home').addEventListener('click', () => goToScene(RESORT_CONFIG.defaultSceneId));
  btnMenu.addEventListener('click', () => setMenuOpen(!menuDrawer.classList.contains('open')));
  $('btn-menu-close').addEventListener('click', () => setMenuOpen(false));
  drawerBackdrop.addEventListener('click', () => setMenuOpen(false));

  $('btn-map').addEventListener('click', () => openModal(mapModal));
  $('btn-drawer-map').addEventListener('click', () => openModal(mapModal));
  $('btn-map-close').addEventListener('click', () => closeModal(mapModal));
  mapModal.addEventListener('click', (e) => { if (e.target === mapModal) closeModal(mapModal); });

  $('btn-book').addEventListener('click', () => openModal(bookModal));
  $('btn-drawer-book').addEventListener('click', () => openModal(bookModal));
  $('btn-info-book').addEventListener('click', () => openModal(bookModal));
  $('btn-book-close').addEventListener('click', () => closeModal(bookModal));
  bookModal.addEventListener('click', (e) => { if (e.target === bookModal) closeModal(bookModal); });

  $('btn-info-close').addEventListener('click', () => { infoPopover.hidden = true; });

  btnDnDay.addEventListener('click', () => switchDayNight('day'));
  btnDnNight.addEventListener('click', () => switchDayNight('night'));

  btnStripToggle.addEventListener('click', () => {
    const collapsed = document.body.classList.toggle('strip-collapsed');
    btnStripToggle.setAttribute('aria-expanded', String(!collapsed));
    stripToggleLabel.textContent = collapsed ? 'Show Scenes' : 'Hide Scenes';
  });

  $('btn-zoom-in').addEventListener('click', () => {
    if (!viewer) return;
    viewer.zoom(Math.min(100, viewer.getZoomLevel() + 18));
  });
  $('btn-zoom-out').addEventListener('click', () => {
    if (!viewer) return;
    viewer.zoom(Math.max(0, viewer.getZoomLevel() - 18));
  });

  $('btn-autorotate').addEventListener('click', () => {
    if (!autorotatePlugin) return;
    const willEnable = !autorotatePlugin.isEnabled();
    autorotatePlugin.setOptions({ autostartOnIdle: willEnable });
    autorotatePlugin.toggle();
    $('btn-autorotate').classList.toggle('active', willEnable);
    $('btn-autorotate').setAttribute('aria-pressed', String(willEnable));
    showToast(willEnable ? 'Auto-rotate on' : 'Auto-rotate paused');
  });

  $('btn-gyro').addEventListener('click', async () => {
    if (!gyroPlugin) return;
    try {
      await gyroPlugin.toggle();
      const on = gyroPlugin.isEnabled();
      $('btn-gyro').classList.toggle('active', on);
      $('btn-gyro').setAttribute('aria-pressed', String(on));
      showToast(on ? 'Gyroscope enabled — move your phone' : 'Gyroscope off');
    } catch {
      showToast('Gyroscope is available on mobile devices');
    }
  });

  $('btn-audio').addEventListener('click', toggleAudio);

  $('btn-share').addEventListener('click', async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}#scene=${currentSceneId}`;
    const title = `${RESORT_CONFIG.brand} — ${sceneMap.get(currentSceneId)?.title}`;
    if (navigator.share) {
      try {
        await navigator.share({ title, url: shareUrl });
        return;
      } catch { /* fallback to clipboard */ }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Direct view link copied!');
    } catch {
      showToast('Copy URL from address bar to share');
    }
  });

  $('btn-fullscreen').addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  document.addEventListener('fullscreenchange', () => {
    const isFs = Boolean(document.fullscreenElement);
    $('icon-fs-enter').hidden = isFs;
    $('icon-fs-exit').hidden = !isFs;
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setMenuOpen(false);
      closeModal(mapModal);
      closeModal(bookModal);
      infoPopover.hidden = true;
    }
  });
}

// Real-time 3D Ground-Plane Perspective Projection for floor arrows
// Keeps every arrow physically foreshortened flat on grass/tile/carpet as you tilt, pan, & zoom!
function updateGroundMarkers() {
  if (!viewer) return;
  const pucks = document.querySelectorAll('.hotspot-nav');
  if (!pucks.length) return;

  const pos = viewer.getPosition();
  const camPitchDeg = (pos.pitch * 180) / Math.PI;
  const fov = viewer.renderer?.camera?.fov || 70;
  const zoomScale = Math.max(0.68, Math.min(1.65, Math.tan((70 * Math.PI) / 360) / Math.tan((fov * Math.PI) / 360)));

  pucks.forEach((el) => {
    const wrap = el.querySelector('.ground-puck-wrap');
    if (!wrap) return;
    const markerPitchDeg = parseFloat(el.dataset.pitch) || -18;
    const grazingDeg = Math.max(11, Math.min(82, -markerPitchDeg - camPitchDeg * 0.28));
    const scaleY = Math.max(0.30, Math.min(0.95, Math.sin((grazingDeg * Math.PI) / 180) * 1.15));
    const distScale = Math.max(0.72, Math.min(1.18, 0.56 + (-markerPitchDeg / 38)));
    const s = (zoomScale * distScale).toFixed(3);
    wrap.style.transform = `scale(${s}) scaleY(${scaleY.toFixed(3)})`;
  });
}

// ===== Boot Application =====
async function init() {
  currentSceneId = getInitialSceneFromHash();
  const initialScene = sceneMap.get(currentSceneId);

  buildThumbnails();
  buildMenu();
  buildEstateMap();
  setupBookingDefaults();
  bindControls();
  syncActiveUI(currentSceneId);

  splashBar.style.width = '58%';
  splashStatus.textContent = `Loading ${initialScene.title}…`;

  viewer = new Viewer({
    container: $('viewer'),
    panorama: getPreviewUrl(currentSceneId),
    defaultYaw: initialScene.defaultYaw,
    defaultPitch: initialScene.defaultPitch,
    defaultZoomLvl: initialScene.defaultZoom,
    minFov: 35,
    maxFov: 95,
    navbar: false,
    loadingTxt: '',
    moveSpeed: 1.15,
    zoomSpeed: 1.1,
    plugins: [
      [MarkersPlugin, { markers: buildMarkers(initialScene) }],
      [AutorotatePlugin, {
        autorotateSpeed: '0.55rpm',
        autorotatePitch: initialScene.defaultPitch,
        autostartDelay: 2500,
        autostartOnIdle: true,
      }],
      [GyroscopePlugin, {
        absolutePosition: false,
        moveMode: 'smooth',
      }],
    ],
  });

  markersPlugin = viewer.getPlugin(MarkersPlugin);
  autorotatePlugin = viewer.getPlugin(AutorotatePlugin);
  gyroPlugin = viewer.getPlugin(GyroscopePlugin);

  markersPlugin.addEventListener('select-marker', ({ marker }) => {
    const data = marker.data;
    if (!data) return;
    if (data.type === 'link') {
      goToScene(data.targetId, data.link);
    } else if (data.type === 'info') {
      showInfoPopover(data.info);
    }
  });

  // Dynamically project every navigation puck FLAT onto the 3D ground plane!
  viewer.addEventListener('position-updated', updateGroundMarkers);
  viewer.addEventListener('zoom-updated', updateGroundMarkers);
  viewer.addEventListener('render', updateGroundMarkers);

  viewer.addEventListener('ready', async () => {
    updateGroundMarkers();
    splashBar.style.width = '100%';
    splashStatus.textContent = 'Ready';
    setTimeout(() => splash.classList.add('hidden'), 180);

    // Expose tiny helper for debugging/inspection
    window.__TOUR__ = {
      viewer,
      goToScene,
      getCurrentScene: () => currentSceneId,
      getScenes: () => SCENES.map((s) => s.id),
      isHdLoaded: (id) => loadedHiRes.has(id),
    };

    // Quietly upgrade opening scene to crisp 2K/4K HD right after first paint
    const hiUrl = getHiResUrl(currentSceneId);
    showHdStatus(prefersLight() ? 'Enhancing to 2K HD…' : 'Enhancing to 4K HD…', false);
    const ok = await preloadImage(hiUrl);
    if (ok && currentSceneId === initialScene.id) {
      loadedHiRes.add(currentSceneId);
      const pos = viewer.getPosition();
      const zoom = viewer.getZoomLevel();
      await viewer.setPanorama(hiUrl, {
        position: pos,
        zoom,
        showLoader: false,
        transition: false,
      });
      showHdStatus(prefersLight() ? '2K HD Ready' : '4K HD Ready', true);
    }

    preloadNeighbors(currentSceneId);
  });

  // Hide info popover on manual drag
  viewer.addEventListener('click', () => {
    if (!infoPopover.hidden) infoPopover.hidden = true;
  });

  // Sync URL hash back/forward
  window.addEventListener('hashchange', () => {
    const id = getInitialSceneFromHash();
    if (id !== currentSceneId) goToScene(id);
  });
}

init();
