import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";

interface ExterneTellingRegel {
  productNaam: string;
  productAlternatieveNamen?: string[];
  geteld: number;
  minimumVoorraad?: number;
  buffer?: number;
  besteld?: number;
}

interface ExterneTellingRequest {
  synchronisatieId: string;
  datum: string;
  vestigingCode: string;
  medewerker: string;
  opmerking?: string;
  regels: ExterneTellingRegel[];
}

function veiligeVergelijking(ontvangen: string | null, verwacht: string): boolean {
  if (!ontvangen) return false;

  const ontvangenBuffer = Buffer.from(ontvangen);
  const verwachtBuffer = Buffer.from(verwacht);

  if (ontvangenBuffer.length !== verwachtBuffer.length) return false;

  return timingSafeEqual(ontvangenBuffer, verwachtBuffer);
}

function isGeldigGetal(waarde: unknown): waarde is number {
  return typeof waarde === "number" && Number.isFinite(waarde) && waarde >= 0;
}

function hoofdgroep(naam: string): string {\n  if (naam === "Schepijs" || naam === "IJs") return "IJs";\n  if (naam === "Speciaal ijs") return "Speciaal ijs";\n  if (naam.toLocaleLowerCase("nl-NL").startsWith("slagroom")) return "Slagroom";\n  if (naam.toLocaleLowerCase("nl-NL").startsWith("softijs")) return "Softijs";\n  return "Drooggoed";\n}\n\nfunction normaliseerNaam(waarde: string): string {
  return waarde
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("nl-NL")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function valideer(body: ExterneTellingRequest): string | null {
  if (!body.synchronisatieId?.trim()) return "synchronisatieId ontbreekt.";
  if (!body.vestigingCode?.trim()) return "vestigingCode ontbreekt.";
  if (!body.medewerker?.trim()) return "medewerker ontbreekt.";
  if (!body.datum || Number.isNaN(new Date(body.datum).getTime())) return "Ongeldige datum.";
  if (!Array.isArray(body.regels) || body.regels.length === 0) return "Geen telregels ontvangen.";

  const productNamen = new Set<string>();

  for (const regel of body.regels) {
    if (!regel.productNaam?.trim()) return "Een productnaam ontbreekt.";
    if (!isGeldigGetal(regel.geteld)) return `Ongeldig geteld aantal voor ${regel.productNaam}.`;
    if (regel.minimumVoorraad !== undefined && !isGeldigGetal(regel.minimumVoorraad)) return `Ongeldige minimumvoorraad voor ${regel.productNaam}.`;
    if (regel.buffer !== undefined && !isGeldigGetal(regel.buffer)) return `Ongeldige legacy-buffer voor ${regel.productNaam}.`;
    if (regel.besteld !== undefined && !isGeldigGetal(regel.besteld)) return `Ongeldige bestelhoeveelheid voor ${regel.productNaam}.`;

    const productNamenVoorRegel = [
      regel.productNaam,
      ...(regel.productAlternatieveNamen ?? []),
    ]
      .filter(Boolean)
      .map(normaliseerNaam);

    const sleutel = productNamenVoorRegel[0];

    if (!sleutel || productNamen.has(sleutel)) {
      return `Product ${regel.productNaam} komt meerdere keren voor.`;
    }

    productNamen.add(sleutel);
  }

  return null;
}

export async function GET(request: Request) {
  const geheim = process.env.CLEVERS_TELLING_SYNC_SECRET;
  if (!geheim) return NextResponse.json({ fout: "Externe tellingkoppeling is niet geconfigureerd." }, { status: 503 });
  const ontvangenToken = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  if (!veiligeVergelijking(ontvangenToken, geheim)) return NextResponse.json({ fout: "Niet geautoriseerd." }, { status: 401 });
  const vestigingCode = new URL(request.url).searchParams.get("vestigingCode")?.trim();
  if (!vestigingCode) return NextResponse.json({ fout: "Vestiging ontbreekt." }, { status: 400 });
  const vestigingen = await prisma.vestiging.findMany({
    where: { actief: true, OR: [{ code: { equals: vestigingCode, mode: "insensitive" } }, { naam: { equals: vestigingCode, mode: "insensitive" } }] },
    select: { id: true, code: true, naam: true },
  });
  if (vestigingen.length !== 1) return NextResponse.json({ fout: "Vestiging kon niet eenduidig worden gekoppeld." }, { status: 422 });
  const vestiging = vestigingen[0];
  const maand = new Date().getMonth() + 1;
  const seizoen = maand >= 6 && maand <= 8 ? "hoogseizoen" : maand >= 9 && maand <= 11 ? "naseizoen" : "voorseizoen";
  const instelling = await prisma.instelling.findUnique({ where: { sleutel: `PRODUCTEN_SEIZOEN_${vestiging.id}` }, select: { waarde: true } });
  let seizoensMap: Record<string, Record<string, { actief?: boolean; minimumVoorraad?: number }>> = {};
  try { seizoensMap = instelling?.waarde ? JSON.parse(instelling.waarde) : {}; } catch { seizoensMap = {}; }
  const producten = await prisma.product.findMany({
    select: {
      id: true,
      naam: true,
      actief: true,
      bestelEenheid: true,
      productType: { select: { naam: true } },
      vestigingen: { where: { vestigingId: vestiging.id }, select: { actief: true, minimumVoorraad: true } },
    },
    orderBy: { naam: "asc" },
  });
  const catalogus = producten.map((product) => {
    const relatie = product.vestigingen[0];
    const seizoensRegel = seizoensMap[product.id]?.[seizoen];
    const inhoud = (product.bestelEenheid ?? "").match(/[0-9]+(?:[.,][0-9]+)?/)?.[0] ?? "0";
    return {
      naam: product.naam,
      categorie: hoofdgroep(product.productType.naam),
      bakInhoud: Number(inhoud.replace(",", ".")),
      seizoen,
      actief: product.actief && (relatie?.actief ?? true) && (seizoensRegel?.actief ?? true),
      minimumVoorraad: seizoensRegel?.minimumVoorraad ?? (relatie?.minimumVoorraad == null ? 1 : Number(relatie.minimumVoorraad)),
    };
  });
  return NextResponse.json({
    vestiging: { code: vestiging.code, naam: vestiging.naam },
    seizoen,
    producten: catalogus,
  }, { headers: { "Cache-Control": "no-store" } });
}
export async function POST(request: Request) {
  const geheim = process.env.CLEVERS_TELLING_SYNC_SECRET;

  if (!geheim) {
    console.error("CLEVERS_TELLING_SYNC_SECRET ontbreekt voor externe tellingen.");
    return NextResponse.json(
      { fout: "Externe tellingkoppeling is niet geconfigureerd." },
      { status: 503 },
    );
  }

  const ontvangenToken =
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;

  if (!veiligeVergelijking(ontvangenToken, geheim)) {
    return NextResponse.json({ fout: "Niet geautoriseerd." }, { status: 401 });
  }

  try {
    const body = (await request.json()) as ExterneTellingRequest;
    const validatieFout = valideer(body);

    if (validatieFout) {
      return NextResponse.json({ fout: validatieFout }, { status: 400 });
    }

    const synchronisatieMarker = `[CLEVERSTEL:${body.synchronisatieId.trim()}]`;

    const bestaandeTelling = await prisma.voorraadTelling.findFirst({
      where: { opmerkingen: { startsWith: synchronisatieMarker } },
      select: { id: true },
    });

    if (bestaandeTelling) {
      return NextResponse.json({
        success: true,
        duplicate: true,
        tellingId: bestaandeTelling.id,
      });
    }

    const vestigingCode = body.vestigingCode.trim().toUpperCase();

    const vestigingen = await prisma.vestiging.findMany({
      where: {
        actief: true,
        OR: [
          { code: { equals: vestigingCode, mode: "insensitive" } },
          { naam: { equals: body.vestigingCode.trim(), mode: "insensitive" } },
        ],
      },
      select: { id: true, code: true, naam: true },
    });

    if (vestigingen.length !== 1) {
      return NextResponse.json(
        { fout: "Vestiging kon niet eenduidig worden gekoppeld." },
        { status: 422 },
      );
    }

    const vestiging = vestigingen[0];

    const producten = await prisma.vestigingProduct.findMany({
      where: {
        vestigingId: vestiging.id,
        actief: true,
        product: { actief: true },
      },
      select: {
        product: {
          select: {
            id: true,
            naam: true,
          },
        },
      },
    });

    const productenPerNaam = new Map<string, string[]>();

    for (const item of producten) {
      const sleutel = normaliseerNaam(item.product.naam);
      const bestaande = productenPerNaam.get(sleutel) ?? [];
      bestaande.push(item.product.id);
      productenPerNaam.set(sleutel, bestaande);
    }

    const gekoppeldeRegels = body.regels.map((regel) => {
      const kandidaten = [
        regel.productNaam,
        ...(regel.productAlternatieveNamen ?? []),
      ]
        .filter(Boolean)
        .map(normaliseerNaam);

      const matches = Array.from(
        new Set(
          kandidaten.flatMap(
            (naam) => productenPerNaam.get(naam) ?? [],
          ),
        ),
      );

      if (matches.length !== 1) {
        throw new Error(
          `Product kon niet eenduidig worden gekoppeld: ${regel.productNaam}.`,
        );
      }

      return {
        productId: matches[0],
        geteld: regel.geteld,
        advies: regel.minimumVoorraad ?? regel.buffer ?? null,
        bestelling: regel.besteld ?? null,
      };
    });

    const status = await prisma.status.findUnique({
      where: {
        module_code: {
          module: "VOORRAAD",
          code: "AFGEROND",
        },
      },
      select: { id: true },
    });

    if (!status) {
      throw new Error("Voorraadstatus AFGEROND ontbreekt in de ERP.");
    }

    const opmerkingen = [
      synchronisatieMarker,
      "Bron: Clevers tel-app",
      `Medewerker: ${body.medewerker.trim()}`,
      body.opmerking?.trim(),
    ]
      .filter((waarde): waarde is string => Boolean(waarde))
      .join("\n");

    const telling = await prisma.voorraadTelling.create({
      data: {
        vestigingId: vestiging.id,
        teldatum: new Date(body.datum),
        statusId: status.id,
        opmerkingen,
        regels: { create: gekoppeldeRegels },
      },
      select: { id: true },
    });

    await prisma.auditLog.create({
      data: {
        module: "VOORRAAD",
        actie: "EXTERNE_TELLING_GESYNCHRONISEERD",
        recordId: telling.id,
        details: {
          bron: "clevers-bestellen",
          synchronisatieId: body.synchronisatieId.trim(),
          vestigingCode: vestiging.code,
          medewerker: body.medewerker.trim(),
          aantalRegels: gekoppeldeRegels.length,
        },
      },
    });

    return NextResponse.json(
      { success: true, tellingId: telling.id },
      { status: 201 },
    );
  } catch (error) {
    console.error("Externe voorraad telling synchroniseren mislukt:", error);

    return NextResponse.json(
      {
        fout:
          error instanceof Error
            ? error.message
            : "De externe telling kon niet worden verwerkt.",
      },
      { status: 500 },
    );
  }
}
