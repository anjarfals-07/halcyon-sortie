// shots.js — screenshot presets (?shot=1..4, viewport 1280x720).
// Each preset freezes a composed scene: the plane, its attitude and
// gauges, and the next ring placed for the photograph. The ring ahead
// is the mission's next ring, moved to a good photo spot and turned to
// face the aeroplane. Physics does not run in shot mode; the propeller
// still spins with time. Written fresh for Halcyon Sortie.
var Shots = (function () {
  function param(name) {
    var m = (window.location.search || '').match(new RegExp('[?&]' + name + '=([^&]+)'));
    return m ? m[1] : null;
  }

  function shotNumber() {
    var s = param('shot');
    if (!s) return 0;
    var n = parseInt(s, 10);
    return n >= 1 && n <= 4 ? n : 0;
  }

  // Build a mission state and move its next ring to `ringPos`, facing
  // the aeroplane, so the ring reads clearly in the photograph.
  // The photo ring is drawn a little larger (72 m) than the gameplay
  // radius so it reads ~80 px across at 500 m; physics does not run
  // in shot mode, so this is visual only.
  function rigRing(mission, ringPos, planePos) {
    var ring = mission.rings[mission.next];
    ring.pos = Vec.v(ringPos[0], ringPos[1], ringPos[2]);
    ring.r = 72;
    var toPlane = Vec.v(planePos.x - ringPos[0], 0, planePos.z - ringPos[2]);
    ring.normal = Vec.norm(toPlane);
    return ring;
  }

  // Returns { plane, mission, yaw } or null when no ?shot is given.
  // `yaw` is an extra camera orbit from &yaw= (e.g. 0.4).
  function preset(n) {
    if (!n) return null;
    var mission = Missions.start(0);
    var plane = Flight.create(mission.def);
    var yaw = parseFloat(param('yaw') || '0') || 0;
    if (n === 1) {
      // Cover: on final approach, runway below, ring ahead, tower and
      // hangars in view, full HUD. Mid-sortie state: 48 s in, fuel 82%.
      mission.next = 0;
      mission.passed = 0;
      mission.score = 0;
      plane.time = 48;
      plane.pos = Vec.v(0, 95, 750);
      plane.heading = 0;
      plane.pitch = -0.04;
      plane.roll = 0;
      plane.speed = 38;
      plane.throttle = 0.45;
      plane.fuel = 0.82;
      plane.damage = 0;
      plane.onGround = false;
      rigRing(mission, [0, 135, 200], plane.pos);
    } else if (n === 2) {
      // Mountains, banked gently left, ring ahead, fuel and damage used.
      // Two rings down: score 215, 1:18 in, damage 12%, fuel 70%.
      // Time sits between shot 1 (0:48) and shot 3 (1:36): one run.
      // Bank capped at ~16 deg and the nose a touch down, so the
      // low-poly terrain and ridge read instead of washing out in fog.
      mission.next = 2;
      mission.passed = 2;
      mission.score = 215;
      mission.rings[0].passed = true;
      mission.rings[1].passed = true;
      plane.time = 78;
      plane.pos = Vec.v(-1600, 470, -1300);
      plane.heading = 2.36; // south-east
      plane.pitch = -0.03;
      plane.roll = -0.28;
      plane.speed = 55;
      plane.throttle = 0.6;
      plane.fuel = 0.70;
      plane.damage = 0.12;
      plane.onGround = false;
      rigRing(mission, [-1250, 450, -950], plane.pos);
    } else if (n === 3) {
      // Low over the sea, ring ahead, island coastline in the distance.
      // Three rings down: score 330, 1:36 in, fuel 68%, damage 12%.
      // A gentle bank (~14 deg) toward the ring, so the frame reads as
      // a turn over the sea instead of a level cruise; the horizon
      // tilts a touch and the coast + snow mountains stay readable.
      mission.next = 3;
      mission.passed = 3;
      mission.score = 330;
      mission.rings[0].passed = true;
      mission.rings[1].passed = true;
      mission.rings[2].passed = true;
      plane.time = 96;
      plane.pos = Vec.v(4300, 45, 600);
      plane.heading = Math.PI * 1.5; // west, toward the island
      plane.pitch = 0.01;
      plane.roll = 0.25;
      plane.speed = 60;
      plane.throttle = 0.7;
      plane.fuel = 0.68;
      plane.damage = 0.12;
      plane.onGround = false;
      rigRing(mission, [3800, 50, 600], plane.pos);
    } else {
      // Touchdown: all eight rings done, wheels on the runway, dust at
      // the wheels and a graded landing on screen. Final approach speed
      // (~47 kt) sits right on the 45 kt speed bug, and the PAPI lights
      // show beside the runway ahead. Time 5:12 is the largest of the
      // four shots: one run, rings and time rising throughout.
      for (var i = 0; i < mission.rings.length; i++) mission.rings[i].passed = true;
      mission.next = 8;
      mission.passed = 8;
      mission.done = true;
      mission.score = 1140;
      plane.time = 312;
      plane.pos = Vec.v(0, Terrain.RWY_Y + 1.1, 250);
      plane.heading = 0;
      plane.pitch = 0.03;
      plane.roll = 0;
      plane.speed = 24;
      plane.throttle = 0.25;
      plane.fuel = 0.30;
      plane.damage = 0.12;
      plane.vspeed = -2.5; // sink 2.5 m/s -> SMOOTH
      plane.onGround = true;
      // No rigRing: every ring is passed, nothing flies ahead.
      return { plane: plane, mission: mission, yaw: yaw, landMsg: 'SMOOTH', dust: true };
    }
    return { plane: plane, mission: mission, yaw: yaw };
  }

  return { shotNumber: shotNumber, preset: preset, param: param };
})();
