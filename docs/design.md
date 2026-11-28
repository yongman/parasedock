# Interface design

A quiet green navigation rail, white working area, readable reply rows, and a split list/detail layout. Search is a compact keyboard surface with one prominent input and stable result rows.

| Token | Value |
| --- | --- |
| Background | `#ffffff` |
| Sidebar | `#f6f8f5` |
| Text | `#24352f` |
| Muted | `#78827d` |
| Accent | `#286a52` |
| Selected row | `#edf5f0` |
| Dividers | `#e5eae6` |
| Control radius | 7 px |
| Page gutter | 36 px |
| Font | Local system UI, no downloaded fonts |

Buttons, labels, navigation, result rows, previews, and banners share one CSS system. There are no marketing sections or decorative images. The reply mark and small icons are code-native vectors.

Manager starts at 1180 × 800 with a native 900 × 620 minimum. Search is 730 × 590. Smaller layout rules support scaling/accessibility; desktop is the release target.

Image generation and a Browser plugin were unavailable in the development session. No generated or user-approved raster concept is claimed. These tokens and layout are the explicit design specification. Visual QA uses actual Electron/Playwright screenshots to check layout, hierarchy, palette, typography, wrapping, controls, search, and preview.
