import { assertAmount } from '@/assertions.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { CabinRow, CabinZone } from '@/schemas/cabin-zone.js';
import type { CgCurtailment } from '@/schemas/cg-envelope.js';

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

    const seats = station.type === 'seat' ? 1 : station.seats;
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
