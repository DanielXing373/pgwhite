#!/usr/bin/env node
/**
 * Clean zh author names: drop the leading nationality bracket, "著" and translator
 * credits ("[俄]陀思妥耶夫斯基著 王语之 译" → "陀思妥耶夫斯基"); the flag in
 * authors.emoji shows nationality instead. New imports already store the clean name
 * (server/utils/weread/persistImport.ts); this fixes rows imported before.
 *
 * Known variants of one person are mapped to one name via "aliases" in
 * database/display-emoji/author-flags.json. If the clean name already belongs to
 * another author (or two rows clean to the same name), they are merged: books move to the first author and the others are deleted.
 *
 * Dry run by default:
 *   pnpm db:authors:clean              # dry run
 *   pnpm db:authors:clean -- --apply   # write
 *
 * DB_* come from the environment, then .env. A Railway host needs MIGRATE_ALLOW_REMOTE=1
 * to write. Set DB_NAME in the environment to aim at a non-production database.
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import { canonicalAuthorName } from '../shared/authorFlag.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FLAGS_FILE = 'database/display-emoji/author-flags.json'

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

async function main() {
  const apply = process.argv.includes('--apply')
  const table = JSON.parse(readFileSync(resolve(ROOT, FLAGS_FILE), 'utf8'))
  const toName = name => canonicalAuthorName(name, table)
  const fileEnv = loadEnvFile(resolve(ROOT, '.env'))
  const env = name => process.env[name] ?? fileEnv[name] ?? ''
  const host = env('DB_HOST')
  const database = env('DB_NAME')
  if (!host || !env('DB_USER') || !database) throw new Error('Missing DB_HOST / DB_USER / DB_NAME')
  if (apply && isRemoteHost(host) && process.env.MIGRATE_ALLOW_REMOTE !== '1') {
    throw new Error(`Refusing to write to remote host. Set MIGRATE_ALLOW_REMOTE=1 to write into "${database}".`)
  }
  const conn = await mysql.createConnection({
    host,
    port: Number(env('DB_PORT') || 3306),
    user: env('DB_USER'),
    password: env('DB_PASSWORD'),
    database,
    charset: 'utf8mb4',
    ssl: isRemoteHost(host) ? { rejectUnauthorized: false } : undefined
  })
  console.log(`Database: ${database}${apply ? '' : ' (dry run)'}`)

  try {
    const [rows] = await conn.query(
      `SELECT author_id AS id, name FROM author_translations WHERE language_code = 'zh' ORDER BY author_id`
    )
    // First author (lowest id) to hold each clean name keeps it; later ones merge into it.
    const owner = new Map()
    for (const r of rows) {
      const clean = toName(r.name)
      if (r.name === clean && !owner.has(clean)) owner.set(clean, Number(r.id))
    }
    for (const r of rows) {
      const clean = toName(r.name)
      if (!owner.has(clean)) owner.set(clean, Number(r.id))
    }
    const renames = []
    const merges = []
    for (const r of rows) {
      const id = Number(r.id)
      const next = toName(r.name)
      const into = owner.get(next)
      if (into !== id) merges.push({ from: id, into, name: r.name, next })
      else if (next !== r.name) renames.push({ id, name: r.name, next })
    }
    const show = s => s.replace(/\s+/g, ' ')
    console.log(`\nRename ${renames.length}:`)
    for (const r of renames) console.log(`  ${r.id}\t${show(r.name)} → ${show(r.next)}`)
    console.log(`\nMerge ${merges.length} (books move to the kept author, the other is deleted):`)
    for (const m of merges) console.log(`  ${m.from} ${show(m.name)} → ${m.into} ${show(m.next)}`)

    if (!apply) {
      console.log('\nDry run: nothing written. Add --apply to write.')
      return
    }
    await conn.beginTransaction()
    for (const m of merges) {
      await conn.query(`UPDATE books SET author_id = ? WHERE author_id = ?`, [m.into, m.from])
      await conn.query(`DELETE FROM author_translations WHERE author_id = ?`, [m.from])
      await conn.query(`DELETE FROM authors WHERE id = ?`, [m.from])
    }
    for (const r of renames) {
      await conn.query(
        `UPDATE author_translations SET name = ? WHERE author_id = ? AND language_code = 'zh'`,
        [r.next, r.id]
      )
    }
    await conn.commit()
    console.log(`\nWritten: ${renames.length} renamed, ${merges.length} merged.`)
  } finally {
    await conn.end()
  }
}

main().catch(err => {
  console.error(err.message || err)
  process.exit(1)
})
