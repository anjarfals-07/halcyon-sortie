// play.mjs — play-mode smoke test via CDP (Node stdlib only).
// Loads the menu, screenshots it, presses Enter to start mission 1,
// holds W (throttle) to take off, and screenshots the flight.
// Usage: node play.mjs <outMenu.png> <outFlight.png>
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 9335;
const [menuOut, flightOut] = process.argv.slice(2);
if (!menuOut || !flightOut) {
  console.error('usage: node play.mjs <menu.png> <flight.png>');
  process.exit(2);
}

const chrome = spawn(CHROME, [
  '--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--window-size=1280,720', '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + process.env.HOME + '/.cache/ms-playwright/chrome-profile-play-' + Date.now(),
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
  const key = (type, k, code, keyCode) => send('Input.dispatchKeyEvent', {
    type, key: k, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode,
  });
  const shot = async (out) => {
    const s = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(out, Buffer.from(s.result.data, 'base64'));
  };
  const state = async () => {
    const r = await send('Runtime.evaluate', {
      expression: `(() => { const g = window.__game; if (!g) return 'no game ref'; const p = g.plane(); return 'state=' + g.state() + ' speed=' + p.speed.toFixed(1) + ' alt=' + p.pos.y.toFixed(1) + ' fuel=' + p.fuel.toFixed(2) + ' ground=' + p.onGround + ' rings=' + (g.mission() ? g.mission().passed : '-'); })()`,
      returnByValue: true,
    });
    return r.result?.result?.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'http://localhost:8080/game/index.html' });
  await sleep(2500);
  await shot(menuOut);
  console.log('menu shot saved');
  // Start mission 1 with Enter.
  await key('keyDown', 'Enter', 'Enter', 13);
  await key('keyUp', 'Enter', 'Enter', 13);
  await sleep(800);
  // Hold W (full throttle) and pull slightly (ArrowDown) to take off.
  await key('keyDown', 'w', 'KeyW', 87);
  await key('keyDown', 'ArrowDown', 'ArrowDown', 40);
  await sleep(9000);
  await key('keyUp', 'ArrowDown', 'ArrowDown', 40);
  await key('keyUp', 'w', 'KeyW', 87);
  await sleep(1500);
  console.log('after takeoff:', await state());
  await shot(flightOut);
  console.log('flight shot saved');
  if (errors.length) console.log('PAGE ERRORS:\n' + [...new Set(errors)].join('\n'));
  else console.log('no page errors');
} finally {
  if (ws) ws.close();
  chrome.kill();
  process.exit(0);
}
