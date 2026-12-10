// Turns a tag dictionary file (database/tag-library/*.json) into rows for
// `tags` and `tag_translations`. Pure: no database access, unit-tested.

/** Filter group in the site's filter bar (tags.source_code). */
export const SOURCE_CODE_BY_DIMENSION = {
  theme: 2,
  // Rhetorical devices and descriptive techniques share the 修辞手法 filter group;
  // `tags.dimension` keeps them apart for tagging and analysis.
  rhetoric: 3,
  technique: 3
}

export function tagRowsFromLibrary(library) {
  if (!library || typeof library !== 'object') throw new Error('Library file is not an object')
  const version = String(library.library_version || '')
  if (!version) throw new Error('Library has no library_version')
  const dims = library.dimensions || {}
  const rows = []
  const seen = new Set()
  for (const [dimension, tags] of Object.entries(dims)) {
    const sourceCode = SOURCE_CODE_BY_DIMENSION[dimension]
    if (sourceCode == null) throw new Error(`Unknown dimension "${dimension}"`)
    for (const t of tags) {
      const code = String(t.id || '').trim()
      const labelZh = String(t.label || '').trim()
      if (!code || !labelZh) throw new Error(`Tag without id or label in ${dimension}`)
      if (t.dimension && t.dimension !== dimension) {
        throw new Error(`Tag ${code} is listed under ${dimension} but says ${t.dimension}`)
      }
      if (seen.has(code)) throw new Error(`Duplicate tag id ${code}`)
      seen.add(code)
      rows.push({
        code,
        dimension,
        sourceCode,
        libraryVersion: version,
        zh: {
          name: labelZh,
          definition: t.definition ? String(t.definition) : null,
          aliases: Array.isArray(t.aliases) ? t.aliases.map(String) : []
        },
        // Kept for reference only: dictionary tags get no English row in the database,
        // so the English site (its own older library) does not list them.
        labelEn: t.label_en ? String(t.label_en) : null
      })
    }
  }
  const expected = library.counts || {}
  for (const [dimension, n] of Object.entries(expected)) {
    const got = rows.filter(r => r.dimension === dimension).length
    if (got !== Number(n)) throw new Error(`counts.${dimension} says ${n} but file has ${got}`)
  }
  return rows
}
