## What changes for users

Describe the problem and how to reproduce the change with invented data. Keep real inputs and private file paths out of this public review.

## Checks

List what you ran and any checks you could not run.

- Run `npm ci --ignore-scripts` and `npm test`. Regenerate the app with `node build.cjs` after source changes.
- For comparison changes, verify that edited pixels under a mask cannot affect any output.
- For map changes, check the cell addresses and the downloaded diagram on synthetic images.
