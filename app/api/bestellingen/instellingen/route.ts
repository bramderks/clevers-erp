import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, hasPermissionForVestiging } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

function valideer(config: any): string | null {
  if (!Number.isInteger(config?.capaciteitBakken) || config.capaciteitBakken < 1 || config.capaciteitBakken > 500) return "Capaciteit moet tussen 1 en 500 bakken liggen.";
  if (!Number.isInteger(config?.leveringenPerWeek) || config.leveringenPerWeek < 1 || config.leveringenPerWeek > 7) return "Leveringen per week moet tussen 1 en 7 liggen.";
  if (!Array.isArray(config?.leverDagen) || config.leverDagen.some((dag: unknown) => !Number.isInteger(dag) || Number(dag) < 1 || Number(dag) > 7)) return "Selecteer geldige leverdagen.";
  if (config.leverDagen.length !== config.leveringenPerWeek) return "Het aantal geselecteerde leverdagen moet overeenkomen met het aantal leveringen per week.";
  if (!Number.isInteger(config?.mlPerBol) || config.mlPerBol < 1 || config.mlPerBol > 1000) return "Ml per bol is ongeldig.";
  if (typeof config?.verkoopprijsPerBol !== "number" || !Number.isFinite(config.verkoopprijsPerBol) || config.verkoopprijsPerBol < 0 || config.verkoopprijsPerBol > 100) return "Verkoopprijs per bol is ongeldig.";
  if (!Number.isInteger(config?.vasteHardlopers) || config.vasteHardlopers < 0 || config.vasteHardlopers > config.capaciteitBakken) return "Aantal vaste hardlopers past niet binnen de opslagcapaciteit.";
  if (!Array.isArray(config?.seizoenen) || config.seizoenen.length !== 3) return "Er moeten drie seizoensprofielen zijn.";
  for (const seizoen of config.seizoenen) {
    if (!Number.isInteger(seizoen.startMaand) || !Number.isInteger(seizoen.eindMaand) || seizoen.startMaand < 1 || seizoen.startMaand > 12 || seizoen.eindMaand < 1 || seizoen.eindMaand > 12) return "Een seizoensperiode bevat een ongeldige maand.";
    if (!Number.isFinite(seizoen.bufferPercentage) || seizoen.bufferPercentage < 0 || seizoen.bufferPercentage > 100) return "Veiligheidsbuffer moet tussen 0 en 100% liggen.";
  }
  return null;
}

export async function PUT(request: NextRequest) {
  const gebruiker = await getCurrentUser();
  if (!gebruiker) return NextResponse.json({ error: "Niet ingelogd." }, { status: 401 });
  const body = await request.json();
  const vestigingId = typeof body?.vestigingId === "string" ? body.vestigingId : "";
  const config = body?.config;
  if (!vestigingId) return NextResponse.json({ error: "Vestiging ontbreekt." }, { status: 400 });
  if (!(await hasPermissionForVestiging("instellingen.update", vestigingId))) return NextResponse.json({ error: "Alleen bevoegde beheerders kunnen de bestelinstellingen wijzigen." }, { status: 403 });
  const fout = valideer(config);
  if (fout) return NextResponse.json({ error: fout }, { status: 400 });
  const vestiging = await prisma.vestiging.findUnique({ where: { id: vestigingId }, select: { id: true } });
  if (!vestiging) return NextResponse.json({ error: "Vestiging niet gevonden." }, { status: 404 });

  const sleutel = `BESTELLINGEN_VESTIGING_${vestigingId}`;
  const waarde = JSON.stringify(config);
  await prisma.instelling.upsert({
    where: { sleutel },
    update: { waarde, omschrijving: "Vestigingsspecifieke instellingen voor voorraad, leverritme en ijsrendement.", categorie: "BESTELLINGEN" },
    create: { sleutel, waarde, omschrijving: "Vestigingsspecifieke instellingen voor voorraad, leverritme en ijsrendement.", categorie: "BESTELLINGEN" },
  });
  await prisma.auditLog.create({
    data: { module: "BESTELLINGEN", actie: "BESTELINSTELLINGEN_GEWIJZIGD", recordId: vestigingId, details: { gebruikerId: gebruiker.id, config } },
  });
  return NextResponse.json({ success: true, config });
}
