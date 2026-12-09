import { redirect } from "next/navigation";
import { BarChart3, CalendarDays, Clock3, Euro, Users, Wallet } from "lucide-react";
import { getCurrentUser, heeftRol, hasPermissionForVestiging, isEigenaar } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { permissions } from "@/lib/permissions";
import { berekenGewerkteUren } from "@/lib/verloning/pauze";
import { berekenUniekeUrenPerInterval } from "@/lib/verloning/overlappendeUren";
import { begrensRapportageRegels } from "@/lib/contracturen/berekening";
import LiveRefresh from "./LiveRefresh";

type SnapshotMedewerker = { medewerkerId: string; naam: string; uren: number };
type SnapshotDienst = { datum: string; begintijd?: string; eindtijd?: string; medewerkers: { medewerkerId: string; naam: string }[] };
type WeekSnapshot = { versie?: number; medewerkers?: SnapshotMedewerker[]; diensten?: SnapshotDienst[]; ontbrekendUurloon?: number };

const euro = (value: number) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(value);
const uren = (value: number) => new Intl.NumberFormat("nl-NL", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value) + " uur";
const pct = (value: number | null) => value == null ? "—" : value.toFixed(1).replace(".", ",") + "%";

function getISOWeek(datum: Date) {
  const d = new Date(Date.UTC(datum.getUTCFullYear(), datum.getUTCMonth(), datum.getUTCDate()));
  const dag = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dag);
  const jaar = d.getUTCFullYear();
  const eerste = new Date(Date.UTC(jaar, 0, 4));
  const eersteDag = eerste.getUTCDay() || 7;
  return { jaar, weeknummer: Math.ceil((((d.getTime() - eerste.getTime()) / 86400000) + eersteDag - 1) / 7) };
}

function datumVanLokaleBegintijd(begintijd: Date) {
  const delen = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(begintijd);
  const jaar = delen.find((d) => d.type === "year")?.value;
  const maand = delen.find((d) => d.type === "month")?.value;
  const dag = delen.find((d) => d.type === "day")?.value;
  return new Date(Date.UTC(Number(jaar), Number(maand) - 1, Number(dag)));
}

function dienstValtInWeek(dienst: { begintijd: Date }, jaar: number, weeknummer: number) {
  const iso = getISOWeek(datumVanLokaleBegintijd(dienst.begintijd));
  return iso.jaar === jaar && iso.weeknummer === weeknummer;
}

function normaliseerHistorischeNaam(naam: string) {
  return naam.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
}

function historischeDienstIsDubbel(
  historisch: { begintijd: Date; eindtijd: Date; medewerkerId: string | null; medewerkerNaam: string },
  reguliereDiensten: Array<{
    begintijd: Date | string;
    eindtijd: Date | string;
    medewerkers: Array<{ medewerkerId?: string | null; naam?: string | null }>;
  }>,
) {
  const start = historisch.begintijd.getTime();
  const einde = historisch.eindtijd.getTime();
  const naam = normaliseerHistorischeNaam(historisch.medewerkerNaam);
  return reguliereDiensten.some((dienst) => {
    if (new Date(dienst.begintijd).getTime() !== start || new Date(dienst.eindtijd).getTime() !== einde) return false;
    return dienst.medewerkers.some((medewerker) =>
      (historisch.medewerkerId != null && medewerker.medewerkerId === historisch.medewerkerId) ||
      (typeof medewerker.naam === "string" && normaliseerHistorischeNaam(medewerker.naam) === naam)
    );
  });
}

function Kpi({ label, value, detail, icon: Icon, positive }: {
  label: string; value: string; detail: string; icon: React.ComponentType<{ size?: number }>; positive?: boolean;
}) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex items-center justify-between gap-3"><p className="text-sm font-medium text-slate-500">{label}</p><span className="rounded-xl bg-slate-100 p-2 text-slate-600"><Icon size={18} /></span></div>
    <p className={"mt-3 text-2xl font-bold tracking-tight " + (positive ? "text-emerald-700" : "text-slate-900")}>{value}</p>
    <p className="mt-1 text-xs text-slate-500">{detail}</p>
  </div>;
}

export default async function ManagementbarometerPage({
  searchParams,
}: {
  searchParams: Promise<{ jaar?: string; vestiging?: string }>;
}) {
  const gebruiker = await getCurrentUser();
  if (!gebruiker) redirect("/login");
  const eigenaar = await isEigenaar();
  const teamleider = await heeftRol("teamleider");
  if (!eigenaar && !teamleider) redirect("/dashboard");

  const params = await searchParams;
  const huidigJaar = new Date().getFullYear();
  const gevraagdJaar = Number(params.jaar);
  const eersteBeschikbareJaar = 2026;
  const jaar = Number.isInteger(gevraagdJaar) && gevraagdJaar >= eersteBeschikbareJaar && gevraagdJaar <= huidigJaar + 5
    ? gevraagdJaar : huidigJaar;

  const alleVestigingen = await prisma.vestiging.findMany({
    where: { actief: true, organisatie: { actief: true } },
    select: { id: true, naam: true, seizoenStart: true, seizoenEinde: true },
    orderBy: { naam: "asc" },
  });
  const toegankelijkeVestigingen = eigenaar ? alleVestigingen : (await Promise.all(
    alleVestigingen.map(async (vestiging) => ({
      vestiging,
      toegang: await hasPermissionForVestiging(permissions.rapportages.view, vestiging.id),
    })),
  )).filter((item) => item.toegang).map((item) => item.vestiging);
  if (toegankelijkeVestigingen.length === 0) redirect("/dashboard");

  const geselecteerdeVestiging = params.vestiging && params.vestiging !== "alle" &&
    toegankelijkeVestigingen.some((item) => item.id === params.vestiging) ? params.vestiging : "alle";
  const vestigingIds = geselecteerdeVestiging === "alle" ? toegankelijkeVestigingen.map((item) => item.id) : [geselecteerdeVestiging];

  const weken = await prisma.week.findMany({
    where: { jaar, vestigingId: { in: vestigingIds } },
    include: {
      vestiging: { select: { id: true, naam: true } }, loonkostenWeek: true,
      diensten: { orderBy: { datum: "asc" }, include: { bezetting: {
        where: { medewerkerId: { not: null }, status: { not: "AFGEZEGD" } },
        include: { medewerker: { select: {
          id: true, voornaam: true, achternaam: true, uurloon: true, contractType: true, contractUren: true,
          loonperiodes: { where: { actief: true }, select: { uurloon: true, periodeStart: true, periodeEinde: true }, orderBy: { periodeStart: "desc" } },
        } } },
      } } },
    },
    orderBy: [{ weeknummer: "asc" }, { vestiging: { naam: "asc" } }],
  });

  const historischeWeken = await prisma.week.findMany({
    where: { jaar: { in: [jaar - 1, jaar - 2] }, vestigingId: { in: vestigingIds } },
    select: { vestigingId: true, jaar: true, weeknummer: true, status: true, loonkostenWeek: { select: { omzet: true } } },
  });
  const vorigJaarOmzet = new Map<string, number>();
  const groeiPerVestiging = new Map<string, number>();
  const groeiWaarden = new Map<string, number[]>();
  for (const vorig of historischeWeken) {
    if (vorig.jaar === jaar - 1 && vorig.loonkostenWeek) vorigJaarOmzet.set(vorig.vestigingId + "-" + vorig.weeknummer, Number(vorig.loonkostenWeek.omzet) || 0);
    if (vorig.jaar === jaar - 1 && vorig.status === "AFGESLOTEN" && vorig.loonkostenWeek) {
      const tweeTerug = historischeWeken.find((x) => x.vestigingId === vorig.vestigingId && x.jaar === jaar - 2 && x.weeknummer === vorig.weeknummer && x.status === "AFGESLOTEN" && x.loonkostenWeek);
      const vorigBedrag = Number(vorig.loonkostenWeek.omzet) || 0;
      const tweeBedrag = tweeTerug?.loonkostenWeek ? Number(tweeTerug.loonkostenWeek.omzet) || 0 : 0;
      if (vorigBedrag > 0 && tweeBedrag > 0) {
        const waarden = groeiWaarden.get(vorig.vestigingId) ?? [];
        waarden.push(vorigBedrag / tweeBedrag - 1);
        groeiWaarden.set(vorig.vestigingId, waarden);
      }
    }
  }
  for (const [vestigingId, waarden] of groeiWaarden) groeiPerVestiging.set(vestigingId, waarden.reduce((sum, value) => sum + value, 0) / waarden.length);
  const normInstelling = await prisma.instelling.findUnique({ where: { sleutel: "loonkosten_doel_percentage" }, select: { waarde: true } });
  const doelPercentage = normInstelling ? Number(normInstelling.waarde) : 20;

  const vestigingWeken: {
    vestigingId: string; vestigingNaam: string; weeknummer: number; omzet: number; uren: number;
    kosten: number; percentage: number | null; besparingEuro: number; besparingUren: number; ontbrekendUurloon: number;
  }[] = [];
  const medewerkersMap = new Map<string, { medewerkerId: string; naam: string; uren: number; dagen: Set<string> }>();

  for (const week of weken) {
    const loonkosten = week.loonkostenWeek;
    let omzet = Number(loonkosten?.omzet) || 0;
    if (week.status !== "AFGESLOTEN" && loonkosten?.omzet == null) {
      const vorig = vorigJaarOmzet.get(week.vestigingId + "-" + week.weeknummer);
      const groei = groeiPerVestiging.get(week.vestigingId);
      if (vorig != null && groei != null) omzet = vorig * (1 + groei);
    }
    let totaalUren = 0;
    let kosten = 0;
    let gemiddeldUurloon = 0;
    let ontbrekendUurloon = 0;
    let snapshot: WeekSnapshot = {};

    if (week.status === "AFGESLOTEN") {
      if (!loonkosten?.afgeslotenOp || !loonkosten.snapshot || typeof loonkosten.snapshot !== "object") continue;
      snapshot = loonkosten.snapshot as unknown as WeekSnapshot;
      // Versie 5 bevat al de historische medewerker- en dienstgegevens die
      // ook de reguliere loonkostenrapportage als betrouwbare bron accepteert.
      // Oudere of incomplete snapshots niet als historische bron gebruiken.
      if ((snapshot.versie ?? 0) < 5 || !Array.isArray(snapshot.medewerkers) || !Array.isArray(snapshot.diensten)) continue;
      totaalUren = Number(loonkosten.totaalUren) || 0;
      kosten = Number(loonkosten.totaalKosten) || 0;
      gemiddeldUurloon = Number(loonkosten.gemiddeldUurloon) || (totaalUren > 0 ? kosten / totaalUren : 0);
      ontbrekendUurloon = Number(snapshot.ontbrekendUurloon ?? 0);

      const actueleWeekDiensten = week.diensten.filter((dienst) => dienstValtInWeek(dienst, jaar, week.weeknummer));
      const snapshotHeeftVerkeerdeWeekdiensten = snapshot.diensten.some((dienst) =>
        dienst.begintijd && !dienstValtInWeek({ begintijd: new Date(dienst.begintijd) }, jaar, week.weeknummer),
      );
      const actueleUrenPerMedewerker = new Map<string, number>();
      const contractInfo = new Map<string, { contractType: string | null; contractUren: number | null }>();
      for (const dienst of actueleWeekDiensten) {
        const dienstUren = berekenGewerkteUren(dienst.begintijd, dienst.eindtijd).gewerkteUren;
        for (const bezetting of dienst.bezetting) {
          if (!bezetting.medewerker) continue;
          contractInfo.set(bezetting.medewerker.id, {
            contractType: bezetting.medewerker.contractType,
            contractUren: bezetting.medewerker.contractUren == null ? null : Number(bezetting.medewerker.contractUren),
          });
          actueleUrenPerMedewerker.set(bezetting.medewerker.id, (actueleUrenPerMedewerker.get(bezetting.medewerker.id) ?? 0) + dienstUren);
        }
      }
      const vergelijkUren = new Map<string, number>();
      for (const [medewerkerId, medewerkerUren] of actueleUrenPerMedewerker) {
        const contract = contractInfo.get(medewerkerId);
        vergelijkUren.set(medewerkerId, (snapshot.versie ?? 0) >= 6 && contract?.contractType === "VAST" && contract.contractUren !== null
          ? Math.min(medewerkerUren, Math.max(0, contract.contractUren))
          : medewerkerUren);
      }
      const snapshotHeeftVerouderdeUren = snapshot.medewerkers.some((medewerker) =>
        Math.abs((vergelijkUren.get(medewerker.medewerkerId) ?? 0) - medewerker.uren) > 0.001,
      ) || Array.from(actueleUrenPerMedewerker.keys()).some((id) =>
        !snapshot.medewerkers!.some((medewerker) => medewerker.medewerkerId === id),
      );

      const actueleLoonregels = actueleWeekDiensten.flatMap((dienst) => dienst.bezetting.filter((b) => b.medewerker).map((b) => {
        const m = b.medewerker!;
        const actief = m.loonperiodes.find((p) => p.periodeStart <= dienst.datum && p.periodeEinde >= dienst.datum);
        const uurloon = actief ? Number(actief.uurloon) : m.uurloon == null ? null : Number(m.uurloon);
        const gewerkteUren = berekenGewerkteUren(dienst.begintijd, dienst.eindtijd).gewerkteUren;
        return { medewerkerId: m.id, naam: [m.voornaam, m.achternaam].filter(Boolean).join(" "), uren: gewerkteUren,
          uurloon, kosten: uurloon == null ? null : gewerkteUren * uurloon };
      }));
      const snapshotMistLoongegevens = Number(snapshot.ontbrekendUurloon ?? 0) > 0 &&
        actueleLoonregels.length > 0 && actueleLoonregels.every((regel) => regel.kosten !== null);

      if (snapshotHeeftVerkeerdeWeekdiensten || snapshotHeeftVerouderdeUren || snapshotMistLoongegevens) {
        // Herbereken ook afgesloten weken wanneer de momentopname nog ontbrekende
        // lonen markeert, maar de actuele diensten inmiddels wel een loon bevatten.
        // Een uurloon van 0 is geldig; alleen null geldt als ontbrekend.
        const regels = actueleLoonregels;
        totaalUren = regels.reduce((sum, regel) => sum + regel.uren, 0);
        kosten = regels.reduce((sum, regel) => sum + (regel.kosten ?? 0), 0);
        const urenMetLoon = regels.reduce((sum, regel) => sum + (regel.kosten == null ? 0 : regel.uren), 0);
        gemiddeldUurloon = urenMetLoon > 0 ? kosten / urenMetLoon : 0;
        ontbrekendUurloon = regels.filter((regel) => regel.kosten == null).length;
        snapshot = {
          medewerkers: Array.from(regels.reduce((map, regel) => {
            const row = map.get(regel.medewerkerId) ?? { medewerkerId: regel.medewerkerId, naam: regel.naam, uren: 0 };
            row.uren += regel.uren; map.set(regel.medewerkerId, row); return map;
          }, new Map<string, SnapshotMedewerker>()).values()),
          diensten: actueleWeekDiensten.map((dienst) => ({
            datum: dienst.datum.toISOString(), begintijd: dienst.begintijd.toISOString(), eindtijd: dienst.eindtijd.toISOString(),
            medewerkers: dienst.bezetting.filter((b) => b.medewerker).map((b) => ({
              medewerkerId: b.medewerker!.id, naam: [b.medewerker!.voornaam, b.medewerker!.achternaam].filter(Boolean).join(" "),
            })),
          })),
          ontbrekendUurloon,
        };
      }
    } else {
      const actueleWeekDiensten = week.diensten.filter((dienst) => dienstValtInWeek(dienst, jaar, week.weeknummer));
      const bezettingen = actueleWeekDiensten.flatMap((dienst) => dienst.bezetting.filter((b) => b.medewerker).map((b) => ({
        id: b.id, medewerkerId: b.medewerker!.id, vestigingId: week.vestigingId,
        datum: dienst.datum, begintijd: dienst.begintijd, eindtijd: dienst.eindtijd,
      })));
      const urenPerBezetting = berekenUniekeUrenPerInterval(bezettingen, berekenGewerkteUren);
      const regels = actueleWeekDiensten.flatMap((dienst) => dienst.bezetting.filter((b) => b.medewerker).map((b) => {
        const m = b.medewerker!;
        const actief = m.loonperiodes.find((p) => p.periodeStart <= dienst.datum && p.periodeEinde >= dienst.datum);
        const uurloon = actief ? Number(actief.uurloon) : m.uurloon == null ? null : Number(m.uurloon);
        const uren = urenPerBezetting.get(b.id) ?? 0;
        return { datum: dienst.datum.toISOString().slice(0, 10), medewerkerId: m.id,
          medewerkerNaam: [m.voornaam, m.achternaam].filter(Boolean).join(" "), uren, uurloon,
          kosten: uurloon == null ? null : uren * uurloon, contractType: m.contractType,
          contractUren: m.contractUren == null ? null : Number(m.contractUren) };
      }));
      begrensRapportageRegels(regels);
      totaalUren = regels.reduce((sum, r) => sum + r.uren, 0);
      kosten = regels.reduce((sum, r) => sum + (r.kosten ?? 0), 0);
      const urenMetLoon = regels.reduce((sum, r) => sum + (r.kosten == null ? 0 : r.uren), 0);
      gemiddeldUurloon = urenMetLoon > 0 ? kosten / urenMetLoon : 0;
      ontbrekendUurloon = regels.filter((r) => r.kosten == null).length;
      snapshot = {
        medewerkers: Array.from(regels.reduce((map, r) => {
          const row = map.get(r.medewerkerId) ?? { medewerkerId: r.medewerkerId, naam: r.medewerkerNaam, uren: 0 };
          row.uren += r.uren; map.set(r.medewerkerId, row); return map;
        }, new Map<string, SnapshotMedewerker>()).values()),
        diensten: actueleWeekDiensten.map((d) => ({ datum: d.datum.toISOString(), medewerkers: d.bezetting.filter((b) => b.medewerker).map((b) => ({
          medewerkerId: b.medewerker!.id, naam: [b.medewerker!.voornaam, b.medewerker!.achternaam].filter(Boolean).join(" "),
        })) })),
        ontbrekendUurloon,
      };
    }
    const compleet = ontbrekendUurloon === 0 && gemiddeldUurloon > 0 && omzet > 0;
    const budget = omzet * (doelPercentage / 100);
    const besparingEuro = compleet ? budget - kosten : 0;
    const besparingUren = compleet ? besparingEuro / gemiddeldUurloon : 0;
    vestigingWeken.push({
      vestigingId: week.vestigingId, vestigingNaam: week.vestiging.naam, weeknummer: week.weeknummer,
      omzet, uren: totaalUren, kosten, percentage: omzet > 0 ? kosten / omzet * 100 : null,
      besparingEuro, besparingUren, ontbrekendUurloon,
    });

    const dagenPerMedewerker = new Map<string, Set<string>>();
    for (const dienst of snapshot.diensten ?? []) {
      const dag = String(dienst.datum).slice(0, 10);
      for (const medewerker of dienst.medewerkers ?? []) {
        const dagen = dagenPerMedewerker.get(medewerker.medewerkerId) ?? new Set<string>();
        dagen.add(dag);
        dagenPerMedewerker.set(medewerker.medewerkerId, dagen);
      }
    }
    for (const medewerker of snapshot.medewerkers ?? []) {
      const huidig = medewerkersMap.get(medewerker.medewerkerId) ?? {
        medewerkerId: medewerker.medewerkerId, naam: medewerker.naam, uren: 0, dagen: new Set<string>(),
      };
      huidig.naam = medewerker.naam || huidig.naam;
      huidig.uren += Number(medewerker.uren) || 0;
      for (const dag of dagenPerMedewerker.get(medewerker.medewerkerId) ?? []) huidig.dagen.add(dag);
      medewerkersMap.set(medewerker.medewerkerId, huidig);
    }
  }

  // Historische diensten uit de aparte archiefregistratie worden naast de
  // bestaande snapshots toegevoegd. Daardoor blijven oude uurloon- en
  // kostenmomentopnames zichtbaar zonder de bevroren weekomzet aan te passen.
  const historischeDiensten = await prisma.historischeDienst.findMany({
    where: {
      vestigingId: { in: vestigingIds },
      datum: { gte: new Date(Date.UTC(jaar, 0, 1)), lt: new Date(Date.UTC(jaar + 1, 0, 1)) },
      status: "GEWERKT",
    },
    select: {
      vestigingId: true, medewerkerId: true, medewerkerNaam: true, datum: true,
      begintijd: true, eindtijd: true, gewerkteUren: true, uurloon: true, loonkosten: true,
    },
  });
  const historischeWeekMap = new Map<string, {
    vestigingId: string; vestigingNaam: string; weeknummer: number;
    uren: number; kosten: number; ontbrekendUurloon: number;
  }>();
  const naamPerVestiging = new Map(toegankelijkeVestigingen.map((vestiging) => [vestiging.id, vestiging.naam]));
  for (const dienst of historischeDiensten) {
    const { weeknummer } = getISOWeek(dienst.datum);
    const reguliereWeek = weken.find((week) => week.vestigingId === dienst.vestigingId && week.weeknummer === weeknummer);
    const snapshotDiensten = (reguliereWeek?.loonkostenWeek?.snapshot as unknown as { diensten?: Array<{ begintijd?: string; eindtijd?: string; medewerkers?: Array<{ medewerkerId?: string | null; naam?: string | null }> }> } | null)?.diensten ?? [];
    const reguliereDiensten = [
      ...(reguliereWeek?.diensten ?? []).map((regulier) => ({
        begintijd: regulier.begintijd,
        eindtijd: regulier.eindtijd,
        medewerkers: regulier.bezetting.filter((b) => b.medewerker).map((b) => ({
          medewerkerId: b.medewerkerId,
          naam: [b.medewerker!.voornaam, b.medewerker!.achternaam].filter(Boolean).join(" "),
        })),
      })),
      ...snapshotDiensten.filter((item) => item.begintijd && item.eindtijd).map((item) => ({
        begintijd: item.begintijd!,
        eindtijd: item.eindtijd!,
        medewerkers: item.medewerkers ?? [],
      })),
    ];
    if (historischeDienstIsDubbel(dienst, reguliereDiensten)) continue;
    const sleutel = dienst.vestigingId + "-" + weeknummer;
    const week = historischeWeekMap.get(sleutel) ?? {
      vestigingId: dienst.vestigingId,
      vestigingNaam: naamPerVestiging.get(dienst.vestigingId) ?? "Vestiging",
      weeknummer, uren: 0, kosten: 0, ontbrekendUurloon: 0,
    };
    const dienstUren = Number(dienst.gewerkteUren);
    week.uren += dienstUren;
    if (dienst.loonkosten == null) week.ontbrekendUurloon += 1;
    else week.kosten += Number(dienst.loonkosten);
    historischeWeekMap.set(sleutel, week);

    const medewerkerSleutel = dienst.medewerkerId ?? "historisch:" + dienst.vestigingId + ":" + dienst.medewerkerNaam.trim().toLowerCase();
    const medewerker = medewerkersMap.get(medewerkerSleutel) ?? {
      medewerkerId: medewerkerSleutel, naam: dienst.medewerkerNaam, uren: 0, dagen: new Set<string>(),
    };
    medewerker.uren += dienstUren;
    medewerker.dagen.add(dienst.datum.toISOString().slice(0, 10));
    medewerkersMap.set(medewerkerSleutel, medewerker);
  }
  const historischeZonderOmzet = Array.from(historischeWeekMap.values()).filter((historisch) =>
    !weken.some((week) => week.vestigingId === historisch.vestigingId &&
      week.weeknummer === historisch.weeknummer && Number(week.loonkostenWeek?.omzet) > 0),
  );
  for (const historisch of historischeWeekMap.values()) {
    // Alleen toevoegen aan de cumulatieve loonkostenbarometer als voor die
    // week al omzet in ERP bestaat. Zo blijft een historische week zonder
    // omzetimport zichtbaar, maar vervuilt deze het jaarpercentage niet.
    const bestaand = vestigingWeken.find((week) => week.vestigingId === historisch.vestigingId && week.weeknummer === historisch.weeknummer);
    const bronWeek = weken.find((week) => week.vestigingId === historisch.vestigingId && week.weeknummer === historisch.weeknummer);
    const omzet = Number(bronWeek?.loonkostenWeek?.omzet) || 0;
    if (bestaand) {
      if (bestaand.omzet <= 0) continue;
      bestaand.uren += historisch.uren;
      bestaand.kosten += historisch.kosten;
      bestaand.ontbrekendUurloon += historisch.ontbrekendUurloon;
      bestaand.percentage = bestaand.kosten / bestaand.omzet * 100;
      const budget = bestaand.omzet * (doelPercentage / 100);
      bestaand.besparingEuro = historisch.ontbrekendUurloon === 0 ? budget - bestaand.kosten : 0;
      const gemiddeld = bestaand.uren > 0 ? bestaand.kosten / bestaand.uren : 0;
      bestaand.besparingUren = gemiddeld > 0 ? bestaand.besparingEuro / gemiddeld : 0;
    } else if (omzet > 0) {
      const urenTotaal = historisch.uren;
      const kostenTotaal = historisch.kosten;
      const budget = omzet * (doelPercentage / 100);
      const percentageHistorisch = kostenTotaal / omzet * 100;
      const besparing = historisch.ontbrekendUurloon === 0 ? budget - kostenTotaal : 0;
      const gemiddeld = urenTotaal > 0 ? kostenTotaal / urenTotaal : 0;
      vestigingWeken.push({
        vestigingId: historisch.vestigingId, vestigingNaam: historisch.vestigingNaam,
        weeknummer: historisch.weeknummer, omzet, uren: urenTotaal,
        kosten: kostenTotaal, percentage: percentageHistorisch, besparingEuro: besparing,
        besparingUren: gemiddeld > 0 ? besparing / gemiddeld : 0,
        ontbrekendUurloon: historisch.ontbrekendUurloon,
      });
    }
  }

  const weekMap = new Map<number, {
    weeknummer: number; omzet: number; uren: number; kosten: number; besparingEuro: number;
    besparingUren: number; vestigingen: Set<string>; onvolledig: boolean;
  }>();
  for (const week of vestigingWeken) {
    const rij = weekMap.get(week.weeknummer) ?? {
      weeknummer: week.weeknummer, omzet: 0, uren: 0, kosten: 0, besparingEuro: 0,
      besparingUren: 0, vestigingen: new Set<string>(), onvolledig: false,
    };
    rij.omzet += week.omzet;
    rij.uren += week.uren;
    rij.kosten += week.kosten;
    rij.besparingEuro += week.besparingEuro;
    rij.besparingUren += week.besparingUren;
    rij.vestigingen.add(week.vestigingNaam);
    if (week.ontbrekendUurloon > 0) rij.onvolledig = true;
    weekMap.set(week.weeknummer, rij);
  }
  const weekRijen = Array.from(weekMap.values()).sort((a, b) => a.weeknummer - b.weeknummer)
    .map((week) => ({ ...week, vestigingen: Array.from(week.vestigingen) }));
  const totaal = vestigingWeken.reduce((acc, week) => ({
    omzet: acc.omzet + week.omzet, uren: acc.uren + week.uren, kosten: acc.kosten + week.kosten,
    besparingEuro: acc.besparingEuro + week.besparingEuro, besparingUren: acc.besparingUren + week.besparingUren,
  }), { omzet: 0, uren: 0, kosten: 0, besparingEuro: 0, besparingUren: 0 });

  // Dezelfde persoon kan in historische snapshots onder meerdere medewerker-ID's
  // voorkomen (bijvoorbeeld na een herregistratie of vestigingsmigratie).
  // Groepeer daarom de Top 10 op genormaliseerde volledige naam en voeg dagen
  // als unieke kalenderdagen samen, zodat uren niet over losse regels versnipperen.
  const topMedewerkersMap = new Map<string, { naam: string; uren: number; dagen: Set<string> }>();
  for (const medewerker of medewerkersMap.values()) {
    const sleutel = normaliseerHistorischeNaam(medewerker.naam);
    if (!sleutel) continue;
    const totaal = topMedewerkersMap.get(sleutel) ?? { naam: medewerker.naam, uren: 0, dagen: new Set<string>() };
    totaal.uren += medewerker.uren;
    for (const dag of medewerker.dagen) totaal.dagen.add(dag);
    if (medewerker.naam.localeCompare(totaal.naam, "nl") < 0) totaal.naam = medewerker.naam;
    topMedewerkersMap.set(sleutel, totaal);
  }
  const topMedewerkers = Array.from(topMedewerkersMap.values()).map((medewerker) => ({
    medewerkerId: normaliseerHistorischeNaam(medewerker.naam), naam: medewerker.naam, uren: medewerker.uren,
    dagen: medewerker.dagen.size, gemiddeldPerDag: medewerker.dagen.size > 0 ? medewerker.uren / medewerker.dagen.size : 0,
  })).sort((a, b) => b.uren - a.uren).slice(0, 10);

  const vestigingTotalen = toegankelijkeVestigingen.filter((vestiging) => vestigingIds.includes(vestiging.id)).map((vestiging) => {
    const regels = vestigingWeken.filter((week) => week.vestigingId === vestiging.id);
    const omzet = regels.reduce((sum, week) => sum + week.omzet, 0);
    const kosten = regels.reduce((sum, week) => sum + week.kosten, 0);
    const urenTotaal = regels.reduce((sum, week) => sum + week.uren, 0);
    return {
      id: vestiging.id, naam: vestiging.naam, weken: regels.length, omzet, kosten, uren: urenTotaal,
      percentage: omzet > 0 ? kosten / omzet * 100 : null,
      besparingEuro: regels.reduce((sum, week) => sum + week.besparingEuro, 0),
      besparingUren: regels.reduce((sum, week) => sum + week.besparingUren, 0),
    };
  });

  const percentage = totaal.omzet > 0 ? totaal.kosten / totaal.omzet * 100 : null;
  const gemiddeldeUurkosten = totaal.uren > 0 ? totaal.kosten / totaal.uren : 0;
  const aantalOnvolledig = vestigingWeken.filter((week) => week.ontbrekendUurloon > 0).length;
  const aantalOpenWeken = weken.filter((week) => week.status !== "AFGESLOTEN").length;
  const huidig = new Date();
  const isoDag = huidig.getDay() || 7;
  const isoDonderdag = new Date(huidig);
  isoDonderdag.setDate(huidig.getDate() + 4 - isoDag);
  const huidigeIsoWeek = Math.ceil((((isoDonderdag.getTime() - new Date(isoDonderdag.getFullYear(), 0, 1).getTime()) / 86400000) + 1) / 7);
  const resterendeWeken = jaar > huidig.getFullYear() ? 52 : jaar === huidig.getFullYear() ? Math.max(1, 52 - huidigeIsoWeek + 1) : 0;
  const resterendPersoneelsbudget = Math.max(0, totaal.omzet * (doelPercentage / 100) - totaal.kosten);
  const resterendeUrenPerWeek = resterendeWeken > 0 && gemiddeldeUurkosten > 0 && totaal.omzet > 0 ? resterendPersoneelsbudget / gemiddeldeUurkosten / resterendeWeken : null;

  return (
    <main className="space-y-6">
      <header>
        <div className="mb-2 flex justify-end"><LiveRefresh /></div>
        <p className="text-sm font-medium text-slate-500">Management · Personeelsinzet</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Managementbarometer</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">Stuur op slimme personeelsinzet: ruimte creëren op rustige dagen en capaciteit inzetten wanneer de omzet daarom vraagt. De norm volgt het ingestelde doelpercentage voor loonkosten (standaard 20%).</p>
      </header>

      <form method="GET" className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row">
        <label className="flex-1 text-xs font-semibold text-slate-500">Jaar
          <select name="jaar" defaultValue={jaar} className="mt-1 block w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-900">
            {Array.from({ length: Math.max(1, huidigJaar + 4 - eersteBeschikbareJaar + 1) }, (_, index) => eersteBeschikbareJaar + index).map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="flex-1 text-xs font-semibold text-slate-500">Vestiging
          <select name="vestiging" defaultValue={geselecteerdeVestiging} className="mt-1 block w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-900">
            <option value="alle">Alle vestigingen</option>
            {toegankelijkeVestigingen.map((vestiging) => <option key={vestiging.id} value={vestiging.id}>{vestiging.naam}</option>)}
          </select>
        </label>
        <div className="flex items-end"><button className="w-full rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 sm:w-auto">Toepassen</button></div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-lg font-bold text-slate-900">Resultaat {jaar}</h2><p className="text-sm text-slate-500">Afgesloten weken zijn historisch vastgezet; open weken volgen de actuele planning · norm {pct(doelPercentage)} · {weekRijen.length} weken met gegevens</p></div>
        <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">Cumulatief vanaf 1 januari {jaar}</span>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Kpi label="Bespaarde uren" value={uren(totaal.besparingUren)} detail="Ruimte onder de ingestelde norm, omgerekend tegen gemiddelde uurkosten" icon={Clock3} positive={totaal.besparingUren >= 0} />
        <Kpi label="Bespaarde loonkosten" value={euro(totaal.besparingEuro)} detail="Verschil ten opzichte van het ingestelde personeelsbudget" icon={Euro} positive={totaal.besparingEuro >= 0} />
        <Kpi label="Totale omzet" value={euro(totaal.omzet)} detail="Omzet uit afgesloten weken" icon={BarChart3} />
        <Kpi label="Totaal ingezette uren" value={uren(totaal.uren)} detail="Uren uit afgesloten rapportages en actuele open planning" icon={Clock3} />
        <Kpi label="Personeelskosten / omzet" value={pct(percentage)} detail="Gewogen jaarpercentage: totale kosten ÷ totale omzet" icon={Wallet} positive={percentage !== null && percentage <= 20} />
        <Kpi label="Gemiddelde loonkosten per uur" value={gemiddeldeUurkosten > 0 ? euro(gemiddeldeUurkosten) : "—"} detail="Totale loonkosten ÷ ingezette uren" icon={Users} />
        <Kpi label="Resterende inzetbare uren per week (gemiddeld)" value={resterendeUrenPerWeek == null ? "—" : uren(resterendeUrenPerWeek)} detail="Resterend jaarbudget gedeeld door gemiddelde uurkosten en resterende weken" icon={Clock3} positive={resterendeUrenPerWeek !== null && resterendeUrenPerWeek > 0} />
      </section>

      {aantalOnvolledig > 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{aantalOnvolledig} vestigingsweek/weken heeft/hebben ontbrekende uurlonen. Voor die weken wordt geen besparing berekend; het totale kostenpercentage kan daardoor onvolledig zijn.</div>}

      {weekRijen.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <CalendarDays className="mx-auto text-slate-400" size={30} />
          <h3 className="mt-3 font-semibold text-slate-900">Nog geen weekgegevens in {jaar}</h3>
          <p className="mt-1 text-sm text-slate-500">Zodra weekplanning en omzetgegevens beschikbaar zijn, verschijnen de cijfers hier automatisch.</p>
        </div>
      ) : (
        <>
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-5 py-4"><h3 className="font-bold text-slate-900">Wekelijkse ontwikkeling</h3><p className="mt-1 text-xs text-slate-500">Cijfers worden per week en vestiging opgeteld. Open weken volgen de actuele planning. Positief betekent ruimte onder de norm; negatief betekent boven de norm.</p></div>
            <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Week</th><th className="px-4 py-3 text-right">Omzet</th><th className="px-4 py-3 text-right">Ingezette uren</th><th className="px-4 py-3 text-right">Loonkosten</th><th className="px-4 py-3 text-right">% omzet</th><th className="px-4 py-3 text-right">Verschil t.o.v. 20%</th><th className="px-4 py-3 text-right">Urenruimte</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{weekRijen.map((week) => {
                const weekPct = week.omzet > 0 ? week.kosten / week.omzet * 100 : null;
                return <tr key={week.weeknummer} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold text-slate-900">Week {week.weeknummer}<div className="text-xs font-normal text-slate-400">{week.vestigingen.join(", ")}</div></td>
                  <td className="px-4 py-3 text-right tabular-nums">{euro(week.omzet)}</td><td className="px-4 py-3 text-right tabular-nums">{uren(week.uren)}</td><td className="px-4 py-3 text-right tabular-nums">{euro(week.kosten)}</td>
                  <td className={"px-4 py-3 text-right font-semibold tabular-nums " + (weekPct !== null && weekPct <= 20 ? "text-emerald-700" : "text-rose-700")}>{pct(weekPct)}</td>
                  <td className={"px-4 py-3 text-right tabular-nums " + (week.besparingEuro >= 0 ? "text-emerald-700" : "text-rose-700")}>{week.onvolledig ? "Onvolledige loongegevens" : euro(week.besparingEuro)}</td>
                  <td className={"px-4 py-3 text-right font-semibold tabular-nums " + (week.besparingUren >= 0 ? "text-emerald-700" : "text-rose-700")}>{week.onvolledig ? "—" : uren(week.besparingUren)}</td>
                </tr>;
              })}</tbody>
            </table></div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-5 py-4"><h3 className="font-bold text-slate-900">Resultaat per vestiging</h3><p className="mt-1 text-xs text-slate-500">De ingestelde loonkostennorm wordt per vestiging toegepast; open weken worden live berekend.</p></div>
            <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3 text-left">Vestiging</th><th className="px-4 py-3 text-right">Weken</th><th className="px-4 py-3 text-right">Omzet</th><th className="px-4 py-3 text-right">Uren</th><th className="px-4 py-3 text-right">% loonkosten</th><th className="px-4 py-3 text-right">Besparing</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{vestigingTotalen.map((item) => <tr key={item.id}>
                <td className="px-4 py-3 font-semibold">{item.naam}</td><td className="px-4 py-3 text-right">{item.weken}</td><td className="px-4 py-3 text-right">{euro(item.omzet)}</td><td className="px-4 py-3 text-right">{uren(item.uren)}</td><td className="px-4 py-3 text-right">{pct(item.percentage)}</td><td className="px-4 py-3 text-right font-semibold">{euro(item.besparingEuro)}<div className="text-xs font-normal text-slate-500">{uren(item.besparingUren)}</div></td>
              </tr>)}</tbody>
            </table></div>
          </section>
        </>
      )}

      {historischeZonderOmzet.length > 0 && <section className="overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-sm">
        <div className="border-b border-amber-100 px-5 py-4"><h3 className="font-bold text-slate-900">Historische diensten zonder omzetkoppeling</h3><p className="mt-1 text-xs text-slate-500">Deze diensten blijven zichtbaar in de historie. Ze worden niet opgenomen in het jaarpercentage zolang de bijbehorende omzet niet in ERP aanwezig is.</p></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3 text-left">Vestiging</th><th className="px-4 py-3 text-right">Week</th><th className="px-4 py-3 text-right">Historische uren</th><th className="px-4 py-3 text-right">Historische loonkosten</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{historischeZonderOmzet.map((item) => <tr key={item.vestigingId + "-" + item.weeknummer}>
            <td className="px-4 py-3 font-semibold">{item.vestigingNaam}</td><td className="px-4 py-3 text-right">{item.weeknummer}</td><td className="px-4 py-3 text-right">{uren(item.uren)}</td><td className="px-4 py-3 text-right">{euro(item.kosten)}</td>
          </tr>)}</tbody>
        </table></div>
      </section>}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4"><h3 className="font-bold text-slate-900">Top 10 medewerkers · gewerkte uren en dagen</h3><p className="mt-1 text-xs text-slate-500">Uren en unieke werkdagen uit historische snapshots en actuele planning.</p></div>
        {topMedewerkers.length === 0 ? <p className="p-6 text-sm text-slate-500">Nog geen medewerkersgegevens beschikbaar.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3 text-left">#</th><th className="px-4 py-3 text-left">Medewerker</th><th className="px-4 py-3 text-right">Gewerkte dagen</th><th className="px-4 py-3 text-right">Gewerkte uren</th><th className="px-4 py-3 text-right">Gemiddeld per dag</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{topMedewerkers.map((item, index) => <tr key={item.medewerkerId}>
            <td className="px-4 py-3 text-slate-400">{index + 1}</td><td className="px-4 py-3 font-semibold text-slate-900">{item.naam}</td><td className="px-4 py-3 text-right tabular-nums">{item.dagen}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{uren(item.uren)}</td><td className="px-4 py-3 text-right tabular-nums">{uren(item.gemiddeldPerDag)}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>
      <p className="text-xs leading-5 text-slate-500">Berekening: personeelsbudget = het ingestelde doelpercentage van de omzet. Bespaarde loonkosten = personeelsbudget minus berekende loonkosten. Bespaarde uren = het verschil gedeeld door het gemiddelde uurloon van die afgesloten vestigingsweek. Bij ontbrekende uurlonen wordt voor die vestigingsweek geen besparing berekend. Bedragen zijn gebaseerd op de in Clevers ERP vastgelegde uurlonen. {aantalOpenWeken} open/in-planning weken worden automatisch bijgewerkt.</p>
    </main>
  );
}
