import { redirect } from "next/navigation";
import { getCurrentUser, hasPermission, isEigenaar } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PRODUCT_CATALOGUS } from "@/lib/productCatalogus";
import ProductenOverzicht from "@/components/producten/ProductenOverzicht";

export const dynamic = "force-dynamic";

export default async function ProductenPage() {
  const gebruiker = await getCurrentUser();
  if (!gebruiker) redirect("/login");
  if (!(await hasPermission("producten.view"))) redirect("/dashboard");

  const [producten, magSynchroniseren] = await Promise.all([
    prisma.product.findMany({
      include: { productType: { select: { naam: true, code: true } } },
      orderBy: [{ productType: { volgorde: "asc" } }, { volgorde: "asc" }, { naam: "asc" }],
    }),
    isEigenaar(),
  ]);

  const catalogus = producten.length
    ? producten.map((product) => ({
        id: product.id,
        naam: product.naam,
        categorie: product.productType.naam,
        categorieCode: product.productType.code,
        bestelEenheid: product.bestelEenheid,
        voorraadEenheid: product.voorraadEenheid,
        actief: product.actief,
      }))
    : PRODUCT_CATALOGUS.map((regel, index) => ({
        id: `bron-${index}`,
        naam: regel.product,
        categorie: regel.categorie,
        categorieCode: regel.categorie,
        bestelEenheid: `${regel.hoeveelheid} ${regel.eenheid}`,
        voorraadEenheid: regel.eenheid,
        actief: true,
      }));

  return (
    <ProductenOverzicht
      producten={catalogus}
      magSynchroniseren={magSynchroniseren}
      isBronweergave={producten.length === 0}
    />
  );
}
