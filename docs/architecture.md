# Architecture

ParaseDock has no backend. Its only persistent application data is a validated JSON library on the local device.

```mermaid
flowchart LR
  OS[Global shortcut / tray] --> Main[Electron main]
  Search[Search + variable preview] <-->|Typed IPC| Preload[Isolated preload]
  Manager[Library + import preview] <-->|Typed IPC| Preload
  Preload <--> Main
  Main --> File[Atomic library.json]
  Main -->|Final confirmation only| Clipboard[System clipboard]
  Main --> Dialog[Native file dialogs]
```

## Responsibilities and security

`src/core` has no Electron dependency. It defines the strict version-1 schema, immutable mutations, Unicode-aware search ranking, variable rendering, and import/export transformations. Main and renderer share the exact variable renderer; main always recomputes final text from persisted template data.

`src/main` owns two BrowserWindows. Search is frameless and always on top while visible. Both use `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and `webSecurity: true`. Neither permits webviews, navigation, popups, or permissions. Preload is bundled as CommonJS to work in Electron's sandbox.

Each IPC checks the sender is a known window, its main frame, and the exact bundled document (or exact loopback development URL). Management mutations and import/export additionally require the manager window. Zod validates inputs. No channel accepts a shell command, arbitrary filename, URL, raw clipboard text, or caller-defined channel.

Renderer requests a copy using only a template ID and values. Main validates required fields, persists recent use, awaits the OS clipboard write, then hides search. A single-copy guard prevents overlapping submissions. Clipboard failures are returned to the UI without hiding search. Cancel, blur, selection, and preview never write the clipboard. Production code never reads it.

## Offline boundary

Production assets and fonts are local. CSP sets `connect-src 'none'`, with no inline scripts, external assets, objects, or frames. The Electron session cancels non-local requests independently. Permissions are denied. There is no telemetry, updater, remote script, AI client, keyboard hook, chat reader, auto-paste, or auto-send.

The app registers one OS accelerator without capturing arbitrary keystrokes. Development permits its own loopback origin and websocket for Vite. Package installation, CI, and downloading installers use the network outside the installed application's runtime.

## Transactions and recovery

Mutations are synchronous in main, serializing file and recent-use writes. Saves validate references and unique IDs/names, bound serialized size, write a same-directory temporary file with private permissions, fsync it, and rename over the destination. Startup refuses corrupt data without reseeding over it. A crash can leave an unreferenced temporary file; startup reads only `library.json`.

This provides atomic replacement, not a database journal or device-failure protection. Keep external JSON backups. Data is plaintext under the OS account; encryption is outside the MVP.

A shortcut change registers the candidate before unregistering the old accelerator. Conflict leaves persistence and the active registration unchanged. Persistence failure unregisters the candidate. Success releases the old key. Startup failure retains the desired setting and exposes a persistent error with tray fallback.

Undo holds at most 20 deleted templates and positions in memory, ending on exit/import. Restoring maps deleted categories to Uncategorized and suffixes names that were reused. Category deletion preserves templates.

## Imports

Main's native dialogs select regular files up to 5 MiB. CSV supports quoted newlines, commas, escaping, BOM, CRLF, and physical starting line numbers. Invalid records are reported and excluded. JSON validation is atomic: invalid backups yield no importable rows.

Each preview has a random, single-use token bound to the library state. Main retains parsed rows; renderer cannot forge them or inject paths. Intervening library changes, including recent use, invalidate previews. Cancellation leaves state intact.

Merge reuses categories by normalized name and handles existing and within-file conflicts. Full restore requires UI confirmation, restores all version-1 fields, and adapts Command/Control for the target OS. Shortcut conflict rejects restore without data loss.

## Release boundaries

CI validates source, tests, and native unpacked builds. Release validates its tag against the package version, builds on native hosted runners, collects both platforms, then publishes. Build jobs have read-only access; only publish has `contents: write`. Windows is unsigned; macOS explicitly uses ad-hoc signing with hardened runtime and notarization disabled, requiring no certificate. Manual dispatch names an existing tag.

A Linux test or native package build does not imply native runtime acceptance. See the manual acceptance guide.
