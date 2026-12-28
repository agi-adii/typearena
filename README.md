# TypeArena

A clean, modern, light-theme desktop typing test application for Windows with real-time LAN/Wi-Fi multiplayer, adaptive practice, analytics, and knockout tournaments.

## Tech Stack

- **Desktop Client (`/client`)**: Electron + React 19 + TypeScript + Vite + Recharts + Framer Motion + Zustand
- **Multiplayer Server (`/server`)**: Node.js + Express + Socket.IO + SQLite (`node:sqlite`)
- **Shared Core (`/shared`)**: TypeScript scoring engine, anti-cheat validation, XP/achievements, text/code corpora, and typed Socket.IO contracts

---

## Features

### Real-Time Multiplayer
- Unique nickname registration per server
- **Private Rooms** (6-character unambiguous room codes) and **Quick Match**
- Up to **10 players** per room plus **Spectator Mode**
- Host controls mode (`Time`, `Words`, `Quotes`, `Code`), duration/word count, code language, and difficulty
- Lobby with ready status, synchronized **3-2-1 countdown**, live progress bars, WPM, accuracy, rank, and floating **quick emoji reactions**
- Server-authoritative scoring, paste blocking, and anti-cheat speed/cadence validation
- Podium results screen with detailed stats, downloadable PNG certificates, and **Rematch**
- Automatic **30-second reconnect grace period** and automatic host transfer on disconnect
- **Knockout Tournaments** with single-elimination brackets (4, 8, or 16 players)

### Solo Modes & Extras
- **Time** (15s, 30s, 60s, 120s), **Word Count** (10, 25, 50, 100), **Quotes**, **Code Mode** (Python, C, C++, Java, JavaScript with auto-indentation), and **Custom Text**
- **Ghost Race** against your Personal Best
- **Keyboard Heatmap** highlighting weak keys by error rate and response time
- **Adaptive Practice** drills generated automatically from your weakest keys
- **Daily Challenge** with deterministic daily passages and dedicated leaderboard
- **Global Leaderboard** with Today / This Week / All Time and mode filters
- **XP, Levels, 15 Achievement Badges, Daily Streaks**, optional tactile **keypress sounds**, and **Downloadable Certificate PNGs**

---

## Quick Start: Installing & Running on Windows

### 1. Install the Desktop App
Run the Windows installer generated at:
```
client\release\TypeArena-Setup-1.0.0.exe
```
Follow the wizard to install TypeArena and create a Desktop / Start Menu shortcut.

Solo mode works completely offline right out of the box.

---

### 2. Run the Multiplayer Server (Host PC)

**Requirements on the Host PC:** Node.js v22.5+ (tested on Node v24).

1. Open the `typearena` folder.
2. Double-click **`start-server.bat`** (or run `npm run server` in PowerShell).
3. The terminal will print your local and Wi-Fi/LAN addresses, for example:
   ```
   ======================================================
     TypeArena Multiplayer Server is running!
   ======================================================
     Local PC:   http://localhost:4000
     Wi-Fi/LAN:  http://192.168.1.25:4000
     Database:   d:\freetype\typearena\data\typearena.db
   ======================================================
   ```

> **Note:** On the Host PC itself, TypeArena defaults to `http://localhost:4000` — no changes needed.

---

### Play in a Browser (no install)

The server also hosts the game as a website. While it is running, each player opens the host's
Wi-Fi/LAN address (e.g. `http://192.168.1.25:4000`) in a browser, goes to **Multiplayer**, and picks
a nickname. The server address is filled in automatically. One player clicks **Create Room** and
shares the 6-character code; the other enters it and clicks **Join Race**.

Each player needs their own computer or browser: two tabs in one browser count as the same player.
After changing client code, run `npm run build:client` to update the website.

---

### Put It Online

To let people play from anywhere, follow [HOSTING.md](HOSTING.md).

---

### 3. Connect Friends on the Same Wi-Fi

1. **Find the Host PC's IP** (if not printed above):
   - Press `Win + R`, type `cmd`, and press Enter.
   - Run `ipconfig` and look for **IPv4 Address** under **Wireless LAN adapter Wi-Fi** (e.g. `192.168.1.25`).
2. **Allow Port 4000 in Windows Firewall (Host PC, one-time setup)**:
   - Open PowerShell **as Administrator** and run:
     ```powershell
     New-NetFirewallRule -DisplayName "TypeArena Server (TCP 4000)" -Direction Inbound -Protocol TCP -LocalPort 4000 -Action Allow
     ```
3. **Connect from each friend's PC**:
   - Open **TypeArena** → click **Settings** in the sidebar.
   - Enter a unique **Nickname** and click **Save Nickname**.
   - In **Multiplayer Server Address**, enter the host's address, e.g.:
     ```
     http://192.168.1.25:4000
     ```
   - Click **Save & Test Connection** — you should see a green **"Connected! Server healthy"** badge.
   - Go to **Multiplayer**, enter the 6-character room code (or click **Quick Match**), and race!

---

## Development & Testing Commands

Run from the `typearena` root folder:

```powershell
# Install all workspace dependencies
npm install

# Run all unit tests (WPM, accuracy, anti-cheat, XP) and server integration tests
npm test

# Typecheck all packages (shared, server, client, Electron)
npm run typecheck

# Build all packages
npm run build

# Start server in watch mode
npm run dev:server

# Start Electron desktop app in development mode
npm run dev:electron

# Build Windows .exe installer (outputs to client/release/)
npm run dist:win
```

---

## Troubleshooting LAN Connections

- **Friend sees "Could not reach http://192.168.x.x:4000"**:
  - Make sure both PCs are on the **exact same Wi-Fi network** (not Guest Wi-Fi with AP isolation).
  - Verify Windows Network Profile is set to **Private** (Settings → Network & Internet → Wi-Fi → Private network).
  - Confirm the Windows Firewall rule for TCP port `4000` is enabled on the Host PC.
- **Port 4000 already in use**:
  - Set a custom port before starting the server: `$env:PORT=4001; npm run server`, then update the port in each client's Settings.
