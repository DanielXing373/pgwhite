// Author flag lookup (nationality, not birthplace). Pure: no database access.
// Used by the WeRead import (new authors) and scripts/apply-display-emoji.mjs.
// Data: database/display-emoji/author-flags.json

/** Flag kept when the nationality is unknown. */
export const DEFAULT_AUTHOR_EMOJI = '📖'

const PREFIX_RE = /^\s*[\[［【(（]\s*([^\]］】)）]+?)\s*[\]］】)）]\s*/

/**
 * Stored/display name for an author: drop the leading nationality bracket ("[英]"),
 * "著" and everything after it, and translator credits ("贺金译"). The flag shows
 * nationality instead. "[美]罗杰·霍克　著 白学军 等译" → "罗杰·霍克".
 * @param {string} raw
 * @returns {string}
 */
export function cleanAuthorName(raw) {
  const s = String(raw ?? '').trim()
  return normalizeAuthorName(s).name || s
}

/**
 * Clean name, then map known variants of one person to a single name
 * (table.aliases in database/display-emoji/author-flags.json).
 * @param {string} raw
 * @param {{ aliases?: Record<string,string> }} [table]
 * @returns {string}
 */
export function canonicalAuthorName(raw, table) {
  const clean = cleanAuthorName(raw)
  const alias = table?.aliases?.[clean]
  return typeof alias === 'string' && alias ? alias : clean
}

/**
 * Strip a WeRead author string down to the author's name:
 * "[美]罗杰·霍克　著 白学军 等译" → "罗杰·霍克", "玛丽·罗琦 贺金译" → "玛丽·罗琦".
 * @param {string} raw
 * @returns {{ name: string, prefix: string | null }}
 */
export function normalizeAuthorName(raw) {
  let s = String(raw ?? '').trim()
  let prefix = null
  const m = s.match(PREFIX_RE)
  if (m) {
    prefix = m[1].trim()
    s = s.slice(m[0].length)
  }
  // "X 著 …" / "X著\n…": the author comes before 著
  const zhu = s.indexOf('著')
  if (zhu > 0) s = s.slice(0, zhu)
  // drop translator / illustrator tokens such as "贺金译" / "等译" / "基斯·汤普森绘"
  s = s
    .split(/\s+/)
    .filter(tok => tok && !/[译绘]$/.test(tok))
    .join(' ')
    .trim()
  return { name: s, prefix }
}

/**
 * @param {string} raw  author name as stored (zh)
 * @param {{ byName: Record<string,string>, byPrefix: Record<string,string> }} table
 * @returns {string | null} flag emoji, or null when unknown
 */
export function authorFlagFor(raw, table) {
  const { name, prefix } = normalizeAuthorName(raw)
  const byName = table?.byName || {}
  const byPrefix = table?.byPrefix || {}
  if (byName[name]) return byName[name]
  const trimmed = String(raw ?? '').trim()
  if (byName[trimmed]) return byName[trimmed]
  if (prefix && byPrefix[prefix]) return byPrefix[prefix]
  return null
}
