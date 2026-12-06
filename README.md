# PGWhite: Automatic Multi-Dimensional Tagging for a Quote Library

ECE5415 Final Project, Daniel Xing.

This branch holds only the files needed to review the project. The write-up is `ECE5415_Daniel_Xing_Final_Project_Writeup.docx`; its appendix repeats this guide.

The files here are copies of the core code. They are not runnable on their own, because their helper modules and private data are not included. The full code is on two other branches of this repository, listed below.

## Files

| Folder | File | What it does | Write-up section |
|---|---|---|---|
| `phase1-embedding/` | `embed_qwen3.py` | Turns quotes and tags into vectors with Qwen3-Embedding-0.6B | 3.1 |
| | `representations.mjs` | Builds the three tag texts: label, label + definition, label + definition + aliases | 4.2, Table 3 |
| | `rank.mjs` | Ranks all themes for a quote by cosine similarity | 3.1, 3.2 |
| | `evaluate.mjs` | Recall@k for the ranking | 3.2 |
| | `instruction.mjs` | Prompt for the hybrid step: a language model picks 0 to 2 themes from the top 20 | 3.3 |
| | `selectionMetrics.mjs` | Micro-F1 for the hybrid step | 3.3 |
| `phase2-full-dictionary/` | `tag-library.ac1.json` | The final dictionary: 185 themes, 15 rhetorical devices, 8 descriptive techniques | 4.2 |
| | `prompt.mjs` | Builds the prompt: full dictionary, 20 quotes per request, three dimensions | 4.3 |
| | `run.mjs` | Runs one configuration: batching, parallel requests, cost and time logging | 4.3, 4.4 |
| | `providers.mjs` | Calls GPT-6 Luna and DeepSeek Flash (API keys come from environment variables) | 4.3 |
| | `parse.mjs` | Checks the model output; drops tags outside the dictionary or without a matching text span | 4.3 |
| | `score.mjs` | Scores a run against my blind review | 4.4 |
| | `configs/` | The three final configurations tested on holdout60 | 4.4, Table 4 |
| | `results-summary.zh.md` | Results of all three rounds and the scale test (in Chinese) | 4.4 |
| `user-testing/` | `ac1-report.mjs` | Downloads questionnaire answers from the site and builds the report: acceptance rates, intervals from resampling readers, the AI notice test | 5.2, 5.3 |
| | `questionnaire-report.zh.md` | The generated questionnaire report (in Chinese) | 5.2, 5.3 |

## Where the full code is

| Part | Branch | Path |
|---|---|---|
| Phase 1 (embedding ranking, hybrid) | `research/annotation-competition` (commit `ae77e74`) | `research/retrieval/` |
| Phase 2 (full dictionary) | `research/annotation-competition` (commit `ae77e74`) | `research/annotation-competition/` |
| Website, WeChat Reading import, questionnaire page and API | `main` (commit `e84526c`) | `pages/ac1test.vue`, `server/api/ac1test/`, `server/utils/ac1hs/` |
| Questionnaire design, set builder and analysis | `research/annotation-competition` (commit `ae77e74`) | `research/annotation-competition/questionnaire/`, `scripts/build-questionnaire-set.mjs` |

To run Phase 1, Phase 2 or the questionnaire analysis, check out `research/annotation-competition` and follow `research/retrieval/docs/setup.md` and `research/annotation-competition/README.md`. Phase 2 code imports cost and safety helpers from `research/retrieval/formal-study/runner/src/`, which is on the same branch.

## What is not included, and why

- Raw outputs of the language model runs and the blind-review packs. They contain many book excerpts from my private reading data. Phase 2 and questionnaire results are summarized in the two `.zh.md` files here. Phase 1 embedding results are in `research/retrieval/runs/` on `research/annotation-competition`.
- The quote sets (dev58, holdout60, scale-1000), for the same reason.
- The questionnaire answer key, which maps each tag to the model that proposed it, and the raw reader answers. The analysis script reads them from local files and from the live site with a private export token, so it cannot be run outside my setup.

`research/annotation-competition/DATA.md` lists the raw data that is kept only on my machine and which script produces and reads each file.
