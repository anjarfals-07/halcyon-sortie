// logic2.mjs — logic test for polish A/C/D/F (Node stdlib + CDP).
// Verifies: autoQuality scaling (drawDist falls under load, recovers
// when smooth), ring-pass flash + miss flash render without error,
// HUD speed bug renders, AudioSys.miss/stallHorn are safe to call.
// Usage: node logic2.mjs  (needs the local server on :8080)
import { spawn } from 'node:child_process';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 9337;
const chrome = spawn(CHROME, [
  '--headless', '--disable-gpu', '--no-sandbox',
  '--window-size=1280,720', '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + process.env.HOME + '/.cache/ms-playwright/chrome-profile-logic2-' + Date.now(),
  'about:blank',
], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
try {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); if (r.ok) break; } catch {}
    await sleep(200);
  }
  const target = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?about:blank', { method: 'PUT' })).json();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push('EXCEPTION: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    }
  };
  const send = (method, params) => new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: 'http://localhost:8080/game/index.html' });
  await sleep(2000);
  const expr = `(() => {
    const out = [];
    // --- 1. autoQuality: slow frames pull drawDist in, smooth recovers ---
    const d0 = Render.drawDist();
    for (let i = 0; i < 200; i++) Render.autoQuality(0.05);
    const dSlow = Render.drawDist();
    for (let i = 0; i < 400; i++) Render.autoQuality(0.008);
    const dFast = Render.drawDist();
    out.push('autoQuality: start=' + d0 + ' after-slow=' + Math.round(dSlow) + ' after-smooth=' + Math.round(dFast) + ' (expect 3700, 2500, back toward 3700)');
    // --- 2. ring flash + miss flash render (polish A) ---
    const canvas = document.getElementById('c');
    const ctx = canvas.getContext('2d');
    const cam = Camera.create();
    const m = Missions.start(0);
    const p = Flight.create(m.def);
    p.pos = Vec.v(0, 100, 750); p.heading = 0; p.speed = 40; p.throttle = 0.5; p.onGround = false;
    Camera.update(cam, p, { yaw: 0, pitch: 0 }, 0.016, 1280, 720);
    m.ringFlash = { ring: m.rings[0], until: 99.4 };
    m.missFlash = { ring: m.rings[0], until: 99.5 };
    try {
      Render.draw(ctx, 1280, 720, cam, p, m, 99.0);
      out.push('ring-flash render: ok (no throw)');
    } catch (e) { out.push('ring-flash render: THREW ' + e.message); }
    // --- 3. HUD with speed bug (polish C) at several speeds ---
    try {
      for (const kt of [20, 45, 70, 110]) {
        p.speed = kt / 1.94384;
        HUD.draw(ctx, 1280, 720, p, m, cam, 99.0);
      }
      out.push('hud speed-bug: ok at 20/45/70/110 kt (no throw)');
    } catch (e) { out.push('hud speed-bug: THREW ' + e.message); }
    // --- 4. AudioSys miss + stall horn safe without init (polish A/D) ---
    try {
      AudioSys.miss();
      AudioSys.stallHorn(true);
      AudioSys.stallHorn(false);
      AudioSys.update(0.5, 60, false, 0.8);
      out.push('audio miss/stallHorn/update: ok (no throw)');
    } catch (e) { out.push('audio: THREW ' + e.message); }
    // --- 5. PAPI + propAngle render (polish C/B) ---
    try {
      p.propAngle = 3.7;
      p.pos = Vec.v(0, 95, 750); p.heading = 0; p.speed = 38; p.throttle = 0.45;
      Render.draw(ctx, 1280, 720, cam, p, m, 99.0);
      out.push('papi+propAngle render: ok (no throw)');
    } catch (e) { out.push('papi+propAngle: THREW ' + e.message); }
    return out.join('\\n');
  })()`;
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  console.log(r.result?.result?.value || JSON.stringify(r.result));
  if (errors.length) console.log('PAGE ERRORS:\n' + [...new Set(errors)].join('\n'));
  else console.log('no page errors');
} finally {
  if (ws) ws.close();
  chrome.kill();
  process.exit(0);
}
