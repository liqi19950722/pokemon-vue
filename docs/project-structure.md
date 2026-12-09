# pokemon-vue 项目技术文档

> 更新日期：2026-12-09。本文档基于当前代码库实际状态撰写，覆盖：PokeAPI 接口清单、Dexie(IndexedDB) 数据结构、伤害计算公式与算法位置、项目结构与模块细节。
> 行号引用格式 `文件:行号`，均以当前工作区源码为准。

---

## 1. 项目概览

**定位**：一个本地优先（local-first）的宝可梦工具站——把 PokeAPI 全量数据一次性同步进浏览器 IndexedDB，之后断网也能秒开。功能分两大板块：

- **全国图鉴**（`/pokedex`、`/speed-line`、`/skill-stats`）：图鉴浏览/详情、速度线（种族值速度排序工具）、招式效果统计（运气统计）。
- **宝可梦冠军（Pokémon Champions）助手**（`/champions` 系路由）：冠军图鉴（SP 配点）、速度线、道具列表、宝可梦盒子、**伤害计算器**（本项目核心，公式经六轮对照审计，见 `docs/champions-damage-formula.md`）。

**技术栈**：

| 层 | 选型 | 说明 |
| --- | --- | --- |
| 框架 | Vue 3.5（Composition API + `<script setup>`）+ TypeScript | Vite 构建 |
| 状态 | Pinia | 仅 `sync` / `speedline` / `counter` 三个 store |
| 路由 | vue-router 5，全部懒加载 | `src/router/index.ts` |
| UI | PrimeVue 5 + `@primeuix/themes` + Tailwind CSS 4 | 组件级用 PrimeVue，布局配色用 Tailwind |
| 本地库 | Dexie 4（IndexedDB 封装） | `src/db/schema.ts`，库名 `speedline-db` |
| 测试 | Vitest + @vue/test-utils + jsdom | 39 个 spec，约 445 用例 |
| 工程 | ESLint + oxlint + Prettier + vue-tsc | 交付门禁：test/lint/build 三门禁全绿 + 浏览器冒烟 |

---

## 2. 项目结构

### 2.1 目录总览（分层架构）

```
pokemon-vue/
├── index.html / vite.config.ts / vitest.config.ts / eslint.config.ts / tsconfig.*
├── public/
│   └── sprites/               # 构建产物：本地化的宝可梦/道具像素图 SVG（npm run sprites:build 生成）
├── scripts/
│   └── build-sprites.mjs      # 从 PokeAPI/sprites GitHub 仓库下载 PNG 并无损转 SVG
├── docs/
│   ├── champions-damage-formula.md  # ★ 伤害公式权威口径 + 六轮审计记录（本项目算法的"宪法"）
│   ├── local-sprites.md             # 精灵图本地化方案说明
│   └── project-structure.md         # 本文档
└── src/
    ├── main.ts                # 应用入口：装配 Vue/Pinia/PrimeVue/router，首屏静默确保冠军种子
    ├── App.vue                # 根组件（TopNavBar + router-view）
    ├── router/index.ts        # 11 条路由（见 2.2）
    ├── assets/                # banner.png、pokeball-empty.png、main.css
    ├── views/                 # 页面层（12 个页面，见 2.2）
    ├── components/            # 页面级组件（champions/ common/ pokedex/ speed/）
    ├── stores/                # Pinia：sync.ts（同步编排唯一入口）、speedline.ts（速度线纯读库）、counter.ts（脚手架残留）
    ├── db/                    # 数据层：schema.ts（表定义+版本迁移）、queries.ts（读侧聚合）、box.ts（盒子 CRUD）
    ├── lib/
    │   ├── pokeapi/           # 上游接入层：http.ts、sync.ts、mappers.ts、dto.ts、sprites.ts、formLabelsZh.ts
    │   ├── champions/         # ★ 冠军算法层：damage.ts、damageMods.ts、stats.ts、natures.ts、calcState.ts
    │   ├── pokedex/           # 图鉴领域层：formCategories、relations、labels、moveOrder、statRanges、typeColors、audit
    │   ├── speed/             # 速度线：types、config、lines、mapper、stats
    │   ├── box/               # slots.ts（盒子格位换算）
    │   └── luck/              # summary.ts（招式命中运气汇总）
    └── data/                  # 打包种子：championsRules.ts（赛制名单）、itemCategoryLabels.ts（道具分类中文）
```

**数据流向**（自下而上单向依赖）：

```
PokeAPI REST ──getJson──► sync.ts（编排/裁剪） ──trim*Dto(mappers.ts)──► Dexie 14 张表
                                                                          │
views（页面） ◄── stores ◄── db/queries.ts（读侧聚合） ◄───────────────────┘
      │
      └──► lib/champions（damage.ts 等纯函数计算，只吃行数据，不触 DB）
```

关键设计：`lib/` 全部是**纯函数**（只依赖传入的行数据/配置对象），DB 读写只发生在 `db/` 与 `stores/`、view 层——这让伤害引擎可以完全脱离浏览器做单测。

### 2.2 路由与页面

| 路由 | 页面 | 职责 |
| --- | --- | --- |
| `/` | → 重定向 `/skill-stats` | |
| `/skill-stats` | `views/national/SkillStatsView.vue` | 招式命中/施加状态成功率的手工记录与统计（数据存 localStorage `skill-hit-stats`/`luck-status-counts`，id 对齐 `/move-ailment/`） |
| `/speed-line` | `views/national/SpeedLineView.vue` | 全国速度线：按种族值速度分档排序（性格三轴 ×1.1/×1.0/×0.9） |
| `/pokedex` | `views/national/PokedexView.vue` | 全国图鉴列表（文本/属性/世代过滤，Mega/极巨形态折叠） |
| `/pokedex/:id` | `views/national/PokedexDetailView.vue` | 详情页；`?mode=champions` 切冠军口径；展示六维/属性克制/特性/进化链/招式表 |
| `/champions/pokedex` | `views/champions/ChampionsPokedexView.vue` | 冠军图鉴：按赛制名单过滤 + SP 配点器（`ChampionsStatBuilder.vue`） |
| `/champions/speed-line` | `views/champions/ChampionsSpeedLineView.vue` | 冠军速度线（同引擎，allowedIds 过滤） |
| `/champions/items` | `views/champions/ChampionsItemListView.vue` | 最新赛制可用道具，按 item-category 分组；进页调 `ensureItemDetails` 兜底（同步已齐备时零请求短路） |
| `/champions/box` | `views/champions/ChampionsBoxView.vue` | 宝可梦盒子：30 页 × 30 格（5×6），一格一只，编辑器 `BoxEntryEditor.vue` |
| `/champions/damage-calc` | `views/champions/ChampionsDamageCalcView.vue` | ★ 伤害计算器（详见 §5） |
| `/sync` | `views/SyncView.vue` | 全量同步页：进度（8 阶段）、行数统计、失败/中止、清库重建 |

### 2.3 组件层

| 目录 | 组件 | 说明 |
| --- | --- | --- |
| `components/` | `TopNavBar.vue` | 顶部导航（两个板块分组） |
| `components/champions/` | `DamageFighterPanel.vue` | 计算器单侧配置面板（选宠/SP/性格/特性/道具/四招/段位/状态） |
| | `ChampionsStatBuilder.vue` | SP 投点器（66/32 约束、性格增减着色） |
| | `BoxEntryEditor.vue` / `BoxFighterPicker.vue` | 盒子条目编辑 / 选宠 |
| | `ChampionsRuleSelect.vue` | 赛制切换下拉 |
| `components/common/` | `GroupedSelect.vue` | 分组下拉（道具/招式选择复用） |
| `components/pokedex/` | `FormTabs.vue` / `TypeChip.vue` / `PokedexEvolutionTree.vue` | 形态切换 tab、属性徽章、进化树 |
| `components/speed/` | `SpeedCard/SpeedLine/SpeedConfigPopover/SpeedControlBar/SyncProgress` | 速度线展示与配置 |

### 2.4 工程命令

```sh
pnpm dev              # 开发（http://localhost:5173）
pnpm build            # type-check + vite build
pnpm test:unit        # vitest（约 445 用例）
pnpm lint             # oxlint + eslint --fix
pnpm sprites:build    # 一次性：下载像素图 PNG → public/sprites/**/*.svg
```

环境变量（均可缺省）：`VITE_POKEAPI_BASE`（默认 `https://pokeapi.co/api/v2`，http.ts:1）、`VITE_SPRITE_BASE`、`VITE_ITEM_SPRITE_BASE`、`VITE_ARTWORK_BASE`。

---

## 3. PokeAPI 接口清单

所有 REST 请求只有一个出口：`lib/pokeapi/http.ts` 的 `getJson()`（:107），统一行为：20s 超时、指数退避+抖动重试（默认 2 次，`withRetry` :43）、同 URL 并发去重（inflight Map）、**非 JSON 响应拦截**（Cloudflare 挑战页/代理劫持直接判失败，防脏数据入库）、手写并发池 `pool()`（:141，单条失败不中断整批）。

### 3.1 全量同步使用的端点（`lib/pokeapi/sync.ts` `ensurePokemonSync` :139）

**第一步 list 预热**——9 个资源各发一次 `GET /{resource}?limit=50000`（sync.ts:192-202），拿 `count`（水位线写进 meta）与全量 id+英文 identifier 集合：

| # | 端点 | 用途 | 产出 |
| --- | --- | --- | --- |
| 1 | `GET /pokemon?limit=50000` | 宝可梦行（含形态体）id 全集 | 期望集合 → `db.pokemon` |
| 2 | `GET /pokemon-species?limit=50000` | 物种 id 全集 | → `db.species` |
| 3 | `GET /type?limit=50000` | 属性 id 全集 | → `db.types` |
| 4 | `GET /ability?limit=50000` | 特性 id 全集 | → `db.abilities` |
| 5 | `GET /egg-group?limit=50000` | 蛋组 id 全集 | → `db.eggGroups` |
| 6 | `GET /evolution-chain?limit=50000` | 进化链计数（链明细按 species 引用的 id 拉） | → `db.evolutionChains` |
| 7 | `GET /move?limit=50000` | 招式 id 全集（lists 后先写英文预热行 `zhSyncedAt=null`，moveDetails 阶段再补明细） | → `db.moves`（sync.ts:358-377） |
| 8 | `GET /item?limit=50000` | 道具 id 全集（同上，itemDetails 阶段补明细） | → `db.items`（sync.ts:378-391） |
| 9 | `GET /nature?limit=50000` | 性格 id 全集 | → `db.natures` |

**第二步明细抓取**——按阶段补缺（`missing = list ids − 本地已有 ids`，强制刷新时全重抓），16 并发、每 100 行 `bulkPut` 分块落盘（中断续跑）：

| # | 端点 | 抓取策略 | 映射器 | 写入表 |
| --- | --- | --- | --- | --- |
| 10 | `GET /type/{id}` | dicts 阶段**每次全重抓**（量小且克制关系可能被调整） | `trimTypeDto`（mappers.ts:168） | `types` |
| 11 | `GET /egg-group/{id}` | 同上，每次全重抓 | `trimEggGroupDto`（:208） | `eggGroups` |
| 12 | `GET /nature/{id}` | 同上，每次全重抓 | `trimNatureDto`（:329） | `natures` |
| 13 | `GET /ability/{id}` | dicts 阶段补缺失 + **老行缺 `effectEn` 键的也重抓**（`abilityGaps`，:234；null=上游无文案不算缺） | `trimAbilityDto`（:190） | `abilities` |
| 14 | `GET /pokemon-species/{id}` | species 阶段只补缺 | `trimSpeciesDto`（:144） | `species` |
| 15 | `GET /evolution-chain/{id}` | chains 阶段只补缺（id 取自 species.evolution_chain URL） | `trimChainDto`（:254） | `evolutionChains` |
| 16 | `GET /pokemon/{id}` | pokemon 阶段只补缺（六维/身高体重/属性/特性/道具/可学招 id 集） | `trimPokemonDto`（:85） | `pokemon` + `pokemonMoves`（同事务） |
| 17 | `GET /move/{id}` | **moveDetails 阶段**补 `zhSyncedAt===null` 的差集（force 全量重抓） | `trimMoveDto`（mappers.ts:269） | `moves`（sync.ts:393-417） |
| 18 | `GET /item/{id}` | **itemDetails 阶段**补空壳/老行（缺键条件同 `ensureItemDetail`）；更新回填自增 `pk` | `trimItemDto`（:286） | `items`（sync.ts:419-455） |
| 19 | `GET /item-category/{identifier}` | itemDetails 落盘后按本批非空分类去重补抓 | `trimItemCategoryDto`（:305） | `itemCategories`（sync.ts:457-466） |

### 3.2 页面侧惰性兜底（默认同步已全量覆盖，正常零请求）

同步完成后以下 `ensure*` 函数的短路条件全部命中，页面调用不发请求；它们仅在同步失败漏网、老库未点同步等场景兜底，行为与同步阶段共用同一 mapper/条件语义：

| # | 端点 | 入口函数 | 短路条件（sync.ts:538-594） |
| --- | --- | --- | --- |
| L1 | `GET /move/{id}` | `ensureMoveDetails(moveIds)`（:538） | 行存在且 `zhSyncedAt!==null` 即跳过 |
| L2 | `GET /item/{id}` | `ensureItemDetail/ensureItemDetails`（:555/:580） | `zhSyncedAt!==null && categoryIdentifier!==undefined && effectEn!==undefined` 即跳过 |
| L3 | `GET /item-category/{identifier}` | `ensureItemCategory`（:572，item 明细成功后顺带） | `identifier` 已有行即跳过 |
| L4 | `GET /ability/{id}`（二次） | `ensureAbilityDetail`（:588） | 行存在且 `effectEn!==undefined` 即跳过（计算器受击方减伤特性用） |

> 口径：`effectEn=null` = 已核对、上游确无英文文案，视为补齐不再重抓；只有**键不存在**（字段上线前的老行）才触发补抓。

### 3.3 非 REST 数据源

| 来源 | 用途 | 位置 |
| --- | --- | --- |
| `raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/{id}.png`（经 gh-proxy 反代） | 官方绘大图运行时直连（1600px 全图不入库，~1.2GB） | `sprites.ts:18-24` |
| `PokeAPI/sprites` 仓库 PNG 清单（默认 jsDelivr CDN，`--base` 可换源） | `sprites:build` 下载像素图/道具图标 PNG，无损转 SVG 入 `public/sprites/` | `scripts/build-sprites.mjs` |
| PokeAPI 仓库 `pokemon_form_names.csv` | **一次性派生**中文形态标签字典（REST `/pokemon-form` 不提供 zh-Hans 形态名） | `formLabelsZh.ts`（`FORM_LABEL_ZH`，235 行） |
| 冠军官网公告页 + web-view 名单（一次性人工流程） | 赛制种子 `CHAMPIONS_RULE_SEEDS` 的生成来源 | `data/championsRules.ts:1-40` 头注释有完整生成步骤 |

**明确未使用**：`/pokemon-form`（用本地字典替代）、`/move-ailment` 接口（页面注释只是借用其 id 语义对齐）、`/character`、`/machine` 等其余端点。

### 3.4 响应 DTO 约定

`dto.ts` 只声明**用到的字段**且全部宽松（允许未知字段）；`mappers.ts` 负责裁剪入库。两个通用技巧：

- `parseIdFromUrl()`（mappers.ts:34）：所有 `{name,url}` 引用一律从 URL 尾段解析成数字 id 存储（外键语义），页面展示名再查本地表。
- `pickZhName()`（:45）：`names[]` 里挑 `language.name === 'zh-hans'`（注意区别于 `zh-hant`）；缺失回退可读化 identifier（`readable()` 把 `-` 换空格）。

---

## 4. Dexie 数据库（`speedline-db`）

### 4.1 版本与索引总览（`db/schema.ts:257-313`）

| DB 版本 | 内容 |
| --- | --- |
| v1 | 初版 10 表：pokemon / species / pokemonMoves / types / abilities / eggGroups / evolutionChains / moves / items / meta |
| v2→v3 | items 主键改自增 `++pk`（上游 identifier 不唯一，实测 roseli-berry 两条；同 id 也可重复） |
| v4 | 数据迁移：按存量 `formIdentifier` 原地重写 `formLabel`（补极巨化字典键、清 isDefault 占位后缀错标） |
| v5 | `championsRules` 表（种子静态入库，同步流程不碰） |
| v6 | `itemCategories` 表 |
| v7 | `natures` 表 |
| v8 | `boxEntries` 表（用户数据，唯一复合索引 `&[page+slot]` 兜底"一格一只"） |

另有独立的**语义版本** `SCHEMA_VERSION = 1`（schema.ts:255）：字段含义变化时递增，读侧（`readSyncMeta` queries.ts:95）发现 meta 里记录不一致 → 清库重同步。未写进 stores 字符串的字段**仍会被存储**，只是不可索引查询。

### 4.2 表结构明细

> JSON 用例为**示意值**（结构与真实行一致；带 ★ 的字段值取自 `docs/champions-damage-formula.md` 审计中浏览器实测的库内真值）。所有表都有 `syncedAt/zhSyncedAt` 时间戳字段（epoch ms）。

#### 4.2.1 `pokemon` —— 宝可梦行（一行 = 一个 pokemon 实体，形态体独立成行）

主键 `id`（上游 pokemon id）；索引：`dexNumber, speciesId, generation, order, nameZh, [generation+order]`。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | number | 主键，上游 pokemon id（形态体如超级形态是独立 id，如 ★10042） |
| speciesId | number | species URL 解析的 id；形态体也指向基础物种 |
| dexNumber | number | 全国图鉴编号（恒 = speciesId，显式存储便于 `#142` 展示） |
| identifier | string | 英文 identifier（`aerodactyl-mega`） |
| nameZh | string | zh-Hans 名（finalize 阶段从 species 反范式化覆盖；缺失回退可读化英文） |
| formLabel | string \| null | 本地字典派生形态标签（「超级」等）；普通形态 null |
| generation | number | 世代 id（反范式化自 species；缺失 0） |
| order | number | 上游 order（形态体与基础形态同 dexNumber 时靠它排序） |
| isDefault | boolean | 是否默认形态行 |
| baseSpeed | number | 速度种族值（速度线读侧唯一必需字段） |
| stats | Record\<StatKey, number\> | 六维种族值（hp/attack/defense/special-attack/special-defense/speed） |
| height / weight | number | 身高（0.1 米）/ 体重（0.1 千克） |
| typeIds | number[] | 属性上游 id 数组（→ types 表） |
| abilities | `{id,slot,hidden}[]` | 特性引用（id=上游 ability id，hidden=是否隐藏特性） |
| heldItemIds | number[] | 可持道具上游 id（→ items.id，非 pk） |
| formId | number | 首个 form 的上游 id（缺省回退 pokemon id） |
| formIdentifier | string \| null | 形态后缀（`'mega'`/`'attack'`…），无形态 null |
| syncedAt | number | 写入时间戳 |

```json
{
  "id": 142, "speciesId": 142, "dexNumber": 142,
  "identifier": "aerodactyl", "nameZh": "化石翼龙", "formLabel": null,
  "generation": 1, "order": 194, "isDefault": true, "baseSpeed": 130,
  "stats": { "hp": 80, "attack": 105, "defense": 65, "special-attack": 60, "special-defense": 75, "speed": 130 },
  "height": 18, "weight": 590,
  "typeIds": [6, 3],
  "abilities": [{ "id": 39, "slot": 1, "hidden": false }, { "id": 128, "slot": 3, "hidden": true }],
  "heldItemIds": [],
  "formId": 142, "formIdentifier": null, "syncedAt": 1733000000000
}
```

形态体行示例（体现 4 个形态字段差异）：

```json
{
  "id": 10042, "speciesId": 142, "dexNumber": 142,
  "identifier": "aerodactyl-mega", "nameZh": "超级化石翼龙", "formLabel": "超级",
  "formId": 750, "formIdentifier": "mega", "isDefault": false, "baseSpeed": 142, "…": "其余同上"
}
```

#### 4.2.2 `species` —— 物种行

主键 `id`；索引：`generation, nameZh`。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | number | 主键（= dexNumber） |
| identifier | string | 英文 identifier |
| nameZh | string | zh-Hans 名（`names[]` 挑 zh-hans） |
| generation | number | 世代 id（1..9） |
| isLegendary / isMythical / isBaby | boolean | 三级神兽/宝宝标记 |
| captureRate | number \| null | 捕获率 0..255 |
| genderRate | number \| null | 雄性比例 = (8−genderRate)/8；−1 无性别 |
| baseHappiness | number \| null | 初始亲密 |
| growthRate | string \| null | 经验曲线 identifier（如 `'slow'`） |
| habitatId / colorId | number \| null | 生境/颜色 id（habitat 无独立表，labels.ts:62 按固定 id 配中文） |
| eggGroupIds | number[] | 蛋组 id（→ eggGroups） |
| evolutionChainId | number \| null | 进化链 id（= 链首 species id） |
| syncedAt | number | 时间戳 |

```json
{
  "id": 142, "identifier": "aerodactyl", "nameZh": "化石翼龙", "generation": 1,
  "isLegendary": false, "isMythical": false, "isBaby": false,
  "captureRate": 45, "genderRate": 1, "baseHappiness": 70, "growthRate": "slow",
  "habitatId": null, "colorId": 4, "eggGroupIds": [4], "evolutionChainId": 142,
  "syncedAt": 1733000000000
}
```

#### 4.2.3 `pokemonMoves` —— 宝可梦可学招式表（一行一只）

主键 `pokemonId`。拆分原因：`/pokemon` 明细的 moves 数组很大，独立表让 pokemon 行瘦身、详情页单独取。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| pokemonId | number | 主键 |
| moveIds | number[] | 可学招式上游 id 全集（顺序保留上游返回序） |
| syncedAt | number | 时间戳 |

```json
{ "pokemonId": 142, "moveIds": [89, 437, 398, 242], "syncedAt": 1733000000000 }
```

#### 4.2.4 `types` —— 属性表（伤害计算器相性来源）

主键 `id`；唯一索引 `&identifier`。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | number | 主键（1=一般 … 18=妖） |
| identifier | string | `'rock'` 等 |
| nameZh | string | 中文名 |
| damageRelations | TypeDamageRelations | 六组克制 id 数组：`doubleDamageTo/halfDamageTo/noDamageTo/doubleDamageFrom/halfDamageFrom/noDamageFrom`（存的是**属性 id**，URL 已解析） |
| moveDamageClass | string \| null | 物/特/属性分类 |
| syncedAt | number | 每次同步全重抓 |

```json
{
  "id": 6, "identifier": "rock", "nameZh": "岩石",
  "damageRelations": {
    "doubleDamageTo": [3, 7, 10, 15],
    "halfDamageTo": [2, 5, 9],
    "noDamageTo": [],
    "doubleDamageFrom": [2, 5, 9, 11, 12],
    "halfDamageFrom": [1, 3, 4, 10],
    "noDamageFrom": []
  },
  "moveDamageClass": "physical",
  "syncedAt": 1733000000000
}
```

（`doubleDamageTo: [3,7,10,15]` = 飞行/虫/火/冰，★与库内实测一致，伤害公式文档第三轮引用过。）

#### 4.2.5 `abilities` —— 特性表

主键 `id`；唯一索引 `&identifier`。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | number | 上游 ability id |
| identifier | string | `'speed-boost'` |
| nameZh | string | 中文名（如「加速」） |
| effectZh | string \| null | 最新 zh-Hans flavor_text（`effect_entries` 无中文），空白折叠 |
| effectEn | (string \| null)? | 英文 `short_effect` 原文——**受击方减伤特性解析源**（老同步行缺字段时：点同步即走 dicts `abilityGaps` 补抓；未点同步则由页面 `ensureAbilityDetail` 兜底） |
| generationId | number \| null | 引入世代 |
| isMainSeries | boolean | 正作特性 |
| syncedAt | number | 时间戳 |

```json
{
  "id": 116, "identifier": "solid-rock", "nameZh": "坚硬岩石",
  "effectZh": "效果绝佳的招式所造成的伤害会有所减轻。",
  "effectEn": "Decreases damage taken from super-effective moves by 1/4.",
  "generationId": 4, "isMainSeries": true, "syncedAt": 1733000000000
}
```

（`effectEn` 文案模式即 `damageMods.parseAbilityDefense` 的解析锚点，★实测库内值。）

#### 4.2.6 `eggGroups` —— 蛋组表

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | number | 主键 |
| identifier | string | 英文 |
| nameZh | string | 中文 |
| syncedAt | number | 每次全重抓 |

```json
{ "id": 4, "identifier": "flying", "nameZh": "飞行组", "syncedAt": 1733000000000 }
```

#### 4.2.7 `evolutionChains` —— 进化链表

主键 `id`（= 链首 species id）；多值索引 `*speciesIds`（`where('speciesIds').equals(x)` 反查链）。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | number | 链 id（= 链首 species id） |
| speciesIds | number[] | 链上全部物种 id（便于反查/批量取 species 行） |
| root | `{speciesId, children[]}` | 递归树；节点 `children[{speciesId, details, children}]` |
| root.children[].details | Record\<string, unknown\>[] | `evolution_details` 压缩结果：trigger 存名字、`{name,url}` 对象压成 `xxId` 数字、null/false 丢弃 |
| syncedAt | number | 时间戳 |

```json
{
  "id": 1, "speciesIds": [1, 2, 3],
  "root": {
    "speciesId": 1,
    "children": [{
      "speciesId": 2,
      "details": [{ "trigger": "level-up", "min_level": 16 }],
      "children": [{ "speciesId": 3, "details": [{ "trigger": "level-up", "min_level": 36 }], "children": [] }]
    }]
  },
  "syncedAt": 1733000000000
}
```

#### 4.2.8 `moves` —— 招式表（list 空壳预热 → 同步 moveDetails 阶段补齐中文明细）

主键 `id`；唯一索引 `&identifier`；索引 `generation`。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | number | 上游 move id |
| identifier | string | 英文（list 预热即有） |
| nameZh | string \| null | 中文名；**null = 明细未抓** |
| typeId | number \| null | 属性 id（伤害计算器 STAB/相性用） |
| damageClass | string \| null | `'physical'/'special'/'status'`（选物攻/特攻轴） |
| power | number \| null | 威力（null = 变化招或未知） |
| pp / accuracy / priority | number \| null | PP / 命中 / 优先度（精神场地阻先制用 priority） |
| generation | number \| null | 引入世代 id |
| target | string \| null | 目标 identifier——**双打范围招 ×0.75 的判定源**（`all-other-pokemon`/`all-adjacent`/`all-opponents`） |
| zhSyncedAt | number \| null | null = 仅英文预热行；同步 moveDetails 阶段或页面 `ensureMoveDetails` 兜底补齐后写时间戳（两处补抓同条件） |

```json
{
  "id": 89, "identifier": "earthquake", "nameZh": "地震",
  "typeId": 5, "damageClass": "physical", "power": 100,
  "pp": 10, "accuracy": 100, "priority": 0, "generation": 1,
  "target": "all-other-pokemon", "zhSyncedAt": 1733000100000
}
```

#### 4.2.9 `items` —— 道具表（主键自增 pk）

主键 `++pk`；普通索引 `id`；唯一性**不保证**（`identifier` 普通索引，上游实测有重名）。读侧一律 `where('id').equals()` 取最早一条（queries.ts:50）。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| pk | number? | Dexie 自增主键；更新已有行必须回填 |
| id | number | 上游 item id（外键语义：`heldItemIds`/`boxEntries.itemId` 指向它） |
| identifier | string | 英文（上游不保证唯一） |
| nameZh | string \| null | 中文名（null = 明细未抓） |
| cost / flingPower | number \| null | 售价 / 投掷威力 |
| isBattleItem | boolean \| null | 战斗道具标记（当前映射器恒写 null，预留） |
| attributes | string[] | 道具属性 identifier（如 `'held'`、`'countable'`） |
| zhSyncedAt | number \| null | 明细补齐时间戳（同步 itemDetails 阶段或页面 `ensureItemDetail` 兜底，两处同条件） |
| categoryIdentifier | string? \| null | 上游 item-category 名（`'mega-stones'`）；undefined = 老行需重抓 |
| flavorZh | string? \| null | zh-hans flavor 描述（道具页 tooltip） |
| effectEn | string? \| null | 英文 `short_effect`——**伤害计算器道具效果解析源**；缺键视为老行重抓，null=上游无 en 文案（不重抓） |

```json
{
  "pk": 247, "id": 247, "identifier": "life-orb", "nameZh": "生命宝珠",
  "cost": null, "flingPower": 30, "isBattleItem": null,
  "attributes": ["countable", "held", "magic-usable", "transferable", "usable-overworld"],
  "zhSyncedAt": 1733000200000,
  "categoryIdentifier": "other",
  "flavorZh": "效果绝佳的招式的威力会提高，但每次使用招式攻击后会受到伤害。",
  "effectEn": "Attacks of the holder do 30% extra damage, but the holder takes damage each time it attacks."
}
```

（生命宝珠站内 id ★247，非国际图鉴 265；`effectEn` 中的 `% extra damage` 片段即 `parseItemEffect` 的 `EXTRA_DAMAGE` 正则锚点，具体原文以上游为准。）

#### 4.2.10 `itemCategories` —— 道具分类表

主键 `++pk`；`id` 索引、`&identifier` 唯一。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| pk | number? | 自增主键 |
| id | number | 上游分类 id |
| identifier | string | 如 `'mega-stones'` |
| nameZh | string \| null | 上游暂无 zh-hans（恒 null，留接口）；**分组中文标题走本地词条表 `data/itemCategoryLabels.ts`** |
| syncedAt | number | 时间戳 |

```json
{ "pk": 12, "id": 12, "identifier": "mega-stones", "nameZh": null, "syncedAt": 1733000300000 }
```

#### 4.2.11 `natures` —— 性格表

主键 `id`；唯一索引 `&identifier`。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | number | 上游性格 id |
| identifier | string | `'brave'` |
| nameZh | string | 中文名（zh-hans 上游齐全，缺失回退可读化） |
| increasedStat | StatKey \| null | 加成项（HP 上游从不加成；中性 null） |
| decreasedStat | StatKey \| null | 减益项 |
| syncedAt | number | 每次全重抓 |

```json
{ "id": 3, "identifier": "brave", "nameZh": "勇敢", "increasedStat": "attack", "decreasedStat": "speed", "syncedAt": 1733000400000 }
```

#### 4.2.12 `championsRules` —— 冠军赛制表（主键 code）

非 PokeAPI 数据：打包种子 `data/championsRules.ts` 幂等装载（`ensureChampionsSeed`，queries.ts:231），来源是冠军官网公告页名单（文件头注释记录了完整生成流程）。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| code | string | 主键，赛制代号（如 `'M-D'`） |
| label | string | 展示名 |
| validFrom / validTo | string | 使用期（ISO 日期） |
| sourceUrl / pokemonSourceUrl / itemSourceUrl | string | 公告/名单出处留档 |
| pokemonIds | number[] | 参赛名单 = db.pokemon 行 id（基础形态行 + 超级形态行） |
| itemIds | number[] | 可用道具上游 id（历史赛制官方未发布 → 空） |
| itemNames | Record\<number, string\> | 道具 id → 冠军页官方中文名（覆盖上游 zh） |
| notes | string[] | 特别要素备注 |
| syncedAt | number | 种子生成时间（常量） |

```json
{
  "code": "M-D", "label": "M-D（2026-11-12 起）",
  "validFrom": "2026-11-12", "validTo": "2027-02-11",
  "sourceUrl": "https://news.pokemon-home.com/sc/page/878.html",
  "pokemonSourceUrl": "…", "itemSourceUrl": "…",
  "pokemonIds": [3, 10305, 10035],
  "itemIds": [247, 248],
  "itemNames": { "247": "生命宝珠" },
  "notes": ["可使用超级进化"],
  "syncedAt": 1733500000000
}
```

#### 4.2.13 `boxEntries` —— 宝可梦盒子（用户自产数据）

主键 `++id`；唯一复合索引 `&[page+slot]`（撞格 → Dexie ConstraintError，调用方转 UI 提示）；索引 `page, pokemonId`。同步流程与清库**不碰**此表。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | number? | 自增主键，新建省略 |
| page | number | 页码 1..30 |
| slot | number | 页内格号 0..29（行优先 `slot = row*5 + col`，见 `lib/box/slots.ts`） |
| pokemonId | number | db.pokemon.id（可为形态体行 id） |
| natureId | number \| null | db.natures.id |
| sp | Record\<StatKey, number\> | 六维 SP 投点（合计 ≤66、单项 ≤32，`lib/champions/stats.ts` 约束） |
| abilityId | number \| null | 上游 ability id |
| itemId | number \| null | 上游 item id（非 pk） |
| moveIds | number[] | 最多 4 个上游 move id，按格序 |
| createdAt / updatedAt | number | `db/box.ts` 写入时维护 |

```json
{
  "id": 1, "page": 1, "slot": 0, "pokemonId": 10042, "natureId": 3,
  "sp": { "hp": 0, "attack": 32, "defense": 0, "special-attack": 32, "special-defense": 0, "speed": 2 },
  "abilityId": 39, "itemId": 247,
  "moveIds": [89, 437, 398, 242],
  "createdAt": 1733600000000, "updatedAt": 1733600500000
}
```

#### 4.2.14 `meta` —— 键值杂项表

主键 `&key`（string），`value` 任意 JSON。读写走 `getMeta/putMeta`（schema.ts:318-325）。当前两个 key：

| key | value 形状 | 说明 |
| --- | --- | --- |
| `'sync'` | SyncMeta（schema.ts:237） | 同步完成标记：`completed` 布尔、`completedAt`、`totals`（各 list 端点 count 水位线）、`dataSchema`（语义版本，不一致清库重同步）、`failures`（失败 id 按资源分组）、`partialDone` |
| `'syncLock'` | `{at: number}` | 多标签页互斥锁；持有超 15 分钟视为上个标签页崩溃留下的僵尸锁，照常接管（sync.ts:83,160-167） |

```json
{
  "key": "sync",
  "value": {
    "completed": true, "completedAt": 1733700000000,
    "totals": { "pokemon": 1025, "pokemon-species": 1025, "type": 18, "ability": 335, "egg-group": 15, "evolution-chain": 488, "move": 960, "item": 420, "nature": 25 },
    "dataSchema": 1, "failures": { "pokemon": [] }, "partialDone": 0
  }
}
```

### 4.3 读侧聚合（`db/queries.ts`）

页面不直接摸表，统一走 queries.ts：`searchPokemon`（全表读入内存过滤，1351 行规模无需多值索引）、`getPokemonDetailBundle`（详情页一次性聚合 pokemon+species+全 types+abilities+heldItems+chain+chainSpecies+moveIds）、`getPokemonSiblings`（同物种形态 tab）、冠军赛制三函数（种子装载幂等、按 validFrom 排序、取最新）。形态可见性折叠（Mega/极巨/纯外观形态不进列表）在 `lib/pokedex/formCategories.ts`：`listVisibleRows / speedlineVisibleRows / tabVisibleSiblings`。

---

## 5. 伤害计算：公式与算法位置

> **必读配套文档**：`docs/champions-damage-formula.md`——Pokémon Champions 伤害口径的权威调研（来源 52poke/GameWith/Bulbapedia/PS champions dexmod/ChampDex + 游戏内官方文案截图），记录了六轮对照审计（P0 系数 22、P1 急所穿壁、P2 中毒激升×2、P3 青草场地白名单、道具末段五舍六入、减伤特性、气象球×2 等）与全部存疑项。以下公式以当前实现为准。

### 5.1 完整计算管线

**① 面板数值 → 最终能力值**（冠军无 IV/EV/等级，等效 L50+满 IV；SP 合计 66、单项 ≤32）——`championStat`，`src/lib/champions/stats.ts:13`：

```
HP   = 种族值 + SP + 75                    （性格不修正 HP）
其余 = floor((种族值 + 20 + SP) × 修正)     （性格加成 ×1.1、减益 ×0.9，整数 ×110/×90÷100 防浮点）
```

`finalStatsOf()`（damage.ts:82）逐维调用，输出 `FinalStats` 六维。

**② 基础伤害 bd**（L50 → 等级项 `2L/5+2 = 22`；前半段逐层向下取整）——`prepare()` 内联，`damage.ts:398-399`：

```
inner = floor( floor( 22 × 威力' × 攻' ÷ 防' ) ÷ 50 ) + 2
  威力' = 招式威力 × 特性/道具威力倍率(powerMult)   （气象球天气中另 ×2，damage.ts:390）
  攻'  = 攻击(或特攻)最终值 × 特性攻倍率(attackMult) × 能力阶级倍率(段)
  防'  = 防御(或特防)最终值 × 天气特防/防御加成 × 能力阶级倍率(段)
```

**③ 其余修正连乘 → 一次五舍六入**得 `preRandom`（damage.ts:400，`halfDownFrac`）：

```
preRandom = halfDown( bd × F )
F = Π(天气 ×1.5/×0.5) · Π(场地 ×1.3/×0.5) · 暴击 ×1.5(狙击手 2.25)
    · 灼伤 ×0.5 · 帮助 ×1.5 · 双打范围招 ×0.75 · 屏幕(单打 0.5/双打 2-3)
```

各乘子的触发条件（`prepare()`，damage.ts:292-362）：

| 乘子 | 值 | 条件 | 代码位置 |
| --- | --- | --- | --- |
| 天气 | 火 ×3/2（sun/harshSun）、水 ×3/2（rain/heavyRain），反向 ×1/2 | 生效属性匹配 | damage.ts:324-330 |
| 天气封锁 | 直接判"使用失败"（blocked='weather'） | 大雨×火招、大日照×水招 | damage.ts:309-314 |
| 场地增伤 | ×13/10 | 电气×电 / 青草×草 / 精神×超能 | damage.ts:332-338 |
| 薄雾 | 龙 ×1/2 | terrain=misty | damage.ts:339-341 |
| 青草场地 | 仅 `earthquake/bulldoze/magnitude` ×1/2（白名单 `GRASSY_HALVED_GROUND_MOVES`，十万马力等不吃） | terrain=grassy | damage.ts:147,342-344 |
| 暴击 | ×3/2；狙击手 `critOverride`=×9/4 | 恒算两档（normal/crit 各出一条结果） | damage.ts:345 |
| 灼伤 | 物理 ×1/2，毅力等 `burnImmune` 豁免 | burn 勾选 | damage.ts:346 |
| 帮助 | ×3/2 | helping 勾选 | damage.ts:347 |
| 双打范围招 | ×3/4，仅 `isSpreadTarget(target)`（`all-other-pokemon/all-adjacent/all-opponents`） | doubles 勾选 | damage.ts:144,348 |
| 屏幕 | 反射壁/极光幕→物理，光墙/极光幕→特殊；单打 ×1/2、双打 ×2/3；**Champions 口径急所穿壁**（`&& !crit`） | screens 勾选 | damage.ts:349-362 |
| 天气防御加成 | 沙暴：受击方岩石 → 特防 ×3/2；下雪：受击方冰 → 防御 ×3/2 | 按受击属性 | damage.ts:371-384 |
| 能力阶级 | 正段 ×(2+n)/2、负段 ×2/(2−s)，±6 钳制；暴击时攻方钳 ≥0、防方钳 ≤0（无视不利段、保留有利段） | stages | damage.ts:93-97，用于 :367/:385 |
| 精神场地 | priority>0 直接拦截（blocked='psychic-terrain'） | 先制招 | damage.ts:303-305 |

**④ 16 档随机数 → 末端链**（`finalizeRoll`，damage.ts:424-431；`damageOf` 循环 pct=85..100，:449）：

```
dmg = floor( preRandom × pct/100 )                  // 随机数，向下取整
dmg = halfDown( dmg × STAB )                        // 本系加成（×3/2；适应力 stabOverride ×2）
dmg = floor( dmg × 相性倍率 )                        // 属性克制，向下取整
dmg = halfDown( dmg × finalMult )                   // 道具增伤（生命宝珠等）末段生效（第二轮口径修正）
返回 max(dmg, 1)
```

相性倍率（`typeEffectiveness`，damage.ts:107-130）：对受击每个属性查攻方属性的 `damageRelations`——免疫短路返回 0；×2/×½ 连乘（分数运算 `Frac{n,d}` 全程整数，damage.ts:5-33）；**乱流**时电/冰/岩对飞行按 1× 计（`WINDS_SUPPRESS_IDENTIFIERS`，damage.ts:100）；**受击方减伤特性**（坚硬岩石/过滤/棱甲）仅在相性 >1× 且非免疫时乘 `defenderAbility.mult`（damage.ts:407-411）。

变属性招式（`resolveMoveType`，damage.ts:258）：气象球按天气变 火/水/岩/冰，大地之力按场地变 电/草/妖/超能。

### 5.2 特性/道具/回复的修正层（`lib/champions/damageMods.ts`，纯函数）

| 函数 | 位置 | 职责 |
| --- | --- | --- |
| `resolveAttackMods` | damageMods.ts:120 | 攻方特性白名单 switch → `MoveMods`：适应力 STAB×2、狙击手暴击 9/4、技术大师威力≤60 ×1.5、大力士/纯力攻击×2、毅力（灼伤×2 攻+豁免减半）、**中毒激升**（Champions M-D 口径：攻方中毒物理招威力 ×2，接触限制未建模）、overgrow/blaze/torrent/swarm（HP≤1/3 对应属性 ×1.5）；再叠加道具 `ItemEffect` |
| `parseItemEffect` | :63 | 用稳定正则解析 `/item` 英文 `short_effect`：`X-type moves ...N% more damage`（属性提升道具）、`Holder Physical/Special attacks do N%`（讲究系列）、`N% extra damage`（生命宝珠→finalPct）、`Restores 1/16`（吃剩的东西）、`Consumed at 1/2 max HP...1/4`（文柚果）、`super-effective ...-type attack to halve`（减弱果）；解析失败静默忽略 |
| `parseAbilityDefense` | :237 | 受击方减伤特性两种文案：`Decreases damage taken from super-effective moves by N/M`、`Reduces super-effective damage to X×` → mult |
| `resolveHealProfile` | :197 | 回复画像：青草场地/吃剩的东西各自 floor(maxHp/16) 可叠加、文柚果一次性 +floor(maxHp/4) |
| `firstHitMultiplier` | :209 | 减弱果首击 ×1/2（仅当该招确实克制） |

### 5.3 输出与击倒判定

`calcMoveDamage(input)`（damage.ts:465）对同一输入算 `normal` + `crit` 两条 `MoveDamage`：16 档 rolls、min/max、占当前 HP 百分比、相性倍率、factors 徽标文案数组。击倒判定 `turnsToKo`（:486，模拟 30 回合内含回复结算与文柚果/弱点果首击）→ `verdictText`（:522）输出「确定击杀！/ 确定 N 次攻击击倒 / 可能击杀（k/16）/ 免疫 / 变化招式 / 被精神场地无效」等中文判定。

### 5.4 调用链与配置状态

```
ChampionsDamageCalcView.vue（视图：天气/场地/双打全局开关，computed 触发重算）
  ├─ 双侧状态对象 FighterCalcState（calcState.ts:32：选宠 bundle、SP、性格、特性、道具、
  │   四招+威力覆盖 movePowers、七维段位 stages、burn/poisoned/helping/showCrit、屏幕、当前 HP）
  ├─ 选宠/选招兜底（同步已齐备时短路）：ensureMoveDetails / ensureItemDetail / ensureAbilityDetail
  ├─ resolveMoveType → resolveAttackMods / parseItemEffect / parseAbilityDefense（damageMods.ts）
  ├─ finalStatsOf（含 championStat） → CalcInput
  └─ calcMoveDamage → damageOf → finalizeRoll →（面板渲染）verdictText
```

回归锚点全部固化在 `src/__tests__/damage.spec.ts` / `damageMods.spec.ts`（含参照计算器逐值截图锚点组：暗影球 156~187、淘金潮全体 87~103、青草滑梯 203~246、十万马力 91~109、晴天气象球 198~234 等）。

---

## 6. 其余细节速览

- **同步编排**（sync.ts）：八阶段 `lists → dicts → species → chains → pokemon → moveDetails → itemDetails → finalize`，进度经 `onProgress` 上报 `stores/sync.ts`（同步页唯一调用方，速度线页纯读库）。新鲜期 `SOFT_TTL_MS = 30 天`（:91）内命中直接 `fromCache`，但**老库补数据不短路**：natures 为空（v7 前老库）或任一 ability 行缺 `effectEn` 键（undefined，字段上线前的老行；null=上游无文案不算缺）时照常走增量，只补差集不重抓明细（:161-176）。`finalize` 做反范式化（nameZh/generation 回写 pokemon 行）、上游删号自愈（孤儿清理）、完成护栏（pokemon < 500 或 < 期望一半、失败率 > 2% → 抛 `SyncIncompleteError`，防拦截页污染健康库）；meta.failures 按 pokemon/moves/items 分组记录失败 id。收尾 `navigator.storage.persist()` 降驱逐概率。招式/道具中文明细已并入默认同步，页面 `ensure*` 惰性函数保留为幂等兜底（见 §3.2）。
- **速度线模块**（lib/speed）：三档=性格轴 ×1.1/×1.0/×0.9（config.ts，文案数值单点定义）；努力值每只×每档独立（`evByNature`，从哪行徽章开面板就只改那档），未设置吃档位默认（`defaultEv`：0速 0、其余 32；设置值经 `evForNature` 钳制取整）；`finalSpeed` 含性格三档与个体配置 EV（上限 32）：`speedStat = (base + 20 + ev) × 性格修正`——这是主系列 50 级公式在冠军规则（每点努力=1 能力）下的化简（stats.ts:24-31 注释），另支持麻痹/顺风与能力阶级倍率（±6 钳制）；同档连续段按 perRow 切片成虚拟滚动行（lines.ts，行高恒 1 卡高是 VirtualScroller 定长前提）。
- **图鉴领域层**（lib/pokedex）：`formCategories` 形态折叠谓词（超级/极巨/纯外观形态不进列表）、`labels` 中文标签与列表缩写（HP/Atk/Def/Spa/Spd/Spe）、`habitat` 按上游固定 id 配中文、`moveOrder` 第一世代标准属性序、`statRanges` 六维条量程、`typeColors` 18 色属性配色（数据驱动 inline style，不走 Tailwind token）、`audit` 数据体检。
- **盒子**（lib/box + db/box.ts）：5×6=30 格/页、30 页 900 格上限；`findFreeSlot` 逐格扫空位；一格一只由 `&[page+slot]` 唯一索引在写入侧兜底。
- **运气统计**（lib/luck + SkillStatsView）：手工记录招式 命中/出手 与状态 施加/命中，`summarizeLuck` 汇总出命中率与评价；纯 localStorage，不占 Dexie。
- **测试门禁**：39 个 spec 覆盖 http 重试/去重/拦截页防御、mappers 裁剪、同步流程（含僵尸锁/护栏）、Dexie 迁移（fake-indexedDB）、伤害锚点、全部页面组件。项目交付标准（AGENTS 约定）：vitest + build + lint 三门禁全绿，且 localhost:5173 浏览器冒烟留证。
