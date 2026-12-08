"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Plus, Save, RefreshCw, Search, X, Trash2 } from "lucide-react";

type Seizoen = "voorseizoen" | "hoogseizoen" | "naseizoen";
type SeizoenRegel = { actief: boolean; minimumVoorraad: number };
type Product = {
  id: string; naam: string; categorie: string; categorieId: string; bakInhoud: number; actief: boolean;
  seizoenen: Record<Seizoen, SeizoenRegel>;
};
type Vestiging = { id: string; naam: string; code: string };
type Categorie = { id: string; naam: string; code: string };
type Data = { vestigingen: Vestiging[]; vestigingId: string; categorieen: Categorie[]; producten: Product[] };

const seizoenen: { id: Seizoen; label: string }[] = [
  { id: "voorseizoen", label: "Voorseizoen" },
  { id: "hoogseizoen", label: "Hoogseizoen" },
  { id: "naseizoen", label: "Naseizoen" },
];
const leegSeizoenen = (): Record<Seizoen, SeizoenRegel> => ({
  voorseizoen: { actief: true, minimumVoorraad: 1 },
  hoogseizoen: { actief: true, minimumVoorraad: 1 },
  naseizoen: { actief: true, minimumVoorraad: 1 },
});

export default function ProductenOverzicht({
  producten: bronProducten = [],
  magSynchroniseren,
  isBronweergave = false,
}: {
  producten: { id: string; naam: string; categorie: string; categorieCode: string; bestelEenheid: string | null; voorraadEenheid: string | null; actief: boolean }[];
  magSynchroniseren: boolean;
  isBronweergave?: boolean;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [bronNietOpgeslagen, setBronNietOpgeslagen] = useState(isBronweergave);
  const [vestigingId, setVestigingId] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [zoekterm, setZoekterm] = useState("");
  const [toonInactief, setToonInactief] = useState(false);
  const [laden, setLaden] = useState(true);
  const [opslaan, setOpslaan] = useState<string | null>(null);
  const [melding, setMelding] = useState("");
  const [fout, setFout] = useState("");
  const [nieuwOpen, setNieuwOpen] = useState(false);
  const [nieuw, setNieuw] = useState({ naam: "", categorieId: "", bakInhoud: 5 });
  const [bewerken, setBewerken] = useState<Record<string, { naam: string; categorieId: string; bakInhoud: number }>>({});

  const laad = useCallback(async (id?: string) => {
    setLaden(true); setFout("");
    try {
      const response = await fetch(`/api/producten/beheer${id ? `?vestigingId=${encodeURIComponent(id)}` : ""}`, { cache: "no-store" });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Producten konden niet worden geladen.");
      setData(json); setVestigingId(json.vestigingId);
      setBewerken(Object.fromEntries(json.producten.map((p: Product) => [p.id, { naam: p.naam, categorieId: p.categorieId, bakInhoud: p.bakInhoud }])));
    } catch (e) { setFout(e instanceof Error ? e.message : "Laden mislukt."); }
    finally { setLaden(false); }
  }, []);

  useEffect(() => { void laad(); }, [laad]);

  const zichtbaar = useMemo(() => (data?.producten ?? [])
    .filter((p) => toonInactief || Object.values(p.seizoenen).some((s) => s.actief))
    .filter((p) => !zoekterm || p.naam.toLocaleLowerCase("nl-NL").includes(zoekterm.toLocaleLowerCase("nl-NL")))
    .sort((a, b) => a.naam.localeCompare(b.naam, "nl-NL")), [data, toonInactief, zoekterm]);

  function wijzigSeizoen(productId: string, seizoen: Seizoen, patch: Partial<SeizoenRegel>) {
    setData((current) => current ? ({
      ...current,
      producten: current.producten.map((p) => p.id === productId ? { ...p, seizoenen: { ...p.seizoenen, [seizoen]: { ...p.seizoenen[seizoen], ...patch } } } : p),
    }) : current);
  }
  function wijzigProduct(productId: string, patch: Partial<{ naam: string; categorieId: string; bakInhoud: number }>) {
    setBewerken((current) => ({ ...current, [productId]: { ...current[productId], ...patch } }));
  }
  async function bewaarSeizoen(product: Product, seizoen: Seizoen) {
    const sleutel = product.id + "-" + seizoen;
    setOpslaan(sleutel); setMelding(""); setFout("");
    try {
      const response = await fetch("/api/producten/beheer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: product.id, vestigingId, seizoen, regel: product.seizoenen[seizoen] }) });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Seizoensregel kon niet worden opgeslagen.");
      setMelding(product.naam + " – " + (seizoenen.find((s) => s.id === seizoen)?.label ?? seizoen) + " opgeslagen."); await laad(vestigingId);
    } catch (e) { setFout(e instanceof Error ? e.message : "Opslaan mislukt."); }
    finally { setOpslaan(null); }
  }
  async function bewaarBasis(product: Product) {
    const basis = bewerken[product.id];
    setOpslaan(product.id + "-basis"); setMelding(""); setFout("");
    try {
      const response = await fetch("/api/producten/beheer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: product.id, vestigingId, ...basis, basisOnly: true }) });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Artikelgegevens konden niet worden opgeslagen.");
      setMelding(basis.naam + " – artikelgegevens opgeslagen."); await laad(vestigingId);
    } catch (e) { setFout(e instanceof Error ? e.message : "Opslaan mislukt."); }
    finally { setOpslaan(null); }
  }
  async function voegToe() {
    if (!data) return;
    setOpslaan("nieuw"); setMelding(""); setFout("");
    try {
      const response = await fetch("/api/producten/beheer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...nieuw, vestigingId, seizoenen: leegSeizoenen() }) });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Artikel kon niet worden toegevoegd.");
      setNieuwOpen(false); setNieuw({ naam: "", categorieId: "", bakInhoud: 5 }); setMelding("Nieuw artikel toegevoegd."); await laad(vestigingId);
    } catch (e) { setFout(e instanceof Error ? e.message : "Toevoegen mislukt."); }
    finally { setOpslaan(null); }
  }
  async function verwijderProduct(product: Product) {
    if (!window.confirm(`Weet je zeker dat je ${product.naam} wilt verwijderen? Het artikel wordt gearchiveerd en blijft behouden in historische tellingen.`)) return;
    setOpslaan(product.id); setMelding(""); setFout("");
    try {
      const response = await fetch("/api/producten/beheer", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: product.id, vestigingId }) });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Artikel kon niet worden verwijderd.");
      setMelding(`${product.naam} is gearchiveerd.`); await laad(vestigingId);
    } catch (e) { setFout(e instanceof Error ? e.message : "Verwijderen mislukt."); }
    finally { setOpslaan(null); }
  }
  async function synchroniseerCatalogus() {
    setOpslaan("import"); setMelding(""); setFout("");
    try {
      const response = await fetch("/api/producten/importeren", { method: "POST" });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Catalogus kon niet worden gesynchroniseerd.");
      setBronNietOpgeslagen(false); setMelding(`Catalogus bijgewerkt: ${json.aantal} producten.`); await laad(vestigingId);
    } catch (e) { setFout(e instanceof Error ? e.message : "Synchroniseren mislukt."); }
    finally { setOpslaan(null); }
  }

  return <div className="space-y-5">
    <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
      <div><p className="text-sm text-slate-500">Centrale productcatalogus</p><h1 className="text-2xl font-bold text-slate-900">Producten</h1><p className="mt-1 text-sm text-slate-500">Beheer smaken, categorieën, bakinhoud en seizoensminima. Minimumvoorraad is uitsluitend reservevoorraad in de vriescel; vitrinevoorraad telt niet mee. De productgegevens worden gedeeld met de Clevers tel-app.</p></div>
      <div className="flex flex-wrap gap-2">
        {magSynchroniseren && <button onClick={synchroniseerCatalogus} disabled={Boolean(opslaan)} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium disabled:opacity-50"><RefreshCw size={15}/>Catalogus importeren</button>}
        <button onClick={() => setNieuwOpen(true)} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"><Plus size={16}/>Nieuw artikel</button>
      </div>
    </div>

    {bronNietOpgeslagen && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">De broncatalogus is nog niet opgeslagen. Gebruik Catalogus importeren om bestaande producten in de database te zetten.</p>}
    {melding && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{melding}</p>}
    {fout && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{fout}</p>}

    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <label className="text-sm text-slate-600">Vestiging
        <select value={vestigingId} onChange={(e) => { setVestigingId(e.target.value); void laad(e.target.value); }} className="ml-2 rounded-lg border bg-white px-3 py-2">{(data?.vestigingen ?? []).map((v) => <option key={v.id} value={v.id}>{v.naam}</option>)}</select>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input value={zoekterm} onChange={(e) => setZoekterm(e.target.value)} placeholder="Zoek artikel…" className="rounded-lg border py-2 pl-9 pr-3 text-sm"/></label>
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={toonInactief} onChange={(e) => setToonInactief(e.target.checked)}/>Toon inactief</label>
        <button onClick={() => setOpen(Object.fromEntries([...zichtbaar.map((p) => [p.id, true] as const), ...["IJs", "Speciaal ijs", "Slagroom", "Softijs", "Drooggoed"].map((g) => [`groep-${g}`, true] as const)]))} className="text-sm font-medium text-slate-700 underline">Alles uitklappen</button>
        <button onClick={() => setOpen(Object.fromEntries(["IJs", "Speciaal ijs", "Slagroom", "Softijs", "Drooggoed"].map((g) => [`groep-${g}`, false])))} className="text-sm font-medium text-slate-700 underline">Alles inklappen</button>
      </div>
    </div>

    {laden ? <div className="rounded-xl border bg-white p-10 text-center text-sm text-slate-500">Producten laden…</div> : <div className="space-y-3">
      {(["IJs", "Speciaal ijs", "Slagroom", "Softijs", "Drooggoed"] as const).map((groep) => {
        const items = zichtbaar.filter((p) => p.categorie === groep);
        const openGroep = open[`groep-${groep}`] ?? true;
        return <section key={groep} className="overflow-hidden rounded-xl border bg-white">
          <button onClick={() => setOpen((v) => ({ ...v, [`groep-${groep}`]: !openGroep }))} className="flex w-full items-center justify-between bg-slate-100 px-4 py-3 text-left font-semibold text-slate-900">
            <span className="inline-flex items-center gap-2">{openGroep ? <ChevronDown size={17}/> : <ChevronRight size={17}/>} {groep}</span><span className="text-xs font-normal text-slate-500">{items.length} artikelen</span>
          </button>
          {openGroep && <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">Product / seizoen</th><th className="px-3 py-3">Categorie</th><th className="px-3 py-3">Bakinhoud</th><th className="px-3 py-3">Actief</th><th className="px-3 py-3">Minimumvoorraad (bakken)</th><th className="px-3 py-3">AI-advies</th><th className="px-3 py-3"></th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((p) => {
                const isOpen = Boolean(open[p.id]); const basis = bewerken[p.id] ?? { naam: p.naam, categorieId: p.categorieId, bakInhoud: p.bakInhoud };
                return <FragmentProduct key={p.id} product={p} isOpen={isOpen} basis={basis} categorieen={data?.categorieen ?? []} busy={opslaan === p.id + "-basis"} onToggle={() => setOpen((v) => ({ ...v, [p.id]: !v[p.id] }))} onBasis={(patch) => wijzigProduct(p.id, patch)} onSeason={(season, patch) => wijzigSeizoen(p.id, season, patch)} onSaveBasis={() => void bewaarBasis(p)} onSaveSeason={(season) => void bewaarSeizoen(p, season)} saving={opslaan} onDelete={() => void verwijderProduct(p)}/>;
              })}
              {!items.length && <tr><td colSpan={7} className="px-4 py-5 text-center text-slate-400">Geen artikelen in deze hoofdgroep.</td></tr>}
            </tbody></table></div>}
        </section>;
      })}
    </div>}

    {nieuwOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"><div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Artikel toevoegen</h2><button onClick={() => setNieuwOpen(false)} aria-label="Sluiten"><X size={20}/></button></div>
      <div className="mt-4 grid gap-3">
        <label className="text-sm text-slate-600">Artikelnaam<input autoFocus value={nieuw.naam} onChange={(e) => setNieuw({ ...nieuw, naam: e.target.value })} placeholder="Bijvoorbeeld Walnoot" className="mt-1 w-full rounded-lg border px-3 py-2"/></label>
        <label className="text-sm text-slate-600">Categorie<select value={nieuw.categorieId} onChange={(e) => setNieuw({ ...nieuw, categorieId: e.target.value })} className="mt-1 w-full rounded-lg border bg-white px-3 py-2"><option value="">Selecteer categorie</option>{(data?.categorieen ?? []).map((c) => <option key={c.id} value={c.id}>{c.naam}</option>)}</select></label>
        <label className="text-sm text-slate-600">Bakinhoud (liter)<input type="number" min="0.1" max="100" step="0.1" value={nieuw.bakInhoud} onChange={(e) => setNieuw({ ...nieuw, bakInhoud: Number(e.target.value) })} className="mt-1 w-full rounded-lg border px-3 py-2"/></label>
        <p className="text-xs text-slate-500">De nieuwe smaak krijgt drie seizoensregels, standaard actief met minimaal 1 reservebak per seizoen. Je kunt dit direct aanpassen.</p>
      </div>
      <div className="mt-5 flex justify-end gap-2"><button onClick={() => setNieuwOpen(false)} className="rounded-lg border px-4 py-2 text-sm">Annuleren</button><button onClick={voegToe} disabled={opslaan === "nieuw" || !nieuw.naam.trim() || !nieuw.categorieId} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{opslaan === "nieuw" ? "Opslaan…" : "Toevoegen"}</button></div>
    </div></div>}
  </div>;
}


function FragmentProduct({ product, isOpen, basis, categorieen, busy, saving, onToggle, onBasis, onSeason, onSaveBasis, onSaveSeason, onDelete }: {
  product: Product;
  isOpen: boolean;
  basis: { naam: string; categorieId: string; bakInhoud: number };
  categorieen: Categorie[];
  busy: boolean;
  saving: string | null;
  onToggle: () => void;
  onBasis: (patch: Partial<{ naam: string; categorieId: string; bakInhoud: number }>) => void;
  onSeason: (season: Seizoen, patch: Partial<SeizoenRegel>) => void;
  onSaveBasis: () => void;
  onSaveSeason: (season: Seizoen) => void;
  onDelete: () => void;
}) {
  return (
    <>
      <tr className="bg-slate-50/70">
        <td colSpan={7} className="px-3 py-3">
          <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
          <button onClick={onToggle} className="inline-flex items-center gap-2 text-left font-semibold text-slate-900">
            {isOpen ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
            <span>{basis.naam}</span>
          </button>
          <span className="text-xs text-slate-500">{Object.values(product.seizoenen).filter((s) => s.actief).length} van 3 seizoenen actief</span>
          </div>
          <div className="flex shrink-0 items-center gap-2"><button onClick={onDelete} disabled={busy} title="Artikel verwijderen" aria-label={`${basis.naam} verwijderen`} className="inline-flex items-center justify-center rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"><Trash2 size={16}/></button></div>
          </div>
        </td>
      </tr>
      {isOpen && (
        <>
          {seizoenen.map(({ id, label }) => {
            const actief = product.seizoenen[id].actief;
            const schakelaarKlasse = actief ? "relative h-6 w-11 rounded-full bg-emerald-600 transition" : "relative h-6 w-11 rounded-full bg-slate-300 transition";
            const schuifKlasse = actief ? "absolute left-6 top-1 h-4 w-4 rounded-full bg-white transition" : "absolute left-1 top-1 h-4 w-4 rounded-full bg-white transition";
            return (
              <tr key={id} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-3 py-2.5 pl-9 font-medium text-slate-700">{label}</td>
                <td className="px-3 py-2">
                  <select value={basis.categorieId} onChange={(e) => onBasis({ categorieId: e.target.value })} className="w-full min-w-36 rounded-md border bg-white px-2 py-1.5">
                    <option value="">Categorie</option>
                    {categorieen.map((categorie) => <option key={categorie.id} value={categorie.id}>{categorie.naam}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2">
                  <input type="number" min="0.1" max="100" step="0.1" value={basis.bakInhoud} onChange={(e) => onBasis({ bakInhoud: Number(e.target.value) })} className="w-24 rounded-md border px-2 py-1.5" /> L
                </td>
                <td className="px-3 py-2">
                  <button type="button" role="switch" aria-checked={actief} onClick={() => onSeason(id, { actief: !actief })} className={schakelaarKlasse}>
                    <span className={schuifKlasse} />
                  </button>
                  <span className="ml-2 text-xs text-slate-500">{actief ? "Aan" : "Uit"}</span>
                </td>
                <td className="px-3 py-2">
                  <input type="number" min="0" max="500" step="1" value={product.seizoenen[id].minimumVoorraad} onChange={(e) => onSeason(id, { minimumVoorraad: Math.max(0, Math.min(500, Math.floor(Number(e.target.value) || 0))) })} className="w-24 rounded-md border px-2 py-1.5 text-right" />
                </td>
                <td className="px-3 py-2 text-slate-400">Nog niet berekend</td>
                <td className="px-3 py-2 text-right"><button onClick={() => onSaveSeason(id)} disabled={Boolean(saving)} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"><Save size={12}/>{saving === product.id + "-" + id ? "Opslaan…" : "Opslaan"}</button></td>
              </tr>
            );
          })}
          <tr>
            <td colSpan={7} className="bg-white px-3 py-2 text-xs text-slate-500">
              Artikelnaam aanpassen: <input value={basis.naam} onChange={(e) => onBasis({ naam: e.target.value })} className="ml-2 w-56 rounded-md border px-2 py-1" />
              <button onClick={onSaveBasis} disabled={busy || Boolean(saving)} className="ml-3 inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"><Save size={12}/>{busy ? "Opslaan…" : "Artikelgegevens opslaan"}</button><span className="ml-2">Seizoenen worden afzonderlijk opgeslagen.</span>
            </td>
          </tr>
        </>
      )}
    </>
  );
}
