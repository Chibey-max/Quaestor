"use client";
/* Generated from the Quaestor design (Bot.dc.html) by scripts/dc2jsx.mjs, then wired to live data. */
import React from "react";
import { DCLogic } from "@/dc/runtime";

import "./Bot.css";

/** The self-hosted mono font (next/font hashes the family name), for text drawn on the bot's face. */
const monoFont = () => { try { return getComputedStyle(document.documentElement).getPropertyValue('--f-mono').trim() || "'Geist Mono', monospace"; } catch (e) { return "'Geist Mono', monospace"; } };

function createQuaestorBot(THREE, canvas, opts) {
  opts = opts || {};
  const PRESETS = {
    hero:    { yaw: -0.42, hy: 0.10, hp: 0.04, r: 2.55, ty: 1.15, face: 'idle',  pips: 1, st: 'ok',    lock: 0, armL: 0.10, armR: 0.10, wave: 1, spin: 0.15 },
    gradus:  { yaw: 0.55,  hy: 0.15, hp: 0.10, r: 1.75, ty: 1.95, face: 'tier',  pips: 3, st: 'ok',    lock: 0, armL: 0.15, armR: 0.95, wave: 0, spin: 0.10 },
    vigil:   { yaw: -0.50, hy: -0.25, hp: -0.05, r: 1.20, ty: 2.42, face: 'scan', pips: 3, st: 'review', lock: 0, armL: 0.10, armR: 0.10, wave: 0, spin: 1.6 },
    attack:  { yaw: 0.30,  hy: 0.10, hp: 0.06, r: 1.55, ty: 2.15, face: 'alert', pips: 2, st: 'block', lock: 1, armL: 1.25, armR: 1.25, wave: 0, spin: 0.0 },
    holds:   { yaw: -0.40, hy: -0.18, hp: 0.02, r: 2.05, ty: 1.65, face: 'hold',  pips: 2, st: 'review', lock: 0, armL: 1.35, armR: 0.10, wave: 0, spin: 0.3 },
    trees:   { yaw: 0.35,  hy: 0.12, hp: 0.08, r: 2.75, ty: 1.10, face: 'idle',  pips: 3, st: 'ok',    lock: 0, armL: 0.10, armR: 0.10, wave: 0, spin: 0.2 },
    proof:   { yaw: -0.85, hy: 0.30, hp: 0.06, r: 2.2, ty: 1.55, face: 'check', pips: 4, st: 'ok',    lock: 0, armL: 0.10, armR: 0.10, wave: 0, spin: 0.2 },
    cta:     { yaw: 0.00,  hy: 0.00, hp: 0.02, r: 2.5, ty: 1.20, face: 'happy', pips: 5, st: 'ok',    lock: 0, armL: 0.10, armR: 0.10, wave: 1, spin: 0.25 },
    portrait:{ yaw: -0.30, hy: 0.10, hp: 0.04, r: 1.6, ty: 2.05, face: 'idle',  pips: 2, st: 'ok',    lock: 0, armL: 0.10, armR: 0.10, wave: 0, spin: 0.2 },
    full:    { yaw: -0.35, hy: 0.10, hp: 0.04, r: 2.55, ty: 1.15, face: 'idle', pips: 2, st: 'ok',    lock: 0, armL: 0.10, armR: 0.10, wave: 0, spin: 0.2 },
    pay:     { yaw: 0.25,  hy: 0.10, hp: 0.05, r: 1.9, ty: 1.80, face: 'check', pips: 1, st: 'ok',    lock: 0, armL: 0.10, armR: 1.2, wave: 0, spin: 0.3 },
    promote: { yaw: 0.00,  hy: 0.00, hp: 0.10, r: 2.0, ty: 1.75, face: 'tier',  pips: 2, st: 'ok',    lock: 0, armL: 2.6, armR: 2.6, wave: 0, spin: 0.4, hop: 1 },
    scan:    { yaw: -0.45, hy: -0.25, hp: -0.04, r: 1.45, ty: 2.30, face: 'scan', pips: 2, st: 'review', lock: 0, armL: 0.10, armR: 0.10, wave: 0, spin: 1.6 },
    blocked: { yaw: 0.05,  hy: 0.00, hp: 0.06, r: 1.6, ty: 2.10, face: 'alert', pips: 1, st: 'block', lock: 1, armL: 1.25, armR: 1.25, wave: 0, spin: 0 },
    demoted: { yaw: -0.20, hy: 0.10, hp: 0.22, r: 1.9, ty: 1.80, face: 'sad',   pips: 1, st: 'block', lock: 1, armL: 0.0, armR: 0.0, wave: 0, spin: 0 },
    frozen:  { yaw: 0.00,  hy: 0.00, hp: 0.00, r: 2.0, ty: 1.80, face: 'frozen', pips: 0, st: 'frozen', lock: 1, armL: 0.0, armR: 0.0, wave: 0, spin: 0 },
    happy:   { yaw: -0.15, hy: 0.05, hp: 0.02, r: 1.9, ty: 1.80, face: 'happy', pips: 3, st: 'ok', lock: 0, armL: 0.10, armR: 0.10, wave: 1, spin: 0.3 }
  };
  Object.keys(PRESETS).forEach((k) => { PRESETS[k].fx = 0; PRESETS[k].fy = 0; PRESETS[k].d = 8; });
  const dark0 = opts.theme === 'dark';
  const R = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserve });
  R.setClearColor(0x000000, 0);
  R.outputEncoding = THREE.sRGBEncoding;
  R.toneMapping = THREE.ACESFilmicToneMapping;
  R.toneMappingExposure = 1.0;
  R.shadowMap.enabled = true;
  R.shadowMap.type = THREE.PCFSoftShadowMap;
  R.physicallyCorrectLights = true;
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(R);
  scene.environment = pm.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
  const cam = new THREE.PerspectiveCamera(26, 1, 0.1, 100);

  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(-4, 7, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(768, 768);
  key.shadow.camera.left = -3; key.shadow.camera.right = 3; key.shadow.camera.top = 4; key.shadow.camera.bottom = -2;
  key.shadow.radius = 6; key.shadow.bias = -0.0008;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9ff5e6, 1.6);
  rim.position.set(5, 4, -5);
  scene.add(rim);
  const fill = new THREE.HemisphereLight(0xffffff, 0x404858, 0.5);
  scene.add(fill);

  const ACC = new THREE.Color(opts.accent || '#14b8a6');
  const M = {
    shell: new THREE.MeshPhysicalMaterial({ color: 0xf3f1ec, roughness: 0.34, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.18, sheen: 0.2 }),
    joint: new THREE.MeshPhysicalMaterial({ color: 0x0d0f13, roughness: 0.38, metalness: 0.0, clearcoat: 0.8, clearcoatRoughness: 0.25, envMapIntensity: 0.55 }),
    ink: new THREE.MeshStandardMaterial({ color: 0x0b2d2a, roughness: 0.5, envMapIntensity: 0.3 }),
    acc: new THREE.MeshPhysicalMaterial({ color: ACC, roughness: 0.22, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.08, iridescence: 0.25 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x040608, roughness: 0.06, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02 }),
    chrome: new THREE.MeshPhysicalMaterial({ color: 0xd9dde3, roughness: 0.12, metalness: 1 }),
    plinth: new THREE.MeshPhysicalMaterial({ color: 0x0f1115, roughness: 0.5, metalness: 0.0, clearcoat: 0.5, clearcoatRoughness: 0.35, envMapIntensity: 0.5 }),
    pipOff: new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.4 }),
  };
  const RB = (w, h, d, r, s) => new THREE.RoundedBoxGeometry(w, h, d, s || 6, r);
  const mesh = (g, m, x, y, z, parent) => { const o = new THREE.Mesh(g, m); o.position.set(x || 0, y || 0, z || 0); o.castShadow = true; o.receiveShadow = true; (parent || scene).add(o); return o; };

  const world = new THREE.Group(); scene.add(world);
  // ground shadow
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: dark0 ? 0.45 : 0.16 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -1.1; ground.receiveShadow = true; world.add(ground);

  // plinth: a vault block
  const plinth = new THREE.Group(); world.add(plinth);
  mesh(RB(1.9, 1.1, 1.9, 0.08), M.plinth, 0, -0.55, 0, plinth);
  mesh(new THREE.BoxGeometry(1.915, 0.035, 1.915), M.acc, 0, -0.16, 0, plinth);
  const slot = mesh(RB(0.7, 0.08, 0.04, 0.02), M.joint, 0, -0.55, 0.955, plinth);
  const slotGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.025), new THREE.MeshBasicMaterial({ color: ACC, toneMapped: false }));
  slotGlow.position.set(0, -0.55, 0.977); plinth.add(slotGlow);

  const bot = new THREE.Group(); world.add(bot);
  const lift = new THREE.Group(); bot.add(lift);
  // feet + legs
  [-1, 1].forEach((s) => {
    mesh(RB(0.36, 0.2, 0.52, 0.08), M.joint, 0.24 * s, 0.1, 0.04, lift);
    mesh(new THREE.CapsuleGeometry(0.13, 0.24, 8, 20), M.shell, 0.24 * s, 0.42, 0, lift);
  });
  mesh(RB(0.78, 0.24, 0.52, 0.1), M.joint, 0, 0.68, 0, lift);
  const torso = mesh(RB(1.02, 0.92, 0.72, 0.24), M.shell, 0, 1.2, 0, lift);
  mesh(RB(0.62, 0.2, 0.06, 0.05), M.joint, 0, 1.28, 0.355, lift);
  const pips = [];
  for (let i = 0; i < 5; i++) {
    const m = new THREE.MeshStandardMaterial({ color: 0x1a1d22, emissive: ACC.clone(), emissiveIntensity: 0, roughness: 0.3, envMapIntensity: 0.3, toneMapped: false });
    const p = mesh(new THREE.SphereGeometry(0.032, 16, 12), m, -0.22 + i * 0.11, 1.28, 0.39, lift);
    p.castShadow = false; pips.push(p);
  }
  // little coin slot on belly
  mesh(RB(0.22, 0.04, 0.03, 0.015), M.joint, 0, 1.0, 0.36, lift);
  // arms
  const arms = [];
  [-1, 1].forEach((s) => {
    const sh = new THREE.Group(); sh.position.set(0.62 * s, 1.48, 0); lift.add(sh);
    mesh(new THREE.SphereGeometry(0.15, 24, 18), M.joint, 0, 0, 0, sh);
    const up = mesh(new THREE.CapsuleGeometry(0.11, 0.22, 8, 18), M.shell, 0, -0.26, 0, sh);
    const el = new THREE.Group(); el.position.set(0, -0.48, 0); sh.add(el);
    mesh(new THREE.SphereGeometry(0.1, 20, 14), M.joint, 0, 0, 0, el);
    mesh(new THREE.CapsuleGeometry(0.1, 0.18, 8, 18), M.shell, 0, -0.2, 0, el);
    mesh(new THREE.SphereGeometry(0.13, 22, 16), M.joint, 0, -0.42, 0.02, el);
    arms.push({ sh, el, s });
  });
  // neck + head
  mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.18, 24), M.joint, 0, 1.74, 0, lift);
  const head = new THREE.Group(); head.position.set(0, 1.8, 0); lift.add(head);
  const hw = 1.5, hh = 1.24, hd = 1.12;
  mesh(RB(hw, hh, hd, 0.3, 8), M.shell, 0, hh / 2, 0, head);
  const fz = hd / 2;
  // vault door: thick accent ring + glass + face
  const door = new THREE.Group(); door.position.set(0, hh / 2, fz + 0.005); head.add(door);
  const ringG = new THREE.TorusGeometry(0.545, 0.085, 28, 120); ringG.scale(1, 1, 0.85);
  const ring = mesh(ringG, M.acc, 0, 0, 0.02, door);
  const bezel = mesh(new THREE.TorusGeometry(0.462, 0.014, 12, 96), M.chrome, 0, 0, 0.03, door);
  const glassG = new THREE.CircleGeometry(0.47, 96);
  const glass = mesh(glassG, M.glass, 0, 0, 0.012, door);
  // notches on ring (dial ticks) – spin
  const ticks = new THREE.Group(); door.add(ticks);
  for (let i = 0; i < 24; i++) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.014, i % 6 === 0 ? 0.09 : 0.05, 0.012), M.ink);
    const a = (i / 24) * Math.PI * 2; t.position.set(Math.cos(a) * 0.545, Math.sin(a) * 0.545, 0.094); t.rotation.z = a - Math.PI / 2; ticks.add(t);
  }
  // face canvas
  const fc = document.createElement('canvas'); fc.width = 512; fc.height = 512;
  const fx = fc.getContext('2d');
  const ftex = new THREE.CanvasTexture(fc); ftex.encoding = THREE.sRGBEncoding; ftex.anisotropy = 4;
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.45, 96), new THREE.MeshBasicMaterial({ map: ftex, transparent: true, toneMapped: false, depthWrite: false }));
  face.position.set(0, 0, 0.018); door.add(face);
  // bolts around the door
  const bolts = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const g = new THREE.Group(); g.rotation.z = a; door.add(g);
    const b = mesh(new THREE.CapsuleGeometry(0.026, 0.07, 6, 12), M.chrome, 0, 0, 0.0, g);
    b.rotation.z = Math.PI / 2; b.position.set(0.69, 0, 0.0); b.scale.setScalar(0.85);
    bolts.push(b);
  }
  // side dial (right) and grille (left)
  const dial = new THREE.Group(); dial.position.set(hw / 2 + 0.01, hh / 2, 0); head.add(dial);
  const dg = new THREE.CylinderGeometry(0.24, 0.26, 0.12, 48); dg.rotateZ(Math.PI / 2);
  mesh(dg, M.joint, 0.04, 0, 0, dial);
  const knob = new THREE.Group(); knob.position.x = 0.11; dial.add(knob);
  const kg = new THREE.CylinderGeometry(0.15, 0.17, 0.08, 40); kg.rotateZ(Math.PI / 2);
  mesh(kg, M.acc, 0, 0, 0, knob);
  const kmark = mesh(new THREE.BoxGeometry(0.02, 0.1, 0.02), M.chrome, 0.045, 0.08, 0, knob);
  const grille = new THREE.Group(); grille.position.set(-hw / 2 - 0.01, hh / 2, 0); head.add(grille);
  const gg = new THREE.CylinderGeometry(0.2, 0.22, 0.08, 40); gg.rotateZ(Math.PI / 2);
  mesh(gg, M.joint, -0.02, 0, 0, grille);
  for (let i = -2; i <= 2; i++) mesh(new THREE.BoxGeometry(0.02, 0.022, 0.26 - Math.abs(i) * 0.04), M.chrome, -0.065, i * 0.055, 0, grille);
  // antenna
  mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.32, 12), M.joint, 0.38, hh + 0.12, -0.2, head);
  const tipM = new THREE.MeshBasicMaterial({ color: ACC.clone(), toneMapped: false });
  const tip = mesh(new THREE.SphereGeometry(0.06, 20, 14), tipM, 0.38, hh + 0.3, -0.2, head);
  const tipLight = new THREE.PointLight(ACC.clone(), 0.0, 2); tipLight.position.copy(tip.position); head.add(tipLight);

  // ---------- face drawing ----------
  // The calm face glows in the agent's own colour (a lighter tint of the accent).
  const COL = { ok: '#' + ACC.clone().lerp(new THREE.Color('#ffffff'), 0.38).getHexString(), review: '#ffc55c', block: '#ff5a45', frozen: '#9cc8ff' };
  let blinkT = 2.5, blink = 0;
  function rr(x, y, w, h, r) { fx.beginPath(); fx.moveTo(x + r, y); fx.arcTo(x + w, y, x + w, y + h, r); fx.arcTo(x + w, y + h, x, y + h, r); fx.arcTo(x, y + h, x, y, r); fx.arcTo(x, y, x + w, y, r); fx.closePath(); }
  function drawFace(mode, col, t, lx, ly, tier) {
    fx.clearRect(0, 0, 512, 512);
    fx.save();
    fx.shadowColor = col; fx.shadowBlur = 28; fx.fillStyle = col; fx.strokeStyle = col; fx.lineCap = 'round'; fx.lineJoin = 'round';
    const ox = 256 + lx * 34, oy = 256 + ly * 26;
    if (mode === 'idle' || mode === 'look') {
      const h = 120 * (1 - blink * 0.92);
      rr(ox - 92, oy - h / 2, 58, h, 29); fx.fill();
      rr(ox + 34, oy - h / 2, 58, h, 29); fx.fill();
    } else if (mode === 'happy') {
      fx.lineWidth = 30;
      fx.beginPath(); fx.arc(ox - 64, oy + 18, 44, Math.PI * 1.12, Math.PI * 1.88); fx.stroke();
      fx.beginPath(); fx.arc(ox + 64, oy + 18, 44, Math.PI * 1.12, Math.PI * 1.88); fx.stroke();
    } else if (mode === 'scan') {
      const h = 34;
      rr(ox - 96, oy - 60, 62, h, 17); fx.fill();
      rr(ox + 34, oy - 60, 62, h, 17); fx.fill();
      fx.globalAlpha = 0.55; fx.shadowBlur = 8;
      for (let i = 0; i < 6; i++) { const w = 60 + ((i * 53 + Math.floor(t * 3) * 37) % 170); rr(150, 250 + i * 26 - 12, w, 10, 5); fx.fill(); }
      fx.globalAlpha = 1; fx.shadowBlur = 30;
      const sy = 180 + ((t * 160) % 220);
      fx.fillRect(110, sy, 292, 5);
    } else if (mode === 'alert') {
      fx.lineWidth = 30;
      fx.beginPath(); fx.moveTo(ox - 120, oy - 60); fx.lineTo(ox - 30, oy - 20); fx.stroke();
      fx.beginPath(); fx.moveTo(ox + 120, oy - 60); fx.lineTo(ox + 30, oy - 20); fx.stroke();
      rr(ox - 98, oy - 8, 54, 64, 22); fx.fill();
      rr(ox + 44, oy - 8, 54, 64, 22); fx.fill();
    } else if (mode === 'sad') {
      fx.lineWidth = 26;
      fx.beginPath(); fx.arc(ox - 64, oy - 20, 40, Math.PI * 0.15, Math.PI * 0.85); fx.stroke();
      fx.beginPath(); fx.arc(ox + 64, oy - 20, 40, Math.PI * 0.15, Math.PI * 0.85); fx.stroke();
      fx.globalAlpha = 0.8; fx.font = '600 44px ' + monoFont(); fx.textAlign = 'center'; fx.fillText('-1', 256, 360);
    } else if (mode === 'check') {
      fx.lineWidth = 34;
      fx.beginPath(); fx.moveTo(170, 262); fx.lineTo(232, 322); fx.lineTo(350, 196); fx.stroke();
    } else if (mode === 'hold') {
      fx.lineWidth = 24;
      rr(176, 236, 160, 120, 22); fx.stroke();
      fx.beginPath(); fx.arc(256, 236, 50, Math.PI, 0); fx.stroke();
      const pulse = 0.5 + 0.5 * Math.sin(t * 4);
      fx.globalAlpha = 0.4 + 0.6 * pulse; fx.beginPath(); fx.arc(256, 296, 15, 0, Math.PI * 2); fx.fill();
    } else if (mode === 'tier') {
      fx.font = '600 168px ' + monoFont(); fx.textAlign = 'center'; fx.textBaseline = 'middle';
      fx.fillText(String(tier), 256, 262);
      fx.globalAlpha = 0.7; fx.font = '600 34px ' + monoFont(); fx.fillText('TIER', 256, 150);
      fx.globalAlpha = 1;
      fx.lineWidth = 14; fx.beginPath(); fx.moveTo(206, 372); fx.lineTo(256, 340); fx.lineTo(306, 372); fx.stroke();
    } else if (mode === 'frozen') {
      fx.lineWidth = 20;
      for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3; fx.beginPath(); fx.moveTo(256 - Math.cos(a) * 110, 256 - Math.sin(a) * 110); fx.lineTo(256 + Math.cos(a) * 110, 256 + Math.sin(a) * 110); fx.stroke(); }
    }
    fx.restore();
    // vignette scanlines
    fx.save(); fx.globalAlpha = 0.08; fx.fillStyle = '#000';
    for (let y = 0; y < 512; y += 6) fx.fillRect(0, y, 512, 2);
    fx.restore();
    ftex.needsUpdate = true;
  }

  // ---------- state ----------
  const P = Object.assign({}, PRESETS[opts.preset || 'hero']);
  const cur = Object.assign({ shake: 0, hopT: 0, lockV: P.lock, pipV: P.pips }, P);
  let target = P;
  let px = 0, py = 0, cx = 0, cy = 0;
  let W = 1, H = 1, running = true, theme = opts.theme || 'light';
  let last = performance.now(), T = 0, raf = 0, waveT = P.wave ? 0 : 99;
  let stCol = new THREE.Color(COL[P.st]);
  const tmpC = new THREE.Color();
  function applyTheme() {
    const d = theme === 'dark';
    ground.material.opacity = d ? 0.5 : 0.17;
    rim.intensity = d ? 3.2 : 1.2;
    rim.color.set(d ? '#7ff5e4' : '#bfeee6');
    fill.intensity = d ? 0.35 : 0.6;
    R.toneMappingExposure = d ? 0.95 : 1.02;
    M.plinth.color.set(d ? 0x131315 : 0x0f1115);
    fill.groundColor.set(d ? 0x2a2a2a : 0x404858);
  }
  applyTheme();
  function size() {
    const r = canvas.getBoundingClientRect();
    W = Math.max(2, Math.round(r.width)); H = Math.max(2, Math.round(r.height));
    R.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.dpr || 1.75));
    R.setSize(W, H, false);
    cam.aspect = W / H;
  }
  size();
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(size) : null;
  if (ro) ro.observe(canvas);
  const onMove = (e) => { px = (e.clientX / window.innerWidth) * 2 - 1; py = (e.clientY / window.innerHeight) * 2 - 1; };
  window.addEventListener('pointermove', onMove, { passive: true });
  const L = (a, b, k) => a + (b - a) * k;
  const rm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; T += dt;
    const k = rm ? 1 : 1 - Math.pow(0.0025, dt);
    const ks = rm ? 1 : 1 - Math.pow(0.02, dt);
    { const vf = cam.fov * Math.PI / 180; const hf = 2 * Math.atan(Math.tan(vf / 2) * (W / H)); target.d = (target.r || 2.4) * (target.fit || 1.08) / Math.sin(Math.min(vf, hf) / 2); }
    ['yaw', 'hy', 'hp', 'd', 'ty', 'fx', 'fy', 'armL', 'armR'].forEach((n) => { cur[n] = L(cur[n], target[n], n === 'fx' || n === 'd' || n === 'ty' || n === 'fy' ? k * 0.8 : k); });
    cur.lockV = L(cur.lockV, target.lock, ks);
    cur.pipV = L(cur.pipV, target.pips, ks * 0.6);
    cur.spin = L(cur.spin, target.spin, ks);
    cx = L(cx, px, ks); cy = L(cy, py, ks);
    stCol.lerp(tmpC.set(COL[target.st] || COL.ok), ks);
    // blink
    blinkT -= dt; if (blinkT < 0) { blink = Math.min(1, blink + dt * 14); if (blink >= 1) blinkT = -1; }
    if (blinkT < 0 && blink >= 1) { blinkT = 2.2 + Math.random() * 3; }
    if (blinkT > 0 && blink > 0) blink = Math.max(0, blink - dt * 10);
    // pose
    const bob = rm ? 0 : Math.sin(T * 1.6) * 0.025;
    bot.rotation.y = cur.yaw + cx * 0.12;
    if (cur.hopT > 0) { cur.hopT -= dt; }
    const hop = cur.hopT > 0 ? Math.sin((1 - cur.hopT / 0.6) * Math.PI) * 0.35 : 0;
    lift.position.y = bob + hop;
    const sh = cur.shake > 0 ? (cur.shake -= dt, Math.sin(T * 60) * 0.025 * cur.shake * 3) : 0;
    lift.position.x = sh;
    head.rotation.y = cur.hy + cx * 0.42;
    head.rotation.x = cur.hp + cy * 0.22;
    head.rotation.z = Math.sin(T * 0.9) * 0.02;
    torso.rotation.y = 0;
    // arms
    arms.forEach((a, i) => {
      const base = i === 0 ? cur.armL : cur.armR;
      a.sh.rotation.z = a.s * (0.08 + base * 0.55);
      a.sh.rotation.x = -base * 0.55;
      a.el.rotation.x = -base * 0.6;
    });
    if (waveT < 2.4) {
      waveT += dt;
      const w = Math.sin(Math.min(1, waveT / 0.35) * Math.PI / 2) * (waveT > 2.0 ? Math.max(0, (2.4 - waveT) / 0.4) : 1);
      const a = arms[1];
      a.sh.rotation.z = a.s * (0.2 + w * 2.4);
      a.sh.rotation.x = -w * 0.2;
      a.el.rotation.z = a.s * w * (0.5 + Math.sin(waveT * 11) * 0.35);
    } else { arms[1].el.rotation.z = L(arms[1].el.rotation.z, 0, ks); }
    // door
    ticks.rotation.z += dt * cur.spin;
    knob.rotation.x += dt * cur.spin * 1.7;
    bolts.forEach((b) => { b.position.x = 0.69 + cur.lockV * 0.07; });
    M.chrome.color.copy(tmpC.set(0xd9dde3).lerp(new THREE.Color(COL.block), cur.lockV * 0.5));
    // pips
    pips.forEach((p, i) => {
      const on = Math.max(0, Math.min(1, cur.pipV - i));
      p.material.emissive.copy(stCol); p.material.emissiveIntensity = on * 1.1; p.material.color.set(on > 0.5 ? 0x222222 : 0x1a1d22);
    });
    tipM.color.copy(stCol).multiplyScalar(0.85 + Math.sin(T * 3) * 0.25);
    tipLight.color.copy(stCol); tipLight.intensity = 0.6;
    slotGlow.material.color.copy(stCol);
    fN++;
    if (fN % 2 === 0 || opts.preserve) drawFace(target.face, '#' + stCol.getHexString(), T, -cx * (target.face === 'idle' ? 1 : 0.3), cy * (target.face === 'idle' ? 1 : 0.3), Math.round(target.tier != null ? target.tier : Math.max(0, target.pips - 1)));
    // camera
    const el = 0.12;
    cam.position.set(Math.sin(0) * cur.d, cur.ty + Math.sin(el) * cur.d * 0.35, Math.cos(0) * cur.d);
    cam.lookAt(0, cur.ty, 0);
    cam.setViewOffset(W, H, -cur.fx * W, cur.fy * H, W, H);
    cam.updateProjectionMatrix();
    R.render(scene, cam);
    if (running && visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function drawOnly() {}
  let visible = true, fN = 0;
  const vio = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((es) => { const v = es[0] && es[0].isIntersecting; if (v && !visible && running) { last = performance.now(); raf = requestAnimationFrame(frame); } visible = v; }) : null;
  if (vio) vio.observe(canvas);
  const onVis = () => { if (!document.hidden && visible && running) { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(frame); } };
  document.addEventListener('visibilitychange', onVis);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); running = false; cancelAnimationFrame(raf); });
  raf = requestAnimationFrame(frame);
  return {
    set(name, extra) {
      const p = PRESETS[name] || PRESETS.hero;
      const prevFace = target.face;
      target = Object.assign({}, p, extra || {});
      if (target.dMul) target.r = p.r * target.dMul;
      if (p.wave && name !== this._last) waveT = 0;
      if (p.hop && name !== this._last) cur.hopT = 0.6;
      if (target.face === 'alert' && prevFace !== 'alert') cur.shake = 0.5;
      this._last = name;
    },
    setTheme(t) { theme = t; applyTheme(); },
    snap() { const vf = cam.fov * Math.PI / 180; const hf = 2 * Math.atan(Math.tan(vf / 2) * (W / H)); target.d = (target.r || 2.4) * (target.fit || 1.08) / Math.sin(Math.min(vf, hf) / 2); Object.assign(cur, target, { lockV: target.lock, pipV: target.pips }); stCol.set(COL[target.st] || COL.ok); },
    render(n) { for (let i = 0; i < (n || 1); i++) frame(performance.now()); },
    stop() { running = false; cancelAnimationFrame(raf); },
    destroy() { running = false; cancelAnimationFrame(raf); if (vio) vio.disconnect(); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pointermove', onMove); if (ro) ro.disconnect(); R.dispose(); pm.dispose(); },
    presets: Object.keys(PRESETS)
  };
}

const LABELS = { hero: 'Quaestor, a white vault-keeper robot with a teal vault-door face, standing on a dark vault block', gradus: 'The robot shows its tier on its face and lights its chest pips', vigil: 'The robot scans a contract, code lines scrolling across its face', attack: 'The robot locks its vault bolts, face red, blocking a payment', holds: 'The robot holds out its hand, a lock on its face: funds held until delivery', blocked: 'The robot blocks a payment, face red', demoted: 'The robot drops a tier', promote: 'The robot is promoted a tier', pay: 'The robot pays, a check on its face', scan: 'The robot scans a contract', happy: 'The robot smiles' };
class Component extends DCLogic {
  componentDidMount() {
    this._wait = setInterval(() => {
      if (!this._cv || !window.THREE || !window.THREE.RoundedBoxGeometry || !window.THREE.RoomEnvironment) return;
      clearInterval(this._wait);
      try {
        this._bot = createQuaestorBot(window.THREE, this._cv, { preset: this.props.pose || 'full', theme: this.props.theme || 'light', accent: this.props.accent || '#14b8a6' });
        this.push(true);
        this.setState({ ready: true });
      } catch (e) { this.setState({ failed: true }); }
    }, 60);
  }
  componentDidUpdate(prev) {
    if (!this._bot) return;
    const p = this.props;
    if (prev.theme !== p.theme) this._bot.setTheme(p.theme || 'light');
    if (prev.pose !== p.pose || prev.tier !== p.tier || prev.layout !== p.layout || prev.fit !== p.fit) this.push(false);
  }
  push(snap) {
    const p = this.props;
    const extra = {};
    const t = p.tier == null ? -1 : parseInt(p.tier, 10);
    if (t >= 0) { extra.tier = t; extra.pips = t + 1; }
    if (p.fit) extra.fit = parseFloat(p.fit);
    this._bot.set(p.pose || 'full', extra);
    if (snap) this._bot.snap();
  }
  componentWillUnmount() { clearInterval(this._wait); if (this._bot) this._bot.destroy(); }
  renderVals() {
    if (!this._setCanvas) this._setCanvas = (el) => { this._cv = el; };
    const st = this.state || {};
    const fill = !this.props.h || /%$/.test(String(this.props.h));
    return { setCanvas: this._setCanvas, h: fill ? '100%' : this.props.h, pos: fill ? 'absolute' : 'relative', inset: fill ? '0' : 'auto', minH: fill ? '240px' : '0', op: st.ready ? '1' : '0', label: LABELS[this.props.pose] || LABELS.hero };
  }
}

Component.prototype.template = function template(v) {
  return (<div className="dc-Bot" style={{ display: "contents" }}><div role={"img"} aria-label={v.label} style={{position: v.pos, inset: v.inset, width: "100%", height: v.h, minHeight: v.minH, overflow: "visible"}}><canvas ref={v.setCanvas} aria-hidden={"true"} style={{position: "absolute", inset: "0", width: "100%", height: "100%", display: "block", opacity: v.op, transition: "opacity .8s ease"}}></canvas></div></div>);
};

export default Component;
