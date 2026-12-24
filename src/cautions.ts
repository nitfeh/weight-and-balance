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
  type PhaseCheck,
  checkLoadingPhases,
  isMaxWeightChecked,
} from '@/phase-checks.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CautionThresholds } from '@/schemas/caution-thresholds.js';
import type { CgEnvelope } from '@/schemas/cg-envelope.js';
import type { AnyLateralEnvelope } from '@/schemas/lateral-envelope.js';
import type { Load } from '@/schemas/load.js';
import { checkStationWeights } from '@/station-checks.js';

/** A phase's weight at or below its maximum by no more than the threshold. `actual` is the weight on the landing gear, which leaves out external loads on a profile with a maximum external-load gross weight. `margin` is the maximum minus the weight. */
export interface PhaseWeightCaution {
  code: 'nearMaxWeight';
  phase: LoadingPhaseName;
  limit: number;
  actual: number;
  margin: number;
}

/** Zero fuel weight less the weight on the cargo hooks at or above the profile's minimum weight by no more than the threshold. `margin` is the weight minus the minimum. */
export interface MinWeightCaution {
  code: 'nearMinWeight';
  phase: LoadingPhaseName;
  limit: number;
  actual: number;
  margin: number;
}

/** A takeoff or landing weight, external load included, at or below the maximum external-load gross weight by no more than the threshold. `margin` is the maximum minus the weight. */
export interface ExternalLoadGrossWeightCaution {
  code: 'nearMaxExternalLoadGrossWeight';
  phase: LoadingPhaseName;
  limit: number;
  actual: number;
  margin: number;
}

/** A landing's whole weight at or below the maximum landing weight line for an envelope by no more than the threshold, for an envelope the landing is not above, where the line is below the profile's maximum landing weight or the landing carries an external load that maximum leaves out. `limit` is the line's least weight over the CG range the envelope's curtailment leaves around the CG, and on a curtailed envelope `uncurtailedLimit` is the line's weight at the CG. `arm` is the landing's CG. `alternateIndex` marks a landing at a destination alternate. `margin` is the limit minus the weight. */
export interface MaxLandingWeightLineCaution {
  code: 'nearMaxLandingWeightLine';
  phase: LoadingPhaseName;
  alternateIndex?: number;
  category: string;
  limit: number;
  uncurtailedLimit?: number;
  actual: number;
  arm: number;
  margin: number;
}

/** A phase within an envelope but near one of its limits. Near the envelope's top, `limit` and `actual` are weights; near a forward or aft limit, they are CG arms. `margin` is how far inside the limit, never negative. On a curtailed envelope, `limit` is the curtailed limit and `uncurtailedLimit` the manufacturer's. `isGearUp` marks a takeoff or landing CG near a limit with the landing gear retracted. `alternateIndex` marks a landing at a destination alternate. */
export interface EnvelopeCaution {
  code: 'nearEnvelopeTop' | 'nearForwardLimit' | 'nearAftLimit';
  phase: LoadingPhaseName;
  alternateIndex?: number;
  category: string;
  limit: number;
  uncurtailedLimit?: number;
  actual: number;
  margin: number;
  isGearUp?: true;
}

/** A phase within a lateral envelope but near its left or right limit. `limit` and `actual` are lateral CG arms. `margin` is how far inside the limit, never negative. `isGearUp` marks a takeoff or landing lateral CG near a limit of a lateral envelope in weight bands with the landing gear retracted. `alternateIndex` marks a landing at a destination alternate. */
export interface LateralEnvelopeCaution {
  code: 'nearLeftLimit' | 'nearRightLimit';
  phase: LoadingPhaseName;
  alternateIndex?: number;
  category: string;
  limit: number;
  actual: number;
  margin: number;
  isGearUp?: true;
}

/** A station's weight at or below its maximum by no more than the threshold. `margin` is the maximum minus the weight. */
export interface StationWeightCaution {
  code: 'nearStationMaxWeight';
  stationId: string;
  limit: number;
  actual: number;
  margin: number;
}

/** A seat's weight of persons, with its fixed weight, at or above its minimum by no more than the threshold. `margin` is the weight minus the minimum. */
export interface StationMinWeightCaution {
  code: 'nearStationMinWeight';
  stationId: string;
  limit: number;
  actual: number;
  margin: number;
}

/** The weight across a combined limit's stations at or below its maximum by no more than the threshold. `margin` is the maximum minus the weight. */
export interface CombinedLimitCaution {
  code: 'nearCombinedMaxWeight';
  combinedLimitId: string;
  limit: number;
  actual: number;
  margin: number;
}

/** A station's whole weight on its floor area at or below its maximum floor load by no more than the threshold. `limit` and `actual` are floor loads; `margin` is the maximum minus the floor load. */
export interface AverageFloorLoadCaution {
  code: 'nearMaxAverageFloorLoad';
  stationId: string;
  limit: number;
  actual: number;
  margin: number;
}

/** The contact areas of a station's loads adding up to more than its floor area. */
export interface ContactAreaCaution {
  code: 'contactAreaOverFloorArea';
  stationId: string;
  floorArea: number;
  contactArea: number;
}

/** A load's weight on its contact area at or below its station's maximum floor load by no more than the threshold. `limit` and `actual` are floor loads; `margin` is the maximum minus the floor load. */
export interface FloorLoadCaution {
  code: 'nearMaxFloorLoad';
  stationId: string;
  loadIndex: number;
  limit: number;
  actual: number;
  margin: number;
}

/** A load with weight at a station with a maximum floor load but no contact area, so its own floor load is not checked. */
export interface FloorLoadNotCheckedCaution {
  code: 'floorLoadNotChecked';
  stationId: string;
  loadIndex: number;
}

/** A limit that holds with no more room than its threshold, a load whose floor load isn't checked, or contact areas adding up to more than their station's floor area. */
export type Caution =
  | PhaseWeightCaution
  | MinWeightCaution
  | ExternalLoadGrossWeightCaution
  | MaxLandingWeightLineCaution
  | EnvelopeCaution
  | LateralEnvelopeCaution
  | StationWeightCaution
  | StationMinWeightCaution
  | CombinedLimitCaution
  | AverageFloorLoadCaution
  | ContactAreaCaution
  | FloorLoadCaution
  | FloorLoadNotCheckedCaution;

/** What a caution names: a limit it is near, a load whose floor load isn't checked, or contact areas over their floor area. */
export type CautionCode = Caution['code'];

const phaseNames: readonly LoadingPhaseName[] = [
  'zeroFuel',
  'ramp',
  'takeoff',
  'landing',
];

/**
 * Returns every limit that holds with a margin no greater than its threshold, in the order findViolations uses: for each phase in flight order, its maximum weight, at zero fuel the minimum weight, at takeoff and landing the maximum external-load gross weight, at landing the maximum landing weight line for each envelope in profile order, and then each envelope's maximum weight, forward limit and aft limit in profile order, and at takeoff and landing, when the profile has a gear retraction moment change, each envelope's CG limits again with the gear retracted; then each lateral envelope's left and right limits in profile order, and at takeoff and landing with the gear retracted, those of each lateral envelope in weight bands again; then each destination alternate's landing in the loading's order, its maximum landing weight line and CG limits only, as the destination's landing; then each station's maximum, each seat's minimum and each combined limit in profile order; then for each station with a floor area and a maximum floor load in profile order, its average floor load and `contactAreaOverFloorArea` when its loads' contact areas add up to more than its floor area; then in load order each load's floor load, or `floorLoadNotChecked` for a load with weight and no contact area at a station with a maximum floor load. `contactAreaOverFloorArea` and `floorLoadNotChecked` need no threshold. A loading on a limit has a margin of zero. A broken limit is a violation, not a caution. The ramp has no caution for an envelope's maximum weight, and a ramp weight above an envelope's or a lateral envelope's top is checked against the limits there; so is any phase with an external load on a profile with a maximum external-load gross weight, gear up too, when that top is at or above the phase's maximum weight. A lateral envelope's top and an aerodrome's maximum weight have no caution. The minimum weight uses the phase weight threshold and a seat's minimum the station weight threshold. The maximum landing weight line uses the phase weight threshold and has a caution only where findViolations would report it.
 * A caution at a destination alternate's landing has `phase: 'landing'` and its `alternateIndex`: an app telling the destination's landing from an alternate's must read both.
 * On a profile with no CG envelope, no CG limit is checked: the profile gives no CG range.
 * Reads the phases only, not the CG path between them: a CG that comes near a limit in flight, between takeoff and landing, has no caution here. checkCgPath finds where the path leaves the limits.
 * Throws a RangeError for a phase whose weight is negative or not finite, or whose CG arm or lateral CG arm is not finite, for a phase with no lateral CG when the profile has lateral envelopes, with or without a lateral threshold, for a combined limit that names a station the profile doesn't have, and on a profile with no CG envelope whose aircraft isCgRangeOptional says must have one.
 */
export function findCautions(
  profile: AircraftProfile,
  phases: LoadingPhases,
  loads: readonly Load[],
  thresholds: CautionThresholds,
): Caution[] {
  const {
    cgArm,
    lateralArm: lateralThreshold,
    phaseWeight,
    stationWeight,
    floorLoad,
  } = thresholds;
  const phaseChecks = checkLoadingPhases(profile, phases);
  const gearUpPhases =
    cgArm === undefined || profile.gearRetractionMomentChange === undefined
      ? undefined
      : findGearUpPhases(profile, phases);
  const cautions: Caution[] = [];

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

    if (
      isNear(check.weightMargin, phaseWeight) &&
      isMaxWeightChecked(profile, phase)
    ) {
      cautions.push({
        code: 'nearMaxWeight',
        phase,
        limit: check.maxWeight,
        actual: findWeightOnLandingGear(profile, phases[phase]),
        margin: check.weightMargin,
      });
    }

    if (
      check.minWeight !== undefined &&
      isNear(check.minWeight.weightMargin, phaseWeight)
    ) {
      cautions.push({
        code: 'nearMinWeight',
        phase,
        limit: check.minWeight.minWeight,
        actual: check.minWeight.weight,
        margin: check.minWeight.weightMargin,
      });
    }

    if (
      check.externalLoad !== undefined &&
      isNear(check.externalLoad.grossWeightMargin, phaseWeight)
    ) {
      cautions.push({
        code: 'nearMaxExternalLoadGrossWeight',
        phase,
        limit: check.externalLoad.maxGrossWeight,
        actual: weight,
        margin: check.externalLoad.grossWeightMargin,
      });
    }

    cautions.push(
      ...findMaxLandingWeightLineCautions(
        profile,
        check,
        phase,
        phases[phase],
        phaseWeight,
      ),
    );

    profile.cgEnvelopes.forEach((envelope, index) => {
      const envelopeCheck = check.envelopes[index];
      if (envelopeCheck === undefined) {
        return;
      }

      const maxWeight = findEnvelopeMaxWeight(envelope);
      if (
        envelopeCheck.weightMargin !== undefined &&
        isNear(envelopeCheck.weightMargin, phaseWeight)
      ) {
        cautions.push({
          code: 'nearEnvelopeTop',
          phase,
          category: envelope.category,
          limit: maxWeight,
          actual: weight,
          margin: envelopeCheck.weightMargin,
        });
      }

      const checkedWeight = isAtTop(maxWeight)
        ? Math.min(weight, maxWeight)
        : weight;
      cautions.push(
        ...findCgLimitCautions(envelope, phase, checkedWeight, arm, cgArm),
      );
    });

    if (
      gearUpPhases !== undefined &&
      (phase === 'takeoff' || phase === 'landing')
    ) {
      const gearUp = gearUpPhases[phase];
      for (const envelope of profile.cgEnvelopes) {
        for (const caution of findCgLimitCautions(
          envelope,
          phase,
          isAtTop(findEnvelopeMaxWeight(envelope))
            ? Math.min(gearUp.weight, findEnvelopeMaxWeight(envelope))
            : gearUp.weight,
          gearUp.arm,
          cgArm,
        )) {
          cautions.push({ ...caution, isGearUp: true });
        }
      }
    }

    const lateralEnvelopes = profile.lateralEnvelopes ?? [];
    if (lateralThreshold !== undefined && lateralEnvelopes.length > 0) {
      const lateralArm = assertLateralArm(phases[phase].lateralArm);

      for (const envelope of lateralEnvelopes) {
        const maxWeight = findLateralEnvelopeMaxWeight(envelope);
        const checkedWeight = isAtTop(maxWeight)
          ? Math.min(weight, maxWeight)
          : weight;
        cautions.push(
          ...findLateralLimitCautions(
            envelope,
            phase,
            checkedWeight,
            arm,
            lateralArm,
            lateralThreshold,
          ),
        );
      }

      if (
        profile.gearRetractionMomentChange !== undefined &&
        (phase === 'takeoff' || phase === 'landing')
      ) {
        const gearUp = findGearUpPhases(profile, phases)[phase];
        const gearUpLateralArm = assertLateralArm(gearUp.lateralArm);
        for (const envelope of lateralEnvelopes) {
          if (!isLateralBandEnvelope(envelope)) {
            continue;
          }
          for (const caution of findLateralLimitCautions(
            envelope,
            phase,
            isAtTop(findLateralEnvelopeMaxWeight(envelope))
              ? Math.min(gearUp.weight, findLateralEnvelopeMaxWeight(envelope))
              : gearUp.weight,
            gearUp.arm,
            gearUpLateralArm,
            lateralThreshold,
          )) {
            cautions.push({ ...caution, isGearUp: true });
          }
        }
      }
    }
  }

  const gearUpAlternates =
    profile.gearRetractionMomentChange === undefined
      ? undefined
      : findGearUpPhases(profile, phases).alternateLandings;
  phases.alternateLandings?.forEach((alternate, alternateIndex) => {
    cautions.push(
      ...findAlternateLandingCautions(
        profile,
        alternate,
        gearUpAlternates?.[alternateIndex],
        phaseChecks.alternateLandings?.[alternateIndex],
        thresholds,
      ).map((caution) => ({ ...caution, alternateIndex })),
    );
  });

  const stationChecks = checkStationWeights(profile, loads);

  for (const station of stationChecks.stations) {
    if (isNear(station.weightMargin, stationWeight)) {
      cautions.push({
        code: 'nearStationMaxWeight',
        stationId: station.stationId,
        limit: station.maxWeight,
        actual: station.weight,
        margin: station.weightMargin,
      });
    }
  }

  for (const station of stationChecks.stationMinWeights ?? []) {
    if (isNear(station.weightMargin, stationWeight)) {
      cautions.push({
        code: 'nearStationMinWeight',
        stationId: station.stationId,
        limit: station.minWeight,
        actual: station.weight,
        margin: station.weightMargin,
      });
    }
  }

  for (const combinedLimit of stationChecks.combinedLimits) {
    if (isNear(combinedLimit.weightMargin, stationWeight)) {
      cautions.push({
        code: 'nearCombinedMaxWeight',
        combinedLimitId: combinedLimit.combinedLimitId,
        limit: combinedLimit.maxWeight,
        actual: combinedLimit.weight,
        margin: combinedLimit.weightMargin,
      });
    }
  }

  const floorLoadChecks = checkFloorLoads(profile, loads);

  for (const station of floorLoadChecks.stations) {
    if (isNear(station.floorLoadMargin, floorLoad)) {
      cautions.push({
        code: 'nearMaxAverageFloorLoad',
        stationId: station.stationId,
        limit: station.maxFloorLoad,
        actual: station.floorLoad,
        margin: station.floorLoadMargin,
      });
    }
    if (!station.isContactAreaWithinFloorArea) {
      cautions.push({
        code: 'contactAreaOverFloorArea',
        stationId: station.stationId,
        floorArea: station.floorArea,
        contactArea: station.contactArea,
      });
    }
  }

  const loadCautions: [number, Caution][] = [
    ...floorLoadChecks.loads
      .filter(({ floorLoadMargin }) => isNear(floorLoadMargin, floorLoad))
      .map((load): [number, Caution] => [
        load.loadIndex,
        {
          code: 'nearMaxFloorLoad',
          stationId: load.stationId,
          loadIndex: load.loadIndex,
          limit: load.maxFloorLoad,
          actual: load.floorLoad,
          margin: load.floorLoadMargin,
        },
      ]),
    ...floorLoadChecks.withoutContactArea.map(
      ({ loadIndex, stationId }): [number, Caution] => [
        loadIndex,
        { code: 'floorLoadNotChecked', stationId, loadIndex },
      ],
    ),
  ];
  loadCautions.sort(([a], [b]) => a - b);
  cautions.push(...loadCautions.map(([, caution]) => caution));

  return cautions;
}

/** The cautions at a destination alternate's landing, before `alternateIndex` is added: its weight near the maximum landing weight line, and its CG near each envelope's and lateral envelope's limits, gear down and gear up, held at an envelope's top as the destination's landing is. */
function findAlternateLandingCautions(
  profile: AircraftProfile,
  alternate: LoadingPhase,
  gearUp: LoadingPhase | undefined,
  check: Pick<PhaseCheck, 'maxLandingWeightLines' | 'envelopes'> | undefined,
  { cgArm, lateralArm: lateralThreshold, phaseWeight }: CautionThresholds,
): Caution[] {
  const cautions: Caution[] = [];
  const phase = 'landing';
  if (check !== undefined) {
    cautions.push(
      ...findMaxLandingWeightLineCautions(
        profile,
        check,
        phase,
        alternate,
        phaseWeight,
      ),
    );
  }
  const isAtTop = (envelopeMaxWeight: number) =>
    isCheckedAtEnvelopeTop(
      profile,
      alternate,
      envelopeMaxWeight,
      profile.maxLandingWeight,
    );
  const points = gearUp === undefined ? [alternate] : [alternate, gearUp];

  for (const [index, point] of points.entries()) {
    for (const envelope of profile.cgEnvelopes) {
      const maxWeight = findEnvelopeMaxWeight(envelope);
      for (const caution of findCgLimitCautions(
        envelope,
        phase,
        isAtTop(maxWeight) ? Math.min(point.weight, maxWeight) : point.weight,
        point.arm,
        cgArm,
      )) {
        cautions.push(index === 0 ? caution : { ...caution, isGearUp: true });
      }
    }
  }

  const lateralEnvelopes = profile.lateralEnvelopes ?? [];
  if (lateralThreshold !== undefined && lateralEnvelopes.length > 0) {
    for (const [index, point] of points.entries()) {
      const lateralArm = assertLateralArm(point.lateralArm);
      for (const envelope of lateralEnvelopes) {
        if (index > 0 && !isLateralBandEnvelope(envelope)) {
          continue;
        }
        const maxWeight = findLateralEnvelopeMaxWeight(envelope);
        for (const caution of findLateralLimitCautions(
          envelope,
          phase,
          isAtTop(maxWeight) ? Math.min(point.weight, maxWeight) : point.weight,
          point.arm,
          lateralArm,
          lateralThreshold,
        )) {
          cautions.push(index === 0 ? caution : { ...caution, isGearUp: true });
        }
      }
    }
  }

  return cautions;
}

function findMaxLandingWeightLineCautions(
  profile: AircraftProfile,
  check: Pick<PhaseCheck, 'maxLandingWeightLines' | 'envelopes'>,
  phase: LoadingPhaseName,
  landing: LoadingPhase,
  threshold: number | undefined,
): MaxLandingWeightLineCaution[] {
  return findReportedMaxLandingWeightLines(profile, check, landing)
    .filter(({ weightMargin }) => isNear(weightMargin, threshold))
    .map((line) => ({
      code: 'nearMaxLandingWeightLine',
      phase,
      category: line.category,
      limit: line.maxWeight,
      ...(line.uncurtailedMaxWeight !== undefined && {
        uncurtailedLimit: line.uncurtailedMaxWeight,
      }),
      actual: landing.weight,
      arm: landing.arm,
      margin: line.weightMargin,
    }));
}

function findCgLimitCautions(
  envelope: CgEnvelope,
  phase: LoadingPhaseName,
  weight: number,
  arm: number,
  threshold: number | undefined,
): EnvelopeCaution[] {
  const limits = findCgLimits(envelope, weight);
  if (limits === undefined) {
    return [];
  }

  const { category } = envelope;
  const uncurtailed =
    envelope.curtailment === undefined
      ? undefined
      : findUncurtailedCgLimits(envelope, weight);
  const cautions: EnvelopeCaution[] = [];
  const forwardMargin = arm - limits.forwardArm;
  if (isNear(forwardMargin, threshold)) {
    cautions.push({
      code: 'nearForwardLimit',
      phase,
      category,
      limit: limits.forwardArm,
      ...(uncurtailed && { uncurtailedLimit: uncurtailed.forwardArm }),
      actual: arm,
      margin: forwardMargin,
    });
  }
  const aftMargin = limits.aftArm - arm;
  if (isNear(aftMargin, threshold)) {
    cautions.push({
      code: 'nearAftLimit',
      phase,
      category,
      limit: limits.aftArm,
      ...(uncurtailed && { uncurtailedLimit: uncurtailed.aftArm }),
      actual: arm,
      margin: aftMargin,
    });
  }
  return cautions;
}

function findLateralLimitCautions(
  envelope: AnyLateralEnvelope,
  phase: LoadingPhaseName,
  weight: number,
  arm: number,
  lateralArm: number,
  threshold: number,
): LateralEnvelopeCaution[] {
  const limits = findLateralLimits(envelope, weight, arm);
  if (limits === undefined) {
    return [];
  }

  const { category } = envelope;
  const cautions: LateralEnvelopeCaution[] = [];
  const leftMargin = lateralArm - limits.leftArm;
  if (isNear(leftMargin, threshold)) {
    cautions.push({
      code: 'nearLeftLimit',
      phase,
      category,
      limit: limits.leftArm,
      actual: lateralArm,
      margin: leftMargin,
    });
  }
  const rightMargin = limits.rightArm - lateralArm;
  if (isNear(rightMargin, threshold)) {
    cautions.push({
      code: 'nearRightLimit',
      phase,
      category,
      limit: limits.rightArm,
      actual: lateralArm,
      margin: rightMargin,
    });
  }
  return cautions;
}

function isNear(margin: number, threshold: number | undefined): boolean {
  return threshold !== undefined && margin >= 0 && margin <= threshold;
}
