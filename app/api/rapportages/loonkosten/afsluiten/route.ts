import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, isEigenaar } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { berekenGewerkteUren } from "@/lib/verloning/pauze";
import { berekenUniekeUrenPerInterval } from "@/lib/verloning/overlappendeUren";
import { begrensRapportageRegels } from "@/lib/contracturen/berekening";

function getISOWeek(datum: Date) {
  const d = new Date(Date.UTC(datum.getUTCFullYear(), datum.getUTCMonth(), datum.getUTCDate()));
  const dag = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dag);
  const jaar = d.getUTCFullYear();
  const eerste = new Date(Date.UTC(jaar, 0, 4));
  const eersteDag = eerste.getUTCDay() || 7;
  return { jaar, weeknummer: Math.ceil((((d.getTime() - eerste.getTime()) / 86400000) + eersteDag - 1) / 7) };
}

function datumVanLokaleBegintijd(begintijd: Date) {
  const delen = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(begintijd);
  const jaar = delen.find((d) => d.type === "year")?.value;
  const maand = delen.find((d) => d.type === "month")?.value;
  const dag = delen.find((d) => d.type === "day")?.value;
  return new Date(Date.UTC(Number(jaar), Number(maand) - 1, Number(dag)));
}

function dienstValtInWeek(dienst: { begintijd: Date }, jaar: number, weeknummer: number) {
  const iso = getISOWeek(datumVanLokaleBegintijd(dienst.begintijd));
  return iso.jaar === jaar && iso.weeknummer === weeknummer;
}

function uurloonVoorDienst(
  medewerker: {
    uurloon: unknown;
    loonperiodes: Array<{ uurloon: unknown; periodeStart: Date; periodeEinde: Date }>;
  },
  datum: Date,
) {
  const actief = medewerker.loonperiodes.find(
    (periode) => periode.periodeStart <= datum && periode.periodeEinde >= datum,
  );
  if (actief) return Number(actief.uurloon);
  if (medewerker.uurloon !== null) return Number(medewerker.uurloon);
  return null;
}

export async function POST(request: NextRequest) {
  try {
    const gebruiker = await getCurrentUser();
    if (!gebruiker || !(await isEigenaar())) {
      return NextResponse.json({ error: "Geen toegang." }, { status: 403 });
    }

    const body = await request.json();
    const vestigingId = typeof body.vestigingId === "string" ? body.vestigingId : "";
    const jaar = Number(body.jaar);
    const weeknummer = Number(body.weeknummer);
    const omzet = Number(body.omzet);
    const doelPercentage = Number(body.doelPercentage);

    const bevestigingen = body.bevestigingen;
    if (
      !bevestigingen ||
      bevestigingen.urenAkkoord !== true ||
      bevestigingen.planningDefinitief !== true ||
      bevestigingen.weekAfsluiten !== true
    ) {
      return NextResponse.json(
        { error: "Bevestig eerst alle drie de controlepunten voordat je de week afsluit." },
        { status: 400 },
      );
    }

    if (
      !vestigingId ||
      !Number.isInteger(jaar) ||
      !Number.isInteger(weeknummer) ||
      weeknummer < 1 ||
      weeknummer > 53
    ) {
      throw new Error("Ongeldige week.");
    }
    if (!Number.isFinite(omzet) || omzet < 0) {
      throw new Error("Omzet moet 0 of hoger zijn.");
    }
    if (!Number.isFinite(doelPercentage) || doelPercentage <= 0 || doelPercentage > 100) {
      throw new Error("Doelpercentage moet tussen 0 en 100 liggen.");
    }

    const week = await prisma.week.findUnique({
      where: {
        vestigingId_jaar_weeknummer: { vestigingId, jaar, weeknummer },
      },
      include: {
        vestiging: { select: { organisatieId: true } },
        diensten: {
          orderBy: { datum: "asc" },
          include: {
            bezetting: {
              where: {
                medewerkerId: { not: null },
                status: { not: "AFGEZEGD" },
              },
              include: {
                medewerker: {
                  select: {
                    id: true,
                    voornaam: true,
                    achternaam: true,
                    uurloon: true,
                    contractType: true,
                    contractUren: true,
                    loonperiodes: {
                      where: { actief: true },
                      select: { uurloon: true, periodeStart: true, periodeEinde: true },
                      orderBy: { periodeStart: "desc" },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!week) {
      throw new Error("Deze planningweek bestaat nog niet.");
    }

    if (week.status === "AFGESLOTEN") {
      return NextResponse.json(
        { error: "Deze planningweek is al afgesloten." },
        { status: 409 },
      );
    }

    const actueleWeekDiensten = week.diensten.filter((dienst) => dienstValtInWeek(dienst, jaar, weeknummer));

    if (!(await isEigenaar(week.vestiging.organisatieId))) {
      return NextResponse.json({ error: "Geen toegang tot deze vestiging." }, { status: 403 });
    }

    const [openBezetting, openRuilverzoek] = await Promise.all([
      prisma.dienstBezetting.findFirst({
        where: {
          dienst: { weekId: week.id },
          medewerkerId: null,
          status: "OPEN",
        },
        select: { id: true },
      }),
      prisma.ruilverzoek.findFirst({
        where: {
          status: { in: ["AANGEVRAAGD", "WACHT_OP_EIGENAAR"] },
          dienstBezetting: { dienst: { weekId: week.id } },
        },
        select: { id: true },
      }),
    ]);

    if (openBezetting) {
      return NextResponse.json(
        { error: "Vul of verwijder eerst alle open diensten voordat je de planningweek afsluit." },
        { status: 409 },
      );
    }

    if (openRuilverzoek) {
      return NextResponse.json(
        { error: "Beoordeel eerst alle open ruilverzoeken voordat je de planningweek afsluit." },
        { status: 409 },
      );
    }

    const urenPerBezetting = berekenUniekeUrenPerInterval(
      actueleWeekDiensten.flatMap((dienst) =>
        dienst.bezetting
          .filter((bezetting) => bezetting.medewerker)
          .map((bezetting) => ({
            id: bezetting.id,
            medewerkerId: bezetting.medewerker!.id,
            vestigingId,
            datum: dienst.datum,
            begintijd: dienst.begintijd,
            eindtijd: dienst.eindtijd,
          })),
      ),
      berekenGewerkteUren,
    );

    const regels = actueleWeekDiensten.flatMap((dienst) =>
      dienst.bezetting
        .filter((bezetting) => bezetting.medewerker)
        .map((bezetting) => {
          const medewerker = bezetting.medewerker!;
          const uren = urenPerBezetting.get(bezetting.id) ?? 0;
          const uurloon = uurloonVoorDienst(medewerker, dienst.datum);
          return {
            datum: dienst.datum.toISOString().slice(0, 10),
            medewerkerId: medewerker.id,
            medewerkerNaam: [medewerker.voornaam, medewerker.achternaam].filter(Boolean).join(" "),
            uren,
            uurloon,
            kosten: uurloon == null ? null : uren * uurloon,
            contractType: medewerker.contractType,
            contractUren: medewerker.contractUren == null ? null : Number(medewerker.contractUren),
          };
        }),
    );

    begrensRapportageRegels(regels);

    const dagenMap = new Map<string, { datum: string; uren: number; kosten: number; ontbrekendUurloon: number }>();
    const medewerkersMap = new Map<string, {
      medewerkerId: string;
      naam: string;
      uren: number;
      kosten: number;
      uurloon: number | null;
    }>();

    for (const regel of regels) {
      const dag = dagenMap.get(regel.datum) ?? {
        datum: regel.datum,
        uren: 0,
        kosten: 0,
        ontbrekendUurloon: 0,
      };
      dag.uren += regel.uren;
      if (regel.kosten == null) {
        dag.ontbrekendUurloon += regel.uren;
      } else {
        dag.kosten += regel.kosten;
      }
      dagenMap.set(regel.datum, dag);

      const medewerker = medewerkersMap.get(regel.medewerkerId) ?? {
        medewerkerId: regel.medewerkerId,
        naam: regel.medewerkerNaam,
        uren: 0,
        kosten: 0,
        uurloon: regel.uurloon,
      };
      medewerker.uren += regel.uren;
      if (regel.kosten != null) medewerker.kosten += regel.kosten;
      medewerkersMap.set(regel.medewerkerId, medewerker);
    }

    const dagen = Array.from(dagenMap.values()).sort((a, b) => a.datum.localeCompare(b.datum)).map((dag) => ({
      ...dag,
      gemiddeldUurloon: dag.uren - dag.ontbrekendUurloon > 0 ? dag.kosten / (dag.uren - dag.ontbrekendUurloon) : 0,
    }));
    const medewerkers = Array.from(medewerkersMap.values()).sort((a, b) => b.kosten - a.kosten);
    const totaalUren = regels.reduce((totaal, regel) => totaal + regel.uren, 0);
    const totaalKosten = regels.reduce((totaal, regel) => totaal + (regel.kosten ?? 0), 0);
    const urenMetLoon = regels.reduce((totaal, regel) => totaal + (regel.kosten == null ? 0 : regel.uren), 0);
    const gemiddeldUurloon = urenMetLoon ? totaalKosten / urenMetLoon : 0;
    const percentageOmzet = omzet > 0 ? (totaalKosten / omzet) * 100 : null;

    const diensten = actueleWeekDiensten.map((dienst) => ({
      datum: dienst.datum.toISOString(),
      begintijd: dienst.begintijd.toISOString(),
      eindtijd: dienst.eindtijd.toISOString(),
      pauzeMinuten: berekenGewerkteUren(dienst.begintijd, dienst.eindtijd).pauzeMinuten,
      medewerkers: dienst.bezetting
        .filter((bezetting) => bezetting.medewerker)
        .map((bezetting) => ({
          medewerkerId: bezetting.medewerker!.id,
          naam: [bezetting.medewerker!.voornaam, bezetting.medewerker!.achternaam].filter(Boolean).join(" "),
          uurloon: uurloonVoorDienst(bezetting.medewerker!, dienst.datum),
        })),
    }));

    const snapshot = {
      versie: 6,
      vastgelegdOp: new Date().toISOString(),
      dagen,
      medewerkers,
      diensten,
      ontbrekendUurloon: regels.filter((regel) => regel.kosten == null).length,
    };

    await prisma.$transaction(async (tx) => {
      const aangemaakteRegistratieIds: string[] = [];
      // Het afsluiten van een planningweek is het controlemoment voor de
      // geplande uren. Maak daarom voor iedere bezette dienst een
      // urenregistratie aan als die nog niet bestaat. Bestaande registraties
      // (ook DEFINITIEF/AFGEKEURD) worden nooit overschreven.
      const urenRegistraties = actueleWeekDiensten.flatMap((dienst) =>
        dienst.bezetting
          .filter((bezetting) => bezetting.medewerker)
          .map((bezetting) => {
            const berekening = berekenGewerkteUren(dienst.begintijd, dienst.eindtijd);
            return {
              dienstBezettingId: bezetting.id,
              medewerkerId: bezetting.medewerker!.id,
              vestigingId,
              datum: dienst.datum,
              taak: null,
              werkelijkeBegintijd: dienst.begintijd,
              werkelijkeEindtijd: dienst.eindtijd,
              pauzeMinuten: berekening.pauzeMinuten,
              gewerkteUren: berekening.gewerkteUren,
              status: "TE_CONTROLEREN",
            };
          }),
      );

      for (const registratie of urenRegistraties) {
        const bestaande = await tx.urenRegistratie.findUnique({
          where: { dienstBezettingId: registratie.dienstBezettingId },
          select: { status: true },
        });
        // Een bestaande registratie is niet door deze afsluiting aangemaakt;
        // laat die intact en neem haar niet op in de rollback-lijst.
        if (bestaande) continue;
        const aangemaakt = await tx.urenRegistratie.upsert({
          where: { dienstBezettingId: registratie.dienstBezettingId },
          create: registratie,
          update: {
            medewerkerId: registratie.medewerkerId,
            vestigingId: registratie.vestigingId,
            datum: registratie.datum,
            taak: registratie.taak,
            werkelijkeBegintijd: registratie.werkelijkeBegintijd,
            werkelijkeEindtijd: registratie.werkelijkeEindtijd,
            pauzeMinuten: registratie.pauzeMinuten,
            gewerkteUren: registratie.gewerkteUren,
            status: "TE_CONTROLEREN",
            gecontroleerdDoorId: null,
            gecontroleerdOp: null,
          },
        });
        aangemaakteRegistratieIds.push(aangemaakt.id);
      }

      await tx.loonkostenWeek.upsert({
        where: { weekId: week.id },
        update: {
          omzet,
          doelPercentage,
          totaalUren,
          totaalKosten,
          gemiddeldUurloon,
          percentageOmzet,
          snapshot: {
            ...snapshot,
            gegenereerdeUrenregistratieIds: aangemaakteRegistratieIds,
          },
          afgeslotenOp: new Date(),
          afgeslotenDoorId: gebruiker.id,
        },
        create: {
          weekId: week.id,
          omzet,
          doelPercentage,
          totaalUren,
          totaalKosten,
          gemiddeldUurloon,
          percentageOmzet,
          snapshot: {
            ...snapshot,
            gegenereerdeUrenregistratieIds: aangemaakteRegistratieIds,
          },
          afgeslotenOp: new Date(),
          afgeslotenDoorId: gebruiker.id,
        },
      });

      await tx.instelling.upsert({
        where: { sleutel: "loonkosten_doel_percentage" },
        update: {
          waarde: String(doelPercentage),
          omschrijving: "Maximaal gewenst percentage loonkosten van de omzet",
        },
        create: {
          sleutel: "loonkosten_doel_percentage",
          waarde: String(doelPercentage),
          omschrijving: "Maximaal gewenst percentage loonkosten van de omzet",
        },
      });

      await tx.week.update({
        where: { id: week.id },
        data: { status: "AFGESLOTEN" },
      });
    });

    return NextResponse.json({ ok: true, afgesloten: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Afsluiten mislukt." },
      { status: 400 },
    );
  }
}
