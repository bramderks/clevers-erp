import { NextResponse } from "next/server";

import {
  hasPermissionForVestiging,
  isEigenaar,
} from "@/lib/auth";
import { permissions } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

const TOEGESTANE_STATUSSEN = [
  "OPEN",
  "IN_PLANNING",
  "GEPUBLICEERD",
  "AFGESLOTEN",
] as const;

type PlanningStatus =
  (typeof TOEGESTANE_STATUSSEN)[number];

type ISOWeek = {
  jaar: number;
  weeknummer: number;
};

/*
 * ============================================================
 * DATUM / ISO-WEEK HELPERS
 * ============================================================
 */

function isGeldigeDatum(
  waarde: Date | null | undefined,
): waarde is Date {
  return (
    waarde instanceof Date &&
    !Number.isNaN(waarde.getTime())
  );
}

function beginVanISOWeek(
  jaar: number,
  weeknummer: number,
): Date {
  const datum = new Date(
    Date.UTC(jaar, 0, 4),
  );

  const dag =
    datum.getUTCDay() || 7;

  datum.setUTCDate(
    datum.getUTCDate() -
      dag +
      1 +
      (weeknummer - 1) * 7,
  );

  datum.setUTCHours(
    0,
    0,
    0,
    0,
  );

  return datum;
}

function eindeVanISOWeek(
  jaar: number,
  weeknummer: number,
): Date {
  const datum =
    beginVanISOWeek(
      jaar,
      weeknummer,
    );

  datum.setUTCDate(
    datum.getUTCDate() + 6,
  );

  datum.setUTCHours(
    23,
    59,
    59,
    999,
  );

  return datum;
}

/*
 * ============================================================
 * BESCHIKBAARHEIDSDEADLINE
 * ============================================================
 */

function berekenBeschikbaarheidDeadline(
  jaar: number,
  weeknummer: number,
): Date {
  const weekStart =
    beginVanISOWeek(
      jaar,
      weeknummer,
    );

  const deadline =
    new Date(weekStart);

  deadline.setUTCDate(
    deadline.getUTCDate() - 29,
  );

  deadline.setUTCHours(
    23,
    59,
    59,
    999,
  );

  return deadline;
}

/*
 * ============================================================
 * ISO-WEEK
 * ============================================================
 */

function isoWeekVanDatum(
  datum: Date,
): ISOWeek {
  const donderdag =
    new Date(
      Date.UTC(
        datum.getUTCFullYear(),
        datum.getUTCMonth(),
        datum.getUTCDate(),
      ),
    );

  const dag =
    donderdag.getUTCDay() || 7;

  donderdag.setUTCDate(
    donderdag.getUTCDate() +
      4 -
      dag,
  );

  const jaar =
    donderdag.getUTCFullYear();

  const eersteDonderdag =
    new Date(
      Date.UTC(jaar, 0, 4),
    );

  const eersteDag =
    eersteDonderdag.getUTCDay() ||
    7;

  eersteDonderdag.setUTCDate(
    eersteDonderdag.getUTCDate() +
      4 -
      eersteDag,
  );

  const verschil =
    donderdag.getTime() -
    eersteDonderdag.getTime();

  const weeknummer =
    1 +
    Math.round(
      verschil /
        (7 * 24 * 60 * 60 * 1000),
    );

  return {
    jaar,
    weeknummer,
  };
}

/*
 * ============================================================
 * SEIZOEN
 * ============================================================
 */

function genereerSeizoenWeken(
  seizoenStart: Date,
  seizoenEinde: Date,
): ISOWeek[] {
  const eersteWeek =
    isoWeekVanDatum(
      seizoenStart,
    );

  const laatsteWeek =
    isoWeekVanDatum(
      seizoenEinde,
    );

  const weken: ISOWeek[] = [];

  const huidige =
    beginVanISOWeek(
      eersteWeek.jaar,
      eersteWeek.weeknummer,
    );

  const einde =
    eindeVanISOWeek(
      laatsteWeek.jaar,
      laatsteWeek.weeknummer,
    );

  while (huidige <= einde) {
    weken.push(
      isoWeekVanDatum(huidige),
    );

    huidige.setUTCDate(
      huidige.getUTCDate() + 7,
    );
  }

  return weken;
}

function valtWeekBinnenSeizoen(
  week: ISOWeek,
  seizoenStart: Date,
  seizoenEinde: Date,
) {
  const weekStart =
    beginVanISOWeek(
      week.jaar,
      week.weeknummer,
    );

  const weekEinde =
    eindeVanISOWeek(
      week.jaar,
      week.weeknummer,
    );

  return (
    weekEinde >= seizoenStart &&
    weekStart <= seizoenEinde
  );
}

/*
 * ============================================================
 * SEIZOEN SYNCHRONISEREN
 * ============================================================
 */

async function synchroniseerSeizoen(
  vestigingId: string,
) {
  const vestiging =
    await prisma.vestiging.findUnique({
      where: {
        id: vestigingId,
      },

      select: {
        id: true,
        seizoenStart: true,
        seizoenEinde: true,
      },
    });

  if (!vestiging) {
    throw new Error(
      "Vestiging bestaat niet.",
    );
  }

  if (
    !isGeldigeDatum(
      vestiging.seizoenStart,
    ) ||
    !isGeldigeDatum(
      vestiging.seizoenEinde,
    )
  ) {
    return;
  }

  const seizoenStart =
    vestiging.seizoenStart;

  const seizoenEinde =
    vestiging.seizoenEinde;

  if (seizoenStart > seizoenEinde) {
    throw new Error(
      "De seizoenstart moet vóór de seizoeneinde liggen.",
    );
  }

  const seizoenWeken =
    genereerSeizoenWeken(
      seizoenStart,
      seizoenEinde,
    );

  if (seizoenWeken.length === 0) {
    return;
  }

  const bestaandeWeken =
    await prisma.week.findMany({
      where: {
        vestigingId,
      },

      select: {
        id: true,
        jaar: true,
        weeknummer: true,
        status: true,
        beschikbaarheidDeadline: true,
      },
    });

  const bestaandeSleutels =
    new Set(
      bestaandeWeken.map(
        (week) =>
          `${week.jaar}-${week.weeknummer}`,
      ),
    );

  const nieuweWeken =
    seizoenWeken.filter(
      (week) =>
        !bestaandeSleutels.has(
          `${week.jaar}-${week.weeknummer}`,
        ),
    );

  if (nieuweWeken.length > 0) {
    await prisma.week.createMany({
      data: nieuweWeken.map(
        (week) => ({
          vestigingId,
          jaar: week.jaar,
          weeknummer:
            week.weeknummer,
          status: "OPEN",
          beschikbaarheidDeadline:
            berekenBeschikbaarheidDeadline(
              week.jaar,
              week.weeknummer,
            ),
        }),
      ),

      skipDuplicates: true,
    });
  }

  const wekenZonderDeadline =
    bestaandeWeken.filter(
      (week) =>
        week.beschikbaarheidDeadline ===
        null,
    );

  for (const week of wekenZonderDeadline) {
    await prisma.week.update({
      where: {
        id: week.id,
      },

      data: {
        beschikbaarheidDeadline:
          berekenBeschikbaarheidDeadline(
            week.jaar,
            week.weeknummer,
          ),
      },
    });
  }

  const buitenSeizoen =
    bestaandeWeken.filter(
      (week) =>
        !valtWeekBinnenSeizoen(
          {
            jaar: week.jaar,
            weeknummer:
              week.weeknummer,
          },
          seizoenStart,
          seizoenEinde,
        ) &&
        week.status !==
          "AFGESLOTEN",
    );

  if (buitenSeizoen.length > 0) {
    await prisma.week.updateMany({
      where: {
        id: {
          in: buitenSeizoen.map(
            (week) => week.id,
          ),
        },
      },

      data: {
        status: "AFGESLOTEN",
      },
    });
  }
}

/*
 * ============================================================
 * PLANNING OPHALEN
 * ============================================================
 */

async function haalPlanningOp(
  vestigingId: string,
  jaar?: number,
  weeknummer?: number,
) {
  const vestigingVoorRechten = await prisma.vestiging.findUnique({
    where: { id: vestigingId },
    select: { organisatieId: true },
  });
  const magFinancieel = vestigingVoorRechten
    ? await isEigenaar(vestigingVoorRechten.organisatieId)
    : false;

  // Zorg dat ook weken met uitsluitend geïmporteerde historische diensten
  // als afgesloten week in het gewone planbord bestaan.
  const historischeDatums = await prisma.historischeDienst.findMany({
    where: { vestigingId, status: "GEWERKT" },
    select: { datum: true },
  });
  const historischeWeekMap = new Map<string, { jaar: number; weeknummer: number }>();
  for (const item of historischeDatums) {
    const iso = isoWeekVanDatum(item.datum);
    historischeWeekMap.set(`${iso.jaar}-${iso.weeknummer}`, iso);
  }
  const historischeWeekSleutels = Array.from(historischeWeekMap.values());
  if (historischeWeekSleutels.length > 0) {
    const bestaandeHistorischeWeken = await prisma.week.findMany({
      where: {
        vestigingId,
        OR: historischeWeekSleutels.map((item) => ({
          jaar: item.jaar,
          weeknummer: item.weeknummer,
        })),
      },
      select: { jaar: true, weeknummer: true },
    });
    const bestaandeSleutels = new Set(
      bestaandeHistorischeWeken.map((item) => `${item.jaar}-${item.weeknummer}`),
    );
    const ontbrekendeWeken = historischeWeekSleutels.filter(
      (item) => !bestaandeSleutels.has(`${item.jaar}-${item.weeknummer}`),
    );
    if (ontbrekendeWeken.length > 0) {
      await prisma.week.createMany({
        data: ontbrekendeWeken.map((item) => ({
          vestigingId,
          jaar: item.jaar,
          weeknummer: item.weeknummer,
          status: "AFGESLOTEN",
          beschikbaarheidDeadline: berekenBeschikbaarheidDeadline(item.jaar, item.weeknummer),
        })),
        skipDuplicates: true,
      });
    }
  }

  const weken = await prisma.week.findMany({
    where: {
      vestigingId,
      ...(magFinancieel ? {} : { status: "GEPUBLICEERD" }),
      ...(jaar !== undefined ? { jaar } : {}),
      ...(weeknummer !== undefined ? { weeknummer } : {}),
    },
    orderBy: [{ jaar: "desc" }, { weeknummer: "desc" }],
    include: {
      loonkostenWeek: true,
      diensten: {
        orderBy: [{ datum: "asc" }, { begintijd: "asc" }],
        include: {
          tags: {
            include: { tag: true },
            orderBy: { tag: { volgorde: "asc" } },
          },
          bezetting: {
            include: {
              urenregistratie: {
                select: {
                  gewerkteUren: true,
                },
              },
              medewerker: {
                select: {
                  id: true,
                  personeelsnummer: true,
                  aanhef: true,
                  voornaam: true,
                  tussenvoegsel: true,
                  achternaam: true,
                  uurloon: true,
                  loonperiodes: {
                    where: { actief: true },
                    select: {
                      uurloon: true,
                      periodeStart: true,
                      periodeEinde: true,
                    },
                    orderBy: { periodeStart: "desc" },
                  },
                  tags: {
                    include: { tag: true },
                    orderBy: { tag: { volgorde: "asc" } },
                  },
                },
              },
            },
            orderBy: { aangemaaktOp: "asc" },
          },
        },
      },
      beschikbaarheden: {
        orderBy: [{ datum: "asc" }, { begintijd: "asc" }],
      },
    },
  });

  const openBezettingIds = weken.flatMap((week) =>
    week.diensten.flatMap((dienst) =>
      dienst.bezetting
        .filter((bezetting) => bezetting.status === "OPEN" && !bezetting.medewerkerId)
        .map((bezetting) => bezetting.id),
    ),
  );

  const interessePerBezetting = new Map<string, number>();

  if (openBezettingIds.length > 0) {
    const interesses = await prisma.auditLog.groupBy({
      by: ["recordId"],
      where: {
        module: "PLANNING",
        actie: "INTERESSE_OPEN_DIENST",
        recordId: { in: openBezettingIds },
      },
      _count: { _all: true },
    });

    for (const interesse of interesses) {
      if (interesse.recordId) {
        interessePerBezetting.set(
          interesse.recordId,
          interesse._count._all,
        );
      }
    }
  }

  const jaren = weken.map((week) => week.jaar);
  const historischeDiensten = jaren.length > 0
    ? await prisma.historischeDienst.findMany({
        where: {
          vestigingId,
          status: "GEWERKT",
          datum: {
            gte: new Date(Date.UTC(Math.min(...jaren), 0, 1)),
            lt: new Date(Date.UTC(Math.max(...jaren) + 1, 0, 1)),
          },
        },
        orderBy: [{ datum: "asc" }, { begintijd: "asc" }],
        select: {
          id: true, medewerkerId: true, medewerkerNaam: true, datum: true, begintijd: true, eindtijd: true,
          pauzeMinuten: true, gewerkteUren: true, uurloon: true, loonkosten: true,
          isEigenaar: true,
        },
      })
    : [];

  return weken.map((week) => ({
    ...week,
    historischeDiensten: historischeDiensten
      .filter((dienst) => {
        const iso = isoWeekVanDatum(dienst.datum);
        if (iso.jaar !== week.jaar || iso.weeknummer !== week.weeknummer) return false;
        const naam = dienst.medewerkerNaam.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
        return !week.diensten.some((regulier) =>
          regulier.begintijd.getTime() === dienst.begintijd.getTime() &&
          regulier.eindtijd.getTime() === dienst.eindtijd.getTime() &&
          regulier.bezetting.some((bezetting) => {
            if (!bezetting.medewerker || bezetting.status === "AFGEZEGD") return false;
            const reguliereNaam = [bezetting.medewerker.voornaam, bezetting.medewerker.tussenvoegsel, bezetting.medewerker.achternaam]
              .filter(Boolean).join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
            return (dienst.medewerkerId != null && bezetting.medewerkerId === dienst.medewerkerId) || reguliereNaam === naam;
          })
        );
      })
      .map((dienst) => ({
        id: dienst.id,
        medewerkerNaam: dienst.medewerkerNaam,
        datum: dienst.datum.toISOString(),
        begintijd: dienst.begintijd.toISOString(),
        eindtijd: dienst.eindtijd.toISOString(),
        pauzeMinuten: dienst.pauzeMinuten,
        gewerkteUren: Number(dienst.gewerkteUren),
        ...(magFinancieel ? {
          uurloon: dienst.uurloon == null ? null : Number(dienst.uurloon),
          loonkosten: dienst.loonkosten == null ? null : Number(dienst.loonkosten),
          isEigenaar: dienst.isEigenaar,
        } : {}),
      })),
    loonkostenWeek: magFinancieel && week.loonkostenWeek
      ? {
          omzet: Number(week.loonkostenWeek.omzet),
          doelPercentage: Number(week.loonkostenWeek.doelPercentage),
        }
      : null,
    diensten: week.diensten.map((dienst) => ({
      ...dienst,
      bezetting: dienst.bezetting.map((bezetting) => ({
        ...bezetting,
        gewerkteUren: bezetting.urenregistratie
          ? Number(bezetting.urenregistratie.gewerkteUren)
          : null,
        medewerker: bezetting.medewerker
          ? {
              ...bezetting.medewerker,
              uurloon: uurloonVoorDienst(bezetting.medewerker, new Date(dienst.datum)),
              ...(magFinancieel
                ? { uurloon: uurloonVoorDienst(bezetting.medewerker, new Date(dienst.datum)) }
                : {}),
              ...(magFinancieel ? {} : { uurloon: undefined }),
              loonperiodes: undefined,
            }
          : null,
      })),
      openInteresseAantal: dienst.bezetting
        .filter((bezetting) => bezetting.status === "OPEN" && !bezetting.medewerkerId)
        .reduce(
          (totaal, bezetting) =>
            totaal + (interessePerBezetting.get(bezetting.id) ?? 0),
          0,
        ),
    })),
  }));
}

function uurloonVoorDienst(
  medewerker: {
    uurloon: unknown;
    loonperiodes: Array<{
      uurloon: unknown;
      periodeStart: Date;
      periodeEinde: Date;
    }>;
  },
  datum: Date,
) {
  const actief = medewerker.loonperiodes.find(
    (periode) =>
      periode.periodeStart <= datum &&
      periode.periodeEinde >= datum,
  );

  if (actief) {
    return Number(actief.uurloon);
  }

  if (medewerker.uurloon !== null) {
    return Number(medewerker.uurloon);
  }

  return null;
}

/*
 * ============================================================
 * GET
 * ============================================================
 */

export async function GET(
  request: Request,
) {
  try {
    const { searchParams } =
      new URL(request.url);

    const vestigingId =
      searchParams.get(
        "vestigingId",
      );

    const jaarParam =
      searchParams.get("jaar");

    const weeknummerParam =
      searchParams.get(
        "weeknummer",
      );

    if (!vestigingId) {
      return NextResponse.json(
        {
          fout:
            "vestigingId is verplicht.",
        },

        {
          status: 400,
        },
      );
    }

    const toegang =
      await hasPermissionForVestiging(
        permissions.planning.view,
        vestigingId,
      );

    if (!toegang) {
      return NextResponse.json(
        {
          fout:
            "Geen toegang tot deze planning.",
        },

        {
          status: 403,
        },
      );
    }

    const jaar =
      jaarParam !== null
        ? Number(jaarParam)
        : undefined;

    const weeknummer =
      weeknummerParam !== null
        ? Number(weeknummerParam)
        : undefined;

    if (
      (jaarParam !== null &&
        !Number.isInteger(jaar)) ||
      (weeknummerParam !== null &&
        !Number.isInteger(
          weeknummer,
        ))
    ) {
      return NextResponse.json(
        {
          fout:
            "Jaar en weeknummer moeten geldige getallen zijn.",
        },

        {
          status: 400,
        },
      );
    }

    if (
      weeknummer !== undefined &&
      (weeknummer < 1 ||
        weeknummer > 53)
    ) {
      return NextResponse.json(
        {
          fout:
            "Weeknummer moet tussen 1 en 53 liggen.",
        },

        {
          status: 400,
        },
      );
    }

    await synchroniseerSeizoen(
      vestigingId,
    );

    const weken =
      await haalPlanningOp(
        vestigingId,
        jaar,
        weeknummer,
      );

    return NextResponse.json(
      weken,
    );
  } catch (error) {
    console.error(
      "Fout bij ophalen planning:",
      error,
    );

    return NextResponse.json(
      {
        fout:
          error instanceof Error
            ? error.message
            : "De planning kon niet worden opgehaald.",
      },

      {
        status: 500,
      },
    );
  }
}

/*
 * ============================================================
 * POST
 * ============================================================
 */

export async function POST(
  request: Request,
) {
  try {
    const body =
      await request.json();

    const {
      vestigingId,
      jaar,
      weeknummer,
      status,
    } = body;

    if (
      typeof vestigingId !==
        "string" ||
      vestigingId.length === 0 ||
      !Number.isInteger(jaar) ||
      !Number.isInteger(
        weeknummer,
      )
    ) {
      return NextResponse.json(
        {
          fout:
            "vestigingId, jaar en weeknummer zijn verplicht.",
        },

        {
          status: 400,
        },
      );
    }

    const vestigingVoorRechten =
      await prisma.vestiging.findUnique({
        where: {
          id: vestigingId,
        },
        select: {
          organisatieId: true,
        },
      });

    const eigenaar =
      vestigingVoorRechten
        ? await isEigenaar(
            vestigingVoorRechten.organisatieId,
          )
        : false;

    if (!eigenaar) {
      return NextResponse.json(
        {
          fout:
            "Alleen de eigenaar kan een planningweek aanmaken.",
        },
        {
          status: 403,
        },
      );
    }

    const toegang =
      await hasPermissionForVestiging(
        permissions.planning.create,
        vestigingId,
      );

    if (!toegang) {
      return NextResponse.json(
        {
          fout:
            "Je hebt geen rechten om een planningweek aan te maken.",
        },

        {
          status: 403,
        },
      );
    }

    if (
      weeknummer < 1 ||
      weeknummer > 53
    ) {
      return NextResponse.json(
        {
          fout:
            "Weeknummer moet tussen 1 en 53 liggen.",
        },

        {
          status: 400,
        },
      );
    }

    if (
      status !== undefined &&
      !TOEGESTANE_STATUSSEN.includes(
        status as PlanningStatus,
      )
    ) {
      return NextResponse.json(
        {
          fout:
            "Ongeldige planningstatus.",
        },

        {
          status: 400,
        },
      );
    }

    const vestiging =
      await prisma.vestiging.findUnique({
        where: {
          id: vestigingId,
        },

        select: {
          id: true,
          organisatieId: true,
          seizoenStart: true,
          seizoenEinde: true,
        },
      });

    if (!vestiging) {
      return NextResponse.json(
        {
          fout:
            "Vestiging bestaat niet.",
        },

        {
          status: 404,
        },
      );
    }

    if (
      isGeldigeDatum(
        vestiging.seizoenStart,
      ) &&
      isGeldigeDatum(
        vestiging.seizoenEinde,
      )
    ) {
      if (
        vestiging.seizoenStart >
        vestiging.seizoenEinde
      ) {
        return NextResponse.json(
          {
            fout:
              "De seizoenstart moet vóór de seizoeneinde liggen.",
          },

          {
            status: 400,
          },
        );
      }

      const valtBinnen =
        valtWeekBinnenSeizoen(
          {
            jaar,
            weeknummer,
          },
          vestiging.seizoenStart,
          vestiging.seizoenEinde,
        );

      if (!valtBinnen) {
        return NextResponse.json(
          {
            fout:
              "Deze planningweek valt buiten het ingestelde seizoen.",
          },

          {
            status: 400,
          },
        );
      }
    }

    const beschikbaarheidDeadline =
      berekenBeschikbaarheidDeadline(
        jaar,
        weeknummer,
      );

    const bestaandeWeek =
      await prisma.week.findUnique({
        where: {
          vestigingId_jaar_weeknummer: {
            vestigingId,
            jaar,
            weeknummer,
          },
        },

        select: {
          id: true,
        },
      });

    if (bestaandeWeek) {
      return NextResponse.json(
        {
          fout:
            "Deze planningweek bestaat al.",
        },

        {
          status: 409,
        },
      );
    }

    const week =
      await prisma.week.create({
        data: {
          vestigingId,
          jaar,
          weeknummer,
          status:
            status ?? "OPEN",
          beschikbaarheidDeadline,
        },
      });

    return NextResponse.json(
      week,
      {
        status: 201,
      },
    );
  } catch (error) {
    console.error(
      "Fout bij aanmaken planningweek:",
      error,
    );

    return NextResponse.json(
      {
        fout:
          "De planningweek kon niet worden aangemaakt.",
      },

      {
        status: 500,
      },
    );
  }
}