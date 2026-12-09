import type { AircraftProfile } from './schemas/aircraft-profile.js';
import type { Load } from './schemas/load.js';

/** A station's weight against its maximum. `weightMargin` is the maximum minus the weight: positive within, negative over. */
export interface StationWeightCheck {
  stationId: string;
  maxWeight: number;
  weight: number;
  weightMargin: number;
  isWithinMaxWeight: boolean;
}

/** The weight across a combined limit's stations against its maximum. `weightMargin` is the maximum minus the weight: positive within, negative over. */
export interface CombinedLimitCheck {
  combinedLimitId: string;
  maxWeight: number;
  weight: number;
  weightMargin: number;
  isWithinMaxWeight: boolean;
}

/** The checks of every station maximum and every combined limit. */
export interface StationWeightChecks {
  stations: StationWeightCheck[];
  combinedLimits: CombinedLimitCheck[];
}

/** Checks the weight at each station that has a maximum, and across each combined limit, in profile order. A station's weight is its fixed weight plus every load placed there. Loads at unknown stations are left out. A weight equal to its maximum is within it. */
export function checkStationWeights(
  profile: AircraftProfile,
  loads: readonly Load[],
): StationWeightChecks {
  const stationWeights = new Map<string, number>();
  for (const station of profile.stations) {
    stationWeights.set(
      station.id,
      station.type === 'seatRow' ? 0 : (station.fixedWeight ?? 0),
    );
  }

  for (const { stationId, weight } of loads) {
    const stationWeight = stationWeights.get(stationId);
    if (stationWeight !== undefined) {
      stationWeights.set(stationId, stationWeight + weight);
    }
  }

  const stations: StationWeightCheck[] = [];
  for (const { id, maxWeight } of profile.stations) {
    if (maxWeight !== undefined) {
      const weight = stationWeights.get(id) ?? 0;
      stations.push({ stationId: id, ...checkWeight(weight, maxWeight) });
    }
  }

  const combinedLimits = (profile.combinedLimits ?? []).map(
    ({ id, stationIds, maxWeight }) => {
      const weight = stationIds.reduce(
        (sum, stationId) => sum + (stationWeights.get(stationId) ?? 0),
        0,
      );
      return { combinedLimitId: id, ...checkWeight(weight, maxWeight) };
    },
  );

  return { stations, combinedLimits };
}

function checkWeight(weight: number, maxWeight: number) {
  return {
    maxWeight,
    weight,
    weightMargin: maxWeight - weight,
    isWithinMaxWeight: weight <= maxWeight,
  };
}
