// =====================================================
// Invite-code gate for the WeRead import (beta).
// Codes come from the server env IMPORT_INVITE_CODES (comma-separated) at runtime.
// Empty or unset = nobody can import, whatever invite code or WeRead key is sent.
// Checked on every import endpoint, so calling the API directly does not bypass it.
// =====================================================
import { createHash, timingSafeEqual } from 'node:crypto'

const digest = (s: string) => createHash('sha256').update(s).digest()

export function importInviteCodes(env: Record<string, string | undefined> = process.env): string[] {
  return String(env.IMPORT_INVITE_CODES ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(s => s.length >= 8)
}

/** True when `code` matches one of the configured codes (constant-time compare). */
export function isValidImportInvite(code: unknown, codes: string[]): boolean {
  const given = String(code ?? '').trim()
  if (!given || !codes.length) return false
  const g = digest(given)
  let ok = false
  for (const c of codes) ok = timingSafeEqual(g, digest(c)) || ok
  return ok
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** Throws 403 unless the request body carries a valid inviteCode. Slow on failure. */
export async function assertImportInvite(body: { inviteCode?: unknown } | null | undefined) {
  if (isValidImportInvite(body?.inviteCode, importInviteCodes())) return
  await sleep(800)
  throw createError({ statusCode: 403, statusMessage: 'Invalid invite code' })
}
