import { assertAmount } from '@/assertions.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CabinRow, CabinZone } from '@/schemas/cabin-zone.js';
import type { CgCurtailment } from '@/schemas/cg-envelope.js';
import type { Load } from '@/schemas/load.js';
import type { PassengerDistribution } from '@/schemas/passenger-distribution.js';
import type { SeatRowStation, SeatStation } from '@/schemas/station.js';

// FAA AC 120-27F, Table D-1 (p. D-1): the row factor for 2 to 18 rows, at 2, 3 and 4 seats abreast.
const rowFactors: readonly (readonly [number, number, number])[] = [
  [2.96, 2.73, 2.63],
  [2.41, 2.31, 2.26],
  [2.15, 2.09, 2.06],
  [2.0, 1.95, 1.93],
  [1.89, 1.86, 1.84],
  [1.81, 1.79, 1.77],
  [1.75, 1.73, 1.69],
  [1.7, 1.68, 1.65],
  [1.66, 1.65, 1.62],
  [1.63, 1.59, 1.59],
  [1.6, 1.57, 1.57],
  [1.57, 1.54, 1.54],
  [1.55, 1.52, 1.52],
  [1.53, 1.51, 1.51],
  [1.49, 1.49, 1.49],
  [1.48, 1.48, 1.48],
  [1.46, 1.46, 1.46],
];
const fewestRows = 2;
const fewestSeatsAbreast = 2;

/** Returns the row factor of FAA AC 120-27F Table D-1 for a number of rows and seats abreast. Throws a RangeError outside the table: 2 to 18 rows, 2 to 4 abreast. */
export function findRowFactor(rows: number, seatsAbreast: number): number {
  const factor =
    Number.isInteger(rows) && Number.isInteger(seatsAbreast)
      ? rowFactors[rows - fewestRows]?.[seatsAbreast - fewestSeatsAbreast]
      : undefined;
  if (factor === undefined) {
    throw new RangeError(
      `No row factor for ${rows} rows at ${seatsAbreast} abreast; the table covers 2 to 18 rows at 2 to 4 abreast`,
    );
  }
  return factor;
}

/** Returns the weight per seat to curtail for passenger-weight variation: the standard deviation times the row factor, plus `maleExcess`, the average male weight less the average passenger weight. The weights are in the profile's weight unit, and so is the result. Throws a RangeError for a value that is negative or not finite. */
export function findCurtailmentWeight(
  standardDeviation: number,
  rowFactor: number,
  maleExcess: number,
): number {
  assertAmount('Standard deviation', standardDeviation);
  assertAmount('Row factor', rowFactor);
  assertAmount('Male excess', maleExcess);
  return standardDeviation * rowFactor + maleExcess;
}

/** One seat filled: its arm, and the weight and moment of every seat filled so far. `deviation` is that moment less the same weight at the zone's centroid, negative forward of it. */
export interface SeatingStep {
  arm: number;
  totalWeight: number;
  totalMoment: number;
  deviation: number;
}

/** A zone's curtailment, with its centroid, its seats and each step of filling it forward-most seat first and aft-most seat first. */
export interface ZoneCurtailment extends CgCurtailment {
  centroidArm: number;
  seats: number;
  forwardSeating: SeatingStep[];
  aftSeating: SeatingStep[];
}

/** The curtailment of every zone, and their sum. */
export interface SeatingCurtailment extends CgCurtailment {
  zones: ZoneCurtailment[];
}

/** Returns the curtailment for a weight in each seat of each zone: `seatWeight` is one weight for every zone, or one for each zone in order, in the profile's weight unit. A zone is filled one seat at a time, forward-most seat first and aft-most seat first, and each step's moment is compared with the same weight at the zone's centroid. The zone's forward moment is the largest deviation forward of the forward-most filling, and its aft moment the largest deviation aft of the aft-most filling, each zero when there is none. The curtailment is the zones' sum, in the weight unit times the zones' length unit. At the average passenger weight it covers seating variation for passengers loaded at their zone's centroid (AC 120-27F App. C). At the weight of findCurtailmentWeight it covers passenger-weight variation, to Table D-1's 95 % confidence, for passengers loaded at their own seats; for passengers loaded at their zone's centroid, findPassengerCurtailment adds the two (AC 120-27F D.1). Throws a RangeError for a seat weight that is negative or not finite, for a list of seat weights that is not one for each zone, and for a zone's `centroidArm` outside its rows. */
export function findSeatingCurtailment(
  zones: readonly CabinZone[],
  seatWeight: number | readonly number[],
): SeatingCurtailment {
  const seatWeights =
    typeof seatWeight === 'number' ? zones.map(() => seatWeight) : seatWeight;
  if (typeof seatWeight === 'number') {
    assertAmount('Seat weight', seatWeight);
  } else if (seatWeights.length !== zones.length) {
    throw new RangeError(
      `${seatWeights.length} seat weights for ${zones.length} zones; give one for each zone`,
    );
  }
  seatWeights.forEach((weight) => {
    assertAmount('Seat weight', weight);
  });

  const zoneCurtailments = zones.map((zone, index) =>
    findZoneCurtailment(zone, seatWeights[index] ?? 0),
  );
  return {
    forwardMoment: sumOf(zoneCurtailments, 'forwardMoment'),
    aftMoment: sumOf(zoneCurtailments, 'aftMoment'),
    zones: zoneCurtailments,
  };
}

/** The curtailments for passengers at an average weight loaded at their zone's centroid, and their sum. */
export interface PassengerCurtailment extends CgCurtailment {
  seatingVariation: SeatingCurtailment;
  weightVariation: SeatingCurtailment;
}

/** Returns the curtailment for passengers at an average weight loaded at their zone's centroid: findSeatingCurtailment at `passengerWeight`, the average passenger weight, for seating variation (AC 120-27F App. C), and at `variationWeight`, from findCurtailmentWeight, for passenger-weight variation (App. D), with their sum (D.1). Each weight is one for every zone or one for each zone, in the profile's weight unit. Throws as findSeatingCurtailment does. */
export function findPassengerCurtailment(
  zones: readonly CabinZone[],
  passengerWeight: number | readonly number[],
  variationWeight: number | readonly number[],
): PassengerCurtailment {
  const seatingVariation = findSeatingCurtailment(zones, passengerWeight);
  const weightVariation = findSeatingCurtailment(zones, variationWeight);
  return {
    forwardMoment:
      seatingVariation.forwardMoment + weightVariation.forwardMoment,
    aftMoment: seatingVariation.aftMoment + weightVariation.aftMoment,
    seatingVariation,
    weightVariation,
  };
}

/** Returns a cabin zone of the named seat and seat row stations: one row for each arm, in the profile's length unit, forward to aft, with the seats at that arm. Throws a RangeError for no ids, an id given twice, an id no station has, a station that is not a seat or a seat row, or a seat with a fixed weight, which takes no passenger. Zones from separate calls are not checked against each other. */
export function findCabinZone(
  profile: AircraftProfile,
  stationIds: readonly string[],
): CabinZone {
  if (stationIds.length === 0) {
    throw new RangeError('A cabin zone needs at least one seat station');
  }

  const seatsByArm = new Map<number, number>();
  const seen = new Set<string>();
  for (const id of stationIds) {
    if (seen.has(id)) {
      throw new RangeError(`Station ${id} is named twice`);
    }
    seen.add(id);

    const station = profile.stations.find((candidate) => candidate.id === id);
    if (station === undefined) {
      throw new RangeError(`No station has id ${id}`);
    }
    if (station.type !== 'seat' && station.type !== 'seatRow') {
      throw new RangeError(`Station ${id} is not a seat or a seat row`);
    }
    if (station.type === 'seat' && station.fixedWeight !== undefined) {
      throw new RangeError(`Seat ${id} has a fixed weight`);
    }

    const seats = countSeats(station);
    seatsByArm.set(station.arm, (seatsByArm.get(station.arm) ?? 0) + seats);
  }

  const [first, ...rest] = [...seatsByArm]
    .sort(([a], [b]) => a - b)
    .map(([arm, seats]): CabinRow => ({ arm, seats }));
  if (first === undefined) {
    throw new RangeError('A cabin zone needs at least one seat station');
  }
  return { rows: [first, ...rest] };
}

/** A passenger in a seat: the load's index in the load list, its weight, and the seat's station and arm. */
export interface SeatedPassenger {
  loadIndex: number;
  weight: number;
  stationId: string;
  arm: number;
}

/** A passenger-distribution curtailment: the passengers' moment as loaded, and the passengers heaviest first in the forward-most and in the aft-most seats their zones allow, with each seating's moment. `unzonedPersons` are the load indexes of person loads at seats in no zone, which stay where they are. `unzonedSeats` are the ids, in profile order, of seat and seat row stations in no zone with a seat free after the persons at them, which no passenger is moved to. */
export interface PassengerDistributionCurtailment extends CgCurtailment {
  loadedMoment: number;
  forwardMostSeating: SeatedPassenger[];
  forwardMostMoment: number;
  aftMostSeating: SeatedPassenger[];
  aftMostMoment: number;
  unzonedPersons: number[];
  unzonedSeats: string[];
}

/** Returns the longitudinal curtailment for a loading's passengers sitting in any seats their zones allow. Each zone is a list of seat and seat row stations, as findCabinZone takes; its passengers are the person loads at those stations, except `fixedLoadIndexes`, which keep their seats. With `zoneControl` `count`, the default, each zone holds as many passengers as are loaded there, any of them: the forward-most seating takes each zone's forward-most free seats and seats every zoned passenger in them, heaviest forward-most. With `passenger`, each zone's own passengers are seated in its free seats, heaviest forward-most. The aft-most seating does the same aft. Ties go in load order. No passenger is moved to a seat in no zone. The forward moment is the moment as loaded less the forward-most seating's, and the aft moment the aft-most seating's less the moment as loaded. Objects and loads at other stations stay where they are, and an object takes no seat. The curtailment is for these loads only. Weights are in the profile's weight unit and moments in its weight times length unit. Throws a RangeError as findCabinZone does, for a station in two zones, for a station in a zone with more person loads than seats, and for a fixed load index that is not a person load. */
export function findPassengerDistributionCurtailment(
  profile: AircraftProfile,
  loads: readonly Load[],
  distribution: PassengerDistribution,
): PassengerDistributionCurtailment {
  const fixedLoadIndexes = new Set(distribution.fixedLoadIndexes);
  for (const index of fixedLoadIndexes) {
    if (loads[index]?.kind !== 'person') {
      throw new RangeError(`Load ${index} is not a person load`);
    }
  }

  const zoneIndexes = new Map<string, number>();
  distribution.zones.forEach((stationIds, zoneIndex) => {
    findCabinZone(profile, stationIds);
    for (const id of stationIds) {
      if (zoneIndexes.has(id)) {
        throw new RangeError(`Station ${id} is in two zones`);
      }
      zoneIndexes.set(id, zoneIndex);
    }
  });

  const seatStations = new Map<string, SeatStation | SeatRowStation>();
  for (const station of profile.stations) {
    if (station.type === 'seat' || station.type === 'seatRow') {
      seatStations.set(station.id, station);
    }
  }

  const persons = new Map<string, number>();
  const fixedPersons = new Map<string, number>();
  const passengers: SeatedPassenger[][] = distribution.zones.map(() => []);
  const unzonedPersons: number[] = [];
  loads.forEach(({ stationId, kind, weight }, loadIndex) => {
    const station = seatStations.get(stationId);
    if (kind !== 'person' || station === undefined) {
      return;
    }
    const count = (persons.get(stationId) ?? 0) + 1;
    persons.set(stationId, count);
    const isFixed = fixedLoadIndexes.has(loadIndex);
    const zoneIndex = zoneIndexes.get(stationId);
    if (zoneIndex === undefined) {
      if (!isFixed) {
        unzonedPersons.push(loadIndex);
      }
      return;
    }

    if (count > countSeats(station)) {
      throw new RangeError(
        `Station ${stationId} has more person loads than seats`,
      );
    }
    if (isFixed) {
      fixedPersons.set(stationId, (fixedPersons.get(stationId) ?? 0) + 1);
    } else {
      passengers[zoneIndex]?.push({
        loadIndex,
        weight,
        stationId,
        arm: station.arm,
      });
    }
  });

  const freeSeats = distribution.zones.map((stationIds) =>
    stationIds.flatMap((stationId) => {
      const station = seatStations.get(stationId);
      const free =
        station === undefined
          ? 0
          : countSeats(station) - (fixedPersons.get(stationId) ?? 0);
      return Array.from({ length: free }, () => ({
        stationId,
        arm: station?.arm ?? 0,
      }));
    }),
  );
  const zoneControl = distribution.zoneControl ?? 'count';
  const forwardMostSeating = seatHeaviestFirst(
    passengers,
    freeSeats,
    zoneControl,
    (a, b) => a.arm - b.arm,
  );
  const aftMostSeating = seatHeaviestFirst(
    passengers,
    freeSeats,
    zoneControl,
    (a, b) => b.arm - a.arm,
  );

  const loadedSeating = passengers.flat();
  const loadedMoment = momentOf(loadedSeating);
  const forwardMostMoment = momentOf(forwardMostSeating);
  const aftMostMoment = momentOf(aftMostSeating);
  const momentSize = Math.max(
    ...[loadedSeating, forwardMostSeating, aftMostSeating].map((seating) =>
      seating.reduce((sum, { weight, arm }) => sum + Math.abs(weight * arm), 0),
    ),
  );
  const unzonedSeats = [...seatStations.values()]
    .filter(
      (station) =>
        !zoneIndexes.has(station.id) &&
        !(station.type === 'seat' && station.fixedWeight !== undefined) &&
        countSeats(station) > (persons.get(station.id) ?? 0),
    )
    .map(({ id }) => id);
  return {
    forwardMoment: findMomentShift(forwardMostMoment, loadedMoment, momentSize),
    aftMoment: findMomentShift(loadedMoment, aftMostMoment, momentSize),
    loadedMoment,
    forwardMostSeating,
    forwardMostMoment,
    aftMostSeating,
    aftMostMoment,
    unzonedPersons,
    unzonedSeats,
  };
}

/** Returns the profile with a curtailment added to every CG envelope's, the moments summed with any it already has, in the profile's units. The profile passed in is left as it is. Throws a RangeError for a moment that is negative or not finite. */
export function curtailCgEnvelopes(
  profile: AircraftProfile,
  curtailment: CgCurtailment,
): AircraftProfile {
  assertAmount('Forward moment', curtailment.forwardMoment);
  assertAmount('Aft moment', curtailment.aftMoment);

  return {
    ...profile,
    cgEnvelopes: profile.cgEnvelopes.map((envelope) => ({
      ...envelope,
      curtailment: {
        forwardMoment:
          (envelope.curtailment?.forwardMoment ?? 0) +
          curtailment.forwardMoment,
        aftMoment:
          (envelope.curtailment?.aftMoment ?? 0) + curtailment.aftMoment,
      },
    })),
  };
}

/** Returns the profile with no curtailment on any CG envelope: the manufacturer's limits, for drawing beside the curtailed ones. */
export function removeCgCurtailments(
  profile: AircraftProfile,
): AircraftProfile {
  return {
    ...profile,
    cgEnvelopes: profile.cgEnvelopes.map(
      ({ curtailment: _curtailment, ...envelope }) => envelope,
    ),
  };
}

interface Seat {
  stationId: string;
  arm: number;
}

function seatHeaviestFirst(
  passengers: readonly (readonly SeatedPassenger[])[],
  freeSeats: readonly (readonly Seat[])[],
  zoneControl: PassengerDistribution['zoneControl'],
  seatOrder: (a: Seat, b: Seat) => number,
): SeatedPassenger[] {
  const seat = (
    zonePassengers: readonly SeatedPassenger[],
    seats: readonly Seat[],
  ): SeatedPassenger[] => {
    const inOrder = [...seats].sort(seatOrder);
    return [...zonePassengers]
      .sort((a, b) => b.weight - a.weight || a.loadIndex - b.loadIndex)
      .map((passenger, index) => ({
        ...passenger,
        ...(inOrder[index] ?? passenger),
      }));
  };

  if (zoneControl === 'passenger') {
    return passengers.flatMap((zonePassengers, zoneIndex) =>
      seat(zonePassengers, freeSeats[zoneIndex] ?? []),
    );
  }
  const takenSeats = freeSeats.flatMap((seats, zoneIndex) =>
    [...seats].sort(seatOrder).slice(0, passengers[zoneIndex]?.length ?? 0),
  );
  return seat(passengers.flat(), takenSeats);
}

function momentOf(passengers: readonly SeatedPassenger[]): number {
  return passengers.reduce((sum, { weight, arm }) => sum + weight * arm, 0);
}

function findMomentShift(
  lesser: number,
  greater: number,
  momentSize: number,
): number {
  const shift = greater - lesser;
  const tolerance = 1e-9 * Math.max(1, momentSize);
  if (shift < -tolerance) {
    throw new Error(`Moment shift ${shift} is negative`);
  }
  return Math.max(0, shift);
}

function countSeats(station: SeatStation | SeatRowStation): number {
  return station.type === 'seat' ? 1 : station.seats;
}

function findZoneCurtailment(
  zone: CabinZone,
  seatWeight: number,
): ZoneCurtailment {
  const seatArms = zone.rows
    .flatMap(({ arm, seats }) => Array.from({ length: seats }, () => arm))
    .sort((a, b) => a - b);
  const seats = seatArms.length;
  const foremostArm = seatArms[0] ?? 0;
  const aftmostArm = seatArms.at(-1) ?? 0;
  if (
    zone.centroidArm !== undefined &&
    (zone.centroidArm < foremostArm || zone.centroidArm > aftmostArm)
  ) {
    throw new RangeError(
      `Centroid arm ${zone.centroidArm} is outside the zone's rows, ${foremostArm} to ${aftmostArm}`,
    );
  }
  const centroidArm =
    zone.centroidArm ??
    zone.rows.reduce((sum, { arm, seats: count }) => sum + count * arm, 0) /
      seats;

  const fill = (arms: readonly number[]): SeatingStep[] => {
    let totalMoment = 0;
    return arms.map((arm, index) => {
      const totalWeight = seatWeight * (index + 1);
      totalMoment += seatWeight * arm;
      return {
        arm,
        totalWeight,
        totalMoment,
        deviation: totalMoment - totalWeight * centroidArm,
      };
    });
  };
  const forwardSeating = fill(seatArms);
  const aftSeating = fill([...seatArms].reverse());

  return {
    forwardMoment: Math.max(
      0,
      ...forwardSeating.map(({ deviation }) => -deviation),
    ),
    aftMoment: Math.max(0, ...aftSeating.map(({ deviation }) => deviation)),
    centroidArm,
    seats,
    forwardSeating,
    aftSeating,
  };
}

function sumOf(
  curtailments: readonly CgCurtailment[],
  side: keyof CgCurtailment,
): number {
  return curtailments.reduce((sum, curtailment) => sum + curtailment[side], 0);
}
