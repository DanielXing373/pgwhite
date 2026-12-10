// =====================================================
// Plan one WeRead book's import before anything is written.
//
// WeRead returns highlights (/book/bookmarklist) and thoughts (/review/list/mine)
// separately. A thought on a passage carries that passage in `abstract` and its
// position in `range`; it does not always come with a highlight, and when it does
// the two ranges need not be identical. Import #3 (2026-09-30) matched only exact
// ranges, so 9 of 10 unmatched thoughts became Quotes whose text was the reader's
// note ("柳德米拉", "环境") while the passage itself was dropped.
//
// Rules here (pure, no DB):
// 0. Quotes already in the reader's library for this book (from an earlier import)
//    are targets too: new thoughts attach to them and repeated text is skipped.
//    The caller removes highlights and thoughts whose WeRead ids were imported before.
// 1. Each new highlight becomes a Quote. Highlights whose normalized text is already
//    present in the book are reported as duplicates.
// 2. A thought attaches as a personal note to the highlight with the same chapter
//    and range, else to the one whose range overlaps it most, else to a quote with
//    the same normalized text.
// 3. A thought with a passage (`abstract`) and no highlight becomes a Quote whose
//    text is that passage; the thought is its note. Thoughts on the same passage
//    share that Quote.
// 4. A thought without a passage (a whole-book review, type 4) is never a Quote.
// =====================================================
import type { WereadBookmarkItem, WereadReviewItem } from './parseItems'

export const IMPORT_PLAN_VERSION = 'weread-plan.v2'

export type ExistingQuote = {
  text: string
  chapterUid: number | null
  range: string | null
  libraryEntryId: number
  quoteId: number
}

export type PlannedNote = {
  review: WereadReviewItem
  linkedBy: 'exact_range' | 'overlapping_range' | 'same_text' | 'own_passage'
}

export type PlannedQuote = {
  text: string
  chapterUid: number | null
  range: string | null
  /** 'existing' = already in the library; only its new notes are written. */
  origin: 'existing' | 'bookmark' | 'review_abstract'
  bookmark: WereadBookmarkItem | null
  existing: ExistingQuote | null
  notes: PlannedNote[]
}

export type PlannedSkip =
  | { kind: 'duplicate_bookmark'; bookmark: WereadBookmarkItem; sameAsIndex: number }
  | { kind: 'review_without_passage'; review: WereadReviewItem; reason: string }

export type BookImportPlan = {
  version: typeof IMPORT_PLAN_VERSION
  quotes: PlannedQuote[]
  skipped: PlannedSkip[]
}

/**
 * WeRead passage text can carry U+FFFC (placeholder where the e-book had an inline
 * image, e.g. a footnote icon; shows as a box) and invisible U+200B / U+FEFF.
 * Remove them before the text becomes a Quote.
 */
export function cleanWereadText(text: string | null | undefined): string {
  return (text ?? '').replace(/[\uFFFC\u200B\uFEFF]/g, '').trim()
}

/** Text identity used for de-duplication: whitespace removed, full-width spaces too. */
export function normalizeQuoteText(text: string): string {
  return text.replace(/[\s　]+/g, '')
}

export function parseRange(range: string | null | undefined): [number, number] | null {
  const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(range ?? '')
  if (!m) return null
  const a = Number(m[1])
  const b = Number(m[2])
  return a <= b ? [a, b] : [b, a]
}

function overlap(a: [number, number], b: [number, number]): number {
  return Math.min(a[1], b[1]) - Math.max(a[0], b[0])
}

function sameChapter(a: number | null, b: number | null): boolean {
  return a != null && b != null && Number(a) === Number(b)
}

export function planBookImport(
  bookmarks: WereadBookmarkItem[],
  reviews: WereadReviewItem[],
  existing: ExistingQuote[] = []
): BookImportPlan {
  const quotes: PlannedQuote[] = []
  const skipped: PlannedSkip[] = []
  const byText = new Map<string, number>()

  for (const ex of existing) {
    const norm = normalizeQuoteText(ex.text)
    if (!norm || byText.has(norm)) continue
    byText.set(norm, quotes.length)
    quotes.push({
      text: ex.text,
      chapterUid: ex.chapterUid,
      range: ex.range,
      origin: 'existing',
      bookmark: null,
      existing: ex,
      notes: []
    })
  }

  for (const bm of bookmarks) {
    const text = cleanWereadText(bm.markText)
    const norm = normalizeQuoteText(text)
    if (!norm) continue
    const seen = byText.get(norm)
    if (seen != null) {
      skipped.push({ kind: 'duplicate_bookmark', bookmark: bm, sameAsIndex: seen })
      continue
    }
    byText.set(norm, quotes.length)
    quotes.push({
      text,
      chapterUid: bm.chapterUid,
      range: bm.range,
      origin: 'bookmark',
      bookmark: bm,
      existing: null,
      notes: []
    })
  }

  // Thoughts link by position only to highlights (existing or new), not to each other.
  const highlightCount = quotes.length

  for (const rv of reviews) {
    const range = parseRange(rv.range)
    const passage = cleanWereadText(rv.abstract)

    let target: number | null = null
    let linkedBy: PlannedNote['linkedBy'] = 'exact_range'

    if (range) {
      let best = -1
      let bestOverlap = 0
      for (let i = 0; i < highlightCount; i++) {
        const q = quotes[i]!
        const qRange = parseRange(q.range)
        if (!qRange || !sameChapter(q.chapterUid, rv.chapterUid)) continue
        if (qRange[0] === range[0] && qRange[1] === range[1]) {
          best = i
          bestOverlap = Number.POSITIVE_INFINITY
          break
        }
        const o = overlap(qRange, range)
        if (o > bestOverlap) {
          best = i
          bestOverlap = o
        }
      }
      if (best >= 0) {
        target = best
        linkedBy = bestOverlap === Number.POSITIVE_INFINITY ? 'exact_range' : 'overlapping_range'
      }
    }

    if (target == null && passage) {
      const seen = byText.get(normalizeQuoteText(passage))
      if (seen != null) {
        target = seen
        linkedBy = 'same_text'
      }
    }

    if (target != null) {
      quotes[target]!.notes.push({ review: rv, linkedBy })
      continue
    }

    if (passage) {
      byText.set(normalizeQuoteText(passage), quotes.length)
      quotes.push({
        text: passage,
        chapterUid: rv.chapterUid,
        range: rv.range,
        origin: 'review_abstract',
        bookmark: null,
        existing: null,
        notes: [{ review: rv, linkedBy: 'own_passage' }]
      })
      continue
    }

    skipped.push({
      kind: 'review_without_passage',
      review: rv,
      reason: rv.type === 4 ? 'Whole-book review; not a passage' : 'Thought has no passage text'
    })
  }

  return { version: IMPORT_PLAN_VERSION, quotes, skipped }
}
