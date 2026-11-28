# MVP validation

Validated on November 28, 2026 using Linux x64, Node.js 26.12.1, Electron 45.5.0, and Xvfb. Windows and macOS interactive acceptance remains separate.

| Command | Result |
| --- | --- |
| `npm ci` | Clean installation from the committed lockfile |
| `npx --no-install install-electron` | Electron runtime prepared before starting the Playwright test timeout |
| `npm run lint` | Passed, zero warnings |
| `npm run typecheck` | Passed |
| `npm test` | 54 tests passed across 4 files |
| `npm run build` | Renderer, main, and sandboxed preload built |
| `xvfb-run -a npm run test:e2e` | 14 real Electron tests passed |
| `npx electron-builder --dir --publish never` | Linux unpacked package built |
| `PARASEDOCK_EXECUTABLE="$PWD/release/linux-unpacked/parasedock" xvfb-run -a npm run test:e2e -- --grep "keyboard search\|holding Enter\|prototype-like\|manager stays visible\|import preview"` | 6 packaged application smoke and regression tests passed |
| `npm audit` and `npm audit --omit=dev` | No known vulnerabilities reported |
| `actionlint .github/workflows/ci.yml .github/workflows/release.yml` | Both workflows passed validation |

## Evidence covered

- Search exact-match ranking, Unicode normalization, category/body matches, favorites, recent-use ordering.
- Repeated Unicode variables, defaults, explicit empty values, required-field validation, literal replacement, and prototype-like names.
- Complete delete/undo, category deletion, duplicate naming, schema uniqueness and reference constraints.
- Atomic file persistence, restart recovery, corrupt-file preservation, validation failure without replacement.
- JSON round trip preserving every field; CSV BOM, CRLF, quoted commas/newlines/quotes, physical error lines, definitions, literal markup/formulas.
- Skip, Keep both, Replace, duplicates within a file, and category mapping.
- Shortcut rollback on conflicts and failed persistence; real OS registration conflict in Electron.
- Exact text and HTML clipboard preservation on cancel/preview, final Unicode copy, and asynchronous clipboard completion/failure.
- Native windows, initial search focus, arrows/Enter/Escape, variables, CRUD, duplicate/favorite/delete/undo, categories, settings, and restart.
- Native file dialog integration with deterministic paths; import preview, backup export, full restore confirmation, cancel, and stale-preview rejection.
- Rejected invalid IPC and management requests from search, no renderer Node globals, blocked external requests, and creating/searching/copying while offline.
- A held Enter opens a fully defaulted variable preview; five real repeated keydowns leave the OS clipboard untouched until release and a fresh press.
- Prototype-like variable names and explicit empty values preserve preview-to-clipboard equality across the context bridge and copy IPC.
- Search blur and explicit cancellation preserve the visible manager; unit tests cover macOS application hiding only on explicit dismissal with a hidden manager. CI additionally runs the manager visibility test on Windows and macOS.
- A CSV with 5,001 valid rows is blocked during preview and by main even if Apply is called directly. Skip/Replace reach exactly 5,000 templates while Keep both is blocked when it exceeds capacity. Persisted byte and category bounds share the same merge plan.
- Only 100 of 250 issue rows render while the summary retains all 250. The capacity error appears above the row table with corrective actions.
- Release tests use temporary Git repositories to prove full tag resolution despite a same-named branch, annotated/lightweight tag peeling, rejection of moved tags and mismatched versions, and rejection of each missing artifact, empty files, and unexpected filenames.

The E2E suite uses real windows, IPC, local files, global shortcut registration, and the OS clipboard. File dialogs are stubbed only to choose test files without manual interaction. Blur is emitted deterministically; native focus restoration and third-party client paste remain manual checks.

CI installs Electron's binary in a dedicated step with a five-minute preparation budget on Linux, Windows, and macOS. This prevents a cold download from exhausting the unchanged 45-second test timeout. Development tests set the application working directory and launch `.` rather than quoting an absolute Windows directory with a trailing backslash. Renderer error collection is initialized before startup, including when launch fails, and remains active across app restarts within a test. Native CI logs Electron startup and uploads failure traces for diagnosis.

## Visual QA

Browser plugin and image generation were unavailable, so regular Playwright drove Electron. There is no generated/approved raster concept to compare. The code-native specification is in `design.md`; screenshots were inspected with `view_image` at 1180 × 800, the 900 × 620 native minimum, and 730 × 590 search.

| Comparison point | Evidence and outcome |
| --- | --- |
| Layout | Sidebar, list/detail split, and search results retain their hierarchy; no horizontal overflow |
| Palette | White canvas, green accent, pale selection, and subtle dividers match design tokens |
| Typography | Explicit sizes on headings, controls, reply text, fields, and helper copy; readable Chinese/English text |
| Content and controls | Library, settings, search, and variable preview show the specified actions and keyboard hints |
| Spacing and containers | Shared gutters, control radius, row treatment, and preview padding stay consistent |
| Minimum-size behavior | List/detail scroll independently at 900 × 620; actions remain reachable |
| Interaction | Keyboard selection, required errors, live preview, final copy, and close state were observed |

A hover-triggered selection change when opening search was fixed; mouse movement no longer overrides the keyboard selection. A new-version clipboard API mismatch was fixed by awaiting the OS write before hiding. No material visual mismatch remains against the code-native specification. No copy diff against an approved image is claimed.

## Remaining native acceptance

This session did not execute Windows installers or macOS packages, paste into WeChat/customer-service clients, test hardware keyboard shortcuts on those systems, or certify their focus/tray behavior. CI configures native builds; release packaging and uploads run after the reviewed version tag is pushed. Follow `manual-acceptance.md` on both target systems.
