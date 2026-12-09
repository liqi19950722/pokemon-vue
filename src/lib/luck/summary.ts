export interface LuckRecordLite {
  hits: number
  casts: number
}

export interface LuckVerdict {
  label: string
  line: string
}

export interface LuckSummary {
  totalCasts: number
  totalHits: number
  /** casts=0 时为 '--' */
  rateText: string
  /** casts=0 时为 -1 */
  rateValue: number
  statusTotal: number
  verdict: LuckVerdict | null
}

/** 运气总结：技能施放/命中合计 + 异常触发合计 + 按总体命中率的趣味判定 */
export function summarizeLuck(records: LuckRecordLite[], statusCounts: number[]): LuckSummary {
  const totalCasts = records.reduce((s, r) => s + r.casts, 0)
  const totalHits = records.reduce((s, r) => s + r.hits, 0)
  const statusTotal = statusCounts.reduce((s, n) => s + n, 0)

  if (totalCasts <= 0) {
    return { totalCasts: 0, totalHits, rateText: '--', rateValue: -1, statusTotal, verdict: null }
  }

  const pct = (totalHits / totalCasts) * 100
  const verdict: LuckVerdict =
    pct < 30
      ? { label: '脸黑', line: '这命中率……先怀疑人生，再怀疑技能。' }
      : pct <= 70
        ? { label: '正常', line: '不欧不黑，正常发挥，继续搬砖。' }
        : { label: '手欧', line: '这手气，建议出门捡保底十连。' }

  return { totalCasts, totalHits, rateText: `${pct.toFixed(1)}%`, rateValue: pct, statusTotal, verdict }
}
