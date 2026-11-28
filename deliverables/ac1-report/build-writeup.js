const fs = require('fs')
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell,
  WidthType, ShadingType, AlignmentType, LevelFormat, BorderStyle, Footer, PageNumber
} = require('docx')

const FONT = { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: 'Microsoft YaHei', cs: 'Calibri' }
const ACCENT = '1F4E79'
const PH_FILL = 'FFF4CE'

// Inline markup: **bold**, *italic*, [[placeholder]] (highlighted)
function runs(text, base = {}) {
  const out = []
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|\[\[[^\]]+\]\])/g
  let last = 0, m
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), font: FONT, ...base }))
    const t = m[0]
    if (t.startsWith('**')) out.push(new TextRun({ text: t.slice(2, -2), bold: true, font: FONT, ...base }))
    else if (t.startsWith('[[')) out.push(new TextRun({ text: '[' + t.slice(2, -2) + ']', font: FONT, highlight: 'yellow', ...base }))
    else out.push(new TextRun({ text: t.slice(1, -1), italics: true, font: FONT, ...base }))
    last = m.index + t.length
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), font: FONT, ...base }))
  return out
}
const P = (text, opts = {}) => new Paragraph({ children: runs(text, opts.run), spacing: { after: 100 }, alignment: opts.align, ...opts.para })
const H1 = t => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: t, font: FONT })] })
const H2 = t => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: t, font: FONT })] })
const B = t => new Paragraph({ numbering: { reference: 'bullets', level: 0 }, children: runs(t), spacing: { after: 40 } })
const Cap = t => new Paragraph({ children: runs(t, { size: 18, italics: true, color: '555555' }), spacing: { before: 40, after: 140 } })

const CONTENT_W = 9360 // US Letter, 1" margins
const border = { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' }
const borders = { top: border, bottom: border, left: border, right: border }
function table(rows, ratios, { ph = false } = {}) {
  const sum = ratios.reduce((a, b) => a + b, 0)
  const widths = ratios.map(r => Math.round(CONTENT_W * r / sum))
  widths[widths.length - 1] += CONTENT_W - widths.reduce((a, b) => a + b, 0)
  return new Table({
    width: { size: CONTENT_W, type: WidthType.DXA },
    columnWidths: widths,
    rows: rows.map((r, i) => new TableRow({
      tableHeader: i === 0,
      children: r.map((c, j) => new TableCell({
        width: { size: widths[j], type: WidthType.DXA },
        borders,
        shading: i === 0 ? { fill: 'DCE6F1', type: ShadingType.CLEAR, color: 'auto' } : (ph && i > 0 ? { fill: PH_FILL, type: ShadingType.CLEAR, color: 'auto' } : undefined),
        margins: { top: 40, bottom: 40, left: 90, right: 90 },
        children: [new Paragraph({ children: runs(String(c), { size: 18, bold: i === 0 }), alignment: j > 0 && /^[\d.,%]+$/.test(String(c)) ? AlignmentType.RIGHT : AlignmentType.LEFT })]
      }))
    }))
  })
}
function imgBox(label) {
  return new Table({
    width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: [CONTENT_W],
    rows: [new TableRow({ height: { value: 1300, rule: 'atLeast' }, children: [new TableCell({
      width: { size: CONTENT_W, type: WidthType.DXA },
      borders: { top: { style: BorderStyle.DASHED, size: 6, color: '999999' }, bottom: { style: BorderStyle.DASHED, size: 6, color: '999999' }, left: { style: BorderStyle.DASHED, size: 6, color: '999999' }, right: { style: BorderStyle.DASHED, size: 6, color: '999999' } },
      shading: { fill: 'F2F2F2', type: ShadingType.CLEAR, color: 'auto' },
      verticalAlign: 'center',
      children: [new Paragraph({ alignment: AlignmentType.CENTER, children: runs('[[IMAGE PLACEHOLDER: ' + label + ']]', { size: 18 }) })]
    })] })]
  })
}

const body = []
const add = (...xs) => body.push(...xs)

// ---------- Title ----------
add(
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 60 }, children: [new TextRun({ text: 'A Dictionary for Every Sentence', bold: true, size: 40, font: FONT, color: ACCENT })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 60 }, children: runs('Automatic multi-dimensional tagging for a reader’s quote library (Pigeon White Library)', { size: 24 }) }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: runs('Yuchen Xing  ·  Instructor: Dr. Vikash Singh  ·  [[course name]]  ·  November 2026', { size: 20, color: '555555' }) })
)

// ---------- 1 ----------
add(H1('1. Opening: The Evidence You Cannot Find'))
add(P('[[DRAFT OPENING — to be finalised]] Every college writing class teaches the same rule: make a claim, then support it with evidence quoted from the text. The hard part is rarely the quoting. It is the finding. You remember that a passage was *about* loneliness, or about time slipping away, but you do not remember its words, so a keyword search returns nothing.'))
add(P('I have this problem at scale. On WeChat Reading I have finished 97 books, highlighted 2,494 passages and spent 1,005 hours reading. The highlights are safe, but they are organised only by book. In March 2026 I started **PGWhite (Pigeon White Library)**, a reader-centred quote library that organises each quote through connected tags: author, book, theme, rhetorical device, descriptive technique and more. I built it alone: the Nuxt front end, the server and MySQL database, deployment on Vercel and Railway, and all of the research and development in this report. Its core interaction is *Tag / Filter → Result*: pick a few tags and see every matching quote (Figure 1).'))
add(imgBox('Figure 1 — PGWhite homepage: filter area, selected tags, tagged results'))
add(Cap('Figure 1. The PGWhite interface. Retrieval works by combining tags, so a quote without tags is effectively invisible.'))
add(P('This report reverses the writing-class assignment. Instead of going from a claim to evidence, PGWhite has to go from a piece of evidence, a quote, to the claims it could support, automatically, for thousands of quotes at once.'))

// ---------- 2 ----------
add(H1('2. Problem and Motivation'))
add(H2('2.1 The bottleneck moved from importing to tagging'))
add(P('Tag-based search only works for tagged quotes. By October 2026 only 44 Chinese quotes in the library carried any tag; the theme vocabulary had 13 entries, most used once or twice; and one device tag, 隐喻 (metaphor), was attached to 22 of 40 audited quotes. Version 1.2 then made importing a whole WeChat Reading library a one-click operation. The library could now grow by thousands of quotes in a minute. The tags could not. At an assumed 30 seconds per quote, hand-tagging a 10,000-quote import would take about 83 hours.'))
add(H2('2.2 The constraint that shapes everything: nobody will check'))
add(P('PGWhite’s product principle is *“Import everything. Organise progressively.”* A reader who imports 10,000 quotes will not review 10,000 sets of tags, so whatever the system produces is, in practice, final. That makes the **obvious-error rate** the primary metric, ahead of coverage. The secondary requirements are three dimensions per quote (theme, rhetorical device, descriptive technique), tags that are short reusable concepts rather than mini-essays, permission to leave a dimension empty, and a cost of at most tens of RMB and minutes, not hours, per 10,000 quotes.'))
add(H2('2.3 Competitor landscape'))
add(table([
  ['Product', 'How quotes are organised', 'Gap for a personal reader library'],
  ['WeChat Reading', 'Highlights captured at scale, grouped by book', 'No thematic organisation; third-party export tools (Markdown, Obsidian sync) fill the gap'],
  ['Goodreads quotes', 'Community-added quotes with free-form user tags', 'One flat dimension; popular tags are huge (Love ≈ 102k) and the long tail is noisy, including spam tags'],
  ['Wikiquote', 'Curated category tree (Themes ≈ 500 pages)', 'Rigid and reliable, but public and maintained by hand; not personal'],
  ['WantQuotes', 'Describe an idea, get matching famous quotes', 'Flexible search over a public corpus; no personal library'],
], [1.3, 2.6, 3.6]))
add(Cap('Table 1. Existing tools offer either search flexibility or rigid structure, and none tags a personal library automatically.'))
add(P('PGWhite aims for both: **automatic, multi-dimensional annotation over a closed, curated vocabulary**. The model may only choose from the tag library, so the result is a structured personal library that can also feed a community library, with wiki-like rigour but without wiki labour, and, by construction, without long-tail or spam tags.'))
add(P('**Research question.** Can an LLM pipeline tag 10,000 Chinese literary quotes on three dimensions, cheaply and quickly, with an error rate that readers accept?'))

// ---------- 3 ----------
add(H1('3. Framing: Quotes as Signals, Tags as a Dictionary'))
add(P('In my project proposal I framed tagging as a Fourier transform: represent any signal with a fixed set of basis functions. After studying dictionary learning, I think an **overcomplete dictionary with sparse codes** is the better fit, and I use that lens for the rest of the report (Table 2).'))
add(table([
  ['Signal-processing concept', 'PGWhite counterpart'],
  ['Signal', 'One quote'],
  ['Fourier basis: fixed, complete, orthogonal', 'Not available: meanings overlap, so there is no orthogonal basis of themes'],
  ['Overcomplete dictionary of atoms', 'Tag library: 185 themes + 15 rhetorical devices + 8 techniques = 208 atoms; 孤独 (loneliness) and 寂静 (silence) are correlated atoms'],
  ['Sparse code', '0–3 tags per dimension, with zero allowed'],
  ['Inner product / matched filter', 'Embedding cosine similarity between quote and tag (Section 5)'],
  ['Support pre-screening', 'Retrieving Top-20 candidate tags before selection'],
  ['Sparse coding with explaining-away (e.g. matching pursuit)', 'An LLM choosing jointly from the whole library (Section 6)'],
  ['Localisation (where in the signal, as in STFT/wavelets)', 'A verbatim evidence span for every tag'],
  ['Dictionary-update step (as in K-SVD)', 'Revising the library between rounds'],
  ['Residual', 'What the tags cannot express: scene, character, missing context'],
], [3.2, 5]))
add(Cap('Table 2. The analogy used throughout. It is a way of organising design decisions, not a claim that meaning is linear.'))
add(P('Two consequences follow. First, with correlated atoms, the atoms with the largest inner products are not the best sparse representation: 孤独 and 寂静 both score high, and a greedy projection takes both. A good coder must choose jointly. Second, the R&D process itself is dictionary learning: alternate a coding step (run the models) with a dictionary-update step (edit the library), and measure reconstruction error perceptually, by human judgement.'))

// ---------- 4 ----------
add(H1('4. Data'))
add(table([
  ['Set', 'Size', 'Role'],
  ['Legacy library', '1,169 quotes', 'My WeChat Reading highlights; source of every benchmark below'],
  ['Tag library ac1.1', '208 atoms', '185 themes, 15 rhetorical devices, 8 descriptive techniques'],
  ['dev58', '58 quotes', 'Development set: prompts and library were tuned on it'],
  ['holdout60', '60 quotes', 'Sealed validation set: used only for the final ranking, never for tuning'],
  ['scale-1000', '1,000 quotes', 'Cost, speed and format stability only; no quality judgement'],
  ['Questionnaire set', '20 quotes, 95 tags', 'Stratified sample of holdout60 for reader validation'],
], [1.6, 1.4, 5]))
add(Cap('Table 3. Data sets.'))
add(P('Quality was judged by **blind review**: I saw each quote with the pooled tags of all configurations, without knowing which model proposed which tag. On dev58 each tag was judged fits / does not fit. On holdout60 I used three tiers that match the no-review setting: *fits*, *acceptable* (I would not delete it from my own library) and *obviously wrong*. Every tag had to come with a verbatim evidence span from the quote; tags whose evidence was not found in the text were dropped automatically.'))

// ---------- 5 ----------
add(H1('5. Early Rounds: Projection and Pre-screening (October 2026)'))
add(P('The first experiments used local models on 58 quotes, theme dimension only, and measured Success@3: whether at least one of the top three suggestions matched my reference tags.'))
add(table([
  ['Route', 'DSP reading', 'Success@3', 'Recall@5'],
  ['Direct embedding retrieval', 'Projection onto every atom', '74.5%', '58.0%'],
  ['Generate concepts, then map to library', 'Re-describe, then project', '83.6%', '66.1%'],
  ['Retrieve Top-20, then rerank', 'Pre-screen support, then select', '85.5%', '70.5%'],
], [3, 3, 1.2, 1.2]))
add(Cap('Table 4. Local route comparison (n = 55 quotes with reference themes).'))
add(P('Two problems appeared. No route could output a zero code: all three quotes that should have had no theme still received three. Then, in EL1, five LLMs selected 0–3 themes from the embedding Top-20 for a 10-quote pilot. Micro-F1 was 0.47–0.50 for every model, and four of the misses were the same for all five: the correct theme was never in the Top-20. When the support is screened, no selector can recover an atom outside it. A follow-up human preference study (EL2) compared four sources; its results are outside the scope of this report.'))
add(P('**Lesson:** screening is the bottleneck, and correlated atoms defeat greedy projection. Give the coder the whole dictionary.'))

// ---------- 6 ----------
add(H1('6. AC1: An Internal Competition'))
add(H2('6.1 Hypotheses'))
add(B('**H1.** Giving the model the whole library is at least as accurate as Top-20 candidates, and cheaper, because a fixed prompt prefix can be cached.'))
add(B('**H2.** Coding all three dimensions in one joint call beats three separate calls, because a model asked about one dimension alone forces atoms onto quotes that have none.'))
add(B('**H3.** Light reasoning helps the hardest dimension, descriptive technique.'))
add(B('**H4.** The best configuration costs under ¥10 per 10,000 quotes and runs at that scale without failures.'))
add(H2('6.2 Method'))
add(P('Each round fixed a set of configurations (model, reasoning level, candidate scope, batch size, joint or separate calls), ran them on the same quotes, and sent the pooled tags to blind review. Models: GPT-6 Luna (OpenAI, strict JSON schema) and DeepSeek Flash (JSON mode, thinking off). The final setup sends the whole library, 20 quotes per request, all three dimensions at once, with evidence required. Proportions are reported with Wilson 95% confidence intervals; with 30–200 tags per cell, the uncertainty is roughly ±7 to ±15 percentage points.'))
add(H2('6.3 Results'))
add(P('**Round 1 (H1, theme only, dev58).** Six configurations scored 61–68% acceptance, within error of each other. Cost decided the winner: whole library, 20 per batch, cost ¥2.1–2.8 per 10,000 quotes, against ¥11.2–12.6 for Top-20 candidates, because every Top-20 prompt is different and gets no cache hits. The first tag was right about 80% of the time and the third only 41–63%, the diminishing return of each extra atom. Requiring evidence did not raise acceptance; it mainly made the model propose fewer tags. **H1 supported.**'))
add(table([
  ['Configuration (Luna)', 'Theme', 'Rhetoric', 'Technique', '¥ / 10k'],
  ['Separate calls, no reasoning', '61.9%', '48.1%', '41.1%', '7.42'],
  ['Joint call, no reasoning', '68.0%', '49.3%', '62.8%', '5.34'],
  ['Joint call, low reasoning', '65.1%', '54.2%', '79.2%', '5.92'],
  ['Joint call, medium reasoning', '73.2%', '50.0%', '76.0%', '10.66'],
], [3.4, 1.2, 1.2, 1.2, 1.2]))
add(Cap('Table 5. Round 2 acceptance on dev58 (two-tier judgement).'))
add(P('**Round 2 (H2, H3).** The joint call raised technique acceptance from 41% to 63%. Asked about technique alone, the model tagged 细节描写 (detail description) 28 times and 心理描写 (psychological description) 27 times in 58 quotes, and 白描 (plain sketch) was wrong all 8 times it appeared, so it was removed from the library: a dictionary-update step. The joint call also left technique empty where it should be empty in 26 of 29 cases, against 7 of 29 for separate calls. Low reasoning lifted technique to 79%; medium reasoning helped themes but doubled cost and tripled latency. A tightened prompt (v2) fixed formatting (duplicate tags 10 → 1) but not accuracy. **H2 and H3 supported.**'))
add(table([
  ['Configuration', 'Tags', 'Fits', 'Acceptable', 'Obviously wrong', '¥ / 10k', 'Sec / request'],
  ['DeepSeek Flash, no reasoning', '164', '86.0%', '7.9%', '6.1%', '6.60', '4.9'],
  ['Luna, medium reasoning', '166', '84.3%', '7.2%', '8.4%', '10.07', '47.3'],
  ['Luna, low reasoning', '184', '79.9%', '12.0%', '8.2%', '4.84', '15.3'],
  ['Luna, no reasoning', '193', '77.2%', '11.9%', '10.9%', '3.96', '10.7'],
], [3, 0.8, 0.9, 1.1, 1.3, 0.9, 1.1]))
add(Cap('Table 6. Round 3: final ranking on the sealed holdout60 (three-tier judgement, all three dimensions).'))
add(P('**Round 3 (holdout60).** On quotes never used for tuning, the best three configurations produced 6–8% obviously wrong tags, with confidence intervals that overlap (Flash 6.1%, 95% CI 3.3–10.9%). Luna without reasoning was eliminated. The most frequent error was 动作描写 (action description) applied to quotes that merely *mention* an action.'))
add(table([
  ['Scale test, 1,000 quotes', 'DeepSeek Flash', 'Luna, low reasoning'],
  ['Valid outputs', '1,000 / 1,000', '1,000 / 1,000'],
  ['Extrapolated cost per 10k', '¥6.99', '¥4.48'],
  ['Extrapolated time per 10k (8 parallel requests)', '~6 min', '~22 min'],
  ['Tags dropped by local verification', '1.8% (after label mapping)', '2.4%'],
], [3.6, 2.2, 2.2]))
add(Cap('Table 7. Scale test (cost, speed and stability only).'))
add(P('**Scale (H4).** Both finalists processed all 1,000 quotes with no rate limiting. Projected to 10,000 quotes, the cost is ¥4.5–7 and the time 6–22 minutes, against roughly 83 hours by hand. The entire research programme cost about ¥1.75 in API fees. **H4 supported.**'))

// ---------- 7 ----------
add(H1('7. Reader Validation: Does Anyone Besides Me Agree?'))
add(P('Blind review by one person, the system’s designer, is a weak judge. I therefore built an anonymous, mobile-first questionnaire on the live site. Each reader sees 10 of the 20 questionnaire quotes, on two pages of five, each with the pooled tags of the three finalists (source hidden), and ticks every tag that fits, or “none fit”. Readers are randomly assigned to a control group or a disclosure group, whose second page states that it contains AI-generated tags.'))
add(B('**H5.** Readers accept the AI tags at a rate close to my blind review, and reject the tags I judged wrong.'))
add(B('**H6.** Disclosing AI origin does not lower acceptance.'))
add(B('**H7.** Tags proposed by more of the three models are accepted more often (agreement as a confidence signal).'))
add(table([
  ['Measure', 'Result'],
  ['Valid responses (control / disclosure)', '[[n]] ([[n]] / [[n]])'],
  ['Overall acceptance of AI tags', '[[x%, 95% CI]]'],
  ['Acceptance by configuration (Flash / Luna low / Luna medium)', '[[x% / x% / x%]]'],
  ['Acceptance by number of agreeing models (1 / 2 / 3)', '[[x% / x% / x%]]'],
  ['Acceptance of tags I judged fits / acceptable / obviously wrong', '[[x% / x% / x%]]'],
  ['Page 2 acceptance, control vs disclosure', '[[x% vs x%]]'],
], [5, 3], { ph: true }))
add(Cap('Table 8. Questionnaire results (data collection ongoing; placeholders).'))

// ---------- 8 ----------
add(H1('8. Interpretation'))
add(H2('8.1 What made it work'))
add(P('Three decisions account for most of the improvement, and each maps onto the dictionary view. **Removing the screening step** let the coder reach every atom, and it was also four to five times cheaper. **Coding all dimensions jointly** let the model explain a quote once and leave irrelevant dimensions empty, the zero coefficients the early routes could not produce. **Requiring localised evidence** turned every tag into something checkable by a string match, a cheap guard that silently removes fabricated tags. Finally, the library itself improved between rounds (one atom removed, four definitions tightened), which is the dictionary-update half of the loop.'))
add(H2('8.2 Where it still fails'))
add(P('Errors concentrate in descriptive technique (动作描写 is the most-wrong atom), in single sentences that lack context, and in atoms whose definitions are too loose: 欲望 (desire) applied to any “want”, 未来 (future) applied to anything that will happen, 亲情 (family love) applied whenever a relative is mentioned. In the dictionary view these are badly specified atoms and missing atoms (no “charm” theme, no scene or character dimension) that leave a residual.'))
add(H2('8.3 Deployment decision'))
add(P('[[Placeholder: single model vs multi-model vote. Pending a compliance review of sending Chinese users’ reading data to overseas model APIs; not yet tested in production.]]'))
add(H2('8.4 Limitations'))
add(P('Judgements before the questionnaire come from one reviewer who also designed the library. Samples are small (58 + 60 quotes), so the three finalists cannot be ranked against each other. The library was edited alongside dev58, which is why dev58 numbers are optimistic and only holdout60 is used for ranking. The questionnaire measures precision only: readers see the tags the models proposed, not the ones they missed. Scale figures beyond 1,000 quotes are extrapolated.'))
add(H2('8.5 Next steps'))
add(P('Add scene and character as new sub-dictionaries; revise the loose atoms and re-validate on a fresh holdout set; enforce a length limit on evidence spans; and close the loop with the questionnaire results. In the writing-class terms of the opening, the system already cites its evidence. What remains is to make sure its claims are the ones a reader would make.'))

// ---------- References ----------
add(H1('References'))
const refs = [
  'Aharon, M., Elad, M., & Bruckstein, A. (2006). K-SVD: An algorithm for designing overcomplete dictionaries for sparse representation. *IEEE Transactions on Signal Processing*, 54(11), 4311–4322.',
  'Mallat, S., & Zhang, Z. (1993). Matching pursuits with time-frequency dictionaries. *IEEE Transactions on Signal Processing*, 41(12), 3397–3415.',
  'Olshausen, B. A., & Field, D. J. (1996). Emergence of simple-cell receptive field properties by learning a sparse code for natural images. *Nature*, 381, 607–609.',
  'Wilson, E. B. (1927). Probable inference, the law of succession, and statistical inference. *Journal of the American Statistical Association*, 22(158), 209–212.',
  'Goodreads quotes, https://www.goodreads.com/quotes · Wikiquote Themes, https://en.wikiquote.org/wiki/Themes · WeChat Reading, https://weread.qq.com/ · WantQuotes, https://wantquotes.net/',
]
refs.forEach(r => add(new Paragraph({ children: runs(r, { size: 18 }), spacing: { after: 60 }, indent: { left: 360, hanging: 360 } })))

const doc = new Document({
  styles: {
    default: { document: { run: { font: FONT, size: 22 }, paragraph: { spacing: { line: 264 } } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 28, bold: true, color: ACCENT }, paragraph: { spacing: { before: 240, after: 100 }, keepNext: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 23, bold: true, color: '333333' }, paragraph: { spacing: { before: 160, after: 60 }, keepNext: true, outlineLevel: 1 } },
    ]
  },
  numbering: { config: [{ reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] }] },
  sections: [{
    properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 18, color: '777777' })] })] }) },
    children: body
  }]
})
const out = process.argv[2]
Packer.toBuffer(doc).then(b => { fs.writeFileSync(out, b); console.log('wrote', out) })
