import { spawn } from 'node:child_process';
const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 9337;
const chrome = spawn(CHROME, ['--headless','--disable-gpu','--no-sandbox','--window-size=1280,720','--remote-debugging-port='+PORT,'--user-data-dir='+process.env.HOME+'/.cache/ms-playwright/chrome-profile-probe2-'+Date.now(),'about:blank'], {stdio:'ignore'});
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
    for (let mi = 0; mi < 3; mi++) {
      const m = Missions.start(mi);
      out.push('mission ' + m.def.name + ':');
      for (const ring of m.rings) {
        const gh = Terrain.heightAt(ring.pos.x, ring.pos.z);
        const clearance = ring.pos.y - gh;
        out.push('  ring ' + ring.index + ' at (' + ring.pos.x + ',' + ring.pos.y + ',' + ring.pos.z + ') ground=' + gh.toFixed(0) + ' clearance=' + clearance.toFixed(0) + 'm' + (clearance < 30 ? '  <-- LOW!' : ''));
      }
    }
    // What is the terrain at the ring-0 approach point used in the logic test?
    out.push('h(-56,-1720)=' + Terrain.heightAt(-56,-1720).toFixed(1));
    out.push('h(0,-1700)=' + Terrain.heightAt(0,-1700).toFixed(1));
    return out.join('\\n');
  })()`;
  const r = await send('Runtime.evaluate',{expression:expr,returnByValue:true});
  console.log(r.result?.result?.value || JSON.stringify(r.result));
} finally { if(ws) ws.close(); chrome.kill(); process.exit(0); }
