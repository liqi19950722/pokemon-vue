// REST 的 sprites URL 本就指向 GitHub sprites 仓库且按 id 命名（形态体同规则），
// 因此不入库，按 pokemonId 拼接即可。默认走 jsDelivr 镜像（raw.githubusercontent
// 国内不稳定，官方绘原图实测 10s+/超时；jsDelivr 边缘缓存命中约 200ms）。
// VITE_SPRITE_BASE 可覆盖回源站或换镜像。
const SPRITE_BASE =
  import.meta.env.VITE_SPRITE_BASE ??
  'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon'

export function spriteUrl(pokemonId: number): string {
  return `${SPRITE_BASE}/${pokemonId}.png`
}

export function officialArtworkUrl(pokemonId: number): string {
  return `${SPRITE_BASE}/other/official-artwork/${pokemonId}.png`
}

// 道具图标同策略不入库：sprites 仓库 items/ 目录与 item identifier 一一对应（如 master-ball.png）。
const ITEM_SPRITE_BASE =
  import.meta.env.VITE_ITEM_SPRITE_BASE ??
  'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items'

export function itemIconUrl(identifier: string): string {
  return `${ITEM_SPRITE_BASE}/${identifier}.png`
}
