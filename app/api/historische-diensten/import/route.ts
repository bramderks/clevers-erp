import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";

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
  erpPauzeMinuten: number;
  erpBerekendeUren: number;
  kostenBronAfwijking: number | null;
  uurloon: number | null;
  loonkosten: number | null;
  isEigenaar: boolean;
  bronTab: string;
  bronRij: number;
  importSleutel: string;
};

const JAAR = 2026;
const EERSTE_WEEK = 9;
const LAATSTE_WEEK = 49;
const EIGENAREN = new Set(["bram derks", "jessica derks"]);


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

function normNaam(naam: string) {
  return naam.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
}

function parseCsvRegel(regel: string, scheiding: string): string[] {
  const waarden: string[] = [];
  let waarde = "";
  let tussenQuotes = false;
  for (let i = 0; i < regel.length; i += 1) {
    const teken = regel[i];
    if (teken === '"') {
      if (tussenQuotes && regel[i + 1] === '"') { waarde += '"'; i += 1; }
      else tussenQuotes = !tussenQuotes;
    } else if (teken === scheiding && !tussenQuotes) {
      waarden.push(waarde); waarde = "";
    } else waarde += teken;
  }
  waarden.push(waarde);
  return waarden.map((item) => item.trim());
}

function parseDatum(waarde: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(waarde.trim());
  if (!match) return null;
  const datum = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (datum.getUTCFullYear() !== JAAR || datum.getUTCMonth() !== Number(match[2]) - 1 || datum.getUTCDate() !== Number(match[3])) return null;
  return datum.toISOString().slice(0, 10);
}

function parseTijd(waarde: string) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(waarde.trim());
  if (!match) return null;
  const uur = Number(match[1]); const minuut = Number(match[2]);
  if (uur < 0 || uur > 23 || minuut < 0 || minuut > 59) return null;
  return String(uur).padStart(2, "0") + ":" + String(minuut).padStart(2, "0");
}

function parseGetal(waarde: string) {
  const nummer = Number(waarde.trim().replace(",", "."));
  return waarde.trim() !== "" && Number.isFinite(nummer) ? nummer : null;
}

async function parseBestand(file: File, vestigingId: string, historischeUurlonen: Record<string, number>): Promise<ImportRegel[]> {
  const tekst = (await file.text()).replace(/^\uFEFF/, "");
  const regelsCsv = tekst.split(/\r?\n/).filter((regel) => regel.trim() !== "");
  if (regelsCsv.length < 2) throw new Error("Het CSV-bestand bevat geen diensten.");
  const scheiding = regelsCsv[0].includes(";") ? ";" : ",";
  const koppen = parseCsvRegel(regelsCsv[0], scheiding).map((kop) => normNaam(kop));
  const kolom = (naam: string) => koppen.indexOf(normNaam(naam));
  const vereist = ["Week", "Datum", "Medewerker", "Van", "Tot", "Gewerkte uren", "Bronblad", "Broncel"];
  const ontbreekt = vereist.filter((naam) => kolom(naam) < 0);
  if (ontbreekt.length) throw new Error("CSV mist verplichte kolommen: " + ontbreekt.join(", ") + ".");

  const medewerkers = await prisma.medewerker.findMany({
    where: { vestigingen: { some: { vestigingId } } },
    select: { id: true, voornaam: true, tussenvoegsel: true, achternaam: true, uurloon: true },
  });
  const medewerkerMap = new Map<string, typeof medewerkers[number]>();
  const dubbelzinnigeNamen = new Set<string>();
  for (const medewerker of medewerkers) {
    const naam = normNaam([medewerker.voornaam, medewerker.tussenvoegsel, medewerker.achternaam].filter(Boolean).join(" "));
    if (medewerkerMap.has(naam)) dubbelzinnigeNamen.add(naam);
    else medewerkerMap.set(naam, medewerker);
  }

  const output: ImportRegel[] = [];
  for (let index = 1; index < regelsCsv.length; index += 1) {
    const velden = parseCsvRegel(regelsCsv[index], scheiding);
    const get = (naam: string) => velden[kolom(naam)] ?? "";
    const week = Number(get("Week"));
    const datum = parseDatum(get("Datum"));
    const naam = get("Medewerker");
    const begintijd = parseTijd(get("Van"));
    const eindtijd = parseTijd(get("Tot"));
    const bronUren = parseGetal(get("Gewerkte uren"));
    if (!datum || !naam || !begintijd || !eindtijd || !Number.isInteger(week)) {
      throw new Error("Ongeldige CSV-regel " + (index + 1) + ". Controleer datum, medewerker, tijden en week.");
    }
    const weekInfo = isoWeek(kalenderDatumUTC(datum));
    if (weekInfo.jaar !== JAAR || weekInfo.weeknummer !== week) {
      throw new Error("Weeknummer en datum komen niet overeen op CSV-regel " + (index + 1) + ".");
    }
    // De testimport bevat week 35 en 31 augustus; alles vanaf 1 september staat al in ERP.
    // Alleen week 9 t/m 34 wordt in deze batch verwerkt.
    if (week < EERSTE_WEEK || week > LAATSTE_WEEK) continue;
    

    const medewerkerKey = normNaam(naam);
    const medewerker = dubbelzinnigeNamen.has(medewerkerKey) ? null : (medewerkerMap.get(medewerkerKey) ?? null);
    const isEigenaar = EIGENAREN.has(medewerkerKey);
    const begin = nederlandseDatumTijd(datum, begintijd);
    const einde = nederlandseDatumTijd(datum, eindtijd);
    const berekening = berekenGewerkteUren(begin, einde);
    const opgegevenHistorischUurloon = historischeUurlonen[medewerkerKey];
    const csvUurloon = kolom("Uurloon") >= 0 ? parseGetal(get("Uurloon")) : null;
    const uurloon = isEigenaar ? 0 : (csvUurloon != null ? csvUurloon : Number.isFinite(opgegevenHistorischUurloon) && opgegevenHistorischUurloon >= 0 ? opgegevenHistorischUurloon : medewerker?.uurloon == null ? null : Number(medewerker.uurloon));
    const gewerkteUren = bronUren;
    if (gewerkteUren == null || gewerkteUren < 0 || gewerkteUren > 24) throw new Error("Ongeldige bronuren op CSV-regel " + (index + 1) + ".");
    const loonkosten = uurloon == null ? null : Number((gewerkteUren * uurloon).toFixed(4));
    const bronTab = get("Bronblad") || "CSV";
    const bronCel = get("Broncel") || String(index + 1);
    output.push({
      medewerkerNaam: naam, medewerkerId: medewerker?.id ?? null, datum, begintijd, eindtijd,
      // De goedgekeurde historische bronuren zijn leidend. ERP-pauzeregels zijn uitsluitend een vergelijking.
      pauzeMinuten: 0, gewerkteUren,
      bronUren, verschilUren: bronUren == null ? null : Number((berekening.gewerkteUren - bronUren).toFixed(2)),
      erpPauzeMinuten: berekening.pauzeMinuten, erpBerekendeUren: berekening.gewerkteUren,
      kostenBronAfwijking: null, uurloon, loonkosten, isEigenaar,
      bronTab, bronRij: index + 1,
      importSleutel: [JAAR, week, medewerkerKey, datum, begintijd, eindtijd].join("|"),
    });
  }
  return output;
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
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".csv")) throw new Error("Selecteer het CSV-bestand (.csv).");
    if (!vestigingId) throw new Error("Selecteer een vestiging.");

    const vestiging = await prisma.vestiging.findUnique({
      where: { id: vestigingId },
      select: { id: true, naam: true, organisatieId: true },
    });
    if (!vestiging || !["nijmegen", "roermond"].some((naam) => vestiging.naam.toLowerCase().includes(naam)) || !(await isEigenaar(vestiging.organisatieId))) {
      return NextResponse.json({ error: "Deze historische import is uitsluitend beschikbaar voor Nijmegen en Roermond." }, { status: 403 });
    }
    const BATCH_ID = "historisch-2026-" + (vestiging.naam.toLowerCase().includes("roermond") ? "roermond" : "nijmegen") + "-week09-tm49";

    let historischeUurlonen: Record<string, number> = {};
    const ruweUurlonen = form.get("historischeUurlonen");
    if (typeof ruweUurlonen === "string" && ruweUurlonen.trim()) {
      const parsed = JSON.parse(ruweUurlonen);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Ongeldige lijst met historische uurlonen.");
      for (const [naam, waarde] of Object.entries(parsed)) {
        const bedrag = Number(waarde);
        if (!Number.isFinite(bedrag) || bedrag < 0 || bedrag > 1000) throw new Error("Ongeldig uurloon voor " + naam + ".");
        historischeUurlonen[normNaam(naam)] = bedrag;
      }
    }
    const regels = await parseBestand(file, vestigingId, historischeUurlonen);
    if (regels.length === 0) throw new Error("Geen diensten gevonden in week 9 t/m 49. Controleer het CSV-bestand.");
    const sleutels = regels.map((regel) => regel.importSleutel);
    const bestaand = await prisma.historischeDienst.findMany({
      where: { importSleutel: { in: sleutels } },
      select: { importSleutel: true },
    });
    const bestaandSet = new Set(bestaand.map((item) => item.importSleutel));
    const nieuw = regels.filter((regel) => !bestaandSet.has(regel.importSleutel));
    const verschillen = regels.filter((regel) => regel.verschilUren != null && Math.abs(regel.verschilUren) > 0.001);
    const totaalUren = regels.reduce((totaal, regel) => totaal + regel.gewerkteUren, 0);
    const totaalLoonkosten = regels.reduce((totaal, regel) => totaal + (regel.loonkosten ?? 0), 0);
    const ontbrekendeUurlonen = [...new Set(regels.filter((regel) => !regel.medewerkerId && !regel.isEigenaar && regel.uurloon == null).map((regel) => regel.medewerkerNaam))];

    if (mode === "preview") {
      return NextResponse.json({
        ok: true, vestiging: vestiging.naam, periode: "Week 9 t/m 49 (23 februari t/m 6 december 2026)",
        aantalDiensten: regels.length, aantalNieuw: nieuw.length, aantalDubbel: bestaand.length,
        totaalUren: Number(totaalUren.toFixed(2)), totaalLoonkosten: Number(totaalLoonkosten.toFixed(2)),
        aantalUrenVerschillen: verschillen.length, aantalKostenVerschillen: 0, regels,
        ontbrekendeUurlonen,
      });
    }
    if (mode !== "import") throw new Error("Ongeldige importmodus.");
    if (ontbrekendeUurlonen.length > 0) throw new Error("Vul eerst het historische uurloon in voor: " + ontbrekendeUurlonen.join(", ") + ".");
    // Afwijkingen met de standaard ERP-pauzeregels blokkeren de import niet:
    // historische bronuren zijn leidend en worden ongewijzigd opgeslagen.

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
        update: { aantalDiensten: bestaandeBatch.length, totaalUren: batchUren, totaalLoonkosten: batchKosten, status: "VOLTOOID" },
        create: {
          id: BATCH_ID, vestigingId, bronBestand: file.name, status: "VOLTOOID",
          aantalDiensten: bestaandeBatch.length, totaalUren: batchUren,
          totaalLoonkosten: batchKosten, aangemaaktDoorId: gebruiker.id,
        },
      });
      await tx.auditLog.create({
        data: {
          systeemGebruikerId: gebruiker.id, module: "HISTORISCHE_DIENSTEN",
          actie: "IMPORT_CSV_WEEK_9_TM_49", recordId: BATCH_ID,
          details: { nieuw: resultaat.count, totaal: bestaandeBatch.length, periode: "week-9-tm-49", omzetGewijzigd: false },
        },
      });
      return { nieuw: resultaat.count, totaal: bestaandeBatch.length, uren: batchUren, loonkosten: batchKosten };
    });

    return NextResponse.json({ ok: true, ...aangemaakt, batchId: BATCH_ID });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Import mislukt." }, { status: 400 });
  }
}
