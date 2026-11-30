import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, hasPermissionForVestiging } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function PUT(request: NextRequest) {
  const gebruiker = await getCurrentUser();
  if (!gebruiker) return NextResponse.json({ error: "Niet ingelogd." }, { status: 401 });
  const body = await request.json();
  const vestigingId = typeof body?.vestigingId === "string" ? body.vestigingId : "";
  const regels = body?.regels;
  if (!vestigingId) return NextResponse.json({ error: "Vestiging ontbreekt." }, { status: 400 });
  if (!(await hasPermissionForVestiging("instellingen.update", vestigingId))) return NextResponse.json({ error: "Alleen bevoegde beheerders kunnen minimumvoorraden wijzigen." }, { status: 403 });
  if (!Array.isArray(regels) || regels.length === 0) return NextResponse.json({ error: "Geen minimumvoorraden ontvangen." }, { status: 400 });
  const ids = new Set<string>();
  for (const regel of regels) {
    if (typeof regel?.productId !== "string" || !regel.productId || ids.has(regel.productId)) return NextResponse.json({ error: "Ongeldig of dubbel product in de minimumvoorraadlijst." }, { status: 400 });
    ids.add(regel.productId);
    if (regel.minimumVoorraad !== null && (!Number.isInteger(regel.minimumVoorraad) || regel.minimumVoorraad < 0 || regel.minimumVoorraad > 500)) return NextResponse.json({ error: "Minimumvoorraad moet een geheel aantal bakken tussen 0 en 500 zijn, of leeg." }, { status: 400 });
  }
  const bestaande = await prisma.vestigingProduct.count({ where: { vestigingId, productId: { in: [...ids] }, actief: true } });
  if (bestaande !== ids.size) return NextResponse.json({ error: "Een of meer producten zijn niet actief gekoppeld aan deze vestiging." }, { status: 400 });
  await prisma.$transaction(regels.map((regel: { productId: string; minimumVoorraad: number | null }) => prisma.vestigingProduct.updateMany({ where: { vestigingId, productId: regel.productId, actief: true }, data: { minimumVoorraad: regel.minimumVoorraad } })));
  await prisma.auditLog.create({ data: { module: "BESTELLINGEN", actie: "MINIMUMVOORRADEN_GEWIJZIGD", recordId: vestigingId, details: { gebruikerId: gebruiker.id, aantalProducten: regels.length } } });
  return NextResponse.json({ success: true, opgeslagen: regels.length });
}