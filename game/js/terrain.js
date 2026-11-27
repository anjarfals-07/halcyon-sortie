// terrain.js — procedural island: rolling hills, a mountain ridge in the
// north-west, a flat airfield with a north-south runway, and sea around.
// Written fresh for Halcyon Sortie from the design document. No library.
var Terrain = (function () {
  var SIZE = 3700;          // island radius (m); terrain edge ~3.7 km
  var SEA = 0;              // sea level (m)
  var RWY_Y = 4;            // airfield elevation (m)
  // Runway: 44 m wide, 900 m long, pointing north (along -z).
  var RWY = { x0: -22, x1: 22, z0: -450, z1: 450 };
  var GRID_N = 34;          // terrain grid cells per side (lower if slow)

  // Deterministic 2D hash -> [0,1). Stable across runs.
  function hash2(ix, iz) {
    var h = (ix * 374761393 + iz * 668265263) ^ 0x5bf03635;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = (h ^ (h >>> 16)) >>> 0;
    return h / 4294967295;
  }
  // Smooth value noise in [0,1].
  function vnoise(x, z) {
    var ix = Math.floor(x), iz = Math.floor(z);
    var fx = x - ix, fz = z - iz;
    var a = hash2(ix, iz), b = hash2(ix + 1, iz);
    var c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
    var u = fx * fx * (3 - 2 * fx), w = fz * fz * (3 - 2 * fz);
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
  }
  // Fractal noise: 3 octaves, result roughly in [0,1].
  function fbm(x, z) {
    return vnoise(x, z) * 0.55
      + vnoise(x * 2.13 + 7.7, z * 2.13 + 3.1) * 0.30
      + vnoise(x * 4.31 + 13.7, z * 4.31 + 9.4) * 0.15;
  }

  // Ground height (m) at world (x, z). Sea level is 0; below that is water.
  function heightAt(x, z) {
    var d = Math.sqrt(x * x + z * z);
    // Island falloff: full height inside 2400 m, sinking to sea by 3700 m.
    var fall = 1 - Vec.sstep(2400, SIZE, d);
    if (fall <= 0) return -25;
    // Rolling hills: gentle base plus noise, centred near 30 m.
    var h = 30 + (fbm(x * 0.00045, z * 0.00045) - 0.5) * 2 * 95;
    // Mountain ridge in the north-west: a broad bump with noisy peaks
    // that reach past the snow line (~540 m).
    var mdx = x + 1850, mdz = z + 1550;
    var md = Math.sqrt(mdx * mdx + mdz * mdz);
    var ridge = Math.max(0, 1 - md / 1350);
    h += ridge * ridge * (180 + fbm(x * 0.0011 + 4.2, z * 0.0011 + 8.8) * 520);
    h *= fall;
    // Flatten the airfield so the runway sits on level ground.
    var ax = (1 - Vec.sstep(120, 300, Math.abs(x)))
      * (1 - Vec.sstep(480, 700, Math.abs(z)));
    h = h * (1 - ax) + RWY_Y * ax;
    return h;
  }

  function isRunway(x, z) {
    return x >= RWY.x0 && x <= RWY.x1 && z >= RWY.z0 && z <= RWY.z1;
  }

  // Build the terrain mesh once: vertices + triangles with a flat colour
  // per triangle (height palette, slope shading, slight variation).
  function buildMesh() {
    var n = GRID_N;
    var span = SIZE * 2;
    var step = span / n;
    var verts = [];
    for (var j = 0; j <= n; j++) {
      for (var i = 0; i <= n; i++) {
        var x = -SIZE + i * step;
        var z = -SIZE + j * step;
        verts.push({ x: x, y: heightAt(x, z), z: z });
      }
    }
    function idx(i, j) { return j * (n + 1) + i; }
    var tris = [];
    for (var jj = 0; jj < n; jj++) {
      for (var ii = 0; ii < n; ii++) {
        var a = idx(ii, jj), b = idx(ii + 1, jj);
        var c = idx(ii, jj + 1), d = idx(ii + 1, jj + 1);
        tris.push(paintTri(verts, a, b, d, ii, jj));
        tris.push(paintTri(verts, a, d, c, ii, jj));
      }
    }
    return { verts: verts, tris: tris, n: n };
  }

  // Colour one triangle from its average height and slope, with a touch
  // of hash variation so the low-poly facets read individually.
  // Palette (design doc): sea below 0, sand <9 m, grass <270, rock
  // <540, snow above. The mesh itself is the sea: triangles below the
  // waterline are drawn sea-blue, so the water reaches the horizon.
  // Polish: the sea shades from greenish shallow water near the shore
  // to dark blue in the open sea, with a gentle sun-side brightening
  // (the sun sits west-ish); grass varies between dark forest green
  // and light meadow green by low-frequency noise, so the land is not
  // one flat green.
  var SUN_HX = -0.596, SUN_HZ = -0.803; // sun azimuth, horizontal
  function paintTri(verts, ia, ib, ic, ii, jj) {
    var p = verts[ia], q = verts[ib], r = verts[ic];
    var h = (p.y + q.y + r.y) / 3;
    var cx = (p.x + q.x + r.x) / 3, cz = (p.z + q.z + r.z) / 3;
    var col;
    if (h < 0) {
      // Sea: shallow greenish-blue at the shore -> dark blue offshore.
      var t = Math.max(0, Math.min(1, -h / 25));
      col = [
        64 + (32 - 64) * t,
        140 + (86 - 140) * t,
        138 + (148 - 138) * t,
      ];
      // Sun side of the island catches more light.
      var cl = Math.sqrt(cx * cx + cz * cz);
      if (cl > 1) {
        var sunSide = Math.max(0, (cx / cl) * SUN_HX + (cz / cl) * SUN_HZ);
        var sb = 1 + 0.15 * sunSide;
        col = [col[0] * sb, col[1] * sb, col[2] * sb];
      }
    }
    else if (h < 9) col = [216, 196, 138];      // sand near the shore
    else if (h < 270) {
      // Grass: forest (dark) vs meadow (light) by low-frequency noise,
      // patches ~700 m across. Single-octave noise, so the mask varies
      // smoothly: with the 3-octave fbm, the high octave flipped single
      // triangles and left isolated dark wedges on the cover shot. The
      // contrast is kept gentle and the transition wide for the same
      // reason — a single triangle must never read as a dark scar.
      var n = vnoise(cx * 0.0014, cz * 0.0014);
      var s = Math.max(0, Math.min(1, (n - 0.42) / 0.16));
      col = [
        84 + (116 - 84) * s,
        142 + (170 - 142) * s,
        74 + (94 - 74) * s,
      ];
    }
    else if (h < 540) col = [138, 127, 116];    // rock
    else col = [232, 232, 232];                 // snow on the peaks
    // Slope shading: flat ground is brighter, steep faces darker.
    var e1 = Vec.sub(q, p), e2 = Vec.sub(r, p);
    var nrm = Vec.norm(Vec.cross(e1, e2));
    var bright = 0.82 + 0.18 * Math.abs(nrm.y);
    // Per-triangle variation from the grid position.
    var vary = 0.94 + 0.12 * hash2(ii * 3 + 1, jj * 5 + 2);
    var f = bright * vary;
    return {
      ia: ia, ib: ib, ic: ic,
      col: [col[0] * f, col[1] * f, col[2] * f],
      h: h,
    };
  }

  return {
    SIZE: SIZE, SEA: SEA, RWY_Y: RWY_Y, RWY: RWY, GRID_N: GRID_N,
    heightAt: heightAt, isRunway: isRunway, buildMesh: buildMesh,
  };
})();
