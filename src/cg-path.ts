import { findEnvelopeMaxWeight } from '@/cg-envelope.js';
import { findStretchesOutside } from '@/cg-path-stretches.js';
import { isCheckedAtEnvelopeTop } from '@/external-load.js';
import {
  findMomentTableRange,
  findRemainingFuel,
  findTankBallastFuel,
  hasMomentTable,
  resolveUsableFuel,
} from '@/fuel.js';
import { type LoadingPhase, findLoadingAtFuelUsed } from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Loading } from '@/schemas/loading.js';

/** A point of the CG path: the loading after an amount of fuel used. */
export interface CgPathPoint extends LoadingPhase {
  fuelUsed: number;
}

/** A stretch of the CG path outside an envelope, between two amounts of fuel used. */
export interface CgPathStretch {
  status: 'forwardOfLimit' | 'aftOfLimit' | 'aboveEnvelope';
  fromFuelUsed: number;
  toFuelUsed: number;
}

/** The CG path checked against one envelope. An empty `stretchesOutside` means the path stays within it. */
export interface CgPathCheck {
  category: string;
  stretchesOutside: CgPathStretch[];
}

/** Returns the loading from ramp to landing at every point where the way fuel comes out changes: takeoff, the end of each burn sequence step, and each moment table row a tank's fuel reaches. Fuel used rises from point to point, and weight and moment change in a straight line between neighbouring points. Throws a RangeError for any problem findLoadingPhases throws for, and when a tank's fuel passes below its moment table on the way to empty. */
export function findCgPath(
  profile: AircraftProfile,
  loading: Loading,
): CgPathPoint[] {
  findLoadingAtFuelUsed(profile, loading, 0);

  return findBreakpoints(profile, loading).map((fuelUsed) => ({
    fuelUsed,
    ...findLoadingAtFuelUsed(profile, loading, fuelUsed),
  }));
}

/** Checks the CG path against each envelope, in profile order, giving every stretch of fuel used over which it is outside. Before takeoff, a weight above an envelope's maximum weight is checked against the CG limits at that maximum weight, as the ramp is, and all the way to landing when the loading has an external load on a profile with a maximum external-load gross weight and the envelope's maximum weight is at or above both maximum takeoff and maximum landing weight; when maximum landing weight is lower, the path may show an envelope outside at landing that the landing check holds at its top. A point on a limit is within. Throws a RangeError as findCgPath does. */
export function checkCgPath(
  profile: AircraftProfile,
  loading: Loading,
): CgPathCheck[] {
  const path = findCgPath(profile, loading);
  const [ramp] = path;

  return profile.cgEnvelopes.map((envelope) => ({
    category: envelope.category,
    stretchesOutside: findStretchesOutside(
      envelope,
      path,
      loading.startAndTaxiFuel,
      ramp !== undefined &&
        isCheckedAtEnvelopeTop(
          profile,
          ramp,
          findEnvelopeMaxWeight(envelope),
          Math.max(profile.maxTakeoffWeight, profile.maxLandingWeight),
        ),
    ),
  }));
}

function findBreakpoints(profile: AircraftProfile, loading: Loading): number[] {
  const usableFuel = resolveUsableFuel(profile, loading.fuelLoads);
  const burnSequence = loading.burnSequence ?? profile.burnSequence;
  const landingFuelUsed = loading.startAndTaxiFuel + loading.fuelBurned;
  const cuts = new Set([0, loading.startAndTaxiFuel, landingFuelUsed]);

  if (burnSequence !== undefined) {
    let fuelUsed = 0;
    for (const { tankIds, weight } of burnSequence) {
      if (fuelUsed >= landingFuelUsed) {
        break;
      }
      const remaining = findRemainingFuel(usableFuel, fuelUsed, burnSequence);
      const fuelInTanks = remaining
        .filter(({ tankId }) => tankIds.includes(tankId))
        .reduce((sum, { weight: inTank }) => sum + inTank, 0);
      fuelUsed = Math.min(landingFuelUsed, fuelUsed + (weight ?? fuelInTanks));
      cuts.add(fuelUsed);
    }
  }

  const tanks = new Map(profile.fuelTanks.map((tank) => [tank.id, tank]));
  const ballast = findTankBallastFuel(loading);
  const sorted = [...cuts].sort((a, b) => a - b);
  for (const [index, from] of sorted.entries()) {
    const to = sorted[index + 1];
    if (to === undefined) {
      break;
    }
    const before = findRemainingFuel(usableFuel, from, burnSequence);
    const after = findRemainingFuel(usableFuel, to, burnSequence);

    before.forEach(({ tankId, weight: usableStart }, tankIndex) => {
      const usableEnd = after[tankIndex]?.weight ?? usableStart;
      const tank = tanks.get(tankId);
      if (
        tank === undefined ||
        !hasMomentTable(tank) ||
        usableEnd >= usableStart
      ) {
        return;
      }
      // The moment table is read at the fuel in the tank, ballast fuel included.
      const ballastWeight = ballast.get(tankId) ?? 0;
      const start = usableStart + ballastWeight;
      const end = usableEnd + ballastWeight;
      const { lowestWeight } = findMomentTableRange(tank);
      if (end < lowestWeight && start > 0) {
        throw new RangeError(
          `Usable fuel in tank "${tankId}" passes below its moment table between fuel used ${from} and ${to}`,
        );
      }
      for (const { weight: row } of tank.momentTable) {
        if (row > end && row < start) {
          cuts.add(from + ((start - row) * (to - from)) / (start - end));
        }
      }
    });
  }

  return [...cuts].sort((a, b) => a - b);
}
