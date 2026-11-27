// probe4.mjs — which rings are visible in each shot preset, and where.
// Loads the game's own modules by concatenating them into one scope
// (they are plain `var` IIFEs), then projects every unpassed ring centre
// and the PAPI lights to screen space, so the far-ring fix and the
// landing shot can be checked without opening a browser.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const G = path.join(root, 'game', 'js');

global.window = { location: { search: '' } };

const src = ['vec.js', 'terrain.js', 'flight.js', 'missions.js', 'camera.js', 'shots.js']
  .map(f => readFileSync(path.join(G, f), 'utf8')).join('\n');

const probe = `
const W = 1280, H = 720;
for (let n = 1; n <= 4; n++) {
  window.location.search = '?shot=' + n;
  const shot = Shots.preset(n);
  const plane = shot.plane, mission = shot.mission;
  const cam = Camera.create();
  for (let i = 0; i < 240; i++) Camera.update(cam, plane, { yaw: 0, pitch: 0 }, 0.016, W, H);
  console.log('--- shot ' + n + ': plane=(' + plane.pos.x + ',' + plane.pos.y + ',' + plane.pos.z + ') hdg=' + plane.heading.toFixed(2) + ' speed=' + plane.speed + ' (' + Math.round(plane.speed * 1.94384) + ' kt) time=' + plane.time + ' passed=' + mission.passed + '/' + mission.rings.length + ' next=' + mission.next + ' done=' + mission.done + ' score=' + mission.score + ' fuel=' + plane.fuel + ' dmg=' + plane.damage + ' landMsg=' + (shot.landMsg || '-') + ' dust=' + !!shot.dust + ' cam=(' + Math.round(cam.pos.x) + ',' + Math.round(cam.pos.y) + ',' + Math.round(cam.pos.z) + ')');
  for (let i = 0; i < mission.rings.length; i++) {
    const ring = mission.rings[i];
    if (ring.passed) continue;
    const d = Vec.len(Vec.sub(ring.pos, cam.pos));
    const p = Camera.project(cam, ring.pos, W, H);
    const tag = i === mission.next ? 'ACTIVE' : (i === mission.next + 1 ? 'NEXT' : 'later');
    let fade = 1 - Vec.sstep(1500, 3500, d);
    if (tag === 'NEXT') fade *= 1 - Vec.sstep(1000, 2200, d);
    const drawn = (tag === 'ACTIVE' || tag === 'NEXT') && fade > 0.03;
    console.log('  ring ' + i + ' ' + tag + ' d=' + Math.round(d) + 'm fade=' + fade.toFixed(2) + ' ' + (drawn ? 'DRAWN' : 'hidden') + ' screen=' + (p ? '(' + Math.round(p.x) + ',' + Math.round(p.y) + ')' : 'off-frame/behind'));
  }
  for (const lz of [-82, -118]) {
    const p = Camera.project(cam, Vec.v(30, Terrain.RWY_Y + 1, lz), W, H);
    const d = Math.round(Vec.len(Vec.sub(Vec.v(30, Terrain.RWY_Y + 1, lz), cam.pos)));
    console.log('  PAPI z=' + lz + ' d=' + d + 'm screen=' + (p ? '(' + Math.round(p.x) + ',' + Math.round(p.y) + ')' : 'off-frame/behind'));
  }
}
`;

(new Function('window', src + '\n' + probe))(global.window);
