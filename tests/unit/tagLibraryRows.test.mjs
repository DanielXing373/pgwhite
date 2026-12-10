import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tagRowsFromLibrary } from '../../scripts/lib/tagLibraryRows.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const library = JSON.parse(
  readFileSync(resolve(root, 'database/tag-library/tag-library.ac1.1.json'), 'utf8')
)

describe('tag dictionary ac1.1 rows', () => {
  const rows = tagRowsFromLibrary(library)

  it('has 208 tags: 185 themes, 15 rhetoric, 8 technique', () => {
    assert.equal(rows.length, 208)
    const count = d => rows.filter(r => r.dimension === d).length
    assert.equal(count('theme'), 185)
    assert.equal(count('rhetoric'), 15)
    assert.equal(count('technique'), 8)
  })

  it('puts rhetoric and technique in the same filter group, themes in theirs', () => {
    assert.ok(rows.filter(r => r.dimension === 'theme').every(r => r.sourceCode === 2))
    assert.ok(rows.filter(r => r.dimension !== 'theme').every(r => r.sourceCode === 3))
  })

  it('gives every tag a unique code, a Chinese name and a definition', () => {
    assert.equal(new Set(rows.map(r => r.code)).size, rows.length)
    assert.ok(rows.every(r => r.zh.name && r.zh.definition))
  })

  it('does not load the retired tag 白描', () => {
    assert.ok(!rows.some(r => r.zh.name === '白描'))
  })

  it('rejects a file whose counts do not match', () => {
    const broken = structuredClone(library)
    broken.counts.theme = 1
    assert.throws(() => tagRowsFromLibrary(broken), /counts\.theme/)
  })
})
