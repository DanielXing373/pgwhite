-- =====================================================
-- 0010_book_source_identity
--
-- PGWhite 1.4: a book (edition) is identified by its source id, e.g. the WeRead
-- bookId, not by title + author. Two translations or editions of one work are two
-- books, even when their titles happen to be identical.
-- Also indexes import_items.external_id so a re-import can skip highlights and
-- thoughts that were already imported.
-- Additive only.
-- =====================================================

ALTER TABLE books
  ADD COLUMN source VARCHAR(16) NULL DEFAULT NULL
    COMMENT 'Where this edition came from, e.g. weread; NULL for hand-made books'
    AFTER emoji,
  ADD COLUMN source_book_id VARCHAR(64) NULL DEFAULT NULL
    COMMENT 'Edition id in that source, e.g. WeRead bookId'
    AFTER source,
  ADD UNIQUE KEY uq_books_source_book (source, source_book_id);

ALTER TABLE import_items
  ADD KEY idx_import_items_external_id (external_id);
