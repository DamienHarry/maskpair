# MaskPair

**Draw a rectangle once to cover both screenshots. See what changed outside it.**

[Try the checkout example](https://damienharry.github.io/DamienHarry/demos/maskpair/) · [Explain a shift](https://damienharry.github.io/DamienHarry/demos/maskpair/#shift) · [Download the offline app](./index.html) · [简体中文](./README.zh-CN.md)

[![Two checkout screenshots. The email area is covered on both. Shipping changes from free to $6, bringing the total from $48 to $54.](docs/en.png)](https://damienharry.github.io/DamienHarry/demos/maskpair/)

A checkout test fails. The receipt address is different, shipping is no longer free, and the total changed. You want to show the last two changes in a bug report without sharing either address.

## Try it in a minute

1. Open the [demo](https://damienharry.github.io/DamienHarry/demos/maskpair/), or open [index.html](./index.html) on GitHub, choose **Download raw file** and open the saved HTML. No server, account or browser extension is needed.
2. The built-in pair is fictional. A shared rectangle covers the receipt details. The remaining **540 changed pixels** are in two regions, shipping and total. Use **J** and **K** to step between them.
3. Switch to **Swipe** to compare the two amounts. Back in **Side by side**, draw over the total in either image. The other image gets the same block. Only the shipping change remains. Use **Ctrl/⌘ + Z** to undo.
4. Select **Export** and inspect both full-size previews before sharing. The combined PNG places the screenshots next to each other. Separate PNGs keep the original dimensions. The Markdown and JSON summaries contain only settings, dimensions and aggregate counts.

For your own pair, open or drop two matching PNGs, or paste them one at a time. Check the A/B order and swap if needed. **Masks** also accepts integer coordinates measured from the top left. Save a layout to reuse the rectangles and comparison settings at the same resolution.

## Report the location without sharing a screenshot

Choose **Change map**. The example marks six cells of a 16 × 10 grid. Select **O7 → Locate on both images** to highlight part of the shipping change on your own copies. Press **Esc** to hide the locator. Only the on-device locator shows exact pixel bounds.

![Six cells near the lower right of the order changed. No screenshot appears in this map.](docs/change-map.svg)

- Share a PNG or SVG diagram, a Markdown list, or the small JSON map. All four use the same grid. A dot means at least one visible change. An unmarked cell may contain covered pixels.
- The map stores the grid size and relative addresses in reading order. It omits image pixels, input dimensions, masked rectangles, filenames and exact counts of changed pixels. **A location pattern can still reveal a layout.** Review it before posting.
- Grid columns run from A on the left, rows from 1 at the top. Columns and rows are capped at 16 and 10. An axis is subdivided only if each resulting cell spans at least 32 source pixels along that axis. Very small images may have a single cell. The grid is separate from the finer navigation regions.

## Did the page move, or did the content change?

[Open the shifted example](https://damienharry.github.io/DamienHarry/demos/maskpair/#shift) or select **Shift check → Try a shifted pair**. The second receipt moved **6 px right and 4 px down**. Shipping and the total also changed.

[![Comparing the same visible area. At original positions 18,843 pixels differ. After accounting for the translation 540 remain in six grid cells.](docs/shift-en.png)](https://damienharry.github.io/DamienHarry/demos/maskpair/#shift)

- **Original positions** and **After alignment** both use 450,152 common pixels. Another 8,348 visible pixels would cross an edge or a mask and are left out of **both** diagnostic counts.
- Select a remaining cell, such as **O7**, then **Locate on both images**. The corresponding rectangle starts at (770, 324) in A and (776, 328) in B. This navigation aid does not move a mask.
- A shift can itself be a bug. **The original count of 18,843 still controls CI.** The check never edits the screenshots. The [diagnostic JSON](docs/shift.json) and Markdown contain counts, offsets and grid locations. They can reveal a page layout.

The check looks for **one integer translation up to 16 px per axis**. It samples high-contrast corners in both masked images, away from borders and masks. Matches must be spread out, beat competing offsets and agree in both directions. A candidate must retain at least 75% of the visible area and remove at least half the differences there. The grids use coordinates in A. [Read the method and limits](docs/shift.md) for the exact rules.

Flat colors, repetitive lists, moving panels, different zoom levels and font changes can leave too little evidence. No estimate does not establish that the layout stayed in place. Always cover sensitive information at **both** positions before sharing pictures.

## What the comparison means

| Item | How it works |
| --- | --- |
| Shared masks | The union of the rectangles is covered in both copies before any pixel or neighboring-edge checks. Overlaps count once. |
| Changed pixels | [pixelmatch 8](https://github.com/mapbox/pixelmatch) compares the covered copies with a default color threshold of 0.10. Likely anti-aliasing changes are ignored unless enabled. |
| Percentage | Changed pixels divided by visible pixels. Fully covered images cannot yield a meaningful comparison. |
| Change regions | Neighboring occupied 12 × 12 px tiles are grouped for navigation. Bounds can include unchanged pixels. The editor outlines the selected region when more than eight exist. |
| Pictures | The three single-image exports are opaque PNGs. The comparison sheet may shrink large images. Guides, editable mask layers and source filenames are omitted. |

The browser app accepts static non-interlaced PNGs of the same size, up to 24 MiB per file, 8,192 pixels per side and 8,388,608 pixels per image. It handles up to 128 rectangles. Replacing the images resets the layout. Transparent pixels are composited onto white. Browser and CLI decoding can differ slightly with transparency and embedded color profiles. Use one environment for repeatable pixel budgets.

### Privacy limits

**Check both entire images.** A mask covers the same coordinates on each side. It cannot find personal information or follow moved text. Include a margin for glyphs and shadows. A layout reveals dimensions and mask positions, and timing or count data may be identifying. Even the changes PNG contains a faint view of the visible area.

The page works without network access. The original images remain in tab memory to allow undo while editing. Clear the session or close the tab when finished. Saving the application includes the built-in example and program, never your current session. A static PNG export is flattened, but anything you left visible is still visible. Keep original files out of issue reports.

## Check a UI in CI

The optional command-line tool uses Node.js 22.12+ and the pinned PNG decoder. Run inside this repository.

```sh
npm ci --ignore-scripts
node maskpair.cjs examples/before.png examples/after.png --layout examples/layout.json --max-changed 540
node maskpair.cjs examples/before.png examples/after.png --layout examples/layout.json --markdown
node maskpair.cjs examples/before.png examples/after.png --layout examples/layout.json --out compare-output
```

The example covers 15,088 of 475,200 pixels. It returns 0 with a budget of 540 and 1 with a budget of 539. Invalid inputs or an entirely covered image return 2. A failed budget still produces the requested report. The default is counts on stdout. `--out` creates a **new** folder containing three flattened PNGs, `summary.json` and `summary.md`. Using `--out` without masks needs the explicit `--allow-unmasked` switch. Review unmasked areas before publishing CI artifacts.

To publish a coarse map as the only artifact, use a fresh directory.

```sh
node maskpair.cjs examples/before.png examples/after.png --layout examples/layout.json --map-only map-output
```

This writes `change-map.svg`, `change-map.md` and `change-map.json`. Standard output contains the map instead of the pixel summary. The map can be generated without masks, and cannot be combined with `--out` or `--allow-unmasked`. `--max-changed` still applies to the precise visible-pixel total.

The [example layout](examples/layout.json) uses `[x, y, width, height]` rectangles. Width and height are positive. Coordinates are integral source pixels. The top and left are included, the lower and right boundaries excluded. Layouts must be UTF-8 JSON up to 64 KiB and match the image dimensions.

### Diagnose a noisy screenshot check

```sh
node maskpair.cjs examples/before.png examples/shifted.png --layout examples/shifted-layout.json --shift --markdown
```

Drop `--markdown` for JSON. Adding `--max-changed 540` to this shifted example intentionally exits 1. The budget uses the original 18,843 changed pixels. Use `--shift` separately from `--out` or `--map-only`. The original masked exports and the location-only map remain unchanged.

## Combine checks in one review

Check the 540 changed pixels against a 600-pixel limit. Use the default counts JSON to leave out screenshot pixels and grid locations. Open the `maskpair-counts/1` file in [BuildSlip](https://github.com/DamienHarry/buildslip) on its own or with the other reports from the same run.

```sh
node maskpair.cjs examples/before.png examples/after.png --layout examples/layout.json > pixels.json
```

## Develop

```sh
npm ci --ignore-scripts
node build.cjs
npm test
```

The build inlines the editor, [synthetic PNG fixtures](examples/shop.html), license notices and the comparison engine into `index.html`. Tests check the published HTML, invalid inputs, comparison budgets, output file structure, 900 generated pairs and 240 irregular grid sizes. The shift suite also compares memory-bounded stripe processing to an independent full-frame reference. Run `node tools/shift-example.cjs --check` to verify the synthetic translation. One property test changes all bytes in covered areas and checks that the output rasters, counts, region bounds and change map do not change. Another verifies that changes inside the same grid cells yield identical diagrams even when the original colors and image sizes differ.

For optional UI tests, install Python Playwright and Chromium, then run `python browser_test.py`. Use `CHROMIUM_PATH` for an existing browser executable. The fixture serves only the local build from memory.

Chromium is the default. Install the other Playwright engines with `python -m playwright install firefox webkit`. Set `TEST_ENGINE` to `firefox` or `webkit` to run the same offline suite in each engine. These are development checks only.

[Contributing](CONTRIBUTING.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY.md). Pixel comparison by Mapbox's pixelmatch under ISC. PNG decoding for the CLI by pngjs under MIT.
