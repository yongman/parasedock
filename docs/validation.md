# MVP validation

Validated on November 28, 2026 using Linux x64, Node.js 26.12.1, Electron 45.5.0, and Xvfb. Windows and macOS interactive acceptance remains separate.

| Command | Result |
| --- | --- |
| `npm ci` | Clean installation from the committed lockfile |
| `npx --no-install install-electron` | Electron runtime prepared before starting the Playwright test timeout |
| `npm run lint` | Passed, zero warnings |
| `npm run typecheck` | Passed |
| `npm test` | 62 tests passed across 4 files |
| `npm run build` | Renderer, main, and sandboxed preload built |
| `xvfb-run -a npm run test:e2e` | 18 real Electron tests passed, including rename compatibility |
| `npx electron-builder --dir --publish never` | Linux unpacked package built |
| `PHRASEDOCK_EXECUTABLE="$PWD/release/linux-unpacked/phrasedock" xvfb-run -a npm run test:e2e -- --grep "keyboard search\|holding Enter\|prototype-like\|manager stays visible\|import preview\|legacy data override\|renamed application\|renders library"` | 11 packaged application smoke and regression tests passed |
| `npm audit` and `npm audit --omit=dev` | No known vulnerabilities reported |
| `actionlint .github/workflows/ci.yml .github/workflows/release.yml` | Both workflows passed validation |

## PhraseDock rename validation

The rename was checked on November 28, 2026 in the Linux environment above. Loading the original package metadata in Electron 45.5.0 confirmed the old application name and default profile were `ParaseDock` and `<appData>/ParaseDock`. Both development and packaged tests then loaded a pre-existing library from that directory, checked the new application name, and reopened it twice without changing the library bytes or creating a `PhraseDock` profile. Existing template text, favorites, and shortcut / blur settings were preserved. A separate restart test verified the legacy `PARASEDOCK_DATA_DIR` override.

The full 18-test development suite and 11 selected packaged tests passed with the renamed preload bridge. Window titles, library and search branding, and settings copy displayed PhraseDock. Screenshots at 1180 × 800, 900 × 620, and 730 × 590 showed no horizontal overflow; page-error collection remained empty. The flow exercised was library → Settings → library → quick search → variable preview, alongside the existing copy, import, export, and persistence checks. Browser plugin not available; validation used the repository's Electron Playwright suite.

The 62 unit tests passed, including release validation for all six `PhraseDock-*` artifacts. Lint, TypeScript, the production build, Linux unpacked packaging, workflow validation, and `git diff --check` passed. The remaining old names are intentional profile / installer identities, compatibility aliases, regression fixtures, and historical release documentation. Windows/macOS installer upgrades and native tray / menu bar behavior still require the rename-upgrade row in `manual-acceptance.md`.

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

## Duplicate-heavy import responsiveness

The shared merge planner counts the final templates and categories under the selected policy before allocating IDs, cloning templates, or serializing the merged library. Skip ignores categories on skipped rows; Replace retains the last row's body and the existing template ID. Keep both uses an increasing suffix cursor for each normalized, truncated name prefix and checks occupied names, including explicit suffixes appearing earlier in the file. Prefix keys preserve whitespace before the suffix so distinct truncated names do not accidentally share a cursor.

Both measurements below start with the three default templates and select Keep both. The CSVs contain a header and 4,997 or 5,001 `Same,text` rows with a final newline (49,980 / 50,020 bytes). Parsing is excluded from the isolated planner measurement. The original planner at `a1432ea` was bundled with the same local dependencies and measured once per input; the optimized planner used three warmups followed by 15 samples.

| CSV rows | Final template count | Original planner | Optimized planner median / max |
| --- | --- | --- | --- |
| 4,997 | 5,000, accepted | 4,650.4 ms | 49.5 / 66.4 ms |
| 5,001 | 5,004, rejected | 4,374.0 ms | 1.6 / 5.1 ms |

Real Electron tests dispatch the conflict select's change event, observe the rendered result, and record a 20 ms renderer heartbeat. Each test changes Skip → Keep both → Replace → Keep both. The table reports the two Keep both transitions; all Replace transitions also passed.

| CSV rows | Development preview / maximum heartbeat gap | Packaged preview / maximum heartbeat gap |
| --- | --- | --- |
| 4,997 | 132.3–143.3 / 153.5 ms | 134.6–160.7 / 172.9 ms |
| 5,001 | 20.2–23.4 / 33.6 ms | 18.5–18.6 / 30.4 ms |

The regression bounds are 1,000 ms for the rendered preview and 500 ms for the maximum heartbeat interval. The valid batch is applied and verified to contain exactly 5,000 templates, ending at `Same (4997)`. The invalid batch disables Apply, rejects a direct main-process apply attempt, and leaves the original three templates intact. No Worker or new dependency is involved; preview and application still call the same planner.

Unit regressions additionally enforce a linear normalization-call budget for the near-limit batch, prove that template/category overflow calls neither ID allocation, cloning, nor serialization, and cover explicit suffixes, Unicode-equivalent names, shared truncated bases, whitespace before suffixes, and duplicate-heavy Skip/Replace semantics.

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
