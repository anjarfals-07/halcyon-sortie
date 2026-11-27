// main.js — game loop, menu, play, results and crash screens.
// Menu sits over a live scene (the camera drifts around the parked
// plane). Pick a mission with 1/2/3, Enter to fly. After the last ring,
// land and stop on the runway to finish: the end screen shows the big
// rating, the score and the bonus breakdown. P pauses, R restarts,
// M returns to the menu. ?shot=1..4 freezes a composed screenshot scene.
// Written fresh for Halcyon Sortie from the design document.
(function () {
  var canvas = document.getElementById('c');
  var ctx = canvas.getContext('2d');
  var W = 0, H = 0;
  var cam = Camera.create();
  var state = 'menu'; // menu | play | paused | done | crashed | shot
  var mission = null;
  var plane = null;
  var missionId = 0;
  var time = 0;
  var lastTs = 0;
  var menuAngle = 0;
  var endInfo = null; // { rating, score, breakdown, reason }
  var msgFlash = 0;
  var landMsg = ''; // graded touchdown message (polish C)
  var crashFlashUntil = 0; // white flash on crash (polish C)
  var particles = []; // world-space particles: dust, debris, smoke
  var smokeAcc = 0; // smoke spawn accumulator (polish B)
  var propRate = 26, propAngle = 0; // propeller spin (polish B)
  var lastAltBeep = 0; // altimeter beep timer (polish D)

  // Spawn n particles at a world point. opts: {vx,vy,vz} base velocity,
  // spread (random velocity), life (s), size (px at 100 m), col [r,g,b],
  // grow (px/s), up (extra upward drift).
  function spawnParticles(x, y, z, n, o) {
    for (var i = 0; i < n; i++) {
      particles.push({
        x: x + (Math.random() - 0.5) * 2, y: y + Math.random() * 0.5,
        z: z + (Math.random() - 0.5) * 2,
        vx: (o.vx || 0) + (Math.random() - 0.5) * (o.spread || 4),
        vy: (o.vy || 0) + Math.random() * (o.up || 1.5),
        vz: (o.vz || 0) + (Math.random() - 0.5) * (o.spread || 4),
        life: 0, maxLife: (o.life || 0.9) * (0.7 + Math.random() * 0.6),
        size: (o.size || 3) * (0.8 + Math.random() * 0.4),
        col: o.col || [200, 190, 170], grow: o.grow || 3, a: o.a || 0.55,
      });
    }
    if (particles.length > 220) particles.splice(0, particles.length - 220);
  }
  function updateParticles(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vx *= (1 - dt * 1.5); p.vz *= (1 - dt * 1.5);
      p.vy = p.vy * (1 - dt * 1.2) + 0.4 * dt;
    }
  }
  function drawParticles(ctx, W, H, cam) {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var s = Camera.project(cam, Vec.v(p.x, p.y, p.z), W, H);
      if (!s) continue;
      var k = 1 - p.life / p.maxLife;
      var r = Math.max(1, (p.size + p.grow * p.life) * cam.focal / Math.max(s.d, 1) / 100);
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(' + p.col[0] + ',' + p.col[1] + ',' + p.col[2] + ',' + (p.a * k).toFixed(3) + ')';
      ctx.fill();
    }
  }
  // White flash overlay, fading out after a crash (polish C).
  function drawCrashFlash(ctx, W, H) {
    if (time < crashFlashUntil) {
      var k = (crashFlashUntil - time) / 0.25;
      ctx.fillStyle = 'rgba(255,255,255,' + (0.7 * k).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = W;
    canvas.height = H;
  }
  window.addEventListener('resize', resize);
  resize();
  Controls.attach(canvas);
  canvas.addEventListener('mousedown', function () { AudioSys.init(); AudioSys.resume(); });
  window.addEventListener('keydown', function () { AudioSys.init(); AudioSys.resume(); });

  // The parked plane the menu camera drifts around.
  function menuPlane() {
    var p = Flight.create(Missions.LIST[0]);
    p.pos = Vec.v(0, Terrain.RWY_Y + 1.1, 200);
    p.heading = 0.5;
    p.speed = 0;
    p.throttle = 0;
    return p;
  }

  function startMission(id) {
    missionId = id;
    mission = Missions.start(id);
    plane = Flight.create(mission.def);
    state = 'play';
    endInfo = null;
    AudioSys.init();
    AudioSys.resume();
  }

  function backToMenu() {
    state = 'menu';
    mission = null;
    plane = menuPlane();
    endInfo = null;
  }

  function finishMission() {
    var smooth = plane.vspeed > -4.5;
    Missions.finishScore(mission, plane, smooth);
    endInfo = {
      rating: mission.rating,
      score: mission.score,
      breakdown: mission.breakdown,
      reason: 'SORTIE COMPLETE',
    };
    state = 'done';
    AudioSys.chime();
  }

  function crash(reason) {
    endInfo = { rating: '-', score: 0, breakdown: null, reason: reason || 'SORTIE LOST' };
    state = 'crashed';
    AudioSys.thud();
  }

  function frame(ts) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
    lastTs = ts;
    time += dt;
    // Polish F: pull the terrain in if slow — but never in shot mode,
    // where the dossier screenshots must show the full-quality scene.
    if (state !== 'shot') Render.autoQuality(dt);
    var ev = Controls.consume();
    Controls.update(dt);

    if (state === 'shot') {
      // Frozen composition: render only, propeller spins with time.
      Camera.update(cam, plane, { yaw: shotYaw, pitch: 0 }, dt, W, H);
      Render.draw(ctx, W, H, cam, plane, mission, time);
      if (shotDust) {
        // A touchdown puff that never runs out: fresh dust at both
        // wheels every ~50 ms, so the frozen composition always shows
        // the dust of the landing. Same spawn as a real touchdown, but
        // bigger: the play-size motes are ~1 px from the chase camera
        // and would not read in a still frame.
        dustAcc += dt;
        while (dustAcc > 0.05) {
          dustAcc -= 0.05;
          var fwd = Flight.forward(plane);
          var rx = -fwd.z, rz = fwd.x; // right vector (horizontal)
          var gy = Terrain.heightAt(plane.pos.x, plane.pos.z);
          for (var w = -1; w <= 1; w += 2) {
            spawnParticles(plane.pos.x + rx * w * 1.25, gy + 0.6, plane.pos.z + rz * w * 1.25, 1,
              { vx: -fwd.x * plane.speed * 0.2, vz: -fwd.z * plane.speed * 0.2, spread: 3, life: 0.9, size: 8, col: [205, 195, 170], grow: 10, a: 0.65 });
          }
        }
        updateParticles(dt);
        drawParticles(ctx, W, H, cam);
      }
      HUD.draw(ctx, W, H, plane, mission, cam, time);
      // Graded touchdown message, same style as a real landing.
      if (shotLandMsg) {
        ctx.font = 'bold 22px monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(120,255,140,0.95)';
        ctx.fillText(shotLandMsg, W / 2, H * 0.42);
      }
      return;
    }

    if (state === 'menu') {
      menuAngle += dt * 0.05;
      if (!plane) plane = menuPlane();
      var look = { yaw: menuAngle, pitch: 0.06 };
      Camera.update(cam, plane, look, dt, W, H);
      Render.draw(ctx, W, H, cam, plane, null, time);
      drawMenu(ctx);
      if (ev.mission >= 0) missionId = ev.mission;
      if (ev.enter) startMission(missionId);
      return;
    }

    if (state === 'paused') {
      Render.draw(ctx, W, H, cam, plane, mission, time);
      HUD.draw(ctx, W, H, plane, mission, cam, time);
      drawOverlay(ctx, 'PAUSED', 'P resume   R restart   M menu');
      if (ev.pause || ev.enter) state = 'play';
      if (ev.restart) startMission(missionId);
      if (ev.menu) backToMenu();
      return;
    }

    if (state === 'done' || state === 'crashed') {
      updateParticles(dt);
      Render.draw(ctx, W, H, cam, plane, mission, time);
      drawParticles(ctx, W, H, cam);
      HUD.draw(ctx, W, H, plane, mission, cam, time);
      drawCrashFlash(ctx, W, H);
      drawEnd(ctx);
      if (ev.enter || ev.restart) startMission(missionId);
      if (ev.menu) backToMenu();
      return;
    }

    // ---- play ----
    if (ev.pause) { state = 'paused'; return; }
    if (ev.restart) { startMission(missionId); return; }
    if (ev.menu) { backToMenu(); return; }

    var inp = Controls.input();
    var evt = Flight.update(plane, inp, dt, Terrain);
    // Polish C: graded touchdown message by sink rate, dust at the
    // wheels; a crash flashes white and throws debris.
    if (evt === 'landed' || evt === 'hardlanding') {
      var sink = -plane.vspeed;
      landMsg = sink < 1.5 ? 'GREASER' : sink < 3 ? 'SMOOTH'
        : sink < 4.5 ? 'FIRM' : 'HARD LANDING';
      var gy = Terrain.heightAt(plane.pos.x, plane.pos.z);
      var fwd = Flight.forward(plane);
      var rx = -fwd.z, rz = fwd.x; // right vector (horizontal)
      for (var w = -1; w <= 1; w += 2) {
        spawnParticles(plane.pos.x + rx * w * 1.25, gy + 0.6, plane.pos.z + rz * w * 1.25,
          evt === 'hardlanding' ? 8 : 5,
          { vx: -fwd.x * plane.speed * 0.2, vz: -fwd.z * plane.speed * 0.2, spread: 3, life: 0.8, size: 3, col: [205, 195, 170], grow: 4, a: 0.5 });
      }
      if (evt === 'hardlanding') AudioSys.thud();
      msgFlash = time + 1.6;
    } else if (evt === 'crashed') {
      spawnParticles(plane.pos.x, plane.pos.y, plane.pos.z, 12,
        { spread: 9, life: 1.2, size: 4, col: [70, 66, 60], grow: 2, a: 0.8 });
      spawnParticles(plane.pos.x, plane.pos.y, plane.pos.z, 4,
        { spread: 7, life: 0.7, size: 5, col: [230, 120, 40], grow: 1, a: 0.85 });
      crashFlashUntil = time + 0.25;
      crash('SORTIE LOST');
      return;
    } else if (evt === 'destroyed') {
      spawnParticles(plane.pos.x, plane.pos.y, plane.pos.z, 16,
        { spread: 11, life: 1.3, size: 5, col: [60, 56, 52], grow: 2, a: 0.85 });
      spawnParticles(plane.pos.x, plane.pos.y, plane.pos.z, 6,
        { spread: 8, life: 0.8, size: 6, col: [240, 140, 50], grow: 1, a: 0.9 });
      crashFlashUntil = time + 0.25;
      crash('AIRFRAME DESTROYED');
      return;
    } else if (evt === 'fuelout') {
      AudioSys.beep();
    }
    // Polish B: damage smoke trailing from the tail — grey above 40%,
    // thick black above 70% — and the propeller winding down as the
    // fuel runs out (it stops with the engine).
    if (plane.damage > 0.4 && plane.speed > 5 && !plane.crashed) {
      var fwd2 = Flight.forward(plane);
      smokeAcc += dt * (plane.damage > 0.7 ? 42 : 22);
      while (smokeAcc >= 1) {
        smokeAcc -= 1;
        spawnParticles(
          plane.pos.x - fwd2.x * 4.2, plane.pos.y + 0.2, plane.pos.z - fwd2.z * 4.2, 1,
          { vx: -fwd2.x * plane.speed * 0.25, vz: -fwd2.z * plane.speed * 0.25, spread: 1.5, life: 1.0, size: 3.5,
            col: plane.damage > 0.7 ? [38, 38, 38] : [125, 125, 125], grow: 6, a: 0.5 });
      }
    }
    var targetRate = plane.fuel > 0 ? 26 : 0;
    propRate += (targetRate - propRate) * Math.min(1, dt * 1.6);
    propAngle += propRate * dt;
    plane.propAngle = propAngle;
    // Polish D: stall horn while stalled; altimeter beep when low and
    // sinking fast.
    AudioSys.stallHorn(plane.stalled);
    var aglM = plane.pos.y - Terrain.heightAt(plane.pos.x, plane.pos.z);
    if (aglM < 30.5 && plane.vspeed < -3 && !plane.onGround) {
      if (time - lastAltBeep > 0.5) { AudioSys.beep(); lastAltBeep = time; }
    }
    // Ring pass / miss. A hit flashes gold in the world and chimes;
    // a miss flashes the ring red and buzzes low (polish A).
    var ringEvt = Missions.checkPass(mission, plane);
    if (ringEvt === 'hit') {
      AudioSys.chime();
      mission.ringFlash = { ring: mission.lastHit.ring, until: time + 0.4 };
    } else if (ringEvt === 'miss') {
      AudioSys.miss();
      mission.missFlash = { ring: mission.rings[mission.next], until: time + 0.5 };
    }
    // Mission complete: all rings, stopped on the runway.
    if (mission.done && plane.onGround && plane.speed < 3
      && Terrain.isRunway(plane.pos.x, plane.pos.z)) {
      finishMission();
      return;
    }
    // Landed early (rings left): you may take off again.
    updateParticles(dt);
    Camera.update(cam, plane, Controls.look, dt, W, H);
    Render.draw(ctx, W, H, cam, plane, mission, time);
    drawParticles(ctx, W, H, cam);
    HUD.draw(ctx, W, H, plane, mission, cam, time);
    AudioSys.update(plane.throttle, plane.speed, plane.onGround, plane.damage);
    if (time < msgFlash) {
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(120,255,140,0.95)';
      ctx.fillText(landMsg || 'TOUCHDOWN', W / 2, H * 0.42);
    }
    // Polish B: engine out — the propeller has stopped and the only
    // way home is a glide to the runway.
    if (plane.fuel <= 0 && !plane.onGround && !plane.crashed) {
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,190,60,0.95)';
      ctx.fillText('ENGINE OUT - GLIDE TO THE RUNWAY', W / 2, H * 0.35);
    }
  }

  function drawMenu(ctx) {
    ctx.fillStyle = 'rgba(4,12,8,0.45)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e8f2e8';
    ctx.font = 'bold 64px monospace';
    ctx.fillText('HALCYON SORTIE', W / 2, H * 0.30);
    ctx.font = '20px monospace';
    ctx.fillStyle = 'rgba(232,242,232,0.85)';
    ctx.fillText('Take off. Thread the rings. Land on the runway.', W / 2, H * 0.30 + 38);
    var y0 = H * 0.46;
    for (var i = 0; i < Missions.LIST.length; i++) {
      var m = Missions.LIST[i];
      var y = y0 + i * 78;
      var sel = i === missionId;
      if (sel) {
        ctx.fillStyle = 'rgba(120,255,140,0.16)';
        ctx.fillRect(W / 2 - 330, y - 28, 660, 64);
        ctx.strokeStyle = 'rgba(120,255,140,0.8)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(W / 2 - 330, y - 28, 660, 64);
      }
      ctx.fillStyle = sel ? '#7dff8c' : 'rgba(232,242,232,0.9)';
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'left';
      ctx.fillText((i + 1) + '. ' + m.name, W / 2 - 310, y - 4);
      ctx.font = '15px monospace';
      ctx.fillStyle = 'rgba(232,242,232,0.65)';
      ctx.fillText(m.blurb, W / 2 - 310, y + 22);
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(232,242,232,0.85)';
    ctx.font = '17px monospace';
    ctx.fillText('1/2/3 pick a mission   Enter fly', W / 2, y0 + 3 * 78 + 22);
    ctx.fillText('Arrows fly   W/S throttle   A/D rudder   Space brake   drag mouse to look', W / 2, y0 + 3 * 78 + 50);
    ctx.fillText('P pause   R restart   M menu', W / 2, y0 + 3 * 78 + 78);
  }

  function drawOverlay(ctx, title, sub) {
    ctx.fillStyle = 'rgba(4,12,8,0.5)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e8f2e8';
    ctx.font = 'bold 52px monospace';
    ctx.fillText(title, W / 2, H * 0.42);
    ctx.font = '19px monospace';
    ctx.fillStyle = 'rgba(232,242,232,0.85)';
    ctx.fillText(sub, W / 2, H * 0.42 + 40);
  }

  function drawEnd(ctx) {
    ctx.fillStyle = 'rgba(4,12,8,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    var cx = W / 2;
    ctx.fillStyle = state === 'crashed' ? '#ff6a55' : '#e8f2e8';
    ctx.font = 'bold 46px monospace';
    ctx.fillText(endInfo.reason, cx, H * 0.26);
    if (state === 'done') {
      ctx.fillStyle = '#7dff8c';
      ctx.font = 'bold 92px monospace';
      ctx.fillText(endInfo.rating, cx, H * 0.26 + 96);
      ctx.fillStyle = '#e8f2e8';
      ctx.font = 'bold 30px monospace';
      ctx.fillText('SCORE ' + endInfo.score, cx, H * 0.26 + 146);
      if (endInfo.breakdown) {
        ctx.font = '18px monospace';
        ctx.fillStyle = 'rgba(232,242,232,0.85)';
        var b = endInfo.breakdown;
        var lines = [
          'Rings ' + b.rings + '   Accuracy +' + b.accuracy,
          'Time +' + b.time + '   Fuel +' + b.fuel + '   Landing +' + b.landing,
          'Damage ' + b.damage,
        ];
        for (var i = 0; i < lines.length; i++) {
          ctx.fillText(lines[i], cx, H * 0.26 + 186 + i * 28);
        }
      }
    } else {
      ctx.fillStyle = 'rgba(232,242,232,0.85)';
      ctx.font = '19px monospace';
      ctx.fillText('Rings ' + mission.passed + '/' + mission.rings.length + '   Time ' + Math.round(plane.time) + 's', cx, H * 0.26 + 60);
    }
    ctx.fillStyle = 'rgba(232,242,232,0.85)';
    ctx.font = '18px monospace';
    ctx.fillText('Enter fly again   M menu', cx, H * 0.26 + 290);
  }

  // ---- boot ----
  var shotNo = Shots.shotNumber();
  var shotYaw = 0;
  var shotLandMsg = ''; // graded touchdown text for a landing shot
  var shotDust = false; // persistent touchdown dust for a landing shot
  var dustAcc = 0;      // dust spawn accumulator (shot mode)
  if (shotNo) {
    var shot = Shots.preset(shotNo);
    plane = shot.plane;
    mission = shot.mission;
    shotYaw = shot.yaw;
    shotLandMsg = shot.landMsg || '';
    shotDust = !!shot.dust;
    state = 'shot';
  } else {
    plane = menuPlane();
  }
  // Tiny debug handle (used by the local play-mode smoke test).
  window.__game = {
    plane: function () { return plane; },
    mission: function () { return mission; },
    state: function () { return state; },
  };
  requestAnimationFrame(frame);
})();
