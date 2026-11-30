import { redirect } from "next/navigation";
import { getCurrentUser, isEigenaar } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import HistorischeImportClient from "@/components/historische-diensten/HistorischeImportClient";

export default async function HistorischeDienstenPage() {
  const gebruiker = await getCurrentUser();
  if (!gebruiker) redirect("/login");
  if (!(await isEigenaar())) redirect("/dashboard");

  const vestigingen = await prisma.vestiging.findMany({
    where: {
      actief: true,
      naam: { contains: "Nijmegen", mode: "insensitive" },
      organisatie: { actief: true },
    },
    select: { id: true, naam: true, organisatieId: true },
    orderBy: { naam: "asc" },
  });
  const toegankelijkeVestigingen = [];
  for (const vestiging of vestigingen) {
    if (await isEigenaar(vestiging.organisatieId)) toegankelijkeVestigingen.push(vestiging);
  }

  return (
    <main className="mx-auto max-w-7xl space-y-6">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">Beheer · Nijmegen</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Historische diensten importeren</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">
          Importeer oude roosters als afgesloten historische diensten. Medewerkers zonder bestaand ERP-profiel
          blijven uitsluitend als historische naam bewaard. Huidige contracten en lonen worden niet aangepast.
        </p>
      </div>
      <HistorischeImportClient vestigingen={toegankelijkeVestigingen.map(({ id, naam }) => ({ id, naam }))} />
    </main>
  );
}
