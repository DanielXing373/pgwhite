import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { publishedTagsForQuote } from '../../scripts/lib/tagging/publish.mjs'
import { loadLibrary } from '../../scripts/lib/tagging/library.mjs'
import { buildSystemPrompt, buildResponseSchema } from '../../scripts/lib/tagging/prompt.mjs'
import { parseAnnotationResponse } from '../../scripts/lib/tagging/parse.mjs'
import { PROMPT_SETTINGS } from '../../scripts/lib/tagging/configs.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const rule = { configs: ['flash', 'luna-low'], minVotes: 2 }
const votes = (o) => new Map(Object.entries(o).map(([k, v]) => [k, new Set(v)]))

describe('publishedTagsForQuote', () => {
  it('keeps only tags both configs proposed', () => {
    const out = publishedTagsForQuote(votes({ flash: [1, 2], 'luna-low': [2, 3] }), new Set(['flash', 'luna-low']), rule)
    assert.deepEqual(out, [{ tagId: 2, votes: 2 }])
  })

  it('publishes nothing until every rule config has judged the quote', () => {
    const out = publishedTagsForQuote(votes({ flash: [1] }), new Set(['flash']), rule)
    assert.deepEqual(out, [])
  })

  it('ignores votes from configs outside the rule', () => {
    const out = publishedTagsForQuote(
      votes({ flash: [1], 'luna-low': [], 'luna-medium': [1] }),
      new Set(['flash', 'luna-low', 'luna-medium']),
      rule
    )
    assert.deepEqual(out, [])
  })

  it('per-tag minimum: tag 1 (theme) needs one vote, others still two', () => {
    const out = publishedTagsForQuote(
      votes({ flash: [1, 3], 'luna-low': [2, 3] }),
      new Set(['flash', 'luna-low']),
      { ...rule, minVotesForTag: (id) => (id === 1 ? 1 : 2) }
    )
    assert.deepEqual(out, [{ tagId: 1, votes: 1 }, { tagId: 3, votes: 2 }])
  })
})

describe('production tagging prompt', () => {
  const library = loadLibrary(resolve(root, 'database/tag-library/tag-library.ac1.1.json'))

  it('lists all 208 tags and only library codes in the schema', () => {
    const system = buildSystemPrompt({ library, ...PROMPT_SETTINGS })
    assert.equal((system.match(/^[TRD]\d+ /gm) || []).length, 208)
    const schema = buildResponseSchema({ library, ...PROMPT_SETTINGS })
    assert.equal(schema.properties.results.items.properties.theme.items.properties.c.enum.length, 185)
  })

  it('drops a tag whose evidence is not in the quote', () => {
    const quotes = [{ quote_id: 7, text_zh: '他像一棵树一样站着。' }]
    const text = JSON.stringify({
      results: [{ n: 1, theme: [], rhetoric: [{ c: 'R01', e: '像一棵树' }, { c: 'R02', e: '不在原文里' }], technique: [] }]
    })
    const [r] = parseAnnotationResponse(text, { quotes, library, ...PROMPT_SETTINGS })
    assert.equal(r.status, 'valid')
    assert.deepEqual(r.tags.rhetoric.map((t) => t.code), ['R01'])
    assert.equal(r.dropped[0].reason, 'evidence_not_in_quote')
  })
})
