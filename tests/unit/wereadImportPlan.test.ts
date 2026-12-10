import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { WereadBookmarkItem, WereadReviewItem } from '../../server/utils/weread/parseItems'
import {
  cleanWereadText,
  normalizeQuoteText,
  parseRange,
  planBookImport
} from '../../server/utils/weread/planImport'

function bm(id: string, chapterUid: number, range: string, markText: string): WereadBookmarkItem {
  return {
    bookmarkId: id,
    bookId: 'b1',
    chapterUid,
    chapterIdx: chapterUid,
    range,
    markText,
    colorStyle: null,
    type: 1,
    createTime: null,
    raw: { bookmarkId: id }
  }
}

function rv(
  id: string,
  opts: { chapterUid?: number | null; range?: string | null; abstract?: string | null; content: string; type?: number }
): WereadReviewItem {
  return {
    reviewId: id,
    bookId: 'b1',
    content: opts.content,
    abstract: opts.abstract ?? null,
    range: opts.range ?? null,
    chapterUid: opts.chapterUid ?? null,
    chapterIdx: null,
    chapterName: null,
    createTime: null,
    isPrivate: null,
    type: opts.type ?? 1,
    raw: { reviewId: id }
  }
}

describe('WeRead import plan helpers', () => {
  it('parses ranges and normalizes text', () => {
    assert.deepEqual(parseRange('4153-4230'), [4153, 4230])
    assert.deepEqual(parseRange(' 20 - 10 '), [10, 20])
    assert.equal(parseRange(''), null)
    assert.equal(parseRange(null), null)
    assert.equal(normalizeQuoteText(' 甲 乙　丙\n'), '甲乙丙')
  })
})

describe('planBookImport', () => {
  it('keeps every highlight as a quote', () => {
    const plan = planBookImport([bm('1', 1, '10-20', '第一句'), bm('2', 1, '30-40', '第二句')], [])
    assert.deepEqual(plan.quotes.map(q => q.text), ['第一句', '第二句'])
    assert.equal(plan.skipped.length, 0)
  })

  it('attaches a thought with the same range to its highlight', () => {
    const plan = planBookImport(
      [bm('1', 1, '10-20', '划线原文')],
      [rv('r1', { chapterUid: 1, range: '10-20', abstract: '划线原文', content: '我的想法' })]
    )
    assert.equal(plan.quotes.length, 1)
    assert.equal(plan.quotes[0]!.text, '划线原文')
    assert.equal(plan.quotes[0]!.notes[0]!.linkedBy, 'exact_range')
  })

  it('attaches a thought whose range only overlaps the highlight', () => {
    const plan = planBookImport(
      [bm('1', 8, '7100-7230', '一段更长的划线原文'), bm('2', 8, '7300-7400', '别的划线')],
      [rv('r1', { chapterUid: 8, range: '7152-7221', abstract: '划线原文', content: '人物名' })]
    )
    assert.equal(plan.quotes.length, 2)
    assert.equal(plan.quotes[0]!.notes.length, 1)
    assert.equal(plan.quotes[0]!.notes[0]!.linkedBy, 'overlapping_range')
  })

  it('does not link across chapters', () => {
    const plan = planBookImport(
      [bm('1', 8, '100-200', '第八章的划线')],
      [rv('r1', { chapterUid: 9, range: '100-200', abstract: '第九章的原文', content: '想法' })]
    )
    assert.equal(plan.quotes.length, 2)
    assert.equal(plan.quotes[1]!.text, '第九章的原文')
  })

  it('makes the passage, not the thought, the quote when there is no highlight', () => {
    // Import #3 failure: the note "环境" became the quote and the passage was lost.
    const plan = planBookImport(
      [],
      [rv('r1', { chapterUid: 8, range: '8375-8425', abstract: '这个房间很窄小，墙边都摆满了书架。', content: '环境' })]
    )
    assert.equal(plan.quotes.length, 1)
    assert.equal(plan.quotes[0]!.text, '这个房间很窄小，墙边都摆满了书架。')
    assert.equal(plan.quotes[0]!.origin, 'review_abstract')
    assert.equal(plan.quotes[0]!.notes[0]!.review.content, '环境')
    assert.ok(!plan.quotes.some(q => q.text === '环境'))
  })

  it('shares one quote between thoughts on the same passage', () => {
    const plan = planBookImport(
      [],
      [
        rv('r1', { chapterUid: 8, range: '9909-9959', abstract: '他跳到书架附近。', content: '教授' }),
        rv('r2', { chapterUid: 8, range: '9909-9959', abstract: '他跳到书架附近。', content: '又看了一遍' })
      ]
    )
    assert.equal(plan.quotes.length, 1)
    assert.equal(plan.quotes[0]!.notes.length, 2)
    assert.equal(plan.quotes[0]!.notes[1]!.linkedBy, 'same_text')
  })

  it('never turns a whole-book review into a quote', () => {
    const plan = planBookImport(
      [bm('1', 1, '10-20', '划线')],
      [rv('r1', { chapterUid: 0, content: '剧透……整本书的读后感', type: 4 })]
    )
    assert.equal(plan.quotes.length, 1)
    assert.equal(plan.skipped.length, 1)
    assert.equal(plan.skipped[0]!.kind, 'review_without_passage')
  })

  it('reports duplicate highlights instead of creating a second quote', () => {
    const plan = planBookImport([bm('1', 1, '10-20', '同一句话'), bm('2', 1, '10-20', '同一句 话')], [])
    assert.equal(plan.quotes.length, 1)
    assert.deepEqual(plan.skipped.map(s => s.kind), ['duplicate_bookmark'])
  })

  it('on re-import, attaches a new thought to a quote imported earlier', () => {
    const existing = [{ text: '早先导入的划线', chapterUid: 3, range: '100-200', libraryEntryId: 7, quoteId: 70 }]
    const plan = planBookImport(
      [],
      [rv('r9', { chapterUid: 3, range: '120-180', abstract: '先导入的划', content: '新想法' })],
      existing
    )
    assert.equal(plan.quotes.length, 1)
    assert.equal(plan.quotes[0]!.origin, 'existing')
    assert.equal(plan.quotes[0]!.notes[0]!.linkedBy, 'overlapping_range')
  })

  it('on re-import, skips a new highlight whose text is already in the library', () => {
    const existing = [{ text: '同一句话', chapterUid: 1, range: '10-20', libraryEntryId: 7, quoteId: 70 }]
    const plan = planBookImport([bm('new', 1, '10-21', '同一句话 ')], [], existing)
    assert.equal(plan.quotes.filter(q => q.origin !== 'existing').length, 0)
    assert.equal(plan.skipped[0]!.kind, 'duplicate_bookmark')
  })

  it('on re-import, adds only the genuinely new highlight', () => {
    const existing = [{ text: '旧的', chapterUid: 1, range: '10-20', libraryEntryId: 7, quoteId: 70 }]
    const plan = planBookImport([bm('n', 1, '30-40', '新的')], [], existing)
    assert.deepEqual(plan.quotes.map(q => q.origin), ['existing', 'bookmark'])
  })
})

describe('cleanWereadText', () => {
  it('removes the inline-image placeholder and invisible characters', () => {
    assert.equal(cleanWereadText('将小狼崽藏在身上\uFFFC，让它'), '将小狼崽藏在身上，让它')
    assert.equal(cleanWereadText('\uFEFF开头\u200B中间 '), '开头中间')
    assert.equal(cleanWereadText(null), '')
  })
  it('plan uses the cleaned text', () => {
    const plan = planBookImport([bm('b1', 1, '0-10', '身上\uFFFC，让它')], [])
    assert.equal(plan.quotes[0]!.text, '身上，让它')
  })
})
