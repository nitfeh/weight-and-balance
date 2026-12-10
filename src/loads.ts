import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Load } from '@/schemas/load.js';
import type { Station } from '@/schemas/station.js';

/** Why a load doesn't fit where it is placed. */
export type LoadProblemCode =
  | 'unknownStation'
  | 'fixedWeightStation'
  | 'personNotOnSeat'
  | 'tooManyPersons';

/** A load that doesn't fit its station, by its index in the load list. */
export interface LoadProblem {
  code: LoadProblemCode;
  loadIndex: number;
  stationId: string;
}

/** Returns every problem with where the loads are placed, in load order. An empty list means every load fits its station. */
export function findLoadProblems(
  profile: AircraftProfile,
  loads: readonly Load[],
): LoadProblem[] {
  const stations = new Map<string, Station>(
    profile.stations.map((station) => [station.id, station]),
  );
  const personsPerStation = new Map<string, number>();
  const problems: LoadProblem[] = [];

  loads.forEach((load, loadIndex) => {
    const code = findLoadProblemCode(
      stations.get(load.stationId),
      load,
      personsPerStation,
    );
    if (code !== undefined) {
      problems.push({ code, loadIndex, stationId: load.stationId });
    }
  });

  return problems;
}

function findLoadProblemCode(
  station: Station | undefined,
  load: Load,
  personsPerStation: Map<string, number>,
): LoadProblemCode | undefined {
  if (station === undefined) {
    return 'unknownStation';
  }
  if (station.type !== 'seatRow' && station.fixedWeight !== undefined) {
    return 'fixedWeightStation';
  }
  if (load.kind === 'object') {
    return undefined;
  }
  if (station.type !== 'seat' && station.type !== 'seatRow') {
    return 'personNotOnSeat';
  }

  const persons = (personsPerStation.get(station.id) ?? 0) + 1;
  personsPerStation.set(station.id, persons);
  const seats = station.type === 'seat' ? 1 : station.seats;
  return persons > seats ? 'tooManyPersons' : undefined;
}

/** Returns how many loads are persons. */
export function countPersons(loads: readonly Load[]): number {
  return loads.filter(({ kind }) => kind === 'person').length;
}
