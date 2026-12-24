import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Load } from '@/schemas/load.js';

/** A station's weight against its maximum. `weightMargin` is the maximum minus the weight: positive within, negative over. */
export interface StationWeightCheck {
  stationId: string;
  maxWeight: number;
  weight: number;
  weightMargin: number;
  isWithinMaxWeight: boolean;
}

/** A seat's weight of persons, with its fixed weight, against its minimum. `weightMargin` is the weight minus the minimum: positive within, negative below. */
export interface StationMinWeightCheck {
  stationId: string;
  minWeight: number;
  weight: number;
  weightMargin: number;
  isWithinMinWeight: boolean;
}

/** The weight across a combined limit's stations against its maximum. `weightMargin` is the maximum minus the weight: positive within, negative over. */
export interface CombinedLimitCheck {
  combinedLimitId: string;
  maxWeight: number;
  weight: number;
  weightMargin: number;
  isWithinMaxWeight: boolean;
}

/** The checks of every station maximum and every combined limit, and when a seat has a minimum weight, of every seat minimum. */
export interface StationWeightChecks {
  stations: StationWeightCheck[];
  stationMinWeights?: StationMinWeightCheck[];
  combinedLimits: CombinedLimitCheck[];
}

/** Checks the weight at each station that has a maximum, and across each combined limit, in profile order. A station's weight is its fixed weight plus every load placed there. Loads at unknown stations are left out; a combined limit naming an unknown station throws a RangeError, since its weight can't be summed. When a seat has a minimum weight, also checks each seat's minimum in profile order against its fixed weight and the person loads placed there; objects, ballast among them, don't count. A weight equal to its maximum or minimum is within it. */
export function checkStationWeights(
  profile: AircraftProfile,
  loads: readonly Load[],
): StationWeightChecks {
  const stationWeights = new Map<string, number>();
  for (const station of profile.stations) {
    stationWeights.set(
      station.id,
      'fixedWeight' in station ? (station.fixedWeight ?? 0) : 0,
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
      const weight = stationIds.reduce((sum, stationId) => {
        const stationWeight = stationWeights.get(stationId);
        if (stationWeight === undefined) {
          throw new RangeError(
            `Combined limit "${id}" names no station "${stationId}"`,
          );
        }
        return sum + stationWeight;
      }, 0);
      return { combinedLimitId: id, ...checkWeight(weight, maxWeight) };
    },
  );

  const minimums = profile.stations.flatMap((station) =>
    station.type === 'seat' && station.minWeight !== undefined
      ? [{ station, minWeight: station.minWeight }]
      : [],
  );
  if (minimums.length === 0) {
    return { stations, combinedLimits };
  }

  const stationMinWeights = minimums.map(
    ({ station, minWeight }): StationMinWeightCheck => {
      const weight = loads
        .filter(
          ({ stationId, kind }) =>
            stationId === station.id && kind === 'person',
        )
        .reduce((sum, load) => sum + load.weight, station.fixedWeight ?? 0);
      return {
        stationId: station.id,
        minWeight,
        weight,
        weightMargin: weight - minWeight,
        isWithinMinWeight: weight >= minWeight,
      };
    },
  );
  return { stations, stationMinWeights, combinedLimits };
}

function checkWeight(weight: number, maxWeight: number) {
  return {
    maxWeight,
    weight,
    weightMargin: maxWeight - weight,
    isWithinMaxWeight: weight <= maxWeight,
  };
}
