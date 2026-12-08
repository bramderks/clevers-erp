import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PRODUCT_CATALOGUS } from "@/lib/productCatalogus";

export const runtime = "nodejs";

function hoofdletter(waarde: string) { const naam = waarde.trim().replace(/\\s+/g, " "); return naam ? naam.charAt(0).toLocaleUpperCase("nl-NL") + naam.slice(1) : ""; }
function hoofdgroep(categorie: string) {
  if (categorie === "Schepijs" || categorie === "IJs") return "IJs";
  if (categorie === "Speciaal ijs") return "Speciaal ijs";
  if (categorie.toLocaleLowerCase("nl-NL").startsWith("slagroom")) return "Slagroom";
  if (categorie.toLocaleLowerCase("nl-NL").startsWith("softijs")) return "Softijs";
  return "Drooggoed";
}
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

  const categorieen = ["IJs", "Speciaal ijs", "Slagroom", "Softijs", "Drooggoed"];
  const categorieVolgorde = new Map(categorieen.map((categorie, index) => [categorie, (index + 1) * 10]));

  await prisma.$transaction(async (tx) => {\n    const bestaandeTypes = await tx.productType.findMany({ select: { id: true, naam: true, code: true } });\n    for (const bestaandType of bestaandeTypes) {\n      const groep = hoofdgroep(bestaandType.naam);\n      const canoniek = await tx.productType.upsert({\n        where: { code: `CAT_${codeVan(groep)}` },\n        update: { naam: groep, actief: true },\n        create: { code: `CAT_${codeVan(groep)}`, naam: groep, volgorde: categorieVolgorde.get(groep) ?? 999, actief: true },\n      });\n      if (bestaandType.id !== canoniek.id) await tx.product.updateMany({ where: { productTypeId: bestaandType.id }, data: { productTypeId: canoniek.id } });\n      if (bestaandType.id !== canoniek.id) await tx.productType.update({ where: { id: bestaandType.id }, data: { actief: false } });\n    }
    for (const [index, regel] of PRODUCT_CATALOGUS.entries()) {
      const groep = hoofdgroep(regel.categorie);\n      const categorieCode = `CAT_${codeVan(groep)}`;
      const productCode = `NIJ26_${codeVan(regel.categorie)}_${codeVan(regel.product)}`;
      const productType = await tx.productType.upsert({
        where: { code: categorieCode },
        update: { naam: groep, volgorde: categorieVolgorde.get(groep) ?? 999, actief: true },
        create: { code: categorieCode, naam: groep, volgorde: categorieVolgorde.get(groep) ?? 999, actief: true },
      });

      const product = await tx.product.upsert({
        where: { code: productCode },
        update: {
          naam: hoofdletter(regel.product),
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
