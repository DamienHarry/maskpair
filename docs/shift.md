# How the shift check works

[Run the browser example](https://damienharry.github.io/DamienHarry/demos/maskpair/#shift) · [Expected report](shift.json) · [Source](../src/core.mjs)

Suppose a screenshot changed at nearly every text edge. How much of that change would remain if a single common displacement were taken into account? This is a diagnostic question. The original image comparison and its exit code stay authoritative.

## 1. Gather evidence in both directions

Coordinates are physical PNG pixels with the origin at the upper left. A vote for (6, 4) means that a feature at (x, y) in A appears at (x + 6, y + 4) in B.

1. Work only on the two flattened copies made by MaskPair. Replace covered pixels with the same opaque fill **before** looking for features.
2. Divide the image into 32 × 24 buckets. In each, keep the strongest corner whose horizontal and vertical RGB changes each reach a summed difference of 78. Skip points within 19 pixels of an edge or mask, covering the search radius of 16 plus a 3-pixel margin.
3. At each integer offset in the search square, check 17 fixed samples per corner. Each RGB channel at each sample must agree within 8 levels. Repeated patches can vote for more than one offset, so the runner-up matters.
4. Require at least 12 votes, a lead of at least four votes and 15% of all anchors, and support in four of 16 broad zones spanning multiple rows and columns. Trim 10% of matches at each end of each axis. The remaining span must reach 35% of each image dimension.
5. Ordinarily at least 60% of the anchors must agree. A strict majority is enough when at least 100 anchors agree across 12 or more zones and the vote count is at least 10 times the runner-up.
6. Repeat from B to A. Both passes must independently succeed and give opposite offsets.

The report gives supporting and total anchor counts, the runner-up, the number of occupied zones and whether the spread check passed. These counts describe this pair. They are not calibrated probabilities.

## 2. Compare equal areas

For a candidate displacement `d`, keep position `p` only if both `p` and `p + d` are inside the frame and outside every mask. The mask layout is shared. For every kept position, compare the same A pixel twice.

| Count | Pair |
| --- | --- |
| `unshifted` | A(p) and B(p) |
| `residual` | A(p) and B(p + d) |

Both passes use the layout’s threshold and anti-alias setting. Excluded pixels have the same opaque fill in every copy. To limit working memory, the comparison uses horizontal strips with a two-row overlap for pixelmatch’s neighbor checks. Overlap rows provide context and are counted once. Both maps refer to A’s coordinate grid. The B locator applies the offset and clips the rectangle to the valid frame.

Report an estimate only if at least **75%** of the originally visible area remains and at least **half** the common-area differences disappear. Small content movement, repetitive patterns, rescaling, independent panels or a font change can defeat the estimate. A single large panel may dominate it. A shift alone does not establish the cause.

## 3. Read the status

| Status | Meaning |
| --- | --- |
| `estimated` | Both directions agree and the common-area checks pass. |
| `unchanged` | No visible differences at this threshold. |
| `stationary` | Both directions favor zero displacement. |
| `sparse` | There are too few usable corners. |
| `ambiguous` | Support, spatial spread or agreement is insufficient. |
| `overlap` | Too little common area remains. |
| `weak` | The proposed shift explains too little of the difference. |
| `covered` | No visible pixels. The CLI rejects this input. |

Without an estimate the field is `null`. Keep reviewing the **original** diff.

## Reproduce the checkout case

Run these commands in the repository root with Node.js 22.12 or newer.

```sh
npm ci --ignore-scripts
node tools/shift-example.cjs --check
node maskpair.cjs examples/before.png examples/shifted.png --layout examples/shifted-layout.json --shift
npm test
```

The synthetic second receipt is copied six pixels right and four down, filling the exposed edges with white. Its layout covers both receipt addresses. The common area contains 450,152 pixels. The raw comparison reports 18,843 changes. The diagnostic goes from 92 affected cells to six, with 540 differing pixels remaining.

Tests include a whole-frame comparison against translated masks, positive and negative offsets, changing every covered region, periodic patterns, different motions in two halves and a single moving icon crossing four zones. Only synthetic data is checked in.
