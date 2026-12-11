import { NextResponse } from "next/server";
import { getCurrentUser, isEigenaarVoorMedewerker } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  try {
    const gebruiker = await getCurrentUser();
    if (!gebruiker) return NextResponse.json({ error: "Je moet ingelogd zijn." }, { status: 401 });
    const body = await request.json();
    const medewerkerId = typeof body.medewerkerId === "string" ? body.medewerkerId : "";
    const jaar = Number(body.jaar);
    const doelUren = Number(body.doelUren);
    if (!medewerkerId || !(await isEigenaarVoorMedewerker(medewerkerId))) return NextResponse.json({ error: "Geen eigenaarstoegang tot deze medewerker." }, { status: 403 });
    if (!Number.isInteger(jaar) || jaar < 2020 || jaar > 2100) return NextResponse.json({ error: "Vul een geldig seizoenjaar in." }, { status: 400 });
    if (!Number.isFinite(doelUren) || doelUren < 0 || doelUren > 10000 || Math.round(doelUren * 100) !== doelUren * 100) return NextResponse.json({ error: "Vul een geldig doel in met maximaal twee decimalen." }, { status: 400 });
    const medewerker = await prisma.medewerker.findUnique({ where: { id: medewerkerId }, select: { id: true, voornaam: true, achternaam: true, contractType: true } });
    if (!medewerker || medewerker.contractType !== "VAST") return NextResponse.json({ error: "Een seizoensdoel kan alleen bij een vast contract worden ingesteld." }, { status: 400 });
    await prisma.$transaction([
      prisma.medewerkerSeizoenNorm.upsert({
        where: { medewerkerId_jaar: { medewerkerId, jaar } },
        create: { medewerkerId, jaar, doelUren },
        update: { doelUren },
      }),
      prisma.auditLog.create({ data: { systeemGebruikerId: gebruiker.id, module: "CONTRACTUREN", actie: "SEIZOENSDOEL_AANGEPAST", recordId: medewerkerId, details: { medewerker: [medewerker.voornaam, medewerker.achternaam].filter(Boolean).join(" "), jaar, doelUren } } }),
    ]);
    return NextResponse.json({ ok: true, message: "Seizoensdoel opgeslagen." });
  } catch (error) {
    console.error("Seizoensdoel opslaan mislukt:", error);
    return NextResponse.json({ error: "Het seizoensdoel kon niet worden opgeslagen." }, { status: 500 });
  }
}
