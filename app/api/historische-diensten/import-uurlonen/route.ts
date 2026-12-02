import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isEigenaar } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

function norm(waarde: string) {
  return waarde.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
}
function parseRegel(regel: string, delimiter: string) {
  const values: string[] = []; let value = ""; let quoted = false;
  for (let i = 0; i < regel.length; i++) {
    const ch = regel[i];
    if (ch === '"') { if (quoted && regel[i + 1] === '"') { value += '"'; i++; } else quoted = !quoted; }
    else if (ch === delimiter && !quoted) { values.push(value.trim()); value = ""; }
    else value += ch;
  }
  values.push(value.trim()); return values;
}
function bedrag(value: string) {
  const parsed = Number(value.trim().replace(/€/g, "").replace(/\s/g, "").replace(",", "."));
  return value.trim() !== "" && Number.isFinite(parsed) && parsed >= 0 && parsed <= 1000 ? parsed : null;
}
async function verwerken(request: NextRequest, previewOnly: boolean) {
  const user = await getCurrentUser();
  if (!user || !(await isEigenaar())) return NextResponse.json({ error: "Geen toegang." }, { status: 403 });
  const form = await request.formData();
  const file = form.get("bestand");
  const vestigingId = String(form.get("vestigingId") ?? "");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".csv")) throw new Error("Selecteer een CSV-bestand.");
  if (!vestigingId) throw new Error("Selecteer een vestiging.");
  const vestiging = await prisma.vestiging.findUnique({ where: { id: vestigingId }, select: { id: true, naam: true, organisatieId: true } });
  if (!vestiging || !vestiging.naam.toLowerCase().includes("nijmegen") || !(await isEigenaar(vestiging.organisatieId))) {
    return NextResponse.json({ error: "Deze loonimport is uitsluitend beschikbaar voor Nijmegen." }, { status: 403 });
  }
  const lines = (await file.text()).replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) throw new Error("Het CSV-bestand bevat geen loonregels.");
  const delimiter = lines[0].includes(";") ? ";" : ",";
  const headers = parseRegel(lines[0], delimiter).map(norm);
  const nameCol = headers.findIndex((h) => ["medewerker", "naam", "medewerkernaam"].includes(h));
  const wageCol = headers.findIndex((h) => ["uurloon", "loon", "bedrag"].includes(h));
  if (nameCol < 0 || wageCol < 0) throw new Error("CSV moet de kolommen Medewerker en Uurloon bevatten.");
  const wages = new Map<string, { naam: string; uurloon: number }>();
  for (let i = 1; i < lines.length; i++) {
    const row = parseRegel(lines[i], delimiter); const naam = row[nameCol] ?? ""; const uurloon = bedrag(row[wageCol] ?? "");
    if (!naam || uurloon == null) throw new Error("Ongeldige medewerker of uurloon op CSV-regel " + (i + 1) + ".");
    const key = norm(naam);
    if (wages.has(key)) throw new Error("Medewerker staat dubbel in CSV: " + naam + ".");
    wages.set(key, { naam, uurloon });
  }
  const historical = await prisma.historischeDienst.findMany({
    where: { vestigingId, uurloon: null, isEigenaar: false },
    select: { id: true, medewerkerNaam: true, gewerkteUren: true },
  });
  const grouped = new Map<string, { naam: string; uurloon: number; diensten: typeof historical }>();
  for (const [key, wage] of wages) {
    const matches = historical.filter((item) => norm(item.medewerkerNaam) === key);
    grouped.set(key, { ...wage, diensten: matches });
  }
  const preview = [...grouped.values()].map((item) => ({
    medewerker: item.naam, uurloon: item.uurloon, aantalDiensten: item.diensten.length,
    totaalUren: item.diensten.reduce((sum, d) => sum + Number(d.gewerkteUren), 0),
    loonkosten: item.diensten.reduce((sum, d) => sum + Number(d.gewerkteUren) * item.uurloon, 0),
  }));
  const nietGevonden = preview.filter((item) => item.aantalDiensten === 0).map((item) => item.medewerker);
  const totaalDiensten = preview.reduce((sum, item) => sum + item.aantalDiensten, 0);
  const totaalLoonkosten = preview.reduce((sum, item) => sum + item.loonkosten, 0);
  if (previewOnly) return NextResponse.json({ ok: true, vestiging: vestiging.naam, regels: preview, nietGevonden, totaalDiensten, totaalLoonkosten });
  if (nietGevonden.length) throw new Error("Geen historische diensten zonder uurloon gevonden voor: " + nietGevonden.join(", ") + ". Controleer de preview.");
  let bijgewerkt = 0;
  await prisma.$transaction(async (tx) => {
    for (const [key, item] of grouped) {
      const ids = item.diensten.map((d) => d.id);
      if (!ids.length) continue;
      const result = await tx.historischeDienst.updateMany({
        where: { id: { in: ids }, vestigingId, uurloon: null, isEigenaar: false },
        data: { uurloon: item.uurloon },
      });
      bijgewerkt += result.count;
      for (const dienst of item.diensten) {
        await tx.historischeDienst.update({
          where: { id: dienst.id },
          data: { loonkosten: Number((Number(dienst.gewerkteUren) * item.uurloon).toFixed(4)) },
        });
      }
    }
    await tx.auditLog.create({ data: {
      systeemGebruikerId: user.id, module: "HISTORISCHE_DIENSTEN", actie: "IMPORT_HISTORISCHE_UURLONEN",
      details: { vestigingId, bestandsnaam: file.name, bijgewerkt, medewerkers: preview.length, loonkosten: totaalLoonkosten },
    } });
  });
  return NextResponse.json({ ok: true, bijgewerkt, totaalLoonkosten });
}
export async function POST(request: NextRequest) {
  try {
    const form = await request.clone().formData();
    const mode = String(form.get("mode") ?? "preview");
    return await verwerken(request, mode !== "import");
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Import mislukt." }, { status: 400 });
  }
}
