"use client";

import { useState } from "react";

type Vestiging = { id: string; naam: string };
type ImportRegel = {
  medewerkerNaam: string; datum: string; begintijd: string; eindtijd: string;
  pauzeMinuten: number; gewerkteUren: number; bronUren: number | null;
  verschilUren: number | null; kostenBronAfwijking: number | null; uurloon: number | null; loonkosten: number | null;
  isEigenaar: boolean; bronTab: string; medewerkerId: string | null;
};
type Preview = {
  vestiging: string; periode: string; aantalDiensten: number; aantalNieuw: number;
  aantalDubbel: number; totaalUren: number; totaalLoonkosten: number;
  aantalUrenVerschillen: number; aantalKostenVerschillen: number; regels: ImportRegel[]; ontbrekendeUurlonen: string[];
};

const standaardHistorischeUurlonen: Record<string, string> = {
  "Amy Hijdra": "18.63", "Bente Evers": "7.51", "Joris Lammerinks": "11.80",
  "Lana Mallo": "22.01", "Lisa Bergs": "22.01", "Lisa Joosten": "22.01",
  "Maud Disveld": "14.12", "Mauro Markovic": "7.51", "Moira Rodriquez": "14.40",
  "Roeland Romijn": "9.65", "Rosa Kregting": "7.51", "Stijn van Dahm": "22.44",
  "Taylor Weijers": "9.65",
};
const euro = (waarde: number | null) => waarde == null ? "—" : new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(waarde);
const getError = (waarde: unknown) => waarde && typeof waarde === "object" && "error" in waarde ? String(waarde.error) : "Er is iets misgegaan.";

export default function HistorischeImportClient({ vestigingen }: { vestigingen: Vestiging[] }) {
  const [vestigingId, setVestigingId] = useState(vestigingen[0]?.id ?? "");
  const [bestand, setBestand] = useState<File | null>(null);
  const [historischeUurlonen, setHistorischeUurlonen] = useState<Record<string, string>>(standaardHistorischeUurlonen);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [fout, setFout] = useState("");
  const [laden, setLaden] = useState(false);
  const [bevestigVerschillen, setBevestigVerschillen] = useState(false);
  const [resultaat, setResultaat] = useState<{ nieuw: number; totaal: number; uren: number; loonkosten: number } | null>(null);

  async function verzend(mode: "preview" | "import") {
    if (!bestand || !vestigingId) return;
    setLaden(true); setFout(""); setResultaat(null);
    try {
      const form = new FormData();
      form.set("bestand", bestand);
      form.set("vestigingId", vestigingId);
      form.set("mode", mode);
      form.set("bevestigVerschillen", String(bevestigVerschillen));
      form.set("historischeUurlonen", JSON.stringify(historischeUurlonen));
      const response = await fetch("/api/historische-diensten/import", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(getError(data));
      if (mode === "preview") setPreview(data as Preview);
      else { setResultaat(data); setPreview(null); }
    } catch (error) {
      setFout(error instanceof Error ? error.message : "Import mislukt.");
    } finally { setLaden(false); }
  }

  const ontbrekendeMedewerkers = Array.from(new Map((preview?.regels ?? []).filter((regel) => !regel.medewerkerId && !regel.isEigenaar && regel.uurloon == null).map((regel) => [regel.medewerkerNaam, regel.medewerkerNaam])).values());
  const alleHistorischeUurlonenIngevuld = ontbrekendeMedewerkers.every((naam) => historischeUurlonen[naam]?.trim() !== "" && Number.isFinite(Number(historischeUurlonen[naam])) && Number(historischeUurlonen[naam]) >= 0);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">1. CSV-bestand en vestiging</h2>
        <p className="mt-2 text-sm text-slate-600">Importeert de historische diensten uit week 9 t/m 49 van 2026. De goedgekeurde bronuren en historische uurlonen worden vastgelegd; bestaande diensten worden niet dubbel geïmporteerd.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Vestiging
            <select value={vestigingId} onChange={(event) => { setVestigingId(event.target.value); setPreview(null); }} className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5">
              {vestigingen.map((vestiging) => <option key={vestiging.id} value={vestiging.id}>{vestiging.naam}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Historisch rooster (.csv)
            <input type="file" accept=".csv,text/csv" onChange={(event) => { setBestand(event.target.files?.[0] ?? null); setPreview(null); setBevestigVerschillen(false); }} className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" disabled={!bestand || !vestigingId || laden} onClick={() => void verzend("preview")} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">
            {laden ? "Bezig…" : "Controleer CSV-import"}
          </button>
          <span className="text-xs text-slate-500">Eerst controleren; er worden nog geen gegevens opgeslagen.</span>
        </div>
      </section>

      {fout && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{fout}</div>}
      {resultaat && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900">
        <strong>Historische CSV-import opgeslagen.</strong>
        <p className="mt-1">{resultaat.nieuw} nieuwe diensten toegevoegd; {resultaat.totaal} diensten in deze importbatch.</p>
        <p>{resultaat.uren.toLocaleString("nl-NL")} uur · {euro(resultaat.loonkosten)} loonkosten.</p>
      </div>}

      {preview && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">2. Controle vóór opslaan</h2>
          <p className="mt-1 text-sm text-slate-600">{preview.periode} · {preview.vestiging}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Diensten</p><p className="mt-1 text-xl font-bold">{preview.aantalDiensten}</p></div>
          <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Nieuwe diensten</p><p className="mt-1 text-xl font-bold">{preview.aantalNieuw}</p></div>
          <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Gewerkte uren volgens ERP</p><p className="mt-1 text-xl font-bold">{preview.totaalUren.toLocaleString("nl-NL")}</p></div>
          <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Historische loonkosten</p><p className="mt-1 text-xl font-bold">{euro(preview.totaalLoonkosten)}</p></div>
        </div>
        {ontbrekendeMedewerkers.length > 0 && <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
          <div>
            <h3 className="font-semibold text-slate-900">Historische uurlonen voor medewerkers zonder ERP-profiel</h3>
            <p className="mt-1 text-sm text-slate-600">Deze personen worden alleen als naam in het historische dienstenregister opgeslagen. Er wordt géén medewerkerprofiel aangemaakt en er komt niets in de actuele planning. De ingevulde bedragen worden als uurloonmomentopname op hun historische diensten bewaard.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ontbrekendeMedewerkers.map((naam) => <label key={naam} className="block text-sm font-medium text-slate-700">
              {naam}
              <div className="mt-1 flex items-center gap-2">
                <span className="text-slate-500">€</span>
                <input type="number" min="0" max="1000" step="0.01" value={historischeUurlonen[naam] ?? ""} onChange={(event) => setHistorischeUurlonen((huidig) => ({ ...huidig, [naam]: event.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2" placeholder="Uurloon" />
                <span className="whitespace-nowrap text-xs text-slate-500">per uur</span>
              </div>
            </label>)}
          </div>
          <button type="button" disabled={laden || !alleHistorischeUurlonenIngevuld} onClick={() => void verzend("preview")} className="rounded-xl border border-indigo-300 bg-white px-4 py-2 text-sm font-semibold text-indigo-800 disabled:cursor-not-allowed disabled:opacity-40">Herbereken historische loonkosten</button>
        </div>}
        <div className={preview.aantalUrenVerschillen > 0 ? "rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" : "rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"}>
          {preview.aantalUrenVerschillen} verschil(len) tussen CSV-uren en de ERP-pauzeberekening. {preview.aantalDubbel} dienst(en) bestaan al en worden niet opnieuw toegevoegd. Loonkosten worden berekend met het uurloon uit ERP voor gekoppelde medewerkers en met het opgegeven historische uurloon voor namen zonder ERP-profiel; eigenaar-uren blijven € 0.
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead><tr className="border-b text-xs uppercase text-slate-500"><th className="px-3 py-2">Medewerker</th><th className="px-3 py-2">Datum</th><th className="px-3 py-2">Tijd</th><th className="px-3 py-2">Pauze</th><th className="px-3 py-2">ERP-uren</th><th className="px-3 py-2">CSV-uren</th><th className="px-3 py-2">Uurloon</th><th className="px-3 py-2">Kosten</th></tr></thead>
            <tbody>{preview.regels.map((regel, index) => <tr key={regel.bronTab + regel.medewerkerNaam + regel.datum + regel.begintijd + index} className="border-b last:border-0">
              <td className="whitespace-nowrap px-3 py-2 font-medium">{regel.medewerkerNaam}{regel.isEigenaar ? " (eigenaar)" : ""}{!regel.medewerkerId && !regel.isEigenaar ? <span className="ml-1 text-xs text-slate-400">historische naam / geen match</span> : null}</td>
              <td className="whitespace-nowrap px-3 py-2">{new Intl.DateTimeFormat("nl-NL").format(new Date(regel.datum + "T12:00:00Z"))}</td>
              <td className="whitespace-nowrap px-3 py-2">{regel.begintijd}–{regel.eindtijd}</td>
              <td className="px-3 py-2">{regel.pauzeMinuten} min</td>
              <td className="px-3 py-2 font-semibold">{regel.gewerkteUren.toLocaleString("nl-NL")}</td>
              <td className={"px-3 py-2 " + (regel.verschilUren && Math.abs(regel.verschilUren) > 0.001 ? "font-semibold text-amber-700" : "")}>{regel.bronUren?.toLocaleString("nl-NL") ?? "—"}</td>
              <td className="whitespace-nowrap px-3 py-2">{euro(regel.uurloon)}</td>
              <td className="whitespace-nowrap px-3 py-2">{euro(regel.loonkosten)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {preview.aantalUrenVerschillen > 0 && <label className="flex items-start gap-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
          <input type="checkbox" checked={bevestigVerschillen} onChange={(event) => setBevestigVerschillen(event.target.checked)} className="mt-0.5 h-4 w-4" />
          Ik heb de verschillen tussen CSV-uren en de ERP-pauzeberekening gecontroleerd. De ERP-pauzeregels zijn leidend.
        </label>}
        <button type="button" disabled={laden || preview.aantalNieuw === 0 || !alleHistorischeUurlonenIngevuld || preview.ontbrekendeUurlonen.length > 0 || (preview.aantalUrenVerschillen > 0 && !bevestigVerschillen)} onClick={() => void verzend("import")} className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">
          {laden ? "Importeren…" : "Bevestig en importeer week 9 t/m 34"}
        </button>
      </section>}
    </div>
  );
}
