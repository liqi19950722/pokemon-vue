/**
 * 属性配色（参考图逐像素取样的 18 色）。数据驱动色，与 sprite 同理不走 Tailwind
 * @theme token，由 TypeChip 以 inline style 消费。
 */
export const TYPE_COLORS: Record<string, string> = {
  normal: '#9FA19F',
  flying: '#81B9EF',
  fire: '#E62829',
  psychic: '#EF4179',
  water: '#2980EF',
  bug: '#91A119',
  electric: '#FAC000',
  rock: '#AFA981',
  grass: '#3FA129',
  ghost: '#704170',
  ice: '#3FD8FF',
  dragon: '#5060E1',
  fighting: '#FF8000',
  dark: '#50413F',
  poison: '#9141CB',
  steel: '#60A1B8',
  ground: '#915121',
  fairy: '#EF70EF',
}

const FALLBACK_COLOR = '#9FA19F'

export function typeColor(identifier?: string | null): string {
  if (!identifier) return FALLBACK_COLOR
  return TYPE_COLORS[identifier] ?? FALLBACK_COLOR
}
