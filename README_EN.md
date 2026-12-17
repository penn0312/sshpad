# sshpad

**Make JumpServer Luna web terminals feel as fast and safe as a native SSH client.**

A pure-local Chrome / Edge extension (Manifest V3) with zero external network requests and zero server modifications. Adds a **screen host identity banner & large background watermark**, a **grouped quick-command bar**, **`Alt+K` fuzzy Quick Connect**, and **live terminal output recording/export** to [JumpServer](https://www.jumpserver.org/) Luna terminals.

[![CI](https://github.com/penn0312/sshpad/actions/workflows/ci.yml/badge.svg)](https://github.com/penn0312/sshpad/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Manifest V3](https://img.shields.io/badge/Chrome%20%2F%20Edge-Manifest%20V3-4285F4)
![JumpServer](https://img.shields.io/badge/JumpServer%20Luna%20%2F%20KoKo-v4.10.21-1ab394)

[Features](#key-features) · [Installation](#installation) · [Security & Privacy](#security--privacy) · [Development](#development) · [简体中文](README.md) / **English**

![sshpad terminal overview](docs/images/overview.png)

---

## Why sshpad?

Operating servers through a bastion web terminal every day comes with 4 painful (and risky) problems:

| Pain Point | How sshpad Solves It |
| --- | --- |
| Tiny tab titles make it **terrifyingly easy to mix up prod / staging / dev** | **Color-coded top host banner + click-through background watermark + environment border** (red / amber / green) |
| Typing `mysql`, `tail`, `cd`, and restart commands **hundreds of times a day** | **Grouped quick-command bar** with one-click submit, credential double-click guard, and strict session verification |
| Clicking through deep asset trees **just to open or switch a host** | Press **`Alt+K`** anywhere (even inside the terminal) to fuzzy-search hostname / IP / node / comment and connect or switch tabs |
| Copying long `tail` / `cat` / SQL output from web terminals **is painful** | One-click **live recording** or **scrollback buffer export**, auto-stripped of ANSI codes with optional secret redaction |

---

## Key Features

### 1. Screen Host Identity & Large Watermark

![Host identity banner, environment colors, and custom font color](docs/images/demo-host-identity.gif)

- **Instant environment cues**: Automatically classifies prod (red), staging (amber), dev/test (green), and ops (blue) from hostname, node, or comment, syncing the top banner, border, and watermark.
- **Zero interference**: The watermark and border use `pointer-events: none` so typing, scrolling, and text selection are completely unaffected.
- **Per-host local notes & custom colors**: Click `备注` on the banner to add an inline reminder and pick any `#RRGGBB` text color, or customize watermark content, position, size, and opacity globally in Options.
- **Conservative disambiguation**: Keeps host identity visible during read-only, split-pane, or disconnected states; warns on duplicate asset names instead of guessing.

### 2. Grouped Quick-Command Bar

![Quick command submit, filter, and credential double-click guard](docs/images/demo-commands.gif)

- **Fast to scan & filter**: Collapsible color-coded groups; press `/` to filter by name, command text, or group (`Esc` to clear).
- **Double-click guard for sensitive commands**: Commands containing plaintext passwords or tokens are marked and require a second click within 4 seconds.
- **Fail-closed session targeting**: Verifies the active session identity (`iframe`, `sessionId`, `terminalId`) both before and after submission — refuses to execute on tab switch, split-pane, disconnect, or cross-origin mismatch.
- **Team-friendly JSON sync & SecureCRT migration**: Export a shared team JSON library for colleagues to import; re-importing preserves each person's local edits, colors, and drag/keyboard ordering. Includes a read-only Python migration script (`scripts/sync_securecrt.py`) for SecureCRT `ButtonBarV5.ini`.

### 3. `Alt+K` Quick Connect & Tab Switcher

![Alt+K fuzzy quick connect and tab switcher](docs/images/demo-quick-connect.gif)

- Works even when focus is inside the KoKo terminal iframe (`Alt+K`, customizable at `chrome://extensions/shortcuts`).
- Multi-token fuzzy search across hostname, IP, node path, and comment (e.g., `prod redis` or `db 10.24`).
- Pins recently used hosts, shows a green switch button for already-open Luna tabs, and connects through Luna's native `AssetTree` channel (full JumpServer ACL & audit compliance).

### 4. Live Terminal Recording & Scrollback Export

![Live terminal output recording and auto-save](docs/images/demo-recording.gif)

- **Live recording**: Click `● 录制` to stream terminal output with live timer and byte counter; click `■ 停止` to save cleanly as `.log`.
- **Retroactive buffer export**: Forgot to hit record? Export the current scrollback buffer in one click with wrapped lines rejoined.
- **Clean text + optional redaction**: Strips ANSI escape sequences and control characters automatically; optional secret redaction before saving.

---

## Installation

Supports **Google Chrome 123+** and **Microsoft Edge 123+**.

1. Download the latest `sshpad-<version>.zip` from [GitHub Releases](https://github.com/penn0312/sshpad/releases) and unzip it (or `git clone` this repo and use the `extension/` folder directly — **no build step required**).
2. Open `chrome://extensions` (or `edge://extensions`), enable **Developer mode**, and click **Load unpacked**.
3. Open sshpad Options, enter your JumpServer origin (e.g., `https://jump.example.com`), click **Add / Authorize site**, and confirm the browser permission prompt.
4. Refresh any already-open Luna tab (subsequent extension updates hot-reload in place without dropping SSH sessions).

---

## Security & Privacy

sshpad's #1 design rule is **"Fail closed — never send a command to the wrong host"**:

- **Zero external network requests**: No telemetry, no analytics, no cloud sync. Asset queries only hit your own authorized JumpServer origin.
- **Explicit per-origin authorization**: Uses `optional_host_permissions` so no scripts ever run on websites you haven't authorized.
- **No build/minification**: Every line shipped in the package lives directly in `extension/` for straightforward security audits.
- **Native JumpServer permissions & audit**: Commands use Luna's native `CMD` channel; Quick Connect uses Luna's native `AssetTree` flow.
- **Trusted local storage**: Libraries and host notes are stored in `chrome.storage.local` (`TRUSTED_CONTEXTS`), inaccessible to page scripts.

See [SECURITY.md](SECURITY.md) and [PRIVACY.md](PRIVACY.md) for details.

---

## Development

Requirements: Node.js 20+, Python 3.9+, Chromium (`ffmpeg` required for `docs:media`).

```bash
npm ci
npx playwright install chromium
npm test            # Unit + real Chromium E2E + SecureCRT parser tests
npm run package     # Build dist/sshpad-<version>.zip
npm run docs:media  # Regenerate README screenshots & GIFs
npm run docs:store  # Regenerate 1280x800 store screenshots
```

All browser tests run against standalone local Luna/KoKo HTML fixtures (`tests/*-fixture.html`) — no live JumpServer instance needed.

> **Compatibility**: Verified on JumpServer Luna / KoKo **v4.10.21**. Using another v3.x or v4.x version? Please report compatibility in [Issues](https://github.com/penn0312/sshpad/issues) — all upstream DOM/Pinia selectors are isolated in [`extension/probe.js`](extension/probe.js).

## License

[MIT](LICENSE)
