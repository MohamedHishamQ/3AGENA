# Packaging Verification — Agina POS Desktop Installer

Date: 2026-10-22

## Project evaluation (pre-packaging)

- **Tests**: `npx vitest run` → **10 files, 96/96 passing** (Phases A–H all green).
- **TypeScript**: renderer (`tsc --noEmit`) and electron (`tsconfig.electron.json`) — 0 errors.
- **Production build**: `npm run build` succeeds (Vite renderer + electron tsc + 3 migration files copied).
- All 8 SOP phases (A–H) implemented and documented in the per-phase verification records.

## Packaging fixes applied

| Issue | Fix |
| --- | --- |
| `assets/icon.png` and installer icon missing | New `scripts/make-icons.ps1` converts `assets/images/logo.jpg` → `assets/icon.png` (256px) + multi-size `build/icon.ico` |
| Window icon path broke when packaged (asar) | `main.ts` uses `process.resourcesPath/icon.png` when `app.isPackaged`; icon delivered as extraResources |
| electron-builder rejected `electron` in `dependencies` | Moved `electron` + `@electron/rebuild` to `devDependencies` |
| Arabic `productName` risks with NSIS/exe naming | `productName: "Agina POS"`, Arabic kept in the window title + NSIS `shortcutName` |
| Native module inside asar | `asarUnpack: ["**/node_modules/better-sqlite3/**"]` |
| `EPERM` renaming `win-unpacked.tmp` → `win-unpacked` during Electron zip extraction (reproducible on this machine 3/3) | Official `electronDist: node_modules/electron/dist` path — electron-builder copies the already-unpacked Electron instead of zip-extract |

## Build result

```
release\Agina-POS-Setup-1.0.0.exe   (127,586,368 bytes) — NSIS installer, per-user
release\win-unpacked\                — portable build (Agina POS.exe)
```

Installer contents verified: `app.asar`, `app.asar.unpacked` (better-sqlite3 native), `resources/migrations` (001/002/003), `resources/icon.png` + node_modules (winston, node-thermal-printer...).

## Runtime smoke test (verified twice)

1. Portable `release\win-unpacked\Agina POS.exe` — launched, DB created with WAL mode, all 3 migrations applied, IPC registered, window created (`%APPDATA%\agina-pos\logs\agina-2026-10-22.log`).
2. Installed `C:\Users\ATD\AppData\Local\Programs\Agina POS\Agina POS.exe` — launched and verified identical startup log; window created.

## Installation (done on this machine)

- `Agina-POS-Setup-1.0.0.exe /S` → installed to `C:\Users\ATD\AppData\Local\Programs\Agina POS`
- Windows Start Menu shortcut «عجينة POS» + Desktop shortcut created and verified.
- User data separate from the code folder; uninstalling keeps the DB (`deleteAppDataOnUninstall: false`).

## Distribution note

The build is signed with electron-builder's default (no certificate). End users may see a Windows SmartScreen warning ("Windows protected your PC") on first run — choose "More info → Run anyway". Buying an Authenticode code-signing certificate would remove this for the restaurant deployment.
