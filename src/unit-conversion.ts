import {
  type ResolvedFuelPlan,
  areFuelPlanAmountsAgreeing,
} from '@/fuel-plan.js';
import {
  findFuelProblems,
  findMomentTableRange,
  hasMomentTable,
} from '@/fuel.js';
import type { AdverseLoadingOptions } from '@/schemas/adverse-loading.js';
import type { AircraftProfile } from '@/schemas/aircraft-profile.js';
import type { Alternate } from '@/schemas/alternate.js';
import type {
  BallastFuel,
  PermanentBallastOptions,
} from '@/schemas/ballast.js';
import type { BurnSequence } from '@/schemas/burn-sequence.js';
import type { CautionThresholds } from '@/schemas/caution-thresholds.js';
import type { CgLimitPoint } from '@/schemas/cg-envelope.js';
import type { FuelDensity } from '@/schemas/fuel-density.js';
import type { FuelLoad } from '@/schemas/fuel-load.js';
import type { FuelPlan } from '@/schemas/fuel-plan.js';
import type { FuelTank } from '@/schemas/fuel-tank.js';
import type { AnyLateralEnvelope } from '@/schemas/lateral-envelope.js';
import type { Load } from '@/schemas/load.js';
import type { Loading } from '@/schemas/loading.js';
import type { OilDensity } from '@/schemas/oil-density.js';
import type {
  LoadingFuelPlan,
  MaximumPayloadOptions,
} from '@/schemas/payload.js';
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

/** Returns the profile with every weight, arm, lateral arm and moment in `units`, and its floor areas and floor loads in `units.areaUnit`, or in the profile's area unit when `units` has none: a profile in lb and ft² converted to kg alone has its floor loads in kg/ft². On a profile with no area unit, floor loads are converted by weight alone and floor areas kept. A moment table row at the tank's usable capacity becomes the converted capacity less the converted unusable fuel, and a burn sequence step that burns its tanks' usable capacity burns their converted usable capacity, so a full tank stays full. */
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
  const fuelTanks = profile.fuelTanks.map((tank) =>
    convertTank(tank, from, units),
  );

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
    fuelTanks,
    ...(burnSequence && {
      burnSequence: convertBurnSequence(burnSequence, weight, [
        [
          findUsableCapacities(profile.fuelTanks),
          findUsableCapacities(fuelTanks),
        ],
      ]),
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

/**
 * Returns a loading converted from `from`, the units of `profile`, to `to`: every weight, and each load's contact area in `to.areaUnit`, or the profile's area unit when `to` has none; on a profile with no area unit, contact areas are kept. A loading carries no units, so `profile` is the profile the loading was made for, not the one convertProfile returns, `from` is that profile's units, and the result goes with `convertProfile(profile, to)`. Given a converted profile with its own units as `from`, the caller states the loading is already in them. An area unit in `from` on a profile with none is ignored, as convertProfile ignores one in its target. With `from` the same as `to`, the loading comes back unchanged.
 * Fuel that fills its tank, as usable or total fuel, fills the converted tank exactly, fuel that fits its tank fits the converted tank, total fuel up to the top of a moment table stays within the converted table, and ballast fuel that fills the tank, or its moment table, with the tank's fuel load fills it within the converted tank. A burn step that burns its tanks' usable fuel or usable capacity burns their converted amount, and start and taxi fuel, fuel burned or alternate fuel that uses up the usable fuel uses up the converted usable fuel without going past it. A fuel load with no `basis` is usable fuel. Every other value converts raw.
 * Throws a RangeError when `from` is not the profile's units.
 */
export function convertLoading(
  profile: AircraftProfile,
  loading: Loading,
  from: ProfileUnits,
  to: ProfileUnits,
): Loading {
  if (
    from.weightUnit !== profile.weightUnit ||
    from.lengthUnit !== profile.lengthUnit ||
    (from.areaUnit !== undefined &&
      profile.areaUnit !== undefined &&
      from.areaUnit !== profile.areaUnit)
  ) {
    throw new RangeError(
      `Loading units ${formatUnits(from)} are not its profile's ${formatUnits(profile)}: pass the profile the loading was made for`,
    );
  }

  // In the same weight unit, every weight stays as it is.
  const isSameWeightUnit = from.weightUnit === to.weightUnit;
  const weight = (value: number): number =>
    convertWeight(value, from.weightUnit, to.weightUnit);
  const fromAreaUnit = profile.areaUnit;
  const area = (value: number): number =>
    fromAreaUnit === undefined
      ? value
      : convertArea(value, fromAreaUnit, to.areaUnit ?? fromAreaUnit);
  const convertedTankList = profile.fuelTanks.map((tank) =>
    convertTank(tank, from, to),
  );
  const tanks = new Map(profile.fuelTanks.map((tank) => [tank.id, tank]));
  const convertedTanks = new Map(
    convertedTankList.map((tank) => [tank.id, tank]),
  );
  const convertFuelLoad = (fuelLoad: FuelLoad): FuelLoad => {
    const tank = tanks.get(fuelLoad.tankId);
    const converted = convertedTanks.get(fuelLoad.tankId);
    if (tank === undefined || converted === undefined || isSameWeightUnit) {
      return { ...fuelLoad, weight: weight(fuelLoad.weight) };
    }

    // Fuel that fits its tank never converts past the converted tank.
    const usableCapacity = tank.capacity - tank.unusableFuel;
    const convertedUsableCapacity = converted.capacity - converted.unusableFuel;
    if (fuelLoad.basis !== 'total') {
      return {
        ...fuelLoad,
        weight:
          fuelLoad.weight === usableCapacity
            ? convertedUsableCapacity
            : fuelLoad.weight < usableCapacity
              ? Math.min(weight(fuelLoad.weight), convertedUsableCapacity)
              : weight(fuelLoad.weight),
      };
    }

    const usable = fuelLoad.weight - tank.unusableFuel;
    if (fuelLoad.weight === tank.capacity || usable === usableCapacity) {
      return { ...fuelLoad, weight: converted.capacity };
    }
    // Total fuel up to the top of a moment table stays within it.
    if (
      hasMomentTable(tank) &&
      hasMomentTable(converted) &&
      usable === findMomentTableRange(tank).highestWeight
    ) {
      const top = findMomentTableRange(converted).highestWeight;
      return {
        ...fuelLoad,
        weight: findFitBelow(
          top + converted.unusableFuel,
          (total) => total - converted.unusableFuel <= top,
        ),
      };
    }
    return {
      ...fuelLoad,
      weight:
        fuelLoad.weight < tank.capacity
          ? Math.min(weight(fuelLoad.weight), converted.capacity)
          : weight(fuelLoad.weight),
    };
  };

  const fuelLoads = loading.fuelLoads.map(convertFuelLoad);
  const convertBallastFuel = (entry: BallastFuel): BallastFuel => {
    const tank = tanks.get(entry.tankId);
    const converted = convertedTanks.get(entry.tankId);
    if (tank === undefined || converted === undefined || entry.weight === 0) {
      return { ...entry, weight: weight(entry.weight) };
    }

    const loadIndex = loading.fuelLoads.findIndex(
      ({ tankId }) => tankId === entry.tankId,
    );
    const usable = findLoadUsableFuel(loading.fuelLoads[loadIndex], tank);
    const convertedUsable = findLoadUsableFuel(fuelLoads[loadIndex], converted);
    // The tank's usable capacity, or the top of its moment table, which the fuel load and the ballast fuel fill together.
    const tops: [number, number][] = [
      [
        tank.capacity - tank.unusableFuel,
        converted.capacity - converted.unusableFuel,
      ],
    ];
    if (hasMomentTable(tank) && hasMomentTable(converted)) {
      tops.push([
        findMomentTableRange(tank).highestWeight,
        findMomentTableRange(converted).highestWeight,
      ]);
    }
    const filled = tops
      .filter(([top]) =>
        isFillingRoom(
          entry.weight,
          (ballastWeight) => usable + ballastWeight <= top,
          usable + entry.weight === top,
        ),
      )
      .map(([, convertedTop]) => convertedTop);
    if (filled.length === 0 || isSameWeightUnit) {
      return { ...entry, weight: weight(entry.weight) };
    }
    const top = Math.min(...filled);
    return {
      ...entry,
      weight: findFitBelow(
        top - convertedUsable,
        (ballastWeight) => convertedUsable + ballastWeight <= top,
      ),
    };
  };

  // The usable fuel, summed as findFuelUsedProblems sums it.
  const usableFuel =
    findFuelProblems(profile, loading.fuelLoads).length === 0
      ? sumUsableFuel(loading.fuelLoads, tanks)
      : undefined;
  const convertedUsableFuel = sumUsableFuel(fuelLoads, convertedTanks);
  // Fuel used that leaves no usable fuel, as findFuelUsedProblems checks it (an alternate's fuel added to the fuel used before it), leaves none of the converted usable fuel, without going past it either way.
  const convertFuelUsed = (
    fuelUsed: number,
    usedBefore: number,
    convertedUsedBefore: number,
    isAlternateFuel: boolean,
  ): number => {
    if (isSameWeightUnit || usableFuel === undefined) {
      return weight(fuelUsed);
    }
    const isWithin = (total: number, before: number, value: number): boolean =>
      value <= total - before && before + value <= total;
    const isUsingUp =
      (isAlternateFuel
        ? usedBefore + fuelUsed <= usableFuel
        : fuelUsed <= usableFuel - usedBefore) &&
      (fuelUsed === usableFuel - usedBefore ||
        usedBefore + fuelUsed === usableFuel ||
        !isWithin(usableFuel, usedBefore, findNextNumber(fuelUsed, 1)));
    return isUsingUp
      ? findFitBelow(convertedUsableFuel - convertedUsedBefore, (value) =>
          isWithin(convertedUsableFuel, convertedUsedBefore, value),
        )
      : weight(fuelUsed);
  };
  const startAndTaxiFuel = convertFuelUsed(
    loading.startAndTaxiFuel,
    0,
    0,
    false,
  );
  const fuelBurned = convertFuelUsed(
    loading.fuelBurned,
    loading.startAndTaxiFuel,
    startAndTaxiFuel,
    false,
  );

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
    loads: loading.loads.map((load) => convertLoad(load, weight, area)),
    fuelLoads,
    startAndTaxiFuel,
    fuelBurned,
    ...(burnSequence && {
      burnSequence: convertBurnSequence(burnSequence, weight, [
        [
          findUsableCapacities(profile.fuelTanks),
          findUsableCapacities(convertedTankList),
        ],
        [
          findTankUsableFuel(loading.fuelLoads, tanks),
          findTankUsableFuel(fuelLoads, convertedTanks),
        ],
      ]),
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
      alternates: alternates.map((alternate) =>
        convertAlternate(alternate, weight, (alternateFuel) =>
          convertFuelUsed(
            alternateFuel,
            loading.startAndTaxiFuel + loading.fuelBurned,
            startAndTaxiFuel + fuelBurned,
            true,
          ),
        ),
      ),
    }),
  };
}

/** Returns caution thresholds converted from `from`, the units of the profile they go with, to `to`: arms as lengths, weights as weights, and the floor load in `to.areaUnit`, or `from.areaUnit` when `to` has none; with no area unit in `from`, the floor load converts by weight alone. */
export function convertCautionThresholds(
  thresholds: CautionThresholds,
  from: ProfileUnits,
  to: ProfileUnits,
): CautionThresholds {
  const weight = (value: number): number =>
    convertWeight(value, from.weightUnit, to.weightUnit);
  const length = (value: number): number =>
    convertLength(value, from.lengthUnit, to.lengthUnit);
  const { cgArm, lateralArm, phaseWeight, stationWeight, floorLoad } =
    thresholds;
  const fromAreaUnit = from.areaUnit;

  return {
    ...(cgArm !== undefined && { cgArm: length(cgArm) }),
    ...(lateralArm !== undefined && { lateralArm: length(lateralArm) }),
    ...(phaseWeight !== undefined && { phaseWeight: weight(phaseWeight) }),
    ...(stationWeight !== undefined && {
      stationWeight: weight(stationWeight),
    }),
    ...(floorLoad !== undefined && {
      floorLoad:
        fromAreaUnit === undefined
          ? weight(floorLoad)
          : convertFloorLoad(
              floorLoad,
              { weightUnit: from.weightUnit, areaUnit: fromAreaUnit },
              {
                weightUnit: to.weightUnit,
                areaUnit: to.areaUnit ?? fromAreaUnit,
              },
            ),
    }),
  };
}

/** Returns adverse-loading options converted from `from`, the units of the profile they go with, to `to`: the occupant weight and the minimum fuel. */
export function convertAdverseLoadingOptions(
  options: AdverseLoadingOptions,
  from: ProfileUnits,
  to: ProfileUnits,
): AdverseLoadingOptions {
  const weight = (value: number): number =>
    convertWeight(value, from.weightUnit, to.weightUnit);
  const { occupantWeight, minimumFuel } = options;

  return {
    ...options,
    ...(occupantWeight !== undefined && {
      occupantWeight: weight(occupantWeight),
    }),
    ...(minimumFuel !== undefined && { minimumFuel: weight(minimumFuel) }),
  };
}

/** Returns permanent ballast options converted from `from`, the units of the profile they go with, to `to`: the arm, the lateral arm and the adverse-loading options. */
export function convertPermanentBallastOptions(
  options: PermanentBallastOptions,
  from: ProfileUnits,
  to: ProfileUnits,
): PermanentBallastOptions {
  const length = (value: number): number =>
    convertLength(value, from.lengthUnit, to.lengthUnit);
  const { lateralArm } = options;

  return {
    ...options,
    installedEquipmentIds: [...options.installedEquipmentIds],
    arm: length(options.arm),
    ...(lateralArm !== undefined && { lateralArm: length(lateralArm) }),
    adverseLoading: convertAdverseLoadingOptions(
      options.adverseLoading,
      from,
      to,
    ),
  };
}

/** Returns a fuel plan converted from `from`, the units of the profile it goes with, to `to`: every amount, `ballastFuel` included in a plan with every amount, as findLoadingFuelPlan gives one. Such a plan's takeoff fuel is the converted ramp fuel less the start and taxi fuel, and its reserve fuel that less the trip fuel, trip fuel within the takeoff fuel kept within it, when its amounts agree as findFuelPlanProblems requires; otherwise each amount converts on its own. A plan that fills the tanks is best made with findLoadingFuelPlan from the converted loading on the converted profile: one converted on its own can round past the converted tanks' capacity. */
export function convertFuelPlan(
  plan: ResolvedFuelPlan,
  from: ProfileUnits,
  to: ProfileUnits,
): ResolvedFuelPlan;
export function convertFuelPlan(
  plan: FuelPlan,
  from: ProfileUnits,
  to: ProfileUnits,
): FuelPlan;
export function convertFuelPlan(
  plan: FuelPlan | LoadingFuelPlan,
  from: ProfileUnits,
  to: ProfileUnits,
): FuelPlan | LoadingFuelPlan;
export function convertFuelPlan(
  plan: FuelPlan | LoadingFuelPlan,
  from: ProfileUnits,
  to: ProfileUnits,
): FuelPlan | LoadingFuelPlan {
  const weight = (value: number): number =>
    convertWeight(value, from.weightUnit, to.weightUnit);
  const startAndTaxiFuel = weight(plan.startAndTaxiFuel);

  if ('rampFuel' in plan) {
    const { ballastFuel } = plan;
    const rampFuel = weight(plan.rampFuel);
    const amounts = { rampFuel, startAndTaxiFuel };
    const ballast =
      ballastFuel === undefined ? {} : { ballastFuel: weight(ballastFuel) };
    // Amounts that disagree, or trip fuel over takeoff fuel, stay so.
    if (!areFuelPlanAmountsAgreeing(plan) || plan.tripFuel > plan.takeoffFuel) {
      return {
        ...amounts,
        takeoffFuel: weight(plan.takeoffFuel),
        tripFuel: weight(plan.tripFuel),
        reserveFuel: weight(plan.reserveFuel),
        ...ballast,
      };
    }
    // Takeoff and reserve fuel follow from the converted amounts.
    const takeoffFuel = rampFuel - startAndTaxiFuel;
    const tripFuel = Math.min(weight(plan.tripFuel), takeoffFuel);
    return {
      ...amounts,
      takeoffFuel,
      tripFuel,
      reserveFuel: takeoffFuel - tripFuel,
      ...ballast,
    };
  }
  if (!('reserveFuel' in plan)) {
    return {
      startAndTaxiFuel,
      takeoffFuel: weight(plan.takeoffFuel),
      tripFuel: weight(plan.tripFuel),
    };
  }
  if ('takeoffFuel' in plan) {
    return {
      startAndTaxiFuel,
      takeoffFuel: weight(plan.takeoffFuel),
      reserveFuel: weight(plan.reserveFuel),
    };
  }
  return {
    startAndTaxiFuel,
    tripFuel: weight(plan.tripFuel),
    reserveFuel: weight(plan.reserveFuel),
  };
}

/** Returns maximum payload options converted from `from`, the units of the profile they go with, to `to`: the fuel plan, each aircraft item load's weight and contact area, the aerodromes' maximum weights and each alternate's fuel and maximum landing weight. A contact area converts to `to.areaUnit`, or stays in `from.areaUnit` when `to` has none or `from` has no area unit. A fuel plan that fills the tanks is best made with findLoadingFuelPlan from the converted loading on the converted profile: one converted on its own can round past the converted tanks' capacity. */
export function convertMaximumPayloadOptions(
  options: MaximumPayloadOptions,
  from: ProfileUnits,
  to: ProfileUnits,
): MaximumPayloadOptions {
  const weight = (value: number): number =>
    convertWeight(value, from.weightUnit, to.weightUnit);
  const fromAreaUnit = from.areaUnit;
  const area = (value: number): number =>
    fromAreaUnit === undefined
      ? value
      : convertArea(value, fromAreaUnit, to.areaUnit ?? fromAreaUnit);
  const {
    aircraftItemLoads,
    aerodromeMaxTakeoffWeight,
    aerodromeMaxLandingWeight,
    alternates,
  } = options;

  return {
    ...options,
    installedEquipmentIds: [...options.installedEquipmentIds],
    fuelPlan: convertFuelPlan(options.fuelPlan, from, to),
    ...(aircraftItemLoads && {
      aircraftItemLoads: aircraftItemLoads.map((load) =>
        convertLoad(load, weight, area),
      ),
    }),
    ...(aerodromeMaxTakeoffWeight !== undefined && {
      aerodromeMaxTakeoffWeight: weight(aerodromeMaxTakeoffWeight),
    }),
    ...(aerodromeMaxLandingWeight !== undefined && {
      aerodromeMaxLandingWeight: weight(aerodromeMaxLandingWeight),
    }),
    ...(alternates && {
      alternates: alternates.map((alternate) =>
        convertAlternate(alternate, weight, weight),
      ),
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
    // A row at the usable capacity stays at it, as the engine finds it from the converted tank.
    const usableCapacity = tank.capacity - tank.unusableFuel;
    return {
      ...fields,
      momentTable: tank.momentTable.map((row) => ({
        weight:
          row.weight === usableCapacity
            ? fields.capacity - fields.unusableFuel
            : weight(row.weight),
        moment: convertMoment(row.moment, from, to),
      })),
    };
  }

  return {
    ...fields,
    arm: convertLength(tank.arm, from.lengthUnit, to.lengthUnit),
  };
}

/** An amount in each tank, by tank id, before and after conversion. */
type TankAmounts = readonly [
  ReadonlyMap<string, number>,
  ReadonlyMap<string, number>,
];

/** Converts each step's weight; a step that burns exactly its tanks' amount in one of `amounts`, summed as the engine sums a step's fuel, burns their converted amount. */
function convertBurnSequence(
  burnSequence: BurnSequence,
  weight: (value: number) => number,
  amounts: readonly TankAmounts[],
): BurnSequence {
  const sumStep = (
    tankAmounts: ReadonlyMap<string, number>,
    tankIds: readonly string[],
  ): number =>
    tankIds.reduce((sum, tankId) => sum + (tankAmounts.get(tankId) ?? 0), 0);

  return burnSequence.map((step) => {
    const matched = amounts.find(
      ([before]) => sumStep(before, step.tankIds) === step.weight,
    );
    return {
      tankIds: [...step.tankIds],
      ...(step.weight !== undefined && {
        weight:
          matched === undefined
            ? weight(step.weight)
            : sumStep(matched[1], step.tankIds),
      }),
    };
  });
}

function findUsableCapacities(tanks: readonly FuelTank[]): Map<string, number> {
  return new Map(
    tanks.map((tank) => [tank.id, tank.capacity - tank.unusableFuel]),
  );
}

function findTankUsableFuel(
  fuelLoads: readonly FuelLoad[],
  tanks: ReadonlyMap<string, FuelTank>,
): Map<string, number> {
  return new Map(
    fuelLoads.map((fuelLoad) => [
      fuelLoad.tankId,
      findLoadUsableFuel(fuelLoad, tanks.get(fuelLoad.tankId)),
    ]),
  );
}

/** Returns a fuel load's usable fuel as resolveUsableFuel finds it, a load with no `basis` being usable fuel, and none for no load. */
function findLoadUsableFuel(
  fuelLoad: FuelLoad | undefined,
  tank: FuelTank | undefined,
): number {
  if (fuelLoad === undefined) {
    return 0;
  }
  return (
    fuelLoad.weight -
    (fuelLoad.basis === 'total' ? (tank?.unusableFuel ?? 0) : 0)
  );
}

function sumUsableFuel(
  fuelLoads: readonly FuelLoad[],
  tanks: ReadonlyMap<string, FuelTank>,
): number {
  return fuelLoads.reduce(
    (sum, fuelLoad) =>
      sum + findLoadUsableFuel(fuelLoad, tanks.get(fuelLoad.tankId)),
    0,
  );
}

/** Returns `value`, or the nearest number below it, stepping a floating-point number at a time and at most 64 times, that `fits` accepts; never less than zero. */
function findFitBelow(
  value: number,
  fits: (candidate: number) => boolean,
): number {
  let candidate = value;
  for (
    let step = 0;
    step < 64 && candidate > 0 && !fits(candidate);
    step += 1
  ) {
    candidate = findNextNumber(candidate, -1);
  }
  return Math.max(candidate, 0);
}

/** Whether `value` fills the room `fits` allows: it fits, and it fills it exactly or the next number above it doesn't fit. */
function isFillingRoom(
  value: number,
  fits: (candidate: number) => boolean,
  isExact: boolean,
): boolean {
  return fits(value) && (isExact || !fits(findNextNumber(value, 1)));
}

/** Returns the floating-point number next to a nonnegative one, above it or, for a positive one, below it. */
function findNextNumber(value: number, direction: 1 | -1): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  view.setBigUint64(0, view.getBigUint64(0) + BigInt(direction));
  return view.getFloat64(0);
}

function convertLoad(
  load: Load,
  weight: (value: number) => number,
  area: (value: number) => number,
): Load {
  return {
    ...load,
    weight: weight(load.weight),
    ...(load.contactArea !== undefined && {
      contactArea: area(load.contactArea),
    }),
  };
}

function convertAlternate(
  alternate: Alternate,
  weight: (value: number) => number,
  alternateFuel: (value: number) => number,
): Alternate {
  return {
    ...alternate,
    alternateFuel: alternateFuel(alternate.alternateFuel),
    ...(alternate.aerodromeMaxLandingWeight !== undefined && {
      aerodromeMaxLandingWeight: weight(alternate.aerodromeMaxLandingWeight),
    }),
  };
}

function formatUnits({
  weightUnit,
  lengthUnit,
  areaUnit,
}: ProfileUnits): string {
  return [weightUnit, lengthUnit, areaUnit ?? 'no area unit'].join(', ');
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
