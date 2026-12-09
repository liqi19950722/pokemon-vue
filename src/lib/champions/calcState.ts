/**
 * 伤害计算器双侧配置状态：视图创建 reactive 状态对象，面板组件就地读写，
 * 计算 computed 直接依赖同一对象获得精确响应。
 */
import type { MoveRow, StatKey } from '@/db/schema'
import type { PokemonDetailBundle } from '@/db/queries'
import { noScreens, type Screens } from './damage'
import { zeroSp } from './stats'

export type Stages7 = {
  attack: number
  defense: number
  'special-attack': number
  'special-defense': number
  speed: number
  accuracy: number
  evasion: number
}

export function zeroStages7(): Stages7 {
  return {
    attack: 0,
    defense: 0,
    'special-attack': 0,
    'special-defense': 0,
    speed: 0,
    accuracy: 0,
    evasion: 0,
  }
}

export interface FighterCalcState {
  pokemonId: number | null
  bundle: PokemonDetailBundle | null
  /** 该宝可梦可用招式行（属性→分类排序后） */
  moveRows: MoveRow[]
  sp: Record<StatKey, number>
  natureId: number | null
  abilityId: number | null
  itemId: number | null
  moveIds: (number | null)[]
  /** 每槽威力覆盖值；null = 用招式基础威力（默认不编辑，动态威力招式可手改） */
  movePowers: (number | null)[]
  stages: Stages7
  burn: boolean
  /** 攻方中毒（中毒激升等触发条件） */
  poisoned: boolean
  helping: boolean
  /** 本侧暴击显示开关：true 时招式结果按暴击管线取数 */
  showCrit: boolean
  screens: Screens
  /** 当前 HP（绝对值），载入/换人时置满血 */
  currentHp: number
}

export function newFighterState(): FighterCalcState {
  return {
    pokemonId: null,
    bundle: null,
    moveRows: [],
    sp: zeroSp(),
    natureId: null,
    abilityId: null,
    itemId: null,
    moveIds: [null, null, null, null],
    movePowers: [null, null, null, null],
    stages: zeroStages7(),
    burn: false,
    poisoned: false,
    helping: false,
    showCrit: false,
    screens: noScreens(),
    currentHp: 0,
  }
}
