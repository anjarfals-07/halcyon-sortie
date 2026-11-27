// logic.mjs — scripted logic test via CDP (Node stdlib only).
// Verifies ring-pass detection, a gentle landing, a hard landing, an
// off-runway crash, and the mission-complete transition, by stepping
// the real Flight/Missions code in the page. Usage: node logic.mjs
import { spawn } from 'node:child_process';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 9336;
const chrome = spawn(CHROME, [
  '--headless', '--disable-gpu', '--no-sandbox',
  '--window-size=1280,720', '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + process.env.HOME + '/.cache/ms-playwright/chrome-profile-logic-' + Date.now(),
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
    const idle = { pitch: 0, roll: 0, throttle: 0, rudder: 0, brake: false, look: { yaw: 0, pitch: 0 } };
    // --- 1. Ring pass: fly through ring 1 of First Light ---
    const m1 = Missions.start(0);
    const p1 = Flight.create(m1.def);
    const ring = m1.rings[0];
    // Park the plane 60 m before the ring plane, on the ring axis, heading along the normal.
    p1.pos = Vec.v(ring.pos.x - ring.normal.x * 60, ring.pos.y, ring.pos.z - ring.normal.z * 60);
    p1.heading = Math.atan2(ring.normal.x, -ring.normal.z);
    p1.pitch = 0; p1.roll = 0; p1.speed = 50; p1.throttle = 0.5; p1.onGround = false;
    let hit = null;
    for (let i = 0; i < 120; i++) {
      Flight.update(p1, idle, 1 / 60, Terrain);
      const ev = Missions.checkPass(m1, p1);
      if (ev) { hit = ev; break; }
    }
    out.push('ring-pass: ' + hit + ' passed=' + m1.passed + ' (expect hit, 1)');
    // --- 2. Ring miss: fly 200 m off the ring axis (perpendicular offset) ---
    const m2 = Missions.start(0);
    const p2 = Flight.create(m2.def);
    const r2 = m2.rings[0];
    // Perpendicular to the normal, horizontal: (-nz, 0, nx).
    var px = -r2.normal.z, pz = r2.normal.x;
    p2.pos = Vec.v(r2.pos.x - r2.normal.x * 60 + px * 200, r2.pos.y, r2.pos.z - r2.normal.z * 60 + pz * 200);
    p2.heading = Math.atan2(r2.normal.x, -r2.normal.z);
    p2.pitch = 0; p2.roll = 0; p2.speed = 50; p2.throttle = 0.5; p2.onGround = false;
    let miss = null;
    for (let i = 0; i < 120; i++) {
      Flight.update(p2, idle, 1 / 60, Terrain);
      const ev = Missions.checkPass(m2, p2);
      if (ev) { miss = ev; break; }
    }
    out.push('ring-miss: ' + miss + ' passed=' + m2.passed + ' next=' + m2.next + ' (expect miss, 0, 0)');
    // --- 3. Gentle landing on the runway ---
    const m3 = Missions.start(0);
    const p3 = Flight.create(m3.def);
    p3.pos = Vec.v(0, Terrain.RWY_Y + 12, 300);
    p3.heading = 0; p3.pitch = -0.05; p3.roll = 0; p3.speed = 38; p3.throttle = 0.15; p3.onGround = false;
    let land = null;
    for (let i = 0; i < 600; i++) {
      const ev = Flight.update(p3, idle, 1 / 60, Terrain);
      if (ev === 'landed' || ev === 'hardlanding' || ev === 'crashed') { land = ev; break; }
    }
    out.push('gentle-landing: ' + land + ' onGround=' + p3.onGround + ' speed=' + p3.speed.toFixed(1) + ' dmg=' + p3.damage.toFixed(2) + ' (expect landed, true)');
    // --- 4. Off-runway touchdown = crash ---
    const m4 = Missions.start(0);
    const p4 = Flight.create(m4.def);
    p4.pos = Vec.v(300, Terrain.RWY_Y + 12, 300);
    p4.heading = 0; p4.pitch = -0.05; p4.roll = 0; p4.speed = 38; p4.throttle = 0.15; p4.onGround = false;
    let crash = null;
    for (let i = 0; i < 600; i++) {
      const ev = Flight.update(p4, idle, 1 / 60, Terrain);
      if (ev === 'landed' || ev === 'hardlanding' || ev === 'crashed') { crash = ev; break; }
    }
    out.push('off-runway: ' + crash + ' (expect crashed)');
    // --- 5. Stall: slow flight below 32 m/s drops the nose ---
    const m5 = Missions.start(0);
    const p5 = Flight.create(m5.def);
    p5.pos = Vec.v(0, 500, 0);
    p5.heading = 0; p5.pitch = 0.1; p5.roll = 0; p5.speed = 25; p5.throttle = 0; p5.onGround = false;
    for (let i = 0; i < 180; i++) Flight.update(p5, idle, 1 / 60, Terrain);
    out.push('stall: stalled=' + p5.stalled + ' speed=' + p5.speed.toFixed(1) + ' pitch=' + p5.pitch.toFixed(2) + ' (expect stalled true, nose down)');
    // --- 6. Mission complete scoring ---
    const m6 = Missions.start(0);
    const p6 = Flight.create(m6.def);
    m6.passed = 8; m6.done = true; m6.rings.forEach(function (r) { r.passed = true; }); m6.bonus = 200;
    p6.time = 120; p6.fuel = 0.4; p6.damage = 0.1;
    Missions.finishScore(m6, p6, true);
    out.push('score: rating=' + m6.rating + ' score=' + m6.score + ' breakdown=' + JSON.stringify(m6.breakdown) + ' (expect a rating + positive score)');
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
