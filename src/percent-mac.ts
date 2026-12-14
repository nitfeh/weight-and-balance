import { findEnvelopePolygonParts } from '@/cg-envelope.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type {
  CgEnvelope,
  CgLimitPoint,
  CgPercentMacLimits,
  PercentMacLimitPoint,
} from '@/schemas/cg-envelope.js';
import type { MeanAerodynamicChord } from '@/schemas/mean-aerodynamic-chord.js';

/** Returns an arm in percent MAC: its distance aft of LEMAC times 100, divided by the MAC's length. Throws a RangeError when the arm isn't finite. */
export function findPercentMac(arm: number, mac: MeanAerodynamicChord): number {
  assertFinite('Arm', arm);
  return ((arm - mac.leadingEdgeArm) * 100) / mac.length;
}

/** Returns the arm of a CG in percent MAC: LEMAC plus the MAC's length times the percentage, divided by 100. Throws a RangeError when the percentage isn't finite. */
export function findArmFromPercentMac(
  percentMac: number,
  mac: MeanAerodynamicChord,
): number {
  assertFinite('Percent MAC', percentMac);
  return mac.leadingEdgeArm + (mac.length * percentMac) / 100;
}

/** Returns CG limits given in percent MAC as an envelope of arms, point for point. A straight line in percent MAC is a straight line in arm. */
export function convertPercentMacLimitsToArms(
  limits: CgPercentMacLimits,
  mac: MeanAerodynamicChord,
): CgEnvelope {
  const convertLine = (
    points: readonly PercentMacLimitPoint[],
  ): CgLimitPoint[] =>
    points.map(({ weight, percentMac }) => ({
      weight,
      arm: findArmFromPercentMac(percentMac, mac),
    }));

  return {
    category: limits.category,
    forwardLimits: convertLine(limits.forwardLimits),
    aftLimits: convertLine(limits.aftLimits),
  };
}

/** A point on a weight-against-percent-MAC chart. */
export interface PercentMacPoint {
  weight: number;
  percentMac: number;
}

/** A corner of an envelope in percent MAC. `control` is the quadratic Bézier control point of the edge from the previous corner, present when that edge curves. */
export interface PercentMacEnvelopeCorner extends PercentMacPoint {
  control?: PercentMacPoint;
}

/** Returns an envelope's corners in percent MAC, in the order and down to the floor of findEnvelopePolygon, and with a curtailment for the same band, with each control point converted too. Percent MAC is a straight-line function of arm, so straight edges stay straight and curved edges keep their shape. Throws a RangeError for a floor weight findEnvelopePolygon rejects. */
export function findPercentMacEnvelope(
  envelope: CgEnvelope,
  mac: MeanAerodynamicChord,
  floorWeight?: number,
): PercentMacEnvelopeCorner[] {
  return findPercentMacEnvelopeParts(envelope, mac, floorWeight).at(-1) ?? [];
}

/** Returns an envelope in percent MAC for each band of findEnvelopePolygonParts, lowest first, each converted as findPercentMacEnvelope converts one. */
export function findPercentMacEnvelopeParts(
  envelope: CgEnvelope,
  mac: MeanAerodynamicChord,
  floorWeight?: number,
): PercentMacEnvelopeCorner[][] {
  return findEnvelopePolygonParts(envelope, floorWeight).map((part) =>
    part.map(({ weight, arm, control }) => ({
      weight,
      percentMac: findPercentMac(arm, mac),
      ...(control && {
        control: {
          weight: control.weight,
          percentMac: findPercentMac(control.arm, mac),
        },
      }),
    })),
  );
}

/** One envelope in percent MAC, named by its category and by `envelopeIndex`, the envelope's index in the profile. */
export interface PercentMacEnvelope {
  category: string;
  envelopeIndex: number;
  points: PercentMacEnvelopeCorner[];
}

/** Returns each envelope in percent MAC in profile order, down to basic empty weight, or to the minimum weight when the profile's is higher, using the profile's mean aerodynamic chord: one for each band of findEnvelopePolygonParts, lowest first, and one with no points for an envelope that has none. Pair them with envelopes by `envelopeIndex`, not by position. Throws a RangeError when the profile has no mean aerodynamic chord. */
export function findPercentMacEnvelopes(
  profile: AircraftProfile,
): PercentMacEnvelope[] {
  const mac = profile.meanAerodynamicChord;
  if (mac === undefined) {
    throw new RangeError('The profile has no mean aerodynamic chord');
  }
  return profile.cgEnvelopes.flatMap((envelope, envelopeIndex) => {
    const parts = findPercentMacEnvelopeParts(
      envelope,
      mac,
      Math.max(profile.basicEmptyWeight, profile.minWeight ?? 0),
    );
    return (parts.length === 0 ? [[]] : parts).map((points) => ({
      category: envelope.category,
      envelopeIndex,
      points,
    }));
  });
}

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} ${value} is not a finite number`);
  }
}
