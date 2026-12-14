import { assertAmount } from '@/assertions.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Load } from '@/schemas/load.js';
import type { CargoStation } from '@/schemas/station.js';

/** A station's whole weight on its floor area against its maximum floor load. `weight` is its fixed weight plus every load placed there; `floorLoad` is the weight divided by the floor area; `floorLoadMargin` is the maximum minus the floor load: positive within, negative over. `contactArea` is the sum of its loads' contact areas. */
export interface StationFloorLoadCheck {
  stationId: string;
  weight: number;
  floorArea: number;
  floorLoad: number;
  maxFloorLoad: number;
  floorLoadMargin: number;
  isWithinMaxFloorLoad: boolean;
  contactArea: number;
  isContactAreaWithinFloorArea: boolean;
}

/** A load's weight on its contact area against its station's maximum floor load. `floorLoad` is the weight divided by the contact area; `floorLoadMargin` is the maximum minus the floor load: positive within, negative over. */
export interface LoadFloorLoadCheck {
  loadIndex: number;
  stationId: string;
  weight: number;
  contactArea: number;
  floorLoad: number;
  maxFloorLoad: number;
  floorLoadMargin: number;
  isWithinMaxFloorLoad: boolean;
}

/** A load with weight at a station with a maximum floor load but no contact area, so its own floor load is not checked. */
export interface UncheckedFloorLoad {
  loadIndex: number;
  stationId: string;
}

/** The floor load checks of a loading: each station with a floor area, each load with a contact area, and the loads not checked. */
export interface FloorLoadChecks {
  stations: StationFloorLoadCheck[];
  loads: LoadFloorLoadCheck[];
  withoutContactArea: UncheckedFloorLoad[];
}

/** Returns the load a weight puts on each unit of the area it bears on: the weight divided by the area (FAA-H-8083-1B pp. 9‑9–9‑10). Throws a RangeError when the weight is negative or not finite, or the area isn't positive and finite. */
export function findFloorLoad(weight: number, area: number): number {
  assertAmount('Weight', weight);
  if (!Number.isFinite(area) || area <= 0) {
    throw new RangeError(`Area ${area} is not a positive number`);
  }
  return weight / area;
}

/** Checks the floor loads at each cargo station with a maximum floor load: in profile order, the station's fixed weight plus every load placed there on its floor area, when it has one; in load order, each load's weight on its contact area. A load with weight and no contact area is listed in `withoutContactArea` instead. A floor load equal to its maximum is within it. Loads at unknown stations and at stations without a maximum floor load are left out. */
export function checkFloorLoads(
  profile: AircraftProfile,
  loads: readonly Load[],
): FloorLoadChecks {
  const floorStations = new Map<
    string,
    CargoStation & { maxFloorLoad: number }
  >();
  for (const station of profile.stations) {
    if (station.type === 'cargo' && station.maxFloorLoad !== undefined) {
      floorStations.set(station.id, {
        ...station,
        maxFloorLoad: station.maxFloorLoad,
      });
    }
  }

  const loadChecks: LoadFloorLoadCheck[] = [];
  const withoutContactArea: UncheckedFloorLoad[] = [];
  loads.forEach(({ stationId, weight, contactArea }, loadIndex) => {
    const station = floorStations.get(stationId);
    if (station === undefined) {
      return;
    }
    if (contactArea === undefined) {
      if (weight > 0) {
        withoutContactArea.push({ loadIndex, stationId });
      }
      return;
    }
    loadChecks.push({
      loadIndex,
      stationId,
      weight,
      contactArea,
      ...checkFloorLoad(weight, contactArea, station.maxFloorLoad),
    });
  });

  const stationChecks: StationFloorLoadCheck[] = [];
  for (const station of floorStations.values()) {
    if (station.floorArea === undefined) {
      continue;
    }
    let weight = station.fixedWeight ?? 0;
    let contactArea = 0;
    for (const load of loads) {
      if (load.stationId === station.id) {
        weight += load.weight;
        contactArea += load.contactArea ?? 0;
      }
    }
    stationChecks.push({
      stationId: station.id,
      weight,
      floorArea: station.floorArea,
      ...checkFloorLoad(weight, station.floorArea, station.maxFloorLoad),
      contactArea,
      isContactAreaWithinFloorArea: contactArea <= station.floorArea,
    });
  }

  return {
    stations: stationChecks,
    loads: loadChecks,
    withoutContactArea,
  };
}

function checkFloorLoad(weight: number, area: number, maxFloorLoad: number) {
  const floorLoad = weight / area;
  return {
    floorLoad,
    maxFloorLoad,
    floorLoadMargin: maxFloorLoad - floorLoad,
    isWithinMaxFloorLoad: floorLoad <= maxFloorLoad,
  };
}
