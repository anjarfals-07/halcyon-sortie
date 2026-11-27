import { spawn } from 'node:child_process';
const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 9334;
const chrome = spawn(CHROME, ['--headless','--disable-gpu','--no-sandbox','--window-size=1280,720','--remote-debugging-port='+PORT,'--user-data-dir='+process.env.HOME+'/.cache/ms-playwright/chrome-profile-probe-'+Date.now(),'about:blank'], {stdio:'ignore'});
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
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate',{url:'http://localhost:8080/game/index.html?shot=4'});
  await sleep(2500);
  const expr = `(() => {
    const c = document.getElementById('c');
    const out = ['canvas=' + c.width + 'x' + c.height];
    out.push('h(0,350)=' + Terrain.heightAt(0,350));
    out.push('h(0,0)=' + Terrain.heightAt(0,0));
    out.push('h(0,-200)=' + Terrain.heightAt(0,-200));
    out.push('h(200,350)=' + Terrain.heightAt(200,350));
    out.push('h(-200,350)=' + Terrain.heightAt(-200,350));
    out.push('h(0,800)=' + Terrain.heightAt(0,800));
    out.push('isRunway(0,350)=' + Terrain.isRunway(0,350));
    const m = Terrain.buildMesh();
    out.push('verts=' + m.verts.length + ' tris=' + m.tris.length);
    // count tris with avg height < 0 and < 9 near the airfield
    let sea=0, sand=0;
    for (const tr of m.tris) {
      const h = tr.h;
      if (h < 0) sea++; else if (h < 9) sand++;
    }
    out.push('seaTris=' + sea + ' sandTris=' + sand);
    // sample pixel colors at several screen points (lower half)
    const g = c.getContext('2d');
    const pts = [[640,450],[640,550],[640,650],[640,700],[300,600],[900,600],[640,380],[640,330]];
    for (const [x,y] of pts) {
      const d = g.getImageData(x,y,1,1).data;
      out.push('px('+x+','+y+')=rgb('+d[0]+','+d[1]+','+d[2]+',a'+d[3]+')');
    }
    return out.join(' | ');
  })()`;
  const r = await send('Runtime.evaluate',{expression:expr,returnByValue:true});
  console.log(r.result?.result?.value || JSON.stringify(r.result));
} finally { if(ws) ws.close(); chrome.kill(); process.exit(0); }
