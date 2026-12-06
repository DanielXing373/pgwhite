// Builds the AC1 questionnaire report from the live export (all valid study sessions pooled).
// Usage: AC1_TOKEN=... node questionnaire/ac1-report.mjs [out.md]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OWN_PREFIX = 'bb0fbe07' // Daniel's own session, excluded
const SET = JSON.parse(fs.readFileSync(path.join(HERE, 'ac1-hs-questions.internal.v1.json'), 'utf8'))
const JUDG = JSON.parse(fs.readFileSync(path.join(HERE, '../packs/judgments-holdout60-993b2d90c9c5.json'), 'utf8')).judgments
const out = process.argv[2] ?? path.join(HERE, 'ac1-questionnaire-report.md')

const res = await fetch('https://www.pgwhitelib.com/api/ac1test/export?format=json', {
  headers: { 'x-ac1-hs-export-token': process.env.AC1_TOKEN }
})
if (!res.ok) throw new Error('export HTTP ' + res.status)
const body = await res.json()
const all = Array.isArray(body) ? body : (body.rows ?? body.data)
const rows = all.filter(x => x.study_mode === 'study' && !x.session_public_id.startsWith(OWN_PREFIX))
const sessions = [...new Set(rows.map(x => x.session_public_id))]

const SRC = [
  ['DeepSeek Flash', 'from_deepseek_flash'],
  ['GPT-6 Luna low', 'from_gpt_6_luna_low'],
  ['GPT-6 Luna medium', 'from_gpt_6_luna_medium']
]
const DIMS = [['theme', '主题'], ['rhetoric', '修辞'], ['technique', '描写手法']]
const nModels = x => x.from_deepseek_flash + x.from_gpt_6_luna_low + x.from_gpt_6_luna_medium
const judgment = x => {
  const q = JUDG[x.quote_id]
  if (!q) return 'none'
  const k = Object.keys(q).find(k => k === x.tag_id)
  return k ? q[k] : 'unjudged'
}

// Cluster bootstrap over participants: resample sessions with replacement.
const bySession = new Map(sessions.map(s => [s, []]))
for (const x of rows) bySession.get(x.session_public_id).push(x)
let seed = 20261201
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const B = 2000
const boots = Array.from({ length: B }, () => Array.from({ length: sessions.length }, () => sessions[Math.floor(rand() * sessions.length)]))
function stat(filter) {
  const pick = rs => { let k = 0, n = 0; for (const x of rs) if (filter(x)) { n++; k += x.ticked } return [k, n] }
  const [k, n] = pick(rows)
  const reps = boots.map(b => { let kk = 0, nn = 0; for (const s of b) { const [a, c] = pick(bySession.get(s)); kk += a; nn += c } return nn ? kk / nn : NaN })
    .filter(v => !Number.isNaN(v)).sort((a, b) => a - b)
  return { k, n, p: n ? k / n : NaN, lo: reps[Math.floor(0.025 * reps.length)], hi: reps[Math.floor(0.975 * reps.length) - 1] }
}
const fmt = s => s.n ? `**${(100 * s.p).toFixed(1)}%** | ${(100 * s.lo).toFixed(0)}–${(100 * s.hi).toFixed(0)}% | ${s.k}/${s.n}` : '— | — | 0'
const pctOnly = s => `${(100 * s.p).toFixed(1)}%`

// Answers (one per session × excerpt)
const answers = new Map()
for (const x of rows) answers.set(x.session_public_id + '|' + x.position, x)
const A = [...answers.values()]
const perPerson = sessions.map(s => { const rs = bySession.get(s); return rs.reduce((a, x) => a + x.ticked, 0) / rs.length }).sort((a, b) => a - b)
const q = p => perPerson[Math.min(perPerson.length - 1, Math.floor(p * perPerson.length))]
const minutes = sessions.map(s => { const x = bySession.get(s)[0]; return (Date.parse(x.submitted_at) - Date.parse(x.created_at)) / 60000 }).sort((a, b) => a - b)
const groups = sessions.reduce((m, s) => (m[bySession.get(s)[0].experimental_group] = (m[bySession.get(s)[0].experimental_group] ?? 0) + 1, m), {})
const flagged = sessions.filter(s => bySession.get(s)[0].quality_flags).length
const perQuote = Object.values(rows.reduce((m, x) => ((m[x.quote_id] ??= new Set()).add(x.session_public_id), m), {})).map(s => s.size)
const dates = rows.map(x => x.submitted_at).sort()
const bj = iso => new Date(Date.parse(iso) + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ')

const L = []
const p = s => L.push(s)
p('# AC1 标签评估问卷：结果报告')
p('')
p(`生成时间：${bj(new Date().toISOString())}（北京时间）。数据来自线上问卷 /ac1test 的导出，所有有效答卷合并计算，不分批次。`)
p('')
p('## 1. 样本')
p('')
p('| 项目 | 数值 |')
p('|---|---|')
p(`| 有效答卷 | **${sessions.length} 份**（已剔除测试答卷和研究者本人的 1 份；保留 ${flagged} 份“快速完成”标记的答卷） |`)
p(`| 分组 | 对照组 ${groups.control ?? 0}，提示组 ${groups.disclosure ?? 0} |`)
p(`| 提交时间 | ${bj(dates[0])} 至 ${bj(dates.at(-1))}（北京时间） |`)
p(`| 摘抄 | 20 段，每人随机 10 段；每段被答 ${Math.min(...perQuote)}–${Math.max(...perQuote)} 次 |`)
p(`| 标签 | 95 个（主题 64、修辞 15、描写手法 16），每个标签平均被看到 ${(rows.length / 95).toFixed(1)} 次 |`)
p(`| 作答总量 | ${A.length} 次摘抄作答，${rows.length} 次“标签被看到” |`)
p(`| 作答时长 | 中位数 ${minutes[minutes.length >> 1].toFixed(1)} 分钟（${minutes[0].toFixed(1)}–${minutes.at(-1).toFixed(1)}） |`)
p('')
p('## 2. 指标说明')
p('')
p('- **认可率** = 某个标签被展示后，读者勾选它为“合适”的比例。分母是“标签被看到”的次数。')
p('- 读者看到的是三个模型配置合并去重后的标签，不知道来源。一个标签若由多个配置给出，在每个配置的统计里各算一次。')
p('- **95% 区间**用“按人重抽样”（cluster bootstrap，2000 次）计算：同一个人的多次勾选不独立，按人重抽样能反映人与人之间标准的差异，比逐条计算的区间更宽、更诚实。')
p('- 本问卷只衡量**准确率**（给出的标签对不对），不衡量覆盖率（漏掉了什么），因为读者只能看到 AI 给出的标签。')
p('')
p('## 3. 各模型配置的认可率')
p('')
p('| 配置 | 认可率 | 95% 区间 | 勾选/展示 |')
p('|---|---|---|---|')
for (const [name, col] of SRC) p(`| ${name} | ${fmt(stat(x => x[col] === 1))} |`)
p(`| 全部标签（合并去重后） | ${fmt(stat(() => true))} |`)
p('')
p('### 按维度')
p('')
p('| 配置 | ' + DIMS.map(d => d[1]).join(' | ') + ' |')
p('|---|---|---|---|')
for (const [name, col] of SRC) p(`| ${name} | ` + DIMS.map(([d]) => { const s = stat(x => x.dimension === d && x[col] === 1); return `${pctOnly(s)}（${(100 * s.lo).toFixed(0)}–${(100 * s.hi).toFixed(0)}）` }).join(' | ') + ' |')
p('| 全部标签 | ' + DIMS.map(([d]) => { const s = stat(x => x.dimension === d); return `${pctOnly(s)}（${(100 * s.lo).toFixed(0)}–${(100 * s.hi).toFixed(0)}）` }).join(' | ') + ' |')
p('')
p('## 4. 模型间一致程度')
p('')
p('| 给出该标签的配置数 | 认可率 | 95% 区间 | 勾选/展示 |')
p('|---|---|---|---|')
for (const k of [3, 2, 1]) p(`| ${k} 个 | ${fmt(stat(x => nModels(x) === k))} |`)
p('')
p('只有一个配置给出的标签：')
p('')
p('| 配置 | 认可率 | 95% 区间 | 勾选/展示 |')
p('|---|---|---|---|')
for (const [name, col] of SRC) p(`| ${name} 独有 | ${fmt(stat(x => x[col] === 1 && nModels(x) === 1))} |`)
p('')
p('## 5. 与研究者盲审的一致性')
p('')
p('这 20 段摘抄来自 holdout60，此前研究者做过三档盲审（合适 / 未判，即可接受 / 明显错误）。')
p('')
p('| 盲审判断 | 读者认可率 | 95% 区间 | 勾选/展示 |')
p('|---|---|---|---|')
for (const [v, zh] of [['accept', '合适'], ['unjudged', '未判（可接受）'], ['reject', '明显错误']]) p(`| ${zh} | ${fmt(stat(x => judgment(x) === v))} |`)
p('')
p('## 6. AI 来源提示的影响')
p('')
p('提示组在第 2 页看到“请注意，本页包含 AI 生成的标签。”；第 1 页两组完全相同，可作基线。')
p('')
p('| 页 | 对照组 | 提示组 |')
p('|---|---|---|')
for (const sec of [1, 2]) {
  const c = stat(x => x.section === sec && x.experimental_group === 'control')
  const d = stat(x => x.section === sec && x.experimental_group === 'disclosure')
  p(`| 第 ${sec} 页${sec === 2 ? '（提示组有提示）' : '（无提示）'} | ${pctOnly(c)}（${(100 * c.lo).toFixed(0)}–${(100 * c.hi).toFixed(0)}） | ${pctOnly(d)}（${(100 * d.lo).toFixed(0)}–${(100 * d.hi).toFixed(0)}） |`)
}
p('')
p('## 7. 读者之间的差异')
p('')
p(`每位读者自己的认可率：中位数 ${(100 * q(0.5)).toFixed(0)}%，四分位 ${(100 * q(0.25)).toFixed(0)}%–${(100 * q(0.75)).toFixed(0)}%，范围 ${(100 * perPerson[0]).toFixed(0)}%–${(100 * perPerson.at(-1)).toFixed(0)}%。`)
const noneN = A.filter(x => x.none_selected === 1).length
p(`“都不合适”被选 ${noneN} 次，占 ${A.length} 次摘抄作答的 ${(100 * noneN / A.length).toFixed(1)}%。`)
p('')
p('## 8. 每个标签的认可率（附录）')
p('')
p('按认可率从低到高排列。来源：F = DeepSeek Flash，L = Luna low，M = Luna medium。')
p('')
const quoteInfo = new Map(SET.quotes.map(q => [q.quote_id, q]))
const T = new Map()
for (const x of rows) {
  const k = x.quote_id + '|' + x.tag_id
  if (!T.has(k)) T.set(k, { x, k: 0, n: 0 })
  const t = T.get(k); t.n++; t.k += x.ticked
}
const dimZh = Object.fromEntries(DIMS)
const judgZh = { accept: '合适', unjudged: '未判', reject: '明显错误', none: '—' }
p('| 摘抄 | 书名 | 标签 | 维度 | 来源 | 盲审 | 认可率 | 勾选/展示 |')
p('|---|---|---|---|---|---|---|---|')
for (const t of [...T.values()].sort((a, b) => a.k / a.n - b.k / b.n || a.x.quote_id.localeCompare(b.x.quote_id))) {
  const x = t.x
  const src = [x.from_deepseek_flash ? 'F' : '', x.from_gpt_6_luna_low ? 'L' : '', x.from_gpt_6_luna_medium ? 'M' : ''].join('')
  const book = quoteInfo.get(x.quote_id)?.attribution?.book_title_zh ?? ''
  p(`| ${x.quote_id} | ${book} | ${x.tag_label_zh} | ${dimZh[x.dimension]} | ${src} | ${judgZh[judgment(x)]} | ${(100 * t.k / t.n).toFixed(0)}% | ${t.k}/${t.n} |`)
}
p('')
fs.writeFileSync(out, L.join('\n'), 'utf8')
console.log('wrote', out, '| sessions', sessions.length, '| rows', rows.length)
