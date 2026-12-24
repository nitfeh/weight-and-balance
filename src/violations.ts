import { assertLateralArm } from '@/assertions.js';
import {
  findCgLimits,
  findEnvelopeMaxWeight,
  findUncurtailedCgLimits,
} from '@/cg-envelope.js';
import {
  findWeightOnLandingGear,
  isCheckedAtEnvelopeTop,
} from '@/external-load.js';
import { checkFloorLoads } from '@/floor-loading.js';
import { findGearUpPhases } from '@/gear-retraction.js';
import {
  findLateralEnvelopeMaxWeight,
  findLateralLimits,
  isLateralBandEnvelope,
} from '@/lateral-envelope.js';
import type {
  LoadingPhase,
  LoadingPhaseName,
  LoadingPhases,
} from '@/loading-phases.js';
import { findReportedMaxLandingWeightLines } from '@/max-landing-weight-line.js';
import {
  type AlternateLandingCheck,
  type PhaseCheck,
  checkLoadingPhases,
  isMaxWeightChecked,
} from '@/phase-checks.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgEnvelope } from '@/schemas/cg-envelope.js';
import type { AnyLateralEnvelope } from '@/schemas/lateral-envelope.js';
import type { Load } from '@/schemas/load.js';
import { checkStationWeights } from '@/station-checks.js';

/** How serious a violation is. CG outside an envelope or a lateral envelope is a `warning` at the ramp, and at zero fuel unless the profile's `isCgLimitedAtZeroFuel` is true; every other violation is an `error`. */
export type ViolationSeverity = 'error' | 'warning';

/** A phase's weight above its maximum. `actual` is the weight on the landing gear, which leaves out external loads on a profile with a maximum external-load gross weight. `excess` is the weight minus the maximum. */
export interface PhaseWeightViolation {
  code: 'overMaxWeight';
  severity: ViolationSeverity;
  phase: LoadingPhaseName;
  limit: number;
  actual: number;
  excess: number;
}

/** Zero fuel weight less the weight on the cargo hooks below the profile's minimum weight. `excess` is how far below: the minimum minus the weight. */
export interface MinWeightViolation {
  code: 'belowMinWeight';
  severity: ViolationSeverity;
  phase: LoadingPhaseName;
  limit: number;
  actual: number;
  excess: number;
}

/** A takeoff or landing weight, external load included, above the maximum external-load gross weight. `excess` is the weight minus the maximum. */
export interface ExternalLoadGrossWeightViolation {
  code: 'overMaxExternalLoadGrossWeight';
  severity: ViolationSeverity;
  phase: LoadingPhaseName;
  limit: number;
  actual: number;
  excess: number;
}

/** A takeoff or landing weight, external load included, above the aerodrome's maximum weight for this flight. `alternateIndex` marks a landing at a destination alternate. `excess` is the weight minus the maximum. */
export interface AerodromeWeightViolation {
  code: 'overAerodromeMaxWeight';
  severity: ViolationSeverity;
  phase: LoadingPhaseName;
  alternateIndex?: number;
  limit: number;
  actual: number;
  excess: number;
}

/** A landing's whole weight above the maximum landing weight line for an envelope the landing is not above, where the line is below the profile's maximum landing weight or the landing carries an external load that maximum leaves out. `limit` is the line's least weight over the CG range the envelope's curtailment leaves around the CG, and on a curtailed envelope `uncurtailedLimit` is the line's weight at the CG. `arm` is the landing's CG. `alternateIndex` marks a landing at a destination alternate. `excess` is the weight minus the limit. */
export interface MaxLandingWeightLineViolation {
  code: 'overMaxLandingWeightLine';
  severity: ViolationSeverity;
  phase: LoadingPhaseName;
  alternateIndex?: number;
  category: string;
  limit: number;
  uncurtailedLimit?: number;
  actual: number;
  arm: number;
  excess: number;
}

/** A phase outside an envelope. Above the envelope's top, `limit` and `actual` are weights; forward or aft of a limit, they are CG arms. `excess` is how far past the limit, always positive. On a curtailed envelope, `limit` is the curtailed limit and `uncurtailedLimit` the manufacturer's. `isGearUp` marks a takeoff or landing CG out of limits with the landing gear retracted. `alternateIndex` marks a landing at a destination alternate. */
export interface EnvelopeViolation {
  code: 'aboveEnvelope' | 'forwardOfLimit' | 'aftOfLimit';
  severity: ViolationSeverity;
  phase: LoadingPhaseName;
  alternateIndex?: number;
  category: string;
  limit: number;
  uncurtailedLimit?: number;
  actual: number;
  excess: number;
  isGearUp?: true;
}

/** A phase outside a lateral envelope. Above the lateral envelope's top, `limit` and `actual` are weights; left or right of a limit, they are lateral CG arms. `excess` is how far past the limit, always positive. `isGearUp` marks a takeoff or landing lateral CG out of limits with the landing gear retracted, which only weight bands check, since their limits move with the longitudinal CG. `alternateIndex` marks a landing at a destination alternate. */
export interface LateralEnvelopeViolation {
  code: 'aboveLateralEnvelope' | 'leftOfLimit' | 'rightOfLimit';
  severity: ViolationSeverity;
  phase: LoadingPhaseName;
  alternateIndex?: number;
  category: string;
  limit: number;
  actual: number;
  excess: number;
  isGearUp?: true;
}

/** A station's weight above its maximum. `excess` is the weight minus the maximum. */
export interface StationWeightViolation {
  code: 'overStationMaxWeight';
  severity: ViolationSeverity;
  stationId: string;
  limit: number;
  actual: number;
  excess: number;
}

/** A seat's weight of persons, with its fixed weight, below its minimum. `excess` is how far below: the minimum minus the weight. */
export interface StationMinWeightViolation {
  code: 'belowStationMinWeight';
  severity: ViolationSeverity;
  stationId: string;
  limit: number;
  actual: number;
  excess: number;
}

/** The weight across a combined limit's stations above its maximum. `excess` is the weight minus the maximum. */
export interface CombinedLimitViolation {
  code: 'overCombinedMaxWeight';
  severity: ViolationSeverity;
  combinedLimitId: string;
  limit: number;
  actual: number;
  excess: number;
}

/** A station's whole weight on its floor area above its maximum floor load. `limit` and `actual` are floor loads, weight per area. `excess` is the floor load minus the maximum. */
export interface AverageFloorLoadViolation {
  code: 'overMaxAverageFloorLoad';
  severity: ViolationSeverity;
  stationId: string;
  limit: number;
  actual: number;
  excess: number;
}

/** A load's weight on its contact area above its station's maximum floor load. `limit` and `actual` are floor loads, weight per area. `excess` is the floor load minus the maximum. */
export interface FloorLoadViolation {
  code: 'overMaxFloorLoad';
  severity: ViolationSeverity;
  stationId: string;
  loadIndex: number;
  limit: number;
  actual: number;
  excess: number;
}

/** A broken limit. */
export type Violation =
  | PhaseWeightViolation
  | MinWeightViolation
  | AerodromeWeightViolation
  | ExternalLoadGrossWeightViolation
  | MaxLandingWeightLineViolation
  | EnvelopeViolation
  | LateralEnvelopeViolation
  | StationWeightViolation
  | StationMinWeightViolation
  | CombinedLimitViolation
  | AverageFloorLoadViolation
  | FloorLoadViolation;

/** What kind of limit a violation breaks. */
export type ViolationCode = Violation['code'];

const phaseNames: readonly LoadingPhaseName[] = [
  'zeroFuel',
  'ramp',
  'takeoff',
  'landing',
];

/**
 * Returns every broken limit: for each phase in flight order, its maximum weight, at zero fuel the minimum weight when the profile has one, at takeoff and landing the aerodrome's maximum weight when the loading gives one and the maximum external-load gross weight, at landing the maximum landing weight line for each envelope in profile order, and then each envelope in profile order, and at takeoff and landing, when the profile has a gear retraction moment change, each envelope's CG limits again with the gear retracted; then each lateral envelope in profile order, and at takeoff and landing with the gear retracted, each lateral envelope in weight bands again; then each destination alternate's landing in the loading's order, as the destination's landing but for the profile's maximum weights, the external-load gross weight and the envelopes' tops, which its lighter weight never breaks first; the maximum landing weight line is checked there, since it moves with the CG; then each station's maximum in profile order, each seat's minimum in profile order, and each combined limit in profile order; then the average floor load of each station with a floor area and a maximum floor load in profile order, and the floor load of each load with a contact area at a station with a maximum floor load in load order. A load at such a station with no contact area is not checked on its own: checkFloorLoads lists it and findCautions reports it. A phase's weight is not checked at zero fuel when the profile has no maximum zero-fuel weight. The minimum weight is checked against zero fuel weight less the weight on the cargo hooks, since an external load can be released and no landing is lighter, but for rounding; a seat's minimum counts its fixed weight and its person loads, not objects. The maximum landing weight line is checked gear down, with the landing's whole weight and CG, for an envelope the landing is not above, and only where it is below the profile's maximum landing weight, or anywhere when that maximum leaves out an external load the landing carries: elsewhere a landing over the line is over that maximum too. A ramp weight above an envelope's or a lateral envelope's top is checked against the limits at that top, and so is any phase's weight, gear up too, with an external load on a profile with a maximum external-load gross weight when that top is at or above the phase's maximum weight. An empty list means every limit holds.
 * A violation at a destination alternate's landing has `phase: 'landing'` and its `alternateIndex`: an app telling the destination's landing from an alternate's must read both.
 * On a profile with no CG envelope, no CG limit is checked: the profile gives no CG range.
 * Throws a RangeError for a phase whose weight is negative or not finite, or whose CG arm or lateral CG arm is not finite, for a phase with no lateral CG when the profile has lateral envelopes, for a combined limit that names a station the profile doesn't have, and on a profile with no CG envelope whose aircraft isCgRangeOptional says must have one.
 */
export function findViolations(
  profile: AircraftProfile,
  phases: LoadingPhases,
  loads: readonly Load[],
): Violation[] {
  const phaseChecks = checkLoadingPhases(profile, phases);
  const gearUpPhases =
    profile.gearRetractionMomentChange === undefined
      ? undefined
      : findGearUpPhases(profile, phases);
  const violations: Violation[] = [];

  for (const phase of phaseNames) {
    const { weight, arm } = phases[phase];
    const check = phaseChecks[phase];
    const isAtTop = (envelopeMaxWeight: number) =>
      phase === 'ramp' ||
      isCheckedAtEnvelopeTop(
        profile,
        phases[phase],
        envelopeMaxWeight,
        check.maxWeight,
      );

    if (!check.isWithinMaxWeight && isMaxWeightChecked(profile, phase)) {
      violations.push({
        code: 'overMaxWeight',
        severity: 'error',
        phase,
        limit: check.maxWeight,
        actual: findWeightOnLandingGear(profile, phases[phase]),
        excess: -check.weightMargin,
      });
    }

    if (check.minWeight !== undefined && !check.minWeight.isWithinMinWeight) {
      violations.push({
        code: 'belowMinWeight',
        severity: 'error',
        phase,
        limit: check.minWeight.minWeight,
        actual: check.minWeight.weight,
        excess: -check.minWeight.weightMargin,
      });
    }

    if (check.aerodrome !== undefined && !check.aerodrome.isWithinMaxWeight) {
      violations.push({
        code: 'overAerodromeMaxWeight',
        severity: 'error',
        phase,
        limit: check.aerodrome.maxWeight,
        actual: weight,
        excess: -check.aerodrome.weightMargin,
      });
    }

    if (
      check.externalLoad !== undefined &&
      !check.externalLoad.isWithinMaxGrossWeight
    ) {
      violations.push({
        code: 'overMaxExternalLoadGrossWeight',
        severity: 'error',
        phase,
        limit: check.externalLoad.maxGrossWeight,
        actual: weight,
        excess: -check.externalLoad.grossWeightMargin,
      });
    }

    violations.push(
      ...findMaxLandingWeightLineViolations(
        profile,
        check,
        phase,
        phases[phase],
      ),
    );

    const severity: ViolationSeverity =
      phase === 'ramp' ||
      (phase === 'zeroFuel' && profile.isCgLimitedAtZeroFuel !== true)
        ? 'warning'
        : 'error';

    profile.cgEnvelopes.forEach((envelope, index) => {
      const envelopeCheck = check.envelopes[index];
      if (envelopeCheck === undefined || envelopeCheck.status === 'within') {
        return;
      }

      const { category, status } = envelopeCheck;
      const maxWeight = findEnvelopeMaxWeight(envelope);

      if (status === 'aboveEnvelope') {
        violations.push({
          code: status,
          severity,
          phase,
          category,
          limit: maxWeight,
          actual: weight,
          excess: weight - maxWeight,
        });
        return;
      }

      const checkedWeight = isAtTop(maxWeight)
        ? Math.min(weight, maxWeight)
        : weight;
      const violation = findCgLimitViolation(
        envelope,
        phase,
        severity,
        checkedWeight,
        arm,
      );
      if (violation !== undefined) {
        violations.push(violation);
      }
    });

    if (
      gearUpPhases !== undefined &&
      (phase === 'takeoff' || phase === 'landing')
    ) {
      const gearUp = gearUpPhases[phase];
      for (const envelope of profile.cgEnvelopes) {
        const violation = findCgLimitViolation(
          envelope,
          phase,
          severity,
          isAtTop(findEnvelopeMaxWeight(envelope))
            ? Math.min(gearUp.weight, findEnvelopeMaxWeight(envelope))
            : gearUp.weight,
          gearUp.arm,
        );
        if (violation !== undefined) {
          violations.push({ ...violation, isGearUp: true });
        }
      }
    }

    const lateralEnvelopes = profile.lateralEnvelopes ?? [];
    if (lateralEnvelopes.length > 0) {
      const lateralArm = assertLateralArm(phases[phase].lateralArm);

      for (const envelope of lateralEnvelopes) {
        const maxWeight = findLateralEnvelopeMaxWeight(envelope);
        if (!isAtTop(maxWeight) && weight > maxWeight) {
          violations.push({
            code: 'aboveLateralEnvelope',
            severity,
            phase,
            category: envelope.category,
            limit: maxWeight,
            actual: weight,
            excess: weight - maxWeight,
          });
          continue;
        }

        const checkedWeight = isAtTop(maxWeight)
          ? Math.min(weight, maxWeight)
          : weight;
        const violation = findLateralLimitViolation(
          envelope,
          phase,
          severity,
          checkedWeight,
          arm,
          lateralArm,
        );
        if (violation !== undefined) {
          violations.push(violation);
        }
      }

      if (
        gearUpPhases !== undefined &&
        (phase === 'takeoff' || phase === 'landing')
      ) {
        const gearUp = gearUpPhases[phase];
        const gearUpLateralArm = assertLateralArm(gearUp.lateralArm);
        for (const envelope of lateralEnvelopes) {
          if (!isLateralBandEnvelope(envelope)) {
            continue;
          }
          const violation = findLateralLimitViolation(
            envelope,
            phase,
            severity,
            isAtTop(findLateralEnvelopeMaxWeight(envelope))
              ? Math.min(gearUp.weight, findLateralEnvelopeMaxWeight(envelope))
              : gearUp.weight,
            gearUp.arm,
            gearUpLateralArm,
          );
          if (violation !== undefined) {
            violations.push({ ...violation, isGearUp: true });
          }
        }
      }
    }
  }

  phases.alternateLandings?.forEach((alternate, alternateIndex) => {
    violations.push(
      ...findAlternateLandingViolations(
        profile,
        alternate,
        gearUpPhases?.alternateLandings?.[alternateIndex],
        phaseChecks.alternateLandings?.[alternateIndex],
      ).map((violation) => ({ ...violation, alternateIndex })),
    );
  });

  const stationChecks = checkStationWeights(profile, loads);

  for (const station of stationChecks.stations) {
    if (!station.isWithinMaxWeight) {
      violations.push({
        code: 'overStationMaxWeight',
        severity: 'error',
        stationId: station.stationId,
        limit: station.maxWeight,
        actual: station.weight,
        excess: -station.weightMargin,
      });
    }
  }

  for (const station of stationChecks.stationMinWeights ?? []) {
    if (!station.isWithinMinWeight) {
      violations.push({
        code: 'belowStationMinWeight',
        severity: 'error',
        stationId: station.stationId,
        limit: station.minWeight,
        actual: station.weight,
        excess: -station.weightMargin,
      });
    }
  }

  for (const combinedLimit of stationChecks.combinedLimits) {
    if (!combinedLimit.isWithinMaxWeight) {
      violations.push({
        code: 'overCombinedMaxWeight',
        severity: 'error',
        combinedLimitId: combinedLimit.combinedLimitId,
        limit: combinedLimit.maxWeight,
        actual: combinedLimit.weight,
        excess: -combinedLimit.weightMargin,
      });
    }
  }

  const floorLoadChecks = checkFloorLoads(profile, loads);

  for (const station of floorLoadChecks.stations) {
    if (!station.isWithinMaxFloorLoad) {
      violations.push({
        code: 'overMaxAverageFloorLoad',
        severity: 'error',
        stationId: station.stationId,
        limit: station.maxFloorLoad,
        actual: station.floorLoad,
        excess: -station.floorLoadMargin,
      });
    }
  }

  for (const load of floorLoadChecks.loads) {
    if (!load.isWithinMaxFloorLoad) {
      violations.push({
        code: 'overMaxFloorLoad',
        severity: 'error',
        stationId: load.stationId,
        loadIndex: load.loadIndex,
        limit: load.maxFloorLoad,
        actual: load.floorLoad,
        excess: -load.floorLoadMargin,
      });
    }
  }

  return violations;
}

/** The violations at a destination alternate's landing, before `alternateIndex` is added: its aerodrome's maximum weight, the maximum landing weight line, and its CG against each envelope's and lateral envelope's limits, gear down and gear up, held at an envelope's top as the destination's landing is. */
function findAlternateLandingViolations(
  profile: AircraftProfile,
  alternate: LoadingPhase,
  gearUp: LoadingPhase | undefined,
  check: AlternateLandingCheck | undefined,
): Violation[] {
  const violations: Violation[] = [];
  const phase = 'landing';
  const severity = 'error';
  const { weight } = alternate;
  const aerodrome = check?.aerodrome;
  const isAtTop = (envelopeMaxWeight: number) =>
    isCheckedAtEnvelopeTop(
      profile,
      alternate,
      envelopeMaxWeight,
      profile.maxLandingWeight,
    );

  if (aerodrome !== undefined && !aerodrome.isWithinMaxWeight) {
    violations.push({
      code: 'overAerodromeMaxWeight',
      severity,
      phase,
      limit: aerodrome.maxWeight,
      actual: weight,
      excess: -aerodrome.weightMargin,
    });
  }

  if (check !== undefined) {
    violations.push(
      ...findMaxLandingWeightLineViolations(profile, check, phase, alternate),
    );
  }

  const points = gearUp === undefined ? [alternate] : [alternate, gearUp];
  for (const [index, point] of points.entries()) {
    for (const envelope of profile.cgEnvelopes) {
      const maxWeight = findEnvelopeMaxWeight(envelope);
      const violation = findCgLimitViolation(
        envelope,
        phase,
        severity,
        isAtTop(maxWeight) ? Math.min(point.weight, maxWeight) : point.weight,
        point.arm,
      );
      if (violation !== undefined) {
        violations.push(
          index === 0 ? violation : { ...violation, isGearUp: true },
        );
      }
    }
  }

  const lateralEnvelopes = profile.lateralEnvelopes ?? [];
  if (lateralEnvelopes.length > 0) {
    for (const [index, point] of points.entries()) {
      const lateralArm = assertLateralArm(point.lateralArm);
      for (const envelope of lateralEnvelopes) {
        if (index > 0 && !isLateralBandEnvelope(envelope)) {
          continue;
        }
        const maxWeight = findLateralEnvelopeMaxWeight(envelope);
        const violation = findLateralLimitViolation(
          envelope,
          phase,
          severity,
          isAtTop(maxWeight) ? Math.min(point.weight, maxWeight) : point.weight,
          point.arm,
          lateralArm,
        );
        if (violation !== undefined) {
          violations.push(
            index === 0 ? violation : { ...violation, isGearUp: true },
          );
        }
      }
    }
  }

  return violations;
}

function findMaxLandingWeightLineViolations(
  profile: AircraftProfile,
  check: Pick<PhaseCheck, 'maxLandingWeightLines' | 'envelopes'>,
  phase: LoadingPhaseName,
  landing: LoadingPhase,
): MaxLandingWeightLineViolation[] {
  return findReportedMaxLandingWeightLines(profile, check, landing)
    .filter(({ isWithinMaxWeight }) => !isWithinMaxWeight)
    .map((line) => ({
      code: 'overMaxLandingWeightLine',
      severity: 'error',
      phase,
      category: line.category,
      limit: line.maxWeight,
      ...(line.uncurtailedMaxWeight !== undefined && {
        uncurtailedLimit: line.uncurtailedMaxWeight,
      }),
      actual: landing.weight,
      arm: landing.arm,
      excess: -line.weightMargin,
    }));
}

function findCgLimitViolation(
  envelope: CgEnvelope,
  phase: LoadingPhaseName,
  severity: ViolationSeverity,
  weight: number,
  arm: number,
): EnvelopeViolation | undefined {
  const limits = findCgLimits(envelope, weight);
  if (limits === undefined) {
    return undefined;
  }

  const { category } = envelope;
  const uncurtailed =
    envelope.curtailment === undefined
      ? undefined
      : findUncurtailedCgLimits(envelope, weight);
  if (arm < limits.forwardArm) {
    return {
      code: 'forwardOfLimit',
      severity,
      phase,
      category,
      limit: limits.forwardArm,
      ...(uncurtailed && { uncurtailedLimit: uncurtailed.forwardArm }),
      actual: arm,
      excess: limits.forwardArm - arm,
    };
  }
  if (arm > limits.aftArm) {
    return {
      code: 'aftOfLimit',
      severity,
      phase,
      category,
      limit: limits.aftArm,
      ...(uncurtailed && { uncurtailedLimit: uncurtailed.aftArm }),
      actual: arm,
      excess: arm - limits.aftArm,
    };
  }
  return undefined;
}

function findLateralLimitViolation(
  envelope: AnyLateralEnvelope,
  phase: LoadingPhaseName,
  severity: ViolationSeverity,
  weight: number,
  arm: number,
  lateralArm: number,
): LateralEnvelopeViolation | undefined {
  const limits = findLateralLimits(envelope, weight, arm);
  if (limits === undefined) {
    return undefined;
  }

  const { category } = envelope;
  if (lateralArm < limits.leftArm) {
    return {
      code: 'leftOfLimit',
      severity,
      phase,
      category,
      limit: limits.leftArm,
      actual: lateralArm,
      excess: limits.leftArm - lateralArm,
    };
  }
  if (lateralArm > limits.rightArm) {
    return {
      code: 'rightOfLimit',
      severity,
      phase,
      category,
      limit: limits.rightArm,
      actual: lateralArm,
      excess: lateralArm - limits.rightArm,
    };
  }
  return undefined;
}
