// filecheck.mjs — open game/index.html?shot=1 via file://, count network
// requests and page errors. Usage: node filecheck.mjs
import { spawn } from 'node:child_process';
const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 9338;
const FILE_URL = 'file:///home/hatch/workspace/makefun/halcyon-entry2/game/index.html?shot=1';
const chrome = spawn(CHROME, [
  '--headless', '--disable-gpu', '--no-sandbox', '--allow-file-access-from-files',
  '--window-size=1280,720', '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + process.env.HOME + '/.cache/ms-playwright/chrome-profile-file-' + Date.now(),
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
  let netReqs = 0;
  const urls = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    else if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text);
    else if (msg.method === 'Network.requestWillBeSent') { netReqs++; urls.push(msg.params.request.url); }
  };
  const send = (m, p) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); });
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: FILE_URL });
  await sleep(3000);
  const r = await send('Runtime.evaluate', { expression: `(() => { const c = document.getElementById('c'); const x = c.getContext('2d'); const d = x.getImageData(0,0,1280,720).data; let nb = 0; for (let i = 0; i < d.length; i += 4096*4) if (d[i]+d[i+1]+d[i+2] > 0) nb++; return 'nonBlackSamples=' + nb + '/9216'; })()`, returnByValue: true });
  console.log(r.result?.result?.value || JSON.stringify(r.result));
  console.log('network requests: ' + netReqs);
  console.log('urls:\n' + urls.join('\n'));
  console.log('non-file requests: ' + urls.filter(u => !u.startsWith('file://') && !u.startsWith('data:') && !u.startsWith('chrome')).length);
  console.log(errors.length ? 'PAGE ERRORS:\n' + [...new Set(errors)].join('\n') : 'no page errors');
} finally {
  if (ws) ws.close();
  chrome.kill();
  process.exit(0);
}
