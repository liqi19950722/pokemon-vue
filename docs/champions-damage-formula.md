# 宝可梦冠军（Pokémon Champions）伤害公式研究与修复方案

> 调研日期：2026-12-08。调研对象：`src/lib/champions/damage.ts`、`damageMods.ts`、`stats.ts`、`src/__tests__/damage.spec.ts`。
> 说明：官网（[pokemonchampions.jp/ja/battle](https://www.pokemonchampions.jp/ja/battle/)）仅介绍对战模式，未公开伤害公式；权威口径来自 52poke 百科、GameWith、Bulbapedia、Pokémon Showdown champions dexmod 源码及第三方计算器 ChampDex（自称每日与 Smogon 对照校验）。

## 宝可梦冠军伤害计算方式（权威口径）

1. **等级与能力体系**：Champions 没有个体值、努力值与等级。每只宝可梦最多分配 66 点能力点数（SP），单项上限 32；性格/薄荷被简化为"能力调整"（±10%）。能力值"与等级 50 且满个体值的状态下计算得到的能力值相当"，第 1 点 SP 折 4 EV、之后每点折 8 EV，因此在 L50 下每点 SP 恰好 +1 能力。
   - 来源：[52poke Pokémon Champions 页](https://wiki.52poke.com/wiki/Pok%C3%A9mon_Champions)、[PS champions dexmod 源码（statModify）](https://github.com/smogon/pokemon-showdown/blob/master/data/mods/champions/scripts.ts)、[ChampDex FAQ](https://champdex.com/tools/damage-calculator)、[宝可梦猜猜乐 EV/IV/SP 换算](https://wiki.52poke.com/wiki/Pok%C3%A9mon_Champions)
2. **基础公式（L=50）**：`bd = floor(floor((2×50/5 + 2) × 威力 × 攻击 ÷ 防御) ÷ 50) + 2`，其中 `(2L/5+2)` 在 L50 时 **= 22**（不是 4）。前半段逐层向下取整。
   - 来源：[52poke 伤害](https://wiki.52poke.com/wiki/%E4%BC%A4%E5%AE%B3)
3. **取整管线（现代正作口径，52poke）**：
   1. （基础伤害×其他加成[天气/场地/特性/道具/状态/目标数/屏幕]×急所倍率）→ **五舍六入至整数**；
   2. ×随机数（0.85~1.00）→ **向下取整**；
   3. ×属性一致加成（STAB 1.5 / 适应力 2）→ **五舍六入**；
   4. ×属性相克倍率 → **向下取整**；最终向下取整、至少 1 点（>65535 取模）。
   - 注：Smogon/PS 实现全程 floor，与 52poke 口径在 ×1.3、×0.75 等产生 .6~.9 小数时可能有 ±1 差异；[ChampDex](https://champdex.com/tools/damage-calculator) 声称游戏与 Smogon 逐日对齐。此项列为存疑（见对比表）。
   - 来源：[52poke 伤害](https://wiki.52poke.com/wiki/%E4%BC%A4%E5%AE%B3)
4. **伤害随机数**：16 档，85%~100%（有社区资料称实际分布非严格等概率，存疑）。来源：[52poke 伤害](https://wiki.52poke.com/wiki/%E4%BC%A4%E5%AE%B3)
5. **击中要害（Champions 实测口径与正作不同）**：
   - 基础概率 **1/24**（正作 1/16）；急所等级 +1/+2/+3 → 1/8、1/2、1。
   - 倍率 **×1.5**；狙击手 **×2.25**（9/4）。
   - 无视"不利段位修正"（己方攻降、对方防升），但有利修正保留；**不无视**灼伤/天气/特性加成。
   - **无视壁技**（反射壁/光墙/极光幕）——这是 Champions 与正作的关键差异，正作急所并不穿壁。
   - 来源：[GameWith 急所页](https://gamewith.jp/pokemon-champions/560317)、[Bulbapedia Critical hit](https://bulbapedia.bulbagarden.net/wiki/Critical_hit)、[pokebase.app Light Screen(Champions)](https://pokebase.app/pokemon-champions/moves/light-screen)、[games.gg 急所指南](https://games.gg/pokemon-champions/guides/pokemon-champions-how-to-increase-critical-hit-chance/)、[Reddit r/PokemonChampions 讨论](https://www.reddit.com/r/PokemonChampions/comments/1uy6cfk/critical_hits_cover_for_too_much_ignoring_screens/)
6. **能力段位倍率**：正段 ×(2+n)/2、负段 ×2/(2−s)，±6 限制；无 Champions 差异报道。来源：[52poke 能力变化](https://wiki.52poke.com/wiki/%E8%83%BD%E5%8A%9B%E5%8F%98%E5%8C%96)
7. **天气（均持续 5 回合）**：晴天火×1.5/水×0.5；雨反之为。沙暴：岩石系特防×1.5；下雪：冰系防御×1.5。超大日照（原始回归固拉多专属）：火×1.5 且**水属性攻击技无效**；大雨（原始回归盖欧卡专属）：水×1.5 且**火属性攻击技无效**；乱流（超级裂空坐专属）：**飞行属性不再被电/冰/岩石克制**（"弱点消失"）。三者仅由对应特性触发。**气象球**：除乱流外的天气下变为天气对应属性且**威力加倍**（50→100；晴天/大日照→火、下雨/大雨→水、冰雹/下雪→冰、沙暴→岩、起雾→普通100、黑暗气场→恶100；乱流下保持普通 50）；变出的属性照常吃天气加成（如晴天气象球 = 火 100×1.5）。
   - 来源：[GameWith 天气页](https://gamewith.jp/pokemon-champions/561577)、[GameWith ゲンシカイキ](https://gamewith.jp/pokemon-champions/551908)
8. **场地（均 5 回合、仅影响地面宝可梦）**：电气/青草/精神场地对应属性招威力 **×1.3**；电气场地防睡眠；青草场地：任何地面上的宝可梦**仅受到 地震、重踏、震级 三招伤害 ×0.5**（十万马力等其他地面招不受影响）；每回合回复最大HP 1/16（向下取整）；精神场地：**阻挡对对手使用的优先度 +1 及以上招式**（对自己/同伴/场地类先制仍可用）；薄雾场地：受击的**龙属性招 ×0.5**、防状态异常与混乱。**广域战力**：精神场地上（地面前提，P4 简化默认成立）威力 **×1.5**（80→120），再与场地 ×1.3 叠乘（生效威力 156）；增强后打全体对手，**双打吃 ×0.75 多目标减伤**（正作精神场地+地面时 target 改为 `allAdjacentFoes`，命中>1 触发 spreadHit×0.75；PS champions mod modifyDamage 保留该段；第八轮修正，此前「无减伤」为误）。生效威力 156×0.75≈117。来源：[PokéAPI move/797](https://pokeapi.co/api/v2/move/797)、[GameWith ワイドフォース](https://gamewith.jp/pokemon-champions/554633)、[game8](https://game8.jp/pokemon-champions/778592)、[yakkun](https://yakkun.com/ch/zukan/search/?move=812)（明确 1.5× 与场地 1.3× 叠乘）。注意：游戏目前**未实装场地类特性**（电气制造者等，Mega 雷丘X 计划实装）。
   - 来源：[GameWith 场地页](https://gamewith.jp/pokemon-champions/561710)、[game8 电气场地](https://game8.jp/pokemon-champions/779014)、[pokest 天候·场地指南](https://pokest.com/guide/weather-terrain)、**游戏内官方招式说明**（用户提供，2026-12-08：「青草场地：任何地面上的宝可梦受到地震、重踏及震级的伤害减半。十万马力不受青草场地影响」）
9. **壁**：反射壁/光墙/极光幕，**单打 ×1/2、双打 ×2/3**。来源：[GameWith 急所页(壁技条目)](https://gamewith.jp/pokemon-champions/560317)、[正作壁说明](https://wiki.52poke.com/wiki/%E5%8F%8D%E5%B0%84%E5%A3%81)
10. **双打范围招**：全体/多目标招式 **×0.75**（ ChampDex 与 PS 源码 spreadHit=0.75 一致，在 +2 之后立即乘并向下取整）。来源：[ChampDex FAQ](https://champdex.com/tools/damage-calculator)、PS champions scripts.ts（`modifyDamage`）。**注**：参照计算器顶部「招式范围」下拉切到「全体」时淘金潮=87~103（×0.75），切「单体」时=117~138（无减伤）；本项目默认双打按范围招吃 ×0.75，与「全体」口径一致。
11. **Champions 专属数据变化（影响伤害判定）**：毒系触发类特性"**中毒激升**"攻击加成由 +50% 提高为 **+100%（×2）**（1.3.0/M-D 起）；无形拳穿防住时伤害 100%→25%；大量招式威力/命中上调（如劈开 70→80、流星突击 150→170）；PP 重构（5→8、10→12、15→16、≥20→20）。**未提及** STAB、适应力、狙击手等伤害倍率有 Champions 特化改动（即与正作一致）。
    - 来源：[52poke Pokémon Champions/数据变化](https://wiki.52poke.com/wiki/Pok%C3%A9mon_Champions/%E6%95%B0%E6%8D%AE%E5%8F%98%E5%8C%96)
12. **帮助（てだすけ）**：正作 ×1.5；Champions 已实装该招（场地页提及），未见倍率改动报道，存疑。

## 与当前实现的逐条对比表

| 项目 | 当前实现 | 权威口径 | 结论 | 依据链接 |
| --- | --- | --- | --- | --- |
| 能力体系（L50/无IV/SP66-32） | `stats.ts`：SP_TOTAL=66、SP_CAP=32 | 无IV/等级，SP 66/32，等效 L50+满IV | 正确 | [52poke Champions](https://wiki.52poke.com/wiki/Pok%C3%A9mon_Champions) |
| 能力值公式 | `championStat`：HP=base+SP+75；其余 floor((base+20+SP)×1.1/0.9) | PS champions mod 源码同款（L50 下每 SP=+1） | 正确 | [PS dexmod](https://github.com/smogon/pokemon-showdown/blob/master/data/mods/champions/scripts.ts)、[ChampDex](https://champdex.com/tools/damage-calculator) |
| 基础公式等级系数 | `prepare()` 用 `frac(4)`（注释"L50→系数4"） | L50 时 2L/5+2 = **22** | **错误（最大偏差，伤害系统性偏低约 5 倍）** | [52poke 伤害](https://wiki.52poke.com/wiki/%E4%BC%A4%E5%AE%B3) |
| 取整管线 | halfDown(其他×急所)→floor(随机)→halfDown(STAB)→floor(属性) | 52poke 现代正作口径完全一致（PS 为全 floor，个别 ×1.3/×0.75 场景可能 ±1） | 正确（与 52poke 口径一致；Smogon 对齐差异存疑） | [52poke 伤害](https://wiki.52poke.com/wiki/%E4%BC%A4%E5%AE%B3)、[ChampDex](https://champdex.com/tools/damage-calculator) |
| 随机数 16 档 85–100 | `finalizeRoll` 85..100 等概率 | 16 档存在；是否严格等概率有争议 | 存疑 | [52poke 伤害](https://wiki.52poke.com/wiki/%E4%BC%A4%E5%AE%B3) |
| 急所倍率 ×1.5 / 狙击手 ×2.25 | `critOverride ?? frac(3,2)`、sniper `frac(9,4)` | GameWith/Bulbapedia 确认 | 正确 | [GameWith 急所](https://gamewith.jp/pokemon-champions/560317) |
| 急所无视不利段位 | `stageMultiplier(crit)` 钳制 | 确认 | 正确 | [GameWith 急所](https://gamewith.jp/pokemon-champions/560317) |
| 急所无视壁 | `prepare()` 屏幕乘子**不检查 crit**，急所仍吃壁减半 | Champions 急所**无视反射壁/光墙/极光幕** | **错误** | [GameWith 急所](https://gamewith.jp/pokemon-champions/560317)、[pokebase.app](https://pokebase.app/pokemon-champions/moves/light-screen)、[Bulbapedia](https://bulbapedia.bulbagarden.net/wiki/Critical_hit) |
| 急所概率（信息项） | 引擎未建模概率（只出伤害区间） | 基础 1/24；+1→1/8、+2→1/2、+3→1 | 存疑（若 UI 需显示概率须按 1/24） | [GameWith 急所](https://gamewith.jp/pokemon-champions/560317) |
| 天气/原始天气/乱流 | sun/rain×3/2 与反向×1/2、heavyRain/harshSun 封锁、sand 岩特防、snow 冰防御、WINDS_SUPPRESS | GameWith 天气页逐条一致（乱流=飞行弱点消失） | 正确 | [GameWith 天气](https://gamewith.jp/pokemon-champions/561577) |
| 气象球天气威力加倍 | 原仅变属性、威力恒 50（spec 曾锚定 30..36 不翻倍） | 除乱流外天气下威力 ×2（50→100），再吃天气加成 | **错误（缺失规则）→ 第六轮已修复** | [52poke 气象球](https://wiki.52poke.com/wiki/%E6%B0%94%E8%B1%A1%E7%90%83)（用户截图 2026-12-08） |
| 场地 ×1.3 / 薄雾 ×0.5 / 精神阻先制 | `frac(13,10)`、misty `frac(1,2)`、priority>0 拦截 | 倍率一致 | 正确（倍率）；见下行缺口 | [GameWith 场地](https://gamewith.jp/pokemon-champions/561710) |
| 场地"仅地面生效"与青草场地减地面招 | 未建模 grounded 限制（P4 暂缓）；青草场地减半已按白名单实现（第五轮） | 场地只影响地面宝可梦；青草场地仅 地震/重踏/震级 ×0.5，十万马力等不受影响 | 减半范围已修复（口径曾误扩到全地面招） | 游戏内官方招式说明（用户，2026-12-08）、[GameWith 场地](https://gamewith.jp/pokemon-champions/561710) |
| 壁 单打×1/2 双打×2/3 | `frac(1,2)/frac(2,3)` | 一致 | 正确 | [GameWith](https://gamewith.jp/pokemon-champions/560317) |
| 双打范围招 ×0.75 | `frac(3,4)`（进 pre-random 乘子桶，仅 `isSpreadTarget` 生效） | ChampDex/PS ×0.75；参照计算器「招式范围：全体」下淘金潮 87~103 确认 | **正确（单体招不吃、范围招 ×0.75）** | 参照计算器截图（招式范围：全体，2026-12-08）、[ChampDex](https://champdex.com/tools/damage-calculator) |
| HP≤1/3 四强化特性 ×1.5 | damageMods `HP_ABILITY_TYPE`，`input.lowHp` 触发 | 正作口径，未见 Champions 改动 | 正确 | [52poke 数据变化](https://wiki.52poke.com/wiki/Pok%C3%A9mon_Champions/%E6%95%B0%E6%8D%AE%E5%8F%98%E5%8C%96) |
| 中毒激升（毒系强化） | **未实现** | Champions M-D 起 ×2 | **错误（缺失）** | [52poke 数据变化](https://wiki.52poke.com/wiki/Pok%C3%A9mon_Champions/%E6%95%B0%E6%8D%AE%E5%8F%98%E5%8C%96) |
| 适应力 STAB ×2 | `stabOverride frac(2)` | 无改动报道，同正作 | 正确 | [52poke 数据变化](https://wiki.52poke.com/wiki/Pok%C3%A9mon_Champions/%E6%95%B0%E6%8D%AE%E5%8F%98%E5%8C%96) |
| 道具修正解析 PokéAPI 正作文本 | damageMods 正则解析英文效果文本 | Champions 持有物有独立可用池（52poke 有可/不可清单），数值未见改动，但部分正作道具不可用 | 存疑（需游戏内核验焦点镜/讲究系列/生命宝等数值） | [52poke Champions 持有物](https://wiki.52poke.com/wiki/Pok%C3%A9mon_Champions) |
| 帮助 ×1.5 | `frac(3,2)` 计入 pre-random | 招式存在，倍率未见改动；PS 在随机数后应用 | 存疑 | [GameWith 场地页(てだすけ)](https://gamewith.jp/pokemon-champions/561710) |
| 灼伤 ×1/2 位置 | 计入 pre-random 桶 | 52poke 归入"其他加成"（pre-random）；PS 在属性后 floor(×0.5) | 存疑（两口径冲突） | [52poke 伤害](https://wiki.52poke.com/wiki/%E4%BC%A4%E5%AE%B3)、PS scripts.ts |

## 修复方案

> 实施状态（2026-12-08，用户确认后已完成）：P0/P1/P3 已改 `damage.ts`（系数 22、急所无视壁、青草场地地面招 ×0.5），P2 中毒激升已按「攻方中毒时物理招 ×2」实现于 `damageMods.ts`（新增 `poisoned` 输入 + 面板「中毒」勾选，接触限制未建模）；`damage.spec.ts` 全部锚点按 22 系数重算，三门禁 430/430 绿。P4 grounded 暂缓（增强项）。（青草场地减半范围后于第五轮收窄为 地震/重踏/震级 白名单。）
>
> 第二轮复核（2026-12-08，用户提供参照计算器截图）：新增 `damage.spec.ts` 参照锚点组（赛富豪 179-72-115-187-111-136 生命宝珠 vs 超级耿鬼 167-76-100-209-143-156，青草场地+双打）。两张截图的差别仅在参照计算器顶部「招式范围」下拉：单体范围时淘金潮=117~138（无范围减伤），全体范围时淘金潮=87~103（×0.75）。本项目默认双打且范围招吃 ×0.75，复现「全体」口径。最终锚点：暗影球 156~187、对方暗影球 170~204、十万伏特 58~69、淘金潮（全体）87~103 全部复现。本轮唯一口径修正：**道具增伤（生命宝珠 ×1.3）移出 pre-random 桶，改为末段（STAB/克制之后）五舍六入**（`Prepared.finalMult` → `finalizeRoll`）。双打范围招 ×0.75 与 `MoveInfo.target`/`isSpreadTarget` 保留（中途一度误删，已按「全体」截图恢复）。三门禁 436/436 绿；浏览器冒烟四组数值与「全体」截图一致、控制台零报错。判定文案口径差异（参照计算器用「98.4%概率2次攻击击倒」概率式，本项目沿用 minDamage 确定性「确定N次攻击击倒」）不在本轮修改范围。

按影响从大到小（涉及文件均为绝对路径下的 `src/...`）：

1. **P0 基础公式系数 4→22**（`src/lib/champions/damage.ts` `prepare()`，约 L370：`mulFrac(frac(4), power)` → `mulFrac(frac(22), power)`，并修正注释"系数4"）。这是"结果与游戏不符"的首要原因：当前整体伤害约为游戏值的 1/5（+2 项再放大误差）。
   测试锚点（`src/__tests__/damage.spec.ts`）：fixture 按 X=威力×攻÷防=100 构造，现在 bd 应从 10 → `floor(22×100/50)+2=46`。需重算的用例：基础管线（原"普通 8..10、暴击 12..15"→ 46 档下 `floor(46×pct/100)` 即 39..46；急所行先 halfDown(46×1.5)=69 → 58..69）；STAB（12..15/18..22 全部重算）；狙击手 27..33、适应力 16..20、火打草 24..30；段位 +2/−1 与急所钳制；天气各 12..15 系；场地 11..13/4..5；屏幕 4..5、双打合成 4..5；帮助 12..15；灼伤 4..5；气象球 7..9。建议把 spec 顶部改为 `bdFor(X)` 辅助函数按 22 系数生成期望值，避免逐条手改出错。不受影响：halfDownFrac、typeEffectiveness、stageMultiplier、turnsToKo/verdictText（使用合成伤害）、finalStatsOf。
2. **P1 急所无视壁**（`prepare()` 屏幕块，约 L330-342）：将 `if (screenActive)` 改为 `if (screenActive && !crit)`。测试：`describe('屏幕/帮助/灼伤/双打')` 各用例补 crit 行断言（急所档不再含 ×0.5/×2/3）；原"暴击钳制段 12..15"类用例复核标签输出。
3. **P2 中毒激升 ×2**（`src/lib/champions/damageMods.ts` 特性 switch）：新增 `poison-boost`（及 `toxic-boost` 拼写以 PokéAPI identifier `poison-boost` 为准）：中毒时草/？按正作为毒属性招 powerMult ×2（Champions M-D 起 ×2 而非 ×1.5）。补 `damageMods.spec.ts` 用例。
4. **P3 青草场地：受击 地震/重踏/震级 ×0.5**（`prepare()` 场地块）：`terrain==='grassy'` 且招式 identifier ∈ `GRASSY_HALVED_GROUND_MOVES = ['earthquake','bulldoze','magnitude']` 时 `addF(frac(1,2))`（标签「青草场地：地震/重踏/震级 ×0.5」）；十万马力等其他地面招不受影响；grounded 前提按「默认双方在地面」简化（P4 暂缓）。初版曾误按全部地面属性招减半，第五轮已收窄。`damage.spec.ts` 有专测。
5. **P4 grounded 建模**（可选）：场地与薄雾、精神场地阻先制仅对"地面"目标生效。引擎与 `ChampionsDamageCalcView.vue` 无飞行/浮游/ grounded 输入；建议加入攻/防方 grounded 开关，默认 true。属于功能增强而非纠错。
6. **保持不动但记录分歧**：取整管线（52poke 五舍六入口径 vs Smogon 全 floor）、灼伤/帮助/0.75 的管线位置、16 档等概率。若实测发现与游戏有 ±1 偏差，再切换到 PS 管线。
7. **需用户游戏内实测确认清单（存疑项）**：① 急所基础概率是否确为 1/24、穿壁是否含极光幕；② 帮助(てだすけ)倍率与生效位置；③ 灼伤减半相对随机数的位置；④ 道具数值（讲究系/生命宝/对焦镜等）是否与正作一致（Champions 道具池有删减）；⑤ 中毒激升实装名称/阈值（HP 无关，中毒即触发）；⑥ 场地特性是否已随新版本实装；⑦ 16 档随机数是否等概率。

## 第三轮复核（2026-12-08）：受击方减伤特性

用户提供参照计算器截图（轰擂金刚猩/青藤金剛猿 青草制造者+生命宝珠 vs 超甲狂犀 坚硬岩石+生命宝珠，青草场地+全体）。核实结论：

1. **坚硬岩石（Solid Rock）/ 过滤（Filter）= 受击方效果绝佳伤害 ×3/4**（4×→3×、2×→1.5×），**棱甲铠甲（Prism Armor）同口径**。PS champions scripts.ts `modifyDamage` 顺序确认：bd+2 → 范围×0.75 → 天气 → 急所×1.5 → 随机数 → STAB → 相性（runEffectiveness 内含 Solid Rock）→ 灼伤 → ModifyDamage（生命宝珠末段）→ min 1。即减伤特性作用在**相性段**（向下取整段），本项目在 `prepare()` 返回的 typeMultiplier 上乘 `defenderAbility.mult`，与 PS 一致。
2. **实现方式（用户授权重抓特性数据）**：仿道具 `effectEn` 模式——`AbilityRow.effectEn`（可选，无索引免迁移）+ `trimAbilityDto` 取英文 `effect_entries.short_effect` + `ensureAbilityDetail(id)` 惰性重抓（行缺字段或为 null 时走 `/ability/{id}`）+ `parseAbilityDefense` 正则解析两种稳定文案：`Decreases damage taken from super-effective moves by N/M` → ×(1−N/M)（solid-rock/filter）、`Reduces super-effective damage to X×` → ×X（prism-armor）。视图 watch 双方 abilityId，`defenderAbilityOf` 结果经 `CalcInput.defenderAbility` 入引擎，仅 `!immune && multiplier>1` 时相性乘算。
3. **手算锚点复现**（参照图左列，攻方 A194/防方 D152/HP222）：青草滑梯 威力55 bd=floor(floor(22×55×194/152)/50)+2=32 → ×1.3场地 halfDown=42 → 随机 35..42 → STAB halfDown 52..63 → 4×坚硬岩石=×3 floor **203..246 ✓**（无岩石：×4=270..328）；急速折返（虫，相性1×）不吃减伤 **44..53 ✓**；冰冻拳/豁出去（超甲狂犀 A211 vs D110，2×无 STAB 带 LO）**143..169 ✓**（`damage.spec.ts` 三组锚点全绿）。
4. **参照截图异常卡片**：木槌 437~519（本管线 SR 后 339..402、无 SR 452..536，两头不靠）；十万马力 90~107；尖石攻击 142~168；地震 27~31。其中**十万马力一项已由第五轮推翻**（是本站青草场地口径过宽，非参照异常）；木槌 437~519 本轮未再出现（第四轮新图 445~526 已按 D152 复现）。尖石攻击的「丢 2× 克制」亦在第四轮平反（站内岩石属性表本就 1× 草）。
5. **未建模**：Multiscale（满血减半，Champions 数值存疑）、Sturdy（非减伤）、受击方特性仅覆盖上述三条 SE 减伤文案模式；解析失败静默忽略（与道具同策略）。
6. **浏览器冒烟**（SP=0 口径：A145 vs D150）：青草滑梯+LO+坚硬岩石 **156~187**，切避雷针（无减伤）**208~250**，比值精确 0.75；急速折返切特性前后恒 34~40；`/ability/116`、`/ability/229` 重抓 200 且 IDB `effectEn='Decreases damage taken from super-effective moves by 1/4.'` 落库；控制台零报错。注：生命宝珠站内 id 为 **247**（非国际图鉴 265）。

## 第四轮复核（2026-12-08）：新参照图 8 卡全量比对

用户提供新截图：参照计算器配置图（防方显示 D=150）+ 结果图（青草滑梯 203~246 / 急速折返 44~53 / 木槌 445~526 / 十万马力 92~109 / 尖石攻击 142~168 / 地震 27~31 / 豁出去 143~169 / 冰冻拳 143~169），以及本站计算器同配置截图（211~250 / 448~530 / 44~53 / 44~55；26~31 / 142~168 / 143~169 / 32~39）。逐卡用引擎实算（scratch vitest，跑完已删）+ 浏览器实时复现（812/464、SP 32/32/0/0/0/2、固执/勇敢、生命宝珠 247、青草场地+双打）：

1. **精确复现 4 卡**：急速折返 44~53、冰冻拳 143~169、豁出去 143~169（火 75，无 STAB ×2 相性 + LO）、尖石攻击 142~168（相性段与站内数据一致，见第 4 条）。
2. **青草滑梯/木槌 = D152 才复现**：引擎 @D150 得 211~250 / 448~530，@D152 得 203~246 / 445~526（逐段取整全对上）。参照面板显示 150 但自身结果按 152 计算，为参照侧显示/计算不一致；本站公式自洽，不跟随。
3. **地震 26~31 vs 参照 27~31**：仅最小值差 1。F 段 86×0.5×0.75=32.25，本站五舍六入→32（85% 档 floor 27→STAB 40→相性 20→LO 26），参照取 33（→28→42→21→27）。属参照 F 段取整口径差异，单点、不影响其余。
4. **尖石攻击相性平反**：站内 IDB 岩石 `doubleDamageTo=[3,7,10,15]`（无草 12）——岩石对草本就 1×，第三轮第 4 条「丢了 2× 克制」是按正作属性表误判，参照与本站一致。剩余差异只在范围惩罚：站内 rock-slide target=`all-opponents` → 双打 ×0.75 → 当前构建实算 **105~125**（浏览器复现），而参照 142~168 不吃惩罚 → 参照视冠军版尖石攻击（100/80）为单体。Champions 尖石攻击实际范围待游戏内核实；用户图 4 显示 142~168，疑为旧 bundle（当时 SPREAD_TARGETS 尚未含 all-opponents）。
5. **十万马力 92~109**：本站当时 44~55 → 判定"参照异常"。**该判定已被第五轮推翻**：差异源于本站青草场地错误地对全部地面招 ×0.5，而官方口径只减 地震/重踏/震级。修复后 @D150 得 **91~109**（min 差 1 为参照在 STAB/相性段把 70.5 进位，与地震卡同类取整差异）；@D152 得 **90~107 = 与第三轮参照卡逐值一致**，参照两轮并不漂移。
6. **结论（本轮记录，部分被第五轮更新）**：8 卡中 6 卡本站引擎可复现（4 卡按显示输入直接复现；滑梯/木槌需按参照实际使用的 D152），地震差 1 点为取整口径，尖石攻击差在范围惩罚（待核实冠军版范围）。"十万马力参照异常"与"本轮无代码改动"两点因青草场地口径修正而作废，见第五轮。

## 第五轮修正（2026-12-08）：青草场地减半范围收窄（P3 口径修复）

用户提供游戏内官方说明：「青草场地：任何地面上的宝可梦受到地震、重踏及震级的伤害减半。十万马力不受青草场地影响」。此前 P3 实现按 `terrain==='grassy' && 属性===地面` 一律 ×0.5，范围过宽，直接导致第四轮把参照卡「十万马力 92~109」误判为参照异常。

1. **改动**（`src/lib/champions/damage.ts`）：新增 `GRASSY_HALVED_GROUND_MOVES = ['earthquake','bulldoze','magnitude']` 白名单，条件改为按招式 identifier 匹配；factor 标签改为「青草场地：地震/重踏/震级 ×0.5」。「地面上的宝可梦」前提沿用 P4 简化（默认双方在地面）。
2. **回归锚点**（`damage.spec.ts` 新用例）：earthquake 青草 [19,23]（不变）、无场地 [39,46]；bulldoze(60) 青草 [11,14]；magnitude(70) 青草 [13,16]；high-horsepower(95) 青草==无场地 [36,43]（不吃减半）。三门禁全绿：vitest 444/444、lint、build。
3. **参照场景复算**（金刚猩 A194 vs 超甲狂犀 D150/D152，坚硬岩石+生命宝珠，青草场地+双打）：
   - 左（金刚猩→狂犀）十万马力：修复前 44~55 → **91~109**（@D150）与参照 92~109 仅 min 差 1（参照在相性段把 70.5 进位，同类地震取整差异）；@D152 **90~107 = 第三轮参照卡逐值命中**。
   - 右（狂犀→金刚猩）十万马力：修复前 32~39 → **66~79**（bd 82 → STAB → 草抗 0.5 → LO）。
   - 地震 26~31、青草滑梯 211~250、木槌 448~530、急速折返 44~53、冰冻拳 143~169、尖石攻击（威力 override 100）105~125 等其余卡数值不变（白名单只影响非三招的地面招）。
4. **浏览器冒烟**（tab 9，localhost:5173，重载后重建配置 812/464）：左-十万马力 普通 **91~109**、右-十万马力 普通 **66~79**、地震 26~31、滑梯 211~250、木槌 448~530、急速折返 44~53、冰冻拳 143~169、岩崩(基础75,威力 override 100) 105~125 —— 与引擎预期一致，判定文案正常。
5. **影响面**：第四轮第 5/6 条结论相应改写；十万马力不再是参照异常，8 卡中 7 卡可复现（唯一剩余差异：尖石攻击范围惩罚待冠军版核实）。

## 第六轮校验（2026-12-08）：气象球威力加倍

用户提供 52poke 气象球招式页截图 + 本站截图（超级雷丘Y vs 超级喷火龙Y，大晴天+双打，气象球显示 100~118）。核对结论：**本站此前只变属性不翻倍威力，与官方口径不符**（100~118 = bd53×晴天1.5=79 → 67..79 → STAB 100..118，即威力仍按 50 计算）。

1. **改动**（`damage.ts prepare()`）：气象球在 `weather !== 'none' && weather !== 'strongWinds'` 时威力 ×2（进 bd 威力项），factor 标签「气象球：天气中威力 ×2」；乱流/无天气保持 50。变出的属性照常叠加天气加成（晴天火招再 ×1.5）。
2. **spec**：大雨气象球锚点由 30..36 改为 **58..69**（power100 bd=46 → 69 → 58..69）；新增大晴天 58..69 与乱流 20..24（不翻倍）用例。三门禁：vitest 445/445、lint、build 全绿。
3. **浏览器冒烟**（tab 9，10305/10035，胆小/内敛，SP 32/11/23 与 32特攻）：气象球 **198~234（118.6%~140.1%）确定击杀**（修复前 100~118）；同场景热风 139~165、日光束 105~124、击掌奇袭 17~21、真气弹 30~36 与用户截图逐值一致；电磁炮不在站内超级雷丘Y 学习表未能复现（不影响气象球结论）；控制台零报错。
4. **手算链**（喷火龙Y SpA232 vs 雷丘Y SpD100）：bd=floor(22×100×2.32/50)+2=104 → 晴天×1.5=156 → 随机 132..156 → STAB 198..234 → 火对电 1×。气象球 target 非范围招，不吃双打 ×0.75。

### 冲突来源并列记录（存疑）





- **急所穿壁**：GameWith/Bulbapedia/pokebase（Champions 穿壁）vs 正作口径（不穿壁）→ 采 Champions 专页口径，判引擎错误。
- **取整**：52poke（其他×急所、STAB 五舍六入）vs PS/ChampDex"与 Smogon 对齐"（全 floor）→ 保留 52poke 口径，存疑。
- **随机数分布**：52poke 16 档等概率 vs 部分社区实测称非均匀 → 存疑。

## 第七轮校验（2026-12-09）：广域战力精神场地威力 ×1.5

校验结论：引擎此前只吃通用精神场地超能 ×1.3（锚点 40..48），**漏掉招式自带的威力 ×1.5**；证据为 PokéAPI move/797 effect_entries（"If Psychic Terrain is active and the user is grounded, this move hits all opposing Pokemon and has its power increased by 50%"）、GameWith/game8/Altema 冠军招式页（「サイコフィールド状態の効果を受けている場合、威力が1.5倍になり相手全体を攻撃する」）、yakkun 明言 1.5× 与场地 1.3× 叠乘、52poke 正作同口径。

1. **改动**（`damage.ts prepare()`）：`EXPANDING_FORCE_IDENTIFIER='expanding-force'` 且 `terrain==='psychic'` 时威力 ×3/2（进 bd 威力段，与气象球 ×2 同模式），factor 标签「精神场地：广域战力威力 ×1.5」。grounded 前提沿用 P4 简化（默认在地面，不建模飞行/漂浮）。
2. ~~**无需改动项**：增强后打全体对手无 ×0.75 —— 现状数值恰好正确~~ **→ 第八轮推翻**：双打增强后打全体确实吃 ×0.75（见第八轮）；精神场地通用 ×1.3 已有用例覆盖仍成立。
3. **锚点**（`damage.spec.ts` 场地 describe 新增 2 用例）：无场地 31..37（不变）；精神场地 **59..70**（bd 54 → ×1.3 → 70）；暴击 89..105；超能攻方 STAB + 格斗受击 2× 组合 176..210（威力段不影响 STAB/相性取整顺序）。
4. **验证**：damage.spec ×5 连绿、全量 vitest、lint、build、`/champions/damage-calc` 浏览器冒烟（精神场地前后数值对比 + factor 文案）。

## 第八轮校验（2026-12-09）：广域战力双打吃 ×0.75 多目标减伤

用户追问「广域战力在精神场地加成下是否需要伤害减少」——结论：**需要**，此前第七轮「无 ×0.75」的论断有误。

1. **正作源码**：`data/moves.ts` `expandingforce` 的 `onModifyMove` 在精神场地+地面时把 target 改为 **`allAdjacentFoes`**（不是"逻辑单体特殊处理"）；`sim/battle-actions.ts:617` `trySpreadMoveHit` 对 `targets.length > 1 && !smartTarget` 置 `move.spreadHit = true`；`:1791` `modifyDamage` 对 `spreadHit` 应用 0.75（freeforall 0.5）。r/VGC 帖「Expanding Force is effectively a 117BP」（=80×1.5×1.3×0.75≈117）与代码吻合。
2. **冠军版**：PS `data/mods/champions/moves.ts` 无 `expandingforce` 覆盖（继承正作 target 改动）；`data/mods/champions/scripts.ts` 重写的 `modifyDamage` **原样保留** `spreadHit → 0.75` 段；其 `getMoveTargets` 的 `allAdjacentFoes` 分支只是额外过滤「指挥中」的宝可梦，不减伤逻辑不变。
3. **实现**（`damage.ts prepare()` F 桶）：紧随双打范围招一行，`doubles && expanding-force && terrain==='psychic'` 时 addF ×3/4，factor 标签「双打范围减伤（精神场地广域战力打全体）×0.75」。单打（只打一只）或无场地（单体）均不触发，与正作条件一致。
4. **锚点**（`damage.spec.ts` 新增用例；spec 默认单打、双方 100/100）：双打+精神场地 **45..53**（bd 54 × 1.3 × 0.75 = 52.65 → 五舍六入 53）；双打暴击 **67..79**；单打 59..70、89..105 与无场地 31..37 不变。第七轮 STAB/克制组合 176..210（单打）不受影响。
5. **验证**：damage.spec 67×5 连绿、全量 vitest 463/463、lint、build；浏览器冒烟（胡地 vs 妙蛙花，实际 STAB）：双打+精神场地 **170~204**、切单打 **230~272**（与第七轮逐项一致，单打口径不受影响），`normal.factors` 含「双打范围减伤（精神场地广域战力打全体）×0.75」，控制台零报错。
