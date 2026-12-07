"use client";

import { useMemo, useState } from "react";
import { ArrowDownUp, CheckCircle2, Package, RefreshCw, Search } from "lucide-react";

type Product = {
  id: string;
  naam: string;
  categorie: string;
  categorieCode: string;
  bestelEenheid: string | null;
  voorraadEenheid: string | null;
  actief: boolean;
};

type Tab = "alles" | "ijs" | "overig";

const ijsCategorieen = new Set(["Schepijs", "Speciaal ijs", "Suikervrij ijs (per doos)"]);

function soortIJs(categorie: string) {
  if (categorie === "Schepijs") return "Regulier";
  if (categorie === "Speciaal ijs") return "Speciaal";
  if (categorie === "Suikervrij ijs (per doos)") return "Suikervrij";
  return null;
}

export default function ProductenOverzicht({
  producten,
  magSynchroniseren,
  isBronweergave = false,
}: {
  producten: Product[];
  magSynchroniseren: boolean;
  isBronweergave?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("alles");
  const [zoekterm, setZoekterm] = useState("");
  const [categorie, setCategorie] = useState("alles");
  const [toonInactief, setToonInactief] = useState(false);
  const [synchroniseren, setSynchroniseren] = useState(false);
  const [melding, setMelding] = useState("");
  const [fout, setFout] = useState("");

  const categorieen = useMemo(
    () => [...new Set(producten.map((product) => product.categorie))].sort((a, b) => a.localeCompare(b, "nl")),
    [producten],
  );

  const aantallen = useMemo(() => ({
    alles: producten.length,
    ijs: producten.filter((product) => ijsCategorieen.has(product.categorie)).length,
    overig: producten.filter((product) => !ijsCategorieen.has(product.categorie)).length,
    regulier: producten.filter((product) => product.categorie === "Schepijs").length,
    speciaal: producten.filter((product) => product.categorie === "Speciaal ijs").length,
    suikervrij: producten.filter((product) => product.categorie === "Suikervrij ijs (per doos)").length,
  }), [producten]);

  const zichtbaar = useMemo(() => {
    const term = zoekterm.trim().toLocaleLowerCase("nl");
    return producten
      .filter((product) => toonInactief || product.actief)
      .filter((product) => tab === "alles" || (tab === "ijs" ? ijsCategorieen.has(product.categorie) : !ijsCategorieen.has(product.categorie)))
      .filter((product) => categorie === "alles" || product.categorie === categorie)
      .filter((product) => !term || [product.naam, product.categorie, product.bestelEenheid ?? "", product.voorraadEenheid ?? ""].some((waarde) => waarde.toLocaleLowerCase("nl").includes(term)))
      .sort((a, b) => a.naam.localeCompare(b.naam, "nl"));
  }, [producten, tab, categorie, zoekterm, toonInactief]);

  async function synchroniseerCatalogus() {
    setSynchroniseren(true);
    setMelding("");
    setFout("");
    try {
      const response = await fetch("/api/producten/importeren", { method: "POST" });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "De catalogus kon niet worden gesynchroniseerd.");
      setMelding(`Catalogus bijgewerkt: ${json.aantal} producten in ${json.categorieen} categorieën.`);
      window.location.reload();
    } catch (error) {
      setFout(error instanceof Error ? error.message : "Synchroniseren is mislukt.");
    } finally {
      setSynchroniseren(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm text-slate-500">Assortimentbeheer</p>
          <p className="mt-1 text-sm text-slate-600">Centrale productcatalogus voor de Clevers-vestigingen.</p>
          {isBronweergave && <p className="mt-1 text-xs font-medium text-amber-700">Bronweergave: de 111 regels worden getoond vanuit het Nijmegen-bestand. Synchroniseer om ze op te slaan in de productdatabase.</p>}
        </div>
        {magSynchroniseren && (
          <button onClick={synchroniseerCatalogus} disabled={synchroniseren} className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60">
            <RefreshCw size={16} className={synchroniseren ? "animate-spin" : ""} />
            {synchroniseren ? "Bezig met synchroniseren…" : "Synchroniseer catalogus uit Nijmegen 2026"}
          </button>
        )}
      </div>

      {melding && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{melding}</div>}
      {fout && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{fout}</div>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-sm text-slate-500"><span>Alle producten</span><Package size={18}/></div>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{aantallen.alles}</p>
          <p className="mt-1 text-xs text-slate-500">In de centrale catalogus</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-sm text-slate-500">IJsproducten</p>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{aantallen.ijs}</p>
          <p className="mt-1 text-xs text-slate-500">{aantallen.regulier} regulier · {aantallen.speciaal} speciaal · {aantallen.suikervrij} suikervrij</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="text-sm text-slate-500">Overige artikelen</p>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{aantallen.overig}</p>
          <p className="mt-1 text-xs text-slate-500">Verpakkingen, toppings en overige artikelen</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2 text-sm text-slate-500"><CheckCircle2 size={17}/>Actieve producten</div>
          <p className="mt-2 text-3xl font-semibold text-slate-900">{producten.filter((product) => product.actief).length}</p>
          <p className="mt-1 text-xs text-slate-500">Beschikbaar in de catalogus</p>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-slate-200 p-4 md:p-5">
          <div className="flex flex-wrap gap-2">
            {([
              ["alles", "Alle producten", aantallen.alles],
              ["ijs", "IJs", aantallen.ijs],
              ["overig", "Overige artikelen", aantallen.overig],
            ] as const).map(([id, label, aantal]) => (
              <button key={id} onClick={() => { setTab(id); setCategorie("alles"); }} className={`rounded-xl px-4 py-2 text-sm font-medium transition ${tab === id ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
                {label} <span className={tab === id ? "ml-1 text-slate-300" : "ml-1 text-slate-400"}>{aantal}</span>
              </button>
            ))}
          </div>
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_260px_auto]">
            <label className="relative block">
              <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
              <input value={zoekterm} onChange={(event) => setZoekterm(event.target.value)} placeholder="Zoek op product of artikel…" className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-100"/>
            </label>
            <select value={categorie} onChange={(event) => setCategorie(event.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm">
              <option value="alles">Alle categorieën</option>
              {categorieen.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
            <label className="inline-flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={toonInactief} onChange={(event) => setToonInactief(event.target.checked)} className="rounded border-slate-300"/>
              Toon inactief
            </label>
          </div>
          <p className="text-xs text-slate-500">Weergave: {zichtbaar.length} van {producten.length} producten</p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-5 py-3 font-semibold">Product</th><th className="px-5 py-3 font-semibold">Categorie</th><th className="px-5 py-3 font-semibold">Verpakking / besteleenheid</th><th className="px-5 py-3 font-semibold">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {zichtbaar.map((product) => {
                const soort = soortIJs(product.categorie);
                return <tr key={product.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5"><span className="font-medium text-slate-900">{product.naam}</span></td>
                  <td className="px-5 py-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-slate-700">{product.categorie}</span>
                      {soort && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${soort === "Speciaal" ? "bg-violet-50 text-violet-700" : soort === "Suikervrij" ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>{soort}</span>}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">{product.bestelEenheid ?? "—"}</td>
                  <td className="px-5 py-3.5"><span className={`rounded-full px-2 py-1 text-xs font-medium ${product.actief ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{product.actief ? "Actief" : "Inactief"}</span></td>
                </tr>;
              })}
              {!zichtbaar.length && <tr><td colSpan={4} className="px-5 py-12 text-center text-slate-500"><ArrowDownUp size={20} className="mx-auto mb-2 text-slate-300"/>{producten.length ? "Geen producten gevonden met deze filters." : "Er staan nog geen producten in de database. Synchroniseer de Nijmegen-catalogus om de 111 artikelregels te importeren."}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <p className="text-xs text-slate-400">De broncatalogus bevat de artikelregels uit Totaal Nijmegen 2026. De categorieën en verpakkingshoeveelheden zijn overgenomen zoals aangeleverd.</p>
    </div>
  );
}
