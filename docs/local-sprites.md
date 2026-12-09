# 本地精灵图（sprites）

## 为什么本地化

宝可梦像素图与道具图标原本直接拼 `raw.githubusercontent.com` / jsDelivr 的远程 URL，
国内访问不稳定（官方绘原图实测 10s+ 或超时）。现全部下载到本地并转成 SVG，
运行期只请求 `public/sprites/**`，离线可用、秒开。

官方绘（1600×1600，全量约 1.2GB）不打包：详情页大图走 `gh-proxy.com` 反代 raw 源站
（本机实测全图 322~1146ms；jsDelivr 全图 6s+ 且偶发 403），加载失败自动回退本地像素 SVG
放大显示（`PokedexDetailView.vue` 头部）。换源用 `VITE_ARTWORK_BASE`。

## 生成方式

```bash
npm run sprites:build            # 全量（增量：已下载的 PNG 跳过，重复运行只补新文件）
node scripts/build-sprites.mjs --only items --limit 20   # 试跑道具前 20 张
node scripts/build-sprites.mjs --verify 20               # 抽 20 张做无损栅格比对
node scripts/build-sprites.mjs --base <url>              # 换下载源（gh-proxy、官方 raw 等）
```

- 源仓库：`PokeAPI/sprites`（默认经 `https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master` 下载）
- PNG 缓存在 `.cache/sprites/`（可整目录删除重下）；文件清单缓存 `.cache/sprites/list.json`
  （来自 GitHub git trees API）
- 转换策略（每张自动取更小者，均无损）：
  - **像素网格 SVG**：透明像素跳过，同色横向游程合并成 `<rect>`，再纵向合并；alpha 量化到 0.01
  - **内嵌 PNG**：SVG `<image>` 包装 base64 原图（`image-rendering: pixelated`），
    平滑/抗锯齿道具图标走这条，避免 rect 数量爆炸
- 输出：`public/sprites/pokemon/{id}.svg`、`public/sprites/items/{identifier}.svg`
- 失败清单写入 `.cache/sprites/failures.txt`（有失败时进程退出码为 1）

## 应用侧

`src/lib/pokeapi/sprites.ts` 是唯一 URL 拼装点：

- `spriteUrl(id)` → `/sprites/pokemon/{id}.svg`
- `itemIconUrl(identifier)` → `/sprites/items/{identifier}.svg`
- `officialArtworkUrl(id)` → `https://gh-proxy.com/.../official-artwork/{id}.png`（唯一远程图片出口，失败回退本地）
- `VITE_SPRITE_BASE` / `VITE_ITEM_SPRITE_BASE` 可覆盖像素图基址（如切回远程源）；`VITE_ARTWORK_BASE` 可换官方绘 CDN

缺图（新形态体尚未生成等）时各组件保持既有 `@error` 回退：列表/卡片落精灵球占位。

## 何时需要重新生成

- 数据库同步后出现新的 pokemon id（形态体 ≥10001）或新道具 identifier
- 上游 PokeAPI/sprites 仓库更新了某张图（需先删 `.cache/sprites` 对应 PNG 再跑）
