-- =====================================================
-- 0009_tag_library_and_ai_votes
--
-- PGWhite 1.4: room for the ac1.1 tag dictionary and for AI tagging votes.
-- Additive only: no rows are changed or deleted here. Loading the dictionary
-- is done by `pnpm db:tags:load` (scripts/load-tag-library.mjs).
-- =====================================================

-- Dictionary identity on tags. Old hand-made tags keep code = NULL.
ALTER TABLE tags
  ADD COLUMN code VARCHAR(64) NULL DEFAULT NULL
    COMMENT 'Stable dictionary id, e.g. theme-0004-废墟; NULL for pre-1.4 tags'
    AFTER source_code,
  ADD COLUMN dimension VARCHAR(16) NULL DEFAULT NULL
    COMMENT 'theme | rhetoric | technique (filter group comes from source_code)'
    AFTER code,
  ADD COLUMN library_version VARCHAR(16) NULL DEFAULT NULL
    COMMENT 'Dictionary version that defined this tag, e.g. ac1.1'
    AFTER dimension,
  ADD UNIQUE KEY uq_tags_code (code);

-- Definitions and aliases: internal only (given to the tagging models), never shown on the site.
ALTER TABLE tag_translations
  ADD COLUMN definition TEXT NULL DEFAULT NULL AFTER tag_name,
  ADD COLUMN aliases JSON NULL DEFAULT NULL AFTER definition;

-- Where a quote's tag came from. Existing rows are hand-made.
ALTER TABLE quote_tags
  ADD COLUMN origin VARCHAR(8) NOT NULL DEFAULT 'human'
    COMMENT 'human | ai'
    AFTER tag_id,
  ADD COLUMN ai_votes TINYINT NULL DEFAULT NULL
    COMMENT 'For origin = ai: how many tagging configurations proposed this tag'
    AFTER origin;

-- One tagging pass of one model configuration over a set of quotes.
CREATE TABLE IF NOT EXISTS annotation_runs (
  id INT NOT NULL AUTO_INCREMENT,
  run_key VARCHAR(128) NOT NULL,
  config_name VARCHAR(64) NOT NULL,
  provider VARCHAR(32) NOT NULL,
  model VARCHAR(64) NOT NULL,
  reasoning_effort VARCHAR(16) NULL DEFAULT NULL,
  prompt_version VARCHAR(64) NOT NULL,
  library_version VARCHAR(16) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'running'
    COMMENT 'running | completed | failed',
  quotes_total INT NOT NULL DEFAULT 0,
  quotes_ok INT NOT NULL DEFAULT 0,
  quotes_failed INT NOT NULL DEFAULT 0,
  input_tokens BIGINT NOT NULL DEFAULT 0,
  output_tokens BIGINT NOT NULL DEFAULT 0,
  cost_usd DECIMAL(10, 4) NULL DEFAULT NULL,
  started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_annotation_runs_key (run_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Every tag every configuration proposed, kept even when it is not published.
CREATE TABLE IF NOT EXISTS quote_tag_votes (
  id BIGINT NOT NULL AUTO_INCREMENT,
  run_id INT NOT NULL,
  quote_id INT NOT NULL,
  tag_id INT NOT NULL,
  evidence TEXT NULL DEFAULT NULL COMMENT 'Verbatim span the model cited',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_quote_tag_votes (run_id, quote_id, tag_id),
  KEY idx_quote_tag_votes_quote (quote_id),
  KEY idx_quote_tag_votes_tag (tag_id),
  CONSTRAINT quote_tag_votes_run_fk FOREIGN KEY (run_id) REFERENCES annotation_runs (id) ON DELETE CASCADE,
  CONSTRAINT quote_tag_votes_quote_fk FOREIGN KEY (quote_id) REFERENCES quotes (id) ON DELETE CASCADE,
  CONSTRAINT quote_tag_votes_tag_fk FOREIGN KEY (tag_id) REFERENCES tags (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
