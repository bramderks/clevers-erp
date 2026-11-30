import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  getCurrentUser,
} from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { medewerkerService } from "@/lib/services/medewerker.service";
import { kalenderDatumUTC, lokaleDatumSleutel } from "@/lib/planning/tijd";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

type Section =
  | "algemeen"
  | "contract"
  | "vestigingen"
  | "verloning"
  | "status";

type Aanhef =
  | "DHR"
  | "MEVR"
  | "ANDERS"
  | "GEEN_OPGAVE";

type ContractType =
  | "OPROEP"
  | "VAST";

function maakDatum(
  waarde: unknown,
  verplicht: true,
  veldnaam?: string,
): Date;

function maakDatum(
  waarde: unknown,
  verplicht?: false,
  veldnaam?: string,
): Date | null;

function maakDatum(
  waarde: unknown,
  verplicht = false,
  veldnaam = "Datum",
) {
  if (
    waarde === null ||
    waarde === undefined ||
    waarde === ""
  ) {
    if (verplicht) {
      throw new Error(
        `${veldnaam} is verplicht.`,
      );
    }

    return null;
  }

  if (
    typeof waarde !== "string"
  ) {
    throw new Error(
      `${veldnaam} is ongeldig.`,
    );
  }

  const datum =
    new Date(
      `${waarde}T00:00:00`,
    );

  if (
    Number.isNaN(
      datum.getTime(),
    )
  ) {
    throw new Error(
      `${veldnaam} is ongeldig.`,
    );
  }

  return datum;
}

function maakNummer(
  waarde: unknown,
  veldnaam: string,
): number | null {
  if (
    waarde === null ||
    waarde === undefined ||
    waarde === ""
  ) {
    return null;
  }

  const nummer =
    typeof waarde === "number"
      ? waarde
      : Number(waarde);

  if (
    !Number.isFinite(
      nummer,
    )
  ) {
    throw new Error(
      `${veldnaam} moet een geldig getal zijn.`,
    );
  }

  if (nummer < 0) {
    throw new Error(
      `${veldnaam} mag niet negatief zijn.`,
    );
  }

  return nummer;
}

function controleerAanhef(
  waarde: unknown,
): Aanhef {
  if (
    waarde !== "DHR" &&
    waarde !== "MEVR" &&
    waarde !== "ANDERS" &&
    waarde !== "GEEN_OPGAVE"
  ) {
    throw new Error(
      "De gekozen aanhef is ongeldig.",
    );
  }

  return waarde;
}

function controleerContractType(
  waarde: unknown,
): ContractType | null {
  if (
    waarde === null ||
    waarde === undefined ||
    waarde === ""
  ) {
    return null;
  }

  if (
    waarde !== "OPROEP" &&
    waarde !== "VAST"
  ) {
    throw new Error(
      "Het gekozen contracttype is ongeldig.",
    );
  }

  return waarde;
}

function controleerTekst(
  waarde: unknown,
  veldnaam: string,
  verplicht: true,
): string;

function controleerTekst(
  waarde: unknown,
  veldnaam: string,
  verplicht?: false,
): string | null;

function controleerTekst(
  waarde: unknown,
  veldnaam: string,
  verplicht = false,
) {
  if (
    waarde === null ||
    waarde === undefined
  ) {
    if (verplicht) {
      throw new Error(
        `${veldnaam} is verplicht.`,
      );
    }

    return null;
  }

  if (
    typeof waarde !== "string"
  ) {
    throw new Error(
      `${veldnaam} heeft een ongeldige waarde.`,
    );
  }

  const tekst =
    waarde.trim();

  if (
    !tekst &&
    verplicht
  ) {
    throw new Error(
      `${veldnaam} is verplicht.`,
    );
  }

  return tekst || null;
}

function controleerEmail(
  waarde: unknown,
): string {
  if (
    typeof waarde !== "string"
  ) {
    throw new Error(
      "E-mailadres is verplicht.",
    );
  }

  const email =
    waarde
      .trim()
      .toLowerCase();

  if (!email) {
    throw new Error(
      "E-mailadres is verplicht.",
    );
  }

  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
      email,
    )
  ) {
    throw new Error(
      "Het e-mailadres is ongeldig.",
    );
  }

  return email;
}

function controleerTelefoon(
  waarde: unknown,
): string {
  if (
    typeof waarde !== "string"
  ) {
    throw new Error(
      "Telefoonnummer is verplicht.",
    );
  }

  const telefoon =
    waarde.trim();

  if (!telefoon) {
    throw new Error(
      "Telefoonnummer is verplicht.",
    );
  }

  return telefoon;
}

function controleerObject(
  waarde: unknown,
  foutmelding: string,
): Record<string, unknown> {
  if (
    waarde === null ||
    typeof waarde !== "object" ||
    Array.isArray(waarde)
  ) {
    throw new Error(
      foutmelding,
    );
  }

  return waarde as Record<
    string,
    unknown
  >;
}

function controleerStringArray(
  waarde: unknown,
  veldnaam: string,
): string[] {
  if (
    !Array.isArray(waarde)
  ) {
    throw new Error(
      `${veldnaam} heeft een ongeldig formaat.`,
    );
  }

  const waarden =
    waarde.map(
      (item) => {
        if (
          typeof item !== "string"
        ) {
          throw new Error(
            `${veldnaam} bevat een ongeldige waarde.`,
          );
        }

        const waarde =
          item.trim();

        if (!waarde) {
          throw new Error(
            `${veldnaam} bevat een ongeldige waarde.`,
          );
        }

        return waarde;
      },
    );

  return Array.from(
    new Set(waarden),
  );
}

export async function PATCH(
  request: NextRequest,
  { params }: RouteContext,
) {
  try {
    const { id } =
      await params;

    const gebruiker =
      await getCurrentUser();

    if (!gebruiker) {
      return NextResponse.json(
        {
          error:
            "Je moet ingelogd zijn.",
        },
        {
          status: 401,
        },
      );
    }

    if (!gebruiker.actief) {
      return NextResponse.json(
        {
          error:
            "Je account is niet actief.",
        },
        {
          status: 403,
        },
      );
    }

    const medewerker =
      await prisma.medewerker.findUnique(
        {
          where: {
            id,
          },
          select: {
            id: true,
            email: true,
            systeemGebruikerId: true,
            vestigingen: {
              select: {
                vestiging: {
                  select: {
                    id: true,
                    organisatieId: true,
                    actief: true,
                  },
                },
              },
            },
          },
        },
      );

    if (!medewerker) {
      return NextResponse.json(
        {
          error:
            "Medewerker niet gevonden.",
        },
        {
          status: 404,
        },
      );
    }

    const isEigenProfiel =
      medewerker.systeemGebruikerId === gebruiker.id ||
      gebruiker.medewerker?.id === id;

    const organisatieIds =
      Array.from(
        new Set(
          medewerker.vestigingen
            .filter(
              (relatie) =>
                relatie.vestiging.actief,
            )
            .map(
              (relatie) =>
                relatie.vestiging
                  .organisatieId,
            ),
        ),
      );

    const uitnodigingOrganisatieIds =
      medewerker.email
        ? (
            await prisma.medewerkerUitnodiging.findMany({
              where: {
                email: medewerker.email.trim().toLowerCase(),
                gebruiktOp: { not: null },
              },
              select: {
                organisatieId: true,
              },
            })
          ).map((uitnodiging) => uitnodiging.organisatieId)
        : [];

    const eigenaarOrganisatieIdsVoorZelf = isEigenProfiel
      ? gebruiker.organisaties
          .filter(
            (relatie) =>
              relatie.actief &&
              relatie.organisatie.actief &&
              ["eigenaar", "super admin"].includes(
              relatie.rol.naam.trim().toLowerCase(),
            ),
          )
          .map((relatie) => relatie.organisatieId)
      : [];

    const toegestaneOrganisatieIds =
      Array.from(
        new Set([
          ...organisatieIds,
          ...uitnodigingOrganisatieIds,
          ...eigenaarOrganisatieIdsVoorZelf,
        ]),
      );

    if (
      toegestaneOrganisatieIds.length === 0 &&
      !isEigenProfiel
    ) {
      return NextResponse.json(
        {
          error:
            "Deze medewerker is niet aan een actieve organisatie gekoppeld.",
        },
        {
          status: 400,
        },
      );
    }

    const isEigenaar =
      toegestaneOrganisatieIds.length > 0 &&
      toegestaneOrganisatieIds.every((organisatieId) =>
        gebruiker.organisaties.some(
          (relatie) =>
            relatie.actief &&
            relatie.organisatie.actief &&
            relatie.organisatieId === organisatieId &&
            ["eigenaar", "super admin"].includes(
              relatie.rol.naam.trim().toLowerCase(),
            ),
        ),
      );

    if (!isEigenaar && !isEigenProfiel) {
      return NextResponse.json(
        {
          error:
            "Je hebt geen toestemming om deze medewerker te wijzigen.",
        },
        {
          status: 403,
        },
      );
    }

    const body =
      await request.json();

    const bodyObject =
      controleerObject(
        body,
        "De meegestuurde gegevens hebben een ongeldig formaat.",
      );

    const sectionValue =
      bodyObject.section;

    if (
      sectionValue !== "algemeen" &&
      sectionValue !== "contract" &&
      sectionValue !== "vestigingen" &&
      sectionValue !== "verloning" &&
      sectionValue !== "status"
    ) {
      return NextResponse.json(
        {
          error:
            "De gekozen bewerksectie is ongeldig.",
        },
        {
          status: 400,
        },
      );
    }

    const section: Section =
      sectionValue;

    const data =
      controleerObject(
        bodyObject.data,
        "De bewerkgegevens hebben een ongeldig formaat.",
      );

    if (section === "status") {
      if (!isEigenaar || isEigenProfiel) {
        return NextResponse.json(
          { error: "Alleen een eigenaar mag de status van een medewerker wijzigen." },
          { status: 403 },
        );
      }

      const actief = data.actief;
      const force = data.force === true;
      if (typeof actief !== "boolean") {
        return NextResponse.json(
          { error: "actief moet true of false zijn." },
          { status: 400 },
        );
      }

      if (actief) {
        await medewerkerService.activeer(id, gebruiker.id);
      } else {
        const toekomstigeDiensten = await prisma.dienstBezetting.count({
          where: {
            medewerkerId: id,
            status: { in: ["GEPLAND", "BEVESTIGD"] },
            dienst: { datum: { gte: kalenderDatumUTC(lokaleDatumSleutel(new Date())) } },
          },
        });

        if (toekomstigeDiensten > 0 && !force) {
          return NextResponse.json(
            {
              error: "Deze medewerker staat nog op toekomstige diensten.",
              waarschuwing: `Er staan nog ${toekomstigeDiensten} toekomstige dienst(en) op deze medewerker. De diensten blijven behouden in de planning; controleer deze na het inactief zetten.`,
              toekomstigeDiensten,
              bevestigingVereist: true,
            },
            { status: 409 },
          );
        }

        await medewerkerService.deactiveer(id);
      }

      await prisma.auditLog.create({
        data: {
          systeemGebruikerId: gebruiker.id,
          module: "MEDEWERKERS",
          actie: actief ? "MEDEWERKER_GEACTIVEERD" : "MEDEWERKER_GEDEACTIVEERD",
          recordId: id,
          details: { medewerkerId: id },
        },
      });

      return NextResponse.json({
        id,
        actief,
        melding: actief
          ? "De medewerker is opnieuw actief."
          : "De medewerker is inactief gezet.",
      });
    }

    if (section === "algemeen") {
      const updateData = {
        personeelsnummer:
          controleerTekst(
            data.personeelsnummer,
            "Personeelsnummer",
          ),
        aanhef:
          controleerAanhef(
            data.aanhef,
          ),
        voornaam:
          controleerTekst(
            data.voornaam,
            "Voornaam",
            true,
          ),
        tussenvoegsel:
          controleerTekst(
            data.tussenvoegsel,
            "Tussenvoegsel",
          ),
        achternaam:
          controleerTekst(
            data.achternaam,
            "Achternaam",
            true,
          ),
        roepnaam:
          controleerTekst(
            data.roepnaam,
            "Roepnaam",
          ),
        geboortedatum:
          maakDatum(
            data.geboortedatum,
            true,
            "Geboortedatum",
          ),
        email:
          controleerEmail(
            data.email,
          ),
        telefoon:
          controleerTelefoon(
            data.telefoon,
          ),
      };

      const resultaat =
        await medewerkerService.update(
          id,
          updateData,
        );

      // Alleen een organisatie-eigenaar mag medewerkerrollen wijzigen.
      // Een eigenaar mag wel zijn eigen planningstags beheren.
      if (isEigenaar && data.rolIds !== undefined) {
        const rolIds = controleerStringArray(
          data.rolIds,
          "Rollen",
        );
        await medewerkerService.setRollen(
          id,
          rolIds,
        );
      }

      if (data.tagIds !== undefined) {
        const tagIds = controleerStringArray(
          data.tagIds,
          "Tags",
        );
        await medewerkerService.setTags(
          id,
          tagIds,
        );
      }

      if (data.magBestellen !== undefined) {
        if (!isEigenaar) {
          return NextResponse.json(
            { error: "Alleen een eigenaar mag toegang tot de bestelapp beheren." },
            { status: 403 },
          );
        }
        if (typeof data.magBestellen !== "boolean") {
          throw new Error("De bestelapp-toestemming moet aan of uit zijn.");
        }
        await prisma.medewerker.update({
          where: { id },
          data: { magBestellen: data.magBestellen },
        });
        await prisma.auditLog.create({
          data: {
            systeemGebruikerId: gebruiker.id,
            module: "MEDEWERKERS",
            actie: data.magBestellen ? "BESTELAPP_TOEGANG_TOEGEKEND" : "BESTELAPP_TOEGANG_INGETROKKEN",
            recordId: id,
            details: { medewerkerId: id, magBestellen: data.magBestellen },
          },
        });
      }

      return NextResponse.json({
        id: resultaat.id,
        section,
        melding:
          "De algemene gegevens zijn succesvol opgeslagen.",
      });
    }

    if (section === "contract") {
      if (!isEigenaar) return NextResponse.json({ error: "Alleen een eigenaar mag contracturen en verlofgegevens wijzigen." }, { status: 403 });

      const datumInDienst =
        maakDatum(
          data.datumInDienst,
          false,
          "Datum in dienst",
        );

      const datumUitDienst =
        maakDatum(
          data.datumUitDienst,
          false,
          "Datum uit dienst",
        );

      if (
        datumInDienst &&
        datumUitDienst &&
        datumUitDienst <
          datumInDienst
      ) {
        throw new Error(
          "Datum uit dienst kan niet vóór datum in dienst liggen.",
        );
      }

      const contractType = controleerContractType(data.contractType);
      const contractUren = maakNummer(data.contractUren, "Contracturen");
      const jaarUrenNorm = contractType === "VAST" ? maakNummer(data.jaarUrenNorm, "Jaar-/seizoensnorm") : null;
      const verlofUrenStart = contractType === "VAST" ? maakNummer(data.verlofUrenStart, "Verlofuren bij start seizoen") : null;
      const verlofUrenOpgenomen = contractType === "VAST" ? (maakNummer(data.verlofUrenOpgenomen, "Opgenomen verlofuren") ?? 0) : 0;
      if (contractType === "VAST" && jaarUrenNorm === null && contractUren === null) throw new Error("Vul contracturen per week of een jaar-/seizoensnorm in.");
      if (verlofUrenStart !== null && verlofUrenOpgenomen > verlofUrenStart) throw new Error("Opgenomen verlofuren kunnen niet hoger zijn dan het starttegoed.");

      const resultaat = await prisma.medewerker.update({
        where: { id },
        data: { contractType, contractUren, jaarUrenNorm, verlofUrenStart, verlofUrenOpgenomen, datumInDienst, datumUitDienst },
        select: { id: true },
      });

      return NextResponse.json({
        id: resultaat.id,
        section,
        melding:
          "De contractgegevens zijn succesvol opgeslagen.",
      });
    }

    if (section === "vestigingen") {
      const vestigingIds =
        controleerStringArray(
          data.vestigingIds,
          "Vestigingen",
        );

      if (
        vestigingIds.length === 0
      ) {
        throw new Error(
          "Een medewerker moet aan minimaal één vestiging gekoppeld zijn.",
        );
      }

      const hoofdvestigingId =
        controleerTekst(
          data.hoofdvestigingId,
          "Hoofdvestiging",
          true,
        );

      if (
        !vestigingIds.includes(
          hoofdvestigingId,
        )
      ) {
        throw new Error(
          "De hoofdvestiging moet ook aan de medewerker gekoppeld zijn.",
        );
      }

      const geldigeVestigingen =
        await prisma.vestiging.findMany(
          {
            where: {
              id: {
                in: vestigingIds,
              },
              actief: true,
              organisatieId: {
                in: toegestaneOrganisatieIds,
              },
            },
            select: {
              id: true,
            },
          },
        );

      if (
        geldigeVestigingen.length !==
        vestigingIds.length
      ) {
        throw new Error(
          "Een of meer geselecteerde vestigingen bestaan niet, zijn niet actief of behoren niet tot deze organisatie.",
        );
      }

      const resultaat =
        await medewerkerService.setVestigingen(
          id,
          vestigingIds,
          hoofdvestigingId,
        );

      return NextResponse.json({
        id,
        section,
        vestigingen: resultaat,
        melding:
          "De vestigingen zijn succesvol opgeslagen.",
      });
    }

    if (section === "verloning") {
      const updateData = {
        uurloon:
          maakNummer(
            data.uurloon,
            "Uurloon",
          ),
      };

      const resultaat =
        await medewerkerService.update(
          id,
          updateData,
        );

      return NextResponse.json({
        id: resultaat.id,
        section,
        melding:
          "De verloningsgegevens zijn succesvol opgeslagen.",
      });
    }

    return NextResponse.json(
      {
        error:
          "Onbekende bewerksectie.",
      },
      {
        status: 400,
      },
    );
  } catch (error) {
    console.error(
      "Medewerker bijwerken mislukt:",
      error,
    );

    const message =
      error instanceof Error
        ? error.message
        : "De medewerkergegevens konden niet worden opgeslagen.";

    return NextResponse.json(
      {
        error: message,
      },
      {
        status: 400,
      },
    );
  }
}
