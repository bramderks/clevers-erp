"use client";
import { useState } from "react";
type Vestiging = { id: string; naam: string };
type Preview = { vestiging: string; regels: { medewerker: string; uurloon: number; aantalDiensten: number; totaalUren: number; loonkosten: number }[]; nietGevonden: string[]; totaalDiensten: number; totaalLoonkosten: number };
const euro = (n: number) => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(n);
export default function HistorischUurloonImportClient({ vestigingen }: { vestigingen: Vestiging[] }) {
 const [vestigingId,setVestigingId]=useState(vestigingen[0]?.id ?? ""); const [bestand,setBestand]=useState<File|null>(null);
 const [preview,setPreview]=useState<Preview|null>(null); const [fout,setFout]=useState(""); const [busy,setBusy]=useState(false); const [result,setResult]=useState<{bijgewerkt:number;totaalLoonkosten:number}|null>(null);
 async function submit(mode:"preview"|"import") { if(!bestand||!vestigingId)return; setBusy(true);setFout("");setResult(null);try{
 const form=new FormData();form.set("bestand",bestand);form.set("vestigingId",vestigingId);form.set("mode",mode);
 const res=await fetch("/api/historische-diensten/import-uurlonen",{method:"POST",body:form});const data=await res.json();if(!res.ok)throw new Error(data.error??"Import mislukt.");
 if(mode==="preview")setPreview(data);else{setResult(data);setPreview(null);}
 }catch(e){setFout(e instanceof Error?e.message:"Import mislukt.");}finally{setBusy(false);} }
 return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
 <div><h2 className="text-lg font-semibold text-slate-900">Aanvullende import: historische uurlonen</h2>
 <p className="mt-1 text-sm text-slate-600">Upload een CSV met twee kolommen: <strong>Medewerker</strong> en <strong>Uurloon</strong>. ERP zoekt op naam in het historische dienstenregister en vult uitsluitend diensten in waar het uurloon nog ontbreekt. Medewerkers worden niet aangemaakt en bestaande uurlonen worden niet overschreven.</p></div>
 <div className="grid gap-3 md:grid-cols-2"><label className="text-sm font-medium">Vestiging<select className="mt-1 block w-full rounded-lg border p-2" value={vestigingId} onChange={e=>{setVestigingId(e.target.value);setPreview(null);}}>{vestigingen.map(v=><option key={v.id} value={v.id}>{v.naam}</option>)}</select></label>
 <label className="text-sm font-medium">CSV met medewerkers en uurlonen<input className="mt-1 block w-full rounded-lg border p-2" type="file" accept=".csv,text/csv" onChange={e=>{setBestand(e.target.files?.[0]??null);setPreview(null);}} /></label></div>
 <button disabled={!bestand||!vestigingId||busy} onClick={()=>void submit("preview")} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{busy?"Bezig…":"Controleer loonimport"}</button>
 {fout&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{fout}</p>}
 {result&&<p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{result.bijgewerkt} historische diensten bijgewerkt. Totale toegevoegde loonkosten: {euro(result.totaalLoonkosten)}.</p>}
 {preview&&<div className="space-y-3"><h3 className="font-semibold">Controle: {preview.vestiging}</h3><div className="overflow-x-auto"><table className="min-w-full text-sm"><thead><tr className="border-b text-left"><th className="p-2">Medewerker</th><th className="p-2">Uurloon</th><th className="p-2">Diensten zonder loon</th><th className="p-2">Uren</th><th className="p-2">Loonkosten</th></tr></thead><tbody>{preview.regels.map(r=><tr key={r.medewerker} className="border-b"><td className="p-2">{r.medewerker}</td><td className="p-2">{euro(r.uurloon)}</td><td className="p-2">{r.aantalDiensten}</td><td className="p-2">{r.totaalUren.toLocaleString("nl-NL")}</td><td className="p-2">{euro(r.loonkosten)}</td></tr>)}</tbody></table></div>
 {preview.nietGevonden.length>0&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Geen diensten zonder uurloon gevonden voor: {preview.nietGevonden.join(", ")}</p>}
 <p className="text-sm font-semibold">Totaal: {preview.totaalDiensten} diensten · {euro(preview.totaalLoonkosten)}</p>
 <button disabled={busy||preview.totaalDiensten===0||preview.nietGevonden.length>0} onClick={()=>void submit("import")} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{busy?"Bezig…":"Verwerk historische uurlonen"}</button></div>}
 </section>;
}
