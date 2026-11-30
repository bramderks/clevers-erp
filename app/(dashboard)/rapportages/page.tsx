import { redirect } from "next/navigation";
import { getCurrentUser, isEigenaar } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { berekenGewerkteUren } from "@/lib/verloning/pauze";
import LoonkostenRapport from "./LoonkostenRapport";

function getISOWeek(datum: Date) {
  const d = new Date(Date.UTC(datum.getFullYear(), datum.getMonth(), datum.getDate()));
  const dag = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dag);
  const jaar = d.getUTCFullYear();
  const eerste = new Date(Date.UTC(jaar, 0, 4));
  const eersteDag = eerste.getUTCDay() || 7;
  return {
    jaar,
    weeknummer: Math.ceil((((d.getTime() - eerste.getTime()) / 86400000) + eersteDag - 1) / 7),
  };
}

function datumVanLokaleBegintijd(begintijd: Date) {
  const delen = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Amsterdam",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(begintijd);
  const jaar = delen.find((d) => d.type === "year")?.value;
  const maand = delen.find((d) => d.type === "month")?.value;
  const dag = delen.find((d) => d.type === "day")?.value;
  return new Date(Date.UTC(Number(jaar), Number(maand) - 1, Number(dag)));
}

function dienstValtInWeek(dienst: { begintijd: Date }, jaar: number, weeknummer: number) {
  return datumValtInWeek(datumVanLokaleBegintijd(dienst.begintijd), jaar, weeknummer);
}

function normaliseerHistorischeNaam(naam: string) {
  return naam.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
}

function historischeDienstIsDubbel(
  historisch: { begintijd: Date; eindtijd: Date; medewerkerId: string | null; medewerkerNaam: string },
  reguliereDiensten: Array<{
    begintijd: Date | string;
    eindtijd: Date | string;
    medewerkers: Array<{ medewerkerId?: string | null; naam?: string | null }>;
  }>,
) {
  const start = new Date(historisch.begintijd).getTime();
  const einde = new Date(historisch.eindtijd).getTime();
  const naam = normaliseerHistorischeNaam(historisch.medewerkerNaam);
  return reguliereDiensten.some((dienst) => {
    if (new Date(dienst.begintijd).getTime() !== start || new Date(dienst.eindtijd).getTime() !== einde) return false;
    return dienst.medewerkers.some((medewerker) =>
      (historisch.medewerkerId != null && medewerker.medewerkerId === historisch.medewerkerId) ||
      (typeof medewerker.naam === "string" && normaliseerHistorischeNaam(medewerker.naam) === naam)
    );
  });
}

function datumValtInWeek(datum: Date, jaar: number, weeknummer: number) {
  const iso = getISOWeek(datum);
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

type Dag = {
  datum: string;
  uren: number;
  kosten: number;
  ontbrekendUurloon: number;
  gemiddeldUurloon?: number;
};

type DienstDetail = {
  datum: string;
  begintijd: string;
  eindtijd: string;
  medewerkers: { medewerkerId: string; naam: string; uurloon: number | null }[];
  pauzeMinuten: number;
};

type SeizoenWeek = {
  jaar: number;
  weeknummer: number;
  startDatum: string;
  afgesloten: boolean;
  omzet: number | null;
  verwachteOmzet: number | null;
  prognoseBron: "werkelijk" | "handmatig" | "vorig_seizoen_groei" | null;
};

type Medewerker = {
  medewerkerId: string;
  naam: string;
  uren: number;
  kosten: number;
  uurloon: number | null;
};

type RapportSnapshot = {
  versie?: number;
  vastgelegdOp?: string;
  dagen?: Dag[];
  medewerkers?: Medewerker[];
  ontbrekendUurloon?: number;
  diensten?: DienstDetail[];
};

type RapportBron = {
  omzet: number;
  doelPercentage: number;
  totaalUren: number;
  totaalKosten: number;
  gemiddeldUurloon: number;
  percentageOmzet: number | null;
  ontbrekendUurloon: number;
  dagen: Dag[];
  medewerkers: Medewerker[];
  diensten: DienstDetail[];
  afgeslotenOp: string | null;
  snapshotVersie?: number;
};

function uitSnapshot(loonkosten: {
  omzet: unknown;
  doelPercentage: unknown;
  totaalUren: unknown;
  totaalKosten: unknown;
  gemiddeldUurloon: unknown;
  percentageOmzet: unknown;
  snapshot: unknown;
  afgeslotenOp: Date | null;
}): RapportBron | null {
  if (!loonkosten.afgeslotenOp || !loonkosten.snapshot || typeof loonkosten.snapshot !== "object") {
    return null;
  }

  const snapshot = loonkosten.snapshot as RapportSnapshot;
  // Snapshots van vóór versie 5 zijn gemaakt vóór de definitieve rapportage- en pauzelogica.
  // Gebruik die niet meer als historische bron; de pagina berekent dan opnieuw vanuit de actuele diensten van de week.
  if ((snapshot.versie ?? 0) < 5) return null;
  if (!Array.isArray(snapshot.dagen) || !Array.isArray(snapshot.medewerkers)) {
    return null;
  }

  return {
    omzet: Number(loonkosten.omzet),
    doelPercentage: Number(loonkosten.doelPercentage),
    totaalUren: Number(loonkosten.totaalUren),
    totaalKosten: Number(loonkosten.totaalKosten),
    gemiddeldUurloon: Number(loonkosten.gemiddeldUurloon),
    percentageOmzet: loonkosten.percentageOmzet == null ? null : Number(loonkosten.percentageOmzet),
    ontbrekendUurloon: Number(snapshot.ontbrekendUurloon ?? 0),
    dagen: snapshot.dagen,
    medewerkers: snapshot.medewerkers,
    diensten: snapshot.diensten ?? [],
    afgeslotenOp: loonkosten.afgeslotenOp.toISOString(),
    snapshotVersie: snapshot.versie ?? 0,
  };
}

export default async function RapportagesPage({
  searchParams,
}: {
  searchParams: Promise<{ vestiging?: string; jaar?: string; week?: string }>;
}) {
  const gebruiker = await getCurrentUser();
  if (!gebruiker) redirect("/login");
  if (!(await isEigenaar())) redirect("/dashboard");

  const params = await searchParams;
  const huidig = getISOWeek(new Date());
  const jaar = Number.isInteger(Number(params.jaar)) ? Number(params.jaar) : huidig.jaar;
  const weeknummer = Number.isInteger(Number(params.week)) ? Number(params.week) : huidig.weeknummer;

  const vestigingen = await prisma.vestiging.findMany({
    where: { actief: true },
    select: { id: true, naam: true, seizoenStart: true, seizoenEinde: true },
    orderBy: { naam: "asc" },
  });

  const vestigingId =
    params.vestiging && vestigingen.some((v) => v.id === params.vestiging)
      ? params.vestiging
      : vestigingen[0]?.id;

  const week = vestigingId
    ? await prisma.week.findUnique({
        where: {
          vestigingId_jaar_weeknummer: { vestigingId, jaar, weeknummer },
        },
        include: {
          loonkostenWeek: true,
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
      })
    : null;

  const globaleInstelling = await prisma.instelling.findUnique({
    where: { sleutel: "loonkosten_doel_percentage" },
  });
  const globaalDoel = globaleInstelling ? Number(globaleInstelling.waarde) : 20;
  const opgeslagenBron = week?.loonkostenWeek ? uitSnapshot(week.loonkostenWeek) : null;
  const actueleWeekDiensten = (week?.diensten ?? []).filter((dienst) => dienstValtInWeek(dienst, jaar, weeknummer));

  // Een afgesloten snapshot mag alleen worden gebruikt zolang de actuele planning
  // nog dezelfde uren bevat. Dit is belangrijk omdat diensten na afsluiten nog
  // kunnen worden aangepast. Zonder deze controle bleef een oude snapshot, zoals
  // de 14 uur van Jayro, de actuele planning overschrijven.
  const actueleUrenPerMedewerker = new Map<string, number>();
  const contractInfoPerMedewerker = new Map<string, { contractType: string | null; contractUren: number | null }>();
  for (const dienst of actueleWeekDiensten) {
    const uren = berekenGewerkteUren(dienst.begintijd, dienst.eindtijd).gewerkteUren;
    for (const bezetting of dienst.bezetting) {
      if (!bezetting.medewerker) continue;
      contractInfoPerMedewerker.set(bezetting.medewerker.id, {
        contractType: bezetting.medewerker.contractType,
        contractUren: bezetting.medewerker.contractUren == null ? null : Number(bezetting.medewerker.contractUren),
      });
      actueleUrenPerMedewerker.set(
        bezetting.medewerker.id,
        (actueleUrenPerMedewerker.get(bezetting.medewerker.id) ?? 0) + uren,
      );
    }
  }

  const actueleRapportageUrenPerMedewerker = new Map<string, number>();
  for (const [medewerkerId, uren] of actueleUrenPerMedewerker) {
    const contract = contractInfoPerMedewerker.get(medewerkerId);
    actueleRapportageUrenPerMedewerker.set(medewerkerId,
      contract?.contractType === "VAST" && contract.contractUren !== null
        ? Math.min(uren, Math.max(0, contract.contractUren))
        : uren,
    );
  }

  const urenVoorSnapshotVergelijking = (opgeslagenBron?.snapshotVersie ?? 0) >= 6
    ? actueleRapportageUrenPerMedewerker
    : actueleUrenPerMedewerker;

  const snapshotHeeftVerkeerdeWeekdiensten = Boolean(
    opgeslagenBron?.diensten.some((dienst) => !dienstValtInWeek({ begintijd: new Date(dienst.begintijd) }, jaar, weeknummer)),
  );
  const snapshotHeeftVerouderdeUren = Boolean(
    opgeslagenBron &&
    (
      opgeslagenBron.medewerkers.some(
        (medewerker) =>
          Math.abs((urenVoorSnapshotVergelijking.get(medewerker.medewerkerId) ?? 0) - medewerker.uren) > 0.001,
      ) ||
      Array.from(actueleUrenPerMedewerker.keys()).some(
        (medewerkerId) => !opgeslagenBron.medewerkers.some((medewerker) => medewerker.medewerkerId === medewerkerId),
      )
    ),
  );
  const bruikbareSnapshot =
    snapshotHeeftVerkeerdeWeekdiensten || snapshotHeeftVerouderdeUren ? null : opgeslagenBron;

  let bron: RapportBron;

  if (bruikbareSnapshot) {
    bron = bruikbareSnapshot;
  } else {
    const regels = actueleWeekDiensten.flatMap((dienst) =>
      dienst.bezetting
        .filter((b) => b.medewerker)
        .map((b) => {
          const m = b.medewerker!;
          const uren = berekenGewerkteUren(dienst.begintijd, dienst.eindtijd).gewerkteUren;
          const uurloon = uurloonVoorDienst(m, dienst.datum);
          return {
            datum: dienst.datum.toISOString(),
            medewerkerId: m.id,
            medewerkerNaam: [m.voornaam, m.achternaam].join(" "),
            uren,
            uurloon,
            kosten: uurloon == null ? null : uren * uurloon,
          };
        }),
    );

    const dagenMap = new Map<string, Dag>();
    const medewerkersMap = new Map<string, Medewerker>();

    for (const r of regels) {
      const dag = r.datum.slice(0, 10);
      const d = dagenMap.get(dag) ?? { datum: dag, uren: 0, kosten: 0, ontbrekendUurloon: 0 };
      d.uren += r.uren;
      if (r.kosten == null) d.ontbrekendUurloon += r.uren;
      else d.kosten += r.kosten;
      dagenMap.set(dag, d);

      const m = medewerkersMap.get(r.medewerkerId) ?? {
        medewerkerId: r.medewerkerId,
        naam: r.medewerkerNaam,
        uren: 0,
        kosten: 0,
        uurloon: r.uurloon,
      };
      m.uren += r.uren;
      if (r.kosten != null) m.kosten += r.kosten;
      medewerkersMap.set(r.medewerkerId, m);
    }

    const dagen = Array.from(dagenMap.values()).sort((a, b) => a.datum.localeCompare(b.datum));
    for (const d of dagen) {
      d.gemiddeldUurloon = d.uren - d.ontbrekendUurloon > 0 ? d.kosten / (d.uren - d.ontbrekendUurloon) : 0;
    }
    const medewerkers = Array.from(medewerkersMap.values()).sort((a, b) => b.kosten - a.kosten);
    const totaalUren = regels.reduce((t, r) => t + r.uren, 0);
    const totaalKosten = regels.reduce((t, r) => t + (r.kosten ?? 0), 0);
    const urenMetLoon = regels.reduce((t, r) => t + (r.kosten == null ? 0 : r.uren), 0);
    const gemiddeldUurloon = urenMetLoon ? totaalKosten / urenMetLoon : 0;
    const omzet = week?.loonkostenWeek ? Number(week.loonkostenWeek.omzet) : 0;
    const doelPercentage = week?.loonkostenWeek ? Number(week.loonkostenWeek.doelPercentage) : globaalDoel;

    bron = {
      omzet,
      doelPercentage,
      totaalUren,
      totaalKosten,
      gemiddeldUurloon,
      percentageOmzet: omzet > 0 ? (totaalKosten / omzet) * 100 : null,
      ontbrekendUurloon: regels.filter((r) => r.kosten == null).length,
      dagen,
      medewerkers,
      diensten: actueleWeekDiensten.map((dienst) => ({
        datum: dienst.datum.toISOString(),
        begintijd: dienst.begintijd.toISOString(),
        eindtijd: dienst.eindtijd.toISOString(),
        pauzeMinuten: berekenGewerkteUren(dienst.begintijd, dienst.eindtijd).pauzeMinuten,
        medewerkers: dienst.bezetting.filter((b) => b.medewerker).map((b) => ({
          medewerkerId: b.medewerker!.id,
          naam: [b.medewerker!.voornaam, b.medewerker!.achternaam].filter(Boolean).join(" "),
          uurloon: uurloonVoorDienst(b.medewerker!, dienst.datum),
        })),
      })),
      afgeslotenOp: null,
    };
  }

  // Voeg de geïmporteerde archiefdiensten toe aan de reguliere weekrapportage.
  // Uurloon en loonkosten komen uit de historische momentopname en worden nooit
  // opnieuw berekend met het actuele medewerkercontract.
  if (vestigingId) {
    const vierdeJanuari = new Date(Date.UTC(jaar, 0, 4));
    const weekDag = vierdeJanuari.getUTCDay() || 7;
    const startHistorischeWeek = new Date(Date.UTC(jaar, 0, 4 - weekDag + 1 + (weeknummer - 1) * 7));
    const eindeHistorischeWeek = new Date(startHistorischeWeek);
    eindeHistorischeWeek.setUTCDate(eindeHistorischeWeek.getUTCDate() + 7);
    const historischeDiensten = await prisma.historischeDienst.findMany({
      where: {
        vestigingId,
        datum: { gte: startHistorischeWeek, lt: eindeHistorischeWeek },
        status: "GEWERKT",
      },
      orderBy: [{ datum: "asc" }, { begintijd: "asc" }],
      select: {
        id: true, medewerkerId: true, medewerkerNaam: true, datum: true,
        begintijd: true, eindtijd: true, pauzeMinuten: true, gewerkteUren: true,
        uurloon: true, loonkosten: true,
      },
    });

    const reguliereDienstenVoorDeduplicatie = [
      ...bron.diensten.map((dienst) => ({
        begintijd: dienst.begintijd,
        eindtijd: dienst.eindtijd,
        medewerkers: dienst.medewerkers,
      })),
      ...actueleWeekDiensten.map((dienst) => ({
        begintijd: dienst.begintijd,
        eindtijd: dienst.eindtijd,
        medewerkers: dienst.bezetting.filter((b) => b.medewerker).map((b) => ({
          medewerkerId: b.medewerkerId,
          naam: [b.medewerker!.voornaam, b.medewerker!.tussenvoegsel, b.medewerker!.achternaam].filter(Boolean).join(" "),
        })),
      })),
    ];
    for (const dienst of historischeDiensten) {
      if (historischeDienstIsDubbel(dienst, reguliereDienstenVoorDeduplicatie)) continue;
      const medewerkerId = dienst.medewerkerId ?? "historisch:" + dienst.id;
      const dienstUren = Number(dienst.gewerkteUren);
      const dienstKosten = dienst.loonkosten == null ? null : Number(dienst.loonkosten);
      const dagSleutel = dienst.datum.toISOString().slice(0, 10);
      const dag = bron.dagen.find((item) => item.datum.slice(0, 10) === dagSleutel);
      if (dag) {
        dag.uren += dienstUren;
        if (dienstKosten == null) dag.ontbrekendUurloon += dienstUren;
        else dag.kosten += dienstKosten;
      } else {
        bron.dagen.push({
          datum: dagSleutel, uren: dienstUren, kosten: dienstKosten ?? 0,
          ontbrekendUurloon: dienstKosten == null ? dienstUren : 0,
        });
      }

      const medewerker = bron.medewerkers.find((item) => item.medewerkerId === medewerkerId);
      if (medewerker) {
        medewerker.uren += dienstUren;
        if (dienstKosten != null) medewerker.kosten += dienstKosten;
      } else {
        bron.medewerkers.push({
          medewerkerId, naam: dienst.medewerkerNaam, uren: dienstUren,
          kosten: dienstKosten ?? 0, uurloon: dienst.uurloon == null ? null : Number(dienst.uurloon),
        });
      }

      bron.diensten.push({
        datum: dienst.datum.toISOString(),
        begintijd: dienst.begintijd.toISOString(),
        eindtijd: dienst.eindtijd.toISOString(),
        pauzeMinuten: dienst.pauzeMinuten,
        medewerkers: [{
          medewerkerId, naam: dienst.medewerkerNaam,
          uurloon: dienst.uurloon == null ? null : Number(dienst.uurloon),
        }],
      });
      bron.totaalUren += dienstUren;
      if (dienstKosten == null) bron.ontbrekendUurloon += 1;
      else bron.totaalKosten += dienstKosten;
    }
    bron.dagen.sort((a, b) => a.datum.localeCompare(b.datum));
    for (const dag of bron.dagen) {
      dag.gemiddeldUurloon = dag.uren - dag.ontbrekendUurloon > 0 ? dag.kosten / (dag.uren - dag.ontbrekendUurloon) : 0;
    }
    bron.medewerkers.sort((a, b) => b.kosten - a.kosten);
    bron.diensten.sort((a, b) => a.begintijd.localeCompare(b.begintijd));
    bron.gemiddeldUurloon = bron.totaalUren > 0 ? bron.totaalKosten / bron.totaalUren : 0;
    bron.percentageOmzet = bron.omzet > 0 ? (bron.totaalKosten / bron.omzet) * 100 : null;
  }

  const vorigeWeek = vestigingId
    ? await prisma.week.findUnique({
        where: {
          vestigingId_jaar_weeknummer: {
            vestigingId,
            jaar: jaar - 1,
            weeknummer,
          },
        },
        include: { loonkostenWeek: true },
      })
    : null;

  const vorigeSeizoen = vorigeWeek?.loonkostenWeek
    ? uitSnapshot(vorigeWeek.loonkostenWeek)
    : null;

  const gekozenVestiging = vestigingen.find((v) => v.id === vestigingId);
  const seizoenStart = gekozenVestiging?.seizoenStart;
  const seizoenEinde = gekozenVestiging?.seizoenEinde;

  function weekStart(jaarNummer: number, weekNummer: number) {
    const vierdeJanuari = new Date(Date.UTC(jaarNummer, 0, 4));
    const dag = vierdeJanuari.getUTCDay() || 7;
    const maandag = new Date(vierdeJanuari);
    maandag.setUTCDate(vierdeJanuari.getUTCDate() - dag + 1 + (weekNummer - 1) * 7);
    return maandag;
  }

  const seizoenWeken: SeizoenWeek[] = [];
  if (vestigingId && seizoenStart && seizoenEinde) {
    const startJaar = seizoenStart.getUTCFullYear();
    const eindJaar = seizoenEinde.getUTCFullYear();
    const alleWeken = await prisma.week.findMany({
      where: { vestigingId, jaar: { gte: startJaar, lte: eindJaar } },
      orderBy: [{ jaar: "asc" }, { weeknummer: "asc" }],
      select: { jaar: true, weeknummer: true, status: true, loonkostenWeek: { select: { omzet: true } } },
    });

    for (const w of alleWeken) {
      const start = weekStart(w.jaar, w.weeknummer);
      if (start < seizoenStart || start > seizoenEinde) continue;
      seizoenWeken.push({
        jaar: w.jaar,
        weeknummer: w.weeknummer,
        startDatum: start.toISOString(),
        afgesloten: w.status === "AFGESLOTEN" && w.loonkostenWeek != null,
        omzet: w.loonkostenWeek ? Number(w.loonkostenWeek.omzet) : null,
        verwachteOmzet: null,
        prognoseBron: null,
      });
    }
  }

  const vorigSeizoenWeken = seizoenWeken.length
    ? await prisma.week.findMany({
        where: {
          vestigingId,
          OR: seizoenWeken.map((w) => ({ jaar: w.jaar - 1, weeknummer: w.weeknummer })),
        },
        select: { jaar: true, weeknummer: true, status: true, loonkostenWeek: { select: { omzet: true } } },
      })
    : [];

  const tweeSeizoenenTerugWeken = seizoenWeken.length
    ? await prisma.week.findMany({
        where: {
          vestigingId,
          OR: seizoenWeken.map((w) => ({ jaar: w.jaar - 2, weeknummer: w.weeknummer })),
        },
        select: { jaar: true, weeknummer: true, status: true, loonkostenWeek: { select: { omzet: true } } },
      })
    : [];

  const vorigSeizoenMap = new Map(
    vorigSeizoenWeken.map((w) => [
      `${w.jaar}-${w.weeknummer}`,
      {
        omzet: w.loonkostenWeek ? Number(w.loonkostenWeek.omzet) : null,
        afgesloten: w.status === "AFGESLOTEN" && w.loonkostenWeek != null,
      },
    ]),
  );

  const tweeSeizoenenMap = new Map(
    tweeSeizoenenTerugWeken.map((w) => [
      `${w.jaar}-${w.weeknummer}`,
      w.loonkostenWeek ? Number(w.loonkostenWeek.omzet) : null,
    ]),
  );

  // De prognose voor toekomstige weken volgt de gemiddelde week-op-week
  // seizoen-op-seizoen groei van het vorige seizoen t.o.v. het seizoen daarvoor.
  const groeipercentages: number[] = [];
  for (const vorig of vorigSeizoenWeken) {
    if (vorig.status !== "AFGESLOTEN" || !vorig.loonkostenWeek) continue;
    const vorigBedrag = Number(vorig.loonkostenWeek.omzet);
    const tweeTerug = tweeSeizoenenMap.get(`${vorig.jaar - 1}-${vorig.weeknummer}`);
    if (tweeTerug != null && tweeTerug > 0 && vorigBedrag > 0) {
      groeipercentages.push((vorigBedrag / tweeTerug) - 1);
    }
  }
  const gemiddeldeSeizoensgroei = groeipercentages.length
    ? groeipercentages.reduce((t, g) => t + g, 0) / groeipercentages.length
    : null;

  const seizoenWekenMetPrognose = seizoenWeken.map((w) => {
    const vorig = vorigSeizoenMap.get(`${w.jaar - 1}-${w.weeknummer}`);
    const werkelijk = w.afgesloten ? w.omzet : null;
    const handmatig = !w.afgesloten && w.omzet != null ? w.omzet : null;
    const automatisch = !w.afgesloten && handmatig == null && vorig?.omzet != null && gemiddeldeSeizoensgroei != null
      ? vorig.omzet * (1 + gemiddeldeSeizoensgroei)
      : null;

    return {
      ...w,
      verwachteOmzet: werkelijk ?? handmatig ?? automatisch,
      prognoseBron: werkelijk != null
        ? "werkelijk" as const
        : handmatig != null
          ? "handmatig" as const
          : automatisch != null
            ? "vorig_seizoen_groei" as const
            : null,
    };
  });

  const seizoenOmzetAfgesloten = seizoenWekenMetPrognose.filter((w) => w.afgesloten).reduce((t, w) => t + (w.omzet ?? 0), 0);
  const seizoenOmzetVerwacht = seizoenWekenMetPrognose.reduce((t, w) => t + (w.verwachteOmzet ?? 0), 0);
  const vorigSeizoenOmzet = vorigSeizoenWeken.filter((w) => w.status === "AFGESLOTEN" && w.loonkostenWeek != null).reduce((t, w) => t + (Number(w.loonkostenWeek?.omzet) || 0), 0);

  return (
    <main className="space-y-6">
      <div>
        <p className="text-sm font-medium text-slate-500">Eigenaar · Rapportage</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Loonkosten</h1>
        <p className="mt-1 text-sm text-slate-600">
          Geplande personeelskosten per week, met een vaste historische afsluiting.
        </p>
      </div>

      <LoonkostenRapport
        vestigingen={vestigingen}
        vestigingId={vestigingId ?? ""}
        jaar={jaar}
        weeknummer={weeknummer}
        weekBestaat={Boolean(week)}
        weekId={week?.id ?? null}
        weekStatus={week?.status ?? null}
        afgeslotenOp={bron.afgeslotenOp}
        omzet={bron.omzet}
        doelPercentage={bron.doelPercentage}
        percentageOmzet={bron.percentageOmzet}
        totaalUren={bron.totaalUren}
        totaalKosten={bron.totaalKosten}
        gemiddeldUurloon={bron.gemiddeldUurloon}
        ontbrekendUurloon={bron.ontbrekendUurloon}
        dagen={bron.dagen}
        medewerkers={bron.medewerkers}
        diensten={bron.diensten}
        seizoenWeken={seizoenWekenMetPrognose}
        vorigSeizoenMap={seizoenWeken.map((w) => ({
          key: `${w.jaar}-${w.weeknummer}`,
          ...(vorigSeizoenMap.get(`${w.jaar - 1}-${w.weeknummer}`) ?? { omzet: null, afgesloten: false }),
        }))}
        seizoenOmzetAfgesloten={seizoenOmzetAfgesloten}
        seizoenOmzetVerwacht={seizoenOmzetVerwacht}
        gemiddeldeSeizoensgroei={gemiddeldeSeizoensgroei}
        vorigSeizoenOmzet={vorigSeizoenOmzet}
        seizoenStart={seizoenStart?.toISOString() ?? null}
        seizoenEinde={seizoenEinde?.toISOString() ?? null}
        vorigeSeizoen={vorigeSeizoen}
      />
    </main>
  );
}
