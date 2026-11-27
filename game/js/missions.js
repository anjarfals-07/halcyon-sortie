// missions.js — the three sorties. Rings are laid out in a loop around
// the island, the first one north of the airfield, each ring facing the
// next one (the last faces the runway). You pass a ring by crossing its
// plane inside its radius (with a small generosity factor); crossing
// outside it is a miss and the ring stays active.
// Scoring: 100 per ring + accuracy bonus, fuel left, time, a smooth
// landing, minus damage. Rating S/A/B/C. Crash = "SORTIE LOST".
// Written fresh for Halcyon Sortie from the design document.
var Missions = (function () {
  var LIST = [
    {
      id: 0, name: 'First Light', fuel: 1.0, par: 150, radius: 62,
      blurb: 'Eight rings over the island, full tanks. Learn the sky.',
      rings: [
        [0, 200, -1700], [1250, 300, -1250], [1750, 320, 0],
        [1250, 260, 1250], [0, 200, 1750], [-1250, 280, 1250],
        [-1750, 300, 0], [-900, 240, -1300],
      ],
    },
    {
      id: 1, name: 'Fuel Dash', fuel: 0.5, par: 165, radius: 55,
      blurb: 'Ten rings, half a tank. Fly clean or glide home.',
      rings: [
        [0, 200, -1700], [900, 280, -1500], [1600, 320, -800],
        [1850, 340, 0], [1500, 300, 900], [800, 260, 1500],
        [0, 220, 1800], [-900, 280, 1400], [-1600, 320, 600],
        [-1400, 280, -800],
      ],
    },
    {
      id: 2, name: 'Ridge Runner', fuel: 0.8, par: 175, radius: 48,
      blurb: 'Low rings through the north-west mountains. Mind the rock.',
      rings: [
        [-600, 430, -900], [-1100, 490, -1200], [-1500, 550, -1500],
        [-1900, 590, -1300], [-2100, 570, -800], [-1800, 530, -400],
        [-1400, 470, -700], [-1000, 430, -1000], [-700, 390, -1300],
      ],
    },
  ];

  // Build runtime rings: position, a normal pointing along the course
  // (toward the next ring; the last one points at the runway), and state.
  function buildRings(mission) {
    var pts = mission.rings;
    var rings = [];
    for (var i = 0; i < pts.length; i++) {
      var a = pts[i];
      var nxt = i + 1 < pts.length ? pts[i + 1] : [0, 60, 0]; // runway
      // Normal faces the next ring, flattened to horizontal.
      var n = Vec.norm(Vec.v(nxt[0] - a[0], 0, nxt[2] - a[2]));
      rings.push({
        pos: Vec.v(a[0], a[1], a[2]),
        normal: n,
        r: mission.radius,
        passed: false,
        index: i,
      });
    }
    return rings;
  }

  // Fresh mission state.
  function start(id) {
    var m = LIST[id] || LIST[0];
    return {
      def: m,
      rings: buildRings(m),
      next: 0,
      passed: 0,
      startTime: 0,
      done: false,
      score: 0,
      rating: '-',
      lastHit: null,   // {ring, accuracy} for the HUD message
      lastMiss: false,
      prevPos: null,
      prevDist: null,
    };
  }

  // Signed distance from the plane to the next ring's plane, along the
  // ring normal. Negative = still approaching, positive = past it.
  function signedDist(state, plane) {
    var ring = state.rings[state.next];
    if (!ring) return 0;
    return Vec.dot(Vec.sub(plane.pos, ring.pos), ring.normal);
  }

  // Check the segment from the previous position to the current one
  // against the next ring. A crossing from negative to positive means
  // the plane just pierced the ring's plane; the lateral distance from
  // the ring axis decides hit (< radius x 1.15) or miss.
  // Returns 'hit' | 'miss' | null.
  function checkPass(state, plane) {
    if (state.done || state.next >= state.rings.length) return null;
    var ring = state.rings[state.next];
    var dNow = signedDist(state, plane);
    // First frame after a ring change: record the value, don't judge.
    if (state.prevDist === null || state.prevPos === null) {
      state.prevDist = dNow;
      state.prevPos = { x: plane.pos.x, y: plane.pos.y, z: plane.pos.z };
      return null;
    }
    var result = null;
    if (state.prevDist < 0 && dNow >= 0) {
      var t = state.prevDist / (state.prevDist - dNow);
      var cross = {
        x: state.prevPos.x + (plane.pos.x - state.prevPos.x) * t,
        y: state.prevPos.y + (plane.pos.y - state.prevPos.y) * t,
        z: state.prevPos.z + (plane.pos.z - state.prevPos.z) * t,
      };
      var lateral = Vec.len(Vec.sub(cross, ring.pos));
      if (lateral < ring.r * 1.15) {
        var accuracy = 1 - Math.min(1, lateral / (ring.r * 1.15));
        ring.passed = true;
        state.passed++;
        state.next++;
        // Accuracy bonus: up to 50 for a dead-centre pass.
        state.bonus = (state.bonus || 0) + Math.round(accuracy * 50);
        state.lastHit = { ring: ring, accuracy: accuracy };
        state.lastMiss = false;
        if (state.next >= state.rings.length) state.done = true;
        result = 'hit';
      } else {
        state.lastMiss = true;
        state.lastHit = null;
        result = 'miss';
      }
      // Reset so the next ring (or a retry) starts from a clean value.
      state.prevDist = null;
      state.prevPos = null;
      return result;
    }
    state.prevDist = dNow;
    state.prevPos = { x: plane.pos.x, y: plane.pos.y, z: plane.pos.z };
    return null;
  }

  // Final score once the wheels stop on the runway after the last ring.
  // Rings 100 each + up to 50 accuracy, time, fuel, smooth landing,
  // minus damage.
  function finishScore(state, plane, smoothLanding) {
    var ringPts = 0;
    for (var i = 0; i < state.rings.length; i++) {
      if (state.rings[i].passed) ringPts += 100;
    }
    // Accuracy bonus is already banked per hit in state.bonus.
    var timeBonus = Math.max(0, Math.round((state.def.par - plane.time) * 3));
    var fuelBonus = Math.round(plane.fuel * 200);
    var landBonus = smoothLanding ? 200 : 100;
    var dmgPenalty = Math.round(plane.damage * 300);
    var score = ringPts + (state.bonus || 0) + timeBonus + fuelBonus + landBonus - dmgPenalty;
    state.score = Math.max(0, score);
    state.rating = score >= 1500 ? 'S' : score >= 1200 ? 'A' : score >= 850 ? 'B' : 'C';
    state.breakdown = {
      rings: ringPts, accuracy: state.bonus || 0, time: timeBonus,
      fuel: fuelBonus, landing: landBonus, damage: -dmgPenalty,
    };
    return state;
  }

  return {
    LIST: LIST,
    start: start, checkPass: checkPass, finishScore: finishScore,
    signedDist: signedDist,
  };
})();
