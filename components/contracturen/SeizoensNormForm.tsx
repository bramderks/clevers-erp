"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type Props = { medewerkerId: string; medewerkerNaam: string; jaar: number; doelUren: number | null };

export default function SeizoensNormForm({ medewerkerId, medewerkerNaam, jaar, doelUren }: Props) {
  const router = useRouter();
  const [uren, setUren] = useState(doelUren === null ? "" : String(doelUren));
  const [bezig, setBezig] = useState(false);
  const [melding, setMelding] = useState("");
  const [fout, setFout] = useState(false);
  async function opslaan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBezig(true); setMelding(""); setFout(false);
    try {
      const response = await fetch("/api/contracturen/seizoensnorm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ medewerkerId, jaar, doelUren: uren }) });
      const resultaat = await response.json();
      if (!response.ok) throw new Error(resultaat.error ?? "Opslaan is mislukt.");
      setMelding("Seizoensdoel opgeslagen"); router.refresh();
    } catch (error) { setFout(true); setMelding(error instanceof Error ? error.message : "Opslaan is mislukt."); }
    finally { setBezig(false); }
  }
  return <form onSubmit={opslaan} className="mt-2 min-w-[190px] space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
    <label className="block text-xs text-slate-600">Doel seizoen {jaar} (uur)
      <input aria-label={`Seizoensdoel voor ${medewerkerNaam} ${jaar}`} type="number" min="0" max="10000" step="0.01" required value={uren} onChange={(event) => setUren(event.target.value)} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900" />
    </label>
    <button disabled={bezig} type="submit" className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60">{bezig ? "Opslaan…" : "Doel opslaan"}</button>
    {melding && <p role="status" className={`text-xs ${fout ? "text-red-700" : "text-emerald-700"}`}>{melding}</p>}
  </form>;
}
