"use client";

import { useState } from "react";

type Props = {
  vestigingId: string;
  jaar: number;
  startDatum: string | null;
  eindDatum: string | null;
};

function datumVoorInput(waarde: string | null) {
  if (!waarde) return "";
  const datum = new Date(waarde);
  return Number.isNaN(datum.getTime()) ? "" : datum.toISOString().slice(0, 10);
}

export default function VestigingSeizoenForm({ vestigingId, jaar, startDatum, eindDatum }: Props) {
  const [start, setStart] = useState(datumVoorInput(startDatum));
  const [einde, setEinde] = useState(datumVoorInput(eindDatum));
  const [laden, setLaden] = useState(false);
  const [fout, setFout] = useState<string | null>(null);
  const [succes, setSucces] = useState(false);

  async function opslaan() {
    setFout(null);
    setSucces(false);
    if (!start || !einde) {
      setFout("Vul zowel de start- als einddatum in.");
      return;
    }
    if (start > einde || Number(start.slice(0, 4)) !== jaar) {
      setFout("De startdatum moet in het gekozen seizoenjaar vallen en vóór de einddatum liggen.");
      return;
    }
    try {
      setLaden(true);
      const response = await fetch(`/api/vestigingen/${encodeURIComponent(vestigingId)}/seizoenen`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jaar, startDatum: start, eindDatum: einde }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error ?? "Het seizoen kon niet worden opgeslagen.");
      setSucces(true);
    } catch (error) {
      setFout(error instanceof Error ? error.message : "Het seizoen kon niet worden opgeslagen.");
    } finally {
      setLaden(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-gray-200 p-3">
      <p className="text-sm font-semibold text-gray-800">Seizoen {jaar}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-xs font-medium text-gray-700">
          Start
          <input type="date" value={start} onChange={(event) => { setStart(event.target.value); setSucces(false); setFout(null); }} disabled={laden} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm" />
        </label>
        <label className="block text-xs font-medium text-gray-700">
          Einde
          <input type="date" value={einde} onChange={(event) => { setEinde(event.target.value); setSucces(false); setFout(null); }} disabled={laden} className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm" />
        </label>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={opslaan} disabled={laden} className="rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-50">
          {laden ? "Opslaan..." : "Seizoen opslaan"}
        </button>
        {succes && <span className="text-xs text-green-600">Opgeslagen</span>}
      </div>
      {fout && <p className="text-xs text-red-600">{fout}</p>}
    </div>
  );
}
