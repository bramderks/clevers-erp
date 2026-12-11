export function bepaalContractPeriode(datumInDienst: Date | null, fallbackStart: Date, peildatum: Date): { start: Date; einde: Date } {
  const dag = (waarde: Date) => new Date(Date.UTC(waarde.getUTCFullYear(), waarde.getUTCMonth(), waarde.getUTCDate()));
  const jubileum = (jaar: number, maand: number, dagnummer: number) => {
    const datum = new Date(Date.UTC(jaar, maand, dagnummer));
    // Een contract dat op 29 februari begon, valt in niet-schrikkeljaren terug op 28 februari.
    if (datum.getUTCMonth() !== maand) return new Date(Date.UTC(jaar, maand + 1, 0));
    return datum;
  };
  const peil = dag(peildatum);
  const anker = dag(datumInDienst ?? fallbackStart);
  let start: Date;
  if (datumInDienst !== null && anker > peil) {
    start = anker;
  } else {
    start = jubileum(peil.getUTCFullYear(), anker.getUTCMonth(), anker.getUTCDate());
    if (start > peil) start = jubileum(peil.getUTCFullYear() - 1, anker.getUTCMonth(), anker.getUTCDate());
  }
  const volgende = jubileum(start.getUTCFullYear() + 1, start.getUTCMonth(), start.getUTCDate());
  const einde = new Date(volgende);
  einde.setUTCDate(einde.getUTCDate() - 1);
  return { start, einde };
}

export type ContractUrenBalansInput = {
  contractUren: number | null;
  jaarUrenNorm: number | null;
  verlofUrenStart: number | null;
  gewerkteUren: number;
  liveIngepland: number;
  resterendeOpeningsweken: number;
  startSaldoUren?: number | null;
  gewerkteUrenSindsStartSaldo?: number;
};

/** Werkelijke geregistreerde uren worden nooit afgekapt op de contractnorm. */
export function begrensRapportageUren(gewerkteUren: number, _contractUren: number | null): number {
  if (!Number.isFinite(gewerkteUren) || gewerkteUren <= 0) return 0;
  return afrondenUren(gewerkteUren);
}

export function berekenContractUren(input: ContractUrenBalansInput) {
  const contractUren = input.contractUren !== null && Number.isFinite(input.contractUren) ? Math.max(0, input.contractUren) : null;
  const jaarNorm = input.jaarUrenNorm !== null && Number.isFinite(input.jaarUrenNorm)
    ? Math.max(0, input.jaarUrenNorm)
    : (contractUren ?? 0) * 52;
  const verlofUrenStart = input.verlofUrenStart !== null && Number.isFinite(input.verlofUrenStart)
    ? Math.max(0, input.verlofUrenStart)
    : 0;
  const startSaldoUren = input.startSaldoUren !== null && input.startSaldoUren !== undefined && Number.isFinite(input.startSaldoUren)
    ? Math.max(0, input.startSaldoUren)
    : null;
  const teWerkenNorm = startSaldoUren ?? Math.max(0, jaarNorm - verlofUrenStart);
  const gewerkteUren = Math.max(0, Number.isFinite(input.gewerkteUren) ? input.gewerkteUren : 0);
  const gewerkteUrenSindsStartSaldo = Math.max(0, Number.isFinite(input.gewerkteUrenSindsStartSaldo) ? input.gewerkteUrenSindsStartSaldo! : gewerkteUren);
  const liveIngepland = Math.max(0, Number.isFinite(input.liveIngepland) ? input.liveIngepland : 0);
  const resterendTeWerken = afrondenUren(teWerkenNorm - (startSaldoUren === null ? gewerkteUren : gewerkteUrenSindsStartSaldo));
  const nogNietIngepland = afrondenUren(resterendTeWerken - liveIngepland);
  const weken = Math.max(0, Math.floor(input.resterendeOpeningsweken));
  return {
    contractUren,
    jaarNorm: afrondenUren(jaarNorm),
    verlofUrenStart: afrondenUren(verlofUrenStart),
    teWerkenNorm: afrondenUren(teWerkenNorm),
    startSaldoUren: startSaldoUren === null ? null : afrondenUren(startSaldoUren),
    gewerkteUrenSindsStartSaldo: afrondenUren(gewerkteUrenSindsStartSaldo),
    gewerkteUren: afrondenUren(gewerkteUren),
    liveIngepland: afrondenUren(liveIngepland),
    resterendTeWerken,
    nogNietIngepland,
    resterendeOpeningsweken: weken,
    gemiddeldNogTeWerkenPerWeek: weken > 0 ? afrondenUren(Math.max(0, resterendTeWerken) / weken) : null,
    gemiddeldNogInTePlannenPerWeek: weken > 0 ? afrondenUren(Math.max(0, nogNietIngepland) / weken) : null,
    prognoseOverschot: afrondenUren(Math.max(0, -nogNietIngepland)),
    prognoseTekort: afrondenUren(Math.max(0, nogNietIngepland)),
  };
}

export type ContractRapportageRegel = { medewerkerId: string; uren: number; uurloon: number | null; kosten: number | null; contractType?: string | null; contractUren?: number | null };

/** Houdt vaste contractkosten op contractniveau, maar laat alle werkelijk gewerkte uren volledig meetellen. */
export function begrensRapportageRegels<T extends ContractRapportageRegel>(regels: T[]): T[] {
  const groepen = new Map<string, T[]>();
  for (const regel of regels) {
    if (regel.contractType !== "VAST" || regel.contractUren == null || !Number.isFinite(regel.contractUren)) continue;
    const groep = groepen.get(regel.medewerkerId) ?? [];
    groep.push(regel);
    groepen.set(regel.medewerkerId, groep);
  }
  for (const groep of groepen.values()) {
    const contractUren = Math.max(0, groep[0]?.contractUren ?? 0);
    const urenMetLoon = groep.reduce((som, regel) => som + (regel.uurloon == null ? 0 : Math.max(0, regel.uren)), 0);
    const gewogenLoon = groep.reduce((som, regel) => som + (regel.uurloon == null ? 0 : Math.max(0, regel.uren) * regel.uurloon), 0);
    const uurloon = urenMetLoon > 0 ? gewogenLoon / urenMetLoon : groep.find((regel) => regel.uurloon !== null)?.uurloon ?? null;
    const vasteWeekKosten = uurloon === null ? null : contractUren * uurloon;
    const totaalWerkelijk = groep.reduce((som, regel) => som + Math.max(0, regel.uren), 0);
    groep.forEach((regel, index) => {
      if (vasteWeekKosten === null) regel.kosten = null;
      else if (totaalWerkelijk > 0) regel.kosten = Math.round((vasteWeekKosten * Math.max(0, regel.uren) / totaalWerkelijk + Number.EPSILON) * 100) / 100;
      else regel.kosten = index === 0 ? vasteWeekKosten : 0;
    });
  }
  return regels;
}

export function berekenDienstUren(begintijd: Date | string, eindtijd: Date | string): number {
  const begin = begintijd instanceof Date ? begintijd.getTime() : new Date(begintijd).getTime();
  const einde = eindtijd instanceof Date ? eindtijd.getTime() : new Date(eindtijd).getTime();
  if (!Number.isFinite(begin) || !Number.isFinite(einde) || einde <= begin) return 0;
  return afrondenUren((einde - begin) / 3_600_000);
}

function afrondenUren(uren: number): number {
  return Math.round((uren + Number.EPSILON) * 100) / 100;
}
