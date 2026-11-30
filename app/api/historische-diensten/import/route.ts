import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import * as XLSX from "xlsx";

import { getCurrentUser, isEigenaar } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { berekenGewerkteUren } from "@/lib/verloning/pauze";
import { kalenderDatumUTC, nederlandseDatumTijd } from "@/lib/planning/tijd";

export const runtime = "nodejs";

type ImportRegel = {
  medewerkerNaam: string;
  medewerkerId: string | null;
  datum: string;
  begintijd: string;
  eindtijd: string;
  pauzeMinuten: number;
  gewerkteUren: number;
  bronUren: number | null;
  verschilUren: number | null;
  kostenBronAfwijking: number | null;
  uurloon: number | null;
  loonkosten: number | null;
  isEigenaar: boolean;
  bronTab: string;
  bronRij: number;
  importSleutel: string;
};

const JAAR = 2026;
const TOEGESTANE_TABS = ["Week 35", "Week 36"] as const;
const EIGENAREN = new Set(["bram derks", "jessica derks"]);
const BATCH_ID = "historisch-2026-nijmegen-week35-en-31aug";

function isoWeek(datum: Date) {
  const d = new Date(Date.UTC(datum.getUTCFullYear(), datum.getUTCMonth(), datum.getUTCDate()));
  const dag = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dag);
  const jaar = d.getUTCFullYear();
  const eerste = new Date(Date.UTC(jaar, 0, 4));
  const eersteDag = eerste.getUTCDay() || 7;
  eerste.setUTCDate(eerste.getUTCDate() + 4 - eersteDag);
  return { jaar, weeknummer: 1 + Math.round((d.getTime() - eerste.getTime()) / 604800000) };
}

function getTijd(waarde: unknown) {
  if (typeof waarde !== "string") return null;
  const match = /^(\d{1,2})[.:](\d{2})\s*-\s*(\d{1,2})[.:](\d{2})$/.exec(waarde.trim());
  if (!match) return null;
  const startUur = Number(match[1]);
  const startMinuut = Number(match[2]);
  const eindUur = Number(match[3]);
  const eindMinuut = Number(match[4]);
  if ([startUur, eindUur].some((v) => v < 0 || v > 23) || [startMinuut, eindMinuut].some((v) => v < 0 || v > 59)) return null;
  return {
    start: String(startUur).padStart(2, "0") + ":" + String(startMinuut).padStart(2, "0"),
    einde: String(eindUur).padStart(2, "0") + ":" + String(eindMinuut).padStart(2, "0"),
  };
}

function parseHeaderDatum(waarde: unknown) {
  if (typeof waarde !== "string") return null;
  const match = /(\d{2})-(\d{2})/.exec(waarde);
  if (!match) return null;
  const dag = Number(match[1]);
  const maand = Number(match[2]);
  const datum = new Date(Date.UTC(JAAR, maand - 1, dag));
  if (datum.getUTCFullYear() !== JAAR || datum.getUTCMonth() !== maand - 1 || datum.getUTCDate() !== dag) return null;
  return datum.toISOString().slice(0, 10);
}

function normNaam(naam: string) {
  return naam.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
}

async function parseBestand(file: File, vestigingId: string): Promise<ImportRegel[]> {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false });
  const bestaandeMedewerkers = await prisma.medewerker.findMany({
    where: { vestigingen: { some: { vestigingId } } },
    select: { id: true, voornaam: true, tussenvoegsel: true, achternaam: true },
  });
  const medewerkerIds = new Map<string, string>();
  const dubbelzinnigeNamen = new Set<string>();
  for (const medewerker of bestaandeMedewerkers) {
    const naam = normNaam([medewerker.voornaam, medewerker.tussenvoegsel, medewerker.achternaam].filter(Boolean).join(" "));
    if (medewerkerIds.has(naam)) dubbelzinnigeNamen.add(naam);
    else medewerkerIds.set(naam, medewerker.id);
  }

  const regels: ImportRegel[] = [];
  for (const tab of TOEGESTANE_TABS) {
    const sheet = workbook.Sheets[tab];
    if (!sheet) throw new Error(`Het tabblad '${tab}' ontbreekt in het Excel-bestand.`);
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: null, raw: true });
    const headers = rows[0] ?? [];
    const kolommen = tab === "Week 35" ? [1, 3, 5, 7, 9, 11, 13] : [1];
    for (let rijIndex = 1; rijIndex < Math.min(rows.length, 28); rijIndex += 1) {
      const row = rows[rijIndex] ?? [];
      const medewerkerNaam = typeof row[0] === "string" ? row[0].trim() : "";
      if (!medewerkerNaam || medewerkerNaam === "0") continue;

      const diensten: Array<{
        datum: string; begintijd: string; eindtijd: string; pauzeMinuten: number;
        gewerkteUren: number; bronUren: number | null; verschilUren: number | null;
        bronTab: string; bronRij: number; importSleutel: string;
      }> = [];
      for (const kolom of kolommen) {
        const tijd = getTijd(row[kolom]);
        if (!tijd) continue;
        const datum = parseHeaderDatum(headers[kolom]);
        if (!datum) throw new Error(`Ongeldige datumkop in ${tab}, kolom ${kolom + 1}.`);
        const datumObject = kalenderDatumUTC(datum);
        const week = isoWeek(datumObject);
        if (week.jaar !== JAAR || (tab === "Week 35" && week.weeknummer !== 35) || (tab === "Week 36" && (week.weeknummer !== 36 || datum !== "2026-08-31"))) {
          throw new Error(`De datum ${datum} valt buiten de afgesproken testperiode.`);
        }
        const begintijd = nederlandseDatumTijd(datum, tijd.start);
        const eindtijd = nederlandseDatumTijd(datum, tijd.einde);
        const berekening = berekenGewerkteUren(begintijd, eindtijd);
        const bronUrenRaw = row[kolom + 1];
        const bronUren = typeof bronUrenRaw === "number" && Number.isFinite(bronUrenRaw) ? bronUrenRaw : null;
        diensten.push({
          datum, begintijd: tijd.start, eindtijd: tijd.einde,
          pauzeMinuten: berekening.pauzeMinuten, gewerkteUren: berekening.gewerkteUren,
          bronUren, verschilUren: bronUren == null ? null : Number((berekening.gewerkteUren - bronUren).toFixed(2)),
          bronTab: tab, bronRij: rijIndex + 1,
          importSleutel: [JAAR, tab, normNaam(medewerkerNaam), datum, tijd.start, tijd.einde].join("|"),
        });
      }
      if (diensten.length === 0) continue;

      const isEigenaar = EIGENAREN.has(normNaam(medewerkerNaam));
      const bronUurloon = typeof row[17] === "number" && Number.isFinite(row[17]) ? row[17] : null;
      const bronKosten = typeof row[19] === "number" && Number.isFinite(row[19]) ? row[19] : null;
      const bronUrenTotaal = typeof row[15] === "number" && Number.isFinite(row[15]) ? row[15] : null;
      const kostenBronAfwijking = tab === "Week 35" && bronKosten != null && bronUurloon != null && bronUrenTotaal != null
        ? Number((bronKosten - bronUrenTotaal * bronUurloon).toFixed(4))
        : null;
      const urenTotaalMedewerker = diensten.reduce((t, dienst) => t + dienst.gewerkteUren, 0);
      const uurloon = isEigenaar ? 0 : (bronUurloon ?? (bronKosten != null && urenTotaalMedewerker > 0 ? bronKosten / urenTotaalMedewerker : null));
      const naamKey = normNaam(medewerkerNaam);
      const medewerkerId = dubbelzinnigeNamen.has(naamKey) ? null : (medewerkerIds.get(naamKey) ?? null);

      // Week 35 bevat per medewerker de totale historische loonkosten in kolom T.
      // Verdeel dat bestaande totaal over de diensten; zo blijft de bronkostenpost exact behouden.
      // Voor 31 augustus uit week 36 gebruiken we uitsluitend de uren van die maandag,
      // omdat kolom T daar ook de overige dagen van week 36 bevat.
      const kostenPerDienst: number[] = [];
      if (isEigenaar) {
        diensten.forEach(() => kostenPerDienst.push(0));
      } else if (tab === "Week 35" && bronKosten != null) {
        let toegewezen = 0;
        diensten.forEach((dienst, index) => {
          const kosten = index === diensten.length - 1
            ? Number((bronKosten - toegewezen).toFixed(4))
            : Number((bronKosten * dienst.gewerkteUren / (urenTotaalMedewerker || 1)).toFixed(4));
          kostenPerDienst.push(kosten);
          toegewezen += kosten;
        });
      } else {
        diensten.forEach((dienst) => kostenPerDienst.push(uurloon == null ? null as unknown as number : Number((dienst.gewerkteUren * uurloon).toFixed(4))));
      }

      diensten.forEach((dienst, index) => regels.push({
        ...dienst, medewerkerNaam, medewerkerId, uurloon,
        loonkosten: kostenPerDienst[index] ?? null, isEigenaar,
        kostenBronAfwijking: index === 0 ? kostenBronAfwijking : null,
      }));
    }
  }
  return regels;
}

export async function POST(request: NextRequest) {
  try {
    const gebruiker = await getCurrentUser();
    if (!gebruiker || !(await isEigenaar())) return NextResponse.json({ error: "Geen toegang." }, { status: 403 });

    const form = await request.formData();
    const file = form.get("bestand");
    const vestigingId = String(form.get("vestigingId") ?? "");
    const mode = String(form.get("mode") ?? "preview");
    const bevestigVerschillen = form.get("bevestigVerschillen") === "true";
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".xlsx")) throw new Error("Selecteer het originele Excel-bestand (.xlsx).");
    if (!vestigingId) throw new Error("Selecteer vestiging Nijmegen.");

    const vestiging = await prisma.vestiging.findUnique({
      where: { id: vestigingId },
      select: { id: true, naam: true, organisatieId: true },
    });
    if (!vestiging || !vestiging.naam.toLowerCase().includes("nijmegen") || !(await isEigenaar(vestiging.organisatieId))) {
      return NextResponse.json({ error: "Deze historische testimport is uitsluitend beschikbaar voor de vestiging Nijmegen." }, { status: 403 });
    }

    const regels = await parseBestand(file, vestigingId);
    if (regels.length === 0) throw new Error("Geen diensten gevonden in week 35 en maandag 31 augustus van week 36.");
    const sleutels = regels.map((regel) => regel.importSleutel);
    const bestaand = await prisma.historischeDienst.findMany({
      where: { importSleutel: { in: sleutels } },
      select: { importSleutel: true },
    });
    const bestaandSet = new Set(bestaand.map((item) => item.importSleutel));
    const nieuw = regels.filter((regel) => !bestaandSet.has(regel.importSleutel));
    const verschillen = regels.filter((regel) => regel.verschilUren != null && Math.abs(regel.verschilUren) > 0.001);
    const kostenVerschillen = regels.filter((regel) => regel.kostenBronAfwijking != null && Math.abs(regel.kostenBronAfwijking) > 0.01);
    const totaalUren = regels.reduce((totaal, regel) => totaal + regel.gewerkteUren, 0);
    const totaalLoonkosten = regels.reduce((totaal, regel) => totaal + (regel.loonkosten ?? 0), 0);

    if (mode === "preview") {
      return NextResponse.json({
        ok: true, vestiging: vestiging.naam, periode: "Week 35 en maandag 31 augustus 2026",
        aantalDiensten: regels.length, aantalNieuw: nieuw.length, aantalDubbel: bestaand.length,
        totaalUren: Number(totaalUren.toFixed(2)), totaalLoonkosten: Number(totaalLoonkosten.toFixed(2)),
        aantalUrenVerschillen: verschillen.length, aantalKostenVerschillen: kostenVerschillen.length, regels,
      });
    }
    if (mode !== "import") throw new Error("Ongeldige importmodus.");
    if ((verschillen.length > 0 || kostenVerschillen.length > 0) && !bevestigVerschillen) {
      return NextResponse.json({ error: "Er zijn afwijkingen in uren en/of loonkosten. Controleer de preview en bevestig deze expliciet.", aantalUrenVerschillen: verschillen.length, aantalKostenVerschillen: kostenVerschillen.length }, { status: 409 });
    }

    const aangemaakt = await prisma.$transaction(async (tx) => {
      const resultaat = await tx.historischeDienst.createMany({
        data: nieuw.map((regel) => ({
          id: randomUUID(), vestigingId, medewerkerId: regel.medewerkerId,
          medewerkerNaam: regel.medewerkerNaam, datum: kalenderDatumUTC(regel.datum),
          begintijd: nederlandseDatumTijd(regel.datum, regel.begintijd),
          eindtijd: nederlandseDatumTijd(regel.datum, regel.eindtijd),
          pauzeMinuten: regel.pauzeMinuten, gewerkteUren: regel.gewerkteUren,
          uurloon: regel.uurloon, loonkosten: regel.loonkosten, isEigenaar: regel.isEigenaar,
          status: "GEWERKT", bron: file.name, bronTab: regel.bronTab,
          bronRij: regel.bronRij, importSleutel: regel.importSleutel, importBatchId: BATCH_ID,
        })),
        skipDuplicates: true,
      });
      const bestaandeBatch = await tx.historischeDienst.findMany({
        where: { importBatchId: BATCH_ID },
        select: { gewerkteUren: true, loonkosten: true },
      });
      const batchUren = bestaandeBatch.reduce((t, item) => t + Number(item.gewerkteUren), 0);
      const batchKosten = bestaandeBatch.reduce((t, item) => t + Number(item.loonkosten ?? 0), 0);
      await tx.historischeImportBatch.upsert({
        where: { id: BATCH_ID },
        update: {
          aantalDiensten: bestaandeBatch.length,
          totaalUren: batchUren,
          totaalLoonkosten: batchKosten,
          status: "VOLTOOID",
        },
        create: {
          id: BATCH_ID, vestigingId, bronBestand: file.name, status: "VOLTOOID",
          aantalDiensten: bestaandeBatch.length, totaalUren: batchUren,
          totaalLoonkosten: batchKosten, aangemaaktDoorId: gebruiker.id,
        },
      });
      await tx.auditLog.create({
        data: {
          systeemGebruikerId: gebruiker.id, module: "HISTORISCHE_DIENSTEN",
          actie: "IMPORT_TEST", recordId: BATCH_ID,
          details: { nieuw: resultaat.count, totaal: bestaandeBatch.length, week35En31Augustus: true, omzetGewijzigd: false },
        },
      });
      return { nieuw: resultaat.count, totaal: bestaandeBatch.length, uren: batchUren, loonkosten: batchKosten };
    });

    return NextResponse.json({ ok: true, ...aangemaakt, batchId: BATCH_ID });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Import mislukt." }, { status: 400 });
  }
}
