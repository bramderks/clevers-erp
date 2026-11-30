"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, Boxes, CalendarDays, CheckCircle2, ChevronDown, ClipboardList, Package, Settings2, ShoppingCart, Truck } from "lucide-react";

type Vestiging = { id: string; naam: string; code: string };
type Config = {
  capaciteitBakken: number;
  leveringenPerWeek: number;
  leverDagen: number[];
  mlPerBol: number;
  verkoopprijsPerBol: number;
  vasteHardlopers: number;
};
type Overview = {
  vestiging: Vestiging;
  config: Config;
  producten: { id: string; naam: string; type: string; actueleVoorraad: number | null; bestelEenheid: string | null; voorraadEenheid: string | null; minimumVoorraad: number | null; bufferVoorraad: number | null }[];
  bestellingen: { id: string; besteldatum: string; leverdatum: string | null; status: string; regels: number; aantal: number }[];
  laatsteTelling: { datum: string; regels: number; totaalGeteld: number } | null;
  totalen: { producten: number; bestellingen: number; openBestellingen: number };
};

const standaardConfig: Config = {
  capaciteitBakken: 0,
  leveringenPerWeek: 0,
  leverDagen: [],
  mlPerBol: 90,
  verkoopprijsPerBol: 2.05,
  vasteHardlopers: 0,
};

const euro = (waarde: number) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", maximumFractionDigits: 2 }).format(waarde);
const dagen = ["Ma", "Di", "Wo", "Do", "Vr", "Za", "Zo"];

function Stat({ label, value, detail, icon: Icon }: { label: string; value: string; detail: string; icon: typeof Package }) {
  return <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><p className="text-sm text-slate-500">{label}</p><Icon size={19} className="text-slate-400" /></div><p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{value}</p><p className="mt-1 text-xs text-slate-500">{detail}</p></div>;
}

export default function BestellingenDashboard({ vestigingen }: { vestigingen: Vestiging[] }) {
  const [vestigingId, setVestigingId] = useState(vestigingen[0]?.id ?? "");
  const [tab, setTab] = useState("overzicht");
  const [data, setData] = useState<Overview | null>(null);
  const [config, setConfig] = useState<Config>(standaardConfig);
  const [laden, setLaden] = useState(true);
  const [opslaan, setOpslaan] = useState(false);
  const [melding, setMelding] = useState("");
  const [fout, setFout] = useState("");
  const [minimums, setMinimums] = useState<Record<string, string>>({});
  const [minimumOpslaan, setMinimumOpslaan] = useState(false);
  const geselecteerdeVestiging = vestigingen.find((vestiging) => vestiging.id === vestigingId);

  const laadData = useCallback(async () => {
    if (!vestigingId) return;
    setLaden(true); setFout("");
    try {
      const response = await fetch(`/api/bestellingen/overzicht?vestigingId=${encodeURIComponent(vestigingId)}`, { cache: "no-store" });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Gegevens konden niet worden geladen.");
      setData(json);
      setConfig(json.config ?? standaardConfig);
      setMinimums(Object.fromEntries((json.producten ?? []).map((p: Overview["producten"][number]) => [p.id, p.minimumVoorraad === null ? "" : String(p.minimumVoorraad)])));
    } catch (error) {
      setFout(error instanceof Error ? error.message : "Er ging iets mis.");
    } finally { setLaden(false); }
  }, [vestigingId]);

  useEffect(() => { void laadData(); }, [laadData]);

  async function bewaarInstellingen() {
    setOpslaan(true); setMelding(""); setFout("");
    try {
      const response = await fetch("/api/bestellingen/instellingen", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vestigingId, config }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Instellingen konden niet worden opgeslagen.");
      setConfig(json.config); setMelding("Instellingen opgeslagen.");
    } catch (error) { setFout(error instanceof Error ? error.message : "Opslaan mislukt."); }
    finally { setOpslaan(false); }
  }

  async function bewaarMinimumvoorraden() {
    if (!data) return;
    setMinimumOpslaan(true); setMelding(""); setFout("");
    try {
      const regels = data.producten.map((product) => {
        const raw = minimums[product.id] ?? "";
        return { productId: product.id, minimumVoorraad: raw.trim() === "" ? null : Number(raw) };
      });
      const response = await fetch("/api/bestellingen/minimumvoorraad", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vestigingId, regels }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Minimumvoorraden konden niet worden opgeslagen.");
      setMelding("Minimumvoorraden opgeslagen voor " + data.vestiging.naam + ".");
      await laadData();
    } catch (error) { setFout(error instanceof Error ? error.message : "Opslaan mislukt."); }
    finally { setMinimumOpslaan(false); }
  }
  const weken = useMemo(() => {
    if (!data) return [];
    const map = new Map<string, { week: string; bestellingen: number; aantal: number }>();
    for (const bestelling of data.bestellingen) {
      const datum = new Date(bestelling.besteldatum);
      const d = new Date(Date.UTC(datum.getFullYear(), datum.getMonth(), datum.getDate()));
      const dag = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - dag);
      const jaarStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
      const weekNr = Math.ceil((((d.getTime() - jaarStart.getTime()) / 86400000) + 1) / 7);
      const sleutel = `${d.getUTCFullYear()}-W${String(weekNr).padStart(2, "0")}`;
      const item = map.get(sleutel) ?? { week: sleutel, bestellingen: 0, aantal: 0 };
      item.bestellingen += 1; item.aantal += bestelling.aantal; map.set(sleutel, item);
    }
    return [...map.values()].sort((a,b) => b.week.localeCompare(a.week));
  }, [data]);

  const tabs = [
    { id: "overzicht", label: "Overzicht", icon: BarChart3 },
    { id: "bestellingen", label: "Bestelgeschiedenis", icon: ClipboardList },
    { id: "voorraad", label: "Voorraad & tellen", icon: Boxes },
    { id: "rendement", label: "Omzet & rendement", icon: BarChart3 },
    { id: "instellingen", label: "Instellingen", icon: Settings2 },
  ];

  return <div className="space-y-6">
    <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 md:flex-row md:items-end md:justify-between">
      <div><p className="text-sm font-medium text-slate-500">Voorraadbeheer</p><h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">Bestellingen{geselecteerdeVestiging ? ` · ${geselecteerdeVestiging.naam}` : ""}</h1><p className="mt-2 text-sm text-slate-500">Bestellen, voorraad, leveringen en rendement voor de geselecteerde vestiging.</p></div>
      <label className="min-w-56 text-sm font-medium text-slate-700">Vestiging<select value={vestigingId} onChange={(e) => { setData(null); setVestigingId(e.target.value); }} className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"><option value="">Selecteer vestiging</option>{vestigingen.map(v => <option key={v.id} value={v.id}>{v.naam} ({v.code})</option>)}</select></label>
    </div>

    <div className="flex gap-2 overflow-x-auto border-b border-slate-200 pb-2">{tabs.map(item => <button key={item.id} onClick={() => setTab(item.id)} className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition ${tab === item.id ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}><item.icon size={16}/>{item.label}</button>)}</div>

    {fout && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{fout}</div>}
    {melding && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{melding}</div>}
    {laden ? <div className="rounded-2xl border bg-white p-10 text-center text-sm text-slate-500">Gegevens laden…</div> : data && <>
      {tab === "overzicht" && <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Actieve producten" value={String(data.totalen.producten)} detail="Gekoppeld aan deze vestiging" icon={Package}/>
          <Stat label="Bestellingen" value={String(data.totalen.bestellingen)} detail="Totaal geregistreerd" icon={ShoppingCart}/>
          <Stat label="Open bestellingen" value={String(data.totalen.openBestellingen)} detail="Nog niet volledig geleverd" icon={Truck}/>
          <Stat label="Opslagcapaciteit" value={config.capaciteitBakken > 0 ? `${config.capaciteitBakken} bakken` : "Niet ingesteld"} detail={`${config.leveringenPerWeek} leveringen per week ingesteld`} icon={Boxes}/>
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <section className="rounded-2xl border bg-white p-5"><h2 className="font-semibold text-slate-900">Bestelritme</h2><p className="mt-1 text-sm text-slate-500">Ingestelde leverdagen voor {data.vestiging.naam}</p><div className="mt-4 flex flex-wrap gap-2">{config.leverDagen.map(d => <span key={d} className="rounded-lg bg-slate-100 px-3 py-2 text-sm font-medium">{dagen[d-1] ?? d}</span>)}{!config.leverDagen.length && <span className="text-sm text-slate-400">Nog geen leverdagen ingesteld</span>}</div><p className="mt-4 text-xs text-slate-500">Besteladvies wordt gebaseerd op de voorraad die nodig is tot de eerstvolgende levering.</p></section>
          <section className="rounded-2xl border bg-white p-5"><h2 className="font-semibold text-slate-900">Laatste voorraadtelling</h2>{data.laatsteTelling ? <><p className="mt-2 text-2xl font-semibold">{new Date(data.laatsteTelling.datum).toLocaleDateString("nl-NL")}</p><p className="mt-1 text-sm text-slate-500">{data.laatsteTelling.regels} productregels · {data.laatsteTelling.totaalGeteld} getelde eenheden</p></> : <p className="mt-3 text-sm text-slate-500">Er is nog geen telling gesynchroniseerd vanuit de Clevers tel-app.</p>}</section>
        </div>
        <section className="rounded-2xl border bg-white p-5"><h2 className="font-semibold text-slate-900">Recente bestelactiviteit</h2><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[600px] text-left text-sm"><thead className="text-xs uppercase text-slate-500"><tr><th className="pb-3">Besteldatum</th><th className="pb-3">Leverdatum</th><th className="pb-3">Status</th><th className="pb-3 text-right">Regels</th><th className="pb-3 text-right">Aantal</th></tr></thead><tbody>{data.bestellingen.slice(0,6).map(b => <tr key={b.id} className="border-t border-slate-100"><td className="py-3">{new Date(b.besteldatum).toLocaleDateString("nl-NL")}</td><td className="py-3">{b.leverdatum ? new Date(b.leverdatum).toLocaleDateString("nl-NL") : "—"}</td><td className="py-3">{b.status}</td><td className="py-3 text-right">{b.regels}</td><td className="py-3 text-right">{b.aantal}</td></tr>)}{!data.bestellingen.length && <tr><td colSpan={5} className="py-6 text-center text-slate-400">Nog geen bestellingen geregistreerd.</td></tr>}</tbody></table></div></section>
      </>}

      {tab === "bestellingen" && <div className="space-y-5"><section className="rounded-2xl border bg-white p-5"><div className="flex items-center gap-2"><CalendarDays size={18}/><h2 className="font-semibold">Bestelgeschiedenis per week</h2></div><p className="mt-1 text-sm text-slate-500">Historische bestellingen blijven per vestiging bewaard. De weektotalen worden hier gegroepeerd op besteldatum.</p><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[500px] text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th className="pb-3">ISO-week</th><th className="pb-3 text-right">Bestellingen</th><th className="pb-3 text-right">Bestelde eenheden</th></tr></thead><tbody>{weken.map(w => <tr key={w.week} className="border-t"><td className="py-3 font-medium">{w.week}</td><td className="py-3 text-right">{w.bestellingen}</td><td className="py-3 text-right">{w.aantal.toLocaleString("nl-NL")}</td></tr>)}{!weken.length && <tr><td colSpan={3} className="py-6 text-center text-slate-400">Historische weektotalen verschijnen zodra bestellingen zijn ingevoerd of geïmporteerd.</td></tr>}</tbody></table></div></section><p className="text-xs text-slate-500">De import van de bestelhistorie 2026 en het detailniveau per smaak worden in een volgende stap toegevoegd; deze pagina overschrijft of wijzigt geen historische bestellingen.</p></div>}

      {tab === "voorraad" && <section className="rounded-2xl border bg-white p-5"><h2 className="font-semibold">Producten en voorraadinstellingen</h2><p className="mt-1 text-sm text-slate-500">De actuele voorraad komt uit de laatste afgeronde telling. De bestaande koppeling met de Clevers tel-app blijft de telling per vestiging synchroniseren.</p><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[650px] text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th className="pb-3">Product</th><th className="pb-3">Type</th><th className="pb-3">Eenheid</th><th className="pb-3 text-right">Actueel geteld</th><th className="pb-3 text-right">Minimumvoorraad (bakken)</th></tr></thead><tbody>{data.producten.map(p => <tr key={p.id} className="border-t"><td className="py-3 font-medium">{p.naam}</td><td className="py-3">{p.type}</td><td className="py-3">{p.voorraadEenheid ?? p.bestelEenheid ?? "—"}</td><td className="py-3 text-right">{p.actueleVoorraad ?? "Nog niet geteld"}</td><td className="py-2 text-right"><input aria-label={`Minimumvoorraad ${p.naam}`} type="number" min="0" max="500" step="1" value={minimums[p.id] ?? ""} onChange={(e) => setMinimums((current) => ({ ...current, [p.id]: e.target.value }))} placeholder="Niet ingesteld" className="w-28 rounded-lg border border-slate-300 px-2 py-2 text-right"/></td></tr>)}{!data.producten.length && <tr><td colSpan={6} className="py-6 text-center text-slate-400">Er zijn nog geen producten aan deze vestiging gekoppeld.</td></tr>}</tbody></table></div><div className="mt-4 flex justify-end"><button disabled={minimumOpslaan} onClick={() => void bewaarMinimumvoorraden()} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{minimumOpslaan ? "Opslaan…" : "Minimumvoorraden opslaan"}</button></div><p className="mt-2 text-xs text-slate-500">Leeg laten betekent: geen minimum ingesteld. De minima gelden uitsluitend voor deze vestiging en worden ook door de telapp gebruikt.</p></section>}

      {tab === "rendement" && <div className="grid gap-5 xl:grid-cols-2"><section className="rounded-2xl border bg-white p-5"><h2 className="font-semibold">Inkoop versus verkoop</h2><p className="mt-2 text-sm text-slate-500">Deze analyse wordt actief zodra de kassaomzet of verkoopaantallen per vestiging worden gekoppeld. Bestellingen en voorraadtellingen zijn al per vestiging beschikbaar.</p><div className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">Nog geen kassagegevens beschikbaar. Er worden daarom geen omzet- of verspillingcijfers geschat.</div></section><section className="rounded-2xl border bg-white p-5"><h2 className="font-semibold">Rekeninstellingen schepijs</h2><p className="mt-1 text-sm text-slate-500">Deze waarden worden gebruikt zodra verkoopgegevens zijn gekoppeld.</p><div className="mt-4 grid grid-cols-2 gap-3"><label className="text-sm text-slate-600">Ml per bol<input type="number" min="1" value={config.mlPerBol} onChange={e => setConfig({...config, mlPerBol: Number(e.target.value)})} className="mt-1 w-full rounded-lg border px-3 py-2"/></label><label className="text-sm text-slate-600">Prijs per bol (€)<input type="number" min="0" step="0.01" value={config.verkoopprijsPerBol} onChange={e => setConfig({...config, verkoopprijsPerBol: Number(e.target.value)})} className="mt-1 w-full rounded-lg border px-3 py-2"/></label></div><p className="mt-3 text-xs text-slate-500">Huidige uitgangspunten: 90 ml en € 2,05 per bol. Pas deze waarden per vestiging aan als dat nodig is.</p></section></div>}

      {tab === "instellingen" && <div className="grid gap-5 xl:grid-cols-2">
        <section className="rounded-2xl border bg-white p-5"><h2 className="font-semibold">Opslag en leveringen</h2><p className="mt-1 text-sm text-slate-500">Instellingen gelden uitsluitend voor {data.vestiging.naam}.</p><div className="mt-4 grid grid-cols-2 gap-3"><label className="text-sm text-slate-600">Maximale capaciteit (bakken)<input type="number" min="1" max="500" value={config.capaciteitBakken} onChange={e => setConfig({...config, capaciteitBakken: Number(e.target.value)})} className="mt-1 w-full rounded-lg border px-3 py-2"/></label><div className="text-sm text-slate-600">Leveringen per week<div className="mt-1 rounded-lg border bg-slate-50 px-3 py-2 font-semibold text-slate-800">{config.leveringenPerWeek || "Nog niet ingesteld"}</div></div></div><p className="mt-4 text-sm font-medium text-slate-700">Vaste leverdagen</p><div className="mt-2 flex flex-wrap gap-2">{dagen.map((dag,i) => <label key={dag} className={`cursor-pointer rounded-lg border px-3 py-2 text-sm ${config.leverDagen.includes(i+1) ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-600"}`}><input type="checkbox" className="sr-only" checked={config.leverDagen.includes(i+1)} onChange={e => { const nieuweDagen = e.target.checked ? [...config.leverDagen,i+1].sort() : config.leverDagen.filter(d=>d!==i+1); setConfig({...config, leverDagen: nieuweDagen, leveringenPerWeek: nieuweDagen.length}); }}/>{dag}</label>)}</div></section>
        <section className="rounded-2xl border bg-white p-5"><h2 className="font-semibold">Voorraadstrategie</h2><div className="mt-4 space-y-3"><label className="block text-sm text-slate-600">Vaste hardlopers (aantal smaken)<input type="number" min="0" max="70" value={config.vasteHardlopers} onChange={e => setConfig({...config, vasteHardlopers: Number(e.target.value)})} className="mt-1 w-full rounded-lg border px-3 py-2"/></label><p className="text-xs text-slate-500">Minimumvoorraden worden afzonderlijk per smaak ingesteld op het tabblad Voorraad & tellen.</p></div></section>
        <div className="xl:col-span-2 flex justify-end"><button disabled={opslaan} onClick={() => void bewaarInstellingen()} className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">{opslaan ? "Opslaan…" : "Instellingen opslaan"}</button></div>
      </div>}
    </>}
  </div>;
}
