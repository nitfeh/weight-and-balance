import {
  findBasicOperatingWeight,
  resolveWeightLimits,
} from '@/aircraft-profile.js';
import { assertCategory } from '@/assertions.js';
import { findEnvelopeMaxWeight } from '@/cg-envelope.js';
import { hasCargoHook } from '@/external-load.js';
import { findFuelPlanProblems, resolveFuelPlan } from '@/fuel-plan.js';
import { findLateralEnvelopeMaxWeight } from '@/lateral-envelope.js';
import {
  type LoadingPhaseName,
  type LoadingPhases,
  findLoadingPhases,
} from '@/loading-phases.js';
import { findLoadProblems } from '@/loads.js';
import {
  type AerodromeWeightCheck,
  type LoadingPhaseChecks,
  type PhaseCheck,
  checkLoadingPhases,
  isMaxWeightChecked,
} from '@/phase-checks.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Load } from '@/schemas/load.js';
import type { Loading } from '@/schemas/loading.js';
import type {
  MaximumPayloadOptions,
  RemainingPayloadOptions,
} from '@/schemas/payload.js';

/** A weight limit that caps payload: a phase's maximum weight, the maximum landing weight line, an aerodrome's maximum weight for this flight, the maximum external-load gross weight, the top of an envelope or a lateral envelope, or a cargo hook's rating. */
export type PayloadLimitName =
  | 'maxZeroFuelWeight'
  | 'maxRampWeight'
  | 'maxTakeoffWeight'
  | 'maxLandingWeight'
  | 'maxLandingWeightLine'
  | 'aerodromeMaxWeight'
  | 'maxExternalLoadGrossWeight'
  | 'envelopeMaxWeight'
  | 'lateralEnvelopeMaxWeight'
  | 'cargoHookMaxWeight';

/** A limit on a planned flight's payload: every limit but the external-load ones and the maximum landing weight line. */
export type PlanPayloadLimitName = Exclude<
  PayloadLimitName,
  'maxExternalLoadGrossWeight' | 'cargoHookMaxWeight' | 'maxLandingWeightLine'
>;

/** A phase's maximum weight, an aerodrome's maximum weight, or the maximum external-load gross weight, at one phase. `alternateIndex` marks an aerodrome's maximum weight at a destination alternate's landing. */
export interface MaxWeightLimit<
  Name extends PayloadLimitName = Exclude<
    PayloadLimitName,
    | EnvelopeTopLimit['limit']
    | MaxLandingWeightLineLimit['limit']
    | 'cargoHookMaxWeight'
  >,
> {
  limit: Name;
  phase: LoadingPhaseName;
  alternateIndex?: number;
  maxWeight: number;
}

/** The top of an envelope or a lateral envelope at one phase. `envelopeIndex` is the envelope's place in `cgEnvelopes` or `lateralEnvelopes`. */
export interface EnvelopeTopLimit {
  limit: 'envelopeMaxWeight' | 'lateralEnvelopeMaxWeight';
  phase: LoadingPhaseName;
  envelopeIndex: number;
  maxWeight: number;
}

/** The maximum landing weight line for an envelope at a landing, at the landing's CG. `envelopeIndex` is the envelope's place in `cgEnvelopes`, and `maxWeight` the line's weight that checkLoadingPhases gives for it. `alternateIndex` marks a landing at a destination alternate. */
export interface MaxLandingWeightLineLimit {
  limit: 'maxLandingWeightLine';
  phase: LoadingPhaseName;
  alternateIndex?: number;
  envelopeIndex: number;
  maxWeight: number;
}

/** A weight limit at one phase: a maximum weight or an envelope's top. */
export type PhaseLimit = MaxWeightLimit | EnvelopeTopLimit;

/** One limit on a planned flight's payload, with the payload it alone allows: its maximum weight less the fuel aboard at its phase and the operating weight. `isLimiting` marks the limits that allow the least. */
export type PayloadLimit = (
  | MaxWeightLimit<Exclude<PlanPayloadLimitName, EnvelopeTopLimit['limit']>>
  | EnvelopeTopLimit
) & {
  payload: number;
  isLimiting: boolean;
};

/** The most payload a planned flight can carry and the weight at each phase with it aboard, or with no payload when it is negative, and at each destination alternate's landing when the plan has alternates. A negative payload is how far a limit is exceeded with no payload at all. `limits` are in flight order, and within a phase the maximum weight, the aerodrome's maximum weight, then the category's envelopes and lateral envelopes in profile order; then each alternate's aerodrome maximum weight, in the plan's order. */
export interface MaximumPayload {
  payload: number;
  phaseWeights: Record<LoadingPhaseName, number>;
  alternateLandingWeights?: number[];
  limits: PayloadLimit[];
}

/** One limit on a loading, with the weight the loading can still take before it, negative when over. The room to a maximum landing weight line holds only for weight added or removed at the landing's CG. */
export type RemainingPayloadLimit = (PhaseLimit | MaxLandingWeightLineLimit) & {
  remaining: number;
  isLimiting: boolean;
};

type PlanLimit =
  | MaxWeightLimit<Exclude<PlanPayloadLimitName, EnvelopeTopLimit['limit']>>
  | EnvelopeTopLimit;

type PhaseRoom = (PhaseLimit | MaxLandingWeightLineLimit) & {
  remaining: number;
};

/** A cargo hook's rating, with the weight it can still take before it, negative when over. */
export interface CargoHookLimit {
  limit: 'cargoHookMaxWeight';
  stationId: string;
  maxWeight: number;
  remaining: number;
  isLimiting: boolean;
}

/** The weight the cargo hooks can still take, negative when over, and every limit on it. */
export interface RemainingExternalLoad {
  remaining: number;
  limits: (RemainingPayloadLimit | CargoHookLimit)[];
}

/** A loading's payload, the weight it can still take on the landing gear, negative when over, and every limit with its room, in the order of `MaximumPayload`'s limits, with the maximum external-load gross weight after each aerodrome's maximum, and at the destination's landing and then each alternate's, after its other limits, the maximum landing weight line for each envelope in the category. `externalLoad` is present on a profile with a cargo hook. A limit at a destination alternate's landing has `phase: 'landing'` and its `alternateIndex`. */
export interface RemainingPayload {
  payload: number;
  remainingPayload: number;
  limits: RemainingPayloadLimit[];
  externalLoad?: RemainingExternalLoad;
}

const phaseNames: readonly LoadingPhaseName[] = [
  'zeroFuel',
  'ramp',
  'takeoff',
  'landing',
];

const maxWeightNames = {
  zeroFuel: 'maxZeroFuelWeight',
  ramp: 'maxRampWeight',
  takeoff: 'maxTakeoffWeight',
  landing: 'maxLandingWeight',
} as const;

/**
 * Returns the most payload a planned flight can carry (FAA-H-8083-1B p. 9‑10): the least of each limit's maximum weight less the fuel aboard at its phase (ramp fuel at the ramp, takeoff fuel at takeoff, reserve fuel at landing, none at zero fuel, and at a destination alternate's landing the reserve fuel less its alternate fuel) and less the operating weight: the basic operating weight plus `aircraftItemLoads`, the loads at aircraft items holding oil or unusable fuel, which are not payload. A loading's fuel plan, as findLoadingFuelPlan gives one, is taken as it is, with its `ballastFuel` aboard at every phase, zero fuel included. The limits are the maximum zero-fuel weight when the profile has one, the maximum ramp, takeoff and landing weights, the departure's and the destination's maximum weight when the options give them, at takeoff and landing the top of each envelope and lateral envelope in the category, and each alternate's aerodrome maximum weight when it has one (ICAO Annex 6, 5.2.7). An alternate's other weight limits never cap the payload before the destination's. The payload goes inside the aircraft, so a maximum external-load gross weight never applies. CG, station and combined limits, floor loads and the maximum landing weight line are not counted: they depend on where the payload goes, which findViolations judges on the loading. On a profile with no CG envelope, the category is left out, and there are no envelope tops.
 * The figures are differences of the profile's numbers, not rounded, and a display should round them down. Rounded down or not, a loading of exactly the payload can be a unit in the last place over a limit, as any loading exactly at a limit can.
 * Throws a RangeError for an unknown equipment id, the first problem findFuelPlanProblems finds with the options' alternates, a category with no envelope, no category on a profile with CG envelopes, a profile with no CG envelope whose aircraft isCgRangeOptional says must have one, and an aircraft item load that findLoadProblems finds a problem with or that is not at an aircraft item holding oil or unusable fuel.
 */
export function findMaximumPayload(
  profile: AircraftProfile,
  {
    installedEquipmentIds,
    fuelPlan,
    category,
    aircraftItemLoads = [],
    aerodromeMaxTakeoffWeight,
    aerodromeMaxLandingWeight,
    alternates,
  }: MaximumPayloadOptions,
): MaximumPayload {
  assertCategory(profile, category);
  assertAircraftItemLoads(profile, aircraftItemLoads);
  const operatingWeight =
    findBasicOperatingWeight(profile, installedEquipmentIds).weight +
    aircraftItemLoads.reduce((sum, { weight }) => sum + weight, 0);
  const [problem] = findFuelPlanProblems(
    profile,
    fuelPlan,
    alternates === undefined ? {} : { alternates },
  );
  if (problem !== undefined) {
    throw new RangeError(`Fuel plan: ${problem.code}`);
  }
  // A loading's plan keeps its own amounts; its ballast fuel is never burned.
  const plan = 'rampFuel' in fuelPlan ? fuelPlan : resolveFuelPlan(fuelPlan);
  const ballastFuel = plan.ballastFuel ?? 0;
  const fuelAboard = {
    zeroFuel: ballastFuel,
    ramp: plan.rampFuel + ballastFuel,
    takeoff: plan.takeoffFuel + ballastFuel,
    landing: plan.reserveFuel + ballastFuel,
  };

  const planLimits = findPlanLimits(profile, category, {
    takeoff: aerodromeMaxTakeoffWeight,
    landing: aerodromeMaxLandingWeight,
  }).map((limit) => ({
    ...limit,
    payload: limit.maxWeight - fuelAboard[limit.phase] - operatingWeight,
  }));
  const alternateLimits = (alternates ?? []).flatMap(
    (
      { alternateFuel, aerodromeMaxLandingWeight: maxWeight },
      alternateIndex,
    ) =>
      maxWeight === undefined
        ? []
        : [
            {
              limit: 'aerodromeMaxWeight' as const,
              phase: 'landing' as const,
              alternateIndex,
              maxWeight,
              payload:
                maxWeight -
                (plan.reserveFuel - alternateFuel + ballastFuel) -
                operatingWeight,
            },
          ],
  );
  const limits = [...planLimits, ...alternateLimits];
  const payload = Math.min(...limits.map((limit) => limit.payload));

  const zeroFuel = operatingWeight + ballastFuel + Math.max(payload, 0);
  const ramp = zeroFuel + plan.rampFuel;
  const takeoff = ramp - plan.startAndTaxiFuel;
  const landing = takeoff - plan.tripFuel;
  return {
    payload,
    phaseWeights: { zeroFuel, ramp, takeoff, landing },
    ...(alternates && {
      alternateLandingWeights: alternates.map(
        ({ alternateFuel }) => landing - alternateFuel,
      ),
    }),
    limits: limits.map((limit) => ({
      ...limit,
      isLimiting: limit.payload === payload,
    })),
  };
}

/**
 * Returns a loading's payload, every load but those at aircraft items holding oil or unusable fuel, and the weight it can still take on the landing gear before a limit, negative when over: the least of each phase's weight margin to its maximum (zero fuel only with a maximum zero-fuel weight), at takeoff and landing with an external load the margin to the maximum external-load gross weight, and the weight margin to the top of each envelope and lateral envelope in the category that checkLoadingPhases gives at takeoff and landing. The margins are checkLoadingPhases' own, so the room is negative exactly when a weight check fails. On a profile with a maximum landing weight line, `limits` also has the room to the line for each envelope in the category at each landing, which holds only for weight added or removed at the landing's CG, since the line moves with the CG; it is left out of `remainingPayload` and never limiting. Ballast fuel is in the zero fuel weight, so it takes room without being payload.
 * On a profile with a cargo hook, `externalLoad` is the weight the hooks can still take. The hooks' room is the sum of each hook's rating less its loads, or the most a hook is over its rating. With a maximum external-load gross weight, its `remaining` is the least of the hooks' room, the gross maximum less the takeoff and the landing weight, and an envelope's or lateral envelope's top below the phase's maximum weight less the phase's weight. Without one, the hook load is on the landing gear, so its `remaining` is the least of the hooks' room and `remainingPayload`, and its limits are the hooks' ratings alone.
 * CG, combined limits, floor loads and the maximums of stations other than cargo hooks are not counted: findViolations judges them. The figures are not rounded, and a display should round them down. Rounded down or not, a loading that fills the room exactly can be a unit in the last place over a limit.
 * On a profile with no CG envelope, the category is left out, and the limits are the weight limits alone: lateral envelopes are left out too.
 * Throws a RangeError for any problem findLoadingPhases or checkLoadingPhases throws for, for a category with no envelope, for no category on a profile with CG envelopes, and for a profile with no CG envelope whose aircraft isCgRangeOptional says must have one.
 */
export function findRemainingPayload(
  profile: AircraftProfile,
  loading: Loading,
  { category }: RemainingPayloadOptions = {},
): RemainingPayload {
  assertCategory(profile, category);
  const phases = findLoadingPhases(profile, loading);
  const checks = checkLoadingPhases(profile, phases);

  const limits = findLoadingLimits(profile, checks, category);
  const remainingPayload = Math.min(
    ...limits
      .filter(({ limit }) => limit !== 'maxLandingWeightLine')
      .map(({ remaining }) => remaining),
  );
  const result: RemainingPayload = {
    payload: sumPayload(profile, loading),
    remainingPayload,
    limits: limits.map((limit) => ({
      ...limit,
      isLimiting:
        limit.limit !== 'maxLandingWeightLine' &&
        limit.remaining === remainingPayload,
    })),
  };

  if (hasCargoHook(profile)) {
    result.externalLoad = findRemainingExternalLoad(
      profile,
      loading,
      phases,
      checks,
      category,
      remainingPayload,
    );
  }
  return result;
}

function assertAircraftItemLoads(
  profile: AircraftProfile,
  loads: readonly Load[],
): void {
  const [problem] = findLoadProblems(profile, loads);
  if (problem !== undefined) {
    throw new RangeError(
      `Aircraft item load ${problem.loadIndex} at "${problem.stationId}": ${problem.code}`,
    );
  }
  const contentsStationIds = findContentsStationIds(profile);
  loads.forEach(({ stationId }, loadIndex) => {
    if (!contentsStationIds.has(stationId)) {
      throw new RangeError(
        `Aircraft item load ${loadIndex} at "${stationId}" is not at an aircraft item holding oil or unusable fuel`,
      );
    }
  });
}

function findPlanLimits(
  profile: AircraftProfile,
  category: string | undefined,
  aerodromeMaxWeights: {
    takeoff?: number | undefined;
    landing?: number | undefined;
  },
): PlanLimit[] {
  const maxWeights = resolveWeightLimits(profile);
  const limits: PlanLimit[] = [];
  for (const phase of phaseNames) {
    if (isMaxWeightChecked(profile, phase)) {
      const limit = maxWeightNames[phase];
      limits.push({ limit, phase, maxWeight: maxWeights[limit] });
    }
    if (phase === 'takeoff' || phase === 'landing') {
      const aerodromeMaxWeight = aerodromeMaxWeights[phase];
      if (aerodromeMaxWeight !== undefined) {
        limits.push({
          limit: 'aerodromeMaxWeight',
          phase,
          maxWeight: aerodromeMaxWeight,
        });
      }
      limits.push(...findEnvelopeTops(profile, category, phase));
    }
  }
  return limits;
}

function findEnvelopeTops(
  profile: AircraftProfile,
  category: string | undefined,
  phase: LoadingPhaseName,
): EnvelopeTopLimit[] {
  const tops: EnvelopeTopLimit[] = [];
  profile.cgEnvelopes.forEach((envelope, envelopeIndex) => {
    if (envelope.category === category) {
      tops.push({
        limit: 'envelopeMaxWeight',
        phase,
        envelopeIndex,
        maxWeight: findEnvelopeMaxWeight(envelope),
      });
    }
  });
  (profile.lateralEnvelopes ?? []).forEach((envelope, envelopeIndex) => {
    if (envelope.category === category) {
      tops.push({
        limit: 'lateralEnvelopeMaxWeight',
        phase,
        envelopeIndex,
        maxWeight: findLateralEnvelopeMaxWeight(envelope),
      });
    }
  });
  return tops;
}

function findLoadingLimits(
  profile: AircraftProfile,
  checks: LoadingPhaseChecks,
  category: string | undefined,
): PhaseRoom[] {
  const limits: PhaseRoom[] = [];
  for (const phase of phaseNames) {
    const check = checks[phase];
    if (isMaxWeightChecked(profile, phase)) {
      limits.push({
        limit: maxWeightNames[phase],
        phase,
        maxWeight: check.maxWeight,
        remaining: check.weightMargin,
      });
    }
    if (phase !== 'takeoff' && phase !== 'landing') {
      continue;
    }
    if (check.aerodrome !== undefined) {
      limits.push({
        limit: 'aerodromeMaxWeight',
        phase,
        maxWeight: check.aerodrome.maxWeight,
        remaining: check.aerodrome.weightMargin,
      });
    }
    if (check.externalLoad !== undefined) {
      limits.push({
        limit: 'maxExternalLoadGrossWeight',
        phase,
        maxWeight: check.externalLoad.maxGrossWeight,
        remaining: check.externalLoad.grossWeightMargin,
      });
    }
    for (const top of findEnvelopeTops(profile, category, phase)) {
      const envelopeCheck =
        top.limit === 'envelopeMaxWeight'
          ? check.envelopes[top.envelopeIndex]
          : check.lateralEnvelopes?.[top.envelopeIndex];
      if (envelopeCheck?.weightMargin !== undefined) {
        limits.push({ ...top, remaining: envelopeCheck.weightMargin });
      }
    }
    limits.push(...findLineLimits(check, category));
  }
  (checks.alternateLandings ?? []).forEach((alternate, alternateIndex) => {
    if (alternate.aerodrome !== undefined) {
      limits.push(
        toAlternateAerodromeLimit(alternate.aerodrome, alternateIndex),
      );
    }
    limits.push(...findLineLimits(alternate, category, alternateIndex));
  });
  return limits;
}

/** The room to the maximum landing weight line for each envelope in the category, at a landing that has the line's checks. */
function findLineLimits(
  check: Pick<PhaseCheck, 'maxLandingWeightLines'>,
  category: string | undefined,
  alternateIndex?: number,
): PhaseRoom[] {
  return (check.maxLandingWeightLines ?? [])
    .filter((line) => line.category === category)
    .map(({ envelopeIndex, maxWeight, weightMargin }) => ({
      limit: 'maxLandingWeightLine' as const,
      phase: 'landing' as const,
      ...(alternateIndex !== undefined && { alternateIndex }),
      envelopeIndex,
      maxWeight,
      remaining: weightMargin,
    }));
}

/** Each destination alternate's aerodrome maximum weight with the room to it, when the loading gives one. */
function findAlternateAerodromeLimits(checks: LoadingPhaseChecks): PhaseRoom[] {
  return (checks.alternateLandings ?? []).flatMap(
    ({ aerodrome }, alternateIndex) =>
      aerodrome === undefined
        ? []
        : [toAlternateAerodromeLimit(aerodrome, alternateIndex)],
  );
}

function toAlternateAerodromeLimit(
  aerodrome: AerodromeWeightCheck,
  alternateIndex: number,
): PhaseRoom {
  return {
    limit: 'aerodromeMaxWeight',
    phase: 'landing',
    alternateIndex,
    maxWeight: aerodrome.maxWeight,
    remaining: aerodrome.weightMargin,
  };
}

function findRemainingExternalLoad(
  profile: AircraftProfile,
  loading: Loading,
  phases: LoadingPhases,
  checks: LoadingPhaseChecks,
  category: string | undefined,
  remainingPayload: number,
): RemainingExternalLoad {
  const maxGrossWeight = profile.maxExternalLoadGrossWeight;
  const phaseLimits: PhaseRoom[] = [];
  if (maxGrossWeight !== undefined) {
    for (const phase of ['takeoff', 'landing'] as const) {
      const { weight } = phases[phase];
      const aerodrome = checks[phase].aerodrome;
      if (aerodrome !== undefined) {
        phaseLimits.push({
          limit: 'aerodromeMaxWeight',
          phase,
          maxWeight: aerodrome.maxWeight,
          remaining: aerodrome.weightMargin,
        });
      }
      phaseLimits.push({
        limit: 'maxExternalLoadGrossWeight',
        phase,
        maxWeight: maxGrossWeight,
        remaining: maxGrossWeight - weight,
      });
      for (const top of findEnvelopeTops(profile, category, phase)) {
        if (top.maxWeight < checks[phase].maxWeight) {
          phaseLimits.push({ ...top, remaining: top.maxWeight - weight });
        }
      }
    }
    phaseLimits.push(...findAlternateAerodromeLimits(checks));
  }

  const hookLimits = profile.stations.flatMap((station) =>
    station.type === 'cargoHook'
      ? [
          {
            limit: 'cargoHookMaxWeight' as const,
            stationId: station.id,
            maxWeight: station.maxWeight,
            remaining:
              station.maxWeight -
              loading.loads
                .filter(({ stationId }) => stationId === station.id)
                .reduce((sum, { weight }) => sum + weight, 0),
          },
        ]
      : [],
  );
  const hookRooms = hookLimits.map(({ remaining }) => remaining);
  const isAnyHookOver = hookRooms.some((room) => room < 0);
  const hooksRoom = isAnyHookOver
    ? Math.min(...hookRooms)
    : hookRooms.reduce((sum, room) => sum + room, 0);

  const remaining = Math.min(
    maxGrossWeight === undefined
      ? remainingPayload
      : Math.min(...phaseLimits.map((limit) => limit.remaining)),
    hooksRoom,
  );
  return {
    remaining,
    limits: [
      ...phaseLimits.map((limit) => ({
        ...limit,
        isLimiting: limit.remaining === remaining,
      })),
      ...hookLimits.map((limit) => ({
        ...limit,
        isLimiting:
          hooksRoom === remaining &&
          (!isAnyHookOver || limit.remaining === remaining),
      })),
    ],
  };
}

function sumPayload(profile: AircraftProfile, loading: Loading): number {
  const holdsContents = findContentsStationIds(profile);
  return loading.loads
    .filter(({ stationId }) => !holdsContents.has(stationId))
    .reduce((sum, { weight }) => sum + weight, 0);
}

function findContentsStationIds(profile: AircraftProfile): Set<string> {
  return new Set(
    profile.stations
      .filter(
        (station) =>
          station.type === 'aircraftItem' && station.contents !== undefined,
      )
      .map(({ id }) => id),
  );
}
