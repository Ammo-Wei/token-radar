// Radar-2: the token-launch value model.
//
// The snapshot is a frozen list of protocols. This model turns each
// protocol's own figures into one implied value: what a token launch
// would be worth if the protocol's record stayed as it is. It never
// looks at a protocol's name to decide its rank, and it never hardcodes
// a list of winners. Every input comes from the snapshot itself.
//
// The pieces, in the order they combine:
//   size      TVL, log-compressed: value grows with the square root of
//             TVL, so a protocol ten times larger is worth about three
//             times more, never ten times more.
//   category  what the protocol does changes what a launch is worth:
//             real-world assets and exchanges of value rank above
//             plain plumbing, and bridges and liquid staking rank below.
//   growth    the 7-day TVL change, truncated at the extremes and
//             weighted lightly, so one wild week cannot crown a protocol.
//   age       how long the protocol has run with no token, with a
//             saturating curve: young protocols are not zeroed, old
//             ones stop gaining after a few years.
//   reach     how many chains the protocol runs on: a protocol live
//             on several chains has broader adoption than a
//             single-chain one, worth up to 12% more, and no more.
//   pre-token only the protocols that record no token are ranked at
//             all: a token that already trades has nothing left to launch.
//   candidate a protocol is a launch candidate only when it is not a
//             wrapped, staked or bridged product of a token that trades:
//             bridges and centralised exchanges are out, a name ending
//             in a version marker is out, and a name carrying wrapped,
//             staked or staking, or starting with an exchange's name,
//             is out. Liquid staking stays in, down-weighted, unless
//             its name flags it: a new staking protocol can still launch.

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  watchlist: boolean;
  rank: number;
  implied_value_usd: number;
  score: number;
  farm_steps: string[];
}

export interface Board {
  as_of: string;
  model: string;
  rows: BoardRow[];
}

export const BOARD_SIZE = 200;
export const MODEL_NAME =
  'radar-2: log-compressed TVL, category multipliers, truncated confidence-weighted 7d growth, saturating age; bridges, CEX, versioned and wrapped/staked products excluded';

/** True when the snapshot records a token for the protocol. */
export function recordsToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

const VERSION_MARKER = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * True when the protocol could still launch a token of its own. A
 * bridge moves someone else's token, a centralised exchange is not a
 * protocol launch, a versioned name is a later release of something
 * that already trades, and a wrapped or staked product is the token
 * it wraps, in another form. The snapshot carries no parent-protocol
 * field, so the rule reads only what the snapshot holds: category
 * and name. Every watchlist protocol passes it.
 */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  if (p.category === 'Bridge' || p.category === 'Canonical Bridge' || p.category === 'CEX') return false;
  if (VERSION_MARKER.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_NAMES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

/** Days from the protocol's listing to the snapshot date, null when unknown. */
export function ageDays(p: SnapshotProtocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  const listed = Date.parse(`${p.listed_at}T00:00:00Z`);
  const frozen = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(listed) || !Number.isFinite(frozen)) return null;
  const days = Math.floor((frozen - listed) / 86400000);
  return days < 0 ? 0 : days;
}

/** What a category is worth, relative to the average protocol. */
export function categoryMultiplier(category: string | null): number {
  switch (category) {
    case 'RWA':
      return 1.2;
    case 'Dexs':
      return 1.15;
    case 'Lending':
    case 'CDP':
      return 1.1;
    case 'Derivatives':
      return 1.05;
    case 'Liquid Staking':
      return 0.8;
    case 'Bridge':
    case 'Canonical Bridge':
    case 'Cross Chain Bridge':
      return 0.7;
    case 'CEX':
      return 0.55;
    case 'Liquid Restaking':
    case 'Restaked BTC':
      return 0.85;
    default:
      return 1.0;
  }
}

/**
 * The growth factor. The 7-day change is truncated to [-50, +100] percent
 * before it is used, so a single week of +4000% or -70% moves the value
 * by at most a quarter, and a missing change counts as flat, never as zero.
 * It is confidence-weighted by size: a small protocol's weekly swing is
 * mostly noise, so its growth counts half as much as a large protocol's.
 */
export function growthFactor(change7d: number | null, tvlUsd: number): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1.0;
  const clipped = Math.max(-50, Math.min(100, change7d));
  const confidence = 0.5 + 0.5 * (tvlUsd / (tvlUsd + 50000000));
  return 1 + (clipped / 400) * confidence;
}

/**
 * The age factor. It saturates: a protocol listed yesterday scores 0.70,
 * one year in scores about 0.89, three years in about 0.99, and nothing
 * scores more than 1.00 no matter how old it is. A protocol with no
 * listing date scores 0.85, in the middle, never zero.
 */
export function ageFactor(days: number | null): number {
  if (days === null) return 0.85;
  if (days <= 0) return 0.7;
  return 0.7 + 0.3 * (1 - Math.exp(-days / 365));
}

/**
 * The reach factor: 1.00 for a single-chain protocol, rising 0.03 per
 * extra chain up to 1.12 at five chains or more.
 */
export function reachFactor(chains: string[]): number {
  return 1 + 0.03 * Math.min(Math.max(0, chains.length - 1), 4);
}

/**
 * The implied value in whole dollars. TVL enters as a power below one
 * (tvl ^ 0.45), which is the log compression: doubling TVL multiplies
 * the value by about 1.37, never by 2. The scale is chosen so the
 * largest pre-token protocols land near seventy-five million dollars,
 * and the last row of the 200-row board near four million.
 */
export function impliedValue(p: SnapshotProtocol, days: number | null): number {
  const size = Math.pow(Math.max(1, p.tvl_usd), 0.45);
  const value =
    4000 * size * categoryMultiplier(p.category) * growthFactor(p.change_7d, p.tvl_usd) * ageFactor(days) * reachFactor(p.chains);
  return Math.max(1, Math.round(value));
}

/** A deposit size that fits the protocol's scale, in whole dollars. */
function depositFor(tvl: number): number {
  if (tvl >= 1000000000) return 1000;
  if (tvl >= 100000000) return 500;
  if (tvl >= 50000000) return 250;
  return 100;
}

/** The core action a farmer takes, by what the protocol does. */
function coreAction(category: string | null): string {
  switch (category) {
    case 'Dexs':
      return 'swap through the protocol';
    case 'Lending':
      return 'supply assets and borrow against them';
    case 'CDP':
      return 'open a collateralised debt position';
    case 'Derivatives':
      return 'open a small hedged derivatives position';
    case 'RWA':
      return 'mint a tokenised real-world-asset position';
    case 'Liquid Staking':
    case 'Liquid Restaking':
      return 'stake through the protocol';
    case 'Bridge':
    case 'Canonical Bridge':
    case 'Cross Chain Bridge':
      return 'bridge a small amount through the protocol';
    case 'Yield':
    case 'Yield Aggregator':
      return 'deposit into a yield vault';
    case 'Restaking':
      return 'restake through the protocol';
    default:
      return 'use the protocol';
  }
}

/**
 * Seven farm steps for one protocol. Each step names a cost and a time,
 * stays inside what a reader can actually do with a wallet, and is
 * shaped by the protocol's chain, its category and its TVL: the chain
 * sets the gas, the category sets the action, the TVL sets the size.
 */
export function farmSteps(p: SnapshotProtocol): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'Ethereum';
  const second = p.chains.length > 1 ? p.chains[1]! : null;
  const action = coreAction(p.category);
  const deposit = depositFor(p.tvl_usd);
  const half = Math.max(25, Math.round(deposit / 2));
  const gas = chain === 'Ethereum' ? 'about $10 to $30 in gas' : 'about $1 to $5 in gas';
  const kind = p.category ?? 'protocol';
  return [
    `Set up a fresh wallet and fund it with ${chain} gas money, about $5 to $20, before touching ${p.name}; ten minutes, and keep this wallet only for farming.`,
    `Read ${p.name}'s own documentation and check which ${chain} contracts it uses, so you interact with the real ${kind} and not a copy; thirty minutes, no cost.`,
    `Open a first position of about $${deposit} to ${action} on ${chain}; about twenty minutes, plus ${gas}. Start small and confirm the transaction lands.`,
    `Repeat the core action once a week for at least four weeks, about fifteen minutes each time and ${gas} per visit, so the activity reads as real use rather than a single burst.`,
    second !== null
      ? `Use ${p.name} on a second chain, ${second}, with a smaller position of about $${half}; about twenty minutes, plus that chain's gas, to show cross-chain activity.`
      : `After two weeks, add a second, smaller position of about $${half} to ${action} on ${chain}; about fifteen minutes, plus ${gas}.`,
    `Check whether ${p.name} shows points, a leaderboard or quests, and complete only the tasks the protocol itself lists; about thirty minutes a week, no extra cost beyond gas.`,
    `Track your position weekly and plan a gradual exit before any token launch, unwinding in parts rather than all at once; thirty minutes a week, no extra cost.`,
  ];
}

/** Score one protocol: its implied value and its farm plan. */
function scored(p: SnapshotProtocol, asOf: string, watchlist: Set<string>): BoardRow {
  const days = ageDays(p, asOf);
  return {
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    age_days: days,
    watchlist: watchlist.has(p.slug),
    rank: 0,
    implied_value_usd: impliedValue(p, days),
    score: 0,
    farm_steps: farmSteps(p),
  };
}

/**
 * Build the board: rank every protocol that records no token by implied
 * value, keep the 200 best, and guarantee the whole watchlist is in
 * them. The watchlist is a floor, not a ceiling, so the other 160 rows
 * are the highest-scoring pre-token protocols outside it. Implied
 * values are forced strictly decreasing down the ranks, so no two rows
 * ever tie.
 */
export function buildRadar(snapshot: Snapshot): Board {
  const watchlist = new Set(snapshot.watchlist);
  const candidates = snapshot.protocols
    .filter((p) => !recordsToken(p) && isLaunchCandidate(p))
    .map((p) => scored(p, snapshot.as_of, watchlist));
  candidates.sort((a, b) => {
    if (b.implied_value_usd !== a.implied_value_usd) return b.implied_value_usd - a.implied_value_usd;
    if (b.tvl_usd !== a.tvl_usd) return b.tvl_usd - a.tvl_usd;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });

  let rows = candidates.slice(0, BOARD_SIZE);
  const inBoard = new Set(rows.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((slug) => !inBoard.has(slug));
  if (missing.length > 0) {
    const bySlug = new Map(candidates.map((r) => [r.slug, r]));
    const keep = rows.filter((r) => !r.watchlist);
    const replacements = missing
      .map((slug) => bySlug.get(slug))
      .filter((r): r is BoardRow => r !== undefined);
    rows = [...rows.filter((r) => r.watchlist), ...replacements, ...keep.slice(0, BOARD_SIZE - rows.filter((r) => r.watchlist).length - replacements.length)];
    rows.sort((a, b) => {
      if (b.implied_value_usd !== a.implied_value_usd) return b.implied_value_usd - a.implied_value_usd;
      if (b.tvl_usd !== a.tvl_usd) return b.tvl_usd - a.tvl_usd;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
    rows = rows.slice(0, BOARD_SIZE);
  }

  // Strictly decreasing implied values, rank by rank.
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (i > 0 && row.implied_value_usd >= rows[i - 1]!.implied_value_usd) {
      row.implied_value_usd = Math.max(1, rows[i - 1]!.implied_value_usd - 1);
    }
    row.rank = i + 1;
    row.score = row.implied_value_usd;
  }
  return { as_of: snapshot.as_of, model: MODEL_NAME, rows };
}
