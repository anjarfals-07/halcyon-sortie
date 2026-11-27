// camera.js — chase camera. Sits behind and above the aeroplane and
// looks at a point ~70 m ahead of it (not at the plane), so the plane
// shifts slightly in frame during manoeuvres. The camera's "up" is a
// blend of ~30% plane-up and ~70% world-up, so the horizon tilts a
// little when banking without rolling the whole screen. The view
// direction is smoothed, mouse drag orbits the camera, and the camera
// never goes below the ground. Written fresh for Halcyon Sortie.
var Camera = (function () {
  var DIST = 21;    // metres behind the plane
  var HEIGHT = 5.5; // metres above the plane
  var AHEAD = 70;   // look-ahead distance (m)
  var UP_BLEND = 0.30; // fraction of plane-up in the camera up vector

  function create() {
    return {
      pos: Vec.v(0, 40, 0),
      fwd: Vec.v(0, 0, -1),
      right: Vec.v(1, 0, 0),
      up: Vec.v(0, 1, 0),
      focal: 600,
      yaw: 0,
      pitch: 0,
    };
  }

  // The plane's own up vector (roof direction), from heading/pitch/roll.
  // Banking right (roll > 0, right wing down) tilts the lift — and the
  // roof — to the right, into the turn.
  function planeUp(plane) {
    var fwd = Flight.forward(plane);
    var right0 = Vec.norm(Vec.v(-fwd.z, 0, fwd.x));
    var up0 = Vec.cross(right0, fwd);
    var cr = Math.cos(plane.roll), sr = Math.sin(plane.roll);
    return Vec.norm(Vec.v(
      up0.x * cr + right0.x * sr,
      up0.y * cr + right0.y * sr,
      up0.z * cr + right0.z * sr
    ));
  }

  // `plane` is the flight state; `look` is {yaw, pitch} from mouse drag.
  // `dt` smooths the chase so the view glides instead of snapping.
  function update(cam, plane, look, dt, W, H) {
    var fwd = Flight.forward(plane);
    // Desired camera spot: behind the nose, a little above the plane.
    var want = {
      x: plane.pos.x - fwd.x * DIST,
      y: plane.pos.y + HEIGHT - fwd.y * DIST,
      z: plane.pos.z - fwd.z * DIST,
    };
    // Keep the camera out of the dirt.
    var ground = Terrain.heightAt(want.x, want.z) + 2.5;
    if (want.y < ground) want.y = ground;
    // Ease toward it.
    var k = 1 - Math.exp(-dt * 7);
    cam.pos.x += (want.x - cam.pos.x) * k;
    cam.pos.y += (want.y - cam.pos.y) * k;
    cam.pos.z += (want.z - cam.pos.z) * k;

    // Look direction: from the camera toward a point ahead of the plane,
    // with the mouse orbit applied on top, then smoothed.
    var aim = {
      x: plane.pos.x + fwd.x * AHEAD,
      y: plane.pos.y + fwd.y * AHEAD + 2,
      z: plane.pos.z + fwd.z * AHEAD,
    };
    var dir = Vec.norm(Vec.sub(aim, cam.pos));
    dir = Vec.rotY(dir, look.yaw || 0);
    dir = Vec.rotX(dir, look.pitch || 0);
    // Smooth the view direction (~5/s).
    var ks = 1 - Math.exp(-dt * 5);
    cam.fwd = Vec.norm(Vec.v(
      cam.fwd.x + (dir.x - cam.fwd.x) * ks,
      cam.fwd.y + (dir.y - cam.fwd.y) * ks,
      cam.fwd.z + (dir.z - cam.fwd.z) * ks
    ));
    // Up: blend plane-up (30%) with world-up (70%), then orthonormalise.
    var pUp = planeUp(plane);
    var upMix = Vec.norm(Vec.v(
      pUp.x * UP_BLEND,
      pUp.y * UP_BLEND + (1 - UP_BLEND),
      pUp.z * UP_BLEND
    ));
    cam.right = Vec.norm(Vec.cross(cam.fwd, upMix));
    cam.up = Vec.cross(cam.right, cam.fwd);
    // Focal length from a ~70-degree vertical field of view.
    cam.focal = (H / 2) / Math.tan((70 * Math.PI / 180) / 2);
    cam.yaw = Math.atan2(cam.fwd.x, -cam.fwd.z);
    cam.pitch = Math.asin(Vec.clamp(cam.fwd.y, -1, 1));
    return cam;
  }

  // Project a world point to screen space. Returns null when behind the
  // camera or too close. `W`,`H` are the canvas size in pixels.
  function project(cam, p, W, H) {
    var rel = Vec.sub(p, cam.pos);
    var depth = Vec.dot(rel, cam.fwd);
    if (depth < 0.8) return null;
    var sx = W / 2 + (Vec.dot(rel, cam.right) / depth) * cam.focal;
    var sy = H / 2 - (Vec.dot(rel, cam.up) / depth) * cam.focal;
    return { x: sx, y: sy, d: depth };
  }

  return { DIST: DIST, HEIGHT: HEIGHT, create: create, update: update, project: project, planeUp: planeUp };
})();
