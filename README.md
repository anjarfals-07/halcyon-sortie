# Halcyon Sortie

An original 3D flight game. Take off from a small island airfield,
thread a course of gold rings around the island, and land back on the
runway. One aeroplane, three sorties, no two flights the same.

## How to run

No install, no server, no internet needed.

1. Open `game/index.html` in Google Chrome (desktop).
2. Pick a mission with `1`, `2` or `3`, press `Enter` to fly.

Everything — terrain, aeroplane, sounds — is generated locally. The
game makes no network requests.

## Controls

| Key | Action |
| --- | --- |
| `↑` / `↓` | Pitch — push **down** to raise the nose, up to lower it |
| `←` / `→` | Roll (bank left / right) |
| `W` / `S` | Throttle up / down |
| `A` / `D` | Rudder (yaw left / right, steers the wheels on the ground) |
| `Space` | Brake (on the ground) |
| Mouse drag | Look around (the view drifts back to the chase view) |
| `P` | Pause |
| `R` | Restart the mission |
| `M` | Back to the menu |
| `1` / `2` / `3` | Pick a mission in the menu |
| `Enter` | Start the mission / fly again |

## Missions

Win a sortie by flying through **every ring** and then landing and
coming to a **full stop on the runway**. Crash, or run out of fuel over
the sea, and the sortie is lost.

| # | Mission | Rings | Fuel | The idea |
| --- | --- | --- | --- | --- |
| 1 | **First Light** | 8 | Full | A gentle loop around the island. Learn the sky. |
| 2 | **Fuel Dash** | 10 | 50% | Half a tank for ten rings. Fly clean, or glide home. |
| 3 | **Ridge Runner** | 9 | 80% | Low rings threaded through the north-west mountains. Mind the rock. |

A ring counts when you cross its plane **inside** the gold band. Cross
outside it and the ring flashes red — it stays active, so circle back
and try again. A dead-centre pass scores more than a scrape through
the edge.

Your score is rings + accuracy + time + fuel left + a smooth landing,
minus damage. Ratings run S / A / B / C.

## Rules of the sky

- **Stall (~62 kt).** Below about 62 knots the wing quits: the nose
  drops and the controls go soft. Keep the speed up, especially in
  turns. A stall horn sounds while you are stalled.
- **Overspeed.** Above ~210 kt the airframe takes damage. At 100%
  damage the aeroplane breaks up.
- **Bank drops the nose.** A steep bank turns you fast, but the nose
  falls unless you pull back on the stick.
- **Fuel.** The tank drains with throttle. Empty means engine out: the
  propeller winds down and you glide. Find the runway.
- **Landing.** Touch down on the runway, wings near level, nose not
  diving, sink rate under 9 m/s and speed under ~145 kt. The landing
  is graded by sink rate: **GREASER** under 1.5 m/s, **SMOOTH** under
  3, **FIRM** under 4.5, **HARD** above that (and hard costs damage).
  Touch down anywhere else and it is a crash.
- **Approach help.** Two PAPI lights sit beside the runway near the
  aiming point: both white means too high, one white + one red is on
  the glidepath, both red is too low. The amber bug on the speed tape
  marks the 45 kt approach speed.

## Tips for new pilots

- **Throttle first, then pull.** On the runway, hold `W` until the
  speed tape passes ~65 kt, then ease the nose up. Pulling early just
  drags the tail.
- **Follow the gold diamond.** The diamond on the HUD always points at
  the next ring, with its distance in kilometres. Fly to the diamond,
  not to the horizon.
- **Bank gently, pull through.** In a turn, roll in, then pull a
  little to hold the nose up. Let the wings level themselves when you
  release the roll keys.
- **Watch the fuel bar.** Fuel Dash gives you half a tank for a reason
  — a wide, fast line costs fuel; a smooth line saves it.
- **Land long and slow.** Line up with the runway early, ride the
  PAPI down to one white + one red, and aim for the 45 kt bug. A
  greaser beats a fast arrival.

## Files (one job each)

| File | Job |
| --- | --- |
| `game/index.html` | The page: canvas + script tags, nothing else. |
| `game/js/vec.js` | Small 3D vector helpers (add, sub, dot, cross, clamp). |
| `game/js/terrain.js` | Procedural island mesh, runway, height queries, sea/grass colours. |
| `game/js/flight.js` | Flight physics: thrust, drag, stall, bank turns, fuel, damage, touchdown rules. |
| `game/js/missions.js` | The three sorties, ring layout, hit/miss detection, scoring and rating. |
| `game/js/camera.js` | Chase camera that follows the plane and tilts with the horizon. |
| `game/js/render.js` | Everything drawn in the world: sky, clouds, terrain, runway, PAPI lights, buildings, trees, rings, plane, shadow, sea apron. |
| `game/js/hud.js` | Instruments: speed/altitude tapes, heading tape, ADI, bars, mission panel, warnings. |
| `game/js/controls.js` | Keyboard + mouse input, look-around, menu keys. |
| `game/js/audio.js` | WebAudio soundscape: engine, wind, stall horn, ring chime, landing thud. |
| `game/js/shots.js` | Frozen screenshot compositions (`?shot=1..4`) for the dossier. |
| `game/js/main.js` | Game loop, menu / play / paused / done / crashed, particles, effects. |
| `main.ts` | Build entry: copies `game/` + `screenshots/` to `/output`, writes `dossier.json`. |
| `screenshots/` | The 4 dossier screenshots (1280x720, each under 256 KiB). |

## Feel details

- A ring you pass flashes gold and chimes; a ring you miss blinks red
  and buzzes low.
- A touchdown kicks up dust at the wheels and is graded on screen.
- Damage over 40% trails grey smoke from the tail; over 70% the smoke
  turns black and the engine sputters.
- Low and sinking fast, the altimeter beeps; stalled, the horn sounds.
- If the frame rate drops, the terrain draw distance pulls in
  automatically (floor 2.5 km) and creeps back out when smooth again.
