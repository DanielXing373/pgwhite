#!/usr/bin/env node
/**
 * Copy the English library (quotes that exist only in English, with their books,
 * authors, characters and hand-made tags) from one database into another.
 *
 * 1.4 decision: the Chinese site shows the newly imported, AI-tagged library; the
 * English site keeps the older English library. Everything copied here gets English
 * rows only, so none of it appears on the Chinese site.
 *
 *   SOURCE_DB_NAME=pgwhite DB_NAME=pgwhite_next node scripts/port-english-library.mjs           # dry run
 *   SOURCE_DB_NAME=pgwhite DB_NAME=pgwhite_next MIGRATE_ALLOW_REMOTE=1 node scripts/port-english-library.mjs --apply
 *
 * The source is only read. The target must already have migrations up to 0009 and
 * no English quotes yet (the script refuses to copy twice).
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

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

const fileEnv = loadEnvFile(resolve(ROOT, '.env'))
const env = name => process.env[name] ?? fileEnv[name] ?? ''

async function connect(database) {
  return mysql.createConnection({
    host: env('DB_HOST'),
    port: Number(env('DB_PORT') || 3306),
    user: env('DB_USER'),
    password: env('DB_PASSWORD'),
    database,
    ssl: isRemoteHost(env('DB_HOST')) ? { rejectUnauthorized: false } : undefined
  })
}

const placeholders = ids => ids.map(() => '?').join(',') || 'NULL'

async function main() {
  const apply = process.argv.includes('--apply')
  const sourceDb = process.env.SOURCE_DB_NAME || 'pgwhite'
  const targetDb = process.env.DB_NAME || ''
  if (!targetDb) throw new Error('Set DB_NAME to the target database')
  if (targetDb === sourceDb) throw new Error('Source and target are the same database')
  if (apply && isRemoteHost(env('DB_HOST')) && process.env.MIGRATE_ALLOW_REMOTE !== '1') {
    throw new Error('Refusing to write to a remote host without MIGRATE_ALLOW_REMOTE=1')
  }

  const src = await connect(sourceDb)
  const dst = await connect(targetDb)
  try {
    await src.query('START TRANSACTION READ ONLY')

    const [quotes] = await src.query(
      `SELECT q.id, q.book_id, q.corpus_layer, e.content
       FROM quotes q
       JOIN quote_translations e ON e.quote_id = q.id AND e.language_code = 'en'
       LEFT JOIN quote_translations z ON z.quote_id = q.id AND z.language_code = 'zh'
       WHERE z.quote_id IS NULL
       ORDER BY q.id`
    )
    const quoteIds = quotes.map(q => q.id)
    const bookIds = [...new Set(quotes.map(q => q.book_id))]
    const [books] = await src.query(
      `SELECT b.id, b.author_id, b.emoji, bt.title FROM books b
       JOIN book_translations bt ON bt.book_id = b.id AND bt.language_code = 'en'
       WHERE b.id IN (${placeholders(bookIds)})`,
      bookIds
    )
    const authorIds = [...new Set(books.map(b => b.author_id))]
    const [authors] = await src.query(
      `SELECT a.id, a.emoji, at.name FROM authors a
       JOIN author_translations at ON at.author_id = a.id AND at.language_code = 'en'
       WHERE a.id IN (${placeholders(authorIds)})`,
      authorIds
    )
    const [tags] = await src.query(
      `SELECT t.id, t.source_code, t.emoji, tt.tag_name FROM tags t
       JOIN tag_translations tt ON tt.tag_id = t.id AND tt.language_code = 'en'
       ORDER BY t.id`
    )
    const [quoteTags] = await src.query(
      `SELECT quote_id, tag_id FROM quote_tags WHERE quote_id IN (${placeholders(quoteIds)})`,
      quoteIds
    )
    const [characters] = await src.query(
      `SELECT c.id, c.book_id, c.emoji, ct.name FROM characters c
       JOIN character_translations ct ON ct.character_id = c.id AND ct.language_code = 'en'
       WHERE c.book_id IN (${placeholders(bookIds)})`,
      bookIds
    )
    const [quoteChars] = await src.query(
      `SELECT quote_id, character_id FROM quote_characters WHERE quote_id IN (${placeholders(quoteIds)})`,
      quoteIds
    )
    await src.query('ROLLBACK')

    if (books.length !== bookIds.length) throw new Error('Some books of English quotes have no English title')
    if (authors.length !== authorIds.length) throw new Error('Some authors of English quotes have no English name')

    console.log(`Source ${sourceDb} -> target ${targetDb}`)
    console.log(
      `English-only quotes ${quotes.length}, books ${books.length}, authors ${authors.length}, ` +
        `tags ${tags.length}, quote_tags ${quoteTags.length}, characters ${characters.length}, ` +
        `quote_characters ${quoteChars.length}`
    )

    const [[existing]] = await dst.query(
      `SELECT COUNT(*) AS n FROM quote_translations WHERE language_code = 'en'`
    )
    if (Number(existing.n) > 0) throw new Error(`Target already has ${existing.n} English quotes; not copying again`)
    if (!apply) {
      console.log('\nDry run: nothing written. Add --apply to write.')
      return
    }

    await dst.beginTransaction()
    const authorMap = new Map()
    for (const a of authors) {
      const [r] = await dst.query(`INSERT INTO authors (emoji) VALUES (?)`, [a.emoji])
      authorMap.set(a.id, r.insertId)
      await dst.query(
        `INSERT INTO author_translations (author_id, language_code, name) VALUES (?, 'en', ?)`,
        [r.insertId, a.name]
      )
    }
    const bookMap = new Map()
    for (const b of books) {
      const [r] = await dst.query(`INSERT INTO books (author_id, emoji) VALUES (?, ?)`, [
        authorMap.get(b.author_id),
        b.emoji
      ])
      bookMap.set(b.id, r.insertId)
      await dst.query(
        `INSERT INTO book_translations (book_id, language_code, title) VALUES (?, 'en', ?)`,
        [r.insertId, b.title]
      )
    }
    const quoteMap = new Map()
    for (const q of quotes) {
      const [r] = await dst.query(`INSERT INTO quotes (book_id, corpus_layer) VALUES (?, 'community')`, [
        bookMap.get(q.book_id)
      ])
      quoteMap.set(q.id, r.insertId)
      await dst.query(
        `INSERT INTO quote_translations (quote_id, language_code, content) VALUES (?, 'en', ?)`,
        [r.insertId, q.content]
      )
    }
    const tagMap = new Map()
    for (const t of tags) {
      const [r] = await dst.query(`INSERT INTO tags (source_code, emoji) VALUES (?, ?)`, [
        t.source_code,
        t.emoji
      ])
      tagMap.set(t.id, r.insertId)
      await dst.query(
        `INSERT INTO tag_translations (tag_id, language_code, tag_name) VALUES (?, 'en', ?)`,
        [r.insertId, t.tag_name]
      )
    }
    for (const qt of quoteTags) {
      if (!tagMap.has(qt.tag_id)) continue
      await dst.query(`INSERT INTO quote_tags (quote_id, tag_id, origin) VALUES (?, ?, 'human')`, [
        quoteMap.get(qt.quote_id),
        tagMap.get(qt.tag_id)
      ])
    }
    const charMap = new Map()
    for (const c of characters) {
      const [r] = await dst.query(`INSERT INTO characters (book_id, emoji) VALUES (?, ?)`, [
        bookMap.get(c.book_id),
        c.emoji
      ])
      charMap.set(c.id, r.insertId)
      await dst.query(
        `INSERT INTO character_translations (character_id, language_code, name) VALUES (?, 'en', ?)`,
        [r.insertId, c.name]
      )
    }
    for (const qc of quoteChars) {
      if (!charMap.has(qc.character_id)) continue
      await dst.query(`INSERT INTO quote_characters (quote_id, character_id) VALUES (?, ?)`, [
        quoteMap.get(qc.quote_id),
        charMap.get(qc.character_id)
      ])
    }
    await dst.commit()
    console.log('\nDone.')
  } catch (err) {
    await dst.rollback().catch(() => {})
    throw err
  } finally {
    await src.end()
    await dst.end()
  }
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
