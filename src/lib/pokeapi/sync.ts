import {
  db,
  SCHEMA_VERSION,
  type EvolutionChainRow,
  type ItemRow,
  type MoveRow,
  type PokemonMoveRow,
  type PokemonRow,
  type SpeciesRow,
  type SyncMeta,
} from '@/db/schema'
import { knownIds, knownItemIds, resetLocalDatabase, SYNC_LOCK_KEY, SYNC_META_KEY } from '@/db/queries'
import { getJson, pool } from './http'
import {
  parseIdFromUrl,
  trimAbilityDto,
  trimChainDto,
  trimEggGroupDto,
  trimItemCategoryDto,
  trimItemDto,
  trimMoveDto,
  trimNatureDto,
  trimPokemonDto,
  trimSpeciesDto,
  trimTypeDto,
} from './mappers'
import type {
  ApiAbility,
  ApiEggGroup,
  ApiEvolutionChain,
  ApiItem,
  ApiItemCategory,
  ApiMove,
  ApiNature,
  ApiNamedList,
  ApiPokemon,
  ApiPokemonSpecies,
  ApiType,
} from './dto'

export type SyncPhase =
  | 'lists'
  | 'dicts'
  | 'species'
  | 'chains'
  | 'pokemon'
  | 'moveDetails'
  | 'itemDetails'
  | 'finalize'

export interface SyncProgress {
  phase: SyncPhase
  done: number
  total: number
  startedAt: number
}

export interface SyncReport {
  fromCache: boolean
  incremental: boolean
  /** 本次新写入明细的资源数量 */
  added: number
  failed: number
  totals: Record<string, number>
}

export class SyncIncompleteError extends Error {
  constructor(message: string, readonly failedIds: number[]) {
    super(message)
    this.name = 'SyncIncompleteError'
  }
}

export interface SyncOptions {
  force?: boolean
  /** 明细并发，默认 16 */
  concurrency?: number
  onProgress?: (p: SyncProgress) => void
  signal?: AbortSignal
  now?: () => number
  /** 完成护栏：pokemon 行数低于该值视为失败（防拦截页/空上游污染健康库）。测试可调小 */
  minExpectedPokemon?: number
  /** 明细阶段总失败率上限，超过则不置 completed */
  maxFailureRate?: number
  chunkSize?: number
  retries?: number
  baseMs?: number
}

/** 数据基本只增不改：30 天内视为新鲜，过期也只走 list diff 增量 */
export const SOFT_TTL_MS = 30 * 24 * 60 * 60 * 1000
/** 多标签页互斥：持有锁超过该时长的记录视为上个标签页崩溃留下的僵尸锁 */
export const SYNC_LOCK_TTL_MS = 15 * 60 * 1000
const DEFAULT_CONCURRENCY = 16
const DEFAULT_MIN_EXPECTED = 500
const DEFAULT_MAX_FAILURE_RATE = 0.02
const DEFAULT_CHUNK = 100
const LIST_LIMIT = 50_000

let currentAbort: AbortController | null = null

export function abortSync(): void {
  currentAbort?.abort()
}

function listIds(list: ApiNamedList): Map<number, string> {
  const map = new Map<number, string>()
  for (const r of list.results) {
    const id = parseIdFromUrl(r.url)
    if (id !== null) map.set(id, r.name)
  }
  return map
}

function mergeSignals(a: AbortSignal, b: AbortSignal): AbortSignal {
  const out = new AbortController()
  const abort = () => out.abort()
  if (a.aborted || b.aborted) out.abort()
  a.addEventListener('abort', abort)
  b.addEventListener('abort', abort)
  return out.signal
}

/** 分块写入：中断/关页后已落盘部分天然续跑（missing = list - known） */
async function chunkedPut<T>(
  table: { bulkPut(rows: T[]): Promise<unknown> },
  buffer: T[],
  chunkSize: number,
): Promise<void> {
  if (buffer.length < chunkSize) return
  await table.bulkPut(buffer.splice(0))
}

function tailPut<T>(table: { bulkPut(rows: T[]): Promise<unknown> }, buffer: T[]): Promise<unknown> {
  if (buffer.length === 0) return Promise.resolve()
  return table.bulkPut(buffer.splice(0))
}

export async function ensurePokemonSync(opts: SyncOptions = {}): Promise<SyncReport> {
  const now = opts.now ?? Date.now
  const concurrency = opts.concurrency ?? DEFAULT_CONCURRENCY
  const chunkSize = opts.chunkSize ?? DEFAULT_CHUNK
  const startedAt = now()
  let added = 0
  let totalFailed = 0
  let detailTotal = 0

  const internal = new AbortController()
  currentAbort = internal
  const signal = opts.signal ? mergeSignals(opts.signal, internal.signal) : internal.signal
  const http = <T,>(path: string) =>
    getJson<T>(path, { signal, retries: opts.retries, baseMs: opts.baseMs })

  const emit = (phase: SyncPhase, done: number, total: number) => {
    opts.onProgress?.({ phase, done, total, startedAt })
  }

  let lockHeld = false
  try {
    // 语义版本不一致：旧行不可信，整库重建（Dexie 结构版本由 schema.ts 管理）
    const rawMeta = (await db.meta.get(SYNC_META_KEY))?.value as SyncMeta | undefined
    // natures 是 v7 新增字典：老库即使缓存新鲜也必须走一遍 dicts 补性格；
    // effectEn 字段上线前的老特性行（键不存在=undefined）同理走 dicts 差集。
    // null 表示「已核对，上游确无英文文案」，算补齐，不破坏短路
    const dictsComplete = (await db.natures.count()) > 0
    const abilitiesStale = await db.abilities.filter((r) => r.effectEn === undefined).count()
    if (rawMeta && rawMeta.dataSchema !== SCHEMA_VERSION) {
      await resetLocalDatabase()
    } else if (
      rawMeta &&
      !opts.force &&
      rawMeta.completed &&
      now() - rawMeta.completedAt < SOFT_TTL_MS &&
      dictsComplete &&
      abilitiesStale === 0
    ) {
      return { fromCache: true, incremental: false, added: 0, failed: 0, totals: rawMeta.totals ?? {} }
    }

    // 多标签页互斥：别的标签页正在同步时直接读现有 DB，不双份打请求。
    // 超过 SYNC_LOCK_TTL_MS 视为上个标签页崩溃留下的僵尸锁，照常吃下。
    const lock = (await db.meta.get(SYNC_LOCK_KEY))?.value as { at: number } | undefined
    if (!opts.force && lock && now() - lock.at < SYNC_LOCK_TTL_MS) {
      return { fromCache: true, incremental: false, added: 0, failed: 0, totals: rawMeta?.totals ?? {} }
    }
    await db.meta.put({ key: SYNC_LOCK_KEY, value: { at: now() } })
    lockHeld = true

    // —— lists：期望 id 全集与 count 水位线 ——
    const resources = ['pokemon', 'pokemon-species', 'type', 'ability', 'egg-group', 'evolution-chain', 'move', 'item', 'nature'] as const
    emit('lists', 0, resources.length)
    const listsResult = await pool(resources, Math.min(4, concurrency), async (name, i) => {
      const list = await getJson<ApiNamedList>(`/${name}?limit=${LIST_LIMIT}`, {
        signal,
        retries: opts.retries,
        baseMs: opts.baseMs,
      })
      emit('lists', i + 1, resources.length)
      return [name, list] as const
    })
    if (listsResult.failed.length > 0) {
      throw new SyncIncompleteError(
        `列表端点拉取失败：${listsResult.failed.map((f) => f.item).join(', ')}`,
        [],
      )
    }
    const lists = new Map<string, ApiNamedList>(listsResult.ok)

    const expected = {
      pokemon: listIds(lists.get('pokemon')!),
      species: listIds(lists.get('pokemon-species')!),
      types: listIds(lists.get('type')!),
      abilities: listIds(lists.get('ability')!),
      eggGroups: listIds(lists.get('egg-group')!),
      moves: listIds(lists.get('move')!),
      items: listIds(lists.get('item')!),
      natures: listIds(lists.get('nature')!),
    }
    if (expected.pokemon.size === 0) {
      throw new SyncIncompleteError('上游宝可梦列表为空（响应可能被拦截）', [])
    }

    const [knownPokemon, knownSpecies, knownMoves, knownItems, abilityRows, knownChainIds] =
      await Promise.all([
        knownIds('pokemon'),
        knownIds('species'),
        knownIds('moves'),
        knownItemIds(),
        db.abilities.toArray(),
        db.evolutionChains.toCollection().primaryKeys().then((k) => new Set(k as number[])),
      ])
    const knownAbilityIds = new Set(abilityRows.map((r) => r.id))
    // effectEn 字段上线前的老行（键缺失）→ 重抓补减伤特性文本；null=上游无 en 文案，视为已补齐
    const abilityGaps = new Set(abilityRows.filter((r) => r.effectEn === undefined).map((r) => r.id))
    const refresh = opts.force === true

    // —— dicts：type/egg-group/nature 每次重抓（小、克制关系可能被调整）；ability 只补缺 ——
    {
      const jobs: { kind: 'type' | 'egg' | 'ability' | 'nature'; id: number }[] = [
        ...[...expected.types.keys()].map((id) => ({ kind: 'type' as const, id })),
        ...[...expected.eggGroups.keys()].map((id) => ({ kind: 'egg' as const, id })),
        ...[...expected.natures.keys()].map((id) => ({ kind: 'nature' as const, id })),
        ...[...expected.abilities.keys()]
          .filter((id) => refresh || !knownAbilityIds.has(id) || abilityGaps.has(id))
          .map((id) => ({ kind: 'ability' as const, id })),
      ]
      emit('dicts', 0, jobs.length)
      let done = 0
      const r = await pool(jobs, concurrency, async (job) => {
        if (job.kind === 'type') {
          const dto = await http<ApiType>(`/type/${job.id}`)
          await db.types.put(trimTypeDto(dto, now()))
        } else if (job.kind === 'egg') {
          const dto = await http<ApiEggGroup>(`/egg-group/${job.id}`)
          await db.eggGroups.put(trimEggGroupDto(dto, now()))
        } else if (job.kind === 'nature') {
          const dto = await http<ApiNature>(`/nature/${job.id}`)
          await db.natures.put(trimNatureDto(dto, now()))
        } else {
          const dto = await http<ApiAbility>(`/ability/${job.id}`)
          await db.abilities.put(trimAbilityDto(dto, now()))
        }
        done++
        added++
        emit('dicts', done, jobs.length)
        return job
      })
      totalFailed += r.failed.length
      detailTotal += jobs.length
    }

    // —— species 明细：中文名/世代/捕获率/性别比例/蛋组/进化链引用 ——
    const missingSpecies = [...expected.species.keys()].filter((id) => refresh || !knownSpecies.has(id))
    {
      emit('species', 0, missingSpecies.length)
      const buffer: SpeciesRow[] = []
      let done = 0
      const r = await pool(missingSpecies, concurrency, async (id) => {
        const dto = await http<ApiPokemonSpecies>(`/pokemon-species/${id}`)
        buffer.push(trimSpeciesDto(dto, now()))
        await chunkedPut(db.species, buffer, chunkSize)
        done++
        added++
        if (done % 500 === 0 || done === missingSpecies.length) emit('species', done, missingSpecies.length)
        return id
      })
      await tailPut(db.species, buffer)
      totalFailed += r.failed.length
      detailTotal += missingSpecies.length
    }

    // —— 进化链：chain id 即链首 species id，只补缺失 ——
    const chainIdsFromSpecies = new Set(
      (await db.species.toArray())
        .map((s) => s.evolutionChainId)
        .filter((id): id is number => id !== null),
    )
    const missingChains = [...chainIdsFromSpecies].filter((id) => refresh || !knownChainIds.has(id))
    {
      emit('chains', 0, missingChains.length)
      const buffer: EvolutionChainRow[] = []
      let done = 0
      const r = await pool(missingChains, concurrency, async (id) => {
        const dto = await http<ApiEvolutionChain>(`/evolution-chain/${id}`)
        buffer.push(trimChainDto(dto, now()))
        await chunkedPut(db.evolutionChains, buffer, chunkSize)
        done++
        added++
        if (done % 500 === 0 || done === missingChains.length) emit('chains', done, missingChains.length)
        return id
      })
      await tailPut(db.evolutionChains, buffer)
      totalFailed += r.failed.length
      detailTotal += missingChains.length
    }

    // —— pokemon 明细：六维种族值 + 身高体重 + 属性/特性/道具/招式引用 ——
    const missingPokemon = [...expected.pokemon.keys()].filter((id) => refresh || !knownPokemon.has(id))
    const pokemonFailures: number[] = []
    {
      emit('pokemon', 0, missingPokemon.length)
      const rowBuffer: PokemonRow[] = []
      const moveBuffer: PokemonMoveRow[] = []
      let done = 0
      const ts = now()
      const r = await pool(missingPokemon, concurrency, async (id) => {
        const dto = await http<ApiPokemon>(`/pokemon/${id}`)
        const trimmed = trimPokemonDto(dto, ts)
        if (trimmed) {
          rowBuffer.push(trimmed.row)
          moveBuffer.push({ pokemonId: id, moveIds: trimmed.moveIds, syncedAt: ts })
        }
        if (rowBuffer.length >= chunkSize) {
          const rows = rowBuffer.splice(0)
          const moves = moveBuffer.splice(0)
          await db.transaction('rw', db.pokemon, db.pokemonMoves, () =>
            Promise.all([db.pokemon.bulkPut(rows), db.pokemonMoves.bulkPut(moves)]),
          )
        }
        done++
        added++
        if (done % 500 === 0 || done === missingPokemon.length) emit('pokemon', done, missingPokemon.length)
        return id
      })
      const rows = rowBuffer.splice(0)
      const moves = moveBuffer.splice(0)
      if (rows.length > 0) {
        await db.transaction('rw', db.pokemon, db.pokemonMoves, () =>
          Promise.all([db.pokemon.bulkPut(rows), db.pokemonMoves.bulkPut(moves)]),
        )
      }
      totalFailed += r.failed.length
      detailTotal += missingPokemon.length
      pokemonFailures.push(...r.failed.map((f) => f.item))
    }

    // —— moves/items 英文预热（明细惰性补，zhSyncedAt=null） ——
    const newMoves = [...expected.moves.keys()].filter((id) => !knownMoves.has(id))
    const newItems = [...expected.items.keys()].filter((id) => !knownItems.has(id))
    if (newMoves.length > 0) {
      await db.moves.bulkPut(
        newMoves.map((id) => ({
          id,
          identifier: expected.moves.get(id) ?? String(id),
          nameZh: null,
          typeId: null,
          damageClass: null,
          power: null,
          pp: null,
          accuracy: null,
          priority: null,
          generation: null,
          target: null,
          zhSyncedAt: null,
        })),
      )
    }
    if (newItems.length > 0) {
      await db.items.bulkPut(
        newItems.map((id) => ({
          id,
          identifier: expected.items.get(id) ?? String(id),
          nameZh: null,
          cost: null,
          flingPower: null,
          isBattleItem: null,
          attributes: [],
          zhSyncedAt: null,
        })),
      )
    }

    // —— moveDetails：招式中文明细全量补齐（页面 ensureMoveDetails 惰性路径保留作漏网兜底） ——
    const moveFailures: number[] = []
    {
      const zhDone = new Set(
        (await db.moves.toArray()).filter((r) => r.zhSyncedAt !== null).map((r) => r.id),
      )
      const pendingMoves = [...expected.moves.keys()].filter((id) => refresh || !zhDone.has(id))
      emit('moveDetails', 0, pendingMoves.length)
      const buffer: MoveRow[] = []
      let done = 0
      const r = await pool(pendingMoves, concurrency, async (id) => {
        const dto = await http<ApiMove>(`/move/${id}`)
        buffer.push(trimMoveDto(dto, now()))
        await chunkedPut(db.moves, buffer, chunkSize)
        done++
        added++
        if (done % 500 === 0 || done === pendingMoves.length)
          emit('moveDetails', done, pendingMoves.length)
        return id
      })
      await tailPut(db.moves, buffer)
      totalFailed += r.failed.length
      detailTotal += pendingMoves.length
      moveFailures.push(...r.failed.map((f) => f.item))
    }

    // —— itemDetails：道具明细（中文名/分类/效果文本）+ 顺带入库 item-category 实体 ——
    const itemFailures: number[] = []
    {
      const byId = new Map<number, ItemRow>()
      for (const row of await db.items.toArray()) if (!byId.has(row.id)) byId.set(row.id, row)
      // 与 ensureItemDetail 同条件：空壳/老行缺键一律重抓；effectEn=null 是上游无文案，不重抓
      const pendingItems = [...expected.items.keys()].filter((id) => {
        if (refresh) return true
        const row = byId.get(id)
        return (
          !row ||
          row.zhSyncedAt === null ||
          row.categoryIdentifier === undefined ||
          row.effectEn === undefined
        )
      })
      emit('itemDetails', 0, pendingItems.length)
      const buffer: ItemRow[] = []
      const categories = new Set<string>()
      let done = 0
      const r = await pool(pendingItems, concurrency, async (id) => {
        const dto = await http<ApiItem>(`/item/${id}`)
        const trimmed = trimItemDto(dto, now())
        if (trimmed.categoryIdentifier) categories.add(trimmed.categoryIdentifier)
        const pk = byId.get(id)?.pk
        buffer.push(pk !== undefined ? { ...trimmed, pk } : trimmed)
        await chunkedPut(db.items, buffer, chunkSize)
        done++
        added++
        if (done % 500 === 0 || done === pendingItems.length)
          emit('itemDetails', done, pendingItems.length)
        return id
      })
      await tailPut(db.items, buffer)
      totalFailed += r.failed.length
      detailTotal += pendingItems.length
      itemFailures.push(...r.failed.map((f) => f.item))

      const knownCats = new Set((await db.itemCategories.toArray()).map((c) => c.identifier))
      const newCats = [...categories].filter((name) => !knownCats.has(name))
      if (newCats.length > 0) {
        const cats = await pool(newCats, Math.min(4, concurrency), async (identifier) => {
          const dto = await http<ApiItemCategory>(`/item-category/${identifier}`)
          return trimItemCategoryDto(dto, now())
        })
        if (cats.ok.length > 0) await db.itemCategories.bulkPut(cats.ok)
        totalFailed += cats.failed.length
      }
    }

    // —— finalize（纯本地）：反范式化 + 孤儿清理 + 完成护栏 ——
    emit('finalize', 0, 1)
    const speciesById = new Map((await db.species.toArray()).map((s) => [s.id, s]))
    const allPokemon = await db.pokemon.toArray()
    const patches: PokemonRow[] = []
    for (const row of allPokemon) {
      const sp = speciesById.get(row.speciesId)
      const nameZh = sp?.nameZh ?? row.nameZh
      const generation = sp?.generation ?? row.generation
      if (row.nameZh !== nameZh || row.generation !== generation || row.dexNumber !== row.speciesId) {
        patches.push({ ...row, nameZh, generation, dexNumber: row.speciesId })
      }
    }
    if (patches.length > 0) await db.pokemon.bulkPut(patches)

    // 上游删号自愈：本地存在但 list 已不含的行清掉
    const orphans = allPokemon.map((r) => r.id).filter((id) => !expected.pokemon.has(id))
    if (orphans.length > 0) {
      await db.transaction('rw', db.pokemon, db.pokemonMoves, () =>
        Promise.all([db.pokemon.bulkDelete(orphans), db.pokemonMoves.bulkDelete(orphans)]),
      )
    }

    const minExpected = opts.minExpectedPokemon ?? DEFAULT_MIN_EXPECTED
    const finalCount = await db.pokemon.count()
    if (finalCount < minExpected || finalCount < expected.pokemon.size * 0.5) {
      throw new SyncIncompleteError(
        `同步后本地仅 ${finalCount} 条宝可梦（期望 ≥${expected.pokemon.size}），响应可能被拦截或上游异常`,
        pokemonFailures,
      )
    }
    const failureRate = detailTotal > 0 ? totalFailed / detailTotal : 0
    if (failureRate > (opts.maxFailureRate ?? DEFAULT_MAX_FAILURE_RATE)) {
      throw new SyncIncompleteError(
        `同步失败率 ${(failureRate * 100).toFixed(1)}% 超过上限，本地数据不完整`,
        pokemonFailures,
      )
    }

    const totals: Record<string, number> = {}
    for (const [name, list] of lists) totals[name] = list.count
    const metaValue: SyncMeta = {
      completed: true,
      completedAt: now(),
      totals,
      dataSchema: SCHEMA_VERSION,
      failures: { pokemon: pokemonFailures, moves: moveFailures, items: itemFailures },
      partialDone: 0,
    }
    await db.meta.put({ key: SYNC_META_KEY, value: metaValue })
    emit('finalize', 1, 1)

    // 请求持久化存储，降低 IndexedDB 被驱逐概率（失败无所谓）
    void navigator.storage?.persist?.().catch(() => {})

    return {
      fromCache: false,
      incremental: missingPokemon.length < expected.pokemon.size && knownPokemon.size > 0,
      added,
      failed: totalFailed,
      totals,
    }
  } finally {
    if (currentAbort === internal) currentAbort = null
    if (lockHeld) await db.meta.delete(SYNC_LOCK_KEY).catch(() => {})
  }
}

/** 招式明细惰性补：面板打开时按需抓取，回写中文字段 */
export async function ensureMoveDetails(
  moveIds: number[],
  opts: { signal?: AbortSignal; concurrency?: number } = {},
): Promise<void> {
  const pending: number[] = []
  for (const id of moveIds) {
    const row = await db.moves.get(id)
    if (!row || row.zhSyncedAt === null) pending.push(id)
  }
  if (pending.length === 0) return
  await pool(pending, opts.concurrency ?? 8, async (id) => {
    const dto = await getJson<ApiMove>(`/move/${id}`, { signal: opts.signal })
    await db.moves.put(trimMoveDto(dto, Date.now()))
  })
}

/** 道具明细惰性补：items 主键是自增 pk，按上游 id 找现有行并回填 pk 覆盖 */
export async function ensureItemDetail(itemId: number): Promise<void> {
  const row = await db.items.where('id').equals(itemId).first()
  // categoryIdentifier/effectEn 缺键 = 老明细行（无新字段），需重抓一次补全；null = 上游无文案，视为已补齐
  if (
    row &&
    row.zhSyncedAt !== null &&
    row.categoryIdentifier !== undefined &&
    row.effectEn !== undefined
  )
    return
  const dto = await getJson<ApiItem>(`/item/${itemId}`)
  const trimmed = trimItemDto(dto, Date.now())
  await db.items.put(row?.pk !== undefined ? { ...trimmed, pk: row.pk } : trimmed)
  if (trimmed.categoryIdentifier) await ensureItemCategory(trimmed.categoryIdentifier)
}

/** 分类实体入库：上游暂无中文名，存 identifier 供分组；已有行短路 */
async function ensureItemCategory(identifier: string): Promise<void> {
  const existing = await db.itemCategories.where('identifier').equals(identifier).first()
  if (existing) return
  const dto = await getJson<ApiItemCategory>(`/item-category/${identifier}`)
  await db.itemCategories.put(trimItemCategoryDto(dto, Date.now()))
}

/** 批量补拉道具明细（冠军道具页进页面调用）：已拉过的短路，单条失败不影响其余 */
export async function ensureItemDetails(
  itemIds: number[],
  opts: { signal?: AbortSignal; concurrency?: number } = {},
): Promise<void> {
  await pool(itemIds, opts.concurrency ?? 6, (id) => ensureItemDetail(id))
}

/** 特性明细惰性补：effectEn 缺键（老行无该字段）时重抓一次，供减伤特性解析；null=上游无文案，不重抓 */
export async function ensureAbilityDetail(abilityId: number): Promise<void> {
  const row = await db.abilities.get(abilityId)
  if (row && row.effectEn !== undefined) return
  const dto = await getJson<ApiAbility>(`/ability/${abilityId}`)
  await db.abilities.put(trimAbilityDto(dto, Date.now()))
}
