import type { LoadingPhase, LoadingPhases } from '@/loading-phases.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';

/** The loading at takeoff and landing with the landing gear retracted. */
export interface GearUpPhases {
  takeoff: LoadingPhase;
  landing: LoadingPhase;
}

/** Returns the takeoff and landing phases with the landing gear retracted: the same weight, the moment plus the profile's gear retraction moment change, and the CG arm from them. A lateral moment and lateral arm stay as they are. Throws a RangeError when the profile has no gear retraction moment change. */
export function findGearUpPhases(
  profile: AircraftProfile,
  phases: LoadingPhases,
): GearUpPhases {
  const momentChange = profile.gearRetractionMomentChange;
  if (momentChange === undefined) {
    throw new RangeError('The profile has no gear retraction moment change');
  }
  return {
    takeoff: retractGear(phases.takeoff, momentChange),
    landing: retractGear(phases.landing, momentChange),
  };
}

function retractGear(phase: LoadingPhase, momentChange: number): LoadingPhase {
  const gearUpMoment = phase.moment + momentChange;
  return {
    ...phase,
    moment: gearUpMoment,
    arm: gearUpMoment / phase.weight,
  };
}
