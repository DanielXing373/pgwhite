// =====================================================
// PGWhite WeRead import persistence (1.4)
//
// One Import spans many requests: start → one request per book → finish.
// The browser drives the loop so the reader's WeRead key never leaves the page
// for longer than one request and is never stored. Each book is written in its
// own transaction, so a closed page loses at most the book in progress; running
// the import again skips everything already imported.
//
// Dual provenance: ImportItem→LibraryEntry and LibraryEntry.import_id→Import.
// Canonical match is a relationship only (no merge). 1.4 rule: a quote with no
// match in Community for the same book is published to Community at import time.
// =====================================================
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { decideCanonicalMatch } from '../canonicalMatching/decide'
import { loadCommunityCandidatesForBook } from '../canonicalMatching/persist'
import type { MatchDecision } from '../canonicalMatching/types'
import { authorFlagFor, DEFAULT_AUTHOR_EMOJI, canonicalAuthorName } from '~~/shared/authorFlag.mjs'
import authorFlags from '../../../database/display-emoji/author-flags.json'
import {
  deriveImportStatusFromItems,
  summarizeItemCounts,
  type ImportItemStatus
} from '../importStatuses'
import { DANIEL_SEED_KEY } from '../legacyWereadMigration'
import { assertNoCredentialInObject } from './client'
import {
  associationKey,
  type WereadBookmarkList,
  type WereadChapterInfo,
  type WereadReviewItem
} from './parseItems'
import { planBookImport, type ExistingQuote, type PlannedQuote } from './planImport'

/**
 * 1.4 decision (Daniel, 2026-12-09): until Publish / Contribute exist, an imported
 * quote that has no match in Community for the same book goes straight into
 * Community. Matched or possibly-matched quotes stay Personal; a later
 * merge-request style flow decides those.
 */
export const AUTO_PUBLISH_UNMATCHED_IMPORTS = true

export const WEREAD_SOURCE = 'weread'

export type PersistBookInput = {
  wereadBookId: string
  title: string
  author: string
  bookmarkList: WereadBookmarkList
  reviews: WereadReviewItem[]
}

export type BookImportSummary = {
  wereadBookId: string
  pgBookId: number
  title: string
  newQuotes: number
  publishedQuotes: number
  newNotes: number
  alreadyImported: number
  duplicates: number
  skippedThoughts: number
  quoteIds: number[]
}

export type ImportSummary = {
  importId: number
  status: string
  counters: {
    total_items: number
    processed_items: number
    successful_items: number
    failed_items: number
  }
}

async function resolveDanielUserId(conn: PoolConnection): Promise<number> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM users WHERE seed_key = ? LIMIT 1`,
    [DANIEL_SEED_KEY]
  )
  if (!rows.length) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Daniel user missing; run pnpm db:seed:dev-users'
    })
  }
  return Number(rows[0]!.id)
}

/**
 * Exact zh name match only — no fuzzy matching. The stored name drops the leading
 * nationality bracket, "著" and translator credits ("[英]石黑一雄" → "石黑一雄",
 * "[俄]陀思妥耶夫斯基著 王语之 译" → "陀思妥耶夫斯基"); the flag shows nationality.
 */
export async function findOrCreateAuthorId(
  conn: PoolConnection,
  authorZh: string
): Promise<number> {
  const raw = authorZh.trim() || '未知作者'
  const name = canonicalAuthorName(raw, authorFlags)
  const [existing] = await conn.query<RowDataPacket[]>(
    `SELECT at.author_id AS id
     FROM author_translations at
     WHERE at.language_code = 'zh' AND at.name = ?
     LIMIT 1`,
    [name]
  )
  if (existing.length) return Number(existing[0]!.id)

  // Nationality flag from database/display-emoji/author-flags.json (name, then [英]-style prefix).
  const emoji = authorFlagFor(raw, authorFlags) ?? DEFAULT_AUTHOR_EMOJI
  const [ins] = await conn.query<ResultSetHeader>(
    `INSERT INTO authors (emoji) VALUES (?)`,
    [emoji]
  )
  const authorId = Number(ins.insertId)
  // Chinese only: the English site keeps its own library (1.4 decision).
  await conn.query(
    `INSERT INTO author_translations (author_id, language_code, name)
     VALUES (?, 'zh', ?)`,
    [authorId, name]
  )
  return authorId
}

/**
 * A book is an edition, identified by its source id (WeRead bookId). Two
 * translations of one work are two books even if their titles match.
 */
export async function findOrCreateSourceBookId(
  conn: PoolConnection,
  opts: { authorId: number; titleZh: string; source: string; sourceBookId: string }
): Promise<number> {
  const [existing] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM books WHERE source = ? AND source_book_id = ? LIMIT 1`,
    [opts.source, opts.sourceBookId]
  )
  if (existing.length) return Number(existing[0]!.id)

  const title = opts.titleZh.trim() || '未命名'
  const [ins] = await conn.query<ResultSetHeader>(
    `INSERT INTO books (author_id, emoji, source, source_book_id) VALUES (?, '📚', ?, ?)`,
    [opts.authorId, opts.source, opts.sourceBookId]
  )
  const bookId = Number(ins.insertId)
  // Chinese only: the English site keeps its own library (1.4 decision).
  await conn.query(
    `INSERT INTO book_translations (book_id, language_code, title)
     VALUES (?, 'zh', ?)`,
    [bookId, title]
  )
  return bookId
}

function chapterTitleFromList(
  chapters: WereadChapterInfo[],
  chapterUid: number | null | undefined
): string | null {
  if (chapterUid == null) return null
  const hit = chapters.find((c) => c.chapterUid === Number(chapterUid))
  return hit?.title ? String(hit.title) : null
}

/** WeRead ids this user already imported (any status except failed, which may be retried). */
async function loadImportedExternalIds(
  conn: PoolConnection,
  userId: number,
  externalIds: string[]
): Promise<Set<string>> {
  if (!externalIds.length) return new Set()
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT DISTINCT ii.external_id
       FROM import_items ii
       JOIN imports i ON i.id = ii.import_id
      WHERE i.user_id = ? AND ii.status <> 'failed' AND ii.external_id IN (?)`,
    [userId, externalIds]
  )
  return new Set(rows.map((r) => String(r.external_id)))
}

/** Quotes of this book already in the user's library, with the position they were imported from. */
async function loadExistingQuotes(
  conn: PoolConnection,
  userId: number,
  bookId: number
): Promise<ExistingQuote[]> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT le.id AS library_entry_id, q.id AS quote_id, qt.content,
            JSON_UNQUOTE(JSON_EXTRACT(ii.raw_payload, '$.item.range')) AS item_range,
            JSON_UNQUOTE(JSON_EXTRACT(ii.raw_payload, '$.item.chapterUid')) AS item_chapter
       FROM library_entries le
       JOIN quotes q ON q.id = le.quote_id
       JOIN quote_translations qt ON qt.quote_id = q.id AND qt.language_code = 'zh'
       LEFT JOIN import_items ii
         ON ii.library_entry_id = le.id AND ii.status = 'processed'
        AND (JSON_EXTRACT(ii.raw_payload, '$.associatedBookmarkKey') IS NULL
             OR JSON_TYPE(JSON_EXTRACT(ii.raw_payload, '$.associatedBookmarkKey')) = 'NULL')
      WHERE le.user_id = ? AND q.book_id = ?
      ORDER BY le.id`,
    [userId, bookId]
  )
  const seen = new Set<number>()
  const out: ExistingQuote[] = []
  for (const r of rows) {
    const entry = Number(r.library_entry_id)
    if (seen.has(entry)) continue
    seen.add(entry)
    const ch = r.item_chapter == null || r.item_chapter === 'null' ? null : Number(r.item_chapter)
    const range = r.item_range == null || r.item_range === 'null' ? null : String(r.item_range)
    out.push({
      text: String(r.content),
      chapterUid: Number.isFinite(ch) ? ch : null,
      range,
      libraryEntryId: entry,
      quoteId: Number(r.quote_id)
    })
  }
  return out
}

export async function startWereadImport(pool: Pool): Promise<{ importId: number; userId: number }> {
  const conn = await pool.getConnection()
  try {
    const userId = await resolveDanielUserId(conn)
    const [impRes] = await conn.query<ResultSetHeader>(
      `INSERT INTO imports
         (user_id, source, provenance_type, status, started_at, reconstruction_key)
       VALUES (?, 'weread', 'runtime', 'processing', CURRENT_TIMESTAMP, NULL)`,
      [userId]
    )
    return { importId: Number(impRes.insertId), userId }
  } finally {
    conn.release()
  }
}

async function loadProcessingImport(
  conn: PoolConnection,
  importId: number
): Promise<{ userId: number }> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT user_id, status FROM imports WHERE id = ? AND source = 'weread' LIMIT 1`,
    [importId]
  )
  if (!rows.length) throw createError({ statusCode: 404, statusMessage: 'Import not found' })
  if (rows[0]!.status !== 'processing') {
    throw createError({ statusCode: 409, statusMessage: 'Import is already finished' })
  }
  return { userId: Number(rows[0]!.user_id) }
}

/**
 * Check that a multi-row INSERT got one contiguous id block, in row order, by reading
 * the block back. Ids are then assigned to rows by position. Any gap or foreign row
 * (e.g. a concurrent writer) throws, and the book's transaction rolls back.
 */
async function assertIdBlock(
  conn: PoolConnection,
  table: 'quotes' | 'library_entries',
  firstId: number,
  column: 'book_id' | 'quote_id',
  expected: number[]
): Promise<void> {
  const lastId = firstId + expected.length - 1
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT id, ${column} AS v FROM ${table} WHERE id BETWEEN ? AND ? ORDER BY id`,
    [firstId, lastId]
  )
  const ok =
    rows.length === expected.length &&
    rows.every((r, i) => Number(r.id) === firstId + i && Number(r.v) === expected[i])
  if (!ok) throw new Error(`Unexpected ${table} id block; book not imported`)
}

type FreshQuote = {
  pq: PlannedQuote
  primaryReview: WereadReviewItem | null
  primaryExternalId: string
  chapterUid: string | null
  chapterTitle: string | null
  quoteId: number
  entryId: number
  decision: MatchDecision | null
  published: boolean
}

/**
 * Import one book inside its own transaction.
 *
 * Writes are batched (about 15 round trips per book, whatever its size): the database
 * is remote, so per-quote round trips made a 300-quote book take ~10 minutes.
 */
export async function importWereadBook(
  pool: Pool,
  importId: number,
  bookIn: PersistBookInput
): Promise<BookImportSummary> {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    const { userId } = await loadProcessingImport(conn, importId)

    const title = bookIn.title.trim() || String(bookIn.bookmarkList.book.title || '')
    const author = bookIn.author.trim() || String(bookIn.bookmarkList.book.author || '未知作者')
    const authorId = await findOrCreateAuthorId(conn, author)
    const pgBookId = await findOrCreateSourceBookId(conn, {
      authorId,
      titleZh: title,
      source: WEREAD_SOURCE,
      sourceBookId: bookIn.wereadBookId
    })

    const allIds = [
      ...bookIn.bookmarkList.bookmarks.map((b) => `weread:bookmark:${b.bookmarkId}`),
      ...bookIn.reviews.map((r) => `weread:review:${r.reviewId}`)
    ]
    const done = await loadImportedExternalIds(conn, userId, allIds)
    const newBookmarks = bookIn.bookmarkList.bookmarks.filter(
      (b) => !done.has(`weread:bookmark:${b.bookmarkId}`)
    )
    const newReviews = bookIn.reviews.filter((r) => !done.has(`weread:review:${r.reviewId}`))
    const existing = await loadExistingQuotes(conn, userId, pgBookId)
    const plan = planBookImport(newBookmarks, newReviews, existing)

    const summary: BookImportSummary = {
      wereadBookId: bookIn.wereadBookId,
      pgBookId,
      title,
      newQuotes: 0,
      publishedQuotes: 0,
      newNotes: 0,
      alreadyImported: done.size,
      duplicates: 0,
      skippedThoughts: 0,
      quoteIds: []
    }

    // ---- 1. New quotes: rows, translations, library entries -------------------------
    const fresh: FreshQuote[] = []
    for (const pq of plan.quotes) {
      if (pq.origin === 'existing') continue
      const primaryReview = pq.origin === 'review_abstract' ? pq.notes[0]!.review : null
      fresh.push({
        pq,
        primaryReview,
        primaryExternalId: pq.bookmark
          ? `weread:bookmark:${pq.bookmark.bookmarkId}`
          : `weread:review:${primaryReview!.reviewId}`,
        chapterUid: pq.chapterUid == null ? null : String(pq.chapterUid),
        chapterTitle:
          chapterTitleFromList(bookIn.bookmarkList.chapters, pq.chapterUid) ||
          primaryReview?.chapterName ||
          null,
        quoteId: 0,
        entryId: 0,
        decision: null,
        published: false
      })
    }

    if (fresh.length) {
      const [qRes] = await conn.query<ResultSetHeader>(
        `INSERT INTO quotes
           (book_id, corpus_layer, source_chapter_uid, chapter_title, publication_eligibility)
         VALUES ?`,
        [fresh.map((f) => [pgBookId, 'personal', f.chapterUid, f.chapterTitle, null])]
      )
      const firstQuote = Number(qRes.insertId)
      await assertIdBlock(conn, 'quotes', firstQuote, 'book_id', fresh.map(() => pgBookId))
      fresh.forEach((f, i) => (f.quoteId = firstQuote + i))

      await conn.query(
        `INSERT INTO quote_translations (quote_id, language_code, content) VALUES ?`,
        [fresh.map((f) => [f.quoteId, 'zh', f.pq.text])]
      )

      const [leRes] = await conn.query<ResultSetHeader>(
        `INSERT INTO library_entries (user_id, quote_id, import_id) VALUES ?`,
        [fresh.map((f) => [userId, f.quoteId, importId])]
      )
      const firstEntry = Number(leRes.insertId)
      await assertIdBlock(conn, 'library_entries', firstEntry, 'quote_id', fresh.map((f) => f.quoteId))
      fresh.forEach((f, i) => (f.entryId = firstEntry + i))

      // ---- 2. Match against Community in memory (one read for the whole book) -------
      // A quote published earlier in this book is a candidate for later ones, as before.
      const candidates = await loadCommunityCandidatesForBook(conn, pgBookId)
      for (const f of fresh) {
        f.decision = decideCanonicalMatch({
          sourceText: f.pq.text,
          sourceBookId: pgBookId,
          sourceChapterUid: f.chapterUid,
          communityCandidates: candidates
        })
        f.published =
          AUTO_PUBLISH_UNMATCHED_IMPORTS &&
          f.decision.publicationEligibility === 'publication_eligible'
        if (f.published) {
          candidates.push({
            quoteId: f.quoteId,
            bookId: pgBookId,
            content: f.pq.text,
            sourceChapterUid: f.chapterUid,
            corpusLayer: 'community'
          })
        }
      }

      const groups = new Map<string, number[]>()
      for (const f of fresh) {
        const key = `${f.decision!.publicationEligibility}|${f.published ? 'community' : 'personal'}`
        groups.set(key, [...(groups.get(key) ?? []), f.quoteId])
      }
      for (const [key, ids] of groups) {
        const [eligibility, layer] = key.split('|')
        await conn.query(
          `UPDATE quotes SET publication_eligibility = ?, corpus_layer = ? WHERE id IN (?)`,
          [eligibility, layer, ids]
        )
      }

      const relationRows = fresh.flatMap((f) =>
        f.decision!.relations.map((rel) => [
          f.quoteId,
          rel.targetQuoteId,
          rel.relationStatus,
          rel.publicationEligibility,
          JSON.stringify(rel.features),
          rel.matcherRule,
          f.decision!.matcherVersion
        ])
      )
      if (relationRows.length) {
        await conn.query(
          `INSERT INTO quote_match_relations
             (source_quote_id, target_quote_id, relation_status,
              publication_eligibility, score_features, matcher_rule, matcher_version)
           VALUES ?`,
          [relationRows]
        )
      }

      summary.newQuotes = fresh.length
      summary.publishedQuotes = fresh.filter((f) => f.published).length
      summary.quoteIds = fresh.map((f) => f.quoteId)
    }

    // ---- 3. Notes and import items --------------------------------------------------
    const entryByPlanIndex = new Map<number, { entryId: number; quoteId: number }>()
    let freshIdx = 0
    for (const [index, pq] of plan.quotes.entries()) {
      if (pq.origin === 'existing') {
        entryByPlanIndex.set(index, {
          entryId: pq.existing!.libraryEntryId,
          quoteId: pq.existing!.quoteId
        })
      } else {
        const f = fresh[freshIdx++]!
        entryByPlanIndex.set(index, { entryId: f.entryId, quoteId: f.quoteId })
      }
    }

    const now = new Date()
    const itemRows: unknown[][] = []
    const pushItem = (
      externalId: string,
      payload: Record<string, unknown>,
      status: ImportItemStatus,
      entryId: number | null,
      errorMessage: string | null
    ) => {
      assertNoCredentialInObject(payload)
      itemRows.push([importId, externalId, JSON.stringify(payload), status, entryId, errorMessage, now])
    }

    let firstBookmarkItem = true
    for (const f of fresh) {
      if (f.pq.bookmark) {
        pushItem(
          f.primaryExternalId,
          {
            kind: 'weread_bookmark',
            planVersion: plan.version,
            item: f.pq.bookmark.raw,
            // The chapter list is the same for every highlight; keep it once per book.
            ...(firstBookmarkItem ? { chapters: bookIn.bookmarkList.chapters } : {}),
            book: bookIn.bookmarkList.book
          },
          'processed',
          f.entryId,
          null
        )
        firstBookmarkItem = false
      } else {
        pushItem(
          f.primaryExternalId,
          {
            kind: 'weread_review',
            planVersion: plan.version,
            associatedBookmarkKey: null,
            quoteTextFrom: 'abstract',
            item: f.primaryReview!.raw
          },
          'processed',
          f.entryId,
          null
        )
      }
    }

    const noteRows: unknown[][] = []
    for (const [index, pq] of plan.quotes.entries()) {
      const { entryId, quoteId } = entryByPlanIndex.get(index)!
      const primaryReview = pq.origin === 'review_abstract' ? pq.notes[0]!.review : null
      for (const note of pq.notes) {
        const rv = note.review
        const externalId = `weread:review:${rv.reviewId}`
        // The reader's thought is a personal note on this entry, never Quote text.
        const content = rv.content.trim()
        if (content) {
          noteRows.push([entryId, content, 'weread_review', externalId, JSON.stringify(rv.raw ?? null)])
        }
        if (rv === primaryReview) continue
        pushItem(
          externalId,
          {
            kind: 'weread_review',
            planVersion: plan.version,
            associatedBookmarkKey: pq.bookmark
              ? associationKey(
                  pq.bookmark.bookId || bookIn.wereadBookId,
                  pq.bookmark.chapterUid,
                  pq.bookmark.range
                )
              : `quote:${quoteId}`,
            linkedBy: note.linkedBy,
            associatedQuoteId: quoteId,
            item: rv.raw
          },
          'processed',
          entryId,
          null
        )
      }
    }

    for (const skip of plan.skipped) {
      if (skip.kind === 'duplicate_bookmark') {
        pushItem(
          `weread:bookmark:${skip.bookmark.bookmarkId}`,
          {
            kind: 'weread_bookmark',
            planVersion: plan.version,
            duplicateOfQuoteText: plan.quotes[skip.sameAsIndex]?.text ?? null,
            item: skip.bookmark.raw
          },
          'duplicate',
          entryByPlanIndex.get(skip.sameAsIndex)?.entryId ?? null,
          null
        )
        summary.duplicates++
      } else {
        pushItem(
          `weread:review:${skip.review.reviewId}`,
          { kind: 'weread_review', planVersion: plan.version, item: skip.review.raw },
          'partial',
          null,
          skip.reason
        )
        summary.skippedThoughts++
      }
    }

    if (noteRows.length) {
      await conn.query(
        `INSERT INTO personal_annotations
           (library_entry_id, content, source, external_id, raw_payload)
         VALUES ?
         ON DUPLICATE KEY UPDATE content = VALUES(content), raw_payload = VALUES(raw_payload)`,
        [noteRows]
      )
      summary.newNotes = noteRows.length
    }
    if (itemRows.length) {
      await conn.query(
        `INSERT INTO import_items
           (import_id, external_id, raw_payload, status, library_entry_id, error_message, processed_at)
         VALUES ?`,
        [itemRows]
      )
    }

    await conn.commit()
    return summary
  } catch (err) {
    await conn.rollback()
    throw err
  } finally {
    conn.release()
  }
}

/** Close the Import and compute its counters from the items written by all book requests. */
export async function finishWereadImport(pool: Pool, importId: number): Promise<ImportSummary> {
  const conn = await pool.getConnection()
  try {
    await loadProcessingImport(conn, importId)
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT status FROM import_items WHERE import_id = ?`,
      [importId]
    )
    const statuses = rows.map((r) => String(r.status) as ImportItemStatus)
    const status = deriveImportStatusFromItems(statuses)
    const counters = summarizeItemCounts(statuses)
    await conn.query(
      `UPDATE imports SET status = ?, completed_at = CURRENT_TIMESTAMP,
         total_items = ?, processed_items = ?, successful_items = ?, failed_items = ?
       WHERE id = ?`,
      [
        status,
        counters.total_items,
        counters.processed_items,
        counters.successful_items,
        counters.failed_items,
        importId
      ]
    )
    return { importId, status, counters }
  } finally {
    conn.release()
  }
}

/** WeRead bookIds that already have quotes in the user's library. */
export async function loadImportedWereadBookIds(pool: Pool): Promise<Map<string, number>> {
  const conn = await pool.getConnection()
  try {
    const userId = await resolveDanielUserId(conn)
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT b.source_book_id, COUNT(le.id) AS quotes
         FROM books b
         JOIN quotes q ON q.book_id = b.id
         JOIN library_entries le ON le.quote_id = q.id AND le.user_id = ?
        WHERE b.source = ?
        GROUP BY b.source_book_id`,
      [userId, WEREAD_SOURCE]
    )
    return new Map(rows.map((r) => [String(r.source_book_id), Number(r.quotes)]))
  } finally {
    conn.release()
  }
}

import { wereadGatewayPost } from './client'
import { parseReviewListMineResponse } from './parseItems'

/** Fetch all pages of /review/list/mine for a book */
export async function fetchAllReviewsForBook(
  apiKey: string,
  bookId: string
): Promise<WereadReviewItem[]> {
  const all: WereadReviewItem[] = []
  let synckey = 0
  let guard = 0
  while (guard++ < 50) {
    const data = await wereadGatewayPost<Record<string, unknown>>(apiKey, {
      api_name: '/review/list/mine',
      bookid: bookId,
      synckey,
      count: 50
    })
    const parsed = parseReviewListMineResponse(data)
    all.push(...parsed.reviews)
    if (!parsed.hasMore) break
    synckey = Number(parsed.synckey ?? 0) || synckey
  }
  return all
}
