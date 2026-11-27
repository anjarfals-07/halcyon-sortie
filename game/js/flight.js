// flight.js — flight physics for Halcyon Sortie (design doc values).
// Speeds are m/s internally; the HUD shows knots and feet.
// Thrust ~8 m/s^2 at full throttle, quadratic drag, max ~110 m/s,
// cruise ~70 m/s at ~40% throttle. Stall below 32 m/s (~62 kt).
// Overspeed above 108 m/s damages the airframe. Bank turns the nose;
// steep bank drops the nose unless you pull. Hard pull adds drag.
// Fuel out = engine out, glide home. Damage 100 = destroyed.
// Touchdown: on the runway, sink <9 m/s, small bank, nose not diving.
// Sink >4.5 m/s is a hard landing (damage). Off the runway = crash.
// Written fresh for this game from the design document.
var Flight = (function () {
  var KT = 1.94384;        // m/s -> knots
  var FT = 3.28084;        // m -> feet
  var STALL_MS = 32;       // ~62 kt
  var VNE_MS = 108;        // overspeed above this
  var TAKEOFF_MS = 34;     // rotation speed on the runway
  var MAX_PITCH = 0.62;    // rad, nose up/down clamp
  var MAX_ROLL = 1.25;     // rad, bank clamp
  var G = 9.81;

  // Fresh plane state. `mission` supplies starting fuel (0..1).
  // Starts at the south end of the runway, heading north.
  function create(mission) {
    return {
      pos: { x: 0, y: Terrain.RWY_Y + 1.1, z: 400 },
      heading: 0,           // north (-z)
      pitch: 0,
      roll: 0,
      speed: 0,
      throttle: 0,
      fuel: mission ? mission.fuel : 1,
      damage: 0,
      vspeed: 0,
      onGround: true,
      crashed: false,
      touchedDown: false,
      stalled: false,
      overspeed: false,
      time: 0,
    };
  }

  // Forward unit vector from heading + pitch.
  // Heading 0 = north (-z), 90 deg = east (+x), clockwise.
  function forward(p) {
    var cp = Math.cos(p.pitch);
    return {
      x: Math.sin(p.heading) * cp,
      y: Math.sin(p.pitch),
      z: -Math.cos(p.heading) * cp,
    };
  }

  // One physics step. `inp` is the controls state:
  // { pitch (-1..1, + pull), roll (-1..1, + right), throttle (-1..1),
  //   rudder (-1..1), brake (bool) }.
  // Returns an event string or null:
  // 'landed' | 'hardlanding' | 'crashed' | 'fuelout' | 'destroyed'.
  function update(p, inp, dt, terrain) {
    if (p.crashed) return null;
    p.time += dt;

    // Throttle lever; a dry tank kills the engine (glide).
    var thrust = p.fuel > 0 ? inp.throttle : 0;
    p.throttle = Vec.clamp(p.throttle + thrust * dt * 0.55, 0, 1);
    if (p.fuel <= 0 && p.throttle > 0.02) {
      p.throttle = Math.max(0, p.throttle - dt * 0.8);
    }

    // Fuel burn scales with throttle.
    if (p.throttle > 0 && p.fuel > 0) {
      p.fuel = Math.max(0, p.fuel - p.throttle * dt * 0.0035);
      if (p.fuel === 0) return 'fuelout';
    }

    // Speed: thrust vs quadratic drag; climbing bleeds speed, diving
    // adds it; a hard pull adds drag too.
    var drag = 0.00062 * p.speed * p.speed + 0.005 * p.speed;
    var accel = p.throttle * 8.5 - drag - G * Math.sin(p.pitch) * 0.45;
    accel -= Math.abs(inp.pitch) * 0.9 * (p.speed / 80);
    if (p.onGround) {
      accel -= inp.brake ? 9 : 0.4; // rolling friction, brakes bite hard
      if (accel < 0 && p.speed <= 0.5 && p.throttle < 0.05) accel = 0;
    }
    p.speed = Math.max(0, p.speed + accel * dt);

    // Pitch: elevator authority fades when slow; damage dulls controls.
    var authority = Vec.clamp(p.speed / 45, 0.25, 1) * (1 - p.damage * 0.55);
    p.pitch += inp.pitch * 0.95 * authority * dt;
    // Steep bank drops the nose unless you pull back.
    p.pitch -= Math.abs(Math.sin(p.roll)) * 0.30 * dt * Vec.clamp(p.speed / 40, 0.3, 1);
    // Stall: below 32 m/s the wing quits and the nose falls.
    p.stalled = p.speed < STALL_MS && !p.onGround;
    if (p.stalled) p.pitch -= 0.55 * dt;
    p.pitch = Vec.clamp(p.pitch, -MAX_PITCH, MAX_PITCH);

    // Roll: ailerons, with a gentle return to level when hands-off.
    p.roll += inp.roll * 1.7 * authority * dt;
    if (Math.abs(inp.roll) < 0.05) p.roll -= p.roll * 0.22 * dt;
    p.roll = Vec.clamp(p.roll, -MAX_ROLL, MAX_ROLL);

    // Heading: coordinated turn — bank turns the aeroplane.
    var turnRate = G * Math.tan(p.roll) / Math.max(p.speed, 14);
    p.heading += turnRate * dt + inp.rudder * 0.12 * dt;

    // Vertical speed follows the nose, minus stall sink.
    var vs = p.speed * Math.sin(p.pitch);
    if (p.stalled) vs -= (STALL_MS - p.speed) * 0.4;
    p.vspeed = vs;

    // Overspeed hurts the airframe; 100% damage destroys the plane.
    p.overspeed = p.speed > VNE_MS && !p.onGround;
    if (p.overspeed) {
      p.damage = Math.min(1, p.damage + dt * 0.07);
      if (p.damage >= 1) {
        p.crashed = true;
        return 'destroyed';
      }
    }

    // Move along the flight path.
    var fwd = forward(p);
    p.pos.x += fwd.x * p.speed * dt;
    p.pos.z += fwd.z * p.speed * dt;
    if (!p.onGround) p.pos.y += vs * dt;

    // Ground interaction.
    var ground = terrain.heightAt(p.pos.x, p.pos.z);
    if (p.onGround) {
      p.pos.y = ground + 1.1;
      // Rolling off the runway at speed is a crash.
      if (!terrain.isRunway(p.pos.x, p.pos.z) && p.speed > 10) {
        p.crashed = true;
        p.damage = 1;
        return 'crashed';
      }
      // Rotate once fast enough with the nose up.
      if (p.speed > TAKEOFF_MS && p.pitch > 0.06) {
        p.onGround = false;
        p.pos.y = ground + 1.6;
      }
      return null;
    }

    if (p.pos.y <= ground + 1.1) {
      p.pos.y = ground + 1.1;
      var onRwy = terrain.isRunway(p.pos.x, p.pos.z);
      var sink = -p.vspeed; // positive = descending
      var diving = p.pitch < -0.12;
      var tooFast = p.speed > 75;
      var badBank = Math.abs(p.roll) > 0.28;
      if (onRwy && sink < 9 && !badBank && !diving && !tooFast) {
        // Touchdown. A hard one (sink > 4.5 m/s) bends the airframe.
        p.touchedDown = true;
        p.onGround = true;
        if (sink > 4.5) {
          p.damage = Math.min(1, p.damage + 0.15);
          return 'hardlanding';
        }
        return 'landed';
      }
      p.crashed = true;
      p.damage = 1;
      return 'crashed';
    }
    return null;
  }

  // Helpers for the HUD and scoring.
  function knots(p) { return p.speed * KT; }
  function feet(p) { return p.pos.y * FT; }
  function headingDeg(p) {
    var d = (p.heading * 180) / Math.PI;
    return ((d % 360) + 360) % 360;
  }

  return {
    KT: KT, FT: FT, STALL_MS: STALL_MS, VNE_MS: VNE_MS,
    create: create, update: update, forward: forward,
    knots: knots, feet: feet, headingDeg: headingDeg,
  };
})();
