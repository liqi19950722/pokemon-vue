#!/usr/bin/env node
/**
 * 精灵图本地化：从 GitHub 仓库清单下载 PNG（默认走 jsDelivr 文件 CDN，--base 可换源），
 * 无损转换为像素网格 SVG（透明像素跳过、行内游程合并 + 同形纵向合并），
 * 输出 public/sprites/{pokemon,items}/*.svg。
 *
 * 用法：
 *   node scripts/build-sprites.mjs [--base <downloadBase>] [--concurrency 16]
 *                                  [--only pokemon|items] [--verify N] [--skip-download]
 * 缓存：.cache/sprites/**（增量，可重复运行）
 */
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import pkg from 'pngjs'

const { PNG } = pkg

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = path.join(ROOT, '.cache', 'sprites')
const OUT = path.join(ROOT, 'public', 'sprites')
const GH_API = 'https://api.github.com/repos/PokeAPI/sprites/git/trees'
const GH_HEADERS = { 'User-Agent': 'pokemon-vue-sprite-build', Accept: 'application/vnd.github+json' }

const args = process.argv.slice(2)
const argVal = (name, dflt) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt
}
const BASE = argVal('--base', 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master')
const CONCURRENCY = Number(argVal('--concurrency', 16))
const ONLY = argVal('--only', null)
const LIMIT = Number(argVal('--limit', 0))
const VERIFY = Number(argVal('--verify', 0))
const SKIP_DOWNLOAD = args.includes('--skip-download')

async function ghJson(url) {
  const r = await fetch(url, { headers: GH_HEADERS })
  if (!r.ok) throw new Error(`GitHub API ${r.status} for ${url}`)
  return r.json()
}

/** 列出 sprites/pokemon 顶层 png 与 sprites/items png 文件名 */
async function listFiles() {
  const cacheFile = path.join(CACHE, 'list.json')
  try {
    return JSON.parse(await readFile(cacheFile, 'utf8'))
  } catch {
    /* 现拉 */
  }
  const master = await ghJson(`${GH_API}/master`)
  const spritesSha = master.tree.find((e) => e.path === 'sprites').sha
  const sprites = await ghJson(`${GH_API}/${spritesSha}`)
  const out = { pokemon: [], items: [] }
  for (const dir of ['pokemon', 'items']) {
    const entry = sprites.tree.find((e) => e.path === dir)
    const t = await ghJson(`${GH_API}/${entry.sha}`)
    out[dir] = t.tree
      .filter((e) => e.type === 'blob' && e.path.endsWith('.png'))
      .map((e) => e.name ?? e.path)
  }
  await mkdir(CACHE, { recursive: true })
  await writeFile(cacheFile, JSON.stringify(out))
  return out
}

async function download(urls, dest) {
  if (SKIP_DOWNLOAD) return true
  try {
    if ((await stat(dest)).size > 0) return true
  } catch {
    /* 未缓存 */
  }
  for (const url of urls) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const r = await fetch(url)
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const buf = Buffer.from(await r.arrayBuffer())
        const tmp = dest + '.tmp'
        await mkdir(path.dirname(dest), { recursive: true })
        await writeFile(tmp, buf)
        await rename(tmp, dest)
        return true
      } catch (e) {
        if (attempt === 2) {
          console.warn(`  ! 下载失败 ${url} (${e.message})`)
          break
        }
        await new Promise((res) => setTimeout(res, 800 * attempt))
      }
    }
  }
  return false
}

/** PNG 像素数组 → 行游程 + 纵向合并 → <rect> 列表 */
function pngToRects(pixels, width, height) {
  const colorOf = (x, y) => {
    const i = (y * width + x) * 4
    const r = pixels[i]
    const g = pixels[i + 1]
    const b = pixels[i + 2]
    const a = pixels[i + 3]
    if (a === 0) return null
    const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
    const op = a === 255 ? null : Math.max(0.01, Math.round((a / 255) * 100) / 100)
    return { hex, op }
  }
  const rects = []
  /** 打开中的纵向合并段：{x, w, y0, hex, op} */
  let open = []
  for (let y = 0; y <= height; y++) {
    const runs = []
    if (y < height) {
      let x = 0
      while (x < width) {
        const c = colorOf(x, y)
        if (!c) {
          x++
          continue
        }
        let w = 1
        while (x + w < width) {
          const n = colorOf(x + w, y)
          if (!n || n.hex !== c.hex || n.op !== c.op) break
          w++
        }
        runs.push({ x, w, ...c })
        x += w
      }
    }
    const used = new Set()
    const next = []
    for (const run of runs) {
      const hit = open.findIndex(
        (o, idx) => !used.has(idx) && o.x === run.x && o.w === run.w && o.hex === run.hex && o.op === run.op,
      )
      if (hit >= 0) {
        used.add(hit)
        next.push(open[hit])
      } else {
        next.push({ x: run.x, w: run.w, y0: y, hex: run.hex, op: run.op })
      }
    }
    open.forEach((o, idx) => {
      if (!used.has(idx)) rects.push({ x: o.x, y: o.y0, w: o.w, h: y - o.y0, hex: o.hex, op: o.op })
    })
    open = next
  }
  return rects
}

function rectsToSvg(rects, width, height) {
  const parts = rects.map((r) => {
    const op = r.op == null ? '' : ` fill-opacity="${r.op}"`
    return `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="${r.hex}"${op}/>`
  })
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges">` +
    parts.join('') +
    '</svg>\n'
  )
}

/** 平滑/抗锯齿图用无损内嵌 PNG（仍是 SVG 文件），避免 rect 爆炸 */
function embedToSvg(buf, width, height) {
  const b64 = buf.toString('base64')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<image width="${width}" height="${height}" style="image-rendering:pixelated" ` +
    `href="data:image/png;base64,${b64}"/></svg>\n`
  )
}

/** 从 SVG rect 反推像素栅格并与源 PNG 比对（抽验无损性） */
function verifySvg(svg, png) {
  const { width, height, data } = png
  const grid = Array.from({ length: width * height }, () => null)
  const re = /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="(#[0-9a-f]{6})"(?: fill-opacity="([\d.]+)")?\/>/g
  if (svg.includes('<image')) return null // 内嵌 PNG 天然无损
  let m
  while ((m = re.exec(svg))) {
    const x = Number(m[1])
    const y = Number(m[2])
    const key = `${m[5]}:${m[6] ?? '1'}`
    for (let yy = y; yy < y + Number(m[4]); yy++) {
      for (let xx = x; xx < x + Number(m[3]); xx++) {
        if (grid[yy * width + xx] !== null) return `pixel ${yy * width + xx} rect 重叠`
        grid[yy * width + xx] = key
      }
    }
  }
  const hexCache = new Map()
  for (let i = 0; i < width * height; i++) {
    const a = data[i * 4 + 3]
    if (a === 0) {
      if (grid[i] !== null) return `pixel ${i} 应为透明却有 rect`
      continue
    }
    if (grid[i] === null) return `pixel ${i} 缺 rect`
    let rgb = hexCache.get(grid[i])
    if (!rgb) {
      const hex = grid[i].slice(0, 7)
      rgb = [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
      hexCache.set(grid[i], rgb)
    }
    if (rgb[0] !== data[i * 4] || rgb[1] !== data[i * 4 + 1] || rgb[2] !== data[i * 4 + 2]) {
      return `pixel ${i} 颜色不符`
    }
  }
  return null
}

async function run() {
  const t0 = Date.now()
  const listing = await listFiles()
  const dirs = ONLY ? [ONLY] : ['pokemon', 'items']
  let converted = 0
  let failed = 0
  let pngBytes = 0
  let svgBytes = 0
  let svgCount = 0
  let embedCount = 0
  let rectsMax = { n: 0, file: '' }
  const failures = []
  const verifySamples = []

  for (const dir of dirs) {
    let names = listing[dir] ?? []
    if (LIMIT > 0) names = names.slice(0, LIMIT)
    let cursor = 0
    const worker = async () => {
      while (cursor < names.length) {
        const name = names[cursor++]
        const pngPath = path.join(CACHE, dir, name)
        // jsDelivr 偶发 403 限流/缺文件：回退官方 raw 源站
        const urls = [
          `${BASE}/sprites/${dir}/${name}`,
          `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/${dir}/${name}`,
        ]
        let ok = await download(urls, pngPath)
        let buf = null
        // 解码失败视为缓存损坏：删掉重下再试一次，仍坏则记失败继续
        for (let round = 0; round < 2; round++) {
          if (!ok) break
          try {
            buf = await readFile(pngPath)
            PNG.sync.read(buf)
            break
          } catch (e) {
            console.warn(`  ! ${dir}/${name} 缓存损坏（${e.message}），删除重下`)
            await rm(pngPath, { force: true })
            buf = null
            ok = await download(urls, pngPath)
            if (!ok) break
          }
        }
        if (!ok || !buf) {
          failed++
          failures.push(`${dir}/${name}`)
          continue
        }
        try {
          pngBytes += buf.length
          svgCount++
          if (VERIFY > 0 && verifySamples.length < VERIFY && dir === 'pokemon') verifySamples.push({ dir, name, buf })
          const png = PNG.sync.read(buf)
          const rects = pngToRects(png.data, png.width, png.height)
          if (rects.length > rectsMax.n) rectsMax = { n: rects.length, file: `${dir}/${name}` }
          const gridSvg = rectsToSvg(rects, png.width, png.height)
          const embedSvg = embedToSvg(buf, png.width, png.height)
          const useEmbed = embedSvg.length < gridSvg.length
          const svg = useEmbed ? embedSvg : gridSvg
          if (useEmbed) embedCount++
          svgBytes += svg.length
          const outPath = path.join(OUT, dir, name.replace(/\.png$/, '.svg'))
          await mkdir(path.dirname(outPath), { recursive: true })
          await writeFile(outPath, svg)
          converted++
        } catch (e) {
          console.warn(`  ! ${dir}/${name} 转换失败（${e.message}）`)
          failed++
          failures.push(`${dir}/${name} (convert)`)
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker))
    console.log(`${dir}: 转换 ${converted} 张（累计）`)
  }

  let verifyFail = 0
  for (const s of verifySamples) {
    const svg = await readFile(path.join(OUT, s.dir, s.name.replace(/\.png$/, '.svg')), 'utf8')
    const err = verifySvg(svg, PNG.sync.read(s.buf))
    if (err) {
      verifyFail++
      console.warn(`  ! 无损校验失败 ${s.name}: ${err}`)
    }
  }

  console.log(
    `完成：转换 ${converted} 张（网格 SVG ${converted - embedCount}、内嵌 PNG ${embedCount}），下载失败 ${failed} 张；PNG 共 ${(pngBytes / 1048576).toFixed(1)}MB → SVG 共 ${(svgBytes / 1048576).toFixed(1)}MB（平均 ${(Math.round(svgBytes / Math.max(1, svgCount)) / 1024).toFixed(1)}KB/张，最大 rect 数 ${rectsMax.n} @ ${rectsMax.file}）；无损抽验 ${verifySamples.length} 张，失败 ${verifyFail} 张；耗时 ${Math.round((Date.now() - t0) / 1000)}s`,
  )
  if (failures.length) {
    await writeFile(path.join(CACHE, 'failures.txt'), failures.join('\n'))
    console.log(`失败清单已写入 .cache/sprites/failures.txt`)
  }
  if (failed > 0 || verifyFail > 0) process.exitCode = 1
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})
