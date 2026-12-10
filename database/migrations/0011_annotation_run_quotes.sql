-- =====================================================
-- 0011_annotation_run_quotes
--
-- One row per (tagging run, quote) so a quote that a configuration looked at and
-- gave no tags is distinguishable from a quote it never saw. Needed to resume a run
-- and to publish "all configurations agree" tags only where every configuration
-- actually judged the quote.
-- Additive only.
-- =====================================================

CREATE TABLE IF NOT EXISTS annotation_run_quotes (
  run_id INT NOT NULL,
  quote_id INT NOT NULL,
  status VARCHAR(16) NOT NULL COMMENT 'ok | invalid | failed',
  reason VARCHAR(64) NULL DEFAULT NULL,
  tag_count SMALLINT NOT NULL DEFAULT 0,
  dropped_count SMALLINT NOT NULL DEFAULT 0
    COMMENT 'Tags the model gave that failed validation (unknown code, evidence not in quote, ...)',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (run_id, quote_id),
  KEY idx_annotation_run_quotes_quote (quote_id),
  CONSTRAINT annotation_run_quotes_run_fk FOREIGN KEY (run_id) REFERENCES annotation_runs (id) ON DELETE CASCADE,
  CONSTRAINT annotation_run_quotes_quote_fk FOREIGN KEY (quote_id) REFERENCES quotes (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
