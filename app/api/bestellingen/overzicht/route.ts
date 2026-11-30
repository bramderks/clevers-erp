import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, hasPermissionForVestiging } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const DEFAULT_CONFIG = {
  capaciteitBakken: 0,
  leveringenPerWeek: 0,
  leverDagen: [],
  mlPerBol: 90,
  verkoopprijsPerBol: 2.05,
  vasteHardlopers: 0,
  seizoenen: [
    { code: "VOOR", naam: "Voorseizoen", startMaand: 3, eindMaand: 5, bufferPercentage: 20 },
    { code: "HOOG", naam: "Hoogseizoen", startMaand: 6, eindMaand: 8, bufferPercentage: 15 },
    { code: "NA", naam: "Naseizoen", startMaand: 9, eindMaand: 11, bufferPercentage: 20 },
  ],
};

export async function GET(request: NextRequest) {
  const gebruiker = await getCurrentUser();
  if (!gebruiker) return NextResponse.json({ error: "Niet ingelogd." }, { status: 401 });
  const vestigingId = request.nextUrl.searchParams.get("vestigingId");
  if (!vestigingId) return NextResponse.json({ error: "Vestiging ontbreekt." }, { status: 400 });
  if (!(await hasPermissionForVestiging("bestellingen.view", vestigingId))) return NextResponse.json({ error: "Geen toegang tot deze vestiging." }, { status: 403 });

  const vestiging = await prisma.vestiging.findUnique({ where: { id: vestigingId }, select: { id: true, naam: true, code: true } });
  if (!vestiging) return NextResponse.json({ error: "Vestiging niet gevonden." }, { status: 404 });

  const [producten, bestellingen, laatsteTelling, totaalBestellingen, openStatussen, instelling] = await Promise.all([
    prisma.vestigingProduct.findMany({
      where: { vestigingId, actief: true, product: { actief: true } },
      include: { product: { include: { productType: true } } },
      orderBy: [{ product: { volgorde: "asc" } }, { product: { naam: "asc" } }],
    }),
    prisma.bestelling.findMany({
      where: { vestigingId },
      include: { status: true, regels: true },
      orderBy: { besteldatum: "desc" },
    }),
    prisma.voorraadTelling.findFirst({
      where: { vestigingId, status: { module: "VOORRAAD", code: "AFGEROND" } },
      include: { regels: true },
      orderBy: { teldatum: "desc" },
    }),
    prisma.bestelling.count({ where: { vestigingId } }),
    prisma.status.findMany({ where: { module: "BESTELLING", code: { in: ["CONCEPT", "VERZONDEN"] } }, select: { id: true } }),
    prisma.instelling.findUnique({ where: { sleutel: `BESTELLINGEN_VESTIGING_${vestigingId}` } }),
  ]);

  const branchDefaults = vestiging.code.toUpperCase() === "NIJ"
    ? { capaciteitBakken: 70, vasteHardlopers: 24 }
    : {};
  let config = { ...DEFAULT_CONFIG, ...branchDefaults };
  if (instelling?.waarde) {
    try { config = { ...config, ...JSON.parse(instelling.waarde) }; } catch { /* use safe defaults */ }
  }

  const totaalGeteld = laatsteTelling?.regels.reduce((som, regel) => som + Number(regel.geteld), 0) ?? 0;
  const geteldPerProduct = new Map((laatsteTelling?.regels ?? []).map((regel) => [regel.productId, Number(regel.geteld)]));
  return NextResponse.json({
    vestiging,
    config,
    producten: producten.map((relatie) => ({
      id: relatie.product.id,
      naam: relatie.product.naam,
      actueleVoorraad: geteldPerProduct.get(relatie.product.id) ?? null,
      type: relatie.product.productType.naam,
      bestelEenheid: relatie.product.bestelEenheid,
      voorraadEenheid: relatie.product.voorraadEenheid,
      minimumVoorraad: relatie.minimumVoorraad === null ? null : Number(relatie.minimumVoorraad),
      bufferVoorraad: relatie.bufferVoorraad === null ? null : Number(relatie.bufferVoorraad),
    })),
    bestellingen: bestellingen.map((bestelling) => ({
      id: bestelling.id,
      besteldatum: bestelling.besteldatum,
      leverdatum: bestelling.leverdatum,
      status: bestelling.status.naam,
      regels: bestelling.regels.length,
      aantal: bestelling.regels.reduce((som, regel) => som + Number(regel.besteldAantal), 0),
    })),
    laatsteTelling: laatsteTelling ? {
      datum: laatsteTelling.teldatum,
      regels: laatsteTelling.regels.length,
      totaalGeteld,
    } : null,
    totalen: {
      producten: producten.length,
      bestellingen: totaalBestellingen,
      openBestellingen: await prisma.bestelling.count({ where: { vestigingId, statusId: { in: openStatussen.map((status) => status.id) } } }),
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
