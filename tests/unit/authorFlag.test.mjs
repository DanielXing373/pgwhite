import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalizeAuthorName, authorFlagFor, cleanAuthorName, canonicalAuthorName } from '../../shared/authorFlag.mjs'

const table = JSON.parse(readFileSync(new URL('../../database/display-emoji/author-flags.json', import.meta.url), 'utf8'))

describe('normalizeAuthorName', () => {
  it('strips nationality prefix, 著 and translator parts', () => {
    assert.deepEqual(normalizeAuthorName('[美]罗杰·霍克　著 白学军 等译'), { name: '罗杰·霍克', prefix: '美' })
    assert.deepEqual(normalizeAuthorName('[俄]陀思妥耶夫斯基著\n王语之 译'), { name: '陀思妥耶夫斯基', prefix: '俄' })
    assert.equal(normalizeAuthorName('玛丽·罗琦 贺金译').name, '玛丽·罗琦')
    assert.deepEqual(normalizeAuthorName('[俄罗斯] 达尼伊尔·格拉宁'), { name: '达尼伊尔·格拉宁', prefix: '俄罗斯' })
    assert.deepEqual(normalizeAuthorName('余华'), { name: '余华', prefix: null })
  })
})

describe('authorFlagFor', () => {
  it('uses nationality from the table before the prefix', () => {
    // 黑塞 is listed as [德] on WeRead but held Swiss nationality
    assert.equal(authorFlagFor('[德]赫尔曼·黑塞', table), '🇨🇭')
    assert.equal(authorFlagFor('余华', table), '🇨🇳')
  })
  it('falls back to the prefix for authors not in the table', () => {
    assert.equal(authorFlagFor('[法]某位新作者', table), '🇫🇷')
    assert.equal(authorFlagFor('（日）某位新作者', table), '🇯🇵')
  })
  it('returns null when nothing is known', () => {
    assert.equal(authorFlagFor('某位新作者', table), null)
  })
})

describe('cleanAuthorName', () => {
  it('drops nationality bracket, 著 and translator credits', () => {
    assert.equal(cleanAuthorName('[英]石黑一雄'), '石黑一雄')
    assert.equal(cleanAuthorName('[俄罗斯] 达尼伊尔·格拉宁'), '达尼伊尔·格拉宁')
    assert.equal(cleanAuthorName('（日）太宰治'), '太宰治')
    assert.equal(cleanAuthorName('[俄]陀思妥耶夫斯基著\n王语之 译'), '陀思妥耶夫斯基')
    assert.equal(cleanAuthorName('[美]罗杰·霍克　著 白学军 等译'), '罗杰·霍克')
    assert.equal(cleanAuthorName('玛丽·罗琦 贺金译'), '玛丽·罗琦')
    assert.equal(cleanAuthorName('悄月白 筱宁 红袖添乱 张守广等'), '悄月白 筱宁 红袖添乱 张守广等')
    assert.equal(cleanAuthorName('斯科特·维斯特菲尔德著 基斯·汤普森绘'), '斯科特·维斯特菲尔德')
    assert.equal(cleanAuthorName('某作者 某画家绘'), '某作者')
    assert.equal(cleanAuthorName('余华'), '余华')
  })
})

describe('canonicalAuthorName', () => {
  it('maps known variants of one person to one name', () => {
    assert.equal(canonicalAuthorName('[波]显克维奇', table), '亨利克·显克维奇')
    assert.equal(canonicalAuthorName('亨利克·显克维奇', table), '亨利克·显克维奇')
    assert.equal(canonicalAuthorName('[英]石黑一雄', table), '石黑一雄')
  })
})
