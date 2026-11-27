// controls.js — keyboard + mouse input for Halcyon Sortie.
// Arrows: up/down = pitch (DOWN is pull, nose up), left/right = roll.
// W/S = throttle, A/D = rudder, Space = brake. Mouse drag orbits the
// camera and eases back when released. P = pause, R = restart,
// M = menu, Enter = start/retry, 1/2/3 = pick a mission.
// Written fresh for this game from the design document.
var Controls = (function () {
  var keys = {};
  var edge = { pause: false, restart: false, menu: false, enter: false, mission: -1 };
  var look = { yaw: 0, pitch: 0, dragging: false };
  var lastX = 0, lastY = 0;

  function attach(canvas) {
    window.addEventListener('keydown', function (e) {
      var k = e.key;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].indexOf(k) >= 0) {
        e.preventDefault();
      }
      if (e.repeat) return;
      keys[k] = true;
      if (k === 'p' || k === 'P') edge.pause = true;
      if (k === 'r' || k === 'R') edge.restart = true;
      if (k === 'm' || k === 'M') edge.menu = true;
      if (k === 'Enter') edge.enter = true;
      if (k === '1' || k === '2' || k === '3') edge.mission = parseInt(k, 10) - 1;
    });
    window.addEventListener('keyup', function (e) {
      keys[e.key] = false;
    });
    window.addEventListener('blur', function () {
      keys = {};
    });
    canvas.addEventListener('mousedown', function (e) {
      look.dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    });
    window.addEventListener('mousemove', function (e) {
      if (!look.dragging) return;
      look.yaw -= (e.clientX - lastX) * 0.004;
      look.pitch -= (e.clientY - lastY) * 0.004;
      look.pitch = Vec.clamp(look.pitch, -0.45, 0.45);
      look.yaw = Vec.clamp(look.yaw, -1.1, 1.1);
      lastX = e.clientX;
      lastY = e.clientY;
    });
    window.addEventListener('mouseup', function () {
      look.dragging = false;
    });
    canvas.addEventListener('touchstart', function (e) {
      look.dragging = true;
      lastX = e.touches[0].clientX;
      lastY = e.touches[0].clientY;
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchmove', function (e) {
      if (!look.dragging) return;
      look.yaw -= (e.touches[0].clientX - lastX) * 0.005;
      look.pitch -= (e.touches[0].clientY - lastY) * 0.005;
      look.pitch = Vec.clamp(look.pitch, -0.45, 0.45);
      look.yaw = Vec.clamp(look.yaw, -1.1, 1.1);
      lastX = e.touches[0].clientX;
      lastY = e.touches[0].clientY;
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchend', function () {
      look.dragging = false;
    });
  }

  // Held-key input for this frame. Down arrow pulls the nose up.
  function input() {
    return {
      pitch: (keys['ArrowDown'] ? 1 : 0) - (keys['ArrowUp'] ? 1 : 0),
      roll: (keys['ArrowRight'] ? 1 : 0) - (keys['ArrowLeft'] ? 1 : 0),
      throttle: (keys['w'] || keys['W'] ? 1 : 0) - (keys['s'] || keys['S'] ? 1 : 0),
      rudder: (keys['d'] || keys['D'] ? 1 : 0) - (keys['a'] || keys['A'] ? 1 : 0),
      brake: !!keys[' '],
      look: look,
    };
  }

  // Ease the camera orbit back to centre when the mouse is released.
  function update(dt) {
    if (!look.dragging) {
      var k = Math.exp(-dt * 1.4);
      look.yaw *= k;
      look.pitch *= k;
    }
  }

  // Take (and clear) the one-shot edge events.
  function consume() {
    var e = {
      pause: edge.pause, restart: edge.restart, menu: edge.menu,
      enter: edge.enter, mission: edge.mission,
    };
    edge.pause = false;
    edge.restart = false;
    edge.menu = false;
    edge.enter = false;
    edge.mission = -1;
    return e;
  }

  return { attach: attach, input: input, update: update, consume: consume, look: look };
})();
