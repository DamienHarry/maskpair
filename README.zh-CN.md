# MaskPair · 双图同步遮挡与对比

一次框选，同时遮住前后两张截图中的同一区域。只比较剩余像素，导出可放进问题报告的对比图。

[打开示例](https://damienharry.github.io/DamienHarry/demos/maskpair/) · [位移示例](https://damienharry.github.io/DamienHarry/demos/maskpair/#shift) · [单文件离线版](./index.html) · [English](README.md)

[![两张虚构订单中，收件人区域已遮挡。运费从免费变为 6 美元，总价从 48 变为 54 美元。](docs/zh-CN.png)](https://damienharry.github.io/DamienHarry/demos/maskpair/)

## 先核对一张虚构订单

在 GitHub 打开 `index.html`，下载原始文件并在浏览器里打开。不需要服务器、账号或扩展。

1. 两张图的收件人不同，同一位置已经遮住。运费从免费变为 6 美元，总价从 48 变为 54 美元。按 **J**、**K** 逐处查看 2 个变化区域，合计 540 个可见变化像素。
2. 选择「滑动对比」，拖动分隔线查看两个金额。回到「并排」，在任意一张图上拖框遮住总价，两边都会出现色块。此时只剩运费变化。按 Ctrl 或 ⌘ + Z 撤销。
3. 点击「导出」，选「之前 1:1」和「之后 1:1」检查遮挡。并排图适合贴到问题报告中。单张 PNG 保留原始尺寸。Markdown 和 JSON 只含统计、图像尺寸及比较设置。
4. 打开自己的两张 PNG，也可拖入或逐张粘贴。核对 A 和 B 的顺序。点击遮挡数量按钮可以输入精确坐标、保存布局，或把布局用于同尺寸截图。

## 只反馈变化位置

点「变化位置图」。示例中 16 × 10 的网格有六格发生变化。选中 `O7`，点击「在两图上定位」，可在本机的两张图上看到运费变化的一部分。按 Esc 隐藏定位框。像素坐标只在本机定位时显示。

![位置图标出了订单右下方有变化的六个格子，图中没有订单截图。](docs/change-map-zh-CN.svg)

- 可下载 PNG、SVG、Markdown 或 JSON。四种格式使用同一组格子。圆点表示至少有一处可见像素发生变化，空格内也可能有遮挡。
- 文件只记录网格大小和相对位置，省略原图像素、图片尺寸、遮挡矩形、文件名和精确像素计数。**分布仍可能透露界面布局，请在公开前核对。**
- 列从左边的 A 开始，行从顶部的 1 开始。最多 16 列、10 行。只有在拆分后每格沿相应方向至少有 32 个像素时，才会继续细分。小图可能只有一格。这个网格独立于本机逐处查看时的精细分组。

## 页面挪了几像素，内容到底改了哪里

[打开位移示例](https://damienharry.github.io/DamienHarry/demos/maskpair/#shift)，或选择「位移检查 → 试用位移示例」。第二张订单向右平移 6 像素、向下平移 4 像素，运费和总价也有变化。

[![在共同可见区域里，变化像素从 18,843 个减少到 540 个。两张网格图显示变化位置。](docs/shift-zh-CN.png)](https://damienharry.github.io/DamienHarry/demos/maskpair/#shift)

- 除了两张图统一的遮罩，另有 8,348 个像素在位移后会越界或碰到遮罩。两次复算都会排除它们，使用相同的 450,152 个像素位置。
- 选中剩余的 `O7`，点击「在两图上定位」。定位框左上角在 A 图是 (770, 324)，在 B 图是 (776, 328)。定位框不能用于遮挡隐私。若敏感信息移动过，请把两处都盖住。
- 位移本身可能就是布局问题。**预算始终使用原始的 18,843 个变化像素。** 对齐只用于分析，不修改图片或遮罩。[位移报告](docs/shift.json)不含截图像素，仍会透露尺寸、偏移和大致布局。

每个方向只检查 ±16 像素内的整数平移。两次反向查找必须相互吻合，匹配点也要足够分散。至少保留原可见区的 75%，且对齐后差异减少一半以上时才报告位移。重复列表、大面积纯色、单独滚动的面板、缩放和字体差别可能让估算失败。无法估计也可能存在位移。[查看计算细节与限制](docs/shift.md)

## 原理与限制

- 两张图必须同宽、同高。支持静态非隔行 PNG。每张不超过 24 MiB，单边不超过 8,192 像素，总计不超过 8,388,608 像素。每组最多 128 个矩形。更换截图会清空旧布局。
- 工具先在两份副本里用不透明深色替换遮挡区，重叠部分只统计一次，再用 [pixelmatch](https://github.com/mapbox/pixelmatch) 比较。透明内容合成到白底。默认阈值为 0.10，跳过可能由抗锯齿造成的差异。
- 变化比例的分母是可见像素数。相邻的 12 × 12 像素网格用于汇总变化区域，定位框内可能含未变化像素。区域超过 8 个时仅标出当前区域。整张图都被遮住时不输出对比结论。
- 浏览器和命令行对透明像素、色彩配置文件的处理可能略有差异。像素预算应在同一环境下比较。

**请在分享前逐张检查。** 工具不会自动识别个人信息，也不会追踪移位后的字段。请给文字、阴影留足边距。常规截图导出会保留未遮挡的信息，差异图也含可见区域的淡色背景。布局文件包含遮挡位置。界面里的边框、编号和可编辑图层不会写进 PNG。

应用不上传图片，不保存会话。为了支持撤销，编辑期间原始像素仍在当前标签页的内存中。完成后请清空会话或关闭页面。下载的应用只含程序和内置示例。不要把原图上传到公开问题中。

## 在命令行重复检查

使用 Node.js 22.12 或更新版本。浏览器版无需安装依赖，命令行需要安装锁定版本的 pngjs。

```sh
npm ci --ignore-scripts
node maskpair.cjs examples/before.png examples/after.png --layout examples/layout.json --max-changed 540
node maskpair.cjs examples/before.png examples/after.png --layout examples/layout.json --markdown --zh
node maskpair.cjs examples/before.png examples/after.png --layout examples/layout.json --out compare-output
```

示例遮挡 15,088 像素，可见 460,112 像素。允许 540 个变化时返回 0，改成 539 就返回 1。输入无效或完全遮挡时返回 2。默认只打印汇总。`--out` 会新建目录，写入三张不透明 PNG 和两份摘要，拒绝复用已有目录。没有任何遮挡时，使用 `--out` 需要显式指定 `--allow-unmasked`。

只准备公开位置图时，请指定一个新目录。

```sh
node maskpair.cjs examples/before.png examples/after.png --layout examples/layout.json --map-only map-output --zh
```

该命令仅写入 `change-map.svg`、`change-map.md` 和 `change-map.json`，标准输出也只含位置图数据。无需设置遮挡即可使用。不能与 `--out` 或 `--allow-unmasked` 同时使用。像素上限 `--max-changed` 仍按精确变化数量检查。

[布局示例](examples/layout.json) 的矩形顺序是 `[横坐标, 纵坐标, 宽度, 高度]`。原点在左上角。四项都是整数像素，包含左、上边界，不含右、下边界。文件须为 UTF-8 JSON，最大 64 KiB。

### 检查可能的整页平移

```sh
node maskpair.cjs examples/before.png examples/shifted.png --layout examples/shifted-layout.json --shift --markdown --zh
```

去掉 `--markdown` 输出 JSON。给这组示例加 `--max-changed 540` 会返回 1，因为预算依据是原始变化数。`--shift` 需要单独使用，不能同时传 `--map-only` 或 `--out`。默认统计报告仍可交给 BuildSlip。

## 一起审阅多项检查

用默认的统计 JSON 检查可见区域变化。示例中 540 个像素发生变化，距离 600 个的上限还差 60 个。文件里没有截图像素和网格位置。把 `maskpair-counts/1` 文件导入 [BuildSlip](https://github.com/DamienHarry/buildslip)，也可以加入同一次运行的其他报告。

```sh
node maskpair.cjs examples/before.png examples/after.png --layout examples/layout.json > pixels.json
```

[开发测试](README.md#develop) · [第三方署名与许可](THIRD_PARTY.md) · [MIT 许可](LICENSE)
