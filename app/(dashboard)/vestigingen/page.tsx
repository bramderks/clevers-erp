import { prisma } from "@/lib/prisma";
import NieuweVestigingForm from "@/components/vestigingen/NieuweVestigingForm";
import VestigingSeizoenForm from "@/components/vestigingen/VestigingSeizoenForm";
import { vereisEigenaar } from "@/lib/requirePermission";

function formatteerDatum(datum: Date | null) {
  if (!datum) return "Niet ingesteld";
  return new Intl.DateTimeFormat("nl-NL", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(datum);
}

export default async function VestigingenPage() {
  await vereisEigenaar();
  const huidigJaar = new Date().getFullYear();
  const jaren = [huidigJaar, huidigJaar + 1];
  const vestigingen = await prisma.vestiging.findMany({
    orderBy: { naam: "asc" },
    include: { seizoenen: { where: { jaar: { in: jaren } }, orderBy: { jaar: "asc" } } },
  });

  return (
    <main className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Vestigingen</h1>
        <p className="mt-1 text-gray-500">Beheer vestigingen en stel per vestiging de seizoensperiode in.</p>
      </div>
      <NieuweVestigingForm />
      <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
        <div className="border-b px-4 py-4">
          <h2 className="text-base font-semibold text-gray-900">Seizoenen per vestiging</h2>
          <p className="mt-1 text-sm text-gray-500">Stel het huidige seizoen en maximaal één jaar vooruit in. De start- en einddatum mogen ieder jaar verschillen.</p>
        </div>
        <div className="divide-y">
          {vestigingen.map((vestiging) => (
            <section key={vestiging.id} className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-gray-900">{vestiging.naam}</h3>
                <span className="text-xs text-gray-500">({vestiging.code})</span>
                <span className={vestiging.actief ? "rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-700" : "rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500"}>{vestiging.actief ? "Actief" : "Inactief"}</span>
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                {jaren.map((jaar) => {
                  const seizoen = vestiging.seizoenen.find((item) => item.jaar === jaar);
                  return (
                    <VestigingSeizoenForm
                      key={`${vestiging.id}-${jaar}`}
                      vestigingId={vestiging.id}
                      jaar={jaar}
                      startDatum={seizoen?.startDatum.toISOString() ?? null}
                      eindDatum={seizoen?.eindDatum.toISOString() ?? null}
                    />
                  );
                })}
              </div>
              <p className="text-xs text-gray-500">
                {vestiging.seizoenen.length
                  ? vestiging.seizoenen.map((item) => `Seizoen ${item.jaar}: ${formatteerDatum(item.startDatum)} t/m ${formatteerDatum(item.eindDatum)}`).join(" · ")
                  : "Nog geen seizoenen opgeslagen."}
              </p>
            </section>
          ))}
          {vestigingen.length === 0 && <p className="p-6 text-center text-sm text-gray-500">Nog geen vestigingen aanwezig.</p>}
        </div>
      </div>
    </main>
  );
}
