// hud.js — green HUD on dark transparent panels (design doc).
// Top: heading tape + degrees. Left: speed tape (kt). Right: altitude
// tape (ft) + VS + AGL. Bottom centre: ADI (radius ~52, lowered so it
// never covers the plane) with pitch and throttle % beside it.
// Bottom left: THR / FUEL / DMG bars. Bottom right: mission panel.
// Flight-path marker, next-ring diamond (distance label ABOVE it, never
// below — it used to collide with the flight-path marker), edge arrow
// when the ring is off screen, blinking warnings, centre messages.
// Written fresh for Halcyon Sortie from the design document.
var HUD = (function () {
  var GREEN = [120, 255, 140];
  var DIM = [120, 255, 140];
  var PANEL = 'rgba(6,18,10,0.55)';
  var seenPassed = -1;
  var seenMiss = false;
  var msg = '', msgUntil = 0;

  function col(a) {
    return 'rgba(' + GREEN[0] + ',' + GREEN[1] + ',' + GREEN[2] + ',' + a + ')';
  }
  function panel(ctx, x, y, w, h) {
    ctx.fillStyle = PANEL;
    ctx.fillRect(x, y, w, h);
  }
  function text(ctx, s, x, y, size, a, align) {
    ctx.fillStyle = col(a === undefined ? 0.95 : a);
    ctx.font = 'bold ' + size + 'px monospace';
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    // Dark halo so green text stays readable over bright sky or sea.
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 3;
    ctx.fillText(s, x, y);
    ctx.shadowBlur = 0;
  }
  function blink(time) { return (Math.floor(time * 2.4) % 2) === 0; }

  function draw(ctx, W, H, plane, mission, cam, time) {
    ctx.save();
    // Centre messages (ring passed / missed) live ~2.2 s.
    if (mission) {
      if (mission.passed !== seenPassed) {
        if (mission.passed > seenPassed && seenPassed >= 0) {
          msg = 'RING ' + mission.passed + '/' + mission.rings.length + '  +' + (100 + Math.round((mission.lastHit ? mission.lastHit.accuracy : 0) * 50));
          msgUntil = time + 2.2;
        }
        seenPassed = mission.passed;
      }
      if (mission.lastMiss && !seenMiss) {
        msg = 'RING MISSED';
        msgUntil = time + 2.2;
      }
      seenMiss = !!mission.lastMiss;
    }
    drawHeading(ctx, W, H, plane);
    drawSpeed(ctx, W, H, plane);
    drawAltitude(ctx, W, H, plane);
    drawADI(ctx, W, H, plane);
    drawBars(ctx, W, H, plane);
    drawMissionPanel(ctx, W, H, plane, mission);
    drawFlightPath(ctx, W, H, plane, cam);
    drawRingPointer(ctx, W, H, plane, mission, cam);
    drawWarnings(ctx, W, H, plane, time);
    if (time < msgUntil && msg) {
      ctx.fillStyle = 'rgba(6,18,10,0.6)';
      var mw = ctx.measureText(msg).width + 36;
      ctx.fillRect(W / 2 - mw / 2 - 18, H * 0.30 - 24, mw + 36, 48);
      text(ctx, msg, W / 2, H * 0.30, 26, 1, 'center');
    }
    ctx.restore();
  }

  // Heading tape across the top, with a degree readout in the middle.
  function drawHeading(ctx, W, H, plane) {
    var deg = Flight.headingDeg(plane);
    var cx = W / 2, y = 26;
    panel(ctx, cx - 210, 8, 420, 36);
    var names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - 210, 8, 420, 36);
    ctx.clip();
    for (var d = -60; d <= 60; d += 5) {
      var hd = ((Math.round(deg) + d) % 360 + 360) % 360;
      var x = cx + d * 3.2;
      var major = hd % 10 === 0;
      ctx.strokeStyle = col(major ? 0.9 : 0.45);
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, y + 8);
      ctx.lineTo(x, y + (major ? 18 : 13));
      ctx.stroke();
      // A cardinal name replaces its number; numbers within 10 deg of a
      // cardinal are skipped so "310 NW 320" never runs together.
      var rem = hd % 45;
      var nearCard = rem <= 10 || rem >= 35;
      if (hd % 45 === 0) text(ctx, names[hd] || String(hd), x, y - 6, 12, 0.9, 'center');
      else if (hd % 10 === 0 && !nearCard) text(ctx, String(hd), x, y - 6, 11, 0.7, 'center');
    }
    ctx.restore();
    // Centre caret + readout.
    ctx.fillStyle = col(1);
    ctx.beginPath();
    ctx.moveTo(cx - 6, 44); ctx.lineTo(cx + 6, 44); ctx.lineTo(cx, 52); ctx.closePath();
    ctx.fill();
    text(ctx, String(Math.round(deg)).padStart(3, '0') + '°', cx, 66, 15, 1, 'center');
  }

  // Speed tape on the left (knots), current speed boxed in the middle.
  function drawSpeed(ctx, W, H, plane) {
    var kt = Flight.knots(plane);
    var x = 14, top = 90, bot = H - 190, mid = (top + bot) / 2;
    panel(ctx, x, top - 14, 74, bot - top + 28);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, top - 14, 74, bot - top + 28);
    ctx.clip();
    var pxPerKt = 3.4;
    for (var k = Math.floor((kt - 60) / 5) * 5; k <= kt + 60; k += 5) {
      if (k < 0) continue;
      var y = mid - (k - kt) * pxPerKt;
      if (y < top - 10 || y > bot + 10) continue;
      var major = k % 10 === 0;
      ctx.strokeStyle = col(major ? 0.9 : 0.4);
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x + 8, y);
      ctx.lineTo(x + (major ? 22 : 15), y);
      ctx.stroke();
      // Skip the label where the current-speed box covers it.
      if (major && Math.abs(y - mid) > 26) text(ctx, String(k), x + 26, y, 12, 0.85, 'left');
    }
    ctx.restore();
    // Approach speed bug: a small amber marker at 45 kt (the approach
    // speed), so the pilot can see the target speed on the tape.
    var bugY = mid - (45 - kt) * pxPerKt;
    if (bugY > top - 14 && bugY < bot + 14) {
      ctx.fillStyle = 'rgba(255,190,60,0.95)';
      ctx.beginPath();
      ctx.moveTo(x + 74, bugY);
      ctx.lineTo(x + 64, bugY - 6);
      ctx.lineTo(x + 64, bugY + 6);
      ctx.closePath();
      ctx.fill();
    }
    // Current speed box (taller, so the unit fits inside it and can
    // never collide with a tick label).
    ctx.fillStyle = 'rgba(6,18,10,0.95)';
    ctx.fillRect(x + 4, mid - 22, 66, 44);
    ctx.strokeStyle = col(1);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 4, mid - 22, 66, 44);
    text(ctx, String(Math.round(kt)), x + 37, mid - 7, 17, 1, 'center');
    text(ctx, 'KT', x + 37, mid + 12, 10, 0.7, 'center');
  }

  // Altitude tape on the right (feet), plus vertical speed and AGL.
  function drawAltitude(ctx, W, H, plane) {
    var ft = Flight.feet(plane);
    var agl = Math.max(0, (plane.pos.y - Terrain.heightAt(plane.pos.x, plane.pos.z)) * Flight.FT);
    var x = W - 88, top = 90, bot = H - 190, mid = (top + bot) / 2;
    panel(ctx, x, top - 14, 74, bot - top + 28);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, top - 14, 74, bot - top + 28);
    ctx.clip();
    var pxPerFt = 0.28;
    for (var f = Math.floor((ft - 400) / 100) * 100; f <= ft + 400; f += 100) {
      if (f < 0) continue;
      var y = mid - (f - ft) * pxPerFt;
      if (y < top - 10 || y > bot + 10) continue;
      ctx.strokeStyle = col(0.9);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 52, y);
      ctx.lineTo(x + 66, y);
      ctx.stroke();
      // Skip the label where the current-altitude box covers it.
      if (Math.abs(y - mid) > 26) text(ctx, String(f), x + 48, y, 12, 0.85, 'right');
    }
    ctx.restore();
    // Current altitude box (taller, so the unit fits inside it and can
    // never collide with a tick label).
    ctx.fillStyle = 'rgba(6,18,10,0.95)';
    ctx.fillRect(x + 4, mid - 22, 66, 44);
    ctx.strokeStyle = col(1);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 4, mid - 22, 66, 44);
    text(ctx, String(Math.round(ft)), x + 37, mid - 7, 16, 1, 'center');
    text(ctx, 'FT', x + 37, mid + 12, 10, 0.7, 'center');
    // VS and AGL readouts under the tape, right-aligned to the tape's
    // edge so a big climb rate never runs off the screen.
    var vsFpm = Math.round(plane.vspeed * Flight.FT * 60);
    text(ctx, 'VS ' + (vsFpm >= 0 ? '+' : '') + vsFpm + ' FPM', x + 70, bot + 22, 12, 0.85, 'right');
    text(ctx, 'AGL ' + Math.round(agl) + ' FT', x + 70, bot + 40, 12, 0.85, 'right');
  }

  // Attitude indicator: sky/ground disc, pitch ladder, fixed symbol.
  // Radius ~52, centre lowered to ~60 px from the bottom so it never
  // covers the aeroplane (design fix).
  function drawADI(ctx, W, H, plane) {
    var cx = W / 2, cy = H - 62, R = 52;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();
    // Sky and ground, rotated by bank, shifted by pitch.
    ctx.translate(cx, cy);
    ctx.rotate(-plane.roll);
    var pitchPx = plane.pitch * 90;
    ctx.fillStyle = 'rgba(70,140,205,0.9)';
    ctx.fillRect(-R - 2, -R - 2 - pitchPx, R * 2 + 4, R + 2 + pitchPx);
    ctx.fillStyle = 'rgba(150,100,55,0.9)';
    ctx.fillRect(-R - 2, -pitchPx, R * 2 + 4, R + 2 + pitchPx);
    // Horizon line.
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-R, -pitchPx);
    ctx.lineTo(R, -pitchPx);
    ctx.stroke();
    // Pitch ladder (every 10 deg ~ 15 px).
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 1.5;
    for (var d = -20; d <= 20; d += 10) {
      if (d === 0) continue;
      var y = -pitchPx - d * 1.5;
      if (Math.abs(y) > R) continue;
      ctx.beginPath();
      ctx.moveTo(-14, y);
      ctx.lineTo(14, y);
      ctx.stroke();
    }
    ctx.restore();
    // Rim + fixed aircraft symbol (does not rotate with the disc).
    ctx.strokeStyle = col(1);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = col(1);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx - 22, cy + 4); ctx.lineTo(cx - 6, cy + 4); ctx.lineTo(cx, cy - 2);
    ctx.lineTo(cx + 6, cy + 4); ctx.lineTo(cx + 22, cy + 4);
    ctx.stroke();
    ctx.fillStyle = col(1);
    ctx.beginPath();
    ctx.arc(cx, cy + 2, 2.5, 0, Math.PI * 2);
    ctx.fill();
    // Pitch (deg) left of the ADI, throttle % right of it.
    text(ctx, 'PITCH ' + (plane.pitch >= 0 ? '+' : '') + Math.round(plane.pitch * 57.3) + '°', cx - R - 14, cy, 13, 0.9, 'right');
    text(ctx, 'THR ' + Math.round(plane.throttle * 100) + '%', cx + R + 14, cy, 13, 0.9, 'left');
  }

  // Bottom-left bars: throttle, fuel, damage.
  function drawBars(ctx, W, H, plane) {
    var x = 14, y0 = H - 96, bw = 150, bh = 13;
    var rows = [
      ['THR', plane.throttle, [120, 255, 140]],
      ['FUEL', plane.fuel, plane.fuel < 0.2 ? [255, 80, 60] : [120, 255, 140]],
      ['DMG', plane.damage, [255, 120, 60]],
    ];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var y = y0 + i * 24;
      text(ctx, r[0], x, y + bh / 2, 12, 0.9, 'left');
      ctx.fillStyle = 'rgba(6,18,10,0.6)';
      ctx.fillRect(x + 46, y, bw, bh);
      ctx.fillStyle = 'rgba(' + r[2][0] + ',' + r[2][1] + ',' + r[2][2] + ',0.9)';
      ctx.fillRect(x + 46, y, bw * Vec.clamp(r[1], 0, 1), bh);
      ctx.strokeStyle = col(0.7);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 46, y, bw, bh);
    }
  }

  // Bottom-right mission panel: name, objective, rings, time, score.
  // Darker than the other panels (alpha 0.7) so it reads over sky.
  function drawMissionPanel(ctx, W, H, plane, mission) {
    if (!mission) return;
    var w = 250, h = 116, x = W - w - 14, y = H - h - 14;
    ctx.fillStyle = 'rgba(6,18,10,0.7)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = col(0.5);
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);
    var objective;
    if (plane.onGround && mission.passed === 0) objective = 'TAKE OFF - THROTTLE UP';
    else if (mission.done) objective = 'LAND ON THE RUNWAY';
    else objective = 'FLY THROUGH RING ' + (mission.next + 1) + '/' + mission.rings.length;
    text(ctx, mission.def.name.toUpperCase(), x + 12, y + 15, 14, 1, 'left');
    text(ctx, objective, x + 12, y + 35, 12, 0.95, 'left');
    text(ctx, 'RINGS ' + mission.passed + '/' + mission.rings.length, x + 12, y + 55, 13, 0.95, 'left');
    text(ctx, 'TIME ' + fmtTime(plane.time), x + 12, y + 75, 13, 0.95, 'left');
    text(ctx, 'SCORE ' + (mission.score || mission.passed * 100), x + 12, y + 95, 13, 0.95, 'left');
  }
  function fmtTime(t) {
    var m = Math.floor(t / 60), s = Math.floor(t % 60);
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  // Flight-path marker: circle + small wings at the velocity direction.
  function drawFlightPath(ctx, W, H, plane, cam) {
    if (plane.speed < 5) return;
    var fwd = Flight.forward(plane);
    var p = Camera.project(cam, Vec.v(plane.pos.x + fwd.x * 80, plane.pos.y + fwd.y * 80, plane.pos.z + fwd.z * 80), W, H);
    if (!p || p.x < 0 || p.x > W || p.y < 0 || p.y > H) return;
    ctx.strokeStyle = col(0.95);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p.x - 22, p.y); ctx.lineTo(p.x - 12, p.y);
    ctx.moveTo(p.x + 12, p.y); ctx.lineTo(p.x + 22, p.y);
    ctx.moveTo(p.x, p.y - 10); ctx.lineTo(p.x, p.y - 16);
    ctx.stroke();
  }

  // Next-ring pointer: a gold diamond + distance label ABOVE it when the
  // ring is on screen (never below — it used to collide with the
  // flight-path marker); an edge arrow when it is off screen.
  function drawRingPointer(ctx, W, H, plane, mission, cam) {
    if (!mission || mission.next >= mission.rings.length) return;
    var ring = mission.rings[mission.next];
    var p = Camera.project(cam, ring.pos, W, H);
    var distKm = (Vec.len(Vec.sub(ring.pos, plane.pos)) / 1000).toFixed(1) + ' km';
    // Never draw the pointer on top of the ADI (a steep climb or dive
    // can put the ring low in the frame): the ring itself and its beacon
    // still show where to go, so draw nothing here.
    var adiCx = W / 2, adiCy = H - 62;
    if (p && Math.hypot(p.x - adiCx, p.y - adiCy) < 78) return;
    if (p && p.x > 30 && p.x < W - 30 && p.y > 30 && p.y < H - 30) {
      var s = 13;
      ctx.strokeStyle = 'rgba(25,211,230,0.95)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x + s, p.y);
      ctx.lineTo(p.x, p.y + s); ctx.lineTo(p.x - s, p.y);
      ctx.closePath();
      ctx.stroke();
      // Distance label ABOVE the diamond (design fix).
      ctx.fillStyle = 'rgba(6,18,10,0.7)';
      var tw = ctx.measureText(distKm).width + 14;
      ctx.fillRect(p.x - tw / 2, p.y - s - 26, tw, 20);
      text(ctx, distKm, p.x, p.y - s - 16, 13, 1, 'center');
    } else {
      // Off screen: an arrow on the edge pointing toward the ring.
      var dx = p ? p.x - W / 2 : (ring.pos.x - plane.pos.x);
      var dz = p ? p.y - H / 2 : (ring.pos.z - plane.pos.z);
      var ang = Math.atan2(dz, dx);
      var ex = W / 2 + Math.cos(ang) * (W / 2 - 46);
      var ey = H / 2 + Math.sin(ang) * (H / 2 - 46);
      ex = Vec.clamp(ex, 40, W - 40);
      ey = Vec.clamp(ey, 40, H - 40);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(25,211,230,0.95)';
      ctx.beginPath();
      ctx.moveTo(14, 0); ctx.lineTo(-10, -10); ctx.lineTo(-4, 0); ctx.lineTo(-10, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      text(ctx, distKm, ex, ey - 22, 12, 0.95, 'center');
    }
  }

  // Blinking warnings, stacked under the heading tape.
  function drawWarnings(ctx, W, H, plane, time) {
    var warns = [];
    if (plane.stalled) warns.push('STALL');
    if (plane.overspeed) warns.push('OVERSPEED');
    if (plane.fuel <= 0) warns.push('OUT OF FUEL');
    else if (plane.fuel < 0.2) warns.push('LOW FUEL');
    var agl = plane.pos.y - Terrain.heightAt(plane.pos.x, plane.pos.z);
    if (!plane.onGround && plane.vspeed < -8 && agl < 120) warns.push('PULL UP');
    if (warns.length === 0 || !blink(time)) return;
    ctx.font = 'bold 24px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (var i = 0; i < warns.length; i++) {
      var y = 96 + i * 32;
      var w = ctx.measureText(warns[i]).width + 30;
      ctx.fillStyle = 'rgba(120,10,5,0.65)';
      ctx.fillRect(W / 2 - w / 2, y - 16, w, 32);
      ctx.fillStyle = 'rgba(255,90,70,1)';
      ctx.fillText(warns[i], W / 2, y);
    }
  }

  return { draw: draw };
})();
