// The token radar's model, version radar-2: one snapshot of the protocol universe in, one ranked
// board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol
// is pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol); the
// snapshot's live-token protocols are kept apart and shown at the market's own values, never mixed
// into the ranked board.
//
// Implied value, radar-2 — every factor comes from the snapshot's own figures, deterministic, and no
// protocol name is ever special-cased:
//
//   liquidityMult  TVL bands: deeper liquidity is already priced, so the multiple falls with the band
//                    < $10M → 0.35   < $50M → 0.30   < $200M → 0.25   < $1B → 0.20   ≥ $1B → 0.15
//   growthPct      clamp(change_7d, -60, +120)
//   growthMult     1 + (growthPct / 100) x categoryWeight, with the weight taken from the category's
//                  own words (lending and vault flows are stickier, perps and bridges churn faster);
//                  an unknown category carries the neutral 0.50
//   maturityMult   a tokenless-age bell curve that peaks at 1.15 around 27 months: below 6 months a
//                  protocol is unproven, past 48 months the airdrop play is already farmed out
//   confidence     0..1 from data completeness (category known, growth reported, age dated, chains
//                  listed, TVL above the snapshot floor); it scales the result by 0.85 + 0.15 x conf
//   dataQuality    a per-row flag set: what the record is missing, shown on the board
//
//   implied = max(1, round(tvl x liquidityMult x growthMult x maturityMult x confMult))

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  bands: { ceiling: number; multiple: number }[];
  growth_weight_default: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor_age_months: number;
  maturity_peak_age_months: number;
  maturity_peak: number;
  maturity_young: number;
  maturity_old: number;
  confidence_base: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  bands: [
    { ceiling: 10_000_000, multiple: 0.35 },
    { ceiling: 50_000_000, multiple: 0.3 },
    { ceiling: 200_000_000, multiple: 0.25 },
    { ceiling: 1_000_000_000, multiple: 0.2 },
    { ceiling: Infinity, multiple: 0.15 },
  ],
  growth_weight_default: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor_age_months: 6,
  maturity_peak_age_months: 27,
  maturity_peak: 1.15,
  maturity_young: 0.85,
  maturity_old: 0.8,
  confidence_base: 0.4,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  confidence: number;
  liquidity_band: string;
  data_quality: string[];
  model: {
    liquidity_multiple: number;
    growth_pct: number;
    growth_weight: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    confidence_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with the structured farm plan the page renders as chips. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  confidence: number;
  liquidity_band: string;
  data_quality: string[];
  model: {
    liquidity_multiple: number;
    growth_pct: number;
    growth_weight: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    confidence_multiplier: number;
    age_days: number | null;
  };
  farm_steps: { text: string; cost: string; time: string }[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The TVL band's label and multiple: deeper liquidity is already priced by the market. */
export function liquidityBand(tvl: number, model: ModelConstants = MODEL): { label: string; multiple: number } {
  for (const band of model.bands) {
    if (tvl < band.ceiling) {
      return {
        label: band.ceiling === Infinity ? 'deep liquidity (≥ $1B)' : `under $${shortUsd(band.ceiling)}`,
        multiple: band.multiple,
      };
    }
  }
  return { label: 'under $10M', multiple: model.bands[0]!.multiple };
}

function shortUsd(n: number): string {
  return n >= 1_000_000_000 ? `${n / 1_000_000_000}B` : n >= 1_000_000 ? `${n / 1_000_000}M` : `${n / 1_000}K`;
}

/**
 * The growth weight a category carries: lending and vault-style flows stick around and justify a
 * heavier weight; bridges, perps and aggregators churn, so growth there counts for less. The weight
 * comes from the category's own words, never from a name.
 */
export function growthWeightFor(category: string | null, model: ModelConstants = MODEL): number {
  const c = (category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('stable')) return 0.6;
  if (c.includes('yield') || c.includes('vault') || c.includes('farm') || c.includes('curator') || c.includes('allocator')) return 0.6;
  if (c.includes('bridge') || c.includes('aggregator') || c.includes('perpetual') || c.includes('derivative')) return 0.4;
  if (c.includes('launchpad') || c.includes('prediction')) return 0.35;
  return model.growth_weight_default;
}

/** The tokenless-age curve: unproven young, prime in the 18–36 month window, farmed-out old. */
export function maturityFor(ageDaysValue: number | null, model: ModelConstants = MODEL): { multiplier: number; age: number } {
  const age = ageDaysValue ?? model.unknown_age_days;
  const months = Math.max(0, age) / 30.44;
  const peak = model.maturity_peak_age_months;
  if (months <= model.maturity_floor_age_months) {
    // From 0 to 6 months the multiplier rises from maturity_young toward the peak line.
    const t = months / model.maturity_floor_age_months;
    return { multiplier: model.maturity_young + (model.maturity_peak - model.maturity_young) * t, age };
  }
  if (months <= peak) {
    // 6 to 27 months: rise to the peak, the prime airdrop window.
    const t = (months - model.maturity_floor_age_months) / (peak - model.maturity_floor_age_months);
    return { multiplier: model.maturity_young + (model.maturity_peak - model.maturity_young) * t, age };
  }
  // Past the peak: decay toward maturity_old by 48 months, flat after.
  const end = 48;
  const t = Math.min(1, (months - peak) / (end - peak));
  return { multiplier: model.maturity_peak + (model.maturity_old - model.maturity_peak) * t, age };
}

/** The data-quality flags one protocol's record earns: what the board should caveat. */
export function dataQualityFlags(p: SnapshotProtocol, floorUsd: number, age: number | null): string[] {
  const flags: string[] = [];
  if (p.category === null) flags.push('no category');
  if (p.change_7d === null) flags.push('no 7d growth');
  if (age === null) flags.push('age unknown');
  if (p.chains.length === 0) flags.push('no chains');
  if (p.tvl_usd < floorUsd) flags.push('below floor');
  if (p.chains.length >= 6) flags.push('multi-chain');
  if (flags.length === 0) flags.push('clean record');
  return flags;
}

/** The confidence score 0..1: how complete the record the model is scoring actually is. */
export function confidenceFor(p: SnapshotProtocol, floorUsd: number, age: number | null, model: ModelConstants = MODEL): number {
  let score = model.confidence_base;
  if (p.category !== null) score += 0.15;
  if (p.change_7d !== null) score += 0.15;
  if (age !== null) score += 0.15;
  if (p.chains.length > 0) score += 0.05;
  if (p.tvl_usd >= floorUsd) score += 0.1;
  return Math.min(1, Math.round(score * 100) / 100);
}

/** The three multipliers, the confidence and the implied value one protocol gets under `model`. */
export function impliedValue(protocol: SnapshotProtocol, asOf: string, floorUsd: number, model: ModelConstants = MODEL): {
  implied: number;
  liquidityMult: number;
  bandLabel: string;
  growthPct: number;
  growthWeight: number;
  growthMult: number;
  maturityMult: number;
  confidence: number;
  confMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const band = liquidityBand(protocol.tvl_usd, model);
  const liquidityMult = band.multiple;
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthWeight = growthWeightFor(protocol.category, model);
  const growthMult = 1 + (growthPct / 100) * growthWeight;
  const maturityMult = maturityFor(age, model).multiplier;
  const confidence = confidenceFor(protocol, floorUsd, age, model);
  const confMult = 0.85 + 0.15 * confidence;
  const base = protocol.tvl_usd * liquidityMult;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * confMult));
  return { implied, liquidityMult, bandLabel: band.label, growthPct, growthWeight, growthMult, maturityMult, confidence, confMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug the snapshot carries is on the board.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped. Never a
  // replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, snapshot.as_of, snapshot.floor_usd, model) }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    confidence: s.confidence,
    liquidity_band: s.bandLabel,
    data_quality: dataQualityFlags(s.p, snapshot.floor_usd, s.age),
    model: {
      liquidity_multiple: s.liquidityMult,
      growth_pct: s.growthPct,
      growth_weight: s.growthWeight,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      confidence_multiplier: round4(s.confMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A friendly chain list for the plan text: first two named, then a count. */
function chainPhrase(p: SnapshotProtocol): string {
  if (p.chains.length === 0) return 'its main chain';
  if (p.chains.length === 1) return p.chains[0]!;
  if (p.chains.length === 2) return `${p.chains[0]} or ${p.chains[1]}`;
  return `${p.chains[0]} (also on ${p.chains.slice(1, 3).join(', ')} +${p.chains.length - 3} more)`;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): { low: number; high: number } {
  if (p.tvl_usd >= 5_000_000_000) return { low: 1000, high: 2000 };
  if (p.tvl_usd >= 1_000_000_000) return { low: 500, high: 1000 };
  if (p.tvl_usd >= 100_000_000) return { low: 300, high: 800 };
  if (p.tvl_usd >= 20_000_000) return { low: 200, high: 500 };
  return { low: 100, high: 300 };
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The position's risk note, from the category: what the capital is actually exposed to. */
function riskFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('dex') || c.includes('yield') || c.includes('farm')) return 'watch impermanent loss if one side of the pool moves';
  if (c.includes('lend') || c.includes('cdp')) return 'watch the borrow utilization and liquidation threshold';
  if (c.includes('perpetual') || c.includes('derivative')) return 'keep leverage at 1x, the points do not need risk';
  if (c.includes('bridge')) return 'bridge risk is contract risk, use the official UI only';
  if (c.includes('restak')) return 'restaking receipts can depeg, track the redemption queue';
  return 'the main risk is contract risk, size the position so a loss is acceptable';
}

/** The category's core action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, cap: { low: number; high: number }, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const money = `$${cap.low}-$${cap.high}`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply ${money} of USDC into ${name}'s lending market on ${chain} as a pure supplier (no borrow), which earns supply points without liquidation risk.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide ${money} into ${name}'s deepest stable or blue-chip pool on ${chain} — prefer a stable-stable pair so impermanent loss stays near zero.`;
  if (c.includes('bridge')) return `Bridge ${money} of USDC to ${chain} through ${name}, then route one real swap on the destination so the volume counts.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake ${money} of the chain's native asset through ${name} on ${chain} and keep the liquid receipt token in your farm wallet.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit ${money} of USDC as margin on ${name} on ${chain} and hold one 1x delta-neutral position (long spot, short perp).`;
  if (c.includes('prediction')) return `Fund ${money} and take one position on each side of ${name}'s most liquid market on ${chain} to stay roughly delta-flat.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit ${money} into a ${name} vault on ${chain} and hold the vault shares untouched for the qualifying window.`;
  if (c.includes('stable')) return `Mint or deposit ${money} of the stable asset through ${name} on ${chain} and leave the mint position open.`;
  if (c.includes('rwa')) return `Mint ${money} of ${name}'s yield-bearing asset on ${chain} and hold it in the farm wallet.`;
  if (c.includes('insurance')) return `Buy ${money} of cover on ${name}'s market on ${chain} as a coverage provider and keep the policy open.`;
  return `Deposit ${money} of USDC into ${name} on ${chain} and leave the position open for the full window.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time, derived from the
 * protocol's own record (category, chains, TVL, age). No name is special-cased.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const chains = chainPhrase(p);
  const cap = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = chain === 'Ethereum' ? '$5-15' : '$1-5';
  const risk = riskFor(p);
  return [
    {
      text: `Set up a fresh wallet dedicated to farming ${p.name}, funded only with the capital you plan to deploy, and keep its seed phrase offline.`,
      cost: `${gas} of gas for the first transfer`,
      time: '5 minutes',
    },
    {
      text: actionFor(p, cap, chains),
      cost: `$${cap.low}-$${cap.high} of capital + ${gas} of gas`,
      time: '15-20 minutes to set up',
    },
    {
      text: `Repeat one small qualifying action each week on ${chains} — a top-up deposit, a tiny swap, or a vote — so the wallet shows sustained activity, not one snapshot.`,
      cost: `about $2 of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days. ${cap.low >= 300 ? 'Keep the full amount in; partial withdrawals can reset some point programs.' : 'Keep the amount in; partial withdrawals can reset some point programs.'} ${risk}.`,
      cost: `the $${cap.low}-$${cap.high} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Track ${p.name}'s own points or rewards page weekly and claim only from links it publishes — never from a DM or an ad, which are the standard drain scams.`,
      cost: 'no fee to check, and never pay anything to claim',
      time: '10 minutes a week',
    },
    {
      text: `Log the wallet address, dates, and every transaction hash in a farm log, so you can prove your history at the airdrop or unwind the position cleanly.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the structured farm plan the page renders. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    confidence: row.confidence,
    liquidity_band: row.liquidity_band,
    data_quality: row.data_quality,
    model: row.model,
    farm_steps: farmStepsFromBoard(row),
  };
}

/** The structured farm plan behind a board row's text steps, for the dashboard's chips. */
function farmStepsFromBoard(row: BoardRow): { text: string; cost: string; time: string }[] {
  const steps = farmSteps(
    {
      slug: row.slug,
      name: row.name,
      category: row.category,
      chains: row.chains,
      tvl_usd: row.tvl_usd,
      change_7d: row.change_7d,
      mcap_usd: row.mcap_usd,
      listed_at: row.listed_at,
      gecko_id: row.gecko_id,
      symbol: row.symbol,
    },
    row.age_days,
  );
  return steps;
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
