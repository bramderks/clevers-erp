import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PRODUCT_CATALOGUS } from "@/lib/productCatalogus";

export const runtime = "nodejs";

function codeVan(waarde: string) {
  return waarde
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 70);
}

export async function POST() {
  const gebruiker = await getCurrentUser();
  if (!gebruiker) return NextResponse.json({ error: "Niet ingelogd." }, { status: 401 });
  if (!(await hasPermission("producten.update"))) {
    return NextResponse.json({ error: "Je hebt geen rechten om de productcatalogus te importeren." }, { status: 403 });
  }

  const categorieen = [...new Set(PRODUCT_CATALOGUS.map((regel) => regel.categorie))];
  const categorieVolgorde = new Map(categorieen.map((categorie, index) => [categorie, (index + 1) * 10]));

  await prisma.$transaction(async (tx) => {
    for (const [index, regel] of PRODUCT_CATALOGUS.entries()) {
      const categorieCode = `CAT_${codeVan(regel.categorie)}`;
      const productCode = `NIJ26_${codeVan(regel.categorie)}_${codeVan(regel.product)}`;
      const productType = await tx.productType.upsert({
        where: { code: categorieCode },
        update: { naam: regel.categorie, volgorde: categorieVolgorde.get(regel.categorie) ?? 999, actief: true },
        create: { code: categorieCode, naam: regel.categorie, volgorde: categorieVolgorde.get(regel.categorie) ?? 999, actief: true },
      });

      const product = await tx.product.upsert({
        where: { code: productCode },
        update: {
          naam: regel.product,
          productTypeId: productType.id,
          volgorde: index + 1,
          bestelEenheid: `${regel.hoeveelheid} ${regel.eenheid}`,
          voorraadEenheid: regel.eenheid,
        },
        create: {
          code: productCode,
          naam: regel.product,
          productTypeId: productType.id,
          actief: true,
          volgorde: index + 1,
          bestelEenheid: `${regel.hoeveelheid} ${regel.eenheid}`,
          voorraadEenheid: regel.eenheid,
        },
      });
      const vestigingen = await tx.vestiging.findMany({ where: { actief: true }, select: { id: true } });
      await tx.vestigingProduct.createMany({
        data: vestigingen.map((vestiging) => ({ vestigingId: vestiging.id, productId: product.id, actief: true })),
        skipDuplicates: true,
      });
    }
  });

  await prisma.auditLog.create({
    data: {
      systeemGebruikerId: gebruiker.id,
      module: "PRODUCTEN",
      actie: "CATALOGUS_GESYNCHRONISEERD",
      details: { bron: "Totaal Nijmegen 2026", aantalProducten: PRODUCT_CATALOGUS.length, aantalCategorieen: categorieen.length },
    },
  });

  return NextResponse.json({ success: true, aantal: PRODUCT_CATALOGUS.length, categorieen: categorieen.length });
}
