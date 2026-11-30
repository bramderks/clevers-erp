CREATE TABLE "HistorischeDienst" (
  "id" TEXT NOT NULL,
  "vestigingId" TEXT NOT NULL,
  "medewerkerId" TEXT,
  "medewerkerNaam" TEXT NOT NULL,
  "datum" TIMESTAMP(3) NOT NULL,
  "begintijd" TIMESTAMP(3) NOT NULL,
  "eindtijd" TIMESTAMP(3) NOT NULL,
  "pauzeMinuten" INTEGER NOT NULL DEFAULT 0,
  "gewerkteUren" DECIMAL(6,2) NOT NULL,
  "uurloon" DECIMAL(8,2),
  "loonkosten" DECIMAL(12,2),
  "isEigenaar" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'GEWERKT',
  "bron" TEXT NOT NULL,
  "bronTab" TEXT NOT NULL,
  "bronRij" INTEGER,
  "importSleutel" TEXT NOT NULL,
  "importBatchId" TEXT NOT NULL,
  "aangemaaktOp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "gewijzigdOp" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HistorischeDienst_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "HistorischeImportBatch" (
  "id" TEXT NOT NULL,
  "vestigingId" TEXT NOT NULL,
  "bronBestand" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'VOLTOOID',
  "aantalDiensten" INTEGER NOT NULL DEFAULT 0,
  "totaalUren" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "totaalLoonkosten" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "aangemaaktDoorId" TEXT,
  "aangemaaktOp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HistorischeImportBatch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "HistorischeDienst_importSleutel_key" ON "HistorischeDienst"("importSleutel");
CREATE INDEX "HistorischeDienst_vestigingId_datum_idx" ON "HistorischeDienst"("vestigingId", "datum");
CREATE INDEX "HistorischeDienst_medewerkerId_datum_idx" ON "HistorischeDienst"("medewerkerId", "datum");
CREATE INDEX "HistorischeDienst_importBatchId_idx" ON "HistorischeDienst"("importBatchId");
CREATE INDEX "HistorischeDienst_status_idx" ON "HistorischeDienst"("status");
CREATE INDEX "HistorischeImportBatch_vestigingId_aangemaaktOp_idx" ON "HistorischeImportBatch"("vestigingId", "aangemaaktOp");
