import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isEigenaar } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(request: NextRequest) {
  try {
    const gebruiker = await getCurrentUser();
    if (!gebruiker || !(await isEigenaar())) {
      return NextResponse.json({ error: "Geen toegang." }, { status: 403 });
    }

    const body = await request.json();
    const vestigingId = typeof body.vestigingId === "string" ? body.vestigingId : "";
    const jaar = Number(body.jaar);
    const weeknummers = Array.isArray(body.weeknummers)
      ? [...new Set(body.weeknummers.map(Number))]
      : [];
    const bevestigingen = body.bevestigingen;

    if (!vestigingId || !Number.isInteger(jaar) || jaar < 2020 || jaar > 2100 ||
      weeknummers.length === 0 || weeknummers.some((week) => !Number.isInteger(week) || week < 1 || week > 53)) {
      return NextResponse.json({ error: "Selecteer een geldige vestiging, een jaar en minimaal één geldige week." }, { status: 400 });
    }
    if (!bevestigingen || bevestigingen.urenAkkoord !== true ||
      bevestigingen.planningDefinitief !== true || bevestigingen.weekAfsluiten !== true) {
      return NextResponse.json({ error: "Bevestig eerst alle drie de controlepunten." }, { status: 400 });
    }

    const weekRecords = await prisma.week.findMany({
      where: { vestigingId, jaar, weeknummer: { in: weeknummers } },
      include: { vestiging: { select: { organisatieId: true } }, loonkostenWeek: true },
      orderBy: { weeknummer: "asc" },
    });

    const resultaten: { weeknummer: number; ok: boolean; melding: string }[] = [];
    const gevonden = new Set(weekRecords.map((week) => week.weeknummer));

    for (const weeknummer of weeknummers) {
      const week = weekRecords.find((item) => item.weeknummer === weeknummer);
      if (!week) {
        resultaten.push({ weeknummer, ok: false, melding: "Planningweek bestaat niet voor deze vestiging." });
        continue;
      }
      if (!(await isEigenaar(week.vestiging.organisatieId))) {
        resultaten.push({ weeknummer, ok: false, melding: "Geen toegang tot deze vestiging." });
        continue;
      }
      if (week.status === "AFGESLOTEN" || week.loonkostenWeek?.afgeslotenOp) {
        resultaten.push({ weeknummer, ok: false, melding: "Was al afgesloten." });
        continue;
      }
      if (!week.loonkostenWeek) {
        resultaten.push({ weeknummer, ok: false, melding: "Sla eerst de omzet en norm van deze week op in het rapport." });
        continue;
      }

      const response = await fetch(new URL("/api/rapportages/loonkosten/afsluiten", request.url), {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: request.headers.get("cookie") ?? "" },
        body: JSON.stringify({
          vestigingId,
          jaar,
          weeknummer,
          omzet: Number(week.loonkostenWeek.omzet),
          doelPercentage: Number(week.loonkostenWeek.doelPercentage),
          bevestigingen,
        }),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      resultaten.push({
        weeknummer,
        ok: response.ok,
        melding: response.ok ? "Succesvol afgesloten." : (data.error || "Afsluiten geblokkeerd."),
      });
    }

    return NextResponse.json({
      ok: resultaten.every((resultaat) => resultaat.ok),
      afgesloten: resultaten.filter((resultaat) => resultaat.ok).length,
      overgeslagen: resultaten.filter((resultaat) => !resultaat.ok).length,
      resultaten,
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Bulkafsluiting mislukt." }, { status: 400 });
  }
}
