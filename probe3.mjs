import { spawn } from 'node:child_process';
const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 9338;
const chrome = spawn(CHROME, ['--headless','--disable-gpu','--no-sandbox','--window-size=1280,720','--remote-debugging-port='+PORT,'--user-data-dir='+process.env.HOME+'/.cache/ms-playwright/chrome-profile-probe3-'+Date.now(),'about:blank'], {stdio:'ignore'});
const sleep = ms => new Promise(r=>setTimeout(r,ms));
let ws;
try {
  for (let i=0;i<50;i++){ try { const r=await fetch('http://127.0.0.1:'+PORT+'/json/version'); if(r.ok) break; } catch{} await sleep(200); }
  const t = await (await fetch('http://127.0.0.1:'+PORT+'/json/new?about:blank',{method:'PUT'})).json();
  ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=rej;});
  let id=0; const pend=new Map();
  ws.onmessage = ev => { const m=JSON.parse(ev.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);} };
  const send=(method,params)=>new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method,params:params||{}}));});
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate',{url:'http://localhost:8080/game/index.html'});
  await sleep(2000);
  const expr = `(() => {
    const out = [];
    const idle = { pitch: 0, roll: 0, throttle: 0, rudder: 0, brake: false, look: { yaw: 0, pitch: 0 } };
    const m1 = Missions.start(0);
    const p1 = Flight.create(m1.def);
    const ring = m1.rings[0];
    out.push('ring0 pos=(' + ring.pos.x + ',' + ring.pos.y + ',' + ring.pos.z + ') normal=(' + ring.normal.x.toFixed(2) + ',' + ring.normal.y.toFixed(2) + ',' + ring.normal.z.toFixed(2) + ') r=' + ring.r);
    p1.pos = Vec.v(ring.pos.x - ring.normal.x * 60, ring.pos.y, ring.pos.z - ring.normal.z * 60);
    p1.heading = Math.atan2(-ring.normal.x, -ring.normal.z);
    p1.pitch = 0; p1.roll = 0; p1.speed = 50; p1.throttle = 0.5; p1.onGround = false;
    const fwd = Flight.forward(p1);
    out.push('start pos=(' + p1.pos.x.toFixed(1) + ',' + p1.pos.y.toFixed(1) + ',' + p1.pos.z.toFixed(1) + ') heading=' + p1.heading.toFixed(2) + ' fwd=(' + fwd.x.toFixed(2) + ',' + fwd.y.toFixed(2) + ',' + fwd.z.toFixed(2) + ')');
    out.push('initial signedDist=' + Missions.signedDist(m1, p1).toFixed(1));
    for (let i = 0; i < 120; i++) {
      const ev = Flight.update(p1, idle, 1 / 60, Terrain);
      const d = Missions.signedDist(m1, p1);
      const cp = Missions.checkPass(m1, p1);
      if (i % 20 === 0 || cp) {
        out.push('f' + i + ' pos=(' + p1.pos.x.toFixed(0) + ',' + p1.pos.y.toFixed(0) + ',' + p1.pos.z.toFixed(0) + ') speed=' + p1.speed.toFixed(1) + ' thr=' + p1.throttle.toFixed(2) + ' d=' + d.toFixed(1) + ' flightEv=' + ev + ' checkPass=' + cp);
      }
      if (cp) break;
    }
    out.push('final passed=' + m1.passed + ' next=' + m1.next);
    return out.join('\\n');
  })()`;
  const r = await send('Runtime.evaluate',{expression:expr,returnByValue:true});
  console.log(r.result?.result?.value || JSON.stringify(r.result));
} finally { if(ws) ws.close(); chrome.kill(); process.exit(0); }
