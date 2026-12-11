import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { kalenderDatumUTC, lokaleDatumSleutel } from "@/lib/planning/tijd";
import { berekenGewerkteUren } from "@/lib/verloning/pauze";
import { berekenUniekeUrenPerInterval } from "@/lib/verloning/overlappendeUren";
import PageLayout from "@/components/ui/PageLayout";
import PageToolbar from "@/components/ui/PageToolbar";
import StartSaldoForm from "@/components/contracturen/StartSaldoForm";
import SeizoensNormForm from "@/components/contracturen/SeizoensNormForm";

export const dynamic = "force-dynamic";
const HUIDIG_JAAR = new Date().getFullYear();
const JAREN = [HUIDIG_JAAR, HUIDIG_JAAR + 1] as const;

function datumUTC(datum: Date) {
  return new Date(Date.UTC(datum.getUTCFullYear(), datum.getUTCMonth(), datum.getUTCDate()));
}
function maandagVanWeek(datum: Date) {
  const resultaat = datumUTC(datum);
  resultaat.setUTCDate(resultaat.getUTCDate() - ((resultaat.getUTCDay() + 6) % 7));
  return resultaat;
}
function formatUren(uren: number | null | undefined) {
  if (uren === null || uren === undefined || !Number.isFinite(uren)) return "—";
  return new Intl.NumberFormat("nl-NL", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(uren);
}
function formatDatum(datum: Date) {
  return new Intl.DateTimeFormat("nl-NL", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(datum);
}

export default async function ContracturenPage() {
  const gebruiker = await getCurrentUser();
  if (!gebruiker) redirect("/login");
  const organisatieIds = gebruiker.organisaties.filter((relatie) =>
    relatie.actief && relatie.organisatie.actief &&
    ["eigenaar", "super admin"].includes(relatie.rol.naam.trim().toLowerCase()),
  ).map((relatie) => relatie.organisatieId);
  if (organisatieIds.length === 0) redirect("/dashboard");

  const vandaag = kalenderDatumUTC(lokaleDatumSleutel(new Date()));
  const jaarStart = new Date(Date.UTC(JAREN[0], 0, 1));
  const jaarEindeExclusief = new Date(Date.UTC(JAREN[1] + 1, 0, 1));
  const medewerkers = await prisma.medewerker.findMany({
    where: { actief: true, contractType: "VAST", vestigingen: { some: { vestiging: { actief: true, organisatieId: { in: organisatieIds } } } } },
    orderBy: [{ achternaam: "asc" }, { voornaam: "asc" }],
    include: { vestigingen: { where: { vestiging: { actief: true, organisatieId: { in: organisatieIds } } }, include: { vestiging: { select: { id: true, naam: true } } } } },
  });
  if (medewerkers.length === 0) return <PageLayout><PageToolbar title="Contracturen" /><div className="rounded-2xl border border-slate-200 bg-white p-8"><h2 className="text-lg font-semibold text-slate-900">Geen vaste medewerkers gevonden</h2><p className="mt-2 text-sm text-slate-600">Actieve medewerkers met een vast contract verschijnen hier.</p></div></PageLayout>;

  const medewerkerIds = medewerkers.map((medewerker) => medewerker.id);
  const vestigingIds = Array.from(new Set(medewerkers.flatMap((medewerker) => medewerker.vestigingen.map((relatie) => relatie.vestiging.id))));
  const [seizoenen, registraties, normen] = await Promise.all([
    prisma.vestigingSeizoen.findMany({ where: { vestigingId: { in: vestigingIds }, jaar: { in: [...JAREN] } }, select: { vestigingId: true, jaar: true, startDatum: true, eindDatum: true } }),
    prisma.urenRegistratie.findMany({ where: { medewerkerId: { in: medewerkerIds }, vestigingId: { in: vestigingIds }, status: "DEFINITIEF", datum: { gte: jaarStart, lt: jaarEindeExclusief } }, select: { id: true, medewerkerId: true, vestigingId: true, datum: true, gewerkteUren: true, werkelijkeBegintijd: true, werkelijkeEindtijd: true } }),
    prisma.medewerkerSeizoenNorm.findMany({ where: { medewerkerId: { in: medewerkerIds }, jaar: { in: [...JAREN] } }, select: { medewerkerId: true, jaar: true, doelUren: true } }),
  ]);

  // Eén overlap-sleutel per medewerker/dag: werk op Nijmegen en Roermond telt
  // gezamenlijk, maar overlappende registraties worden nooit dubbel geteld.
  const uniekeUren = berekenUniekeUrenPerInterval(
    registraties.filter((r) => r.werkelijkeBegintijd && r.werkelijkeEindtijd).map((r) => ({
      id: r.id, medewerkerId: r.medewerkerId, vestigingId: "gezamenlijk-seizoen", datum: r.datum,
      begintijd: r.werkelijkeBegintijd!, eindtijd: r.werkelijkeEindtijd!,
    })),
    berekenGewerkteUren,
  );
  const rijen = medewerkers.flatMap((medewerker) => {
    const eigenVestigingen = medewerker.vestigingen.map((relatie) => relatie.vestiging.id);
    const eigenRegistraties = registraties.filter((r) => r.medewerkerId === medewerker.id && eigenVestigingen.includes(r.vestigingId));
    const legacyNorm = medewerker.jaarUrenNorm === null ? null : Number(medewerker.jaarUrenNorm);
    return JAREN.map((jaar) => {
      const eigenSeizoenen = seizoenen.filter((s) => eigenVestigingen.includes(s.vestigingId) && s.jaar === jaar);
      const start = eigenSeizoenen.length ? new Date(Math.min(...eigenSeizoenen.map((s) => datumUTC(s.startDatum).getTime()))) : null;
      const einde = eigenSeizoenen.length ? new Date(Math.max(...eigenSeizoenen.map((s) => datumUTC(s.eindDatum).getTime()))) : null;
      const normRecord = normen.find((n) => n.medewerkerId === medewerker.id && n.jaar === jaar);
      const doelUren = normRecord ? Number(normRecord.doelUren) : legacyNorm;
      const gewerkt = start && einde ? eigenRegistraties.filter((r) => {
        const dag = datumUTC(r.datum);
        const vestigingSeizoen = eigenSeizoenen.find((s) => s.vestigingId === r.vestigingId);
        return vestigingSeizoen !== undefined && dag >= datumUTC(vestigingSeizoen.startDatum) && dag <= datumUTC(vestigingSeizoen.eindDatum);
      }).reduce((som, r) => som + (r.werkelijkeBegintijd && r.werkelijkeEindtijd ? (uniekeUren.get(r.id) ?? 0) : Number(r.gewerkteUren)), 0) : 0;
      let resterendeWeken = 0;
      if (start && einde && einde >= vandaag) {
        const cursor = maandagVanWeek(vandaag > start ? vandaag : start);
        const laatsteWeek = maandagVanWeek(einde);
        while (cursor <= laatsteWeek) { resterendeWeken++; cursor.setUTCDate(cursor.getUTCDate() + 7); }
      }
      const resterend = doelUren === null ? null : doelUren - gewerkt;
      const perWeek = resterend === null ? null : resterendeWeken > 0 ? Math.max(0, resterend) / resterendeWeken : Math.max(0, resterend);
      const startSaldo = medewerker.contractUrenStartSaldo === null ? null : Number(medewerker.contractUrenStartSaldo);
      const peildatum = medewerker.contractUrenStartPeildatum ? datumUTC(medewerker.contractUrenStartPeildatum) : null;
      return {
        id: `${medewerker.id}-${jaar}`, medewerkerId: medewerker.id,
        naam: [medewerker.voornaam, medewerker.tussenvoegsel, medewerker.achternaam].filter(Boolean).join(" "),
        jaar, doelUren, gewerkt: Math.round(gewerkt * 100) / 100,
        resterend: resterend === null ? null : Math.round(resterend * 100) / 100,
        resterendeWeken, perWeek: perWeek === null ? null : Math.round(perWeek * 100) / 100,
        start, einde, startSaldo, peildatum, startSaldoNotitie: medewerker.contractUrenStartNotitie,
        vestigingen: medewerker.vestigingen.map((v) => v.vestiging.naam).join(", "),
      };
    });
  });

  return <PageLayout>
    <PageToolbar title="Contracturen" />
    <div className="space-y-5">
      <p className="text-sm text-slate-600">De seizoensnorm is één gezamenlijk doel per medewerker. Alle definitieve uren bij de gekoppelde vestigingen tellen mee. De normale wekelijkse contracturen blijven daarnaast ongewijzigd van toepassing.</p>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-semibold text-slate-900">Seizoensbalans per medewerker</h2>
          <p className="mt-1 text-sm text-slate-500">Bij meerdere vestigingen gebruiken we de vroegste seizoensstart en de laatste seizoenseinddatum. Overlappende werktijden tellen één keer.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>
              <th className="px-4 py-3">Medewerker / vestigingen</th><th className="px-4 py-3">Seizoen</th>
              <th className="px-4 py-3 text-right">Doel (uur)</th><th className="px-4 py-3 text-right">Gewerkt</th>
              <th className="px-4 py-3 text-right">Resterend</th><th className="px-4 py-3 text-right">Resterende weken</th>
              <th className="px-4 py-3 text-right">Benodigd per week</th><th className="px-4 py-3">Instellen doel</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rijen.map((rij) => <tr key={rij.id} className="align-top hover:bg-slate-50">
                <td className="px-4 py-3 font-medium text-slate-900"><a className="hover:underline" href={`/medewerkers/${encodeURIComponent(rij.medewerkerId)}?tab=contract`}>{rij.naam}</a><p className="mt-1 text-xs font-normal text-slate-500">{rij.vestigingen}</p>
                  {rij.jaar === HUIDIG_JAAR && <details className="mt-2 text-xs font-normal text-slate-600"><summary className="cursor-pointer select-none text-slate-500 hover:text-slate-800">Startsaldo aanpassen</summary><StartSaldoForm medewerkerId={rij.medewerkerId} medewerkerNaam={rij.naam} startSaldo={rij.startSaldo} peildatum={rij.peildatum ? rij.peildatum.toISOString().slice(0, 10) : null} notitie={rij.startSaldoNotitie} /></details>}
                </td>
                <td className="px-4 py-3"><span className="font-semibold text-slate-700">{rij.jaar}</span>{rij.start && rij.einde ? <p className="mt-1 whitespace-nowrap text-xs text-slate-500">{formatDatum(rij.start)} – {formatDatum(rij.einde)}</p> : <p className="mt-1 text-xs text-amber-700">Seizoen niet ingesteld</p>}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatUren(rij.doelUren)}{rij.doelUren === null && <p className="text-xs text-amber-700">Doel instellen</p>}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatUren(rij.gewerkt)}</td>
                <td className={`px-4 py-3 text-right font-semibold tabular-nums ${rij.resterend !== null && rij.resterend < 0 ? "text-emerald-700" : "text-slate-900"}`}>{formatUren(rij.resterend)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{rij.resterendeWeken}</td>
                <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatUren(rij.perWeek)}</td>
                <td className="px-4 py-3"><SeizoensNormForm medewerkerId={rij.medewerkerId} medewerkerNaam={rij.naam} jaar={rij.jaar} doelUren={rij.doelUren} /></td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-slate-500">Alleen definitieve urenregistraties tellen mee. Bij een medewerker die op meerdere locaties werkt, worden uren van alle gekoppelde locaties samengevoegd. Als de geregistreerde werktijden overlappen, wordt die tijd niet dubbel geteld. Het benodigde weekgemiddelde is het resterende doel gedeeld door de resterende kalenderweken tot en met de laatste seizoensweek.</p>
    </div>
  </PageLayout>;
}
