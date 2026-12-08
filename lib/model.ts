// Token Radar — model "compmark-2": implied launch values from the snapshot's own comparable market.
//
// WHY THIS MODEL DIFFERS FROM A FLAT TVL MULTIPLE
// A single TVL multiple (say 0.25x for everything) pretends a lending market, a DEX and a staking pool
// would all launch at the same fraction of the value they custody. The snapshot itself disagrees: it
// carries 416 protocols that already have tokens, and their market-cap-to-TVL ratios are the market's
// own answer to "what is a dollar of TVL worth at launch, per kind of protocol?". This model reads
// that answer out of the snapshot instead of assuming it:
//
//   1. COMPARABLE MULTIPLE. For every live-token protocol with both a market cap and a TVL, take
//      ratio = mcap / TVL, winsorised to [0.01, 3.00] so one meme outlier cannot bend a category.
//      A category's multiple is the MEDIAN of its ratios, shrunk toward the global median with a
//      prior weight of 4 observations (a category with 2 comps leans on the market; one with 15
//      mostly speaks for itself). A category with no comps takes the global median.
//   2. GROWTH. A protocol whose TVL grew over the last 7 days is launching into demand; one that
//      shrank is not. growthMult = 1 + clamp(change_7d, -50, +100)% x 0.35.
//   3. SEASONING. A protocol that has run longer with no token has more proven product and more
//      accumulated users to convert on launch day. seasoning rises linearly from 0.80 at listing
//      to 1.15 at 730 days tokenless, then caps. Unknown listing date: a neutral 0.95.
//   4. BREADTH. Each extra chain a protocol already serves is distribution a launch does not have
//      to buy: +2% per chain beyond the first, capped at +10%.
//   5. LAUNCH HAIRCUT. A uniform 0.85: a first-day token usually clears below the seasoned
//      comparables it is priced against. Uniform, so it never reorders two protocols by itself.
//
//   implied = TVL x categoryMultiple x growthMult x seasoning x breadth x 0.85
//
// All multipliers are carried as integer milli-units (x1000) and applied one at a time with
// rounding, so the arithmetic is exact, reproducible and identical on every run. No protocol name
// is ever special-cased: the same function scores every row, and every input comes from the
// snapshot's own fields.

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

/** The model's constants, as the dashboard states them. Multipliers are milli-units (1000 = 1.0x). */
export interface ModelConstants {
  ratio_floor_milli: number;
  ratio_cap_milli: number;
  shrink_prior: number;
  growth_weight_milli: number;
  growth_floor_pct: number;
  growth_cap_pct: number;
  seasoning_base_milli: number;
  seasoning_range_milli: number;
  seasoning_days: number;
  seasoning_unknown_milli: number;
  breadth_step_milli: number;
  breadth_max_steps: number;
  launch_haircut_milli: number;
}

export const MODEL: ModelConstants = {
  ratio_floor_milli: 10,
  ratio_cap_milli: 3000,
  shrink_prior: 4,
  growth_weight_milli: 350,
  growth_floor_pct: -50,
  growth_cap_pct: 100,
  seasoning_base_milli: 800,
  seasoning_range_milli: 350,
  seasoning_days: 730,
  seasoning_unknown_milli: 950,
  breadth_step_milli: 20,
  breadth_max_steps: 5,
  launch_haircut_milli: 850,
};

/** The model's version label: the dashboard names it and the board rows carry it. */
export const MODEL_VERSION = 'compmark-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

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
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    version: string;
    category_multiple: number;
    category_comps: number;
    growth_pct: number;
    growth_multiplier: number;
    seasoning_multiplier: number;
    breadth_multiplier: number;
    launch_haircut: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one board row: everything the page renders, farm plan included. */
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
  watchlist: boolean;
  implied_value_usd: number;
  category_multiple: number;
  category_comps: number;
  growth_multiplier: number;
  seasoning_multiplier: number;
  breadth_multiplier: number;
  farm_steps: string[];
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
  ratio: number | null;
}

/** Everything the dashboard needs: the board, the live set, the comparables table, and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_multiple: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  categories: { category: string; comps: number; multiple: number }[];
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

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Exchange names a protocol may not begin with: its "launch" would be the exchange's, not its own. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Categories that are a product of another protocol's token, not a launch of their own: a bridge's
 * TVL is other chains' assets in transit (WBTC is Bitcoin on Ethereum, not a protocol awaiting a
 * launch), and a liquid staking or restaking product is a traded token in a staking wrapper. The
 * board applies the snapshot watchlist's own product test at every size, not only above its floor. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);

/**
 * Whether a protocol is one the board may rank: pre-token, not an exchange product, not a versioned
 * pool of another protocol, not a bridged/staked product category, and not itself a wrapped/staked
 * wrapper of a token that already trades (a name carrying the whole word wrapped, staked or
 * staking is a wrapper product, not a launch).
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category === 'CEX') return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((e) => p.name === e || p.name.startsWith(`${e} `))) return false;
  return true;
}

// ---------------------------------------------------------------- comparables

/** The median of a non-empty ascending list of milli-unit integers. */
function medianMilli(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

/** The comparable-market table the model prices from: one multiple per category, in milli-units. */
export interface CompTable {
  global_milli: number;
  byCategory: Map<string, { milli: number; comps: number }>;
}

/**
 * Build the comparable table from the snapshot's live-token protocols: winsorised mcap/TVL ratios,
 * category medians shrunk toward the global median with the model's prior weight.
 */
export function compTable(snapshot: Snapshot, model: ModelConstants = MODEL): CompTable {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const milli = Math.min(model.ratio_cap_milli, Math.max(model.ratio_floor_milli, Math.round((p.mcap_usd * 1000) / p.tvl_usd)));
    all.push(milli);
    const key = p.category ?? '';
    const list = ratiosByCategory.get(key);
    if (list === undefined) ratiosByCategory.set(key, [milli]);
    else list.push(milli);
  }
  all.sort((a, b) => a - b);
  const globalMilli = all.length > 0 ? medianMilli(all) : 250;
  const byCategory = new Map<string, { milli: number; comps: number }>();
  for (const [key, list] of ratiosByCategory) {
    list.sort((a, b) => a - b);
    const med = medianMilli(list);
    const milli = Math.round((list.length * med + model.shrink_prior * globalMilli) / (list.length + model.shrink_prior));
    byCategory.set(key, { milli, comps: list.length });
  }
  return { global_milli: globalMilli, byCategory };
}

/** The multiple and comp count one protocol's category carries (global fallback when it has none). */
function multipleFor(table: CompTable, category: string | null): { milli: number; comps: number } {
  const hit = table.byCategory.get(category ?? '');
  return hit === undefined ? { milli: table.global_milli, comps: 0 } : hit;
}

// ---------------------------------------------------------------- the value model

/** The multipliers and the implied value one protocol gets under `model`. All milli-units. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  table: CompTable,
  model: ModelConstants = MODEL,
): { implied: number; multMilli: number; comps: number; growthPct: number; growthMilli: number; seasoningMilli: number; breadthMilli: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const { milli: multMilli, comps } = multipleFor(table, protocol.category);
  const rawGrowth = typeof protocol.change_7d === 'number' && Number.isFinite(protocol.change_7d) ? protocol.change_7d : 0;
  const growthPct = Math.min(model.growth_cap_pct, Math.max(model.growth_floor_pct, rawGrowth));
  const growthMilli = 1000 + Math.round((growthPct * model.growth_weight_milli) / 100);
  const seasoningMilli =
    age === null
      ? model.seasoning_unknown_milli
      : model.seasoning_base_milli + Math.round((Math.min(age, model.seasoning_days) / model.seasoning_days) * model.seasoning_range_milli);
  const breadthMilli = 1000 + model.breadth_step_milli * Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_max_steps);
  // Apply one multiplier at a time, rounding at each step: exact integer arithmetic, no float drift.
  let v = protocol.tvl_usd;
  v = Math.round((v * multMilli) / 1000);
  v = Math.round((v * growthMilli) / 1000);
  v = Math.round((v * seasoningMilli) / 1000);
  v = Math.round((v * breadthMilli) / 1000);
  v = Math.round((v * model.launch_haircut_milli) / 1000);
  return { implied: Math.max(1, v), multMilli, comps, growthPct, growthMilli, seasoningMilli, breadthMilli, age };
}

// ---------------------------------------------------------------- farm plans

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 250_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** A week's gas budget phrase, from the chains the protocol runs on: mainnet is dear, L2s are not. */
function gasFor(p: SnapshotProtocol): string {
  const onlyMainnet = p.chains.length > 0 && p.chains.every((c) => c === 'Ethereum');
  return onlyMainnet ? 'about $12 of ETH for gas' : 'about $2 of gas on its cheaper chains';
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 60;
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** The category's core action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it so both sides of the market see your wallet.`;
  if (c.includes('dex') || c.includes('liquidity')) return `Provide $${capital} split between USDC and the pool's paired asset in ${name}'s main pool on ${chain}, and keep the LP position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC through ${name} to ${chain}, then use the bridged funds in one app on the far side.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the liquid receipt token in the same wallet.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position you can hold for weeks.`;
  if (c.includes('prediction')) return `Fund $${capital} and take one position in a long-dated market on ${name} rather than a market that settles this week.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Deposit $${capital} into one of ${name}'s curated vaults on ${chain} and keep the vault shares untouched.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it in the farming wallet.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield asset on ${chain} and hold it past the next yield distribution.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and let the policy run to its full term.`;
  if (c.includes('yield') || c.includes('farm')) return `Deposit $${capital} of USDC into ${name}'s main yield position on ${chain} and leave the position compounding.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open and untouched.`;
}

/** The category's second qualifying action: a different verb, so the wallet reads as a user, not a bot. */
function secondActionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp')) return `Repay part of the borrow and borrow again once, so the wallet shows a full lend-borrow-repay cycle on ${name}.`;
  if (c.includes('dex')) return `Make two small swaps through ${name}'s own interface on ${chain} in different weeks, separate from the liquidity deposit.`;
  if (c.includes('bridge')) return `Bridge a small amount back through ${name} once, so the wallet shows traffic in both directions.`;
  if (c.includes('staking') || c.includes('restak')) return `Claim the staking rewards once and restake them through ${name}, so the wallet shows a rewards cycle.`;
  if (c.includes('governance')) return `Vote on one live governance proposal in ${name}'s forum or snapshot space and keep the vote receipt.`;
  return `Use one second feature of ${name} on ${chain} - a different pool, vault or market than the first position - in a separate week.`;
}

/** The category's own risk, named plainly: the step a slogan would leave out. */
function riskFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Watch the health factor weekly: if it drifts toward liquidation, top up collateral or repay - a liquidation ends the farm and the position.`;
  if (c.includes('dex') || c.includes('liquidity')) return `Expect impermanent loss if the paired asset runs: size the position so a 20% divergence still leaves the farm worth holding.`;
  if (c.includes('bridge')) return `Bridges are the most-hacked contracts in the snapshot: move the position in two tranches and never park more than the farm needs.`;
  if (c.includes('staking') || c.includes('restak')) return `Note the unbonding period before you stake: if ${name} announces a snapshot, locked funds may miss the window to react.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Keep leverage at 1x and the hedge on: a margin call closes the position and the farm history with it.`;
  if (c.includes('rwa')) return `The yield asset depends on an off-chain issuer: keep the position sized so an issuer freeze is a lesson, not a loss.`;
  return `The position lives in unaudited-by-you smart contracts: never farm with more than you can leave locked for the full hold.`;
}

/** A step as one string, held inside the gate's 20..600 trimmed characters. */
function stepText(s: string): string {
  let out = s.trim();
  if (out.length > 600) out = `${out.slice(0, 596)}...`;
  if (out.length < 20) out = `${out} Keep the position and check the protocol's own page weekly.`;
  return out;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time, derived from the
 * protocol's own record (category, chains, TVL, age) - never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(p);
  const chainNote = p.chains.length > 1 ? ` It runs on ${p.chains.length} chains; farm it on ${chain} where your wallet already is.` : '';
  return [
    stepText(`Set up a fresh wallet for ${p.name} alone, fund it from your main wallet, and keep its seed phrase offline on paper. Cost: ${gas} for the funding transaction. Time: 10 minutes.`),
    stepText(`${actionFor(p, capital, chain)} Cost: $${capital} of capital and ${gas}. Time: 20 minutes to set up.`),
    stepText(`${secondActionFor(p, chain)} Cost: ${gas} for the extra transactions. Time: 15 minutes, in a later week than the first position.`),
    stepText(`Repeat one small qualifying action every week - a deposit top-up, a swap, a claim or a vote - so the wallet shows a living user across the whole window.${chainNote} Cost: ${gas} a week. Time: 10 minutes a week.`),
    stepText(`Hold the position for at least ${hold} days so the activity spans more than one points snapshot. ${riskFor(p)} Cost: the $${capital} stays in the position. Time: ${hold} days.`),
    stepText(`Check ${p.name}'s official site and its verified social account for a points or rewards page; claim only from a link the protocol itself publishes, and never pay a fee to claim. Cost: nothing to check. Time: 10 minutes a week.`),
    stepText(`Log the wallet, dates, amounts and transaction hashes in a farm diary, and set the exit rule now: if a token launches, claim from the official link only, then unwind half the position in the first week. Cost: nothing but the log. Time: 15 minutes to set up, 5 minutes a week.`),
  ];
}

// ---------------------------------------------------------------- the board

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/**
 * The protocols the board ranks, strongest first, with ranks 1..n: every watchlist slug (the floor,
 * never gambled on a filter - a watchlist protocol is included even if a board rule would skip it),
 * plus every other rankable pre-token protocol in the snapshot.
 */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const table = compTable(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const watch = new Set(snapshot.watchlist);
  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, snapshot.as_of, table, model) }));
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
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
    watchlist: watch.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      version: MODEL_VERSION,
      category_multiple: s.multMilli / 1000,
      category_comps: s.comps,
      growth_pct: s.growthPct,
      growth_multiplier: s.growthMilli / 1000,
      seasoning_multiplier: s.seasoningMilli / 1000,
      breadth_multiplier: s.breadthMilli / 1000,
      launch_haircut: model.launch_haircut_milli / 1000,
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      ratio: p.mcap_usd !== null && p.tvl_usd > 0 ? Math.round((p.mcap_usd / p.tvl_usd) * 1000) / 1000 : null,
    }));
}

/** A board row's form for data.js: everything the dashboard renders, farm plan included. */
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
    watchlist: row.watchlist,
    implied_value_usd: row.implied_value_usd,
    category_multiple: row.model.category_multiple,
    category_comps: row.model.category_comps,
    growth_multiplier: row.model.growth_multiplier,
    seasoning_multiplier: row.model.seasoning_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const table = compTable(snapshot, model);
  const early = board.filter((r) => !r.watchlist).length;
  const categories = [...table.byCategory.entries()]
    .map(([category, v]) => ({ category: category === '' ? 'Uncategorised' : category, comps: v.comps, multiple: v.milli / 1000 }))
    .sort((a, b) => b.comps - a.comps || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_multiple: table.global_milli / 1000,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    categories,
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
  if (board.length < 100 || board.length > 4000) return `the board has ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board repeats a slug';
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
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} trimmed characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
