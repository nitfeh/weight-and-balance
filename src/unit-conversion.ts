import { findMomentTableRange, hasMomentTable } from '@/fuel.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { BallastFuel } from '@/schemas/ballast.js';
import type { BurnSequence } from '@/schemas/burn-sequence.js';
import type { CgLimitPoint } from '@/schemas/cg-envelope.js';
import type { FuelDensity } from '@/schemas/fuel-density.js';
import type { FuelLoad } from '@/schemas/fuel-load.js';
import type { FuelTank } from '@/schemas/fuel-tank.js';
import type { AnyLateralEnvelope } from '@/schemas/lateral-envelope.js';
import type { Loading } from '@/schemas/loading.js';
import type { OilDensity } from '@/schemas/oil-density.js';
import type { ProfileFile } from '@/schemas/profile-file.js';
import type { Station } from '@/schemas/station.js';
import type {
  AreaUnit,
  FloorLoadUnits,
  LengthUnit,
  ProfileUnits,
  VolumeUnit,
  WeightUnit,
} from '@/schemas/units.js';

// Exact equivalents from NIST Handbook 44 (2027), Appendix C: 1 pound is
// 453.592 37 grams (p. C-27); 1 inch is 2.54 centimeters and 1 foot 0.3048
// meter (p. C-21); 1 US gallon is 231 cubic inches (p. C-25), which is
// 3.785 411 784 liters (p. C-16), and 1 liquid quart is 57.75 cubic inches
// (p. C-26), a quarter of that. 1 square inch is 6.4516 square centimeters
// and 1 square foot 929.0304 square centimeters (p. C-11), the squares of the
// length equivalents.
const kilogramsPer: Record<WeightUnit, number> = {
  lb: 0.45359237,
  kg: 1,
};

const millimetersPer: Record<LengthUnit, number> = {
  in: 25.4,
  ft: 304.8,
  m: 1000,
  cm: 10,
  mm: 1,
};

const squareMillimetersPer: Record<AreaUnit, number> = {
  in2: 645.16,
  ft2: 92903.04,
  m2: 1_000_000,
  cm2: 100,
  mm2: 1,
};

const litersPer: Record<VolumeUnit, number> = {
  usGallon: 3.785411784,
  usQuart: 0.946352946,
  liter: 1,
};

/** Returns a weight in another weight unit. Throws a RangeError when the weight isn't finite. */
export function convertWeight(
  weight: number,
  fromUnit: WeightUnit,
  toUnit: WeightUnit,
): number {
  return convertValue('Weight', weight, kilogramsPer, fromUnit, toUnit);
}

/** Returns a length, such as an arm, in another length unit. Throws a RangeError when the length isn't finite. */
export function convertLength(
  length: number,
  fromUnit: LengthUnit,
  toUnit: LengthUnit,
): number {
  return convertValue('Length', length, millimetersPer, fromUnit, toUnit);
}

/** Returns an area, such as a floor or contact area, in another area unit. Throws a RangeError when the area isn't finite. */
export function convertArea(
  area: number,
  fromUnit: AreaUnit,
  toUnit: AreaUnit,
): number {
  return convertValue('Area', area, squareMillimetersPer, fromUnit, toUnit);
}

/** Returns a floor load, weight per area, in another weight and area unit. Throws a RangeError when the floor load isn't finite. */
export function convertFloorLoad(
  floorLoad: number,
  from: FloorLoadUnits,
  to: FloorLoadUnits,
): number {
  // A target area unit holds this many source area units.
  return convertArea(
    convertWeight(floorLoad, from.weightUnit, to.weightUnit),
    to.areaUnit,
    from.areaUnit,
  );
}

/** Returns a volume in another volume unit. Throws a RangeError when the volume isn't finite. */
export function convertVolume(
  volume: number,
  fromUnit: VolumeUnit,
  toUnit: VolumeUnit,
): number {
  return convertValue('Volume', volume, litersPer, fromUnit, toUnit);
}

/** Returns a full moment in another weight and length unit. Throws a RangeError when the moment isn't finite. */
export function convertMoment(
  moment: number,
  from: ProfileUnits,
  to: ProfileUnits,
): number {
  return convertLength(
    convertWeight(moment, from.weightUnit, to.weightUnit),
    from.lengthUnit,
    to.lengthUnit,
  );
}

/** Returns the profile with every weight, arm, lateral arm and moment in `units`, and its floor areas and floor loads in `units.areaUnit`, or in the profile's area unit when `units` has none: a profile in lb and ft² converted to kg alone has its floor loads in kg/ft². On a profile with no area unit, floor loads are converted by weight alone and floor areas kept. */
export function convertProfile(
  profile: AircraftProfile,
  units: ProfileUnits,
): AircraftProfile {
  const from: ProfileUnits = {
    weightUnit: profile.weightUnit,
    lengthUnit: profile.lengthUnit,
  };
  const weight = (value: number): number =>
    convertWeight(value, from.weightUnit, units.weightUnit);
  const length = (value: number): number =>
    convertLength(value, from.lengthUnit, units.lengthUnit);
  const point = (limit: CgLimitPoint): CgLimitPoint => ({
    weight: weight(limit.weight),
    arm: length(limit.arm),
  });
  const fromAreaUnit = profile.areaUnit;
  const areaUnit =
    fromAreaUnit === undefined ? undefined : (units.areaUnit ?? fromAreaUnit);
  const area = (value: number): number =>
    fromAreaUnit === undefined || areaUnit === undefined
      ? value
      : convertArea(value, fromAreaUnit, areaUnit);
  const floorLoad = (value: number): number =>
    fromAreaUnit === undefined || areaUnit === undefined
      ? weight(value)
      : convertFloorLoad(
          value,
          { weightUnit: from.weightUnit, areaUnit: fromAreaUnit },
          { weightUnit: units.weightUnit, areaUnit },
        );

  const {
    basicEmptyLateralArm,
    emptyWeightCgRange,
    maxLandingWeightLine,
    maxZeroFuelWeight,
    maxExternalLoadGrossWeight,
    minWeight,
    burnSequence,
    meanAerodynamicChord,
    gearRetractionMomentChange,
    combinedLimits,
    optionalEquipment,
    lateralEnvelopes,
  } = profile;

  return {
    ...profile,
    weightUnit: units.weightUnit,
    lengthUnit: units.lengthUnit,
    ...(areaUnit !== undefined && { areaUnit }),
    basicEmptyWeight: weight(profile.basicEmptyWeight),
    basicEmptyArm: length(profile.basicEmptyArm),
    ...(basicEmptyLateralArm !== undefined && {
      basicEmptyLateralArm: length(basicEmptyLateralArm),
    }),
    ...(emptyWeightCgRange && {
      emptyWeightCgRange: {
        forwardArm: length(emptyWeightCgRange.forwardArm),
        aftArm: length(emptyWeightCgRange.aftArm),
      },
    }),
    maxRampWeight: weight(profile.maxRampWeight),
    maxTakeoffWeight: weight(profile.maxTakeoffWeight),
    maxLandingWeight: weight(profile.maxLandingWeight),
    ...(maxLandingWeightLine && {
      maxLandingWeightLine: maxLandingWeightLine.map((linePoint) => ({
        arm: length(linePoint.arm),
        weight: weight(linePoint.weight),
      })),
    }),
    ...(maxZeroFuelWeight !== undefined && {
      maxZeroFuelWeight: weight(maxZeroFuelWeight),
    }),
    ...(maxExternalLoadGrossWeight !== undefined && {
      maxExternalLoadGrossWeight: weight(maxExternalLoadGrossWeight),
    }),
    ...(minWeight !== undefined && { minWeight: weight(minWeight) }),
    stations: profile.stations.map((station) =>
      convertStation(station, weight, length, area, floorLoad),
    ),
    fuelTanks: profile.fuelTanks.map((tank) => convertTank(tank, from, units)),
    ...(burnSequence && {
      burnSequence: convertBurnSequence(burnSequence, weight),
    }),
    cgEnvelopes: profile.cgEnvelopes.map((envelope) => ({
      ...envelope,
      forwardLimits: envelope.forwardLimits.map(point),
      aftLimits: envelope.aftLimits.map(point),
      ...(envelope.curtailment && {
        curtailment: {
          forwardMoment: convertMoment(
            envelope.curtailment.forwardMoment,
            from,
            units,
          ),
          aftMoment: convertMoment(envelope.curtailment.aftMoment, from, units),
        },
      }),
    })),
    ...(lateralEnvelopes && {
      lateralEnvelopes: lateralEnvelopes.map((envelope) =>
        convertLateralEnvelope(envelope, weight, length),
      ),
    }),
    ...(meanAerodynamicChord && {
      meanAerodynamicChord: {
        leadingEdgeArm: length(meanAerodynamicChord.leadingEdgeArm),
        length: length(meanAerodynamicChord.length),
      },
    }),
    ...(gearRetractionMomentChange !== undefined && {
      gearRetractionMomentChange: convertMoment(
        gearRetractionMomentChange,
        from,
        units,
      ),
    }),
    ...(combinedLimits && {
      combinedLimits: combinedLimits.map((limit) => ({
        ...limit,
        stationIds: [...limit.stationIds],
        maxWeight: weight(limit.maxWeight),
      })),
    }),
    ...(optionalEquipment && {
      optionalEquipment: optionalEquipment.map((item) => ({
        ...item,
        weight: weight(item.weight),
        arm: length(item.arm),
        ...(item.lateralArm !== undefined && {
          lateralArm: length(item.lateralArm),
        }),
      })),
    }),
  };
}

/** Returns the profile file with its profile in `units`. */
export function convertProfileFile(
  file: ProfileFile,
  units: ProfileUnits,
): ProfileFile {
  return { ...file, profile: convertProfile(file.profile, units) };
}

/** Returns a loading for `profile` with every weight in `units`, and each load's contact area in `units.areaUnit`, or the profile's area unit when `units` has none; on a profile with no area unit, contact areas are kept. A fuel load that fills its tank, as usable or total fuel, fills the converted tank exactly. Ballast fuel that fills the tank, or its moment table, with the tank's fuel load is converted as the converted room left above that load, to the last floating-point number that still fits. */
export function convertLoading(
  profile: AircraftProfile,
  loading: Loading,
  units: ProfileUnits,
): Loading {
  const weight = (value: number): number =>
    convertWeight(value, profile.weightUnit, units.weightUnit);
  const fromAreaUnit = profile.areaUnit;
  const area = (value: number): number =>
    fromAreaUnit === undefined
      ? value
      : convertArea(value, fromAreaUnit, units.areaUnit ?? fromAreaUnit);
  const tanks = new Map(profile.fuelTanks.map((tank) => [tank.id, tank]));
  const convertFuelLoad = (fuelLoad: FuelLoad): FuelLoad => {
    const tank = tanks.get(fuelLoad.tankId);
    if (tank === undefined) {
      return { ...fuelLoad, weight: weight(fuelLoad.weight) };
    }

    const capacity = weight(tank.capacity);
    if (fuelLoad.basis === 'total') {
      return {
        ...fuelLoad,
        weight:
          fuelLoad.weight === tank.capacity
            ? capacity
            : weight(fuelLoad.weight),
      };
    }

    return {
      ...fuelLoad,
      weight:
        fuelLoad.weight === tank.capacity - tank.unusableFuel
          ? capacity - weight(tank.unusableFuel)
          : weight(fuelLoad.weight),
    };
  };

  const fuelLoads = loading.fuelLoads.map(convertFuelLoad);
  const convertBallastFuel = (entry: BallastFuel): BallastFuel => {
    const tank = tanks.get(entry.tankId);
    const loadIndex = loading.fuelLoads.findIndex(
      ({ tankId }) => tankId === entry.tankId,
    );
    const fuelLoad = loading.fuelLoads[loadIndex];
    const convertedLoad = fuelLoads[loadIndex];
    if (tank === undefined || entry.weight === 0) {
      return { ...entry, weight: weight(entry.weight) };
    }

    // The tank's usable capacity, or the top of its moment table, which the fuel load and the ballast fuel fill together.
    const tops: [number, number][] = [
      [
        tank.capacity - tank.unusableFuel,
        weight(tank.capacity) - weight(tank.unusableFuel),
      ],
    ];
    if (hasMomentTable(tank)) {
      const { highestWeight } = findMomentTableRange(tank);
      tops.push([highestWeight, weight(highestWeight)]);
    }
    const usable = (
      load: FuelLoad | undefined,
      unusableFuel: number,
    ): number =>
      load === undefined
        ? 0
        : load.basis === 'usable'
          ? load.weight
          : load.weight - unusableFuel;
    const inTank = usable(fuelLoad, tank.unusableFuel) + entry.weight;
    const filled = tops
      .filter(([top]) => top === inTank)
      .map(([, convertedTop]) => convertedTop);
    if (filled.length === 0) {
      return { ...entry, weight: weight(entry.weight) };
    }
    const top = Math.min(...filled);
    const convertedUsable = usable(convertedLoad, weight(tank.unusableFuel));
    let ballastWeight = top - convertedUsable;
    // The sum can round past the top by a number or so; step back until it doesn't.
    while (convertedUsable + ballastWeight > top) {
      ballastWeight -= convertedUsable + ballastWeight - top;
    }
    return { ...entry, weight: ballastWeight };
  };

  const {
    burnSequence,
    ballastFuel,
    aerodromeMaxTakeoffWeight,
    aerodromeMaxLandingWeight,
    alternates,
  } = loading;

  return {
    ...loading,
    installedEquipmentIds: [...loading.installedEquipmentIds],
    loads: loading.loads.map((load) => ({
      ...load,
      weight: weight(load.weight),
      ...(load.contactArea !== undefined && {
        contactArea: area(load.contactArea),
      }),
    })),
    fuelLoads,
    startAndTaxiFuel: weight(loading.startAndTaxiFuel),
    fuelBurned: weight(loading.fuelBurned),
    ...(burnSequence && {
      burnSequence: convertBurnSequence(burnSequence, weight),
    }),
    ...(ballastFuel && {
      ballastFuel: ballastFuel.map(convertBallastFuel),
    }),
    ...(aerodromeMaxTakeoffWeight !== undefined && {
      aerodromeMaxTakeoffWeight: weight(aerodromeMaxTakeoffWeight),
    }),
    ...(aerodromeMaxLandingWeight !== undefined && {
      aerodromeMaxLandingWeight: weight(aerodromeMaxLandingWeight),
    }),
    ...(alternates && {
      alternates: alternates.map((alternate) => ({
        ...alternate,
        alternateFuel: weight(alternate.alternateFuel),
        ...(alternate.aerodromeMaxLandingWeight !== undefined && {
          aerodromeMaxLandingWeight: weight(
            alternate.aerodromeMaxLandingWeight,
          ),
        }),
      })),
    }),
  };
}

/** Returns a fuel density in another weight and volume unit. */
export function convertFuelDensity(
  density: FuelDensity,
  weightUnit: WeightUnit,
  volumeUnit: VolumeUnit,
): FuelDensity {
  return convertDensity(density, weightUnit, volumeUnit);
}

/** Returns an oil density in another weight and volume unit. */
export function convertOilDensity(
  density: OilDensity,
  weightUnit: WeightUnit,
  volumeUnit: VolumeUnit,
): OilDensity {
  return convertDensity(density, weightUnit, volumeUnit);
}

function convertDensity(
  density: FuelDensity | OilDensity,
  weightUnit: WeightUnit,
  volumeUnit: VolumeUnit,
): FuelDensity {
  // A target volume unit holds this many source volume units.
  return {
    weight: convertVolume(
      convertWeight(density.weight, density.weightUnit, weightUnit),
      volumeUnit,
      density.volumeUnit,
    ),
    weightUnit,
    volumeUnit,
  };
}

function convertLateralEnvelope(
  envelope: AnyLateralEnvelope,
  weight: (value: number) => number,
  length: (value: number) => number,
): AnyLateralEnvelope {
  if ('bands' in envelope) {
    const point = ({
      arm,
      lateralArm,
    }: {
      arm: number;
      lateralArm: number;
    }) => ({
      arm: length(arm),
      lateralArm: length(lateralArm),
    });
    return {
      ...envelope,
      bands: envelope.bands.map((band) => ({
        maxWeight: weight(band.maxWeight),
        leftLimits: band.leftLimits.map(point),
        rightLimits: band.rightLimits.map(point),
      })),
    };
  }

  const point = ({
    weight: at,
    lateralArm,
  }: {
    weight: number;
    lateralArm: number;
  }) => ({ weight: weight(at), lateralArm: length(lateralArm) });
  return {
    ...envelope,
    leftLimits: envelope.leftLimits.map(point),
    rightLimits: envelope.rightLimits.map(point),
  };
}

function convertStation(
  station: Station,
  weight: (value: number) => number,
  length: (value: number) => number,
  area: (value: number) => number,
  floorLoad: (value: number) => number,
): Station {
  const converted = { ...station, arm: length(station.arm) };
  if (converted.type === 'cargo') {
    if (converted.maxFloorLoad !== undefined) {
      converted.maxFloorLoad = floorLoad(converted.maxFloorLoad);
    }
    if (converted.floorArea !== undefined) {
      converted.floorArea = area(converted.floorArea);
    }
  }
  if (station.lateralArm !== undefined) {
    converted.lateralArm = length(station.lateralArm);
  }
  if (station.maxWeight !== undefined) {
    converted.maxWeight = weight(station.maxWeight);
  }
  if ('fixedWeight' in converted && converted.fixedWeight !== undefined) {
    converted.fixedWeight = weight(converted.fixedWeight);
  }
  if (converted.type === 'seat' && converted.minWeight !== undefined) {
    converted.minWeight = weight(converted.minWeight);
  }
  return converted;
}

function convertTank(
  tank: FuelTank,
  from: ProfileUnits,
  to: ProfileUnits,
): FuelTank {
  const weight = (value: number): number =>
    convertWeight(value, from.weightUnit, to.weightUnit);
  const fields = {
    id: tank.id,
    capacity: weight(tank.capacity),
    unusableFuel: weight(tank.unusableFuel),
    ...(tank.lateralArm !== undefined && {
      lateralArm: convertLength(
        tank.lateralArm,
        from.lengthUnit,
        to.lengthUnit,
      ),
    }),
  };

  if (hasMomentTable(tank)) {
    return {
      ...fields,
      momentTable: tank.momentTable.map((row) => ({
        weight: weight(row.weight),
        moment: convertMoment(row.moment, from, to),
      })),
    };
  }

  return {
    ...fields,
    arm: convertLength(tank.arm, from.lengthUnit, to.lengthUnit),
  };
}

function convertBurnSequence(
  burnSequence: BurnSequence,
  weight: (value: number) => number,
): BurnSequence {
  return burnSequence.map((step) => ({
    tankIds: [...step.tankIds],
    ...(step.weight !== undefined && { weight: weight(step.weight) }),
  }));
}

function convertValue<Unit extends string>(
  name: string,
  value: number,
  factors: Record<Unit, number>,
  fromUnit: Unit,
  toUnit: Unit,
): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} ${value} is not a finite number`);
  }

  return fromUnit === toUnit
    ? value
    : (value * factors[fromUnit]) / factors[toUnit];
}
