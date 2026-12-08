import { redirect } from "next/navigation";
import { getCurrentUser, isEigenaar } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import HistorischeImportClient from "@/components/historische-diensten/HistorischeImportClient";
import HistorischUurloonImportClient from "@/components/historische-diensten/HistorischUurloonImportClient";

export default async function HistorischeDienstenPage() {
  const gebruiker = await getCurrentUser();
  if (!gebruiker) redirect("/login");
  if (!(await isEigenaar())) redirect("/dashboard");

  const vestigingen = await prisma.vestiging.findMany({
    where: {
      actief: true,
      OR: [{ naam: { contains: "Nijmegen", mode: "insensitive" } }, { naam: { contains: "Roermond", mode: "insensitive" } }],
      organisatie: { actief: true },
    },
    select: { id: true, naam: true, organisatieId: true },
    orderBy: { naam: "asc" },
  });
  const toegankelijkeVestigingen = [];
  for (const vestiging of vestigingen) {
    if (await isEigenaar(vestiging.organisatieId)) toegankelijkeVestigingen.push(vestiging);
  }
  const vestigingIds = toegankelijkeVestigingen.map((vestiging) => vestiging.id);
  const historischeDiensten = vestigingIds.length
    ? await prisma.historischeDienst.findMany({
        where: { vestigingId: { in: vestigingIds } },
        orderBy: [{ datum: "desc" }, { begintijd: "desc" }],
        take: 500,
      })
    : [];
  const vestigingNamen = new Map(toegankelijkeVestigingen.map((vestiging) => [vestiging.id, vestiging.naam]));
  const totaalUren = historischeDiensten.reduce((totaal, dienst) => totaal + Number(dienst.gewerkteUren), 0);
  const totaalLoonkosten = historischeDiensten.reduce((totaal, dienst) => totaal + Number(dienst.loonkosten ?? 0), 0);

  const datum = (waarde: Date) => new Intl.DateTimeFormat("nl-NL", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(waarde);
  const tijd = (waarde: Date) => new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Amsterdam" }).format(waarde);
  const euro = (waarde: number | null) => waarde == null ? "—" : new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(waarde);

  return (
    <main className="mx-auto max-w-7xl space-y-8">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">Beheer · Nijmegen en Roermond</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Historische diensten</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">
          Historische roosters worden als afzonderlijke, afgesloten registraties bewaard. Ze veranderen geen
          actuele contracten, medewerkerprofielen, planning of omzet.
        </p>
      </div>
      <HistorischeImportClient vestigingen={toegankelijkeVestigingen.map(({ id, naam }) => ({ id, naam }))} />
      <HistorischUurloonImportClient vestigingen={toegankelijkeVestigingen.map(({ id, naam }) => ({ id, naam }))} />

      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Historisch dienstenregister</h2>
          <p className="mt-1 text-sm text-slate-500">De opgeslagen historische diensten, inclusief de loon- en urenmomentopname van destijds.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Diensten in overzicht</p><p className="mt-1 text-2xl font-bold">{historischeDiensten.length}</p></div>
          <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Gewerkte uren</p><p className="mt-1 text-2xl font-bold">{totaalUren.toLocaleString("nl-NL", { maximumFractionDigits: 2 })}</p></div>
          <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Loonkosten</p><p className="mt-1 text-2xl font-bold">{euro(totaalLoonkosten)}</p></div>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>
              <th className="px-4 py-3">Datum</th><th className="px-4 py-3">Vestiging</th><th className="px-4 py-3">Medewerker</th>
              <th className="px-4 py-3">Tijd</th><th className="px-4 py-3">Pauze</th><th className="px-4 py-3">Uren</th>
              <th className="px-4 py-3">Uurloon</th><th className="px-4 py-3">Loonkosten</th><th className="px-4 py-3">Bron</th>
            </tr></thead>
            <tbody>
              {historischeDiensten.map((dienst) => <tr key={dienst.id} className="border-t border-slate-100">
                <td className="whitespace-nowrap px-4 py-3">{datum(dienst.datum)}</td>
                <td className="whitespace-nowrap px-4 py-3">{vestigingNamen.get(dienst.vestigingId) ?? "—"}</td>
                <td className="whitespace-nowrap px-4 py-3 font-medium">{dienst.medewerkerNaam}{dienst.isEigenaar ? " (eigenaar)" : ""}</td>
                <td className="whitespace-nowrap px-4 py-3">{tijd(dienst.begintijd)}–{tijd(dienst.eindtijd)}</td>
                <td className="px-4 py-3">{dienst.pauzeMinuten} min</td>
                <td className="px-4 py-3">{Number(dienst.gewerkteUren).toLocaleString("nl-NL")}</td>
                <td className="whitespace-nowrap px-4 py-3">{euro(dienst.uurloon == null ? null : Number(dienst.uurloon))}</td>
                <td className="whitespace-nowrap px-4 py-3">{euro(dienst.loonkosten == null ? null : Number(dienst.loonkosten))}</td>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{dienst.bronTab} · rij {dienst.bronRij ?? "—"}</td>
              </tr>)}
              {historischeDiensten.length === 0 && <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-500">Er zijn nog geen historische diensten geïmporteerd.</td></tr>}
            </tbody>
          </table>
        </div>
        {historischeDiensten.length === 500 && <p className="text-xs text-slate-500">Maximaal 500 meest recente diensten getoond.</p>}
      </section>
    </main>
  );
}
