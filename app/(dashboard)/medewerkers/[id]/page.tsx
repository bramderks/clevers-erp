import Link from "next/link";

export const dynamic = "force-dynamic";
import { redirect } from "next/navigation";

import {
  ArrowLeft,
  Mail,
  Phone,
  User,
  Pencil,
} from "lucide-react";

import { prisma } from "@/lib/prisma";

import {
  getCurrentUser,
} from "@/lib/auth";

import { permissions } from "@/lib/permissions";
import { vereisPermission } from "@/lib/requirePermission";
import { kalenderDatumUTC, lokaleDatumSleutel } from "@/lib/planning/tijd";

import {
  medewerkerService,
} from "@/lib/services/medewerker.service";

import PageLayout from "@/components/ui/PageLayout";
import PageToolbar from "@/components/ui/PageToolbar";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";

import MedewerkerTabBewerken from "@/components/medewerkers/MedewerkerTabBewerken";
import MedewerkerStatusActie from "@/components/medewerkers/MedewerkerStatusActie";

import BeschikbaarheidPanel from "@/components/medewerkers/beschikbaarheid/components/BeschikbaarheidPanel";
import VakantiePlanningPanel from "@/components/medewerkers/VakantiePlanningPanel";
import DagVerlofPanel from "@/components/medewerkers/DagVerlofPanel";
import MedewerkerAfsprakenPanel from "@/components/medewerkers/MedewerkerAfsprakenPanel";
import MedewerkerLoonperiodesPanel from "@/components/medewerkers/MedewerkerLoonperiodesPanel";

type PageProps = {
  params: Promise<{
    id: string;
  }>;

  searchParams: Promise<{
    tab?: string;
    edit?: string;
    jaar?: string;
  }>;
};

const TABS = [
  { id: "algemeen", label: "Algemeen" },
  { id: "contract", label: "Contract" },
  { id: "vestigingen", label: "Vestigingen" },
  { id: "beschikbaarheid", label: "Beschikbaarheid" },
  { id: "vakantie", label: "Verlof" },
  { id: "planning", label: "Planning" },
  { id: "verloning", label: "Verloning" },
  { id: "afspraken", label: "Afspraken" },
] as const;

type TabId = (typeof TABS)[number]["id"];
type EditSection =
  | "algemeen"
  | "contract"
  | "vestigingen"
  | "beschikbaarheid"
  | "verloning";

type MaandOverzicht = {
  maand: number;
  naam: string;
  dagen: number;
  uren: number;
};

function isTabId(value: string | undefined): value is TabId {
  return value !== undefined && TABS.some((tab) => tab.id === value);
}

function getEditSection(tab: TabId): EditSection | null {
  switch (tab) {
    case "algemeen":
      return "algemeen";
    case "contract":
      return "contract";
    case "vestigingen":
      return "vestigingen";
    case "beschikbaarheid":
      return "beschikbaarheid";
    case "verloning":
      return "verloning";
    case "vakantie":
    case "planning":
      return null;
    case "afspraken":
      return null;
    default:
      return null;
  }
}

function getMagTabBewerken(
  tab: TabId,
  rechten: {
    magAlgemeenBewerken: boolean;
    magContractBewerken: boolean;
    magVestigingenBewerken: boolean;
    magBeschikbaarheidBewerken: boolean;
    magVerloningBewerken: boolean;
  },
) {
  switch (tab) {
    case "algemeen":
      return rechten.magAlgemeenBewerken;
    case "contract":
      return rechten.magContractBewerken;
    case "vestigingen":
      return rechten.magVestigingenBewerken;
    case "beschikbaarheid":
      return rechten.magBeschikbaarheidBewerken;
    case "verloning":
      return rechten.magVerloningBewerken;
    case "vakantie":
    case "planning":
    case "afspraken":
      return false;
    default:
      return false;
  }
}

function formatteerDatum(datum: Date | null | undefined) {
  if (!datum) return "—";
  return new Intl.DateTimeFormat("nl-NL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(datum));
}

function formatteerDienstDatum(datum: Date | null | undefined) {
  if (!datum) return "—";
  return new Intl.DateTimeFormat("nl-NL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(datum));
}

function formatteerDienstTijd(datum: Date | null | undefined) {
  if (!datum) return "—";
  return new Intl.DateTimeFormat("nl-NL", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Europe/Amsterdam",
  }).format(new Date(datum));
}

function formatteerNaam(medewerker: {
  voornaam: string;
  tussenvoegsel: string | null;
  achternaam: string;
}) {
  return [medewerker.voornaam, medewerker.tussenvoegsel, medewerker.achternaam]
    .filter(Boolean)
    .join(" ");
}

function formatteerUren(uren: number) {
  if (Number.isInteger(uren)) return `${uren} uur`;
  return `${uren.toFixed(2).replace(".", ",")} uur`;
}

function WijzigenKnop({
  href,
  disabled = false,
}: {
  href: string;
  disabled?: boolean;
}) {
  if (disabled) return null;
  return (
    <Link href={href}>
      <Button>
        <Pencil size={16} />
        Wijzigen
      </Button>
    </Link>
  );
}

function AnnuleerBewerkenKnop({ href }: { href: string }) {
  return (
    <Link href={href}>
      <Button variant="secondary">Annuleren</Button>
    </Link>
  );
}

function maakMaandOverzicht(
  jaar: number,
  urenregistraties: { datum: Date; gewerkteUren: unknown }[],
): MaandOverzicht[] {
  const maanden = [
    "Januari",
    "Februari",
    "Maart",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Augustus",
    "September",
    "Oktober",
    "November",
    "December",
  ];

  const overzicht = maanden.map((naam, index) => ({
    maand: index + 1,
    naam,
    dagen: 0,
    uren: 0,
  }));

  const gewerkteDagenPerMaand = new Map<number, Set<string>>();
  for (let maand = 1; maand <= 12; maand++) {
    gewerkteDagenPerMaand.set(maand, new Set<string>());
  }

  for (const registratie of urenregistraties) {
    const datum = new Date(registratie.datum);
    if (datum.getFullYear() !== jaar) continue;

    const maand = datum.getMonth() + 1;
    const datumKey = new Intl.DateTimeFormat("sv-SE").format(datum);
    gewerkteDagenPerMaand.get(maand)?.add(datumKey);

    const uren = Number(registratie.gewerkteUren);
    if (Number.isFinite(uren)) overzicht[maand - 1].uren += uren;
  }

  for (const item of overzicht) {
    item.dagen = gewerkteDagenPerMaand.get(item.maand)?.size ?? 0;
    item.uren = Math.round(item.uren * 100) / 100;
  }

  return overzicht;
}

export default async function MedewerkerPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const { tab, edit, jaar: jaarParam } = await searchParams;

  const gebruiker = await getCurrentUser();
  if (!gebruiker) redirect("/login");

  const medewerker = await medewerkerService.getById(id);

  const actieveRelaties = gebruiker.organisaties.filter(
    (relatie) => relatie.actief && relatie.organisatie.actief,
  );

  const medewerkerOrganisatieIds = Array.from(
    new Set(
      medewerker.vestigingen.map(
        (relatie) => relatie.vestiging.organisatieId,
      ),
    ),
  );

  // Een nieuwe medewerker kan na accountactivatie nog geen vestiging hebben.
  // De gebruikte uitnodiging bepaalt dan tot welke organisatie het dossier behoort.
  const uitnodigingOrganisatieIds = medewerker.email
    ? (
        await prisma.medewerkerUitnodiging.findMany({
          where: {
            email: medewerker.email.trim().toLowerCase(),
            gebruiktOp: { not: null },
          },
          select: { organisatieId: true },
        })
      ).map((uitnodiging) => uitnodiging.organisatieId)
    : [];

  const isEigenProfiel =
    medewerker.systeemGebruikerId === gebruiker.id ||
    gebruiker.medewerker?.id === id;

  // Een eigenaar is organisatiebreed bevoegd. Ook wanneer het eigen
  // medewerkerprofiel nog geen vestiging heeft, moet de eigenaar het
  // profiel kunnen openen en de eerste vestiging/planningstags kunnen instellen.
  const eigenaarOrganisatieIdsVoorZelf = isEigenProfiel
    ? actieveRelaties
        .filter(
          (relatie) =>
            ["eigenaar", "super admin"].includes(
            relatie.rol.naam.trim().toLowerCase(),
          ),
        )
        .map((relatie) => relatie.organisatieId)
    : [];

  const toegestaneOrganisatieIds = Array.from(
    new Set([
      ...medewerkerOrganisatieIds,
      ...uitnodigingOrganisatieIds,
      ...eigenaarOrganisatieIdsVoorZelf,
    ]),
  );

  const isEigenaar =
    toegestaneOrganisatieIds.length > 0 &&
    toegestaneOrganisatieIds.some((organisatieId) =>
      actieveRelaties.some(
        (relatie) =>
          relatie.organisatieId === organisatieId &&
          ["eigenaar", "super admin"].includes(
            relatie.rol.naam.trim().toLowerCase(),
          ),
      ),
    );

  if (!isEigenaar && !isEigenProfiel) {
    await vereisPermission(permissions.medewerkers.view);
  }

  const auditLogs = await prisma.auditLog.findMany({
    where: {
      recordId: id,
    },
    orderBy: { aangemaaktOp: "desc" },
    take: 20,
    select: {
      id: true,
      module: true,
      actie: true,
      aangemaaktOp: true,
      systeemGebruiker: { select: { naam: true } },
    },
  });

  const actieveTab: TabId =
    isTabId(tab) &&
    (tab !== "afspraken" || isEigenaar || isEigenProfiel)
      ? tab
      : "algemeen";

  const magAlgemeenBewerken = isEigenaar || isEigenProfiel;
  const magContractBewerken = isEigenaar || isEigenProfiel;
  const magVestigingenBewerken = isEigenaar || isEigenProfiel;
  const magBeschikbaarheidBewerken = isEigenaar || isEigenProfiel;
  const magVerloningBewerken = isEigenaar || isEigenProfiel;

  const magTabBewerken = getMagTabBewerken(actieveTab, {
    magAlgemeenBewerken,
    magContractBewerken,
    magVestigingenBewerken,
    magBeschikbaarheidBewerken,
    magVerloningBewerken,
  });

  const editSection = getEditSection(actieveTab);
  const isBewerken = edit === "1" && magTabBewerken && editSection !== null && actieveTab !== "verloning";
  const volledigeNaam = formatteerNaam(medewerker);

  const beschikbareRollen = isEigenaar
    ? await prisma.rol.findMany({
        orderBy: { naam: "asc" },
        select: { id: true, naam: true },
      })
    : [];

  const beschikbareTags = isEigenaar || isEigenProfiel
    ? await prisma.tag.findMany({
        orderBy: { naam: "asc" },
        select: { id: true, naam: true },
      })
    : [];

  const medewerkerFormData = {
    id: medewerker.id,
    personeelsnummer: medewerker.personeelsnummer,
    aanhef: medewerker.aanhef,
    voornaam: medewerker.voornaam,
    tussenvoegsel: medewerker.tussenvoegsel,
    achternaam: medewerker.achternaam,
    roepnaam: medewerker.roepnaam,
    geboortedatum: medewerker.geboortedatum,
    email: medewerker.email,
    telefoon: medewerker.telefoon,
    magBestellen: medewerker.magBestellen,
    contractType: medewerker.contractType ?? null,
    contractUren:
      medewerker.contractUren != null
        ? medewerker.contractUren.toString()
        : null,
    jaarUrenNorm: medewerker.jaarUrenNorm != null ? medewerker.jaarUrenNorm.toString() : null,
    verlofUrenStart: medewerker.verlofUrenStart != null ? medewerker.verlofUrenStart.toString() : null,
    verlofUrenOpgenomen: medewerker.verlofUrenOpgenomen != null ? medewerker.verlofUrenOpgenomen.toString() : "0",
    uurloon:
      medewerker.uurloon != null
        ? medewerker.uurloon.toString()
        : null,
    datumInDienst: medewerker.datumInDienst,
    datumUitDienst: medewerker.datumUitDienst,
    vestigingen: medewerker.vestigingen.map((medewerkerVestiging) => ({
      id: medewerkerVestiging.vestiging.id,
      naam: medewerkerVestiging.vestiging.naam,
    })),
    hoofdvestigingId:
      medewerker.vestigingen.find(
        (medewerkerVestiging) => medewerkerVestiging.hoofdvestiging,
      )?.vestiging.id ?? null,
    rollen: medewerker.rollen.map((medewerkerRol) => ({
      id: medewerkerRol.rol.id,
      naam: medewerkerRol.rol.naam,
    })),
    tags: medewerker.tags.map((medewerkerTag) => ({
      id: medewerkerTag.tag.id,
      naam: medewerkerTag.tag.naam,
    })),
  };

  const vestigingen = medewerker.vestigingen.map((medewerkerVestiging) => ({
    id: medewerkerVestiging.vestiging.id,
    naam: medewerkerVestiging.vestiging.naam,
    seizoenStart: medewerkerVestiging.vestiging.seizoenStart
      ? medewerkerVestiging.vestiging.seizoenStart.toISOString().slice(0, 10)
      : null,
    seizoenEinde: medewerkerVestiging.vestiging.seizoenEinde
      ? medewerkerVestiging.vestiging.seizoenEinde.toISOString().slice(0, 10)
      : null,
  }));

  // Bij een nieuwe medewerker zonder bestaande vestiging moeten in het
  // profiel alle actieve vestigingen van de toegestane organisatie zichtbaar zijn.
  // Zodra er wel vestigingen gekoppeld zijn, blijven dezelfde organisatiegrenzen gelden.
  const eigenaarOrganisatieIds = Array.from(
    new Set(
      actieveRelaties
        .filter(
          (relatie) =>
            toegestaneOrganisatieIds.includes(relatie.organisatieId) &&
            ["eigenaar", "super admin"].includes(
            relatie.rol.naam.trim().toLowerCase(),
          ),
        )
        .map((relatie) => relatie.organisatieId),
    ),
  );

  const beschikbareVestigingen = isEigenaar || isEigenProfiel
    ? await prisma.vestiging.findMany({
        where: {
          organisatieId: { in: eigenaarOrganisatieIds },
          actief: true,
        },
        orderBy: { naam: "asc" },
        select: {
          id: true,
          naam: true,
          seizoenStart: true,
          seizoenEinde: true,
        },
      })
    : vestigingen;

  const [dossierItems, vasteUrenAfspraken] = (isEigenaar || isEigenProfiel)
    ? await Promise.all([
        prisma.$queryRawUnsafe<
          Array<{
            id: string;
            type: string;
            titel: string;
            omschrijving: string | null;
            kanaal: string | null;
            documentNaam: string | null;
            documentUrl: string | null;
            datum: Date;
          }>
        >(
          `SELECT "id", "type", "titel", "omschrijving", "kanaal", "documentNaam", "documentUrl", "datum"
           FROM "MedewerkerDossierItem"
           WHERE "medewerkerId" = $1
           ORDER BY "datum" DESC, "aangemaaktOp" DESC`,
          medewerker.id,
        ),
        prisma.$queryRawUnsafe<
          Array<{
            id: string;
            vestigingId: string;
            vestigingNaam: string;
            tagId: string;
            tagNaam: string;
            dagVanWeek: number;
            begintijd: string;
            eindtijd: string;
            startDatum: Date;
            eindDatum: Date;
            actief: boolean;
            akkoordOp: Date;
          }>
        >(
          `SELECT
             a."id",
             a."vestigingId",
             v."naam" AS "vestigingNaam",
             a."tagId",
             t."naam" AS "tagNaam",
             a."dagVanWeek",
             a."begintijd",
             a."eindtijd",
             a."startDatum",
             a."eindDatum",
             a."actief",
             a."akkoordOp"
           FROM "VasteUrenAfspraak" a
           INNER JOIN "Vestiging" v ON v."id" = a."vestigingId"
           INNER JOIN "Tag" t ON t."id" = a."tagId"
           WHERE a."medewerkerId" = $1
           ORDER BY a."startDatum" ASC, a."dagVanWeek" ASC, a."begintijd" ASC`,
          medewerker.id,
        ),
      ])
    : [[], []];

  const ziekgemeldeDiensten = (isEigenaar || isEigenProfiel)
    ? await prisma.dienstBezetting.findMany({
        where: { medewerkerId: medewerker.id, OR: [{ ziekgemeldOp: { not: null } }, { status: "ZIEK_GEMELD" }] },
        orderBy: { ziekgemeldOp: "desc" },
        select: {
          id: true,
          status: true,
          ziekgemeldOp: true,
          dienst: {
            select: {
              datum: true,
              begintijd: true,
              eindtijd: true,
              week: { select: { vestiging: { select: { naam: true } } } },
            },
          },
        },
      })
    : [];

  await prisma.vakantieAanvraag.findMany({
    where: { medewerkerId: medewerker.id },
    orderBy: [{ startDatum: "asc" }, { aangevraagdOp: "desc" }],
    select: {
      id: true,
      startDatum: true,
      eindDatum: true,
      type: true,
      opmerking: true,
      status: true,
      redenAfwijzing: true,
      aangevraagdOp: true,
      beoordeeldOp: true,
    },
  });

  const vandaag = kalenderDatumUTC(lokaleDatumSleutel(new Date()));

  const aankomendeDiensten = medewerker.diensten
    .filter((bezetting) => {
      const datum = new Date(bezetting.dienst.datum);
      return (
        datum >= vandaag &&
        (isEigenaar ||
          bezetting.dienst.week.status === "GEPUBLICEERD")
      );
    })
    .slice(0, 50);

  const huidigJaar = new Date().getFullYear();
  const geselecteerdJaar = jaarParam && /^\d{4}$/.test(jaarParam) ? Number(jaarParam) : huidigJaar;
  const loonperiodes = await prisma.medewerkerLoonPeriode.findMany({
    where: { medewerkerId: medewerker.id },
    orderBy: [{ periodeStart: "desc" }, { periodeEinde: "desc" }],
    select: { id: true, uurloon: true, periodeStart: true, periodeEinde: true, actief: true },
  });
  const vandaagVoorLoon = new Date();
  const actiefLoon = loonperiodes.find((p) => p.actief && p.periodeStart <= vandaagVoorLoon && p.periodeEinde >= vandaagVoorLoon) ?? null;
  const definitieveUren = await prisma.urenRegistratie.findMany({
    where: {
      medewerkerId: medewerker.id,
      status: "DEFINITIEF",
      datum: {
        gte: new Date(geselecteerdJaar, 0, 1),
        lt: new Date(geselecteerdJaar + 1, 0, 1),
      },
    },
    select: { datum: true, gewerkteUren: true },
    orderBy: { datum: "asc" },
  });

  const maandOverzicht = maakMaandOverzicht(geselecteerdJaar, definitieveUren);
  const totaalDagen = maandOverzicht.reduce((totaal, maand) => totaal + maand.dagen, 0);
  const totaalUren = maandOverzicht.reduce((totaal, maand) => totaal + maand.uren, 0);

  return (
    <PageLayout>
      <PageToolbar
        title={volledigeNaam}
        actions={
          <div className="flex flex-wrap items-center justify-end gap-3">
            {isEigenaar && !isEigenProfiel && (
              <MedewerkerStatusActie
                medewerkerId={medewerker.id}
                actief={medewerker.actief}
                naam={volledigeNaam}
              />
            )}
            <Link href="/medewerkers">
              <Button>
                <ArrowLeft size={18} />
                Terug naar medewerkers
              </Button>
            </Link>
          </div>
        }
      />

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-4 py-3 md:hidden">
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm font-semibold text-slate-900">
              <span>{TABS.find((tabItem) => tabItem.id === actieveTab)?.label ?? "Onderdeel"}</span>
              <span className="text-slate-400 transition group-open:rotate-180">⌄</span>
            </summary>
            <div className="mt-2 grid gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
              {TABS.filter(
                (tabItem) =>
                  tabItem.id !== "afspraken" || isEigenaar || isEigenProfiel,
              ).map((tabItem) => (
                <Link
                  key={tabItem.id}
                  href={`/medewerkers/${medewerker.id}?tab=${tabItem.id}`}
                  className={`rounded-lg px-3 py-2.5 text-sm font-medium ${
                    actieveTab === tabItem.id
                      ? "bg-slate-100 text-slate-900"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {tabItem.label}
                </Link>
              ))}
            </div>
          </details>
        </div>

        <div className="hidden border-b border-slate-200 px-4 pt-4 md:block">
          <div className="flex gap-1 overflow-x-auto">
            {TABS.filter(
              (tabItem) =>
                tabItem.id !== "afspraken" || isEigenaar || isEigenProfiel,
            ).map((tabItem) => {
              const actief = actieveTab === tabItem.id;
              return (
                <Link
                  key={tabItem.id}
                  href={`/medewerkers/${medewerker.id}?tab=${tabItem.id}`}
                  className={`whitespace-nowrap rounded-t-lg border-b-2 px-4 py-3 text-sm font-medium transition ${
                    actief
                      ? "border-slate-900 text-slate-900"
                      : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700"
                  }`}
                >
                  {tabItem.label}
                </Link>
              );
            })}
          </div>
        </div>

        <div className="p-6">
          {actieveTab === "algemeen" && (
            <div className="space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Algemeen</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Algemene gegevens, rollen en planningstags van de medewerker.
                  </p>
                </div>

                {!isBewerken && (
                  <WijzigenKnop
                    href={`/medewerkers/${medewerker.id}?tab=algemeen&edit=1`}
                    disabled={!magAlgemeenBewerken}
                  />
                )}

                {isBewerken && (
                  <AnnuleerBewerkenKnop
                    href={`/medewerkers/${medewerker.id}?tab=algemeen`}
                  />
                )}
              </div>

              {isBewerken && editSection === "algemeen" ? (
                <Card
                  title="Medewerker wijzigen"
                  description={
                    isEigenaar
                      ? "Wijzig de algemene gegevens, rollen en planningstags van deze medewerker."
                      : "Wijzig je algemene persoonlijke gegevens."
                  }
                >
                  <MedewerkerTabBewerken
                    medewerker={medewerkerFormData}
                    section="algemeen"
                    beschikbareRollen={beschikbareRollen}
                    beschikbareTags={beschikbareTags}
                    beschikbareVestigingen={beschikbareVestigingen}
                    magBestellenBeheer={isEigenaar}
                  />
                </Card>
              ) : (
                <>
                  <div className="grid gap-6 lg:grid-cols-3">
                    <Card title="Status" description="Huidige status van de medewerker.">
                      <div className="flex items-center gap-3">
                        {medewerker.actief ? (
                          <Badge variant="success">Actief</Badge>
                        ) : (
                          <Badge variant="danger">Niet actief</Badge>
                        )}
                        <span className="text-sm text-slate-500">{medewerker.status.naam}</span>
                      </div>
                    </Card>

                    <Card title="Contact" description="Contactgegevens van de medewerker.">
                      <div className="space-y-3">
                        <div className="flex items-center gap-3">
                          <Mail size={18} className="text-slate-400" />
                          <span className="text-sm text-slate-700">{medewerker.email}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <Phone size={18} className="text-slate-400" />
                          <span className="text-sm text-slate-700">{medewerker.telefoon ?? "—"}</span>
                        </div>
                      </div>
                    </Card>

                    <Card title="Personeelsnummer" description="Interne identificatie.">
                      <div className="flex items-center gap-3">
                        <User size={18} className="text-slate-400" />
                        <span className="text-sm font-medium text-slate-700">
                          {medewerker.personeelsnummer ?? "Nog niet toegewezen"}
                        </span>
                      </div>
                    </Card>
                  </div>

                  <Card title="Persoonsgegevens" description="Persoonlijke gegevens van de medewerker.">
                    <dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                      <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Aanhef</dt><dd className="mt-1 text-sm text-slate-700">{medewerker.aanhef ?? "—"}</dd></div>
                      <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Voornaam</dt><dd className="mt-1 text-sm text-slate-700">{medewerker.voornaam}</dd></div>
                      <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Tussenvoegsel</dt><dd className="mt-1 text-sm text-slate-700">{medewerker.tussenvoegsel || "—"}</dd></div>
                      <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Achternaam</dt><dd className="mt-1 text-sm text-slate-700">{medewerker.achternaam}</dd></div>
                      <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Roepnaam</dt><dd className="mt-1 text-sm text-slate-700">{medewerker.roepnaam || "—"}</dd></div>
                      <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Geboortedatum</dt><dd className="mt-1 text-sm text-slate-700">{formatteerDatum(medewerker.geboortedatum)}</dd></div>
                    </dl>
                  </Card>

                  <div className="grid gap-6 lg:grid-cols-2">
                    <Card title="Rollen" description="Rollen die aan deze medewerker zijn gekoppeld.">
                      {medewerker.rollen.length === 0 ? (
                        <p className="text-sm text-slate-500">Nog geen rollen gekoppeld.</p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {medewerker.rollen.map((medewerkerRol) => (
                            <Badge key={medewerkerRol.id} variant="default">{medewerkerRol.rol.naam}</Badge>
                          ))}
                        </div>
                      )}
                    </Card>
                    <Card title="Planningstags" description="Tags die deze medewerker kan uitvoeren.">
                      {medewerker.tags.length === 0 ? (
                        <p className="text-sm text-slate-500">Nog geen planningstags gekoppeld.</p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {medewerker.tags.map((medewerkerTag) => (
                            <Badge key={medewerkerTag.id} variant="default">{medewerkerTag.tag.naam}</Badge>
                          ))}
                        </div>
                      )}
                    </Card>
                  </div>
                </>
              )}
            </div>
          )}

          {auditLogs.length > 0 && (
            <div className={actieveTab === "contract" ? "mb-10" : ""}>
              <Card title="Historie" description="Recente geregistreerde wijzigingen en acties op dit medewerkerprofiel.">
              <div className="space-y-0">
                {auditLogs.map((log) => (
                  <div key={log.id} className="flex gap-3 border-l-2 border-slate-200 py-3 pl-4 first:pt-0">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-800">{log.actie.replaceAll("_", " ")}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {new Intl.DateTimeFormat("nl-NL", { dateStyle: "medium", timeStyle: "short" }).format(new Date(log.aangemaaktOp))}
                        {log.systeemGebruiker?.naam ? ` · ${log.systeemGebruiker.naam}` : ""}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              </Card>
            </div>
          )}

          {actieveTab === "contract" && (
            <div className="space-y-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Contract</h2>
                  <p className="mt-1 text-sm text-slate-500">Gegevens over het dienstverband.</p>
                </div>
                {!isBewerken && <WijzigenKnop href={`/medewerkers/${medewerker.id}?tab=contract&edit=1`} disabled={!magContractBewerken} />}
                {isBewerken && <AnnuleerBewerkenKnop href={`/medewerkers/${medewerker.id}?tab=contract`} />}
              </div>
              {isBewerken && editSection === "contract" ? (
                <Card title="Contractgegevens wijzigen" description="Wijzig de gegevens van het dienstverband.">
                  <MedewerkerTabBewerken medewerker={medewerkerFormData} section="contract" />
                </Card>
              ) : (
                <Card title="Dienstverband" description="Gegevens van het huidige dienstverband.">
                  <dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                    <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Contracttype</dt><dd className="mt-1 text-sm text-slate-700">{medewerker.contractType ?? "Nog niet ingevuld"}</dd></div>
                    <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Contracturen</dt><dd className="mt-1 text-sm text-slate-700">{medewerker.contractUren != null ? `${medewerker.contractUren} uur per week` : "Nog niet ingevuld"}</dd></div>
                    {medewerker.contractType === "VAST" && <>
                      <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Jaar-/seizoensnorm</dt><dd className="mt-1 text-sm text-slate-700">{medewerker.jaarUrenNorm != null ? `${medewerker.jaarUrenNorm} uur` : medewerker.contractUren != null ? `${Number(medewerker.contractUren) * 52} uur (berekend)` : "Nog niet ingevuld"}</dd></div>
                      <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Verlof bij start seizoen</dt><dd className="mt-1 text-sm text-slate-700">{medewerker.verlofUrenStart != null ? `${medewerker.verlofUrenStart} uur` : "Nog niet ingevuld"}</dd></div>
                      <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Opgenomen verlof</dt><dd className="mt-1 text-sm text-slate-700">{Number(medewerker.verlofUrenOpgenomen ?? 0)} uur</dd></div>
                    </>}
                    <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">In dienst</dt><dd className="mt-1 text-sm text-slate-700">{formatteerDatum(medewerker.datumInDienst)}</dd></div>
                    <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Uit dienst</dt><dd className="mt-1 text-sm text-slate-700">{formatteerDatum(medewerker.datumUitDienst)}</dd></div>
                  </dl>
                </Card>
              )}
            </div>
          )}

          {actieveTab === "vestigingen" && (
            <div className="space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Vestigingen</h2>
                  <p className="mt-1 text-sm text-slate-500">Vestigingen waar deze medewerker werkt.</p>
                </div>
                {!isBewerken && <WijzigenKnop href={`/medewerkers/${medewerker.id}?tab=vestigingen&edit=1`} disabled={!magVestigingenBewerken} />}
                {isBewerken && <AnnuleerBewerkenKnop href={`/medewerkers/${medewerker.id}?tab=vestigingen`} />}
              </div>
              {isBewerken && editSection === "vestigingen" ? (
                <Card title="Vestigingen wijzigen" description="Wijzig de vestigingen waar deze medewerker werkt en stel de hoofdvestiging in.">
                  <MedewerkerTabBewerken
                    medewerker={medewerkerFormData}
                    section="vestigingen"
                    beschikbareVestigingen={beschikbareVestigingen}
                  />
                </Card>
              ) : (
                <Card title="Gekoppelde vestigingen" description="Vestigingen waarvoor de medewerker is gekoppeld.">
                  {medewerker.vestigingen.length === 0 ? (
                    <p className="text-sm text-slate-500">Nog geen vestiging gekoppeld.</p>
                  ) : (
                    <div className="space-y-3">
                      {medewerker.vestigingen.map((medewerkerVestiging) => (
                        <div key={medewerkerVestiging.id} className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                          <span className="text-sm font-medium text-slate-700">{medewerkerVestiging.vestiging.naam}</span>
                          {medewerkerVestiging.hoofdvestiging && <Badge variant="success">Hoofdvestiging</Badge>}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </div>
          )}

          {actieveTab === "beschikbaarheid" && (
            <div className="space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Beschikbaarheid</h2>
                  <p className="mt-1 text-sm text-slate-500">Alleen de huidige en toekomstige weken worden getoond.</p>
                </div>
                {!isBewerken && magBeschikbaarheidBewerken && <WijzigenKnop href={`/medewerkers/${medewerker.id}?tab=beschikbaarheid&edit=1`} />}
                {isBewerken && <AnnuleerBewerkenKnop href={`/medewerkers/${medewerker.id}?tab=beschikbaarheid`} />}
              </div>
              <BeschikbaarheidPanel medewerkerId={medewerker.id} vestigingen={vestigingen} isBeheerder={magBeschikbaarheidBewerken} isEigenMedewerker={isEigenProfiel} bewerkmodus={isBewerken} />
            </div>
          )}

          {actieveTab === "vakantie" && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Verlof</h2>
                <p className="mt-1 text-sm text-slate-500">Dien meerdaags verlof of verlof voor één losse dag in. Alle aanvragen worden door de eigenaar beoordeeld.</p>
              </div>
              <Card title="Meerdaags verlof" description="Voor de zomervakantieplanning in juni, juli en augustus. Afwezigheid langer dan 14 dagen aaneengesloten moet als vakantieaanvraag worden ingediend en door de eigenaar worden goedgekeurd.">
                <VakantiePlanningPanel medewerkerId={medewerker.id} isEigenaar={isEigenaar} magIndienen={isEigenProfiel} />
              </Card>
              <Card title="Een dag verlof" description="Vraag een losse verlofdag aan. Na goedkeuring wordt de datum automatisch op niet beschikbaar gezet in de beschikbaarheidsweek.">
                <DagVerlofPanel medewerkerId={medewerker.id} isEigenaar={isEigenaar} magIndienen={isEigenProfiel} />
              </Card>
            </div>
          )}

          {actieveTab === "planning" && (
            <div className="space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Planning</h2>
                  <p className="mt-1 text-sm text-slate-500">Alleen huidige en toekomstige diensten van deze medewerker.</p>
                </div>
                <Link href="/planning"><Button>Naar planning</Button></Link>
              </div>
              <Card title="Aankomende diensten" description="Alle nog plaats te vinden diensten waarop deze medewerker staat ingepland.">
                {aankomendeDiensten.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-6 text-center">
                    <p className="text-sm font-semibold text-slate-700">Geen aankomende diensten</p>
                    <p className="mt-1 text-sm text-slate-500">Deze medewerker staat momenteel niet op een toekomstige dienst.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {aankomendeDiensten.map((bezetting) => {
                      const dienst = bezetting.dienst;
                      const datum = new Date(dienst.datum);
                      const beginTijd = formatteerDienstTijd(dienst.begintijd);
                      const eindTijd = formatteerDienstTijd(dienst.eindtijd);
                      return (
                        <div key={bezetting.id} className="rounded-xl border border-slate-200 bg-white p-4">
                          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                            <div>
                              <p className="text-sm font-semibold capitalize text-slate-900">{formatteerDienstDatum(datum)}</p>
                              <p className="mt-1 text-sm text-slate-600">{beginTijd} - {eindTijd}</p>
                              <p className="mt-1 text-sm text-slate-600">{dienst.tags?.map((dienstTag) => dienstTag.tag.naam).join(" · ") || "Geen planningstag"}</p>
                              {dienst.opmerkingen && <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2"><p className="text-xs font-medium text-slate-500">Opmerking</p><p className="mt-1 text-sm text-slate-700">{dienst.opmerkingen}</p></div>}
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="rounded-lg bg-green-50 px-3 py-2 text-xs font-semibold text-green-700">{bezetting.status}</span>
                              {isEigenaar && <Link href={`/planning?dienstId=${dienst.id}`}><Button><Pencil size={15} />Dienst wijzigen</Button></Link>}
                              {isEigenProfiel && !isEigenaar && <Link href={`/planning/dienst/${dienst.id}`}><Button>Ruilen</Button></Link>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>
          )}

          {actieveTab === "afspraken" && (isEigenaar || isEigenProfiel) && (
            <div className="space-y-6">
              <Card
                title="Diensten van ziekte"
                description="Overzicht van diensten die als ziekgemeld zijn geregistreerd, inclusief herstelde meldingen."
              >
                {ziekgemeldeDiensten.length === 0 ? (
                  <p className="text-sm text-slate-500">Er zijn nog geen ziekgemelde diensten geregistreerd.</p>
                ) : (
                  <div className="space-y-3">
                    {ziekgemeldeDiensten.map((item) => (
                      <div key={item.id} className="flex flex-col gap-3 rounded-xl border border-violet-200 bg-violet-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="font-semibold text-slate-900">
                            {new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" }).format(new Date(item.dienst.datum))}
                          </p>
                          <p className="mt-1 text-sm text-slate-700">
                            {new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" }).format(item.dienst.begintijd)}
                            {" – "}
                            {new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" }).format(item.dienst.eindtijd)}
                            {" · "}
                            {item.dienst.week.vestiging.naam}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            Ziekgemeld op: {item.ziekgemeldOp ? new Intl.DateTimeFormat("nl-NL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Amsterdam" }).format(item.ziekgemeldOp) : "Datum niet beschikbaar"}
                          </p>
                        </div>
                        <span className={`inline-flex w-fit rounded-full px-3 py-1 text-xs font-semibold ${item.status === "ZIEK_GEMELD" ? "bg-violet-100 text-violet-800" : "bg-slate-100 text-slate-600"}`}>
                          {item.status === "ZIEK_GEMELD" ? "Ziekgemeld" : "Hersteld"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
              <MedewerkerAfsprakenPanel
                medewerkerId={medewerker.id}
                vestigingen={vestigingen}
                tags={beschikbareTags}
                dossier={dossierItems.map((item) => ({ ...item, datum: item.datum.toISOString() }))}
                alleenLezen={isEigenProfiel && !isEigenaar}
                vasteUren={vasteUrenAfspraken.map((afspraak) => ({
                  ...afspraak,
                  startDatum: afspraak.startDatum.toISOString(),
                  eindDatum: afspraak.eindDatum.toISOString(),
                  akkoordOp: afspraak.akkoordOp.toISOString(),
                }))}
              />
            </div>
          )}

          {actieveTab === "verloning" && (
            <div className="space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Verloning</h2>
                  <p className="mt-1 text-sm text-slate-500">Verloningsgegevens en definitief geregistreerde gewerkte uren.</p>
                </div>
              </div>
              {isBewerken && editSection === "verloning" ? (
                <Card title="Verloningsgegevens wijzigen" description="Wijzig het uurloon van deze medewerker.">
                  <MedewerkerTabBewerken medewerker={medewerkerFormData} section="verloning" />
                </Card>
              ) : (
                <>
                  <Card title="Verloningsgegevens" description="Gegevens die relevant zijn voor de verloning.">
                    <dl className="grid gap-5 sm:grid-cols-2">
                      <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Actief uurloon</dt><dd className="mt-1 text-sm font-medium text-emerald-700">{actiefLoon ? new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(Number(actiefLoon.uurloon)) : "Geen actief uurloon"}</dd></div>
                      <div><dt className="text-xs font-medium uppercase tracking-wide text-slate-400">Contracturen</dt><dd className="mt-1 text-sm text-slate-700">{medewerker.contractUren != null ? `${medewerker.contractUren} uur` : "Nog niet ingevuld"}</dd></div>
                    </dl>
                  </Card>
                  <MedewerkerLoonperiodesPanel
                    medewerkerId={medewerker.id}
                    periodes={loonperiodes.map((p) => ({
                      id: p.id,
                      uurloon: Number(p.uurloon),
                      periodeStart: p.periodeStart.toISOString(),
                      periodeEinde: p.periodeEinde.toISOString(),
                      actief: p.actief,
                    }))}
                    actiefUurloon={actiefLoon ? Number(actiefLoon.uurloon) : null}
                    alleenLezen={!magVerloningBewerken}
                  />
                  <Card title={`Goedgekeurde uren ${geselecteerdJaar}`} description="Alleen definitief gecontroleerde gewerkte uren worden meegenomen.">
                    <div className="mb-5 flex flex-wrap items-center gap-2">
                      {[huidigJaar - 1, huidigJaar, huidigJaar + 1].map((jaar) => (
                        <Link key={jaar} href={`/medewerkers/${medewerker.id}?tab=verloning&jaar=${jaar}`} className={`rounded-lg border px-3 py-2 text-sm font-medium ${geselecteerdJaar === jaar ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700"}`}>{jaar}</Link>
                      ))}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                      {maandOverzicht.map((maand) => (
                        <div key={maand.maand} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <p className="text-sm font-semibold text-slate-900">{maand.naam}</p>
                          <div className="mt-4"><p className="text-2xl font-semibold text-slate-900">{maand.dagen}</p><p className="text-xs text-slate-500">{maand.dagen === 1 ? "gewerkte dag" : "gewerkte dagen"}</p></div>
                          <div className="mt-3 border-t border-slate-200 pt-3"><p className="text-lg font-semibold text-slate-900">{formatteerUren(maand.uren)}</p><p className="text-xs text-slate-500">definitief geregistreerd</p></div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div><p className="text-xs font-medium uppercase tracking-wide text-slate-400">Totaal {huidigJaar}</p><p className="mt-1 text-lg font-semibold text-slate-900">{totaalDagen} {totaalDagen === 1 ? "dag" : "dagen"}</p></div>
                        <div className="sm:text-right"><p className="text-xs font-medium uppercase tracking-wide text-slate-400">Goedgekeurde uren</p><p className="mt-1 text-2xl font-semibold text-slate-900">{formatteerUren(Math.round(totaalUren * 100) / 100)}</p></div>
                      </div>
                    </div>
                    {definitieveUren.length === 0 && <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-6 text-center"><p className="text-sm font-semibold text-slate-700">Nog geen goedgekeurde uren</p><p className="mt-1 text-sm text-slate-500">Er zijn dit jaar nog geen definitieve urenregistraties voor deze medewerker.</p></div>}
                  </Card>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </PageLayout>
  );
}
