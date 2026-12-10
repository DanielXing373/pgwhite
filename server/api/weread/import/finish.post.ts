// POST /api/weread/import/finish — close an Import and compute its counters.
// Body: { inviteCode, importId }
import { getDbPool } from '../../../utils/db'
import { assertImportInvite } from '../../../utils/importInvite'
import { finishWereadImport } from '../../../utils/weread/persistImport'

export default defineEventHandler(async event => {
  const body = await readBody(event).catch(() => ({}))
  await assertImportInvite(body)
  const importId = Number(body?.importId)
  if (!Number.isInteger(importId) || importId <= 0) {
    throw createError({ statusCode: 400, statusMessage: 'importId required' })
  }
  try {
    return await finishWereadImport(getDbPool(), importId)
  } catch (err: unknown) {
    console.error('[api/weread/import/finish]', err instanceof Error ? err.message : 'finish failed')
    if (err && typeof err === 'object' && 'statusCode' in err) throw err
    throw createError({ statusCode: 500, statusMessage: 'Could not finish import' })
  }
})
