# APEX ZONE — Dedicated Online Multiplayer Server

A real, server-authoritative **Node.js + WebSocket (`ws`)** backend supporting up to **20 players per match**, Solo/Duo/Squad rooms, real-time 20 Hz state sync, anti-speedhack & rate-limit checks, authoritative weapon/ammo/pickup/damage/knock/revive validation, safe-zone progression, and 45-second disconnect/reconnect grace periods.

## Local Setup

```bash
cd server
npm install
npm start
```

The server listens on `ws://0.0.0.0:8081`.

### Playing With Two Devices on the Same Wi-Fi
1. Start the server on your host machine (`npm start`).
2. Find your machine's LAN IP (e.g. `192.168.1.42`).
3. In both browsers, open **ONLINE LOBBY**, set Server URL to `ws://192.168.1.42:8081`, and use **Create Room** / **Join by Code** (or **Quick Match**).
4. Once everyone has picked a team (in Duo/Squad), the host clicks **START MATCH** — remaining slots up to 20 are filled with AI bots.

## Deploying Online (HTTPS / `wss://`)
- **Railway / Render / Fly.io / VPS:** Deploy the `server/` directory (`npm install && npm start`), expose `PORT` (defaults to `8081`).
- Use the host's TLS WebSocket URL (e.g., `wss://your-app.onrender.com`) in the lobby **Server WebSocket URL** field.

## Implemented Server Features
- Unique room codes (`create_room`, `join_room`, `quick_match`, `leave_room`) up to 20 players.
- Solo, Duo, and Squad modes with team switching and automatic host migration.
- Persistent `sessionToken` reconnect (holds disconnected player slots for 45 seconds).
- 20 Hz authoritative `world_snapshot` broadcast with bounds & anti-speedhack clamping.
- Server-authoritative pickup deduplication, weapon ownership, fire-rate limiting, magazine ammo checks, damage/armor/headshot/limb calculation, Duo/Squad knockdowns & bleedout, teammate revives, and safe-zone shrinking.
- Per-socket rate limiting (95 msgs/sec) and payload size limit (4 KB).

## Still Needed for Full Production Scale
- User accounts & JWT authentication on WebSocket upgrade (plus database for stats/leaderboards).
- Full server-side map collision geometry & raycast line-of-sight verification for bullet hits.
- Shared authoritative vehicle physics & WebRTC voice chat (e.g. LiveKit SFU).
