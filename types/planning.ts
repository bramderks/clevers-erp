export type PlanningStatus =
  | "OPEN"
  | "IN_PLANNING"
  | "GEPUBLICEERD"
  | "AFGESLOTEN";

export type BeschikbaarheidStatus =
  | "BESCHIKBAAR"
  | "NIET_BESCHIKBAAR"
  | "VOORKEUR";

export type DienstBezettingStatus =
  | "OPEN"
  | "GEPLAND"
  | "BEVESTIGD"
  | "AFGEZEGD"
  | "GEWERKT"
  | "ZIEK_GEMELD";

export type PlanningTag = {
  id: string;
  naam: string;
  volgorde: number;
  actief: boolean;
};

export type MedewerkerTag = {
  id: string;
  medewerkerId: string;
  tagId: string;
  tag: PlanningTag;
};

export type Beschikbaarheid = {
  id: string;
  weekId: string;
  medewerkerId: string;
  datum: string;
  begintijd: string | null;
  eindtijd: string | null;
  status: BeschikbaarheidStatus;
  opmerking: string | null;
};

export type DienstTag = {
  id: string;
  dienstId: string;
  tagId: string;
  aantal: number;
  tag: PlanningTag;
};

export type PlanningMedewerker = {
  id: string;
  personeelsnummer: string | null;

  aanhef:
    | "DHR"
    | "MEVR"
    | "ANDERS"
    | "GEEN_OPGAVE";

  voornaam: string;
  tussenvoegsel: string | null;
  achternaam: string;

  /** Alleen voor Eigenaar in financiële planningweergave. */
  uurloon?: number | null;

  tags: MedewerkerTag[];
};

export type DienstBezetting = {
  id: string;
  dienstId: string;
  medewerkerId: string | null;
  status: DienstBezettingStatus;
  isRuilAangeboden?: boolean;
  ziekgemeldOp?: string | null;

  medewerker: PlanningMedewerker | null;

  /** Netto daadwerkelijk geregistreerde uren voor deze dienst. */
  gewerkteUren?: number | null;

  /** Aanwezig als er een gekoppelde urenregistratie bestaat. */
  urenregistratie?: { id: string; status?: string; opmerking?: string | null } | null;
};

export type Dienst = {
  id: string;
  weekId: string;

  datum: string;
  begintijd: string;
  eindtijd: string;

  opmerkingen: string | null;

  /** Als reservedienst ingepland; blauw op het planbord. */
  isReserve?: boolean;

  /** Aantal medewerkers dat zich voor open posities heeft gemeld. */
  openInteresseAantal?: number;

  tags: DienstTag[];
  bezetting: DienstBezetting[];
};

export type PlanningWeek = {
  id: string;
  vestigingId: string;

  jaar: number;
  weeknummer: number;

  status: PlanningStatus;

  beschikbaarheidDeadline: string | null;

  /** Financiële planninginformatie, uitsluitend gevuld voor Eigenaar. */
  loonkostenWeek?: {
    omzet: number;
    doelPercentage: number;
  } | null;

  diensten: Dienst[];
  historischeDiensten?: {
    id: string;
    medewerkerNaam: string;
    datum: string;
    begintijd: string;
    eindtijd: string;
    pauzeMinuten: number;
    gewerkteUren: number;
    uurloon?: number | null;
    loonkosten?: number | null;
    isEigenaar?: boolean;
  }[];
  beschikbaarheden: Beschikbaarheid[];
};