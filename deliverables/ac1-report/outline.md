# Outline v1 — working title: "A Dictionary for Every Sentence: Auto-Tagging a Reader's Quote Library"

Course: Digital Signal Processing (individual interest project, no fixed rubric).
Deliverables: Word write-up < 8 pages (English) → Google Slides, 10 minutes (~12 slides).
Markers: [CONFIRM] needs Daniel · [PH] placeholder · [IMG] image to add later.

| § | Section | Write-up | Slides | Time |
|---|---|---|---|---|
| 1 | Opening: the writing-class notebook + persona | 0.6 p | 1–2 | 1:10 |
| 2 | Problem, motivation, competitor landscape | 1.0 p | 3 | 1:00 |
| 3 | Framing: quotes as signals, tags as an overcomplete dictionary | 0.7 p | 4 | 1:10 |
| 4 | Data | 0.4 p | 5 | 0:30 |
| 5 | Early rounds: projection and pre-screened support | 0.8 p | 6 | 1:00 |
| 6 | AC1 competition: H1–H4, method, results | 2.0 p | 7–9 | 2:40 |
| 7 | Reader validation (/ac1test): H5–H7 | 0.8 p | 10 | 1:00 |
| 8 | Interpretation, limits, next steps | 0.9 p | 11–12 | 1:30 |
| | References | 0.3 p | — | — |

## 1 Opening
- Hook (shared experience): the US college writing class — read a text, pick evidence, support a claim. [CONFIRM — Daniel still choosing; candidate versions:]
  - A "The line you can't find": you know you highlighted the perfect evidence weeks ago; you remember what it was *about*, not its words, so keyword search fails.
  - B "Reverse the assignment": writing class goes claim → evidence. PGWhite must go evidence → claims: given a quote, what is it about? Bookend: we even make the model cite verbatim evidence, the first rule of writing class.
  - C "Highlights are write-only": every reader highlights; almost nobody ever finds those highlights again.
- Persona (Daniel): 97 books, 2,494 highlighted quotes, 1,005 hours of reading on WeChat Reading. Same problem, digital scale.
- PGWhite: started March 2026, built solo — front end, back end, database, deployment, all R&D. Goal: a reader-centred library for a community of readers, built mainly from personal reading data; high search flexibility + wiki-like rigid structure. [IMG poster / site screenshot]
- Turn: v1.2 made import one click. Tags remained hand-made: only 44 Chinese quotes tagged, 13 themes, 隐喻 on 22 of 40. A reader importing 10,000 quotes at ~30 s each faces ~83 hours.

## 2 Problem, motivation, competitors
- Product principle: "Import everything. Organize progressively."
- Hard constraint: users will not review tags → output is final → minimise obvious errors.
- Requirements: three dimensions (theme 185 / rhetoric 15 / technique 8), atomic reusable tags, empty allowed, ≤ tens of RMB and minutes per 10k.
- Competitor landscape (write-up table; one slide with the poster's perceptual map):
  - WeChat Reading — captures highlights at scale; notes organised by book; theme-level organisation left to third-party export tools (Markdown/Obsidian sync).
  - Goodreads quotes — community-added quotes with free-form user tags; one flat dimension, popular tags huge (Love ≈ 102k), long tail noisy (spam tags exist).
  - Wikiquote — curated category tree (Themes category ≈ 500 pages); rigid and reliable, but public and slow, not personal.
  - WantQuotes — describe an idea, get famous quotes; flexible search over a public corpus, no personal library.
  - Gap: personal data + structured multi-dimensional tags + no manual labour.
- Research question: can an LLM pipeline tag 10k Chinese literary quotes on three dimensions, cheaply, with an error rate readers accept?

## 3 Framing (DSP connection)
- One sentence on the evolution: the project proposal framed tagging as a Fourier transform (express any signal with a fixed basis); after studying dictionary learning, an overcomplete, learned dictionary with sparse codes turned out to be the better fit — the rest of the report uses that lens.

| DSP concept | PGWhite counterpart |
|---|---|
| Signal | One quote |
| Fourier basis: fixed, complete, orthogonal | — what we cannot have: meaning has no orthogonal basis |
| Overcomplete dictionary of atoms | Atomic tag library (208 atoms; 孤独 and 寂静 overlap, i.e. correlated atoms) |
| Sparse code (few non-zero coefficients) | 0–3 tags per dimension; zero allowed |
| Inner product / matched filter | Embedding cosine similarity (route 1) |
| Support pre-screening | Top-20 candidate retrieval before selection |
| Sparse coding with explaining-away (matching pursuit / L0) | LLM choosing jointly from the whole library |
| Localisation (STFT/wavelet: *where* in the signal) | Verbatim evidence span |
| Dictionary update step (K-SVD-like) | Library revision between rounds (白描 retired, definitions tightened) |
| Residual | What the tags cannot express (scene, character, missing context) |
- Claim: the R&D loop is dictionary learning — alternate coding (run models) and dictionary update (edit library), judged by perceptual reconstruction error (human review).
- Caveat stated plainly: an analogy, not a linear model of meaning.

## 4 Data
- Personal WeChat Reading highlights; legacy library of 1,169 quotes used for benchmarks.
- dev58 (tuned on), holdout60 (sealed; ranking only), scale-1000 (cost/speed only), questionnaire 20 quotes / 95 tags.
- Judges: owner blind review (model hidden) → real readers.

## 5 Early rounds (Oct 2026) — projection and pre-screening
- Route comparison, local models, 58 quotes, theme only, Success@3: projection (direct embedding) 74.5% → generate-then-map 83.6% → retrieve-then-rerank 85.5%. No zero coefficients: 3/3 empty quotes still got 3 tags.
- EL1: five LLMs selecting 0–3 atoms from the embedding Top-20, n=10: Micro-F1 0.47–0.50; 4 misses were retrieval misses (true atom outside the screened support).
- EL2 four-source preference questionnaire built and deployed (results not reported).
- Lesson: screening is the bottleneck, and correlated atoms defeat greedy projection → give the coder the whole dictionary.

## 6 AC1 competition
Hypotheses (stated in hindsight):
- H1 Whole dictionary ≥ Top-20 screened support, and cheaper (cached fixed prefix).
- H2 Coding all three dimensions jointly beats three separate passes (no forced atoms).
- H3 Light reasoning helps the hardest dimension (technique).
- H4 Best configuration: < ¥10 per 10k, no failures at scale.
Method: configurations × blind review; dev58 two-tier, holdout60 three-tier (fits / acceptable / obviously wrong); tags without verbatim evidence dropped; Wilson 95% CIs.
Results:
- R1 → H1 supported: six configs 61–68% (within error); whole library ¥2.1–2.8/10k vs Top-20 ¥11–12.5. First atom ~80% correct, third 41–63% (diminishing returns of extra atoms).
- R2 → H2, H3 supported: technique joint 63% vs separate 41%; separate passes forced 细节描写 ×28, 心理描写 ×27, 白描 8/8 wrong → atom 白描 removed (dictionary update). Low reasoning → technique 79%; medium doubles cost, 3× slower. Prompt v2 fixed format, not accuracy.
- R3 holdout60: obvious-error rate Flash 6.1%, Luna-low 8.2%, Luna-medium 8.4%, Luna-none 10.9% (eliminated). Top 3 within error.
- Scale 1,000 → H4 supported: 1000/1000 valid; Flash ¥6.99 & ~6 min per 10k, Luna-low ¥4.48 & ~22 min; 1.8–2.4% tags dropped by verification. Total research spend ≈ ¥1.75.

## 7 Reader validation (/ac1test)
- 20 quotes, each reader 10; tags = union of top 3 configs, source hidden; tick all that fit or "none fit". Random control vs disclosure ("this page contains AI-generated tags", page 2).
- H5 readers' acceptance ≈ owner's blind verdicts · H6 disclosure does not lower acceptance · H7 atoms chosen by more coders are accepted more.
- Results [PH]: n [PH]; overall [PH]; by config [PH]; by agreement 1/2/3 [PH]; control vs disclosure [PH]; agreement with owner [PH].

## 8 Interpretation
- Why it works: no screening, joint coding, evidence as a cheap verification guard.
- Weak spots: technique (动作描写 most-wrong atom), context-free single sentences, atom definitions (欲望, 未来, 亲情).
- Production choice [PH]: single model vs multi-model vote — pending data-export compliance review (Chinese user data sent to overseas APIs); not yet tested in production.
- Limits: single reviewer, small samples, library edited alongside dev data, questionnaire measures precision not recall.
- Next: new dimensions (scene, character) = adding sub-dictionaries; library revision validated on a fresh holdout; evidence length limit.
