#!/usr/bin/env node
/**
 * Write display emoji into the database:
 *   - authors.emoji  ← nationality flag (database/display-emoji/author-flags.json),
 *                      only for authors that have a zh name; unknown authors keep 📖
 *   - tags.emoji     ← database/display-emoji/tag-emoji.ac1.1.json, by tags.code
 *
 * Dry run by default: prints what would change and writes nothing.
 *
 *   pnpm db:emoji              # dry run
 *   pnpm db:emoji -- --apply   # write
 *
 * DB_* come from the environment, then .env. A Railway host needs MIGRATE_ALLOW_REMOTE=1
 * to write. Set DB_NAME in the environment to aim at a non-production database.
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import { authorFlagFor } from '../shared/authorFlag.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FLAGS_FILE = 'database/display-emoji/author-flags.json'
const TAG_EMOJI_FILE = 'database/display-emoji/tag-emoji.ac1.1.json'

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
  const flags = JSON.parse(readFileSync(resolve(ROOT, FLAGS_FILE), 'utf8'))
  const tagEmoji = JSON.parse(readFileSync(resolve(ROOT, TAG_EMOJI_FILE), 'utf8'))
  delete tagEmoji._note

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
    // —— authors —— //
    const [authors] = await conn.query(
      `SELECT a.id, a.emoji, at.name
         FROM authors a
         JOIN author_translations at ON at.author_id = a.id AND at.language_code = 'zh'
        ORDER BY a.id`
    )
    const authorChanges = []
    const unknown = []
    for (const a of authors) {
      const flag = authorFlagFor(a.name, flags)
      if (!flag) {
        unknown.push(a.name)
        continue
      }
      if (flag !== a.emoji) authorChanges.push({ id: a.id, name: a.name, from: a.emoji, to: flag })
    }
    console.log(`\nAuthors: ${authors.length} with a zh name, ${authorChanges.length} to update, ${unknown.length} unknown (keep current emoji)`)
    for (const c of authorChanges) console.log(`  ${c.id}\t${c.from} → ${c.to}\t${c.name.replace(/\s+/g, ' ')}`)
    if (unknown.length) console.log(`  unknown: ${unknown.map(n => n.replace(/\s+/g, ' ')).join(' / ')}`)

    // —— tags —— //
    const [tags] = await conn.query(`SELECT id, code, emoji FROM tags WHERE code IS NOT NULL`)
    const tagChanges = []
    const missing = []
    for (const t of tags) {
      const e = tagEmoji[t.code]
      if (!e) {
        missing.push(t.code)
        continue
      }
      if (e !== t.emoji) tagChanges.push({ id: t.id, code: t.code, to: e })
    }
    const known = new Set(tags.map(t => t.code))
    const stray = Object.keys(tagEmoji).filter(c => !known.has(c))
    console.log(`\nTags: ${tags.length} dictionary tags, ${tagChanges.length} to update, ${missing.length} without emoji`)
    if (missing.length) console.log(`  without emoji: ${missing.join(' ')}`)
    if (stray.length) console.log(`  in emoji file but not in database: ${stray.join(' ')}`)

    if (!apply) {
      console.log('\nDry run: nothing written. Add --apply to write.')
      return
    }
    await conn.beginTransaction()
    for (const c of authorChanges) await conn.query(`UPDATE authors SET emoji = ? WHERE id = ?`, [c.to, c.id])
    for (const c of tagChanges) await conn.query(`UPDATE tags SET emoji = ? WHERE id = ?`, [c.to, c.id])
    await conn.commit()
    console.log(`\nWritten: ${authorChanges.length} authors, ${tagChanges.length} tags.`)
  } finally {
    await conn.end()
  }
}

main().catch(err => {
  console.error(err.message || err)
  process.exit(1)
})
