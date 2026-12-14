import type { LoadingPhase } from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Load } from '@/schemas/load.js';

/** Whether the profile has a cargo hook station. */
export function hasCargoHook(profile: AircraftProfile): boolean {
  return profile.stations.some(({ type }) => type === 'cargoHook');
}

/** Returns the weight of the loads on cargo hook stations. Loads at unknown stations are left out. */
export function findExternalLoadWeight(
  profile: AircraftProfile,
  loads: readonly Load[],
): number {
  const hookIds = new Set(
    profile.stations
      .filter(({ type }) => type === 'cargoHook')
      .map(({ id }) => id),
  );
  return loads
    .filter(({ stationId }) => hookIds.has(stationId))
    .reduce((sum, { weight }) => sum + weight, 0);
}

/** Returns a phase's weight on the landing gear: its weight less its external load when the profile has a maximum external-load gross weight, or else its whole weight. */
export function findWeightOnLandingGear(
  profile: AircraftProfile,
  phase: LoadingPhase,
): number {
  return profile.maxExternalLoadGrossWeight === undefined
    ? phase.weight
    : phase.weight - (phase.externalLoadWeight ?? 0);
}

/** Whether a phase above an envelope's top is checked against the limits there for its external load: when the profile has a maximum external-load gross weight, the phase carries an external load, and the envelope's top is at or above the phase's maximum weight, the limit on the landing gear. */
export function isCheckedAtEnvelopeTop(
  profile: AircraftProfile,
  phase: LoadingPhase,
  envelopeMaxWeight: number,
  phaseMaxWeight: number,
): boolean {
  return (
    profile.maxExternalLoadGrossWeight !== undefined &&
    (phase.externalLoadWeight ?? 0) > 0 &&
    envelopeMaxWeight >= phaseMaxWeight
  );
}
