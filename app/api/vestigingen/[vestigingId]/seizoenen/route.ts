import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ vestigingId: string }> };

async function eigenaarVoorVestiging(vestigingId: string) {
  const gebruiker = await getCurrentUser();
  if (!gebruiker?.actief) return false;
  const vestiging = await prisma.vestiging.findUnique({
    where: { id: vestigingId },
    select: { organisatieId: true },
  });
  return Boolean(vestiging && gebruiker.organisaties.some((relatie) =>
    relatie.actief && relatie.organisatie.actief &&
    relatie.organisatieId === vestiging.organisatieId &&
    relatie.rol.naam.toLowerCase() === "eigenaar"
  ));
}

function parseDatum(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [jaar, maand, dag] = value.split("-").map(Number);
  const datum = new Date(Date.UTC(jaar, maand - 1, dag));
  return datum.getUTCFullYear() === jaar && datum.getUTCMonth() === maand - 1 && datum.getUTCDate() === dag
    ? datum : null;
}

export async function GET(_: NextRequest, context: Context) {
  const { vestigingId } = await context.params;
  if (!(await eigenaarVoorVestiging(vestigingId))) {
    return NextResponse.json({ error: "Geen toegang tot deze vestiging." }, { status: 403 });
  }
  const seizoenen = await prisma.vestigingSeizoen.findMany({
    where: { vestigingId },
    orderBy: { jaar: "asc" },
  });
  return NextResponse.json(seizoenen);
}

export async function PUT(request: NextRequest, context: Context) {
  const { vestigingId } = await context.params;
  if (!(await eigenaarVoorVestiging(vestigingId))) {
    return NextResponse.json({ error: "Geen toegang tot deze vestiging." }, { status: 403 });
  }

  try {
    const body = await request.json();
    const jaar = Number(body.jaar);
    const huidigJaar = new Date().getFullYear();
    if (!Number.isInteger(jaar) || jaar < huidigJaar || jaar > huidigJaar + 1) {
      return NextResponse.json({ error: "Je kunt alleen het huidige seizoen en maximaal één jaar vooruit instellen." }, { status: 400 });
    }
    const startDatum = parseDatum(body.startDatum);
    const eindDatum = parseDatum(body.eindDatum);
    if (!startDatum || !eindDatum) {
      return NextResponse.json({ error: "Vul een geldige start- en einddatum in." }, { status: 400 });
    }
    if (startDatum > eindDatum || startDatum.getUTCFullYear() !== jaar) {
      return NextResponse.json({ error: "De startdatum moet binnen het gekozen seizoenjaar vallen en vóór de einddatum liggen." }, { status: 400 });
    }

    const seizoen = await prisma.vestigingSeizoen.upsert({
      where: { vestigingId_jaar: { vestigingId, jaar } },
      create: { vestigingId, jaar, startDatum, eindDatum },
      update: { startDatum, eindDatum },
    });

    // Houd de bestaande velden tijdelijk synchroon voor oudere modules die
    // nog niet op VestigingSeizoen zijn overgezet.
    if (jaar === huidigJaar) {
      await prisma.vestiging.update({
        where: { id: vestigingId },
        data: { seizoenStart: startDatum, seizoenEinde: eindDatum },
      });
    }
    return NextResponse.json(seizoen);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Seizoen kon niet worden opgeslagen." }, { status: 400 });
  }
}
