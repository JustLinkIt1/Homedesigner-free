// The owner dashboard's data: one call to GET /v1/owner/dashboard
// (workers/design-sync/src/owner.ts) plus pure helpers that turn its body into
// what the page shows. Web only, owner only, English only (no t(): nobody but
// the owner ever sees this screen).
import { getGoogleIdToken } from '../lib/googleAuth';

const BASE = (import.meta.env.VITE_CLOUD_SYNC_URL ?? '').replace(/\/$/, '');
const TIMEOUT_MS = 20_000;

export type Platform = 'android' | 'web' | 'ios';
export const PLATFORMS: readonly Platform[] = ['android', 'web', 'ios'];
export const PLATFORM_LABEL: Record<Platform, string> = { android: 'Android', web: 'Web', ios: 'iPhone' };

export interface DayCounts { date: string; android: number; web: number; ios: number; googleAds?: number }

/** How far a group of devices got, each device counted once per step. */
export interface FunnelCounts { first_opens: number; editor: number; saw_3d: number; pro_screen: number; buy_tap: number; checkout: number; paid: number }
/** The buying steps of every device active in the period. link_* and double_pro are the website's "pay first, sign in after". */
export interface BuyingCounts { pro_screen: number; buy_tap: number; buy_error: number; checkout: number; paid: number; link_ok: number; link_fail: number; double_pro: number }

export interface Telemetry {
  window: { from: string; to: string; last7From: string };
  dailyActive: DayCounts[];
  dailyFirstOpens: DayCounts[];
  webSince11Dec: { firstOpens: number; reachedCheckout: number };
  last7: {
    proWallShown: Record<string, number>;
    deleteChoice: { shown: number; tap: number; confirm: number };
    imports: { ok: number; fail: number };
    // Newer than the page's first version: a worker that is one release behind leaves them out.
    newUsers?: Record<Platform, FunnelCounts>;
    buying?: Record<Platform, BuyingCounts>;
    billingErrors?: Record<string, number>;
    refusedEvents?: Record<string, number> | null;
  };
}

export type Cell = string | number | null;
export type VisitorRow = Record<string, Cell>;
/** Website visitors (workers/design-sync/src/visitor-report.ts): small tables by key, counts only. */
export interface Visitors {
  window: { from: string; to: string; days: number; hours?: 24 };
  collectedSince: string;
  tables: Record<string, VisitorRow[]>;
  days: Array<{ date: string; page_views: number; arrivals: number; to_app: number }>;
}

/** A snapshot source either carries its data or says why it could not be read. */
export type Source<T> = (T & { error?: undefined }) | { error: string } | null | undefined;

export interface StripeDay { date: string; currency: string; gross: number; refunded: number; fees: number; net: number; charges: number }
export interface PlayDay {
  date: string; newDevices?: number; lostDevices?: number; activeDevices?: number;
  /** Google fills the per-user columns; its "device uninstalls" column is always 0. */
  newUsers?: number; lostUsers?: number;
  listingVisitors?: number; listingAcquisitions?: number; listingConversion?: number | null;
  /** Average of the ratings given that day, and the app's overall rating. */
  ratingDay?: number; ratingAll?: number;
}
export interface PlayData { days: PlayDay[]; sales?: { days: PlaySaleDay[]; purchasesByCountry?: Record<string, number> }; notes?: string[] }
export interface PlaySaleDay { date: string; currency: string; purchases: number; refunds: number; charged: number }
export interface AppleDay { date: string; downloads: number; purchases: number; refunds: number }
export interface AppleProceeds { date: string; currency: string; amount: number }
/** conversions = the HD Android install action (the account's only conversion); named so the
 *  worker's forbidden-key check (no key may contain "install") lets it through. */
export interface AdsDay { date: string; cost: number; clicks: number; impressions: number; conversions: number }

/** Google Search Console: position = average place in the results (1 is the top). */
export interface SearchTotals { clicks: number; impressions: number; position: number | null }
export interface SearchDay extends SearchTotals { date: string; aiClicks: number; aiImpressions: number }
export interface SearchData {
  site?: string;
  /** The newest day Google has finished counting; the 28 days end here. */
  finalDay: string;
  days: SearchDay[];
  freshDays?: Array<{ date: string; clicks: number; impressions: number }>;
  total: SearchTotals; before: SearchTotals; ai: SearchTotals; aiBefore: SearchTotals;
  queries: Array<SearchTotals & { query: string }>;
  pages: Array<SearchTotals & { page: string }>;
  chances: Array<SearchTotals & { page: string }>;
  countries: Array<SearchTotals & { country: string }>;
}

/** Google Play's Android vitals. Rates are fractions (0.0047 = 0.47%), user-perceived; 7 and 28 are Google's user-weighted averages. */
export interface VitalsDay { date: string; anr?: number | null; anr7?: number | null; anr28?: number | null; crash?: number | null; crash7?: number | null; crash28?: number | null; users?: number }
export interface VitalsApp {
  package?: string;
  days: VitalsDay[];
  versions?: Array<{ version: string; date?: string; anr?: number | null; crash?: number | null; users?: number }>;
  notes?: string[];
}
export interface VitalsLimits { anr: number; crash: number }
export interface VitalsData { unit?: string; limits?: VitalsLimits; apps?: { homedesigner?: Source<VitalsApp>; battlecrew?: Source<VitalsApp> } }

/** Battle Crew's own statistics, cut down to totals by the PC tool. "players" are devices, by their first day (UTC). */
export interface BcTestDay {
  date: string; players: number; day1Cohort: number; day1Returned: number;
  /** False while the day after this one is still running: the return is not complete yet. */
  day1Final: boolean;
  minutesAvg?: number | null; finished1?: number; finished2?: number; adsAvg?: number | null; br?: number; us?: number;
}
/** One phase of the publisher's test: everybody whose first day lies in it (UTC days). `until` is missing while it runs. */
export interface BcPhase {
  name: string; from: string; until?: string; players: number; br: number; us: number;
  /** Only first days whose next day is over. */
  day1: { cohort: number; returned: number };
  finished1: number; finished2: number; minutesAvg?: number | null; adsAvg?: number | null;
}
/** The row "other" is everybody the game's report does not name: it has players only. */
export interface BcCountry { country: string; players: number; day1Cohort?: number; day1Returned?: number; minutesAvg?: number | null }
export interface BcTest {
  since: string; players: number; testPhonesLeftOut?: number; neverStartedABattle?: number;
  /** Players whose next day is over, and how many of them came back on it. */
  day1: { cohort: number; returned: number };
  minutesMedian?: number | null; minutesAvg?: number | null; sessionsAvgFirstDay?: number | null;
  sawAdFirstDay?: number; sawAd?: number; adsShown?: number; adsRewarded?: number; wonABattle?: number;
  levels: Array<{ level: number; started: number; finished: number }>;
  days: BcTestDay[];
  /** Oldest first. Missing in uploads from before 30 Dec 2026 and when the notes file names no phases. */
  phases?: BcPhase[];
  countries: BcCountry[];
  active: Array<{ date: string; active: number; minutesAvg?: number | null; adsAvg?: number | null }>;
}
export interface BcGame {
  readAt: string; today: string; unit?: string;
  test: BcTest;
  all?: { players90d: number; new7d: number; activeToday: number; active7d: number };
  firstVersions?: Array<{ version: string; players: number; day1Cohort: number; day1Returned: number }>;
  modes7d?: { bridgeRuns: number; scrambleFlights: number };
  purchases?: { times: number; players: number; players7d: number };
}
export interface BattleCrewData { game?: Source<BcGame>; play?: Source<PlayData> }

/** A few lines the team keeps for the owner on the PC, and the publisher test's name and targets. */
export interface OwnerNote { date?: string; level?: string; text: string }
export interface PublisherTest { name?: string; portal?: string; status?: string; resultsExpected?: string; targets?: { day1?: number; minutesMedian?: number } }
export interface OwnerNotes { updated?: string; watch?: OwnerNote[]; publisherTest?: PublisherTest }

export interface Snapshot {
  generatedAt?: string;
  days?: number;
  /** How often the PC uploads; the page warns when a snapshot is much older. */
  expectedEveryHours?: number;
  stripe?: Source<{ days: StripeDay[]; chargesByCardCountry?: Record<string, number> }>;
  play?: Source<PlayData>;
  apple?: Source<{ days: AppleDay[]; proceeds: AppleProceeds[]; notes?: string[] }>;
  ads?: Source<{ currency: string; days: AdsDay[]; campaigns?: Array<{ name: string; cost: number; conversions: number }> }>;
  search?: Source<SearchData>;
  vitals?: Source<VitalsData>;
  battlecrew?: Source<BattleCrewData>;
  notes?: Source<OwnerNotes>;
}

export type PerPlatform<T> = Record<Platform, T>;
/** Devices, each counted once, except sales and refunded, which count purchases. */
export interface PeriodCounts extends BuyingCounts { active: number; first_opens: number; sales: number; refunded: number }
export interface SiteCounts { page_views: number; arrivals: number; to_app: number }
export interface PeriodBucket {
  at: string; active: PerPlatform<number>; first_opens: PerPlatform<number>; pro_screen: PerPlatform<number>; buy_tap: PerPlatform<number>; sales: PerPlatform<number>;
  google_ads: number; site: SiteCounts | null;
}
/** The period on screen, live from the server (owner.ts ownerPeriod): 24 hourly buckets, or one per UTC day. */
export interface Period {
  window: { hours: 24 | null; days: number; unit: 'hour' | 'day'; from: string; to: string; before: { from: string; to: string } | null; eventsSince: string; siteSince: string };
  newestEventAt: string | null;
  buckets: PeriodBucket[];
  now: PerPlatform<PeriodCounts>;
  before: PerPlatform<PeriodCounts> | null;
  googleAds: number;
  site: SiteCounts | null;
  siteBefore: SiteCounts | null;
  /** False where the server could not read its purchase records. */
  salesFrom: PerPlatform<boolean>;
  /** Set by withAppleReport for the hourly view: Apple's report only knows days. */
  appleByDay?: Array<{ date: string; purchases: number }>;
  newUsers: PerPlatform<FunnelCounts>;
  proWallShown: Record<string, number>;
  deleteChoice: { shown: number; tap: number; confirm: number };
  imports: { ok: number; fail: number };
  billingErrors: Record<string, number>;
  /** Devices per hour of the week over 28 days, UTC, from Thursday 00:00. */
  hoursOfWeek: number[];
}

/** Browsers that reached each step after opening the design chat, and what its answers cost us. */
export interface DesignChatNumbers {
  opened: number; sent: number; designed: number; toApp: number; wall: number; checkout: number; paid: number;
  messages: number; failed: number; costUsd: number;
  /** Missing from a worker of before 30 Dec 2026. */
  dailyLimitUsd?: number;
}

export interface Dashboard {
  generatedAt: string;
  telemetry: Telemetry;
  /** Missing from a worker that is one release behind. */
  period?: Period;
  /** The website's design chat (/app/?chat). Missing until its table exists. */
  designChat?: DesignChatNumbers;
  /** Missing from a worker that is one release behind. */
  visitors?: Visitors | { error: string };
  snapshot: { asOf: string; data: Snapshot | null } | null;
}

export type TabId = 'today' | 'visitors' | 'usage' | 'sales' | 'search' | 'health' | 'battlecrew';
export const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: 'today', label: 'Overview' },
  { id: 'visitors', label: 'Visitors' },
  { id: 'usage', label: 'App usage' },
  { id: 'sales', label: 'Sales & ads' },
  { id: 'search', label: 'Search' },
  { id: 'health', label: 'App health' },
  { id: 'battlecrew', label: 'Battle Crew' },
];

/** The time filter at the top of the page. */
export type RangeId = '24h' | '7d' | '28d' | '90d';
export interface Range { id: RangeId; label: string; days: number; hours?: 24; /** What a change is measured against. */ before: string; words: string }
export const RANGES: readonly Range[] = [
  { id: '24h', label: '24 hours', days: 1, hours: 24, before: 'the 24 h before', words: 'last 24 hours' },
  { id: '7d', label: '7 days', days: 7, before: 'the 7 days before', words: 'last 7 days' },
  { id: '28d', label: '28 days', days: 28, before: 'the 28 days before', words: 'last 28 days' },
  { id: '90d', label: '90 days', days: 90, before: 'the 90 days before', words: 'last 90 days' },
];
export const rangeOf = (id: string | null | undefined): Range => RANGES.find((r) => r.id === id) ?? RANGES[0];

export type LoadResult =
  | { kind: 'ok'; dashboard: Dashboard }
  | { kind: 'not-owner' }
  | { kind: 'signed-out' }
  | { kind: 'error'; message: string };

export function isDashboardAvailable(): boolean {
  return /^https:\/\//.test(BASE);
}

/** Local development only: /app/?owner&demo shows a dashboard body saved as owner-demo.json.local in the project folder, without signing in. */
export function isDemo(): boolean {
  return import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('demo');
}

/** Loads the dashboard for a period, read fresh from the database every time. Every refusal from the worker is a 404 by design. */
export async function loadDashboard(range: Range = RANGES[0]): Promise<LoadResult> {
  if (isDemo()) {
    try {
      const own = await fetch(`/owner-demo-${range.id}.json.local`, { cache: 'no-store' });
      const isJson = (r: Response) => r.ok && !/html/.test(r.headers.get('content-type') ?? '');
      const res = isJson(own) ? own : await fetch('/owner-demo.json.local', { cache: 'no-store' });
      return res.ok ? { kind: 'ok', dashboard: withAppleReport((await res.json()) as Dashboard) } : { kind: 'error', message: 'No owner-demo.json.local in the project folder.' };
    } catch {
      return { kind: 'error', message: 'owner-demo.json.local could not be read.' };
    }
  }
  let token: string;
  try {
    token = await getGoogleIdToken();
  } catch {
    return { kind: 'signed-out' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/v1/owner/dashboard?${range.hours ? `hours=${range.hours}` : `days=${range.days}`}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (res.status === 404) return { kind: 'not-owner' };
    if (res.status === 401) return { kind: 'signed-out' };
    if (!res.ok) return { kind: 'error', message: `The server answered ${res.status}.` };
    return { kind: 'ok', dashboard: withAppleReport((await res.json()) as Dashboard) };
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === 'AbortError';
    return { kind: 'error', message: aborted ? 'The server took too long to answer.' : 'Could not reach the server.' };
  } finally {
    clearTimeout(timer);
  }
}

// ---- Pure helpers (tests/owner-page.mjs) -----------------------------------

/** Three-letter country codes (Google Search Console writes them) to the two-letter ones the browser can name.
 * Generated from Windows' own region list, plus Kosovo as Google writes it. */
const ISO3_TO_2 =
  'ABW:AW,AFG:AF,AGO:AO,AIA:AI,ALA:AX,ALB:AL,AND:AD,ARE:AE,ARG:AR,ARM:AM,ASM:AS,ATG:AG,AUS:AU,AUT:AT,AZE:AZ,BDI:BI,BEL:BE,BEN:BJ,BES:BQ,BFA:BF,BGD:BD,' +
  'BGR:BG,BHR:BH,BHS:BS,BIH:BA,BLM:BL,BLR:BY,BLZ:BZ,BMU:BM,BOL:BO,BRA:BR,BRB:BB,BRN:BN,BTN:BT,BWA:BW,CAF:CF,CAN:CA,CCK:CC,CHE:CH,CHL:CL,CHN:CN,CIV:CI,' +
  'CMR:CM,COD:CD,COG:CG,COK:CK,COL:CO,COM:KM,CPV:CV,CRI:CR,CUB:CU,CUW:CW,CXR:CX,CYM:KY,CYP:CY,CZE:CZ,DEU:DE,DJI:DJ,DMA:DM,DNK:DK,DOM:DO,DZA:DZ,ECU:EC,' +
  'EGY:EG,ERI:ER,ESP:ES,EST:EE,ETH:ET,FIN:FI,FJI:FJ,FLK:FK,FRA:FR,FRO:FO,FSM:FM,GAB:GA,GBR:GB,GEO:GE,GGY:GG,GHA:GH,GIB:GI,GIN:GN,GLP:GP,GMB:GM,GNB:GW,' +
  'GNQ:GQ,GRC:GR,GRD:GD,GRL:GL,GTM:GT,GUF:GF,GUM:GU,GUY:GY,HKG:HK,HND:HN,HRV:HR,HTI:HT,HUN:HU,IDN:ID,IMN:IM,IND:IN,IOT:IO,IRL:IE,IRN:IR,IRQ:IQ,ISL:IS,' +
  'ISR:IL,ITA:IT,JAM:JM,JEY:JE,JOR:JO,JPN:JP,KAZ:KZ,KEN:KE,KGZ:KG,KHM:KH,KIR:KI,KNA:KN,KOR:KR,KWT:KW,LAO:LA,LBN:LB,LBR:LR,LBY:LY,LCA:LC,LIE:LI,LKA:LK,' +
  'LSO:LS,LTU:LT,LUX:LU,LVA:LV,MAC:MO,MAF:MF,MAR:MA,MCO:MC,MDA:MD,MDG:MG,MDV:MV,MEX:MX,MHL:MH,MKD:MK,MLI:ML,MLT:MT,MMR:MM,MNE:ME,MNG:MN,MNP:MP,MOZ:MZ,' +
  'MRT:MR,MSR:MS,MTQ:MQ,MUS:MU,MWI:MW,MYS:MY,MYT:YT,NAM:NA,NCL:NC,NER:NE,NFK:NF,NGA:NG,NIC:NI,NIU:NU,NLD:NL,NOR:NO,NPL:NP,NRU:NR,NZL:NZ,OMN:OM,PAK:PK,' +
  'PAN:PA,PCN:PN,PER:PE,PHL:PH,PLW:PW,PNG:PG,POL:PL,PRI:PR,PRK:KP,PRT:PT,PRY:PY,PSE:PS,PYF:PF,QAT:QA,REU:RE,ROU:RO,RUS:RU,RWA:RW,SAU:SA,SDN:SD,SEN:SN,' +
  'SGP:SG,SHN:SH,SJM:SJ,SLB:SB,SLE:SL,SLV:SV,SMR:SM,SOM:SO,SPM:PM,SRB:RS,SSD:SS,STP:ST,SUR:SR,SVK:SK,SVN:SI,SWE:SE,SWZ:SZ,SXM:SX,SYC:SC,SYR:SY,TCA:TC,' +
  'TCD:TD,TGO:TG,THA:TH,TJK:TJ,TKL:TK,TKM:TM,TLS:TL,TON:TO,TTO:TT,TUN:TN,TUR:TR,TUV:TV,TWN:TW,TZA:TZ,UGA:UG,UKR:UA,UMI:UM,URY:UY,USA:US,UZB:UZ,VAT:VA,' +
  'VCT:VC,VEN:VE,VGB:VG,VIR:VI,VNM:VN,VUT:VU,WLF:WF,WSM:WS,XKK:XK,XKS:XK,YEM:YE,ZAF:ZA,ZMB:ZM,ZWE:ZW';
let iso3: Map<string, string> | null = null;
/** "IND" or "in" as "IN"; null for anything that is not a country code we know. */
export function regionCode(code: string | null | undefined): string | null {
  const text = (code ?? '').trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(text)) return text;
  if (!/^[A-Z]{3}$/.test(text)) return null;
  iso3 ??= new Map(ISO3_TO_2.split(',').map((pair) => pair.split(':') as [string, string]));
  return iso3.get(text) ?? null;
}

/** What the app's buying-error names mean (src/lib/events.ts, and the server's list for the iPhone names). The Play ones
 * follow Google's BillingResponseCode; the App Store ones only spell out the app's own fixed names. */
const BILLING_KEYS: Record<string, string> = {
  '-3': 'Google Play took too long', '-2': 'Not supported on that phone', '-1': 'Lost the link to Google Play',
  0: 'Google Play reported no error, yet buying failed', 2: 'Google Play could not be reached', 3: 'Buying is not possible on that phone',
  4: 'The item is not for sale there', 5: 'A set-up mistake on our side', 6: 'An error inside Google Play', 7: 'Already owned',
  8: 'Google Play says the item is not owned', 12: 'No network',
  in_progress: 'Another purchase was already running', no_product: 'The store returned no product', no_offer: 'The product had no offer to buy',
  no_purchase: 'The store said OK but returned no purchase', timeout: 'The payment sheet never answered', store_timeout: 'The store did not answer in time',
  other: 'Another error',
  apple_network: 'App Store: no network', apple_unavailable: 'App Store: not available', apple_not_found: 'App Store: product not found',
  apple_not_entitled: 'App Store: not entitled', apple_not_allowed: 'App Store: purchases are not allowed on that device',
  apple_unverified: 'App Store: the purchase could not be verified', apple_system: 'App Store: a system error', apple_store: 'App Store: an error in the store',
  apple_rejected: 'App Store: rejected', apple_unknown: 'App Store: an unknown error',
};
const BILLING_REASONS: Record<string, string> = {
  blocked: 'the Play Store is blocked', api_v3: "Play's billing is too old", store_old: 'the Play Store is too old', signed_out: 'no Google account in the Play Store',
  country: 'not offered in that country', no_service: 'the Play Store is missing or switched off', busy: 'the Play Store was still connecting',
  empty: 'Play gave no reason', other: 'another reason',
};
const BILLING_STEPS: Record<string, string> = {
  connect: 'while connecting to the store', query: 'while looking up the product', launch: 'while opening the payment sheet',
};
/** "12:query:t3" as "No network, while looking up the product, after 3 tries". A name this page does not know comes back unchanged. */
export function billingErrorText(detail: string): string {
  const parts = detail.split(':');
  const last = parts[parts.length - 1];
  const tries = parts.length > 1 && /^t[1-3]$/.test(last) ? Number(last.slice(1)) : 0;
  if (tries) parts.pop();
  const key = parts.shift() ?? '';
  if (!Object.prototype.hasOwnProperty.call(BILLING_KEYS, key)) return detail;
  let text = BILLING_KEYS[key];
  let reason = false;
  let step = false;
  for (const part of parts) {
    if (key === '3' && !reason && !step && Object.prototype.hasOwnProperty.call(BILLING_REASONS, part)) {
      text += `: ${BILLING_REASONS[part]}`;
      reason = true;
    } else if (!step && Object.prototype.hasOwnProperty.call(BILLING_STEPS, part)) {
      text += `, ${BILLING_STEPS[part]}`;
      step = true;
    } else {
      return detail;
    }
  }
  return tries ? `${text}, after ${tries} ${tries === 1 ? 'try' : 'tries'}` : text;
}

/** The source's data, or null when it is missing or carries an error. */
export function sourceData<T>(source: Source<T>): T | null {
  if (!source || typeof source !== 'object' || 'error' in source && source.error) return null;
  return source as T;
}

export function sourceError(source: Source<unknown>): string | null {
  return source && typeof source === 'object' && typeof (source as { error?: unknown }).error === 'string'
    ? (source as { error: string }).error
    : null;
}

export function total(day: DayCounts): number {
  return day.android + day.web + day.ios;
}

/** The newest `n` rows of a per-day list, oldest first. */
export function newestRows<T extends { date: string }>(rows: readonly T[], n: number): T[] {
  return [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(-n);
}

/** A store rating as the page prints it (two decimals), so that a line is judged on the figure the owner reads. */
export function ratingShown(rating: number): number {
  return Math.round(rating * 100) / 100;
}

/** Sum of the last `n` entries (by date order) of a per-day list. */
export function sumLast<T extends { date: string }>(rows: readonly T[], n: number, pick: (row: T) => number, endDate?: string): number {
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  const end = endDate ?? dates[dates.length - 1];
  if (!end) return 0;
  const from = shiftDate(end, -(n - 1));
  return rows.filter((r) => r.date >= from && r.date <= end).reduce((s, r) => s + pick(r), 0);
}

export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Money per currency, e.g. { EUR: 11.98, USD: 6.99 }. */
export type Money = Record<string, number>;

export function addMoney(into: Money, currency: string, amount: number): Money {
  const cur = (currency || '?').toUpperCase();
  into[cur] = Math.round(((into[cur] ?? 0) + amount) * 100) / 100;
  return into;
}

const SYMBOL: Record<string, string> = { EUR: '€', USD: '$', GBP: '£', INR: '₹', JPY: '¥' };

export function formatMoney(money: Money): string {
  const parts = Object.entries(money)
    .filter(([, amount]) => Math.abs(amount) >= 0.005)
    .sort((a, b) => b[1] - a[1])
    .map(([cur, amount]) => `${SYMBOL[cur] ?? `${cur} `}${amount.toFixed(2)}`);
  return parts.length ? parts.join(' + ') : '–';
}

export interface SalesDay {
  date: string;
  play: { count: number; money: Money };
  web: { count: number; money: Money };
  apple: { count: number; money: Money };
}

/** One row per day with any sale, newest first: Play, web (Stripe) and App Store. */
export function salesByDay(snapshot: Snapshot | null): SalesDay[] {
  const byDate = new Map<string, SalesDay>();
  const row = (date: string): SalesDay => {
    let r = byDate.get(date);
    if (!r) {
      r = { date, play: { count: 0, money: {} }, web: { count: 0, money: {} }, apple: { count: 0, money: {} } };
      byDate.set(date, r);
    }
    return r;
  };
  const play = sourceData(snapshot?.play);
  for (const d of play?.sales?.days ?? []) {
    if (!d.purchases && !d.charged) continue;
    const r = row(d.date);
    r.play.count += d.purchases;
    addMoney(r.play.money, d.currency, d.charged);
  }
  const stripe = sourceData(snapshot?.stripe);
  for (const d of stripe?.days ?? []) {
    if (!d.charges && !d.gross) continue;
    const r = row(d.date);
    r.web.count += d.charges;
    addMoney(r.web.money, d.currency, (d.gross - d.refunded) / 100);
  }
  const apple = sourceData(snapshot?.apple);
  for (const d of apple?.days ?? []) {
    if (!d.purchases) continue;
    row(d.date).apple.count += d.purchases;
  }
  for (const p of apple?.proceeds ?? []) {
    if (p.amount) addMoney(row(p.date).apple.money, p.currency, p.amount);
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Our server hears of an iPhone purchase only while it holds Apple's purchase key, so "0" there can mean "not told".
 * Apple's own daily report (from the PC's upload) fills the gap: per UTC day the larger of the two counts. The hourly
 * view cannot place a day's sales in an hour, so there they are given beside the figure (appleByDay).
 */
export function withAppleReport(dashboard: Dashboard): Dashboard {
  const p = dashboard.period;
  const days = sourceData(dashboard.snapshot?.data?.apple)?.days;
  if (!p || !days?.length) return dashboard;
  const reported = new Map(days.map((d) => [d.date, d.purchases]));
  if (p.window.unit === 'hour') {
    const appleByDay = days.filter((d) => d.purchases > 0 && d.date >= p.window.from.slice(0, 10) && d.date <= p.window.to.slice(0, 10))
      .map(({ date, purchases }) => ({ date, purchases }));
    return p.now.ios.sales || !appleByDay.length ? dashboard : { ...dashboard, period: { ...p, appleByDay } };
  }
  const buckets = p.buckets.map((b) => ({ ...b, sales: { ...b.sales, ios: Math.max(b.sales.ios, reported.get(b.at.slice(0, 10)) ?? 0) } }));
  const now = { ...p.now, ios: { ...p.now.ios, sales: buckets.reduce((sum, b) => sum + b.sales.ios, 0) } };
  let before = p.before;
  if (before && p.window.before) {
    const { from, to } = p.window.before;
    const sum = days.filter((d) => `${d.date}T00:00:00.000Z` >= from && `${d.date}T00:00:00.000Z` < to).reduce((t, d) => t + d.purchases, 0);
    before = { ...before, ios: { ...before.ios, sales: Math.max(before.ios.sales, sum) } };
  }
  return { ...dashboard, period: { ...p, buckets, now, before } };
}

export function salesTotals(rows: readonly SalesDay[], fromDate: string): { count: number; money: Money } {
  const money: Money = {};
  let count = 0;
  for (const r of rows) {
    if (r.date < fromDate) continue;
    for (const part of [r.play, r.web, r.apple]) {
      count += part.count;
      for (const [cur, amount] of Object.entries(part.money)) addMoney(money, cur, amount);
    }
  }
  return { count, money };
}

// ---- Codes in plain words ------------------------------------------------------

/** What the person tapped when the Pro screen came up (ProTrigger in lib/pro.ts, as the server stores it: lower case). */
const PRO_PLACES: Record<string, string> = {
  '3d_exit': 'Leaving 3D, or the free 3D time was over', direct: 'Opened it themselves', feed: 'Pro button in a news article', voicetour: 'Voice tour',
  'projects:new': 'Start another project', 'projects:import': 'Import another plan', 'projects:sample': 'Open a sample home', 'projects:duplicate': 'Copy a project',
  'multifloor:add': 'Add a floor', 'multifloor:clone': 'Copy a floor', 'multifloor:aiplan': 'AI plan for more floors',
  'pdfexport:pdf': 'Export as PDF', 'pdfexport:dxf': 'Export as DXF', 'pdfexport:ifc': 'Export as IFC',
  'catalog:item': 'A Pro piece of furniture', 'catalog:opening': 'A Pro door or window', 'catalog:appliance': 'A Pro appliance', 'catalog:uppers': 'Wall cabinets', 'catalog:corner': 'Corner cabinets', 'catalog:style': 'Keep a home style',
  'cleanexport:saved': 'Save without the watermark', 'cleanexport:render': 'AI render without the watermark', 'aiplans:short': 'No AI plans left',
  'keepplan:edits': 'Keep an imported plan: after 10 changes', 'keepplan:shown': 'Keep an imported plan: on opening it', 'keepplan:bar': 'Keep an imported plan: line in the editor', 'keepplan:locked': 'Keep an imported plan: locked after the visit',
};
export const proPlaceText = (key: string): string => PRO_PLACES[key.toLowerCase()] ?? key;

// ---- The period, comparisons and ages ---------------------------------------------

export function addUp(counts: PerPlatform<number>): number {
  return counts.android + counts.web + counts.ios;
}

/** One figure of the period, for the three platforms together. Each device is on one platform, so they add up. */
export function periodTotal(side: PerPlatform<PeriodCounts> | null | undefined, key: keyof PeriodCounts): number | null {
  return side ? PLATFORMS.reduce((sum, p) => sum + side[p][key], 0) : null;
}

/** Up or down against the time before. Under 20, a percentage says nothing: the number before is given instead. */
export function compare(now: number, before: number): { direction: 'up' | 'down' | 'same'; text: string } {
  const direction = now > before ? 'up' : now < before ? 'down' : 'same';
  if (direction === 'same') return { direction, text: `same as` };
  if (before < 20) return { direction, text: `${direction} from ${before.toLocaleString()} in` };
  const share = Math.abs(Math.round(((now - before) / before) * 100));
  return { direction, text: share === 0 ? 'under 1% from' : `${share}% ${direction === 'up' ? 'over' : 'under'}` };
}

/** "3 min ago", "2 h ago", "4 days ago". */
export function agoText(iso: string, nowMs: number): string {
  const minutes = Math.floor((nowMs - new Date(iso).getTime()) / 60_000);
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / 1440)} days ago`;
}

/** Hours of the week in UTC (from Thursday 00:00) as seven days of 24, Monday first, moved to the reader's clock. */
export function localWeek(hoursOfWeek: readonly number[], offsetMinutes: number): number[][] {
  const week = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  const shift = Math.round(offsetMinutes / 60);
  for (let i = 0; i < 168; i += 1) {
    const local = (i + shift + 336) % 168;
    week[(Math.floor(local / 24) + 3) % 7][local % 24] += hoursOfWeek[i] ?? 0;
  }
  return week;
}

/** The newest `days` rows of a report that counts whole days, and as many just before them. */
export function newestAndBefore<T extends { date: string }>(rows: readonly T[] | undefined | null, days: number): { now: T[]; before: T[] | null } {
  const sorted = newestRows(rows ?? [], (rows ?? []).length);
  const cut = Math.max(0, sorted.length - days);
  return { now: sorted.slice(cut), before: cut >= days ? sorted.slice(cut - days, cut) : null };
}

export interface FreshItem { what: string; live?: boolean; /** When the PC fetched it. */ at?: string | null; /** The newest day a report counts. */ day?: string | null; late?: boolean; failed?: boolean; why?: string }

/** Where each group of numbers stands: live, or how old, and why. */
export function freshness(dashboard: Dashboard, nowMs: number): FreshItem[] {
  const asOf = dashboard.snapshot?.asOf || null;
  const snap = dashboard.snapshot?.data ?? null;
  const late = snapshotAge(asOf, snap?.expectedEveryHours, nowMs)?.stale ?? false;
  const lastDay = (rows: ReadonlyArray<{ date: string }> | undefined | null) => latest(rows, (r) => r.date)?.date ?? null;
  const search = sourceData(snap?.search);
  const vitals = sourceData(snap?.vitals);
  const game = sourceData(sourceData(snap?.battlecrew)?.game);
  const from = (what: string, source: Source<unknown>, day: string | null, why?: string, at: string | null = asOf): FreshItem => ({
    what, at: source ? at : null, day, late: late || !source, failed: !!sourceError(source), why,
  });
  return [
    { what: 'People in the app, website visits, buying steps', live: true },
    ...(dashboard.period ? [{ what: 'Number of sales', live: true }] : []),
    from('Website money (Stripe)', snap?.stripe, null),
    from('Google Play money, installs and rating', snap?.play, lastDay(sourceData(snap?.play)?.days.filter((d) => playInstalls(d) != null)), 'Google reports two to four days late.'),
    from('Google Ads', snap?.ads, lastDay(sourceData(snap?.ads)?.days), 'The newest day with spend.'),
    from('Google search', snap?.search, search?.finalDay ?? null, 'Google finishes a day about two days later.'),
    from('Freezes and crashes', snap?.vitals, latest(sourceData(vitals?.apps?.homedesigner)?.days, (d) => d.anr28 ?? d.crash28)?.date ?? null, 'Google runs about two days behind.'),
    from('Battle Crew players', snap?.battlecrew, null, undefined, game?.readAt || asOf),
  ];
}

// ---- What needs attention (tests/owner-page.mjs) --------------------------------

/** "12%" of a whole, or a dash when there is no whole. */
export function pct(part: number, whole: number, digits = 0): string {
  return whole > 0 ? `${((part / whole) * 100).toFixed(digits)}%` : '–';
}

/** A fraction as a percentage with two decimals: 0.0047 is "0.47%". */
export function ratePct(rate: number | null | undefined): string {
  return rate == null ? '–' : `${(rate * 100).toFixed(2)}%`;
}

/** Google Play's "bad behaviour" lines (28-day, user-perceived). The snapshot carries them too. */
export const GOOGLE_LIMITS: VitalsLimits = { anr: 0.0047, crash: 0.0109 };
/** The team's own line for Battle Crew while its build is frozen for the publisher's test. */
export const BC_TEAM_LINE = 0.005;
/** The team's own line for HomeDesigner's Google Play rating. */
export const RATING_TEAM_LINE = 4.5;

/** Google's installs and uninstalls per day: the per-user columns, which are the ones it fills. */
export function playInstalls(day: PlayDay): number | undefined {
  return day.newUsers ?? day.newDevices;
}
export function playUninstalls(day: PlayDay): number | undefined {
  return day.lostUsers ?? day.lostDevices;
}

/** The newest row of a per-day list in which `pick` has a value. */
export function latest<T extends { date: string }>(rows: readonly T[] | undefined | null, pick: (row: T) => unknown): T | null {
  let best: T | null = null;
  for (const row of rows ?? []) {
    if (pick(row) == null) continue;
    if (!best || row.date > best.date) best = row;
  }
  return best;
}

/** The figures Google judges, from the newest day that has them. */
export function vitalsNow(app: VitalsApp | null): { date: string; anr28: number | null; crash28: number | null; anr7: number | null; crash7: number | null; users: number | null } | null {
  const anr = latest(app?.days, (d) => d.anr28);
  const crash = latest(app?.days, (d) => d.crash28);
  const newest = anr && crash ? (anr.date >= crash.date ? anr : crash) : anr ?? crash;
  if (!newest) return null;
  return {
    date: newest.date, anr28: anr?.anr28 ?? null, crash28: crash?.crash28 ?? null,
    anr7: anr?.anr7 ?? null, crash7: crash?.crash7 ?? null, users: newest.users ?? null,
  };
}

/** How old the PC's upload is. Late = half a period past the next expected run, plus an hour for a slow PC. */
export function snapshotAge(asOf: string | null | undefined, expectedEveryHours: number | undefined, nowMs: number): { hours: number; every: number; stale: boolean } | null {
  if (!asOf) return null;
  const at = new Date(asOf).getTime();
  if (!Number.isFinite(at)) return null;
  const every = expectedEveryHours && expectedEveryHours > 0 ? expectedEveryHours : 24;
  const hours = Math.max(0, (nowMs - at) / 3_600_000);
  return { hours, every, stale: hours > every * 1.5 + 1 };
}

/** Installs and uninstalls over the newest `n` days Google has reported, and the devices that have the app at both ends. */
export function playWeek(days: readonly PlayDay[] | undefined | null, n = 7): { days: number; installs: number; uninstalls: number; activeFirst: number | null; activeLast: number | null } | null {
  const rows = [...(days ?? [])].filter((d) => playInstalls(d) != null && playUninstalls(d) != null).sort((a, b) => a.date.localeCompare(b.date)).slice(-n);
  if (!rows.length) return null;
  return {
    days: rows.length,
    installs: rows.reduce((s, d) => s + (playInstalls(d) ?? 0), 0),
    uninstalls: rows.reduce((s, d) => s + (playUninstalls(d) ?? 0), 0),
    activeFirst: rows[0].activeDevices ?? null,
    activeLast: rows[rows.length - 1].activeDevices ?? null,
  };
}

export type AttentionLevel = 'bad' | 'warn' | 'info' | 'good';
export interface AttentionItem { level: AttentionLevel; area: string; text: string; tab: TabId }
const LEVEL_ORDER: Record<AttentionLevel, number> = { bad: 0, warn: 1, info: 2, good: 3 };

/**
 * What the owner should look at first, worst first. Every rule is either a
 * line somebody else drew (Google's vitals limits, the publisher's targets from
 * the team's notes, the team's own written rules) or a plain fact that speaks
 * for itself (a payment that did not reach an account, an upload that stopped).
 */
export function attentionItems(dashboard: Dashboard, nowMs: number): AttentionItem[] {
  const out: AttentionItem[] = [];
  const add = (level: AttentionLevel, area: string, text: string, tab: TabId) => out.push({ level, area, text, tab });
  const snap = dashboard.snapshot?.data ?? null;
  const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

  const age = snapshotAge(dashboard.snapshot?.asOf, snap?.expectedEveryHours, nowMs);
  if (!age) add('warn', 'PC upload', 'No upload from the PC yet: sales, search, app health and Battle Crew numbers are missing.', 'today');
  else if (age.stale) {
    add('warn', 'PC upload', `The last upload from the PC is ${Math.round(age.hours)} hours old (it should come every ${age.every}). Sales, search, app health and Battle Crew numbers are stale.`, 'today');
  }

  const vitals = sourceData(snap?.vitals);
  const bc = sourceData(snap?.battlecrew);
  const failed = ([
    ['Stripe', snap?.stripe], ['Google Play', snap?.play], ['Google Ads', snap?.ads], ['Search Console', snap?.search],
    ['Android vitals', snap?.vitals], ['HomeDesigner vitals', vitals?.apps?.homedesigner], ['Battle Crew vitals', vitals?.apps?.battlecrew],
    ['Battle Crew', snap?.battlecrew], ["Battle Crew's own numbers", bc?.game], ["Battle Crew's Google Play numbers", bc?.play], ["the team's notes", snap?.notes],
  ] as Array<[string, Source<unknown>]>).filter(([, source]) => sourceError(source)).map(([name]) => name);
  if (failed.length) add('warn', 'PC upload', `Could not be read on the PC this time: ${failed.join(', ')}.`, 'today');

  const limits = vitals?.limits ?? GOOGLE_LIMITS;
  for (const [key, name] of [['homedesigner', 'HomeDesigner'], ['battlecrew', 'Battle Crew']] as const) {
    const now = vitalsNow(sourceData(vitals?.apps?.[key]));
    if (!now) continue;
    const over: string[] = [];
    if (now.anr28 != null && now.anr28 > limits.anr) over.push(`freezes ${ratePct(now.anr28)} (line ${ratePct(limits.anr)})`);
    if (now.crash28 != null && now.crash28 > limits.crash) over.push(`crashes ${ratePct(now.crash28)} (line ${ratePct(limits.crash)})`);
    const overTeam = key === 'battlecrew' && Math.max(now.anr28 ?? 0, now.crash28 ?? 0) > BC_TEAM_LINE;
    if (over.length) {
      add('bad', 'App health', `${name} on Android is above Google's line over 28 days: ${over.join(', ')}. Above it, Google can show the app less in the store.`, 'health');
    } else if (overTeam) {
      add('warn', 'App health', `${name} on Android: freezes ${ratePct(now.anr28)}, crashes ${ratePct(now.crash28)} over 28 days. Under Google's lines, but above the team's own ${ratePct(BC_TEAM_LINE)} line for the frozen test build.`, 'health');
    } else if (now.anr28 != null && now.crash28 != null) {
      add('good', 'App health', `${name} on Android: freezes ${ratePct(now.anr28)}, crashes ${ratePct(now.crash28)} over 28 days, both under Google's lines.`, 'health');
    }
  }

  const web = dashboard.telemetry.last7.buying?.web;
  if (web?.double_pro) {
    add('bad', 'Website sales', `${plural(web.double_pro, 'account that already had Pro', 'accounts that already had Pro')} paid again on the website in the last 7 days: a refund is probably due.`, 'usage');
  }
  // link_fail is the check that ties a purchase made before sign-in to the account. It also fails when the network or
  // the payment service does not answer, and for a browser that opened the card form without paying: by itself it
  // does not say that somebody paid. With a payment logged in the same days it is worth a look, otherwise it is a note.
  if (web?.link_fail) {
    const who = plural(web.link_fail, 'browser', 'browsers');
    if (web.paid > 0) {
      add('warn', 'Website sales', `${who} on the website could not have a purchase tied to the signed-in account in the last 7 days, and ${plural(web.paid, 'browser', 'browsers')} paid in those days. The check is tried again at every start; if a buyer writes in, look in Stripe.`, 'usage');
    } else {
      add('info', 'Website sales', `${who} on the website failed the check that ties a purchase to the signed-in account in the last 7 days. No payment was logged in those days, so most likely the check itself did not get through. It is tried again at every start.`, 'usage');
    }
  }

  // A sale lost to an error is the most direct loss there is. The level is this page's own rule (no one drew a line):
  // a warning from three devices that are also a quarter of those who tapped buy, a note below that.
  for (const p of PLATFORMS) {
    const row = dashboard.telemetry.last7.buying?.[p];
    if (!row || p === 'web' || row.buy_error <= 0) continue;
    const many = row.buy_error >= 3 && row.buy_error * 4 >= row.buy_tap;
    add(many ? 'warn' : 'info', 'Buying', `${PLATFORM_LABEL[p]}: ${plural(row.buy_error, 'device', 'devices')} hit an error while buying in the last 7 days; ${plural(row.buy_tap, 'device', 'devices')} tapped buy.`, 'usage');
  }

  const search = sourceData(snap?.search);
  const lastThree = (search?.days ?? []).slice(-3);
  if (lastThree.length === 3 && lastThree.every((day) => day.clicks < 10)) {
    add('warn', 'Search', `Google search clicks were under 10 a day for three days running (${lastThree.map((day) => day.clicks).join(', ')}). The team's rule: read the search numbers at once.`, 'search');
  }

  const play = sourceData(snap?.play);
  const rated = latest(play?.days, (d) => d.ratingAll);
  if (rated?.ratingAll != null && ratingShown(rated.ratingAll) < RATING_TEAM_LINE) {
    add('warn', 'Google Play', `HomeDesigner's Google Play rating is ${ratingShown(rated.ratingAll).toFixed(2)}; the team's own line is ${RATING_TEAM_LINE}.`, 'sales');
  }
  const week = playWeek(play?.days);
  if (week && week.uninstalls > week.installs) {
    const base = week.activeFirst != null && week.activeLast != null ? ` Phones with the app: ${week.activeFirst.toLocaleString('en')} to ${week.activeLast.toLocaleString('en')}.` : '';
    add('warn', 'Google Play', `HomeDesigner on Android: ${week.uninstalls} uninstalls against ${week.installs} installs in the newest ${week.days} days Google has reported.${base}`, 'sales');
  }

  const refused = dashboard.telemetry.last7.refusedEvents;
  const unknown = (refused?.name ?? 0) + (refused?.detail ?? 0);
  if (unknown > 0) {
    add('info', 'Tracking', `The server refused ${plural(unknown, 'batch', 'batches')} of app events in 7 days because it did not know an event name or detail. A few are normal (old app versions, odd clients); a jump means a new version is ahead of the server and its events are being lost.`, 'usage');
  }

  const notes = notesOf(snap);
  const game = sourceData(bc?.game);
  const targets = notes?.publisherTest?.targets;
  if (game) {
    const { cohort, returned } = game.test.day1;
    if (cohort > 0) {
      const text = `${pct(returned, cohort, 1)} of new players came back the next day (${returned} of ${cohort})`;
      if (targets?.day1 != null) add(returned / cohort < targets.day1 ? 'warn' : 'good', 'Battle Crew', `${text}; the publisher's target is ${(targets.day1 * 100).toFixed(0)}%.`, 'battlecrew');
      else add('info', 'Battle Crew', `${text}.`, 'battlecrew');
    }
    const median = game.test.minutesMedian;
    if (median != null && targets?.minutesMedian != null) {
      add(median < targets.minutesMedian ? 'warn' : 'good', 'Battle Crew', `Half of the new players play ${median} minutes or less on their first day; the publisher's target is ${targets.minutesMedian}.`, 'battlecrew');
    }
  }

  for (const note of notes?.watch ?? []) {
    if (note.level === 'warn') add('warn', 'Team note', note.text, 'today');
  }

  return out.map((item, i) => ({ item, i })).sort((a, b) => LEVEL_ORDER[a.item.level] - LEVEL_ORDER[b.item.level] || a.i - b.i).map(({ item }) => item);
}

/**
 * The team's notes, as far as they have the right shape. The file is written by hand on the PC, so nothing in it is
 * taken on trust: a note that is not a list entry with text is left out, and so is anything that is not text or a
 * number where one is expected. A slip in the file can then cost a line, never the page.
 */
export function notesOf(snapshot: Snapshot | null | undefined): OwnerNotes | null {
  const raw: unknown = sourceData(snapshot?.notes);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const file = raw as Record<string, unknown>;
  const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
  const figure = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
  const notes: OwnerNotes = { watch: [] };
  const updated = text(file.updated);
  if (updated) notes.updated = updated;
  for (const entry of Array.isArray(file.watch) ? file.watch : []) {
    const row = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
    const words = text(row.text);
    if (!words) continue;
    const note: OwnerNote = { level: row.level === 'warn' ? 'warn' : 'info', text: words };
    const date = text(row.date);
    if (date) note.date = date;
    notes.watch?.push(note);
  }
  if (file.publisherTest && typeof file.publisherTest === 'object' && !Array.isArray(file.publisherTest)) {
    const from = file.publisherTest as Record<string, unknown>;
    const test: PublisherTest = {};
    for (const key of ['name', 'portal', 'status', 'resultsExpected'] as const) {
      const value = text(from[key]);
      if (value) test[key] = value;
    }
    const targets = from.targets && typeof from.targets === 'object' ? (from.targets as Record<string, unknown>) : {};
    const day1 = figure(targets.day1);
    const minutesMedian = figure(targets.minutesMedian);
    if (day1 !== undefined || minutesMedian !== undefined) {
      test.targets = { ...(day1 !== undefined ? { day1 } : {}), ...(minutesMedian !== undefined ? { minutesMedian } : {}) };
    }
    notes.publisherTest = test;
  }
  return notes;
}

// ---- Ask (POST /v1/owner/ask) -----------------------------------------------

export interface AskTurn { role: 'user' | 'assistant'; text: string }
export type AskResult = { kind: 'ok'; answer: string } | { kind: 'error'; message: string };

const ASK_TIMEOUT_MS = 150_000;
/** The server keeps the last 10 turns; sending more only costs bytes. */
const ASK_HISTORY = 10;

/** Asks Claude a question with the whole dashboard as context, for the period on screen, so that the answer reads what the owner sees. */
export async function askOwner(question: string, history: readonly AskTurn[], range?: Range): Promise<AskResult> {
  let token: string;
  try {
    token = await getGoogleIdToken();
  } catch {
    return { kind: 'error', message: 'Sign in again, then ask.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ASK_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/v1/owner/ask`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, history: history.slice(-ASK_HISTORY), ...(range?.hours ? { hours: range.hours } : range ? { days: range.days } : {}) }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { answer?: unknown; error?: unknown };
    if (res.ok && typeof body.answer === 'string') return { kind: 'ok', answer: body.answer };
    if (res.status === 404) return { kind: 'error', message: 'Not available for this account.' };
    return { kind: 'error', message: typeof body.error === 'string' ? body.error : `The server answered ${res.status}.` };
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === 'AbortError';
    return { kind: 'error', message: aborted ? 'Claude took too long to answer. Try a narrower question.' : 'Could not reach the server.' };
  } finally {
    clearTimeout(timer);
  }
}
