CREATE TABLE "VestigingSeizoen" (
  "id" TEXT NOT NULL,
  "vestigingId" TEXT NOT NULL,
  "jaar" INTEGER NOT NULL,
  "startDatum" TIMESTAMP(3) NOT NULL,
  "eindDatum" TIMESTAMP(3) NOT NULL,
  "aangemaaktOp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "gewijzigdOp" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VestigingSeizoen_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VestigingSeizoen_vestigingId_jaar_key"
ON "VestigingSeizoen"("vestigingId", "jaar");

CREATE INDEX "VestigingSeizoen_vestigingId_startDatum_eindDatum_idx"
ON "VestigingSeizoen"("vestigingId", "startDatum", "eindDatum");

ALTER TABLE "VestigingSeizoen"
ADD CONSTRAINT "VestigingSeizoen_vestigingId_fkey"
FOREIGN KEY ("vestigingId") REFERENCES "Vestiging"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

-- Neem bestaande per-vestiging seizoeninstellingen over als eerste seizoen,
-- zodat bestaande planning niet zonder seizoensgrenzen komt te zitten.
INSERT INTO "VestigingSeizoen" ("id", "vestigingId", "jaar", "startDatum", "eindDatum", "gewijzigdOp")
SELECT
  'seizoen_' || md5(v."id" || COALESCE(v."seizoenStart"::text, '') || COALESCE(v."seizoenEinde"::text, '')),
  v."id",
  EXTRACT(YEAR FROM COALESCE(v."seizoenStart", v."seizoenEinde"))::INTEGER,
  v."seizoenStart",
  v."seizoenEinde",
  CURRENT_TIMESTAMP
FROM "Vestiging" v
WHERE v."seizoenStart" IS NOT NULL AND v."seizoenEinde" IS NOT NULL
ON CONFLICT ("vestigingId", "jaar") DO NOTHING;
