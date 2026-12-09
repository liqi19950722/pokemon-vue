/// <reference types="vite/client" />

// 与 vite/client 的 ImportMetaEnv 声明合并（env 本身由 vite/client 提供）
interface ImportMetaEnv {
  /** PokeAPI REST 根地址，默认 https://pokeapi.co/api/v2 */
  readonly VITE_POKEAPI_BASE?: string
  /** 宝可梦像素图本地基址（默认 /sprites/pokemon，可覆盖回远程） */
  readonly VITE_SPRITE_BASE?: string
  /** 道具图标本地基址（默认 /sprites/items，可覆盖回远程） */
  readonly VITE_ITEM_SPRITE_BASE?: string
  /** 官方绘 CDN 根地址，默认 gh-proxy.com 反代 raw 源站 */
  readonly VITE_ARTWORK_BASE?: string
}
