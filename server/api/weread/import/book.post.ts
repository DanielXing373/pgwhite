// POST /api/weread/import/book — import one book into an open Import.
// Body: { inviteCode, importId, apiKey, bookId }. The API key is used for this request only and
// never written anywhere (not to the DB, not to logs).
import { getDbPool } from '../../../utils/db'
import { assertImportInvite } from '../../../utils/importInvite'
import { wereadGatewayPost } from '../../../utils/weread/client'
import { parseBookmarkListResponse } from '../../../utils/weread/parseItems'
import { fetchAllReviewsForBook, importWereadBook } from '../../../utils/weread/persistImport'

export default defineEventHandler(async event => {
  const body = await readBody(event).catch(() => ({}))
  await assertImportInvite(body)
  const apiKey = String(body?.apiKey || '').trim()
  const bookId = String(body?.bookId || '').trim()
  const importId = Number(body?.importId)
  if (!apiKey) throw createError({ statusCode: 400, statusMessage: 'apiKey required' })
  if (!bookId) throw createError({ statusCode: 400, statusMessage: 'bookId required' })
  if (!Number.isInteger(importId) || importId <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'importId required' })
  }

  try {
    const bookmarkRaw = await wereadGatewayPost<Record<string, unknown>>(apiKey, {
      api_name: '/book/bookmarklist',
      bookId
    })
    const bookmarkList = parseBookmarkListResponse(bookmarkRaw)
    const reviews = await fetchAllReviewsForBook(apiKey, bookId)
    const summary = await importWereadBook(getDbPool(), importId, {
      wereadBookId: bookId,
      title: String(bookmarkList.book.title ?? '').trim() || `book-${bookId}`,
      author: String(bookmarkList.book.author ?? '').trim() || '未知作者',
      bookmarkList,
      reviews
    })
    return { ok: true, ...summary }
  } catch (err: unknown) {
    // Never include apiKey in logs
    console.error('[api/weread/import/book]', err instanceof Error ? err.message : 'book import failed')
    if (err && typeof err === 'object' && 'statusCode' in err) throw err
    throw createError({ statusCode: 500, statusMessage: 'Book import failed' })
  }
})
