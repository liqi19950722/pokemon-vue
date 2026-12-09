import { readPokemonRows } from '@/db/queries'
import type { PokemonRow } from '@/db/schema'
import {
  categoryOf,
  displayNameOf,
  isListVisible,
  isSpeedlineVisible,
  isTabVisible,
  type FormCategory,
} from './formCategories'

export interface FormAuditEntry {
  id: number
  speciesId: number
  identifier: string
  formIdentifier: string | null
  category: FormCategory
  display: string
  formLabel: string | null
  inList: boolean
  inSpeedline: boolean
  inTabs: boolean
  defaultPresent: boolean
}

/** 全量形态行分类可见性核对表（dev console：window.__auditForms()） */
export async function auditFormCoverage(): Promise<FormAuditEntry[]> {
  const rows = await readPokemonRows()
  const defaultBySpecies = new Map<number, PokemonRow>()
  for (const row of rows) {
    if (row.isDefault) defaultBySpecies.set(row.speciesId, row)
  }
  return rows
    .filter((row) => !row.isDefault)
    .sort((a, b) => a.speciesId - b.speciesId || a.id - b.id)
    .map((row) => {
      const def = defaultBySpecies.get(row.speciesId)
      return {
        id: row.id,
        speciesId: row.speciesId,
        identifier: row.identifier,
        formIdentifier: row.formIdentifier,
        category: categoryOf(row),
        display: displayNameOf(row),
        formLabel: row.formLabel,
        inList: isListVisible(row, def),
        inSpeedline: isSpeedlineVisible(row, def),
        inTabs: isTabVisible(row, def),
        defaultPresent: def !== undefined,
      }
    })
}
