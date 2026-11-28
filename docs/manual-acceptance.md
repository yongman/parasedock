# Native acceptance checklist

Run on Windows 11 x64 and macOS Intel / Apple Silicon using actual release packages. Record OS, package, app/client versions, observed result, and screenshots. These need an interactive desktop and are not replaced by Linux tests.

| Area | Procedure | Expected result |
| --- | --- | --- |
| Install | Install `.exe` / mount `.dmg`; launch unsigned package | Opens after OS confirmation; tray / menu bar appears |
| Rename upgrade | Save custom templates, categories, favorites, recent use, and settings in the existing ParaseDock release; quit it, install PhraseDock, and launch twice | PhraseDock branding appears in windows and tray / menu bar; original library and preferences remain in the `ParaseDock` profile without a fresh library or second installer identity |
| Keyboard | Focus browser textarea; default shortcut; `hello`; arrows; Enter | Search focused; text copied; panel closes; original app regains focus where OS permits |
| Clients | Repeat in WeChat and a customer-service desktop client | Paste delivers identical plain text in supported inputs |
| Variables | `delivery`; one 称呼 field; Friday default; blank required field; fill and Enter | No early clipboard write; final text equals preview with every occurrence replaced |
| Unicode | `中文 English 👩🏽‍💻`, LF/CRLF, commas, quotes | Preview, clipboard, backup, restored data, and paste preserve contents |
| Cancel | Seed text and separately image clipboard; Escape from search/preview or blur | Every clipboard format unchanged; blur setting respected |
| Focus | Invoke with manager open, from another desktop, repeatedly | Window toggles; focus returns best effort; no automatic input/send |
| Conflicts | Reserve candidate in another app; save in Settings; start with default taken | Clear error; old settings/registration preserved; tray search available |
| Persistence | Modify shortcut, category, body, variables, favorites; copy; quit and restart | All fields and recent use survive; saved shortcut works |
| CRUD/undo | Create/edit/duplicate/delete/undo; rename/delete category | Full template restored; category deletion keeps templates |
| Cross-OS backup | Export on Windows; restore on macOS and reverse | Data preserved; Command/Control adapted; shortcut conflict rejects without data loss |
| CSV | Invalid names/favorites/quotes and duplicate names in multiline CSV | Preview gives physical line numbers, valid count, errors; nothing changes before confirm |
| Policies | Import separately with Skip / Keep both / Replace | Existing preserved / numeric suffixes / existing ID updated |
| Restore | Leave full-restore confirmation unchecked; then cancel | Restore disabled; data intact |
| Offline | Disconnect network; create/search/copy/restart/export/import | All core features work without account or remote assets |
| Lifecycle | Close windows; tray search; start twice; Quit | Tray remains; second launch reuses instance; Quit unregisters shortcut |

Desktop inputs must accept plain-text paste. Phone-hosted WeChat mini programs are outside scope; desktop mini programs are covered only when inputs accept paste.
