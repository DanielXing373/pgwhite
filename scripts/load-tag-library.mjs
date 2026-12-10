#!/usr/bin/env node
/**
 * Load the tag dictionary into `tags` / `tag_translations` (needs migration 0009).
 *
 * Dry run by default: prints what would change and writes nothing.
 *
 *   pnpm db:tags:load                          # dry run, default dictionary
 *   pnpm db:tags:load -- --apply               # write (idempotent: upsert by tags.code)
 *   pnpm db:tags:load -- --apply --remove-old  # also delete pre-1.4 tags (code IS NULL)
 *                                              # and, by cascade, their quote_tags rows
 *   pnpm db:tags:load -- --file database/tag-library/other.json
 *
 * DB_* come from the environment, then .env. A Railway host needs MIGRATE_ALLOW_REMOTE=1
 * to write. Set DB_NAME in the environment to aim at a non-production database.
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import { tagRowsFromLibrary } from './lib/tagLibraryRows.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_FILE = 'database/tag-library/tag-library.ac1.1.json'

function loadEnvFile(path) {
  if (!existsSync(path)) return {}
  const out = {}
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const i = t.indexOf('=')
    if (i < 0) continue
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^["']|["']$/g, '')
  }
  return out
}

function isRemoteHost(host) {
  const h = host.toLowerCase()
  return h.includes('.rlwy.net') || h.includes('railway.app') || h.includes('.proxy.')
}

function arg(name) {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main() {
  const apply = process.argv.includes('--apply')
  const removeOld = process.argv.includes('--remove-old')
  const file = resolve(ROOT, arg('--file') || DEFAULT_FILE)
  const rows = tagRowsFromLibrary(JSON.parse(readFileSync(file, 'utf8')))

  const fileEnv = loadEnvFile(resolve(ROOT, '.env'))
  const env = name => process.env[name] ?? fileEnv[name] ?? ''
  const host = env('DB_HOST')
  const database = env('DB_NAME')
  if (!host || !env('DB_USER') || !database) throw new Error('Missing DB_HOST / DB_USER / DB_NAME')
  if (apply && isRemoteHost(host) && process.env.MIGRATE_ALLOW_REMOTE !== '1') {
    throw new Error(`Refusing to write to remote host. Set MIGRATE_ALLOW_REMOTE=1 to load into "${database}".`)
  }

  const conn = await mysql.createConnection({
    host,
    port: Number(env('DB_PORT') || 3306),
    user: env('DB_USER'),
    password: env('DB_PASSWORD'),
    database,
    ssl: isRemoteHost(host) ? { rejectUnauthorized: false } : undefined
  })
  try {
    const [cols] = await conn.query(`SHOW COLUMNS FROM tags LIKE 'code'`)
    if (!cols.length) throw new Error('tags.code is missing: apply migration 0009 first')

    const [existing] = await conn.query(`SELECT id, code FROM tags WHERE code IS NOT NULL`)
    const have = new Set(existing.map(r => r.code))
    const [[old]] = await conn.query(
      `SELECT COUNT(*) AS tags, (SELECT COUNT(*) FROM quote_tags qt JOIN tags t ON t.id = qt.tag_id WHERE t.code IS NULL) AS links
       FROM tags WHERE code IS NULL`
    )
    const byDim = rows.reduce((m, r) => ((m[r.dimension] = (m[r.dimension] || 0) + 1), m), {})
    console.log(`Database: ${database}`)
    console.log(`Dictionary: ${rows[0]?.libraryVersion} from ${file}`)
    console.log(`Tags in file: ${rows.length} ${JSON.stringify(byDim)}`)
    console.log(`New: ${rows.filter(r => !have.has(r.code)).length}, already loaded (will update): ${rows.filter(r => have.has(r.code)).length}`)
    console.log(`Pre-1.4 tags (code IS NULL): ${old.tags}, used by ${old.links} quote_tags rows -> ${removeOld ? 'DELETE' : 'kept'}`)
    if (!apply) {
      console.log('\nDry run: nothing written. Add --apply to write.')
      return
    }

    await conn.beginTransaction()
    for (const r of rows) {
      await conn.query(
        `INSERT INTO tags (source_code, code, dimension, library_version)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE source_code = VALUES(source_code), dimension = VALUES(dimension),
           library_version = VALUES(library_version)`,
        [r.sourceCode, r.code, r.dimension, r.libraryVersion]
      )
      const [[{ id }]] = await conn.query(`SELECT id FROM tags WHERE code = ?`, [r.code])
      await conn.query(
        `INSERT INTO tag_translations (tag_id, language_code, tag_name, definition, aliases)
         VALUES (?, 'zh', ?, ?, CAST(? AS JSON))
         ON DUPLICATE KEY UPDATE tag_name = VALUES(tag_name), definition = VALUES(definition),
           aliases = VALUES(aliases)`,
        [id, r.zh.name, r.zh.definition, JSON.stringify(r.zh.aliases)]
      )
      // Dictionary tags are Chinese-only; without an English row the English site hides them.
      await conn.query(
        `DELETE FROM tag_translations WHERE tag_id = ? AND language_code <> 'zh'`,
        [id]
      )
    }
    if (removeOld) await conn.query(`DELETE FROM tags WHERE code IS NULL`)
    await conn.commit()
    const [[after]] = await conn.query(
      `SELECT COUNT(*) AS total, SUM(code IS NOT NULL) AS dictionary FROM tags`
    )
    console.log(`\nDone. tags now: ${after.total} (dictionary ${after.dictionary}).`)
  } catch (err) {
    await conn.rollback().catch(() => {})
    throw err
  } finally {
    await conn.end()
  }
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
