# APEX ZONE — 3D Battle Royale

A playable browser-based 3D Battle Royale game built with **TypeScript**, **Three.js**, and **Vite**.

## Features
- **3D Open-World Island (720m × 720m):** Mountains, winding river, 3 steel-truss bridges, roads, 7 named POIs (Ironworks City, Alpha Base, Pinewood Village, Port Depot, Riverbend, Radar Outpost, South Mill), enterable houses & warehouses, multi-tier pine & oak trees, grass, rocks, and dynamic weather (Clear, Sunset, Overcast, Fog, Rain Storm, Starry Night).
- **Stylized Characters & Animations:** 5 selectable characters (`MAX`, `LUNA`, `KAI`, `MAYA`, `LEO`) with smooth walking, running, sprinting, crouching, prone, jumping, skydiving/parachute, vehicle seating, aiming, recoil, reload, grenade throw, and hit/death animations.
- **Arsenal & Loot:** M416, AKM, Kar98k (6× scope), S12K shotgun, UMP45 SMG, P92 pistol, frag grenades, Level 1–3 vests/helmets, medkits, bandages, randomized loot, and supply airdrops.
- **Battle Royale Gameplay:** Configurable match size (100 / 50 / 24 combatants), smart AI bots with Easy/Normal/Hard difficulty, shrinking 6-phase blue safe zone, live minimap + full tactical map (`M`), kill feed, and victory/defeat stats.
- **Drivable Vehicles:** Detailed Sedan, 4×4 Jeep, and Motorcycle with engine audio, steering, acceleration/braking, collision, and damage/explosions.
- **Controls & UI:** TPP/FPP toggle (`V`), complete HUD, Settings, Controls Guide, Pause menu, and Web Audio synthesized sound effects.

## Controls
| Key | Action |
|---|---|
| `W` `A` `S` `D` | Move / Steer Vehicle / Guide Parachute |
| `Shift` | Sprint |
| `Space` | Jump / Handbrake / Deploy Parachute |
| `C` / `Z` | Crouch / Prone |
| `Mouse` | Aim / Camera |
| `Left Click` | Shoot |
| `Right Click` | ADS / Sniper Scope |
| `R` | Reload |
| `1` `2` `3` / Wheel | Switch Weapons |
| `E` | Loot / Enter or Exit Vehicle |
| `G` | Throw Frag Grenade |
| `4` / `5` | Medkit / Bandage |
| `V` | Toggle Third-Person / First-Person |
| `M` | Open Tactical Map |
| `Esc` | Pause |

## Run Locally
```bash
npm install
npm run dev
```

## Build for Production
```bash
npm run build
npm run preview
```
