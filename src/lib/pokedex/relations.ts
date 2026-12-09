import type { TypeRow } from '@/db/schema'

export interface MatchupResult {
  x4: TypeRow[]
  x2: TypeRow[]
  /** 双属性叠出的 ×1/4 */
  quarter: TypeRow[]
  half: TypeRow[]
  immune: TypeRow[]
}

function emptyResult(): MatchupResult {
  return { x4: [], x2: [], quarter: [], half: [], immune: [] }
}

function bucket(result: MatchupResult, type: TypeRow, multiplier: number): void {
  if (multiplier === 0) result.immune.push(type)
  else if (multiplier >= 4) result.x4.push(type)
  else if (multiplier === 2) result.x2.push(type)
  else if (multiplier === 0.25) result.quarter.push(type)
  else if (multiplier === 0.5) result.half.push(type)
  // ×1 无信息量，丢弃
}

function sortByTypeId(result: MatchupResult): MatchupResult {
  const lists: TypeRow[][] = [result.x4, result.x2, result.quarter, result.half, result.immune]
  for (const list of lists) list.sort((a, b) => a.id - b.id)
  return result
}

/**
 * 防守端：各属性攻击打到 ownTypeIds 身上（倍率按己方属性连乘，免疫一票否决）。
 * 倍率只取 2/0.5/0 的乘积，二进制精确，可直接 === 比较。
 */
export function defensiveMatchups(ownTypeIds: number[], allTypes: TypeRow[]): MatchupResult {
  const byId = new Map(allTypes.map((t) => [t.id, t]))
  const result = emptyResult()
  for (const attacker of allTypes) {
    let multiplier = 1
    for (const defId of ownTypeIds) {
      const relations = byId.get(defId)?.damageRelations
      if (!relations) continue
      if (relations.noDamageFrom.includes(attacker.id)) {
        multiplier = 0
        break
      }
      if (relations.doubleDamageFrom.includes(attacker.id)) multiplier *= 2
      else if (relations.halfDamageFrom.includes(attacker.id)) multiplier *= 0.5
    }
    bucket(result, attacker, multiplier)
  }
  return sortByTypeId(result)
}

/** 进攻端：己方属性打向各目标属性的倍率（结构同防守端，方向换成 *To） */
export function offensiveMatchups(ownTypeIds: number[], allTypes: TypeRow[]): MatchupResult {
  const byId = new Map(allTypes.map((t) => [t.id, t]))
  const result = emptyResult()
  for (const target of allTypes) {
    let multiplier = 1
    for (const atkId of ownTypeIds) {
      const relations = byId.get(atkId)?.damageRelations
      if (!relations) continue
      if (relations.noDamageTo.includes(target.id)) {
        multiplier = 0
        break
      }
      if (relations.doubleDamageTo.includes(target.id)) multiplier *= 2
      else if (relations.halfDamageTo.includes(target.id)) multiplier *= 0.5
    }
    bucket(result, target, multiplier)
  }
  return sortByTypeId(result)
}
