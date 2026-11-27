// shot.mjs — headless Chromium screenshot harness via CDP (Node stdlib
// only: fetch + WebSocket are built into Node 22+).
// Usage: node shot.mjs <url> <out.png> [waitMs]
// Captures console errors too, so a black frame can be diagnosed.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 9333;

const url = process.argv[2];
const out = process.argv[3];
const waitMs = parseInt(process.argv[4] || '2500', 10);
if (!url || !out) {
  console.error('usage: node shot.mjs <url> <out.png> [waitMs]');
  process.exit(2);
}

const chrome = spawn(CHROME, [
  '--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--window-size=1280,720', '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + process.env.HOME + '/.cache/ms-playwright/chrome-profile-shot-' + Date.now(),
  'about:blank',
], { stdio: 'ignore' });

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function waitEndpoint() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch('http://127.0.0.1:' + PORT + '/json/version');
      if (r.ok) return await r.json();
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('chrome devtools endpoint never came up');
}

let ws;
try {
  await waitEndpoint();
  const target = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?about:blank', { method: 'PUT' })).json();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push('EXCEPTION: ' + (d.exception?.description || d.text));
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push('CONSOLE.ERROR: ' + msg.params.args.map(a => a.value ?? a.description ?? '').join(' '));
    }
  };
  const send = (method, params) => new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  await sleep(waitMs);
  // Probe the page state: any error flag, and canvas pixel sanity.
  const probe = await send('Runtime.evaluate', {
    expression: `(() => { const c = document.getElementById('c'); if (!c) return 'NO CANVAS'; const g = c.getContext('2d'); const d = g.getImageData(0, 0, c.width, c.height).data; let nonBlack = 0; for (let i = 0; i < d.length; i += 400) { if (d[i] + d[i+1] + d[i+2] > 30) nonBlack++; } return 'canvas ' + c.width + 'x' + c.height + ' nonBlackSamples=' + nonBlack + '/' + (d.length/400); })()`,
    returnByValue: true,
  });
  console.log('probe:', probe.result?.result?.value);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  console.log('wrote', out);
  if (errors.length) console.log('PAGE ERRORS:\n' + errors.join('\n'));
  else console.log('no page errors');
} finally {
  if (ws) ws.close();
  chrome.kill();
  process.exit(0);
}
