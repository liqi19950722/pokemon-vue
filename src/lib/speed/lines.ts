import type { SpeedLine, SpeedRowItem } from './types'

/**
 * 同档连续段按 perRow 切片成展示行：档首行（tierStart）另起新行并负责档位值与分隔线。
 * 行高恒 1 卡高，VirtualScroller 固定 item-size 依赖这一点，故换列数必须整表重切。
 */
export function buildSpeedLines(rows: SpeedRowItem[], perRow: number): SpeedLine[] {
  const lines: SpeedLine[] = []
  let current: SpeedRowItem[] = []
  const flush = (): void => {
    if (current.length === 0) return
    const first = current[0]!
    lines.push({ key: first.rowKey, speed: first.speed, tierStart: first.tierStart, items: current })
    current = []
  }
  for (const row of rows) {
    if (row.tierStart && current.length > 0) flush()
    current.push(row)
    if (current.length >= perRow) flush()
  }
  flush()
  return lines
}
