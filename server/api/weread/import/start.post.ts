// POST /api/weread/import/start — open an Import for a multi-book run.
// The page then calls /api/weread/import/book once per book and /finish at the end.
import { getDbPool } from '../../../utils/db'
import { startWereadImport } from '../../../utils/weread/persistImport'

export default defineEventHandler(async () => {
  try {
    const { importId } = await startWereadImport(getDbPool())
    return { importId }
  } catch (err: unknown) {
    console.error('[api/weread/import/start]', err instanceof Error ? err.message : 'start failed')
    if (err && typeof err === 'object' && 'statusCode' in err) throw err
    throw createError({ statusCode: 500, statusMessage: 'Could not start import' })
  }
})
