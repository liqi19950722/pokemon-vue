// 像素小图与道具图标全部本地化：npm run sprites:build 从 PokeAPI/sprites 仓库下载 PNG
// 并无损转成 SVG（像素网格或内嵌 PNG，取更小者），输出 public/sprites/{pokemon,items}/*.svg。
// 详见 docs/local-sprites.md。VITE_SPRITE_BASE / VITE_ITEM_SPRITE_BASE 可覆盖回远程源。
const SPRITE_BASE = import.meta.env.VITE_SPRITE_BASE ?? '/sprites/pokemon'

export function spriteUrl(pokemonId: number): string {
  return `${SPRITE_BASE}/${pokemonId}.svg`
}

const ITEM_SPRITE_BASE = import.meta.env.VITE_ITEM_SPRITE_BASE ?? '/sprites/items'

export function itemIconUrl(identifier: string): string {
  return `${ITEM_SPRITE_BASE}/${identifier}.svg`
}

// 官方绘 1600px 太大不入库（全量 ~1.2GB），走 gh-proxy 反代 raw 源站
// （本机实测全图 322~1146ms；jsDelivr 全图 6s+ 且偶发 403）。VITE_ARTWORK_BASE 可换源。
const ARTWORK_BASE =
  import.meta.env.VITE_ARTWORK_BASE ??
  'https://gh-proxy.com/https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork'

export function officialArtworkUrl(pokemonId: number): string {
  return `${ARTWORK_BASE}/${pokemonId}.png`
}
