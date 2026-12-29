# Contributing

Reproduce issues using the fictional shop or small invented PNGs. Do not attach real screenshots, private filenames or unreviewed CI artifacts. Include the browser or Node version, image dimensions, comparison settings and the expected visible-pixel count.

Edit files in `src/` and regenerate `index.html` with `node build.cjs`. Use `npm ci --ignore-scripts` followed by `npm test`. For UI changes run `python browser_test.py` with Playwright and Chromium installed. Check both languages and a narrow screen.

For changes to the comparison engine, test that changing only the hidden source pixels does not affect any exported raster, summary, region or change map. Keep map renderers independent of the source rasters and test that only the relative cell addresses affect their output for a fixed grid. Preserve the third-party attribution, version and integrity notes when reviewing a dependency update. The browser app should remain a single local file with no external requests.
