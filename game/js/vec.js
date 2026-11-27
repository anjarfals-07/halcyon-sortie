// vec.js — small 3D vector helpers (plain objects {x,y,z}).
// Everything here is written fresh for Halcyon Sortie.
var Vec = (function () {
  function v(x, y, z) { return { x: x, y: y, z: z }; }
  function add(a, b) { return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }; }
  function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
  function scale(a, s) { return { x: a.x * s, y: a.y * s, z: a.z * s }; }
  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function cross(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x,
    };
  }
  function len(a) { return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z); }
  function norm(a) {
    var l = len(a);
    if (l < 1e-9) return { x: 0, y: 0, z: 0 };
    return { x: a.x / l, y: a.y / l, z: a.z / l };
  }
  // Rotate a vector around the world Y axis by `ang` radians.
  function rotY(a, ang) {
    var c = Math.cos(ang), s = Math.sin(ang);
    return { x: a.x * c + a.z * s, y: a.y, z: -a.x * s + a.z * c };
  }
  // Rotate around the world X axis.
  function rotX(a, ang) {
    var c = Math.cos(ang), s = Math.sin(ang);
    return { x: a.x, y: a.y * c - a.z * s, z: a.y * s + a.z * c };
  }
  // Rotate around the world Z axis.
  function rotZ(a, ang) {
    var c = Math.cos(ang), s = Math.sin(ang);
    return { x: a.x * c - a.y * s, y: a.x * s + a.y * c, z: a.z };
  }
  // Clamp a number into [lo, hi].
  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
  // Smoothstep: 0 at/below a, 1 at/above b, smooth curve between.
  function sstep(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  // Linear interpolation.
  function lerp(a, b, t) { return a + (b - a) * t; }
  return {
    v: v, add: add, sub: sub, scale: scale, dot: dot, cross: cross,
    len: len, norm: norm, rotY: rotY, rotX: rotX, rotZ: rotZ,
    clamp: clamp, sstep: sstep, lerp: lerp,
  };
})();
