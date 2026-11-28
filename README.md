# PhraseDock

Your best replies, ready in any desktop app. PhraseDock is a local, offline quick-reply library for Windows and macOS. No login, cloud service, AI, chat access, or keyboard recording.

Source: [yongman/phrasedock](https://github.com/yongman/phrasedock). Download Windows and macOS packages from [GitHub Releases](https://github.com/yongman/phrasedock/releases).

## Everyday use

1. Open PhraseDock, then return to the app where you are replying.
2. Press **Ctrl+Shift+Space** on Windows or **Cmd+Shift+Space** on macOS. You can also choose **Search replies** from the tray / menu bar.
3. Search by name, shortcut, category, or any phrase in a reply. Use **↑ / ↓** to select, **Enter** to confirm, and **Esc** to close.
4. A reply without variables is copied immediately. A reply with variables opens a form and a live preview. Fill required fields and confirm **Copy reply**.
5. Paste, review, and send in the original app.

Only final confirmation changes the clipboard. Searching, previewing, Escape, and closing on blur leave existing clipboard contents alone. PhraseDock copies plain text, including Chinese, English, line breaks, and emoji; it never pastes or sends for you.

Closing the manager keeps the tray application running. Choose **Quit PhraseDock** in the tray / menu bar to exit. The application opens the library on launch; it does not install a login item.

## Organize your replies

- Create, edit, duplicate, favorite, and delete templates. **Undo delete** restores up to 20 deletions during the current session.
- Manage built-in and custom categories. Removing a category leaves its templates uncategorized.
- Exact name and shortcut matches come first. Empty search shows favorites first, then recently used replies, then the remaining library.
- Use `{{称呼}}`, `{{delivery date}}`, or another variable name in reply text. Repeated names share one field. Set defaults and required flags in the editor.
- Change the global shortcut in Settings with an Electron accelerator such as `Alt+Shift+R`. Failed changes retain the previous registration and saved settings. The tray remains available if registration fails at startup.

## Back up and import

**Import & backup → Export JSON backup** saves the complete versioned library: template IDs, bodies, variables, categories, favorites, recent use, and settings. Keep backups somewhere you trust; they contain unencrypted reply text.

Choose a JSON or CSV file to preview it **before** changing the library. The preview lists valid entries, physical CSV line numbers with errors, and same-name conflicts, including duplicates within the import. For JSON, item numbers refer to template positions. Maximum file and library size is **5 MiB**, with **5,000 templates**, **100 categories**, and **100 variable definitions per template**.

Choose **Skip**, **Keep both**, or **Replace** when merging. Names are compared case-insensitively after Unicode normalization. Keep both adds a numeric suffix; Replace keeps the existing template ID. Category names are matched and reused. Valid CSV rows can be imported while invalid rows are skipped.

For a valid JSON backup, **Restore entire JSON backup** replaces all library data and preferences after explicit confirmation. Restoring normalizes `Command` / `Control` to the current platform; if that shortcut is unavailable, restore is rejected without changing data. Merging keeps current preferences. Importing clears delete-undo history. If the library changes after preview, preview the file again.

CSV uses UTF-8, an optional BOM, commas, and RFC-style quoted fields. Required headers are `name,body`; optional headers are `shortcut,category,favorite,variables`. Favorite accepts `true`, `false`, `1`, or `0`. Variables, if supplied, is a JSON array of `{ "name", "defaultValue", "required" }` objects. New placeholders default to required with an empty default.

```csv
name,body,shortcut,category,favorite
Welcome,"您好！Hello 👋
Thanks for reaching out.",hello,Customer care,true
Delivery,"Hi {{name}}, your order arrives {{date}}.",delivery,Delivery,false
```

See [examples/templates.csv](examples/templates.csv). Spreadsheet formulas and HTML remain literal text. Imported content is never executed.

## Development

Use **Node.js 24+** and npm. Setup downloads dependencies and Electron; the installed application needs no network.

```sh
git clone https://github.com/yongman/phrasedock.git
cd phrasedock
npm ci
npm run dev
```

The development renderer is restricted to `127.0.0.1:5173`. Main-process / preload changes require restarting the dev command. Production loads bundled files and blocks network connections. Development-only CSP allowances enable Vite's React refresh; they are absent from production.

```sh
npm run check       # lint, TypeScript, unit/integration tests, production build
npm run test:e2e    # actual Electron windows, IPC, dialogs, and system clipboard
npm run package:dir
```

On headless Linux with Electron's system dependencies and Xvfb:

```sh
xvfb-run -a npm run test:e2e
```

The Linux suite uses `--no-sandbox` for container compatibility; production windows always request Electron's renderer sandbox. Tests isolate data in temporary folders. Linux is a test host, not a supported release target.

The lockfile pins dependencies. Targeted minimatch overrides keep packaging-tool dependencies on patched versions; the production application bundles its own code without a glob-matching runtime feature.

## Build and release

```sh
npm run build
npx electron-builder --win --x64 --publish never        # run on Windows
npx electron-builder --mac --x64 --arm64 --publish never # run on macOS
```

PRs and pushes to `main` run lint, type checking, unit tests, a production build, Electron E2E on Linux, and unpacked native builds on Windows/macOS.

The `Release` workflow builds **Windows x64 NSIS `.exe` and `.zip`**, plus **macOS Intel and Apple Silicon `.dmg` and `.zip`**. It resolves the full tag ref to a commit SHA and pins both native builds to that commit. Before publishing, it fetches the tag again, rejects a changed commit, and requires all six exact, nonempty artifact filenames. It runs on a `v*` tag or manually with an existing matching version tag. `package.json` must match the tag without `v`. Manual reruns replace assets on that release.

New packages use filenames such as `PhraseDock-<version>-win-x64.exe` and `PhraseDock-<version>-mac-arm64.dmg`. The existing `v0.1.0` release and its `ParaseDock-*` assets retain their historical names. For the next release, update the package version and lockfile, merge the reviewed PR, then tag that commit with the matching new version and push the tag. There is no updater or runtime release check.

Windows packages are **unsigned**; macOS uses **ad-hoc signing without notarization** until distribution credentials are available. No signing secrets are required. Windows SmartScreen and macOS Gatekeeper can require a user override; enterprise policy can prohibit these apps. Installer execution, focus return, shortcut conflicts, tray behavior, and browser / WeChat / customer-service-client pasting require actual Windows/macOS acceptance before platform certification.

## Architecture and local data

- **Electron main** owns the clipboard, shortcut, tray, native dialogs, and local JSON file. Every IPC sender, command, import, and variable submission is validated.
- **Sandboxed preload** exposes typed actions and scoped subscriptions. Renderer code has no Node.js, arbitrary filesystem, shell, URL, or clipboard access.
- **React renderer** has a frameless search window and a separate manager. A shared TypeScript core handles search, variables, mutations, schema validation, and CSV.
- **Persistence** keeps `library.json` in the original profile directory: `%APPDATA%/ParaseDock` on Windows, `~/Library/Application Support/ParaseDock` on macOS, or `$XDG_CONFIG_HOME/ParaseDock` (normally `~/.config/ParaseDock`) on Linux. PhraseDock explicitly reuses this directory, including for new installations, so renaming the product does not hide existing templates or preferences. Saves flush a private temporary file then rename it. Corrupt data is preserved and reported on startup.
- **Focus return** hides search after copy/cancel. On macOS, explicit copy/cancel hides the app only when the manager is hidden; blur hides search alone so switching to the manager keeps it visible. Windows relies on foreground-window restoration. Focus is best effort without accessibility automation.

See [docs/architecture.md](docs/architecture.md) and [docs/manual-acceptance.md](docs/manual-acceptance.md).

### Rename compatibility

The bundle / installer ID remains `com.parasedock.desktop` to preserve upgrade identity. The profile directory and version-1 JSON backup schema remain compatible with existing installations; no files are moved or deleted. `PHRASEDOCK_DATA_DIR` overrides the profile directory, with `PARASEDOCK_DATA_DIR` retained as a fallback. Development accepts `PHRASEDOCK_DEV_URL` and the legacy `PARASEDOCK_DEV_URL`; both remain restricted to the documented loopback origin. Packaged E2E tests accept `PHRASEDOCK_EXECUTABLE`, with `PARASEDOCK_EXECUTABLE` as a fallback. When both forms are set, the `PHRASEDOCK_*` value takes precedence.

## License

MIT.
