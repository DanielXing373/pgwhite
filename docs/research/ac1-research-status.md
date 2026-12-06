# Automatic tagging research (EL1, EL2, AC1): status and where the code is

**Status:** finished (2026-12). This round of research is closed. Its code and results are archived on a separate branch and are not part of the production app.

## What was decided

- **Tag library:** `ac1.1`, 208 tags in three dimensions: 185 themes, 15 rhetorical devices, 8 descriptive techniques.
- **Method that works:** a language model chooses tags from the full library, 20 quotes per request, all three dimensions in one call, with a verbatim text span required for each tag. It may return no tag.
- **Usable models:** DeepSeek Flash (no reasoning) and GPT-6 Luna (low reasoning). Both tag 10,000 quotes in minutes for under $1.
- **What failed:** embedding ranking alone (Qwen3-Embedding-0.6B) cannot decide how many tags to keep, and a top-20 embedding shortlist loses about a fifth of the correct themes.
- **Reader questionnaire (`/ac1test`, 41 readers):** about two thirds of tags accepted; tags proposed by all three configurations were accepted 74% of the time.
- **Not decided yet:** which method goes into production. That is the next development step.

## Where things are

| What | Where |
|---|---|
| Full research code, configs, tag library, results | branch `research/annotation-competition`, folders `research/retrieval/` (Phase 1) and `research/annotation-competition/` (Phase 2, questionnaire analysis) |
| Results summary (Chinese) | `research/annotation-competition/results/README.md` and `research/annotation-competition/questionnaire/ac1-questionnaire-report.md` on that branch |
| Raw data kept off GitHub | listed in `research/annotation-competition/DATA.md` on that branch (model outputs, review packs, reader answers stay on the author's machine) |
| Course write-up (ECE5415) and core code excerpts | branch `submission` (do not merge into `main`) |
| Questionnaire page and API (live) | this branch: `pages/ac1test.vue`, `server/api/ac1test/`, `server/utils/ac1hs/` |
| Abandoned TargetTest experiment | tag `archive/tagtest-one-at-a-time` |

## Branch conventions

- `main` is production (Vercel). New work starts from `origin/main` on a `feature/*` or `fix/*` branch.
- Finished research is not merged into `main`. It stays on its research branch, or becomes an `archive/*` tag once nothing else needs the branch.
