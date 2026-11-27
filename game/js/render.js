// render.js — custom 3D renderer on a 2D canvas. No library, no network.
// Draws the sky (gradient + sun + glow), the sea, the low-poly terrain
// with distance fog, the runway, the tower and hangars, the gold rings
// (next one cyan), and the plane itself (white + red, dihedral wings,
// faint prop blur, shadow on the ground). Painter's algorithm throughout.
// Written fresh for Halcyon Sortie from the design document.
var Render = (function () {
  var HAZE = [207, 224, 234];   // fog / horizon colour
  var SKY_TOP = [47, 111, 180];
  var SKY_HOR = [207, 224, 234];
  var SUN_DIR = Vec.norm(Vec.v(-0.55, 0.38, -0.74)); // low sun, west-ish

  var mesh = null;      // terrain mesh, built lazily
  var projCache = null; // projected vertices for the current frame

  function rgb(c, a) {
    return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + a + ')';
  }
  // Blend a colour toward haze by factor f (0 = colour, 1 = haze).
  function fogged(c, f) {
    return [
      c[0] + (HAZE[0] - c[0]) * f,
      c[1] + (HAZE[1] - c[1]) * f,
      c[2] + (HAZE[2] - c[2]) * f,
    ];
  }
  // Fog factor by distance: starts ~500 m, full haze at ~85% of the
  // terrain draw distance, so the fog has fully merged into the haze
  // colour well before the terrain edge — the seam where the mesh ends
  // cannot show as a band on the horizon.
  var drawDist = 3700; // terrain draw distance (polish F: auto quality)
  function fogF(d) { return Vec.sstep(500, drawDist * 0.85, d); }

  // Polish F: automatic quality scaling. If the frame time stays above
  // 25 ms, pull the terrain draw distance in ~15% (floor 2.5 km); if
  // it stays smooth, creep back out toward the full 3.7 km. The fog
  // follows drawDist, so the horizon always merges into haze and no
  // seam appears at the shorter edge.
  var emaDt = 0.016;
  function autoQuality(dt) {
    emaDt = emaDt * 0.95 + dt * 0.05;
    if (emaDt > 0.025) drawDist = Math.max(2500, drawDist * 0.85);
    else if (emaDt < 0.016) drawDist = Math.min(3700, drawDist * 1.02);
  }

  var NEAR = 0.8; // near plane, matches Camera.project's cutoff

  // World point -> camera space: x right, y up, d forward.
  function toCam(cam, p) {
    var rel = Vec.sub(p, cam.pos);
    return { x: Vec.dot(rel, cam.right), y: Vec.dot(rel, cam.up), d: Vec.dot(rel, cam.fwd) };
  }
  // Clip a camera-space polygon to the near plane (d >= NEAR),
  // Sutherland-Hodgman. Returns the clipped polygon (possibly empty).
  function clipNear(poly) {
    var out = [];
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      var aIn = a.d >= NEAR, bIn = b.d >= NEAR;
      if (aIn) out.push(a);
      if (aIn !== bIn) {
        var t = (NEAR - a.d) / (b.d - a.d);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, d: NEAR });
      }
    }
    return out;
  }
  // Fill a camera-space polygon (clipped to the near plane).
  function fillCamPoly(ctx, W, H, cam, camPts, style) {
    var clipped = clipNear(camPts);
    if (clipped.length < 3) return;
    ctx.beginPath();
    for (var j = 0; j < clipped.length; j++) {
      var sx = W / 2 + (clipped[j].x / clipped[j].d) * cam.focal;
      var sy = H / 2 - (clipped[j].y / clipped[j].d) * cam.focal;
      if (j === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fillStyle = style;
    ctx.fill();
  }
  // Fill a world-space polygon, clipped to the near plane. Without
  // this, any polygon straddling the camera (a runway corner or a
  // terrain triangle behind the camera) vanishes whole and leaves a
  // hole showing the sky gradient — the bug that emptied the lower
  // half of the takeoff shot.
  function fillPoly(ctx, W, H, cam, worldPts, style) {
    var cs = worldPts.map(function (p) { return toCam(cam, p); });
    fillCamPoly(ctx, W, H, cam, cs, style);
  }

  // The plane's body basis: forward, right and up in world space.
  // Bank right (roll > 0) tilts the roof into the turn.
  function planeBasis(plane) {
    var fwd = Flight.forward(plane);
    var right0 = Vec.norm(Vec.v(-fwd.z, 0, fwd.x));
    var up0 = Vec.cross(right0, fwd);
    var cr = Math.cos(plane.roll), sr = Math.sin(plane.roll);
    var right = Vec.v(
      right0.x * cr - up0.x * sr,
      right0.y * cr - up0.y * sr,
      right0.z * cr - up0.z * sr
    );
    var up = Vec.v(
      up0.x * cr + right0.x * sr,
      up0.y * cr + right0.y * sr,
      up0.z * cr + right0.z * sr
    );
    return { fwd: fwd, right: right, up: up };
  }
  // Local (plane) point -> world point.
  function toWorld(plane, basis, lx, ly, lz) {
    return {
      x: plane.pos.x + basis.right.x * lx + basis.up.x * ly + basis.fwd.x * lz,
      y: plane.pos.y + basis.right.y * lx + basis.up.y * ly + basis.fwd.y * lz,
      z: plane.pos.z + basis.right.z * lx + basis.up.z * ly + basis.fwd.z * lz,
    };
  }

  // Main entry: draw the whole 3D scene (no HUD — hud.js does that).
  // `time` is seconds, used for the propeller spin and sun shimmer.
  function draw(ctx, W, H, cam, plane, mission, time) {
    if (!mesh) mesh = Terrain.buildMesh();
    drawSky(ctx, W, H, cam, time);
    drawClouds(ctx, W, H, cam);
    drawSeaApron(ctx, W, H, cam);
    drawTerrain(ctx, W, H, cam);
    drawRunway(ctx, W, H, cam);
    drawPAPI(ctx, W, H, cam, plane);
    drawBuildings(ctx, W, H, cam);
    drawTrees(ctx, W, H, cam);
    drawRings(ctx, W, H, cam, mission, time);
    drawShadow(ctx, W, H, cam, plane);
    drawPlane(ctx, W, H, cam, plane, time);
  }

  // Low-poly clouds: fixed clusters of layered white ellipses floating
  // in the world at 900-1400 m, fogged like the terrain (but with a
  // floor, so a distant cloud still reads as a soft shape instead of
  // vanishing into haze). Drawn right after the sky, before the
  // terrain — the terrain overwrites them wherever it stands in front,
  // which is only ever below the horizon. Each cloud is a billboard:
  // its ellipses are laid out in screen space around the projected
  // centre, so it always faces the camera.
  var CLOUDS = [
    { x: -800, z: -2800, y: 1100, s: 260 },
    { x: 600, z: -3200, y: 1300, s: 320 },
    { x: 1800, z: -2200, y: 1000, s: 220 },
    { x: 3200, z: 400, y: 1200, s: 300 },
    { x: 2800, z: -1200, y: 950, s: 240 },
    { x: -400, z: 2600, y: 1100, s: 280 },
    { x: 1200, z: 3000, y: 1400, s: 340 },
    { x: -3000, z: -600, y: 1050, s: 260 },
  ];
  function drawClouds(ctx, W, H, cam) {
    for (var i = 0; i < CLOUDS.length; i++) {
      var c = CLOUDS[i];
      var p = Camera.project(cam, Vec.v(c.x, c.y, c.z), W, H);
      if (!p) continue;
      var d = Vec.len(Vec.sub(Vec.v(c.x, c.y, c.z), cam.pos));
      var a = 0.85 * (1 - fogF(d) * 0.7);
      if (a <= 0.03) continue;
      var s = c.s * cam.focal / Math.max(d, 60);
      if (s < 4) continue;
      ctx.fillStyle = 'rgba(255,255,255,' + a.toFixed(3) + ')';
      // Layered blobs: one wide base, two shoulders, one cap.
      var blobs = [
        { dx: 0, dy: 0, w: 1.0, h: 0.42 },
        { dx: -0.45, dy: 0.06, w: 0.60, h: 0.34 },
        { dx: 0.42, dy: 0.05, w: 0.68, h: 0.36 },
        { dx: 0.05, dy: -0.20, w: 0.52, h: 0.34 },
      ];
      for (var b = 0; b < blobs.length; b++) {
        var bl = blobs[b];
        ctx.beginPath();
        ctx.ellipse(p.x + bl.dx * s, p.y + bl.dy * s, (bl.w * s) / 2, (bl.h * s) / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Simple trees near the airfield: a brown trunk box and a dark-green
  // cone (four triangular faces, only the ones facing the camera are
  // drawn). Fogged like the buildings; small enough that they read as
  // scenery, not as obstacles.
  var TREES = [
    [-160, 120], [-200, -200], [130, 180], [180, -120],
    [-90, -420], [90, 420], [-240, -40], [220, 40],
    [-150, 380], [160, -380],
  ];
  function drawTrees(ctx, W, H, cam) {
    for (var i = 0; i < TREES.length; i++) {
      var tx = TREES[i][0], tz = TREES[i][1];
      var gy = Terrain.heightAt(tx, tz);
      var d = Vec.len(Vec.sub(Vec.v(tx, gy + 5, tz), cam.pos));
      var f = fogF(d);
      if (f >= 0.99) continue;
      var dark = [46, 110, 52], lite = [66, 138, 70];
      // Trunk.
      drawBox(ctx, W, H, cam, { x: tx, y: gy, z: tz }, { x: 1.2, y: 2, z: 1.2 }, [110, 76, 44], [88, 60, 34]);
      // Cone: apex above, square base at gy+2, half-width 2.5.
      var apex = Vec.v(tx, gy + 11, tz);
      var base = [
        Vec.v(tx - 2.5, gy + 2, tz - 2.5), Vec.v(tx + 2.5, gy + 2, tz - 2.5),
        Vec.v(tx + 2.5, gy + 2, tz + 2.5), Vec.v(tx - 2.5, gy + 2, tz + 2.5),
      ];
      var view = Vec.sub(Vec.v(tx, gy + 6, tz), cam.pos);
      for (var k = 0; k < 4; k++) {
        var a = base[k], b = base[(k + 1) % 4];
        var nrm = Vec.norm(Vec.cross(Vec.sub(b, a), Vec.sub(apex, a)));
        if (Vec.dot(nrm, view) >= 0) continue; // facing away
        fillPoly(ctx, W, H, cam, [apex, a, b],
          rgb(fogged(k % 2 ? lite : dark, f), 1));
      }
    }
  }

  // Sea apron: a flat sea surface at the mesh's edge sea level (y = -25),
  // centred on the camera, filling the water where the terrain mesh does
  // not reach. The mesh only spans ±3.7 km, so a camera outside it (shot 3,
  // low over the sea east of the island) looks down at water with no
  // geometry at all, and the lower frame falls back to the bare haze
  // background — the shot 3 regression (40% empty pale screen). The apron
  // is drawn before the terrain, so the mesh overwrites it wherever the
  // mesh exists; it only shows through the holes. Each cell carries the
  // same per-cell brightness variation as the mesh sea, so the water reads
  // as faceted sea with variation, not a flat sheet. Cells are fogged by
  // their centre distance, so the apron merges into the haze far away.
  var APRON_Y = -25;
  var APRON_HALF = 1200; // metres around the camera
  var APRON_CELL = 300;
  function hashCell(ix, iz) {
    var h = (ix * 374761393 + iz * 668265263) ^ 0x5bf03635;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = (h ^ (h >>> 16)) >>> 0;
    return h / 4294967295;
  }
  function drawSeaApron(ctx, W, H, cam) {
    var x0 = Math.floor((cam.pos.x - APRON_HALF) / APRON_CELL) * APRON_CELL;
    var z0 = Math.floor((cam.pos.z - APRON_HALF) / APRON_CELL) * APRON_CELL;
    var n = (APRON_HALF * 2) / APRON_CELL;
    for (var j = 0; j < n; j++) {
      for (var i = 0; i < n; i++) {
        var ax = x0 + i * APRON_CELL, az = z0 + j * APRON_CELL;
        var bx = ax + APRON_CELL, bz = az + APRON_CELL;
        // Fog by distance from the camera to the cell centre.
        var ccx = ax + APRON_CELL / 2, ccz = az + APRON_CELL / 2;
        var dcx = ccx - cam.pos.x;
        var dcz = ccz - cam.pos.z;
        var dcy = APRON_Y - cam.pos.y;
        var d = Math.sqrt(dcx * dcx + dcy * dcy + dcz * dcz);
        var f = fogF(d);
        if (f >= 0.995) continue; // fully haze: the sky already covers it
        var vary = 0.94 + 0.12 * hashCell(Math.floor(ax / APRON_CELL), Math.floor(az / APRON_CELL));
        // Shallow greenish water near the island -> dark blue offshore,
        // by distance from the island centre (matches the mesh sea).
        var rc = Math.sqrt(ccx * ccx + ccz * ccz);
        var t = Math.max(0, Math.min(1, (rc - 2400) / 1300));
        var base = [
          64 + (32 - 64) * t,
          140 + (86 - 140) * t,
          138 + (148 - 138) * t,
        ];
        // Sun glitter: cells whose direction from the camera lines up
        // with the sun's azimuth catch up to +25% light, fading into
        // the fog so the glitter never blows out far away.
        var dl = Math.sqrt(dcx * dcx + dcz * dcz);
        var glitter = 0;
        if (dl > 1) {
          var align = Math.max(0, (dcx / dl) * -0.596 + (dcz / dl) * -0.803);
          glitter = 0.25 * Math.pow(align, 6) * (1 - f);
        }
        var col = fogged(base, f);
        var g = vary * (1 + glitter);
        fillPoly(ctx, W, H, cam, [
          Vec.v(ax, APRON_Y, az), Vec.v(bx, APRON_Y, az),
          Vec.v(bx, APRON_Y, bz), Vec.v(ax, APRON_Y, bz),
        ], rgb([col[0] * g, col[1] * g, col[2] * g], 1));
      }
    }
  }

  function drawSky(ctx, W, H, cam, time) {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgb(SKY_TOP, 1));
    g.addColorStop(0.40, rgb([135, 178, 208], 1));
    // The sky reaches the exact haze colour by 55% of the screen —
    // where the horizon sits in level flight — and stays there, so the
    // horizon line cannot show a colour step against fogged terrain.
    g.addColorStop(0.55, rgb(SKY_HOR, 1));
    g.addColorStop(1, rgb(SKY_HOR, 1));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // Sun: a bright disc with a soft glow, placed by its direction.
    var sp = Camera.project(cam, Vec.v(cam.pos.x + SUN_DIR.x * 9000, cam.pos.y + SUN_DIR.y * 9000, cam.pos.z + SUN_DIR.z * 9000), W, H);
    if (sp) {
      var glow = ctx.createRadialGradient(sp.x, sp.y, 4, sp.x, sp.y, 130);
      glow.addColorStop(0, 'rgba(255,244,200,0.95)');
      glow.addColorStop(0.25, 'rgba(255,226,150,0.55)');
      glow.addColorStop(1, 'rgba(255,226,150,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sp.x - 140, sp.y - 140, 280, 280);
      ctx.fillStyle = 'rgba(255,250,220,1)';
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 26, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Terrain: project the mesh once, sort triangles far-to-near, fill them.
  // Triangles store vertex indices (ia/ib/ic); the sea is part of the
  // mesh (triangles below the waterline are sea-blue), so the water
  // reaches the horizon and fog hides the terrain edge — no seam.
  function drawTerrain(ctx, W, H, cam) {
    var verts = mesh.verts;
    var camSpace = new Array(verts.length);
    for (var i = 0; i < verts.length; i++) camSpace[i] = toCam(cam, verts[i]);
    var tris = mesh.tris;
    var order = [];
    for (var t = 0; t < tris.length; t++) {
      var tr = tris[t];
      var a = camSpace[tr.ia], b = camSpace[tr.ib], c = camSpace[tr.ic];
      if (a.d < NEAR && b.d < NEAR && c.d < NEAR) continue; // wholly behind
      var dd = (a.d + b.d + c.d) / 3;
      // Polish F: when the quality scaler has pulled the draw distance
      // in, skip triangles beyond it. The sky at/below the horizon is
      // the same haze colour the fog would have given them, so no seam
      // appears. At full quality (3.7 km) nothing is skipped.
      if (drawDist < 3700 && dd > drawDist) continue;
      order.push({ tr: tr, d: dd });
    }
    order.sort(function (x, y) { return y.d - x.d; });
    for (var k = 0; k < order.length; k++) {
      var item = order[k];
      var f = fogF(item.d);
      // No skip for fully-fogged triangles: at f = 1 they are drawn in
      // pure haze colour, which fills the far field exactly and matches
      // the sky at the horizon — skipping them left holes that read as
      // a jagged white band on the horizon.
      fillCamPoly(ctx, W, H, cam,
        [camSpace[item.tr.ia], camSpace[item.tr.ib], camSpace[item.tr.ic]],
        rgb(fogged(item.tr.col, f), 1));
    }
  }

  // Runway: dark asphalt strip with white dashes, threshold bars and
  // edge lines, lying on the flattened airfield (44 m wide, 900 m long).
  function drawRunway(ctx, W, H, cam) {
    var r = Terrain.RWY, y = Terrain.RWY_Y + 0.25;
    var corners = [
      Vec.v(r.x0, y, r.z0), Vec.v(r.x1, y, r.z0),
      Vec.v(r.x1, y, r.z1), Vec.v(r.x0, y, r.z1),
    ];
    var d = Vec.len(Vec.sub(Vec.v(0, y, 0), cam.pos));
    fillPoly(ctx, W, H, cam, corners, rgb(fogged([46, 50, 56], fogF(d)), 1));
    // Markings fade out close to the camera: a dash passing right under
    // the chase camera (5.5 m up) projects gigantic and reads as a white
    // block in the middle of the frame. Below 30 m a marking is not
    // drawn at all; it fades in linearly to full strength by 80 m.
    // (The dashed centreline ahead of the aeroplane is unaffected.)
    function markFade(p) {
      var md = Vec.len(Vec.sub(p, cam.pos));
      if (md < 30) return 0;
      if (md > 80) return 1;
      return (md - 30) / 50;
    }
    // Centreline dashes (white, 0.5 m wide), every 40 m with a 24 m dash.
    for (var z = r.z0 + 30; z < r.z1 - 20; z += 40) {
      var mc = Vec.v(0, y + 0.05, z + 12);
      var ma = markFade(mc);
      if (ma <= 0.02) continue;
      var d1 = Camera.project(cam, Vec.v(-0.25, y + 0.05, z), W, H);
      var d2 = Camera.project(cam, Vec.v(0.25, y + 0.05, z + 24), W, H);
      if (!d1 || !d2) continue;
      ctx.fillStyle = rgb(fogged([235, 235, 235], fogF(d)), 0.95 * ma);
      ctx.fillRect(Math.min(d1.x, d2.x), Math.min(d1.y, d2.y), Math.abs(d2.x - d1.x) + 1, Math.abs(d2.y - d1.y) + 1);
    }
    // Threshold bars at both ends (same close-range fade).
    [-430, 420].forEach(function (zc) {
      var ba = markFade(Vec.v(0, y + 0.05, zc + 4));
      if (ba <= 0.02) return;
      for (var k = -3; k <= 3; k++) {
        var b1 = Camera.project(cam, Vec.v(k * 6 - 1.4, y + 0.05, zc), W, H);
        var b2 = Camera.project(cam, Vec.v(k * 6 + 1.4, y + 0.05, zc + 8), W, H);
        if (!b1 || !b2) continue;
        ctx.fillStyle = rgb(fogged([235, 235, 235], fogF(d)), 0.95 * ba);
        ctx.fillRect(Math.min(b1.x, b2.x), Math.min(b1.y, b2.y), Math.abs(b2.x - b1.x) + 1, Math.abs(b2.y - b1.y) + 1);
      }
    });
  }

  // PAPI (Precision Approach Path Indicator): two lights beside the
  // runway near the aiming point (z = -100). Both white = too high,
  // one white + one red = on the 3-degree glidepath, both red = too
  // low. The colour follows the aeroplane's actual glide angle to the
  // aiming point; far away or past it, both show white.
  function drawPAPI(ctx, W, H, cam, plane) {
    var aimZ = -100, aimY = Terrain.RWY_Y;
    var dx = plane.pos.x, dy = plane.pos.y - aimY, dz = plane.pos.z - aimZ;
    var horiz = Math.sqrt(dx * dx + dz * dz);
    var ang = (horiz > 10 && dz > 0) ? Math.atan2(dy, horiz) * 180 / Math.PI : 99;
    // [outer (farther from runway), inner]: white = too high.
    var cols;
    if (ang > 3.5) cols = [[255, 255, 240], [255, 255, 240]];
    else if (ang > 2.5) cols = [[255, 255, 240], [255, 60, 40]];
    else cols = [[255, 60, 40], [255, 60, 40]];
    for (var k = 0; k < 2; k++) {
      var lx = 30, lz = aimZ - 18 + k * 18;
      var lp = Camera.project(cam, Vec.v(lx, aimY + 1, lz), W, H);
      if (!lp) continue;
      var dd = Vec.len(Vec.sub(Vec.v(lx, aimY + 1, lz), cam.pos));
      if (dd > 2500) continue;
      var r = Math.max(4, 7 * cam.focal / Math.max(dd, 60) / 10);
      ctx.beginPath();
      ctx.arc(lp.x, lp.y, r + 4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(' + cols[k][0] + ',' + cols[k][1] + ',' + cols[k][2] + ',0.25)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lp.x, lp.y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgb(' + cols[k][0] + ',' + cols[k][1] + ',' + cols[k][2] + ')';
      ctx.fill();
    }
  }

  // The tower and two hangars, west of the runway (left of the frame on
  // takeoff, clear of the camera path and of the altitude tape).
  function drawBuildings(ctx, W, H, cam) {
    // Tower: body + glass cab + antenna, at (-70, 150).
    drawBox(ctx, W, H, cam, { x: -70, y: Terrain.RWY_Y, z: 150 }, { x: 9, y: 26, z: 9 }, [200, 198, 188], [168, 164, 152]);
    drawBox(ctx, W, H, cam, { x: -70, y: Terrain.RWY_Y + 26, z: 150 }, { x: 12, y: 5, z: 12 }, [90, 140, 180], [70, 115, 155]);
    var tip = Camera.project(cam, Vec.v(-70, Terrain.RWY_Y + 40, 150), W, H);
    var base = Camera.project(cam, Vec.v(-70, Terrain.RWY_Y + 31, 150), W, H);
    if (tip && base) {
      ctx.strokeStyle = 'rgba(60,60,60,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
    }
    // Hangar 1 (-115, 300) and hangar 2 (-115, -60): wide low boxes with
    // a slightly darker roof slab.
    drawBox(ctx, W, H, cam, { x: -115, y: Terrain.RWY_Y, z: 300 }, { x: 34, y: 11, z: 26 }, [186, 180, 168], [150, 144, 132]);
    drawBox(ctx, W, H, cam, { x: -115, y: Terrain.RWY_Y + 11, z: 300 }, { x: 36, y: 2.5, z: 28 }, [120, 60, 55], [100, 50, 46]);
    drawBox(ctx, W, H, cam, { x: -115, y: Terrain.RWY_Y, z: -60 }, { x: 34, y: 11, z: 26 }, [186, 180, 168], [150, 144, 132]);
    drawBox(ctx, W, H, cam, { x: -115, y: Terrain.RWY_Y + 11, z: -60 }, { x: 36, y: 2.5, z: 28 }, [120, 60, 55], [100, 50, 46]);
  }

  // Draw an axis-aligned box given its base centre, size and two colours
  // (top faces brighter). Only faces pointing at the camera are drawn.
  function drawBox(ctx, W, H, cam, c, s, colTop, colSide) {
    var hx = s.x / 2, hy = s.y, hz = s.z / 2;
    var corners = [
      Vec.v(c.x - hx, c.y, c.z - hz), Vec.v(c.x + hx, c.y, c.z - hz),
      Vec.v(c.x + hx, c.y, c.z + hz), Vec.v(c.x - hx, c.y, c.z + hz),
      Vec.v(c.x - hx, c.y + hy, c.z - hz), Vec.v(c.x + hx, c.y + hy, c.z - hz),
      Vec.v(c.x + hx, c.y + hy, c.z + hz), Vec.v(c.x - hx, c.y + hy, c.z + hz),
    ];
    var sp = corners.map(function (p) { return toCam(cam, p); });
    var d = 0;
    for (var i = 0; i < 8; i++) d += sp[i].d;
    d /= 8;
    var f = fogF(d);
    if (f >= 0.99) return;
    // Faces: [indices, normal]. Draw the ones facing the camera.
    var faces = [
      { idx: [4, 5, 6, 7], n: Vec.v(0, 1, 0), col: colTop },
      { idx: [0, 1, 5, 4], n: Vec.v(0, 0, -1), col: colSide },
      { idx: [1, 2, 6, 5], n: Vec.v(1, 0, 0), col: colSide },
      { idx: [2, 3, 7, 6], n: Vec.v(0, 0, 1), col: colSide },
      { idx: [3, 0, 4, 7], n: Vec.v(-1, 0, 0), col: colSide },
    ];
    var view = Vec.sub({ x: c.x, y: c.y + hy / 2, z: c.z }, cam.pos);
    for (var k = 0; k < faces.length; k++) {
      var face = faces[k];
      if (Vec.dot(face.n, view) >= 0) continue; // facing away
      fillCamPoly(ctx, W, H, cam,
        [sp[face.idx[0]], sp[face.idx[1]], sp[face.idx[2]], sp[face.idx[3]]],
        rgb(fogged(face.col, f), 1));
    }
  }

  // Rings: the ACTIVE ring (mission.next) is a thick gold band with a
  // transparent gold disc and a wide beacon column — it must read as a
  // solid ring in the world, not a HUD marker. The ring after it is a
  // thinner cyan band; later rings are not drawn at all. From a chase
  // camera a far ring reads as a thin stray ellipse at the screen edge
  // (the shot-1/2 complaint), and the pilot only ever needs the active
  // ring and the one after it — the HUD diamond already points the way.
  // The next ring is a planning cue, not the target: it fades out hard
  // past ~2.2 km, where it would shrink to a thin edge ellipse instead
  // of reading as a ring.
  function drawRings(ctx, W, H, cam, mission, time) {
    if (!mission) return;
    for (var i = 0; i < mission.rings.length; i++) {
      var ring = mission.rings[i];
      if (ring.passed) continue;
      var isActive = i === mission.next;
      var isNext = i === mission.next + 1;
      if (!isActive && !isNext) continue;
      var d = Vec.len(Vec.sub(ring.pos, cam.pos));
      var fade = 1 - Vec.sstep(1500, 3500, d);
      if (isNext) fade *= 1 - Vec.sstep(1000, 2200, d);
      if (fade <= 0.03) continue;
      // Ring basis: u horizontal, v in the ring plane.
      var n = ring.normal;
      var u = Vec.norm(Vec.cross(n, Vec.v(0, 1, 0)));
      var v = Vec.cross(n, u);
      var discPts = [];
      for (var s = 0; s < 28; s++) {
        var a = (s / 28) * Math.PI * 2;
        discPts.push({
          x: ring.pos.x + (u.x * Math.cos(a) + v.x * Math.sin(a)) * ring.r,
          y: ring.pos.y + (u.y * Math.cos(a) + v.y * Math.sin(a)) * ring.r,
          z: ring.pos.z + (u.z * Math.cos(a) + v.z * Math.sin(a)) * ring.r,
        });
      }
      // Band width in world metres, converted to screen pixels, so the
      // active band stays ~8-9 m wide at any distance.
      var bandM = isActive ? 8.5 : (isNext ? 4 : 3);
      var bandPx = bandM * cam.focal / Math.max(d, 60);
      // Polish A: a missed ring flashes red briefly (blink), so a miss
      // reads instantly in the world, not just in the HUD message.
      var flashing = mission.missFlash && mission.missFlash.ring === ring
        && time < mission.missFlash.until;
      var col = flashing ? [255, 70, 50]
        : (isActive ? [245, 179, 1] : (isNext ? [25, 211, 230] : [245, 179, 1]));
      // Transparent disc inside the ring.
      var discA = (isActive ? 0.10 : (isNext ? 0.08 : 0.05)) * fade;
      fillPoly(ctx, W, H, cam, discPts,
        'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + discA.toFixed(3) + ')');
      // Thick band outline, drawn segment by segment so a segment that
      // passes behind the camera is skipped instead of hiding the ring.
      // The active ring shimmers gently (a slight pulse, not a strobe).
      // A missed ring blinks red on top of that.
      var pulse = isActive ? (0.92 + 0.08 * Math.sin(time * 2.2)) : 1;
      if (flashing) pulse *= 0.55 + 0.45 * Math.sin(time * 22);
      ctx.strokeStyle = 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + (0.95 * fade * pulse).toFixed(3) + ')';
      ctx.lineWidth = Math.max(2, bandPx);
      ctx.beginPath();
      for (var k = 0; k < 28; k++) {
        var p1 = Camera.project(cam, discPts[k], W, H);
        var p2 = Camera.project(cam, discPts[(k + 1) % 28], W, H);
        if (!p1 || !p2) continue;
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
      }
      ctx.stroke();
      // Beacon column: a wide billboard quad (always facing the camera)
      // rising from the ring into the sky, so the ring is visible from
      // far away. Active ring: 28 m wide, 2.5 km tall, alpha 0.13.
      // Next ring: 14 m wide, 1.5 km tall, alpha 0.08. Later: none.
      if (isActive || isNext) {
        var colW = isActive ? 28 : 14;
        var colH = isActive ? 2500 : 1500;
        var colA = (isActive ? 0.13 : 0.08) * fade;
        var rt = cam.right;
        var hw = colW / 2;
        fillPoly(ctx, W, H, cam, [
          { x: ring.pos.x - rt.x * hw, y: ring.pos.y, z: ring.pos.z - rt.z * hw },
          { x: ring.pos.x + rt.x * hw, y: ring.pos.y, z: ring.pos.z + rt.z * hw },
          { x: ring.pos.x + rt.x * hw, y: ring.pos.y + colH, z: ring.pos.z + rt.z * hw },
          { x: ring.pos.x - rt.x * hw, y: ring.pos.y + colH, z: ring.pos.z - rt.z * hw },
        ], 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + colA.toFixed(3) + ')');
      }
    }
    // Polish A: the ring just passed flashes gold — it expands and
    // fades over ~0.4 s, so a hit reads as a burst in the world.
    if (mission.ringFlash && time < mission.ringFlash.until) {
      var rf = mission.ringFlash;
      var prog = 1 - (rf.until - time) / 0.4;
      var rn = rf.ring.normal;
      var ru = Vec.norm(Vec.cross(rn, Vec.v(0, 1, 0)));
      var rv = Vec.cross(rn, ru);
      var rr = rf.ring.r * (1 + prog * 0.5);
      var rd = Vec.len(Vec.sub(rf.ring.pos, cam.pos));
      var rfade = 1 - Vec.sstep(1500, 3500, rd);
      ctx.strokeStyle = 'rgba(245,179,1,' + ((1 - prog) * 0.9 * rfade).toFixed(3) + ')';
      ctx.lineWidth = Math.max(2, 8.5 * cam.focal / Math.max(rd, 60) * (1 + prog * 0.3));
      ctx.beginPath();
      for (var k = 0; k < 28; k++) {
        var a1 = (k / 28) * Math.PI * 2, a2 = ((k + 1) % 28 / 28) * Math.PI * 2;
        var p1 = Camera.project(cam, {
          x: rf.ring.pos.x + (ru.x * Math.cos(a1) + rv.x * Math.sin(a1)) * rr,
          y: rf.ring.pos.y + (ru.y * Math.cos(a1) + rv.y * Math.sin(a1)) * rr,
          z: rf.ring.pos.z + (ru.z * Math.cos(a1) + rv.z * Math.sin(a1)) * rr,
        }, W, H);
        var p2 = Camera.project(cam, {
          x: rf.ring.pos.x + (ru.x * Math.cos(a2) + rv.x * Math.sin(a2)) * rr,
          y: rf.ring.pos.y + (ru.y * Math.cos(a2) + rv.y * Math.sin(a2)) * rr,
          z: rf.ring.pos.z + (ru.z * Math.cos(a2) + rv.z * Math.sin(a2)) * rr,
        }, W, H);
        if (!p1 || !p2) continue;
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
      }
      ctx.stroke();
    }
  }

  // Dark ellipse on the ground below the plane, shrinking and fading
  // as the plane climbs.
  function drawShadow(ctx, W, H, cam, plane) {
    var gy = Terrain.heightAt(plane.pos.x, plane.pos.z);
    var alt = plane.pos.y - gy;
    if (alt > 900 || alt < 0) return;
    var a = 0.18 * (1 - alt / 700);
    if (a <= 0.01) return;
    var pts = [];
    for (var i = 0; i < 20; i++) {
      var t = (i / 20) * Math.PI * 2;
      pts.push(Vec.v(
        plane.pos.x + Math.cos(t) * 5,
        gy + 0.4,
        plane.pos.z + Math.sin(t) * 5
      ));
    }
    fillPoly(ctx, W, H, cam, pts, 'rgba(20,24,20,' + a.toFixed(3) + ')');
  }

  // The aeroplane: white + red, built from polygons in plane-local
  // space (x = right, y = up, z = forward). Wingspan 9.6 m, length
  // 8.6 m, red nose, blue canopy, red wingtips and fin. Wings have
  // dihedral (tips raised) and a wide chord. Propeller is a faint blur
  // with two blades, low alpha so it never turns into a grey blob.
  function drawPlane(ctx, W, H, cam, plane, time) {
    var B = planeBasis(plane);
    function P(lx, ly, lz) { return toWorld(plane, B, lx, ly, lz); }
    function poly(points, col, alpha) {
      fillPoly(ctx, W, H, cam, points,
        'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + alpha + ')');
    }
    var WHITE = [242, 240, 232], RED = [210, 60, 46], DARK = [40, 44, 52];
    var CANOPY = [42, 90, 138];
    // Fuselage: tapered hexagonal body, nose to tail.
    // Sections along z: [z, half-width, top, bottom].
    var secs = [
      [4.3, 0.10, 0.10, -0.10], [3.4, 0.42, 0.42, -0.38],
      [1.2, 0.62, 0.55, -0.50], [-1.2, 0.58, 0.52, -0.48],
      [-3.4, 0.34, 0.34, -0.30], [-4.3, 0.10, 0.10, -0.10],
    ];
    for (var s = 0; s < secs.length - 1; s++) {
      var a = secs[s], b = secs[s + 1];
      var nose = s === 0;
      var col = nose ? RED : WHITE;
      // Top face.
      poly([P(-a[1], a[2], a[0]), P(a[1], a[2], a[0]), P(b[1], b[2], b[0]), P(-b[1], b[2], b[0])], col, 1);
      // Right face.
      poly([P(a[1], a[2], a[0]), P(a[1], a[3], a[0]), P(b[1], b[3], b[0]), P(b[1], b[2], b[0])], nose ? [190, 50, 38] : [222, 220, 210], 1);
      // Left face.
      poly([P(-a[1], a[3], a[0]), P(-a[1], a[2], a[0]), P(-b[1], b[2], b[0]), P(-b[1], b[3], b[0])], nose ? [190, 50, 38] : [222, 220, 210], 1);
      // Bottom face.
      poly([P(-a[1], a[3], a[0]), P(b[1], b[3], b[0]), P(a[1], a[3], a[0]), P(-b[1], b[3], b[0])], [200, 198, 188], 1);
    }
    // Canopy: dark blue bubble on top, ahead of the wing.
    poly([P(-0.34, 0.55, 2.0), P(0.34, 0.55, 2.0), P(0.30, 0.95, 0.6), P(-0.30, 0.95, 0.6)], CANOPY, 1);
    poly([P(-0.34, 0.55, 2.0), P(-0.30, 0.95, 0.6), P(-0.26, 0.92, -0.2), P(-0.30, 0.52, -0.2)], [34, 72, 110], 1);
    poly([P(0.34, 0.55, 2.0), P(0.30, 0.52, -0.2), P(0.26, 0.92, -0.2), P(0.30, 0.95, 0.6)], [34, 72, 110], 1);
    // Main wing: wide chord (2.1 m), dihedral — tips raised 0.55 m.
    // Left half (white with a red tip), right half mirrored.
    var wingZ0 = 1.6, wingZ1 = -0.5; // leading / trailing edge (z)
    function wingHalf(sign) {
      var root = 0.55, tip = 4.8, tipY = 0.55;
      var x0 = sign * root, x1 = sign * tip;
      var redAt = sign * 3.6; // red starts 3.6 m out
      // White inner panel.
      poly([
        P(x0, 0.05, wingZ0), P(redAt, 0.05 + (tipY * (Math.abs(redAt) - root) / (tip - root)), wingZ0),
        P(redAt, 0.05 + (tipY * (Math.abs(redAt) - root) / (tip - root)), wingZ1),
        P(x0, 0.05, wingZ1),
      ], WHITE, 1);
      // Red tip panel.
      poly([
        P(redAt, 0.05 + (tipY * (Math.abs(redAt) - root) / (tip - root)), wingZ0),
        P(x1, tipY, wingZ0),
        P(x1, tipY, wingZ1),
        P(redAt, 0.05 + (tipY * (Math.abs(redAt) - root) / (tip - root)), wingZ1),
      ], RED, 1);
    }
    wingHalf(-1);
    wingHalf(1);
    // Tailplane: small, with dihedral, at the tail.
    poly([P(-1.6, 0.18, -3.6), P(1.6, 0.18, -3.6), P(1.6, 0.18, -4.2), P(-1.6, 0.18, -4.2)], WHITE, 1);
    // Vertical fin: red, swept back.
    poly([P(0, 0.30, -3.3), P(0, 1.55, -4.15), P(0, 1.55, -4.3), P(0, 0.30, -4.3)], RED, 1);
    // Propeller: faint blur disc (very low alpha) + two spinning blades.
    var propZ = 4.45;
    var hub = P(0, 0, propZ);
    var hubS = Camera.project(cam, hub, W, H);
    if (hubS) {
      var discR = 1.7 * cam.focal / Math.max(hubS.d, 1);
      ctx.beginPath();
      ctx.arc(hubS.x, hubS.y, Math.max(2, discR), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(200,200,200,0.06)';
      ctx.fill();
      // Two blades, spinning with the accumulated prop angle (polish B:
      // the angle winds down to a stop when the fuel runs out).
      var ang = plane.propAngle !== undefined ? plane.propAngle : time * 26;
      for (var b = 0; b < 2; b++) {
        var a0 = ang + b * Math.PI;
        var tipLocal = Vec.v(Math.cos(a0) * 1.65, Math.sin(a0) * 1.65, 0);
        var tipW = toWorld(plane, B, tipLocal.x, tipLocal.y, propZ);
        var rootW = toWorld(plane, B, -tipLocal.x * 0.12, -tipLocal.y * 0.12, propZ);
        var tS = Camera.project(cam, tipW, W, H);
        var rS = Camera.project(cam, rootW, W, H);
        if (!tS || !rS) continue;
        ctx.strokeStyle = 'rgba(52,52,52,0.55)';
        ctx.lineWidth = Math.max(2, 5 * cam.focal / Math.max(hubS.d, 1) / 40);
        ctx.beginPath();
        ctx.moveTo(rS.x, rS.y);
        ctx.lineTo(tS.x, tS.y);
        ctx.stroke();
      }
      // Spinner cap.
      ctx.beginPath();
      ctx.arc(hubS.x, hubS.y, Math.max(2, 0.22 * cam.focal / Math.max(hubS.d, 1)), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(210,60,46,0.95)';
      ctx.fill();
    }
    // Landing gear: two wheels under the wings (visible on the ground).
    if (plane.onGround || plane.pos.y < Terrain.heightAt(plane.pos.x, plane.pos.z) + 12) {
      poly([P(-1.4, -0.55, 1.4), P(-1.1, -0.55, 1.4), P(-1.1, -1.05, 1.4), P(-1.4, -1.05, 1.4)], DARK, 1);
      poly([P(1.1, -0.55, 1.4), P(1.4, -0.55, 1.4), P(1.4, -1.05, 1.4), P(1.1, -1.05, 1.4)], DARK, 1);
    }
  }

  return { draw: draw, autoQuality: autoQuality, drawDist: function () { return drawDist; }, planeBasis: planeBasis };
})();
