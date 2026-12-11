CREATE TABLE "MedewerkerSeizoenNorm" (
  "id" TEXT NOT NULL,
  "medewerkerId" TEXT NOT NULL,
  "jaar" INTEGER NOT NULL,
  "doelUren" DECIMAL(8,2) NOT NULL,
  "aangemaaktOp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "gewijzigdOp" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MedewerkerSeizoenNorm_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MedewerkerSeizoenNorm_medewerkerId_jaar_key" ON "MedewerkerSeizoenNorm"("medewerkerId", "jaar");
CREATE INDEX "MedewerkerSeizoenNorm_jaar_idx" ON "MedewerkerSeizoenNorm"("jaar");
ALTER TABLE "MedewerkerSeizoenNorm" ADD CONSTRAINT "MedewerkerSeizoenNorm_medewerkerId_fkey" FOREIGN KEY ("medewerkerId") REFERENCES "Medewerker"("id") ON DELETE CASCADE ON UPDATE CASCADE;
