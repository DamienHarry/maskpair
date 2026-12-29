# Third-party notices

## pixelmatch 8.0.0

The browser app and Node CLI compare the two **already covered** pixel buffers with [Mapbox pixelmatch](https://github.com/mapbox/pixelmatch/tree/v8.0.0). Its [ISC license and copyright notice](vendor/PIXELMATCH-LICENSE) are included in this repository and embedded in the single-file application.

- Upstream tag `v8.0.0` at `cf7031eac5c0b617ad95225074fd869616c51b65`.
- [Published npm source](https://registry.npmjs.org/pixelmatch/-/pixelmatch-8.0.0.tgz). Archive integrity `sha512-cIqOLfh5k52us715qf3B3+kTOxZv+WDv77HN7xokLScYQGYQHi4m/ynoDIPpvF2LvCyUJGyvzY64i0QCXtzu1g==`.
- The unpacked `index.js` is stored unchanged as `vendor/pixelmatch.mjs`. SHA-256 `5b8583627704b4e1fe4fea472c283c8ca03d10ae4c94e5e029ea3b271a998ee6`.
- The build replaces the ES module export with a function inside the inline script. No third-party download is made when the page opens.

## pngjs 7.0.0

The optional Node CLI and its integration tests use [pngjs](https://github.com/pngjs/pngjs) to read and write PNGs under the [MIT license](https://github.com/pngjs/pngjs/blob/main/LICENSE). The dependency is installed from the integrity-pinned lockfile and does not ship in the HTML application.

## Original work

MaskPair's two-image editor, mask union and raster replacement, review layout, region navigation, export formats, synthetic shop, command-line interface and tests are original to this project. See the [MIT license](LICENSE).
