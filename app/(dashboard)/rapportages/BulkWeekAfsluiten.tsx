"use client";

import { useMemo, useState } from "react";

type Week = {
  jaar: number;
  weeknummer: number;
  afgesloten: boolean;
  omzet: number | null;
};

type Resultaat = { weeknummer: number; ok: boolean; melding: string };

export default function BulkWeekAfsluiten({
  vestigingId,
  jaar,
  weken,
}: {
  vestigingId: string;
  jaar: number;
  weken: Week[];
}) {
  const openWeken = useMemo(
    () => weken.filter((week) => week.jaar === jaar && !week.afgesloten).sort((a, b) => a.weeknummer - b.weeknummer),
    [weken, jaar],
  );
  const [geselecteerd, setGeselecteerd] = useState<number[]>([]);
  const [urenAkkoord, setUrenAkkoord] = useState(false);
  const [planningDefinitief, setPlanningDefinitief] = useState(false);
  const [weekAfsluiten, setWeekAfsluiten] = useState(false);
  const [bezig, setBezig] = useState(false);
  const [resultaten, setResultaten] = useState<Resultaat[]>([]);
  const [fout, setFout] = useState("");

  const selecteerAlles = () => {
    setGeselecteerd(openWeken.filter((week) => week.omzet != null).map((week) => week.weeknummer));
  };

  const afsluiten = async () => {
    if (!geselecteerd.length || !urenAkkoord || !planningDefinitief || !weekAfsluiten || bezig) return;
    if (!window.confirm(`Je sluit ${geselecteerd.length} geselecteerde weken van ${jaar} af. Weken met blokkades worden overgeslagen. Doorgaan?`)) return;
    setBezig(true);
    setFout("");
    setResultaten([]);
    try {
      const response = await fetch("/api/rapportages/loonkosten/afsluiten/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vestigingId, jaar, weeknummers: geselecteerd, bevestigingen: { urenAkkoord, planningDefinitief, weekAfsluiten } }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Bulkafsluiting mislukt.");
      setResultaten(data.resultaten ?? []);
      setGeselecteerd((huidig) => huidig.filter((weeknummer) => !(data.resultaten ?? []).some((r: Resultaat) => r.weeknummer === weeknummer && r.ok)));
    } catch (error) {
      setFout(error instanceof Error ? error.message : "Bulkafsluiting mislukt.");
    } finally {
      setBezig(false);
    }
  };

  if (openWeken.length === 0) return null;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Jaarafsluiting</p>
          <h2 className="mt-1 text-lg font-bold text-slate-900">Meerdere weken afsluiten · {jaar}</h2>
          <p className="mt-1 text-sm text-slate-600">Selecteer zelf de weken. Reeds afgesloten weken zijn niet selecteerbaar.</p>
        </div>
        <button type="button" onClick={selecteerAlles} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Selecteer weken met opgeslagen omzet</button>
      </div>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {openWeken.map((week) => (
          <label key={week.weeknummer} className={`flex items-center gap-2 rounded-xl border p-3 text-sm ${week.omzet == null ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-200 text-slate-700"}`}>
            <input type="checkbox" checked={geselecteerd.includes(week.weeknummer)} disabled={week.omzet == null || bezig} onChange={(event) => setGeselecteerd((huidig) => event.target.checked ? [...huidig, week.weeknummer].sort((a, b) => a - b) : huidig.filter((n) => n !== week.weeknummer))} />
            <span className="font-semibold">Week {week.weeknummer}</span>
            <span className="ml-auto text-xs">{week.omzet == null ? "Omzet ontbreekt" : "Omzet opgeslagen"}</span>
          </label>
        ))}
      </div>
      <div className="rounded-xl bg-slate-50 p-4 space-y-2">
        <p className="text-sm font-semibold text-slate-800">Controleer de drie verplichte punten voor alle geselecteerde weken</p>
        <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={urenAkkoord} disabled={bezig} onChange={(e) => setUrenAkkoord(e.target.checked)} /> De uren zijn gecontroleerd en akkoord.</label>
        <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={planningDefinitief} disabled={bezig} onChange={(e) => setPlanningDefinitief(e.target.checked)} /> De planning is definitief.</label>
        <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={weekAfsluiten} disabled={bezig} onChange={(e) => setWeekAfsluiten(e.target.checked)} /> Ik bevestig dat de geselecteerde weken afgesloten mogen worden.</label>
      </div>
      {fout && <p role="alert" className="text-sm font-medium text-red-700">{fout}</p>}
      {resultaten.length > 0 && (
        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
          <p className="text-sm font-semibold text-slate-800">Resultaat bulkafsluiting</p>
          {resultaten.map((resultaat) => <p key={resultaat.weeknummer} className={`text-sm ${resultaat.ok ? "text-emerald-700" : "text-amber-800"}`}>Week {resultaat.weeknummer}: {resultaat.melding}</p>)}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">{geselecteerd.length} week/weken geselecteerd. Weken met ontbrekende omzet moeten eerst afzonderlijk worden opgeslagen.</p>
        <button type="button" onClick={afsluiten} disabled={bezig || !geselecteerd.length || !urenAkkoord || !planningDefinitief || !weekAfsluiten} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">{bezig ? "Weken afsluiten..." : `Sluit ${geselecteerd.length} geselecteerde weken af`}</button>
      </div>
    </section>
  );
}
