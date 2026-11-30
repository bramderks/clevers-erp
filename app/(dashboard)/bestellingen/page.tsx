import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermissionForVestiging } from "@/lib/auth";
import BestellingenDashboard from "@/components/bestellingen/BestellingenDashboard";

export const dynamic = "force-dynamic";

export default async function BestellingenPage() {
  const gebruiker = await getCurrentUser();
  if (!gebruiker) redirect("/login");

  const organisatieIds = gebruiker.organisaties
    .filter((relatie) => relatie.actief && relatie.organisatie.actief)
    .map((relatie) => relatie.organisatieId);

  const medewerkerVestigingIds = gebruiker.medewerker
    ? (await prisma.medewerkerVestiging.findMany({
        where: { medewerkerId: gebruiker.medewerker.id, vestiging: { actief: true } },
        select: { vestigingId: true },
      })).map((relatie) => relatie.vestigingId)
    : [];

  const explicieteVestigingIds = gebruiker.vestigingToegang
    .filter((relatie) => relatie.actief && relatie.vestiging.actief)
    .map((relatie) => relatie.vestigingId);

  const vestigingen = await prisma.vestiging.findMany({
    where: {
      actief: true,
      OR: [
        ...(organisatieIds.length ? [{ organisatieId: { in: organisatieIds } }] : []),
        ...(medewerkerVestigingIds.length ? [{ id: { in: medewerkerVestigingIds } }] : []),
        ...(explicieteVestigingIds.length ? [{ id: { in: explicieteVestigingIds } }] : []),
      ],
    },
    select: { id: true, naam: true, code: true, organisatieId: true },
    orderBy: { naam: "asc" },
  });

  const toegankelijkeVestigingen = [];
  for (const vestiging of vestigingen) {
    if (await hasPermissionForVestiging("bestellingen.view", vestiging.id)) {
      toegankelijkeVestigingen.push(vestiging);
    }
  }

  if (!toegankelijkeVestigingen.length) redirect("/dashboard");

  return <BestellingenDashboard vestigingen={toegankelijkeVestigingen} />;
}
