/// <reference types="vite/client" />

// 与 vite/client 的 ImportMetaEnv 声明合并（env 本身由 vite/client 提供）
interface ImportMetaEnv {
  /** PokeAPI REST 根地址，默认 https://pokeapi.co/api/v2 */
  readonly VITE_POKEAPI_BASE?: string
  /** 精灵图 CDN 根地址，默认 GitHub sprites raw */
  readonly VITE_SPRITE_BASE?: string
}
