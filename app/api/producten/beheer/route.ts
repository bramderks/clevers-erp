import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const SEIZOENEN = ["voorseizoen", "hoogseizoen", "naseizoen"] as const;
type Seizoen = typeof SEIZOENEN[number];
type SeizoenInstelling = { actief: boolean; minimumVoorraad: number };
type InstellingenMap = Record<string, Partial<Record<Seizoen, SeizoenInstelling>>>;

function hoofdletter(waarde: string) {
  const naam = waarde.trim().replace(/\s+/g, " ");
  return naam ? naam.charAt(0).toLocaleUpperCase("nl-NL") + naam.slice(1) : "";
}
function codeVan(waarde: string) {
  return waarde.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 70);
}
function parseInstellingen(waarde?: string | null): InstellingenMap {
  if (!waarde) return {};
  try { return JSON.parse(waarde) as InstellingenMap; } catch { return {}; }
}
function hoofdgroep(naam: string) {
  if (naam === "Schepijs" || naam === "IJs") return "IJs";
  if (naam === "Speciaal ijs") return "Speciaal ijs";
  if (naam.toLocaleLowerCase("nl-NL").startsWith("slagroom")) return "Slagroom";
  if (naam.toLocaleLowerCase("nl-NL").startsWith("softijs")) return "Softijs";
  return "Drooggoed";
}
function bakInhoud(bestelEenheid?: string | null) {
  const match = bestelEenheid?.match(/([0-9]+(?:[.,][0-9]+)?)/);
  return match ? Number(match[1].replace(",", ".")) : 5;
}
function standaardSeizoenen(actief = true): Record<Seizoen, SeizoenInstelling> {
  return {
    voorseizoen: { actief, minimumVoorraad: 1 },
    hoogseizoen: { actief, minimumVoorraad: 1 },
    naseizoen: { actief, minimumVoorraad: 1 },
  };
}

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Niet ingelogd." }, { status: 401 });
  if (!(await hasPermission("producten.view"))) return NextResponse.json({ error: "Geen toegang." }, { status: 403 });

  const vestigingen = await prisma.vestiging.findMany({
    where: { actief: true }, select: { id: true, naam: true, code: true }, orderBy: { naam: "asc" },
  });
  const vestigingId = request.nextUrl.searchParams.get("vestigingId") ?? vestigingen[0]?.id ?? "";
  if (vestigingId && !(await prisma.vestiging.findUnique({ where: { id: vestigingId }, select: { id: true } }))) {
    return NextResponse.json({ error: "Vestiging niet gevonden." }, { status: 404 });
  }
  const [producten, koppelingen, instelling, types] = await Promise.all([
    prisma.product.findMany({ include: { productType: true }, orderBy: [{ productType: { volgorde: "asc" } }, { naam: "asc" }] }),
    vestigingId ? prisma.vestigingProduct.findMany({ where: { vestigingId } }) : Promise.resolve([]),
    vestigingId ? prisma.instelling.findUnique({ where: { sleutel: `PRODUCTEN_SEIZOEN_${vestigingId}` } }) : Promise.resolve(null),
    prisma.productType.findMany({ where: { actief: true }, orderBy: { volgorde: "asc" }, select: { id: true, naam: true, code: true } }),
  ]);
  const seizoensMap = parseInstellingen(instelling?.waarde);
  const relaties = new Map(koppelingen.map((item) => [item.productId, item]));
  return NextResponse.json({
    vestigingen, vestigingId, categorieen: types,
    producten: producten.map((p) => {
      const relatie = relaties.get(p.id);
      const opgeslagen = seizoensMap[p.id];
      const defaults = standaardSeizoenen(Boolean(p.actief && (relatie?.actief ?? true)));
      const seizoenen = Object.fromEntries(SEIZOENEN.map((s) => [s, {
        ...(defaults[s]), ...(opgeslagen?.[s] ?? {}),
        minimumVoorraad: opgeslagen?.[s]?.minimumVoorraad ?? (["Schepijs", "Speciaal ijs"].includes(p.productType.naam) ? (relatie?.minimumVoorraad == null ? 1 : Number(relatie.minimumVoorraad)) : 0),
      }])) as Record<Seizoen, SeizoenInstelling>;
      return {
        id: p.id, naam: hoofdletter(p.naam), categorie: hoofdgroep(p.productType.naam), categorieId: p.productTypeId,
        bakInhoud: bakInhoud(p.bestelEenheid), actief: p.actief, seizoenen,
      };
    }),
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Niet ingelogd." }, { status: 401 });
  if (!(await hasPermission("producten.update"))) return NextResponse.json({ error: "Geen rechten om producten te wijzigen." }, { status: 403 });
  try {
    const body = await request.json();
    const vestigingId = String(body.vestigingId ?? "");
    const productId = typeof body.productId === "string" ? body.productId : null;

    // Werk één seizoensregel bij zonder de overige seizoenen te overschrijven.
    if (productId && SEIZOENEN.includes(body.seizoen) && body.regel) {
      const seizoen = body.seizoen as Seizoen;
      const regel = body.regel as SeizoenInstelling;
      if (typeof regel.actief !== "boolean" || !Number.isInteger(regel.minimumVoorraad) || regel.minimumVoorraad < 0 || regel.minimumVoorraad > 500) {
        return NextResponse.json({ error: "Ongeldige seizoensinstelling." }, { status: 400 });
      }
      const vestiging = await prisma.vestiging.findUnique({ where: { id: vestigingId }, select: { id: true } });
      if (!vestiging) return NextResponse.json({ error: "Vestiging niet gevonden." }, { status: 404 });
      await prisma.$transaction(async (tx) => {
        const key = `PRODUCTEN_SEIZOEN_${vestigingId}`;
        const huidige = await tx.instelling.findUnique({ where: { sleutel: key } });
        const map = parseInstellingen(huidige?.waarde);
        const bestaande = map[productId] ?? standaardSeizoenen();
        map[productId] = { ...bestaande, [seizoen]: regel };
        await tx.instelling.upsert({
          where: { sleutel: key },
          create: { sleutel: key, waarde: JSON.stringify(map), categorie: "PRODUCTEN", omschrijving: "Seizoensinstellingen en minimumvoorraden per vestiging" },
          update: { waarde: JSON.stringify(map) },
        });
        const actief = Object.values(map[productId]).some((s) => s?.actief);
        await tx.vestigingProduct.upsert({
          where: { vestigingId_productId: { vestigingId, productId } },
          create: { vestigingId, productId, actief },
          update: { actief },
        });
      });
      await prisma.auditLog.create({ data: { systeemGebruikerId: user.id, module: "PRODUCTEN", actie: "PRODUCT_SEIZOEN_GEWIJZIGD", recordId: productId, details: { vestigingId, seizoen, regel } } });
      return NextResponse.json({ success: true, productId, seizoen });
    }

    const naam = hoofdletter(String(body.naam ?? ""));
    const categorieId = String(body.categorieId ?? "");
    const bak = Number(body.bakInhoud);
    const seizoenen = body.seizoenen as Record<Seizoen, SeizoenInstelling>;
    if (!naam || !categorieId || !vestigingId || !Number.isFinite(bak) || bak <= 0 || bak > 100) {
      return NextResponse.json({ error: "Vul een productnaam, categorie, vestiging en geldige bakinhoud in." }, { status: 400 });
    }
    if (body.basisOnly === true && productId) {
      const vestiging = await prisma.vestiging.findUnique({ where: { id: vestigingId }, select: { id: true } });
      const type = await prisma.productType.findUnique({ where: { id: categorieId }, select: { id: true, naam: true } });
      if (!vestiging || !type) return NextResponse.json({ error: "Vestiging of categorie niet gevonden." }, { status: 404 });
      await prisma.product.update({ where: { id: productId }, data: { naam, productTypeId: type.id, bestelEenheid: `${bak} liter`, voorraadEenheid: "liter" } });
      await prisma.auditLog.create({ data: { systeemGebruikerId: user.id, module: "PRODUCTEN", actie: "PRODUCT_GEWIJZIGD", recordId: productId, details: { vestigingId, naam, categorie: type.naam, bakInhoud: bak } } });
      return NextResponse.json({ success: true, productId });
    }
    for (const seizoen of SEIZOENEN) {
      const regel = seizoenen?.[seizoen];
      if (!regel || typeof regel.actief !== "boolean" || !Number.isInteger(regel.minimumVoorraad) || regel.minimumVoorraad < 0 || regel.minimumVoorraad > 500) {
        return NextResponse.json({ error: `Ongeldige instellingen voor ${seizoen}.` }, { status: 400 });
      }
    }
    const vestiging = await prisma.vestiging.findUnique({ where: { id: vestigingId }, select: { id: true } });
    const type = await prisma.productType.findUnique({ where: { id: categorieId }, select: { id: true, naam: true } });
    if (!vestiging || !type) return NextResponse.json({ error: "Vestiging of categorie niet gevonden." }, { status: 404 });

    const product = await prisma.$transaction(async (tx) => {
      let opgeslagenId: string;
      if (productId) {
        await tx.product.update({
          where: { id: productId },
          data: { naam, productTypeId: type.id, bestelEenheid: `${bak} liter`, voorraadEenheid: "liter" },
        });
        opgeslagenId = productId;
      } else {
        const base = `${codeVan(type.naam)}_${codeVan(naam)}`;
        const code = `HANDMATIG_${base}_${Date.now().toString(36).toUpperCase()}`;
        const opgeslagen = await tx.product.create({
          data: { code, naam, productTypeId: type.id, actief: true, volgorde: 9999, bestelEenheid: `${bak} liter`, voorraadEenheid: "liter" },
        });
        opgeslagenId = opgeslagen.id;
        const alleVestigingen = await tx.vestiging.findMany({ where: { actief: true }, select: { id: true } });
        await tx.vestigingProduct.createMany({
          data: alleVestigingen.map((v) => ({ vestigingId: v.id, productId: opgeslagen.id, actief: true })),
          skipDuplicates: true,
        });
      }
      const key = `PRODUCTEN_SEIZOEN_${vestigingId}`;
      const huidige = await tx.instelling.findUnique({ where: { sleutel: key } });
      const map = parseInstellingen(huidige?.waarde);
      const seizoensInstellingen = !productId && !["Schepijs", "Speciaal ijs"].includes(type.naam)
        ? Object.fromEntries(SEIZOENEN.map((s) => [s, { ...seizoenen[s], minimumVoorraad: 0 }])) as Record<Seizoen, SeizoenInstelling>
        : seizoenen;
      map[opgeslagenId] = seizoensInstellingen;
      await tx.instelling.upsert({
        where: { sleutel: key },
        create: { sleutel: key, waarde: JSON.stringify(map), categorie: "PRODUCTEN", omschrijving: "Seizoensinstellingen en minimumvoorraden per vestiging" },
        update: { waarde: JSON.stringify(map) },
      });
      const actiefInSeizoen = Object.values(seizoensInstellingen).some((s) => s.actief);
      await tx.vestigingProduct.upsert({ where: { vestigingId_productId: { vestigingId, productId: opgeslagenId } }, create: { vestigingId, productId: opgeslagenId, actief: actiefInSeizoen }, update: { actief: actiefInSeizoen } });
      const alleActieve = await tx.instelling.findMany({ where: { sleutel: { startsWith: "PRODUCTEN_SEIZOEN_" } }, select: { waarde: true } });
      const ergensActief = alleActieve.some((item) => {
        const instellingen = parseInstellingen(item.waarde)[opgeslagenId];
        return instellingen ? Object.values(instellingen).some((s) => s?.actief) : false;
      });
      await tx.product.update({ where: { id: opgeslagenId }, data: { actief: ergensActief || actiefInSeizoen } });
      return opgeslagenId;
    });
    await prisma.auditLog.create({ data: { systeemGebruikerId: user.id, module: "PRODUCTEN", actie: productId ? "PRODUCT_GEWIJZIGD" : "PRODUCT_AANGEMAAKT", recordId: product, details: { vestigingId, naam, categorie: type.naam, bakInhoud: bak } } });
    return NextResponse.json({ success: true, productId: product });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Product opslaan mislukt." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Niet ingelogd." }, { status: 401 });
  if (!(await hasPermission("producten.update"))) return NextResponse.json({ error: "Geen rechten om producten te verwijderen." }, { status: 403 });
  try {
    const body = await request.json();
    const productId = String(body.productId ?? "");
    const vestigingId = String(body.vestigingId ?? "");
    if (!productId || !vestigingId) return NextResponse.json({ error: "Product en vestiging zijn verplicht." }, { status: 400 });
    const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, naam: true } });
    if (!product) return NextResponse.json({ error: "Artikel niet gevonden." }, { status: 404 });
    await prisma.$transaction(async (tx) => {
      const key = `PRODUCTEN_SEIZOEN_${vestigingId}`;
      const huidige = await tx.instelling.findUnique({ where: { sleutel: key } });
      const map = parseInstellingen(huidige?.waarde);
      map[productId] = {
        voorseizoen: { actief: false, minimumVoorraad: 0 },
        hoogseizoen: { actief: false, minimumVoorraad: 0 },
        naseizoen: { actief: false, minimumVoorraad: 0 },
      };
      await tx.instelling.upsert({
        where: { sleutel: key },
        create: { sleutel: key, waarde: JSON.stringify(map), categorie: "PRODUCTEN", omschrijving: "Seizoensinstellingen en minimumvoorraden per vestiging" },
        update: { waarde: JSON.stringify(map) },
      });
      await tx.vestigingProduct.upsert({
        where: { vestigingId_productId: { vestigingId, productId } },
        create: { vestigingId, productId, actief: false },
        update: { actief: false },
      });
      const andereVestigingen = await tx.vestigingProduct.count({ where: { productId, actief: true, vestigingId: { not: vestigingId } } });
      if (andereVestigingen === 0) await tx.product.update({ where: { id: productId }, data: { actief: false } });
    });
    await prisma.auditLog.create({ data: { systeemGebruikerId: user.id, module: "PRODUCTEN", actie: "PRODUCT_GEARCHIVEERD", recordId: productId, details: { vestigingId, naam: product.naam } } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Artikel verwijderen mislukt." }, { status: 500 });
  }
}
