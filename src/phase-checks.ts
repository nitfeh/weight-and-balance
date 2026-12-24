import { resolveWeightLimits } from '@/aircraft-profile.js';
import {
  assertAmount,
  assertCgEnvelopes,
  assertFinite,
  assertLateralArm,
} from '@/assertions.js';
import {
  type EnvelopeCheck,
  checkCgEnvelope,
  findCgMargins,
  findEnvelopeMaxWeight,
  findEnvelopeStatus,
} from '@/cg-envelope.js';
import {
  findWeightOnLandingGear,
  isCheckedAtEnvelopeTop,
} from '@/external-load.js';
import {
  type LateralEnvelopeCheck,
  checkLateralEnvelope,
  findLateralEnvelopeMaxWeight,
} from '@/lateral-envelope.js';
import type {
  LoadingPhase,
  LoadingPhaseName,
  LoadingPhases,
} from '@/loading-phases.js';
import { checkMaxLandingWeightLines } from '@/max-landing-weight-line.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CgEnvelope } from '@/schemas/cg-envelope.js';
import type { AnyLateralEnvelope } from '@/schemas/lateral-envelope.js';

/** A phase's whole weight, external load included, against the maximum external-load gross weight. `grossWeightMargin` is the maximum minus the phase's weight: positive within, negative over. */
export interface ExternalLoadCheck {
  weight: number;
  maxGrossWeight: number;
  grossWeightMargin: number;
  isWithinMaxGrossWeight: boolean;
}

/** A phase's whole weight, external load included, against the aerodrome's maximum weight for this flight. `weightMargin` is the maximum minus the phase's weight: positive within, negative over. */
export interface AerodromeWeightCheck {
  maxWeight: number;
  weightMargin: number;
  isWithinMaxWeight: boolean;
}

/** A landing's weight against the profile's maximum landing weight line for one envelope, by its index in the profile. `maxWeight` is the line's least weight over the CG range the envelope's curtailment leaves around the landing's CG: the CG less its forward moment divided by the weight, to the CG plus its aft moment divided by the weight. With no curtailment, that is the line's weight at the CG, and with one, `uncurtailedMaxWeight` is. `weightMargin` is `maxWeight` minus the landing's whole weight: positive within, negative over. */
export interface MaxLandingWeightLineCheck {
  envelopeIndex: number;
  category: string;
  maxWeight: number;
  uncurtailedMaxWeight?: number;
  weightMargin: number;
  isWithinMaxWeight: boolean;
}

/** Zero fuel weight less the weight on the cargo hooks, against the profile's minimum weight. `weightMargin` is that weight minus the minimum: positive within, negative below. */
export interface MinWeightCheck {
  minWeight: number;
  weight: number;
  weightMargin: number;
  isWithinMinWeight: boolean;
}

/** One phase checked against its maximum weight and every envelope. `weightMargin` is the maximum weight minus the phase's weight on the landing gear: positive within, negative over. `aerodrome` is present at takeoff and landing when the loading gives that aerodrome's maximum weight. `externalLoad` is present at takeoff and landing when the phase carries an external load on a profile with a maximum external-load gross weight. `maxLandingWeightLines` is present at landing when the profile has a maximum landing weight line, one check for each envelope. `minWeight` is present at zero fuel when the profile has a minimum weight. `lateralEnvelopes` is present when the profile has lateral envelopes. */
export interface PhaseCheck {
  maxWeight: number;
  weightMargin: number;
  isWithinMaxWeight: boolean;
  aerodrome?: AerodromeWeightCheck;
  externalLoad?: ExternalLoadCheck;
  maxLandingWeightLines?: MaxLandingWeightLineCheck[];
  minWeight?: MinWeightCheck;
  envelopes: EnvelopeCheck[];
  lateralEnvelopes?: LateralEnvelopeCheck[];
}

/** A landing at a destination alternate checked against the aerodrome's maximum weight, when the loading gives one, the profile's maximum landing weight line, when it has one, and its CG against every envelope and lateral envelope, as the destination's landing is, with no weight margin to their tops. An envelope's or lateral envelope's `status` can be `aboveEnvelope`, which findViolations reports at the destination's landing, not here. */
export interface AlternateLandingCheck {
  aerodrome?: AerodromeWeightCheck;
  maxLandingWeightLines?: MaxLandingWeightLineCheck[];
  envelopes: EnvelopeCheck[];
  lateralEnvelopes?: LateralEnvelopeCheck[];
}

/** The checks at zero fuel, ramp, takeoff and landing, and at each destination alternate's landing when the phases have them. */
export interface LoadingPhaseChecks {
  zeroFuel: PhaseCheck;
  ramp: PhaseCheck;
  takeoff: PhaseCheck;
  landing: PhaseCheck;
  alternateLandings?: AlternateLandingCheck[];
}

/** Whether a phase's weight is checked against its maximum: every phase but zero fuel, and zero fuel only when the profile has a maximum zero-fuel weight. */
export function isMaxWeightChecked(
  profile: AircraftProfile,
  phase: LoadingPhaseName,
): boolean {
  return phase !== 'zeroFuel' || profile.maxZeroFuelWeight !== undefined;
}

/** Checks each phase's weight against its maximum and its CG against every envelope, with the margin to each limit, and its lateral CG against every lateral envelope. On a profile with a maximum external-load gross weight, a phase's maximum applies to its weight on the landing gear, and takeoff and landing with an external load also check their whole weight against the external-load maximum. A ramp weight above an envelope's or a lateral envelope's maximum weight is checked against the limits at that maximum weight, and so is any phase's weight with an external load on a profile with a maximum external-load gross weight when that maximum weight is at or above the phase's own; such a phase has no weight margin to that envelope. With an aerodrome's maximum weight, takeoff or landing also checks its whole weight against it. On a profile with a maximum landing weight line, landing also checks its whole weight against the line at its CG, gear down, for each envelope's curtailment. On a profile with a minimum weight, zero fuel also checks its weight less the weight on the cargo hooks against it: an external load can be released, and no landing is lighter than zero fuel, but for rounding, so no other phase is checked. Each destination alternate's landing is checked against its aerodrome's maximum weight, the maximum landing weight line, and every envelope and lateral envelope as the destination's landing is; its other weight limits are left out, since its weight is never above the destination's landing weight. A weight equal to a limit is within it. On a profile with no CG envelope, every phase has `envelopes: []`. Throws a RangeError for a phase whose weight is negative or not finite, or whose CG arm or lateral CG arm is not finite, for a phase with no lateral CG when the profile has lateral envelopes, and on a profile with no CG envelope whose aircraft isCgRangeOptional says must have one. */
export function checkLoadingPhases(
  profile: AircraftProfile,
  phases: LoadingPhases,
): LoadingPhaseChecks {
  assertCgEnvelopes(profile);
  const limits = resolveWeightLimits(profile);
  const aerodromeMaxWeights = phases.aerodromeMaxWeights;

  const checks: LoadingPhaseChecks = {
    zeroFuel: checkPhase(
      profile,
      'zeroFuel',
      phases.zeroFuel,
      limits.maxZeroFuelWeight,
    ),
    ramp: checkPhase(profile, 'ramp', phases.ramp, limits.maxRampWeight),
    takeoff: checkPhase(
      profile,
      'takeoff',
      phases.takeoff,
      limits.maxTakeoffWeight,
      aerodromeMaxWeights?.takeoff,
    ),
    landing: checkPhase(
      profile,
      'landing',
      phases.landing,
      limits.maxLandingWeight,
      aerodromeMaxWeights?.landing,
    ),
  };
  if (profile.minWeight !== undefined) {
    checks.zeroFuel.minWeight = checkMinWeight(
      profile.minWeight,
      phases.zeroFuel,
    );
  }
  if (phases.alternateLandings !== undefined) {
    checks.alternateLandings = phases.alternateLandings.map((phase, index) => {
      const { aerodrome, maxLandingWeightLines, envelopes, lateralEnvelopes } =
        checkPhase(
          profile,
          'landing',
          phase,
          limits.maxLandingWeight,
          aerodromeMaxWeights?.alternateLandings?.[index],
        );
      return {
        ...(aerodrome && { aerodrome }),
        ...(maxLandingWeightLines && { maxLandingWeightLines }),
        envelopes: envelopes.map(dropWeightMargin),
        ...(lateralEnvelopes && {
          lateralEnvelopes: lateralEnvelopes.map(dropWeightMargin),
        }),
      };
    });
  }
  return checks;
}

function checkMinWeight(
  minWeight: number,
  phase: LoadingPhase,
): MinWeightCheck {
  const weight = phase.weight - (phase.externalLoadWeight ?? 0);
  return {
    minWeight,
    weight,
    weightMargin: weight - minWeight,
    isWithinMinWeight: weight >= minWeight,
  };
}

/** Returns an envelope or lateral envelope check without its weight margin to its top. */
function dropWeightMargin<Check extends { weightMargin?: number }>({
  weightMargin: _weightMargin,
  ...check
}: Check): Omit<Check, 'weightMargin'> {
  return check;
}

function checkPhase(
  profile: AircraftProfile,
  phaseName: LoadingPhaseName,
  phase: LoadingPhase,
  maxWeight: number,
  aerodromeMaxWeight?: number,
): PhaseCheck {
  const { weight, arm, lateralArm } = phase;
  assertFinite('Weight', weight);
  assertAmount('Weight', weight);
  assertFinite('CG arm', arm);
  if (lateralArm !== undefined) {
    assertFinite('Lateral CG arm', lateralArm);
  }
  const weightOnGear = findWeightOnLandingGear(profile, phase);
  const isAtTop = (envelopeMaxWeight: number) =>
    phaseName === 'ramp' ||
    isCheckedAtEnvelopeTop(profile, phase, envelopeMaxWeight, maxWeight);
  const check: PhaseCheck = {
    maxWeight,
    weightMargin: maxWeight - weightOnGear,
    isWithinMaxWeight: weightOnGear <= maxWeight,
    envelopes: profile.cgEnvelopes.map((envelope) =>
      isAtTop(findEnvelopeMaxWeight(envelope))
        ? checkRampEnvelope(envelope, weight, arm)
        : checkCgEnvelope(envelope, weight, arm),
    ),
  };

  if (aerodromeMaxWeight !== undefined) {
    check.aerodrome = {
      maxWeight: aerodromeMaxWeight,
      weightMargin: aerodromeMaxWeight - weight,
      isWithinMaxWeight: weight <= aerodromeMaxWeight,
    };
  }

  const maxGrossWeight = profile.maxExternalLoadGrossWeight;
  const externalLoadWeight = phase.externalLoadWeight ?? 0;
  if (
    maxGrossWeight !== undefined &&
    externalLoadWeight > 0 &&
    (phaseName === 'takeoff' || phaseName === 'landing')
  ) {
    check.externalLoad = {
      weight: externalLoadWeight,
      maxGrossWeight,
      grossWeightMargin: maxGrossWeight - weight,
      isWithinMaxGrossWeight: weight <= maxGrossWeight,
    };
  }

  const line = profile.maxLandingWeightLine;
  if (line !== undefined && phaseName === 'landing') {
    check.maxLandingWeightLines = checkMaxLandingWeightLines(
      profile,
      line,
      weight,
      arm,
    );
  }

  const { lateralEnvelopes = [] } = profile;
  if (lateralEnvelopes.length > 0) {
    const lateral = assertLateralArm(lateralArm);
    check.lateralEnvelopes = lateralEnvelopes.map((envelope) =>
      isAtTop(findLateralEnvelopeMaxWeight(envelope))
        ? checkRampLateralEnvelope(envelope, weight, arm, lateral)
        : checkLateralEnvelope(envelope, weight, arm, lateral),
    );
  }

  return check;
}

function checkRampLateralEnvelope(
  envelope: AnyLateralEnvelope,
  weight: number,
  arm: number,
  lateralArm: number,
): LateralEnvelopeCheck {
  const checkedWeight = Math.min(
    weight,
    findLateralEnvelopeMaxWeight(envelope),
  );
  const { weightMargin: _, ...check } = checkLateralEnvelope(
    envelope,
    checkedWeight,
    arm,
    lateralArm,
  );
  return check;
}

function checkRampEnvelope(
  envelope: CgEnvelope,
  weight: number,
  arm: number,
): EnvelopeCheck {
  const checkedWeight = Math.min(weight, findEnvelopeMaxWeight(envelope));
  const check: EnvelopeCheck = {
    category: envelope.category,
    status: findEnvelopeStatus(envelope, checkedWeight, arm),
  };

  const cgMargins = findCgMargins(envelope, checkedWeight, arm);
  if (cgMargins !== undefined) {
    check.cgMargins = cgMargins;
  }

  return check;
}
