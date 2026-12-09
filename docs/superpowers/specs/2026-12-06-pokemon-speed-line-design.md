# 宝可梦速度线 — 设计文档

日期：2026-12-06
状态：已批准（待实现计划）
关联页面：`/speed-line`

## 1. 目标

接入 PokeAPI 公开数据，把全部宝可梦形态按**50 级实战速度值**从高到低分层展示，参考用户提供的速度线截图：每行显示速度值、种族值、sprite、中文名、形态标签与努力值徽章；努力值与性格可调，列表实时重排。

非目标：

- 不做对战模拟、不做伤害计算、不做除速度外的其他能力线
- 不做后端服务与自建 API；只读 PokeAPI 的公开 CSV/CDN 资源
- 不改动已有的「技能命中统计」页业务逻辑

## 2. 数据事实（已核实）

来源 `https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/`：

| 文件 | 用到的列 | 说明 |
| --- | --- | --- |
| `pokemon.csv` | `id, identifier, species_id, order` | 每行是一个**形态实体**（约 1300 行），非物种；`order` 用作同档位内的稳定次序 |
| `pokemon_stats.csv` | `pokemon_id, stat_id, base_stat` | `stat_id = 6` 即速度 |
| `pokemon_species.csv` | `id, generation_id` | 世代筛选 |
| `pokemon_species_names.csv` | `pokemon_species_id, local_language_id, name` | `local_language_id = 12` 即 zh-hans（约 1025 行） |
| `pokemon_forms.csv` | `id, identifier, form_identifier, pokemon_id` | `pokemon_id` 指向 `pokemon.csv.id`；`form_identifier` 为空表示普通形态 |
| `pokemon_form_names.csv` | `pokemon_form_id, local_language_id, form_name` | `local_language_id = 12` 即中文形态名 |

**中文形态名可用**（本节先前版本误判为 0 行，实为 CSV 列号取错）。实测 `/pokemon-form/*` 的 `form_names` 中 zh-hans 普遍存在，但**命名风格不统一**，需要一条归一化规则：

| form | 中文 form_name | 中文物种名 | 归一化后的标签 |
| --- | --- | --- | --- |
| 代欧奇希斯-攻击 | 攻击形态 | 代欧奇希斯 | 攻击形态 |
| 化石翼龙-超级 | 超级化石翼龙 | 化石翼龙 | 超级 |
| 洛托姆-清洗 | 清洗洛托姆 | 洛托姆 | 清洗 |
| 南瓜怪人-特大 | 特大尺寸 | 南瓜怪人 | 特大尺寸 |
| 达摩狒狒-达摩 | 达摩模式 | 达摩狒狒 | 达摩模式 |

即：**去掉 form_name 中出现的物种中文名**，剩下的就是形态标签；若去完为空则回退 `form_identifier` 的可读形式。

注意地域形态（阿罗拉 / 伽勒尔 / 洗翠 / 帕底亚）从第八世代起是**独立物种**，其中文名本身已含地区前缀（如「伽勒尔闪电鸟」），走物种名而非形态标签，无需额外映射表。

Sprite 走 CDN URL 规则，无需枚举请求：
`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/{pokemon_id}.png`

以上事实已用真实 CSV 逐条核验（2026-12-06）：`pokemon.csv` 1302 行且含 `order` 列、`pokemon_stats.csv` 28434 行/94KB 且 stat_id 为 1–6、`pokemon_species_names.csv` zh-hans 1024 行（列序 `pokemon_species_id,local_language_id,name`，**无 genus 列**）、`pokemon_form_names.csv` zh-hans 1366 行（列序 `pokemon_form_id,local_language_id,form_name,pokemon_name`）。

注意：设计期间本机 `node` 直连 `raw.githubusercontent.com` 出现间歇性连接超时（`pokeapi.co` 正常），实现时需确认浏览器侧可达；CSV 解析与标签归一化的单测一律用本地 fixture，不依赖网络。

## 3. 速度算法

```
neutral = base_speed + 20 + ev        // ev ∈ [0, 32]
speed   = nature === 'boosted'  ? floor(neutral * 1.1)
        : nature === 'hindered' ? floor(neutral * 0.9)
        :                         neutral
```

- 等级固定 50，个体值按满值（31）计算。
- 每 1 点冠军努力值 = 50 级下 1 点速度。满 32 点比 0 点多 32 点能力值（这与主系列 252 点在 50 级提供的 +32 相同，只是冠军把可变努力值总量压缩到 66 点、单项上限 32）。
- 性格三态：加速 `+` / 中性 / 减速 `-`。

基准断言（与截图一致，作为单测用例）：

| 宝可梦 | 种族值 | EV | 性格 | 结果 |
| --- | --- | --- | --- | --- |
| 雷吉艾勒奇 | 200 | 32 | 加速 | 277 |
| 超级阿勃梭鲁 | 151 | 32 | 加速 | 223 |
| 超级化石翼龙 | 150 | 32 | 加速 | 222 |
| 超级大针蜂 | 145 | 32 | 加速 | 216 |

## 4. 模块划分

| 单元 | 职责 | 依赖 | 可测性 |
| --- | --- | --- | --- |
| `src/lib/speed/types.ts` | 共享类型：`Nature`、`SpeedEntry`、`SpeedRowItem` | 无 | 无需测 |
| `src/lib/pokeapi/csv.ts` | `parseCsv(text): Record<string,string>[]`，支持引号字段与 CRLF | 无 | 纯函数 |
| `src/lib/pokeapi/sources.ts` | 6 个 CSV 的 URL 常量 + `fetchCsvFiles(): Promise<RawCsvSet>`，`RawCsvSet = { pokemon, stats, species, speciesNames, forms, formNames }`（各为原始文本）；`Promise.all` 并发、显式判 `res.ok`；另有 `spriteUrl(pokemonId)` | 浏览器 `fetch` | 单测 mock `fetch` |
| `src/lib/speed/stats.ts` | `speedStat({baseSpeed, ev, nature}): number`（`ev` 越界钳制到 0–32 并取整）、徽章文案 `badgeText(ev, nature)`；类型从 `types.ts` 引入 | `types.ts` | 纯函数 |
| `src/lib/speed/buildSpeedTable.ts` | 6 段 CSV → `SpeedEntry[]`（过滤无速度种族值的行、缺名回退、形态标签归一化） | `csv.ts`、`types.ts` | 纯函数 + 小 fixture |
| `src/stores/speedline.ts` | 唯一持有网络与 localStorage 的单元：加载状态机、缓存、筛选状态、派生 getter | Pinia | 测 mock fetch |
| `src/views/SpeedLineView.vue` | 页面装配：控制条 + 虚拟化列表 + loading/error/空态 | store + 子组件 | 组件测 |
| `src/components/speed/SpeedControlBar.vue` | 搜索、世代、EV 滑块、性格切换 | props + emits | 组件测 |
| `src/components/speed/SpeedRow.vue` | 一行：档位值（仅档首显示）、种族值、sprite、主名、形态标签、徽章 | props | 组件测 |

### 数据结构

```ts
interface SpeedEntry {
  pokemonId: number      // sprite URL 用
  speciesId: number
  nameZh: string         // 物种中文名，缺失时回退英文 identifier
  formLabel: string | null  // 「超级」/「攻击形态」…；普通形态为 null
  baseSpeed: number
  generation: number     // 1..9，缺失为 0
  order: number          // pokemon.csv 的 order，同档位内稳定次序
}
```

### 形态标签归一化

不使用人工映射表，直接用官方中文名做一条字符串规则（`buildSpeedTable` 内部函数 `formLabelOf`）：

```
输入：formNameZh（pokemon_form_names.csv, lang 12）、speciesZh、form_identifier
1. form_identifier 为空           → null（普通形态，无标签）
2. formNameZh 存在：
   a. 去掉其中出现的所有 speciesZh 子串并 trim 分隔符
   b. 结果非空 → 用该结果（例：超级化石翼龙 − 化石翼龙 → 超级）
   c. 结果为空 → 用 formNameZh 原文
3. formNameZh 缺失 → form_identifier.replace(/-/g, ' ')
```

关联键：`pokemon_forms.pokemon_id === pokemon.id`，`pokemon_form_names.pokemon_form_id === pokemon_forms.id`。一个 pokemon 若匹配到多条 form，取 `form_identifier` 非空的第一条。

## 5. 状态与数据流

```
SpeedLineView onMounted
  → store.ensureLoaded()
      ├─ 缓存命中且未过期 → 直接 entries, status='ready'
      ├─ 缓存过期/无缓存 → status='loading' → Promise.all(6 CSV) → buildSpeedTable
      │                     → 写缓存 → status='ready'
      └─ 网络失败 → 有旧缓存(含过期) ? 用旧缓存 + degraded=true : status='error'
```

筛选状态（store 内，含默认值）：`ev = 32`、`nature = 'boosted'`、`query = ''`、`generation = null`（全部）。

控制条改动只更新 store 内的筛选状态；派生 getter 重新计算：

```ts
interface SpeedRowItem {
  entry: SpeedEntry
  speed: number
  tierStart: boolean   // 与上一行 speed 不同 → 本行是档位起点
  tierCount: number    // 仅 tierStart 有意义：该档成员数
}

speedRows = computed<SpeedRowItem[]>(() => {
  const items = entries.value
    .filter((e) => matchesGeneration(e) && matchesQuery(e))   // query 匹配 nameZh / formLabel 子串，忽略大小写
    .map((entry) => ({ entry, speed: speedStat({ baseSpeed: entry.baseSpeed, ev: ev.value, nature: nature.value }) }))
    .sort((a, b) => b.speed - a.speed || a.entry.order - b.entry.order)
  // 统计每个 speed 档的成员数，并为档位首行标记 tierStart / tierCount
  const sizes = new Map<number, number>()
  for (const it of items) sizes.set(it.speed, (sizes.get(it.speed) ?? 0) + 1)
  return items.map((it, i) => {
    const tierStart = i === 0 || items[i - 1].speed !== it.speed
    return { ...it, tierStart, tierCount: tierStart ? sizes.get(it.speed)! : 0 }
  })
})
```

**档位以「同档首行显示速度值 + 档位分隔线」呈现**（与截图一致），不引入独立组头行：所有虚拟项共用一个固定行高，`VirtualScroller` 的 `itemSize` 因此可以直接设定。这也让 `SpeedRow` 成为唯一的行渲染单元。

## 6. 缓存

- Key：`speedline-entries-v1`
- 值：`{ fetchedAt: number, entries: SpeedEntry[] }`（存**派生结果**，约 1300 条 ≈ 150KB；不存原始 CSV 文本，避免逼近 localStorage 配额）
- TTL：7 天。过期后重新拉取并显示加载态；拉取失败时回退旧缓存并显示「离线数据」提示。
- 写入失败（配额/隐私模式）→ 静默忽略，仅保留内存态。
- 提供手动刷新按钮（强制忽略缓存重拉）。

## 7. UI

沿用已建立的宝可梦主题（`--color-pk-*` 令牌、红色仅用于强调、Aura primary 已重映射为红色阶）。

- 页头：与技能统计页同款横幅样式（`rounded-2xl` + 插画背景 + 渐变遮罩），标题「速度线」
- 控制条卡片：搜索 `InputText`、世代 `Select`（选项「全部」+ 1–9）、EV `Slider`(0–32)、性格 `SelectButton`（三选一：加速/中性/减速）、刷新 `Button`
- 列表：单列虚拟化列表。每行左列为速度值——仅在档位首行显示（大字号 `tabular-nums`，旁边小字显示该档成员数），同档后续行左列留空；档与档之间用 `border-t border-pk-line` 分隔。行内容 = sprite(36px, `loading="lazy"`) + 主名 + 形态标签小 chip + 种族值小字 + 徽章
- 徽章：`{ev}{sign}`，sign 为 `+`/空/`-`；沿用截图的粉色底小圆角样式，用主题色而不是硬编码色值
- 性能：成员总数约 1300，使用 PrimeVue `VirtualScroller` 按行虚拟化（固定 `itemSize` = 行高，全展开，无折叠交互）
- 加载态：骨架行（保持列表节奏）；错误态：错误卡 + 「重试」按钮；降级态：顶部「离线数据」提示条；无搜索结果：复用精灵球空状态插画与文案风格

## 8. 错误处理

| 场景 | 行为 |
| --- | --- |
| 任一 CSV 请求失败 | 有缓存 → 降级用缓存 + 顶部提示；无缓存 → `error` 态与重试按钮 |
| 响应非 2xx | 同上（`fetch` 不抛错，需显式判 `res.ok`） |
| 中文名缺失 | 回退 `pokemon.identifier` 的可读形式（`-` → 空格） |
| 速度种族值缺失 | 该条跳过（理论不发生，防御式过滤） |
| sprite 加载失败 | `@error` 显示占位圆，不影响行内容 |
| localStorage 读写异常 | `try/catch` 吞掉，仅内存态 |
| 筛选后 0 条 | 空结果提示 + 「清除筛选」按钮（把 query/generation 复位） |

## 9. 测试

- **`stats.spec.ts`**：第 3 节表格四个基准值；EV=0 与 EV=32 的边界；三态性格的取整方向（向下取整）；非法 EV 越界钳制
- **`csv.spec.ts`**：普通行、CRLF、含引号与内嵌逗号、空行、空输入
- **`buildSpeedTable.spec.ts`**：小 fixture 断言只保留 `stat_id=6`、zh-hans 名字正确关联 species_id、形态标签归一化三种分支（含物种名前缀的「超级化石翼龙」→「超级」、不含的「攻击形态」原样保留、无 `form_identifier` → null）、缺中文名回退英文 identifier、同档位内按 `order` 稳定
- **`speedline.store.spec.ts`**：mock `fetch` 成功 → `ready` + 缓存写入；二次 `ensureLoaded` 命中缓存不再发请求；`fetch` 失败 + 有缓存 → `degraded`；`fetch` 失败 + 无缓存 → `error`；改动 EV / 性格 / query / 世代后 `speedRows` 的降序、`tierStart`、`tierCount` 正确
- **组件测**：`SpeedRow` 徽章文案（`32+` / `16` / `8-`）与档首才显示速度值；`SpeedControlBar` 四个控件的交互回传
- **`App.spec.ts`**：导航新增「速度线」标签断言
- PrimeVue 组件测试需 `global: { plugins: [PrimeVue] }`（沿用现有约定）

## 10. 路由与导航

- `src/router/index.ts`：新增懒加载路由 `/speed-line` → `SpeedLineView.vue`；`/` 仍重定向到 `/skill-stats`（不改动现有默认落地页）
- `src/components/TopNavBar.vue`：把单链接改为链接数组渲染，新增「速度线」，active 指示样式与现有一致

## 11. 验收标准

1. `pnpm type-check`、`pnpm test:unit`、`pnpm build` 全部通过
2. 浏览器首次访问：看到加载态 → 完整速度线列表按速度降序分档展示，雷吉艾勒奇 277 位于顶部（默认 EV=32、性格=加速）
3. 拖动 EV 到 0 或切换性格为减速：速度值、档位边界、排序、徽章同步变化
4. 搜索中文名（如「化石翼龙」）只剩相关条目；切世代只剩该世代
5. 刷新页面走缓存（Network 面板无 CSV 请求）；点击手动刷新重新拉取
6. 断网/失败场景显示错误卡与可用重试，不出现白屏
7. 控制台无未捕获错误；sprite 懒加载不阻塞首屏
