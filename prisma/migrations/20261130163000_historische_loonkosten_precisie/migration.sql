ALTER TABLE "HistorischeDienst"
  ALTER COLUMN "loonkosten" TYPE DECIMAL(12,4);

ALTER TABLE "HistorischeImportBatch"
  ALTER COLUMN "totaalLoonkosten" TYPE DECIMAL(12,4);
