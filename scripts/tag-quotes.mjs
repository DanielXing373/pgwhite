#!/usr/bin/env node
/**
 * Tag Community quotes with the AC1 tag library, store every model vote, and publish
 * the tags the configurations agree on (rule in scripts/lib/tagging/configs.mjs).
 *
 * Dry run by default: lists what would be sent and the estimated cost; no API calls,
 * no writes.
 *
 *   node scripts/tag-quotes.mjs                                  # dry run, all untagged quotes
 *   node scripts/tag-quotes.mjs --books "如果在冬夜，一个旅人|珊瑚海"   # only these books (title contains)
 *   node scripts/tag-quotes.mjs --limit 100                      # first 100 quotes
 *   node scripts/tag-quotes.mjs --apply --max-cny 1              # paid calls + writes, stop past ¥1
 *   node scripts/tag-quotes.mjs --publish-only --apply           # recompute shown tags from votes
 *
 * Options: --configs flash,luna-low (default: the publishing rule's configs)
 *          --concurrency 8   --redo (re-tag quotes a config already judged)
 *
 * Resumable: a quote a config already judged (annotation_run_quotes status ok) is skipped.
 * DB_* come from the environment, then .env; a Railway host needs MIGRATE_ALLOW_REMOTE=1
 * to write. API keys (DEEPSEEK_API_KEY, OPENAI_API_KEY) are read the same way and never printed.
 * Raw model responses go to research/rebuild-audit/tagging-runs/<run_key>.jsonl (local only).
 */
import { readFileSync, existsSync, mkdirSync, appendFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import { loadLibrary } from './lib/tagging/library.mjs'
import { buildSystemPrompt, buildUserPrompt, buildResponseSchema, PROMPT_VERSION } from './lib/tagging/prompt.mjs'
import { parseAnnotationResponse } from './lib/tagging/parse.mjs'
import { createProvider } from './lib/tagging/providers.mjs'
import {
  TAGGING_CONFIGS,
  PUBLISH_CONFIGS,
  PUBLISH_MIN_VOTES,
  PUBLISH_MIN_VOTES_BY_DIMENSION,
  PROMPT_SETTINGS,
  estimateUsd
} from './lib/tagging/configs.mjs'
import { publishedTagsForQuote } from './lib/tagging/publish.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CNY_PER_USD = 7.2
// Measured on holdout60 (USD per quote), used only for the up-front estimate.
const USD_PER_QUOTE_ESTIMATE = { flash: 0.917 / 1e4, 'luna-low': 0.672 / 1e4, 'luna-medium': 1.399 / 1e4 }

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
const fileEnv = loadEnvFile(resolve(ROOT, '.env'))
const env = (name) => process.env[name] ?? fileEnv[name] ?? ''

function isRemoteHost(host) {
  const h = host.toLowerCase()
  return h.includes('.rlwy.net') || h.includes('railway.app') || h.includes('.proxy.')
}
function arg(name) {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const flag = (name) => process.argv.includes(name)

async function connect(apply) {
  const host = env('DB_HOST')
  const database = env('DB_NAME')
  if (!host || !env('DB_USER') || !database) throw new Error('Missing DB_HOST / DB_USER / DB_NAME')
  if (apply && isRemoteHost(host) && process.env.MIGRATE_ALLOW_REMOTE !== '1') {
    throw new Error(`Refusing to write to remote host. Set MIGRATE_ALLOW_REMOTE=1 to write to "${database}".`)
  }
  const conn = await mysql.createConnection({
    host,
    port: Number(env('DB_PORT') || 3306),
    user: env('DB_USER'),
    password: env('DB_PASSWORD'),
    database,
    ssl: isRemoteHost(host) ? { rejectUnauthorized: false } : undefined
  })
  return { conn, database }
}

async function tagIdByLibraryCode(conn, library) {
  const [rows] = await conn.query(`SELECT id, code FROM tags WHERE code IS NOT NULL`)
  const byDbCode = new Map(rows.map((r) => [String(r.code), Number(r.id)]))
  const out = new Map()
  for (const [code, tag] of library.byCode) {
    const id = byDbCode.get(tag.id)
    if (!id) throw new Error(`Tag ${tag.id} is not in the database: run pnpm db:tags:load -- --apply`)
    out.set(code, id)
  }
  return out
}

async function selectQuotes(conn, { books, limit }) {
  const where = [`q.corpus_layer = 'community'`]
  const params = []
  if (books.length) {
    where.push(`(${books.map(() => 'bt.title LIKE ?').join(' OR ')})`)
    params.push(...books.map((b) => `%${b}%`))
  }
  const [rows] = await conn.query(
    `SELECT q.id, qt.content, bt.title
       FROM quotes q
       JOIN quote_translations qt ON qt.quote_id = q.id AND qt.language_code = 'zh'
       JOIN book_translations bt ON bt.book_id = q.book_id AND bt.language_code = 'zh'
      WHERE ${where.join(' AND ')}
      ORDER BY q.book_id, q.id
      ${limit ? 'LIMIT ' + Number(limit) : ''}`,
    params
  )
  return rows.map((r) => ({ id: Number(r.id), text: String(r.content), book: String(r.title) }))
}

async function judgedQuoteIds(conn, configName) {
  const [rows] = await conn.query(
    `SELECT DISTINCT arq.quote_id
       FROM annotation_run_quotes arq
       JOIN annotation_runs ar ON ar.id = arq.run_id
      WHERE ar.config_name = ? AND arq.status = 'ok'`,
    [configName]
  )
  return new Set(rows.map((r) => Number(r.quote_id)))
}

async function runPool(items, concurrency, worker) {
  let next = 0
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      await worker(items[i], i)
    }
  })
  await Promise.all(runners)
}

async function tagWithConfig(conn, { configName, quotes, library, tagIds, concurrency, maxUsd, spent }) {
  const config = TAGGING_CONFIGS[configName]
  const call = createProvider(config, { env: { ...fileEnv, ...process.env } })
  const system = buildSystemPrompt({ library, ...PROMPT_SETTINGS })
  const schema = buildResponseSchema({ library, ...PROMPT_SETTINGS })
  const runKey = `${configName}-${new Date().toISOString().replace(/[:.]/g, '-')}`
  const logDir = resolve(ROOT, 'research/rebuild-audit/tagging-runs')
  mkdirSync(logDir, { recursive: true })
  const logFile = resolve(logDir, `${runKey}.jsonl`)

  const [ins] = await conn.query(
    `INSERT INTO annotation_runs
       (run_key, config_name, provider, model, reasoning_effort, prompt_version, library_version, quotes_total)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [runKey, configName, config.provider, config.model, config.reasoningEffort, PROMPT_VERSION, library.version, quotes.length]
  )
  const runId = Number(ins.insertId)
  const totals = { ok: 0, failed: 0, input: 0, output: 0, usd: 0, tags: 0, dropped: 0 }
  const batches = []
  for (let i = 0; i < quotes.length; i += PROMPT_SETTINGS.batchSize) {
    batches.push(quotes.slice(i, i + PROMPT_SETTINGS.batchSize))
  }
  let stopped = false
  let doneBatches = 0

  await runPool(batches, concurrency, async (batch) => {
    if (stopped) return
    const asQuotes = batch.map((q) => ({ quote_id: q.id, text_zh: q.text }))
    const user = buildUserPrompt({ library, quotes: asQuotes, ...PROMPT_SETTINGS })
    let results = null
    let lastError = null
    for (let attempt = 0; attempt < 3 && !results; attempt++) {
      try {
        const res = await call({ system, user, schema, quoteCount: batch.length })
        const usd = estimateUsd(config.pricing, res.usage)
        totals.input += res.usage.input_tokens ?? 0
        totals.output += res.usage.output_tokens ?? 0
        totals.usd += usd
        spent.usd += usd
        appendFileSync(logFile, JSON.stringify({ quoteIds: batch.map((q) => q.id), model: res.model, usage: res.usage, text: res.text }) + '\n')
        const parsed = parseAnnotationResponse(res.text, { quotes: asQuotes, library, ...PROMPT_SETTINGS })
        // A malformed response for the whole batch is retried; single bad rows are kept as invalid.
        if (parsed.every((r) => r.status === 'invalid')) throw new Error(`unusable response: ${parsed[0].reason}`)
        results = parsed
      } catch (err) {
        lastError = err
        if (err.status && err.status < 500 && err.status !== 429) break
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)))
      }
    }

    const runQuoteRows = []
    const voteRows = []
    if (!results) {
      for (const q of batch) runQuoteRows.push([runId, q.id, 'failed', String(lastError?.message ?? 'failed').slice(0, 64), 0, 0])
      totals.failed += batch.length
    } else {
      for (const r of results) {
        if (r.status !== 'valid') {
          runQuoteRows.push([runId, r.quote_id, 'invalid', r.reason, 0, r.dropped.length])
          totals.failed++
          continue
        }
        const tags = Object.values(r.tags).flat()
        for (const t of tags) voteRows.push([runId, r.quote_id, tagIds.get(t.code), t.evidence])
        runQuoteRows.push([runId, r.quote_id, 'ok', null, tags.length, r.dropped.length])
        totals.ok++
        totals.tags += tags.length
        totals.dropped += r.dropped.length
      }
    }
    if (voteRows.length) {
      await conn.query(`INSERT INTO quote_tag_votes (run_id, quote_id, tag_id, evidence) VALUES ?`, [voteRows])
    }
    await conn.query(
      `INSERT INTO annotation_run_quotes (run_id, quote_id, status, reason, tag_count, dropped_count) VALUES ?`,
      [runQuoteRows]
    )
    doneBatches++
    process.stdout.write(
      `\r  ${configName}: ${doneBatches}/${batches.length} requests, ¥${(totals.usd * CNY_PER_USD).toFixed(3)}   `
    )
    if (spent.usd > maxUsd) {
      stopped = true
      console.log(`\n  STOP: estimated spend ¥${(spent.usd * CNY_PER_USD).toFixed(2)} passed --max-cny; finishing requests in flight.`)
    }
  })
  process.stdout.write('\n')

  await conn.query(
    `UPDATE annotation_runs
        SET status = ?, quotes_ok = ?, quotes_failed = ?, input_tokens = ?, output_tokens = ?,
            cost_usd = ?, completed_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
    [stopped ? 'stopped' : 'completed', totals.ok, totals.failed, totals.input, totals.output, totals.usd.toFixed(4), runId]
  )
  return { runKey, ...totals }
}

/** Rebuild origin = 'ai' quote_tags for the given quotes (all quotes when null). */
async function publish(conn, quoteIds, apply) {
  const [dimRows] = await conn.query('SELECT id, dimension FROM tags')
  const minByTag = new Map(
    dimRows.map((r) => [Number(r.id), PUBLISH_MIN_VOTES_BY_DIMENSION[r.dimension] ?? PUBLISH_MIN_VOTES])
  )
  const rule = {
    configs: PUBLISH_CONFIGS,
    minVotes: PUBLISH_MIN_VOTES,
    minVotesForTag: (tagId) => minByTag.get(tagId) ?? PUBLISH_MIN_VOTES
  }
  const scope = quoteIds ? `AND arq.quote_id IN (?)` : ''
  const params = quoteIds ? [rule.configs, quoteIds] : [rule.configs]
  if (quoteIds && !quoteIds.length) return { quotes: 0, tags: 0 }
  // Latest ok judgement per (config, quote) wins.
  const [judged] = await conn.query(
    `SELECT ar.config_name, arq.quote_id, MAX(arq.run_id) AS run_id
       FROM annotation_run_quotes arq
       JOIN annotation_runs ar ON ar.id = arq.run_id
      WHERE ar.config_name IN (?) AND arq.status = 'ok' ${scope}
      GROUP BY ar.config_name, arq.quote_id`,
    params
  )
  const latest = new Map()
  for (const r of judged) {
    const q = Number(r.quote_id)
    if (!latest.has(q)) latest.set(q, new Map())
    latest.get(q).set(String(r.config_name), Number(r.run_id))
  }
  const runIds = [...new Set(judged.map((r) => Number(r.run_id)))]
  const votes = new Map()
  if (runIds.length) {
    const [rows] = await conn.query(
      `SELECT v.run_id, v.quote_id, v.tag_id, ar.config_name
         FROM quote_tag_votes v JOIN annotation_runs ar ON ar.id = v.run_id
        WHERE v.run_id IN (?)`,
      [runIds]
    )
    for (const r of rows) {
      const q = Number(r.quote_id)
      const config = String(r.config_name)
      if (latest.get(q)?.get(config) !== Number(r.run_id)) continue
      if (!votes.has(q)) votes.set(q, new Map())
      const m = votes.get(q)
      if (!m.has(config)) m.set(config, new Set())
      m.get(config).add(Number(r.tag_id))
    }
  }
  const rows = []
  let quotesWithTags = 0
  for (const [q, byConfig] of latest) {
    const tags = publishedTagsForQuote(votes.get(q) ?? new Map(), new Set(byConfig.keys()), rule)
    if (tags.length) quotesWithTags++
    for (const t of tags) rows.push([q, t.tagId, 'ai', t.votes])
  }
  if (apply) {
    await conn.beginTransaction()
    try {
      const target = quoteIds ?? [...latest.keys()]
      if (target.length) await conn.query(`DELETE FROM quote_tags WHERE origin = 'ai' AND quote_id IN (?)`, [target])
      if (rows.length) await conn.query(`INSERT INTO quote_tags (quote_id, tag_id, origin, ai_votes) VALUES ?`, [rows])
      await conn.commit()
    } catch (err) {
      await conn.rollback()
      throw err
    }
  }
  return { quotes: latest.size, quotesWithTags, tags: rows.length }
}

async function main() {
  const apply = flag('--apply')
  const { conn, database } = await connect(apply)
  try {
    const [cols] = await conn.query(`SHOW TABLES LIKE 'annotation_run_quotes'`)
    if (!cols.length) throw new Error('annotation_run_quotes is missing: apply migration 0011 first')

    if (flag('--publish-only')) {
      const r = await publish(conn, null, apply)
      console.log(`${apply ? 'Published' : 'Would publish'} ${r.tags} AI tags on ${r.quotesWithTags} of ${r.quotes} judged quotes in "${database}".`)
      return
    }

    const configNames = (arg('--configs') || PUBLISH_CONFIGS.join(',')).split(',').map((s) => s.trim())
    for (const c of configNames) if (!TAGGING_CONFIGS[c]) throw new Error(`Unknown config ${c}`)
    const books = (arg('--books') || '').split('|').map((s) => s.trim()).filter(Boolean)
    const library = loadLibrary(resolve(ROOT, 'database/tag-library/tag-library.ac1.1.json'))
    const tagIds = await tagIdByLibraryCode(conn, library)
    const all = await selectQuotes(conn, { books, limit: arg('--limit') })
    const maxUsd = Number(arg('--max-cny') ?? 5) / CNY_PER_USD
    const concurrency = Number(arg('--concurrency') ?? 8)

    console.log(`Database "${database}", library ${library.version}, prompt ${PROMPT_VERSION}`)
    console.log(`Quotes selected: ${all.length}${books.length ? ` (books: ${books.join(', ')})` : ''}`)
    const plan = []
    let estimate = 0
    for (const c of configNames) {
      const judged = flag('--redo') ? new Set() : await judgedQuoteIds(conn, c)
      const todo = all.filter((q) => !judged.has(q.id))
      const requests = Math.ceil(todo.length / PROMPT_SETTINGS.batchSize)
      const usd = todo.length * USD_PER_QUOTE_ESTIMATE[c]
      estimate += usd
      plan.push({ c, todo })
      console.log(`  ${c}: ${todo.length} to tag (${all.length - todo.length} already done), ${requests} requests, ~¥${(usd * CNY_PER_USD).toFixed(2)}`)
    }
    console.log(`Estimated total ~¥${(estimate * CNY_PER_USD).toFixed(2)}; stop limit ¥${(maxUsd * CNY_PER_USD).toFixed(2)}`)

    if (!apply) {
      const sample = all.slice(0, 2).map((q) => ({ quote_id: q.id, text_zh: q.text }))
      if (sample.length) {
        console.log('\n--- user prompt preview (first 2 quotes) ---\n' + buildUserPrompt({ library, quotes: sample, ...PROMPT_SETTINGS }))
      }
      console.log(`\nDry run: no API calls, nothing written. Add --apply to run.`)
      return
    }

    const spent = { usd: 0 }
    const results = await Promise.all(
      plan.map(({ c, todo }) =>
        todo.length ? tagWithConfig(conn, { configName: c, quotes: todo, library, tagIds, concurrency, maxUsd, spent }) : null
      )
    )
    for (const r of results.filter(Boolean)) {
      console.log(
        `  ${r.runKey}: ${r.ok} ok, ${r.failed} failed, ${r.tags} tags (${r.dropped} dropped), ` +
          `${r.input}+${r.output} tokens, ~¥${(r.usd * CNY_PER_USD).toFixed(3)}`
      )
    }
    const pub = await publish(conn, all.map((q) => q.id), true)
    console.log(`Published ${pub.tags} AI tags on ${pub.quotesWithTags} of ${pub.quotes} quotes judged by every rule config.`)
  } finally {
    await conn.end()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
