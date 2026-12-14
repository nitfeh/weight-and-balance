import { assertCategory } from '@/assertions.js';
import { findPathPoints } from '@/cg-path-stretches.js';
import type { CgPathPoint } from '@/cg-path.js';
import { findWeightOnLandingGear } from '@/external-load.js';
import { findLoadingPhases } from '@/loading-phases.js';
import { checkLoadingPhases } from '@/phase-checks.js';
import { findQuadraticRoots } from '@/quadratic.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { FuelBurnBeforeLandingOptions } from '@/schemas/fuel-burn-before-landing.js';
import type { Loading } from '@/schemas/loading.js';

/** Every point from takeoff to the planned landing meets the landing weight limits. */
export interface LandableAtTakeoff {
  status: 'landableAtTakeoff';
}

/** The least fuel to burn after takeoff, `fuelBurned`, after which every point to the planned landing meets the landing weight limits. `fuelUsed` is that fuel plus the start and taxi fuel, as the CG path counts it. A loading meets them burning `fuelBurned`, and burning `fuelUsed` less the start and taxi fuel unless `fuelBurned` is the planned burn. `isLandableAtTakeoff` is whether the takeoff itself meets them: a landing right after takeoff can be within the limits though a later point before `fuelBurned` is not. */
export interface FuelBurnFound {
  status: 'found';
  fuelBurned: number;
  fuelUsed: number;
  isLandableAtTakeoff: boolean;
}

/** The planned landing itself is over a landing weight limit. */
export interface LandingNotReached {
  status: 'notReached';
}

/** How much fuel a flight burns before it can land. */
export type FuelBurnBeforeLanding =
  LandableAtTakeoff | FuelBurnFound | LandingNotReached;

/**
 * Returns the least fuel burned after takeoff after which every point to the planned landing meets the landing weight limits as checkLoadingPhases checks them at landing: the maximum landing weight, on the weight on the landing gear, and on a profile with a maximum landing weight line, the line for each of the category's envelopes. Fuel burns as findLoadingPhases burns it, along the CG path.
 * Destination alternates are ignored: neither their landings nor a problem with them count. The destination's aerodrome maximum landing weight is left out too. CG limits in flight are checkCgPath's.
 * On a profile with no CG envelope, the category is left out, and the only limit is the maximum landing weight.
 * Throws a RangeError when the profile has no envelope in the category, when no category is given on a profile with CG envelopes, on a profile with no CG envelope whose aircraft isCgRangeOptional says must have one, and for any problem findCgPath throws for on the loading without its destination alternates.
 */
export function findFuelBurnBeforeLanding(
  profile: AircraftProfile,
  loading: Loading,
  { category }: FuelBurnBeforeLandingOptions = {},
): FuelBurnBeforeLanding {
  assertCategory(profile, category);
  const { alternates: _alternates, ...flight } = loading;
  const { startAndTaxiFuel, fuelBurned: plannedBurn } = flight;
  const path = findPathPoints(profile, flight);

  const isLandable = (fuelBurned: number): boolean => {
    const { landing } = checkLoadingPhases(
      profile,
      findLoadingPhases(profile, { ...flight, fuelBurned }),
    );
    return (
      landing.isWithinMaxWeight &&
      (landing.maxLandingWeightLines ?? []).every(
        ({ envelopeIndex, isWithinMaxWeight }) =>
          isWithinMaxWeight ||
          profile.cgEnvelopes[envelopeIndex]?.category !== category,
      )
    );
  };

  if (!isLandable(plannedBurn)) {
    return { status: 'notReached' };
  }

  const landingFuelUsed = startAndTaxiFuel + plannedBurn;
  const flightPath = path.filter(
    ({ fuelUsed }) =>
      fuelUsed >= startAndTaxiFuel && fuelUsed <= landingFuelUsed,
  );
  const cuts = [
    ...new Set([
      startAndTaxiFuel,
      ...flightPath.map(({ fuelUsed }) => fuelUsed),
      ...flightPath.flatMap((point, index) => {
        const next = flightPath[index + 1];
        return next === undefined
          ? []
          : findCrossings(profile, category, point, next);
      }),
      landingFuelUsed,
    ]),
  ]
    .filter(
      (fuelUsed) => fuelUsed >= startAndTaxiFuel && fuelUsed <= landingFuelUsed,
    )
    .sort((a, b) => a - b);

  // A burn is reported only where the landing passes both at it and at its fuel used less the start and taxi fuel, which can come back an ulp lower.
  const isLandableAsReported = (fuelBurned: number): boolean =>
    isLandable(fuelBurned) &&
    isLandable(startAndTaxiFuel + fuelBurned - startAndTaxiFuel);
  const isLandableAtTakeoff = isLandable(0);

  // From the landing back towards takeoff, the first piece over a limit ends where the burn can stop.
  for (let index = cuts.length - 1; index > 0; index -= 1) {
    const to = cuts[index] ?? landingFuelUsed;
    const from = cuts[index - 1] ?? startAndTaxiFuel;
    if (!isLandable((from + to) / 2 - startAndTaxiFuel)) {
      return findPassingBurn(
        cuts,
        index,
        flight,
        isLandableAsReported,
        isLandableAtTakeoff,
      );
    }
  }
  if (!isLandableAtTakeoff) {
    return findPassingBurn(
      cuts,
      0,
      flight,
      isLandableAsReported,
      isLandableAtTakeoff,
    );
  }
  return { status: 'landableAtTakeoff' };
}

/** The least burn that passes from the cut `index` up to the next cut, or else from a cut further up, or else the planned burn, which passes. A computed crossing can fail by a rounding error, so the burn steps up from it in doubling steps until it passes and then halves back towards it. */
function findPassingBurn(
  cuts: readonly number[],
  index: number,
  { startAndTaxiFuel, fuelBurned: plannedBurn }: Loading,
  isLandable: (fuelBurned: number) => boolean,
  isLandableAtTakeoff: boolean,
): FuelBurnFound {
  const found = (fuelBurned: number): FuelBurnFound => ({
    status: 'found',
    fuelBurned,
    fuelUsed: startAndTaxiFuel + fuelBurned,
    isLandableAtTakeoff,
  });
  for (let cutIndex = index; cutIndex < cuts.length - 1; cutIndex += 1) {
    const lower = Math.max((cuts[cutIndex] ?? 0) - startAndTaxiFuel, 0);
    const upper = Math.min(
      (cuts[cutIndex + 1] ?? 0) - startAndTaxiFuel,
      plannedBurn,
    );
    if (isLandable(lower)) {
      return found(lower);
    }
    let failing = lower;
    for (
      let step = Number.EPSILON * Math.max(lower, 1);
      lower + step <= upper;
      step *= 2
    ) {
      const passing = lower + step;
      if (isLandable(passing)) {
        return found(findLeastPassing(failing, passing, isLandable));
      }
      failing = passing;
    }
  }
  return found(plannedBurn);
}

/** Halves the gap between a failing and a passing burn until no double lies between them, and returns the passing one. */
function findLeastPassing(
  failing: number,
  passing: number,
  isLandable: (fuelBurned: number) => boolean,
): number {
  let [low, high] = [failing, passing];
  for (;;) {
    const middle = low + (high - low) / 2;
    if (middle <= low || middle >= high) {
      return high;
    }
    if (isLandable(middle)) {
      high = middle;
    } else {
      low = middle;
    }
  }
}

/** The fuel used strictly between two neighbouring path points at which the weight on the landing gear meets the maximum landing weight, or the weight meets a point of the maximum landing weight line or the line's weight at an end of a CG range the category's curtailments leave, or an end of such a range reaches a point of the line. Between them, each landing weight limit is met or broken throughout. Weight and moment are straight lines in fuel used between the points, so each is a root of a straight line or a quadratic. */
function findCrossings(
  profile: AircraftProfile,
  category: string | undefined,
  start: CgPathPoint,
  end: CgPathPoint,
): number[] {
  const from = start.fuelUsed;
  const to = end.fuelUsed;
  if (to <= from) {
    return [];
  }
  const weightChange = end.weight - start.weight;
  const momentChange = end.moment - start.moment;
  const toFuelUsed = (t: number) => from + t * (to - from);
  const inside = (roots: number[]) =>
    roots.filter((t) => t > 0 && t < 1).map(toFuelUsed);

  const crossings = inside(
    findQuadraticRoots(
      0,
      weightChange,
      findWeightOnLandingGear(profile, start) - profile.maxLandingWeight,
    ),
  );

  const line = profile.maxLandingWeightLine;
  if (line === undefined) {
    return crossings;
  }
  const points = [...line].sort((a, b) => a.arm - b.arm);
  // The CG range each envelope's curtailment leaves runs from (moment − forward moment) ÷ weight to (moment + aft moment) ÷ weight.
  const shifts = new Set(
    profile.cgEnvelopes
      .filter((envelope) => envelope.category === category)
      .flatMap(({ curtailment }) => [
        -(curtailment?.forwardMoment ?? 0),
        curtailment?.aftMoment ?? 0,
      ]),
  );
  const { weight, moment } = start;

  for (const { weight: pointWeight } of points) {
    crossings.push(
      ...inside(findQuadraticRoots(0, weightChange, weight - pointWeight)),
    );
  }
  for (const shift of shifts) {
    // An end of the CG range reaches a point of the line.
    for (const { arm } of points) {
      crossings.push(
        ...inside(
          findQuadraticRoots(
            0,
            momentChange - arm * weightChange,
            moment + shift - arm * weight,
          ),
        ),
      );
    }
    // Between neighbouring points, the line's weight at an end of the range equals the weight W: intercept × W + slope × (M + shift) − W² = 0.
    for (const [index, lower] of points.entries()) {
      const upper = points[index + 1];
      if (upper === undefined) {
        break;
      }
      const slope = (upper.weight - lower.weight) / (upper.arm - lower.arm);
      const intercept = lower.weight - slope * lower.arm;
      crossings.push(
        ...inside(
          findQuadraticRoots(
            -weightChange * weightChange,
            -2 * weight * weightChange +
              intercept * weightChange +
              slope * momentChange,
            -weight * weight + intercept * weight + slope * (moment + shift),
          ),
        ),
      );
    }
  }
  return crossings;
}
