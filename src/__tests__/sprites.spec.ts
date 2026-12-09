import { describe, expect, it } from 'vitest'

import { itemIconUrl, officialArtworkUrl, spriteUrl } from '@/lib/pokeapi/sprites'

describe('sprites URL（本地化契约）', () => {
  it('默认基址为本地 public/sprites，扩展名 svg', () => {
    expect(spriteUrl(1)).toBe('/sprites/pokemon/1.svg')
    expect(spriteUrl(10033)).toBe('/sprites/pokemon/10033.svg')
    expect(itemIconUrl('leftovers')).toBe('/sprites/items/leftovers.svg')
  })

  it('官方绘走 gh-proxy 反代 raw 源站（国内可达，VITE_ARTWORK_BASE 可换源）', () => {
    const url = officialArtworkUrl(1)
    expect(url.startsWith('https://gh-proxy.com/')).toBe(true)
    expect(url.endsWith('/sprites/pokemon/other/official-artwork/1.png')).toBe(true)
  })
})
