# 数据说明与研究状态（AC1）

## 状态

本轮研究已于 2026-12 结束。之后除非有特殊需要，不再修改本目录和 `research/retrieval/`。

- 第 1–3 轮和规模测试的结果：`results/README.md`，各轮报告在 `results/*.report.md`
- 读者问卷的设计：`questionnaire/README.md`；结果：`questionnaire/ac1-questionnaire-report.md`
- 课程提交版（英文 write-up 与核心代码摘录）：分支 `submission`

结论要点：

- 标签库定稿为 `library/tag-library.ac1.json`（ac1.1：185 主题、15 修辞、8 描写手法）。
- 可用的两个配置：DeepSeek Flash（不推理）、GPT-6 Luna（低档推理）。做法是整库 + 每次 20 条 + 三维度合并调用 + 要求原文证据。
- 线上采用哪种自动标注方式尚未决定，属于后续开发，不在本目录范围内。

## 只在本机、不进 git 的数据

代码、配置、标签库、数据集和汇总结果都在仓库里。下列文件含模型原始输出、盲审来源映射或读者匿名作答，按约定只保存在作者本机。缺少它们时，计分和统计脚本会因找不到文件而报错，这是预期行为，不代表代码缺失。

| 本机路径 | 内容 | 由谁生成 | 谁会读取 |
| --- | --- | --- | --- |
| `runs/<arm_id>/` | 每个配置的模型原始输出、token、费用 | `scripts/run-arm.mjs` | `scripts/score.mjs`、`scripts/build-review-pack.mjs` |
| `packs/*.public.json`、`packs/*.private.json` | 盲审包（公开包无来源；私有包含来源映射） | `scripts/build-review-pack.mjs` | `review/index.html`、`scripts/score.mjs` |
| `packs/judgments-*.json` | 作者的盲审判定 | `review/index.html` 导出 | `scripts/score.mjs`、`questionnaire/ac1-report.mjs` |
| 线上导出接口 `/api/ac1test/export` | 读者匿名作答 | 线上问卷（main 的 `server/api/ac1test/`） | `questionnaire/ac1-*.mjs`，需要环境变量 `AC1_TOKEN` |

Phase 1（`research/retrieval/formal-study/`）同理：`runs/` 和 `archives/` 里的原始输出只在本机。EL1 五模型比较的各次运行摘要 `summary.md` 已入库，便于核对结论。

## 问卷脚本

- `questionnaire/ac1-report.mjs`：生成 `ac1-questionnaire-report.md`（认可率、按人重抽样的 95% 区间、AI 提示对比、与盲审的一致性）。
- `questionnaire/ac1-stats.mjs`、`questionnaire/ac1-count.mjs`：上线期间的快速检查（样本数、粗略认可率），不是正式结果。
