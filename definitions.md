# Definitions

Weight and balance terms this package uses, quoted from the glossary of the [FAA Aircraft Weight and Balance Handbook, FAA-H-8083-1B](https://www.faa.gov/sites/faa.gov/files/2023-09/Weight_Balance_Handbook.pdf) (2016). Each entry gives the glossary page. AC 120‑27F marks a term from [FAA Advisory Circular 120‑27F, Aircraft Weight and Balance Control](https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC_120-27F.pdf) (2019), with its paragraph and page. GAMA marks a term from GAMA Specification No. 1, the standard format most aircraft certificated under 14 CFR part 23 use (p. G‑1). ICAO marks a term from [ICAO Annex 6, Operation of Aircraft, Part I](https://www.icao.int/sites/default/files/safety/CAPSCA/PublishingImages/Pages/ICAO-SARPs-%28Annexes-and-PANS%29/Annex%206.pdf) (11th edition, 2018), with its page or paragraph.

The FAA warns that empty-weight terms differ between manuals, partly because of the rule an aircraft was certificated under. Under the older CAR part 3, empty weight includes only undrainable oil; under 14 CFR part 23 it includes full oil (p. G‑1). Check which empty weight a profile's manual gives.

This package says "weight" throughout. ICAO calls the same thing "mass".

## Position and moment

**Reference datum** (GAMA, p. G‑4). "An imaginary vertical plane from which all horizontal distances are measured for balance purposes."

**Datum** (p. G‑2). "An imaginary vertical plane or line from which all measurements of arms are taken. The datum is established by the manufacturer. Once the datum has been selected, all moment arms and the location of CG range are measured from this point."

**Arm** (GAMA, p. G‑1). "The horizontal distance from the reference datum to the CG of an item. The algebraic sign is plus (+) if measured aft of the datum or to the right side of the center line when considering a lateral calculation. The algebraic sign is minus (–) if measured forward of the datum or the left side of the center line when considering a lateral calculation."
In this package: `arm`, `basicEmptyArm`.

**Station** (GAMA, p. G‑5). "A location along the airplane fuselage usually given in terms of distance from the reference datum."
In this package, a `Station` is a place a load goes: a seat, a row of seats, a cargo area, an aircraft item or a cargo hook, each at an arm. A seat, cargo area or aircraft item with a `fixedWeight` has that weight on board on every flight and takes no load. Each station's `id` is its own: two stations with one id are a profile problem, and so is a combined limit naming an id no station has. `findLoadingBreakdown` gives every station's weight, arm and moment for a loading, and every tank's fuel at ramp, takeoff and landing.

**Structural station** (p. G‑5). "A location in the aircraft, such as a bulkhead, that is identified by a number designating its distance in inches or percent MAC from the datum. The datum is, therefore, identified as station zero. The stations and arms are identical. An item located at station +50 would have an arm of 50 inches."

**Centroid** (p. G‑2). "The distance in inches aft of the datum of the center of a compartment or a fuel tank for weight and balance purposes."
In this package, a fuel tank has either a fixed `arm` or a `momentTable`: rows of usable fuel weight and full moment, read in a straight line between rows (FAA p. 6‑3). A weight outside the table is an `outsideMomentTable` problem, and fuel left below it after fuel used is a `remainingFuelBelowMomentTable` problem. No fuel has no moment. A table that stops below the tank's usable capacity is a `momentTableBelowCapacity` profile problem. A `CabinZone`'s centroid is the seats of each row times its arm, summed and divided by the zone's seats (AC 120‑27F, §C.3.2, p. C‑2), unless the zone gives a `centroidArm`.

**Moment** (GAMA, p. G‑4). "The product of the weight of an item multiplied by its arm. (Moment divided by a constant is used to simplify balance calculations by reducing the number of digits; see reduction factor.)"
In this package, a moment is converted to other units by both the weight and the length factor (`convertMoment`), and `convertProfile` converts every weight, arm and moment of a profile in one step, and its floor areas and floor loads to a target area unit, keeping the profile's when none is given (so kilograms alone give kg/ft²), with the exact equivalents of NIST Handbook 44, Appendix C. A reduction factor stays the same in any units. A profile's `gearRetractionMomentChange` is the full moment the landing gear adds when it retracts, positive aft. `findGearUpPhases` adds it to the takeoff and landing moments, and `findViolations` checks those gear-up CGs against every envelope as well, marking each violation it finds there `isGearUp`.

**Reduction factor** (p. G‑4). "A number, usually 100 or 1,000, by which a moment is divided to produce a smaller number that is less likely to cause mathematical errors when computing the center of gravity."

In this package, `ReductionFactor` (`reductionFactorSchema`) is 1, 100 or 1,000, where 1 is a full moment. An `envelopeOutOfReach` problem names the factor when the envelope's arms read as moments divided by it, `CgMomentLimits` and `FuelMomentIndexTable` take the factor their moments are printed with, and `findMomentEnvelope` and `findMomentEnvelopes` divide their moments by the factor passed to them.

**Moment index** (p. G‑4). "The moment (weight times arm) divided by a reduction factor."
In this package, `findMomentIndex` divides a full moment by a `ReductionFactor` and `findMomentFromIndex` multiplies it back. `findArmFromMomentIndex` gives the CG of a weight and its moment index: the index times the factor, divided by the weight. `convertMomentIndexTable` turns a fuel table printed as moment indexes into a `FuelMomentTable` of full moments. Inside the package every moment is full.

**Center of gravity (CG)** (GAMA, p. G‑2). "The point at which an airplane would balance if suspended. Its distance from the reference datum is determined by dividing the total moment by the total weight of the airplane. It is the mass center of the aircraft, or the theoretical point at which the entire weight of the aircraft is assumed to be concentrated. It may be expressed in percent of MAC (mean aerodynamic cord [sic]) or in inches from the reference datum."

**CG arm** (GAMA, p. G‑2). "The arm obtained by adding the airplane's individual moments and dividing the sum by the total weight."
In this package: `findLoadingAtFuelUsed` gives it after any amount of fuel used from ramp to landing, or to the farthest destination alternate's landing, and `findCgPath` gives it at each point where the way fuel comes out changes, with weight and moment changing in a straight line between them. `checkCgPath` gives the stretches of fuel used over which it is outside each envelope, and with `toFuelExhausted` checks on until no usable fuel is left.

**Delta (Δ)** (p. G‑2). "The Greek symbol “Δ” means a change in something. ΔCG means a change in the center of gravity location."
In this package, `findCgShift` gives ΔCG when weight is shifted with the total weight unchanged, and `findWeightToShift`, `findShiftDistance` and `findTotalWeightFromShift` solve the same equation for the other three values. Distances and changes are positive aft. `findPercentMacShift` gives ΔCG in percent MAC, and `findCgAfterWeightChange` gives the weight and CG after weight is added or removed.

**Butt (or buttock) line zero** (p. G‑2). "A line through the symmetrical center of an aircraft from nose to tail. It serves as the datum for measuring the arms used to determine the lateral CG. Lateral moments that cause the aircraft to rotate clockwise are positive (+), and those that cause it to rotate counterclockwise are negative (–)."
In this package, a lateral arm is measured from butt line zero, positive right: `basicEmptyLateralArm` on a profile, and `lateralArm` on each station, fuel tank and optional equipment item. A profile with `basicEmptyLateralArm` has lateral data and needs a `lateralArm` on every one of them; a missing one is a `missingLateralArm` profile problem, and lateral arms without `basicEmptyLateralArm` a `missingEmptyLateralArm` problem. A tank's lateral arm holds for any amount of its fuel, with a fixed arm or a moment table.

**Lateral offset moment** (p. G‑3). "The moment, in pound inches, of a force that tends to rotate a helicopter about its longitudinal axis. The lateral offset moment is the product of the weight of the object and its distance from butt line zero. Lateral offset moments that tend to rotate the aircraft clockwise are positive, and those that tend to rotate it counterclockwise are negative."
In this package, a profile with lateral data gives every loading phase, point of the CG path, gear-up phase and breakdown row a `lateralMoment`, a full lateral offset moment in the profile's units, and a `lateralArm`, the lateral CG.
Lateral limits a manual gives as weight against lateral offset moment are `LateralMomentLimits`, and `convertLateralMomentLimitsToArms` turns them into a `LateralEnvelope` straight in moment, with each point's lateral arm its full lateral offset moment divided by its weight.

## Weights

**Empty weight** (p. G‑2). "The weight of the airframe, engines, all permanently installed equipment, and unusable fuel. Depending upon the part of the federal regulations under which the aircraft was certificated, either the undrainable oil or full reservoir of oil is included."
In this package, a profile's `oilInEmptyWeight` says which: `full` or `undrainable`. Left out, the engine doesn't assume either.

**Standard empty weight** (GAMA, p. G‑4). "The weight of a standard airplane including unusable fuel, full operating fluids, and full oil."

**Basic empty weight** (GAMA, p. G‑2). "Standard empty weight plus optional equipment."
In this package: `basicEmptyWeight`. `findEmptyWeight` returns the empty weight with a chosen set of optional equipment installed.

**Equipment list** (p. G‑3). "A list of items approved by the FAA for installation in a particular aircraft. The list includes the name, part number, weight, and arm of the component. Installation or removal of an item in the equipment list is considered to be a minor alteration."
In this package: `optionalEquipment`, each item with a weight, an arm and whether basic empty weight includes it. A source citation for the list is `equipmentList`. `findLoadingBreakdown` gives each item installed or removed against basic empty weight, a removed one with a negative weight and moment.

**Basic operating weight (BOW)** (p. G‑2). "The empty weight of the aircraft plus the weight of the required crew, their baggage, and other standard items, such as meals and potable water."
In this package: basic empty weight plus every station's `fixedWeight`. `findBasicOperatingWeight` returns it with a chosen set of optional equipment installed.

**Basic operating index** (p. G‑2). "The moment of the airplane at its basic operating weight divided by the appropriate reduction factor."

**Payload** (GAMA, p. G‑4). "The weight of occupants, cargo, and baggage."
The handbook's chapter on large aircraft (p. 9‑10): "The primary function of a transport or cargo aircraft is to carry payload, which is the portion of the useful load, passengers, or cargo that produces revenue."
In this package, a `Load` is a person or an object at a station. `countPersons` counts the person loads, crew included. Payload is every load but those at aircraft items holding oil or unusable fuel, crew included unless the crew is a station's `fixedWeight` in basic operating weight, as the handbook's BOW includes the crew. With neither those loads nor ballast fuel aboard, it is zero fuel weight less basic operating weight. `findMaximumPayload` gives the most a planned flight can carry (p. 9‑10): the least of each maximum weight less the fuel aboard at its phase and the operating weight, which is the basic operating weight plus the oil and unusable fuel loads it is given. The handbook's "fuel tank load" is the plan's `takeoffFuel` and its "estimated fuel burn en route" the `tripFuel`. `findRemainingPayload` gives a loading's payload and the weight it can still take before a weight limit, and on a profile with a cargo hook the weight the hooks can still take. The figures are not rounded, and a display should round them down; rounded down or not, a loading exactly at one can be a unit in the last place over a limit.

**Useful load** (GAMA, p. G‑5). "The difference between takeoff weight, or ramp weight if applicable, and basic empty weight."

**Zero fuel weight** (p. G‑5). "The weight of an aircraft without fuel."
In this package: `zeroFuel` from `findLoadingPhases`, basic operating weight plus every load and any ballast fuel. Unusable fuel is already in it, through empty weight. Ballast fuel is counted as unusable fuel is, because it is never burned: its weight is on board at every point of the flight.

**Ramp weight** (p. G‑4). "The zero fuel weight plus all of the usable fuel on board."
In this package: `ramp` from `findLoadingPhases`. A fuel plan's `rampFuel` is the usable fuel on board at the ramp.

**Takeoff weight** (p. G‑5). "The weight of an aircraft just before beginning the takeoff roll. It is the ramp weight minus the weight of the fuel burned during start and taxi."
In this package: `takeoff` from `findLoadingPhases`, the ramp weight minus a loading's `startAndTaxiFuel`. A fuel plan's `takeoffFuel` is its ramp fuel minus its `startAndTaxiFuel`.

**Landing weight** (p. G‑3). "The takeoff weight of an aircraft minus the fuel burned and/or dumped en route."
In this package: `landing` from `findLoadingPhases`, the takeoff weight minus a loading's `fuelBurned`. With a loading's `alternates`, `alternateLandings` gives the landing at each destination alternate as well: the landing weight minus its `alternateFuel`. Fuel dumped is not modelled: a landing weight is always takeoff weight less fuel burned. Fuel used comes out of the tanks by a `burnSequence`, the loading's or else the profile's: steps taken in order, each burning its tanks together in proportion to the fuel in them, for its `weight` or until they are empty. With no sequence, it comes out of every tank in proportion to its usable fuel. A sequence that names an unknown tank or leaves one out is a profile problem. A fuel plan's `tripFuel` is a loading's `fuelBurned`, and its `reserveFuel` is the fuel left at landing.

## Weight limits

**Maximum ramp weight** (GAMA, p. G‑3). "The maximum weight approved for ground maneuver. It includes weight of start, taxi, and runup fuel."
In this package: `maxRampWeight`.

**Maximum taxi weight** (p. G‑4). "The maximum weight approved for ground maneuvers. This is the same as maximum ramp weight."

**Maximum takeoff weight** (GAMA, p. G‑3). "The maximum weight approved for the start of the takeoff run."
In this package: `maxTakeoffWeight`.

**Maximum landing weight** (GAMA, p. G‑3). "The maximum weight approved for the landing touchdown."
In this package: `maxLandingWeight`, the profile's structural maximum, the same at every aerodrome.
Some aircraft also have a maximum landing weight that depends on the CG. For some SR22s, Note 6 of TCDS A00009CH puts one "along the line between 141.4 inches at 3210 lbs and 142.7 inches at 3400 lbs" (Fig. 2‑15, p. 2‑10). A profile gives it as `maxLandingWeightLine`: points of arm and weight, straight in arm between them, with the end weights held forward and aft of them. It applies with `maxLandingWeight`. `checkLoadingPhases` checks each landing against it for every envelope, the destination's and each alternate's, as `maxLandingWeightLines`: the whole weight, hook loads included, at the CG with the gear down, against the line's least weight over the CG range the envelope's curtailment leaves. `findViolations` reports `overMaxLandingWeightLine` and `findCautions` `nearMaxLandingWeightLine`, with the phase weight threshold, for an envelope the landing is not above, and only where the line reads below `maxLandingWeight` or the landing carries an external load that `maxLandingWeight` leaves out: elsewhere a landing over the line is over `maxLandingWeight` too, which is reported. `findRemainingPayload` lists the room to the line, which holds only for weight added or removed at the landing's CG, and leaves it out of `remainingPayload`; `findMaximumPayload` leaves it out, as it does the CG limits. Ballast searches clear it, and `findBallastFuel` at flight fuel exhausted too, a landing at zero fuel weight. A line that never reads below `maxLandingWeight`, nor, on a profile with a cargo hook, below `maxExternalLoadGrossWeight`, between the envelopes' foremost and aftmost points is a `maxLandingWeightLineNeverBinds` profile problem. `findMaxLandingWeightOnLine` reads a line at an arm.

Some charts mark the part of an envelope above the maximum landing weight "takeoff only" and add: "If takeoff weight is more than landing weight of 2,950 pounds, allow flight time for fuel burn-off to 2,950 pounds before landing" (Figs. 5‑5 and 5‑8, pp. 5‑4 and 5‑6). It is the same envelope: Fig. 5‑1 gives "3,100 lb takeoff/flight" and "2,950 lb landing" (p. 5‑2), so a takeoff or flight there is within and a landing there is over the maximum landing weight. In this package the takeoff-only region is the envelope above `maxLandingWeight`, flat, or above `maxLandingWeightLine`, along the line. A landing weight is the takeoff weight "minus the fuel burned and/or dumped en route" (p. G‑3), so a flight that takes off there burns fuel before it can land: Fig. 5‑3's airplane would "burn 77 pounds" (p. 5‑6), and Fig. 9‑36 finds "the amount of weight the aircraft must lose to reach the maximum allowable landing weight", 171,000 − 142,500 = 28,500 lb (p. 9‑12). `findFuelBurnBeforeLanding` returns that burn for a loading: the least fuel burned after takeoff after which every point to the planned landing is within `maxLandingWeight`, on the weight on the landing gear, and the line as `checkLoadingPhases` reads it for each envelope of a category, and whether the takeoff itself is within them. Fuel dumped counts as burned, taken from the tanks as the burn sequence takes it. With a line, the excess at takeoff is not that burn, since the line moves with the CG as fuel burns. The destination's aerodrome maximum and the destination alternates are left out, and CG limits in flight are `checkCgPath`'s.

**Aerodrome maximum weight.** Neither glossary has an entry. ICAO 5.2.7 b) and c) limit the takeoff weight, and the estimated landing weight "at the aerodrome of intended landing and at any destination alternate aerodrome", to the maximum the flight manual gives "for the pressure-altitude appropriate to the elevation of those aerodromes"; 5.2.7 d) adds the noise-certification maximums, and 5.2.7 a) and 5.2.11 the weight at which the aeroplane can take off, climb and land in the distance available. These Standards (5.2.2 to 5.2.11) apply to the large aeroplanes of Parts IIIA and IIIB of ICAO Annex 8 (5.2.1); the check holds for any aircraft whose figure the caller has.
In this package, the caller gives the figure for this flight at each aerodrome, the lowest maximum that applies there, worked out from the flight manual and the aerodrome: a loading's `aerodromeMaxTakeoffWeight` for the departure, `aerodromeMaxLandingWeight` for the destination, and each alternate's own `aerodromeMaxLandingWeight`. The engine works none of them out. Each is checked against the whole weight, hook loads included, as an `overAerodromeMaxWeight` violation, and limits `findMaximumPayload` and `findRemainingPayload` as `aerodromeMaxWeight`. Counting the hook loads is this package's reading, not ICAO's: the weight landing on a runway includes them. An aerodrome figure has no caution.

**Maximum zero fuel weight** (p. G‑4). "The maximum authorized weight of an aircraft without fuel. This is the total weight for a particular flight minus the fuel. It includes the aircraft and everything that is carried on the flight except the weight of the fuel."
In this package: `maxZeroFuelWeight`. When a profile has none, this package uses maximum takeoff weight, and zero fuel weight is not checked against it (`isMaxWeightChecked`), so it is not a payload limit either. It limits payload, not fuel: fuel is outside it.

**External load** (14 CFR 1.1). "A load that is carried, or extends, outside of the aircraft fuselage."
In this package, an external load is a load on a `cargoHook` station, whose `maxWeight` is the hook's rating. Other loads outside the fuselage, such as a pod's, sit at ordinary stations. `findExternalLoadWeight` sums the hook loads, and each loading phase gives them as `externalLoadWeight`.

**Aerodrome** (ICAO, p. 1‑1). "A defined area on land or water (including any buildings, installations and equipment) intended to be used either wholly or in part for the arrival, departure and surface movement of aircraft."

**Destination alternate** (ICAO, p. 1‑2). "An alternate aerodrome at which an aircraft would be able to land should it become either impossible or inadvisable to land at the aerodrome of intended landing."
In this package, a loading's `alternates`, each with its `alternateFuel` and, when the caller has one, the aerodrome's maximum landing weight. `findLoadingPhases` gives each landing in `alternateLandings`, in the loading's order. `checkLoadingPhases` and `findViolations` check each one's CG against every envelope and lateral envelope, gear up too on a profile with a gear retraction moment change, its aerodrome's maximum weight, and the maximum landing weight line, which moves with the CG; `findCautions` checks its CG and the line. The profile's other weight limits and the envelopes' tops are not checked there, as an alternate's landing is never heavier than the destination's. Every violation and caution there has `phase: 'landing'` and the alternate's `alternateIndex`, so an app must read both to tell the destination's landing from an alternate's. `findCgPath` and `checkCgPath` run on to the farthest alternate; where a tank's fuel is below its moment table past the destination's landing, `checkCgPath` checks the path on either side, and `findCgPath` throws. `findLoadingBreakdown` leaves the alternates out. Take-off and en-route alternates are not modelled: 5.2.7 c) names the destination alternates only, and a caller can check another landing as a loading of its own.

**Destination alternate fuel** (ICAO 4.3.6.3 d), p. 4‑12). The fuel required to "perform a missed approach at the destination aerodrome", climb, fly the expected routing, descend, and "conduct the approach and landing at the destination alternate aerodrome".
In this package: an alternate's `alternateFuel`, burned past the destination's landing as the rest of the flight's fuel is, by the burn sequence. An alternate's CG is checked at its planned alternate fuel. Holding, or the reserve fuel, can take the CG further along: `checkCgPath` with `toFuelExhausted` checks the path on until no usable fuel is left. Alternate fuel more than the fuel left at landing is an `alternateFuelOverRemainingFuel` problem in a loading, and an `alternateFuelOverReserveFuel` problem in a fuel plan, which `findFuelPlanProblems` checks against the fuel `findLoadingFuel` loads, so the plan and its loading agree.

**Rotorcraft-load combination** (14 CFR 1.1). "The combination of a rotorcraft and an external-load, including the external-load attaching means."
In this package: `maxExternalLoadGrossWeight`, the maximum weight with loads on the hooks, which a rotorcraft's manual may set above its other maximums. With it, the ramp, takeoff, landing and zero-fuel maximums apply to the weight on the landing gear, the phase's weight less its hook loads (`findWeightOnLandingGear`), and takeoff and landing also check their whole weight against it. A phase with hook loads above an envelope's top is checked against the limits at the top. Without it, hook loads count toward the other maximums like any load.

**Floor load limit.** The glossary has no entry. The handbook (p. 9‑9): "Each cargo hold has a structural floor loading limit based on the weight of the load and the area over which this weight is distributed." A loaded pallet's total weight, "which includes the weight of the empty pallet and its tie down devices", is divided by its area: "This load per square foot must be equal to or less than the floor load limit." Fig. 9‑29 (p. 9‑10): "Floor Load = Loaded weight ÷ Pallet area". AC 120‑27F §2.3.2 (p. 2‑6) lists among a manufacturer's limitations "Maximum floor loadings—including both running and per square foot limitations", and §2.4.3.6 (p. 2‑12) has an operator ensure "that it does not exceed the floor, linear or running loading limits specified for a compartment or ULD". Some manuals print it as a load density, as the MD 500 RFM's luggage pods (§9‑12, p. 9‑43): "Do not exceed 60 pounds per square foot load density in pods."
In this package, cargo on a floor goes at a `cargo` station, whose `maxFloorLoad` is the limit, in the profile's weight unit per its `areaUnit` (`in2`, `ft2`, `m2`, `cm2` or `mm2`). A load's `contactArea` is the area its weight bears on, such as a pallet's or a spreader's base, with the pallet, tie-downs and shoring in its weight; a stack is one load. A load split across stations divides its weight and its contact area between them in proportion, which keeps its floor load. `findFloorLoad` divides a weight by an area. `checkFloorLoads` checks each load with a contact area at a station with a `maxFloorLoad`, and, when the station has a `floorArea`, its whole weight, fixed weight included, on that area: an average that no loading can pass by spreading, the pod's load density. A floor load equal to the limit is within it. `findViolations` reports `overMaxFloorLoad` for a load and `overMaxAverageFloorLoad` for a station, both errors in every category. `findCautions` reports `nearMaxFloorLoad` and `nearMaxAverageFloorLoad` with the `floorLoad` threshold; `floorLoadNotChecked` for a load with weight and no contact area at such a station, whose own floor load is not judged; and `contactAreaOverFloorArea` when a station's contact areas add up to more than its floor area. A floor area is never taken as a load's contact area. Objects at seats are not floor-checked. `convertArea` and `convertFloorLoad` convert with NIST Handbook 44, Appendix C (p. C‑11). A `maxFloorLoad` or `floorArea` on a profile with no `areaUnit` is a profile problem, an error; so is a fixed weight alone over the limit on its station's floor area (`fixedWeightOverMaxFloorLoad`), and a `floorArea` with no `maxFloorLoad` is a warning (`floorAreaWithoutMaxFloorLoad`). `findAdverseLoadings` fills such a station to at most `maxFloorLoad` × `floorArea`. Running loads, weight per length, are not checked.

## Fuel and oil

**Usable fuel** (GAMA, p. G‑5). "The fuel available for flight planning."
In this package, each of the profile's `fuelTanks` has a `capacity` and an `unusableFuel`; its usable fuel is `capacity − unusableFuel`. A `FuelLoad` says whether its weight is usable fuel or total fuel. `resolveUsableFuel` returns the usable fuel of each load.
Fuel is entered as weight. `findFuelWeight` turns a volume into weight with a `FuelDensity`, the weight of one `usGallon` or `liter` in the profile's weight unit, and `findFuelVolume` turns it back. `fuelDensityPresets` holds 6.0 lb/gal for AVGAS, 6.75 for Jet A, and the FAA's standard weights at 32 °F and 59 °F (p. 3‑4). `findFuelDensityFromSpecificGravity` multiplies a specific gravity by 8.345, the weight in pounds of a US gallon of water (p. 3‑4). The glossary has no term for density.
A `FuelPlan` gives `startAndTaxiFuel` and two of `takeoffFuel`, `tripFuel` and `reserveFuel`, all usable fuel; takeoff fuel is trip fuel plus reserve fuel. `resolveFuelPlan` fills in the third and the ramp fuel, and `findLoadingFuelPlan` reads the same amounts from a loading. `findLoadingFuel` turns a plan into a loading's fuel loads, filling a `FuelFillOrder`'s groups of tanks in turn, each in proportion to its tanks' usable fuel. No tank is loaded past its usable fuel, and where rounding would leave the loads short of the plan, the tanks of the group given part of its fill are topped up by a few units in the last place. `findFuelPlanProblems` finds trip or reserve fuel above the takeoff fuel, ramp fuel above what the tanks hold (their usable fuel summed tank by tank, as fuel loads are), and a loading with less usable fuel than the plan. `findFuelForTime` gives the fuel used at a fuel flow per hour for a number of minutes (p. 6‑3). The glossary has no term for trip or reserve fuel.

**Unusable fuel** (GAMA, p. G‑5). "The fuel remaining after a test has been completed in accordance with governmental regulations."
In this package: a tank's `unusableFuel`, the part of its capacity already in basic empty weight. It is subtracted from a fuel load given as total fuel, and `resolveUsableFuel` reports the amount taken off. An aircraft item with `contents: 'unusableFuel'` on a profile whose tanks have unusable fuel is a `countedTwice` problem.

**Residual fuel** (p. G‑4). "The fuel that remains trapped in the system after draining the fuel from the aircraft with the aircraft in level flight attitude. The weight of this residual fuel is counted as part of the empty weight of the aircraft."

**Minimum fuel** (p. G‑4). "The amount of fuel necessary for one-half hour of operation at the rated maximum-continuous power setting of the engine, which, for weight and balance purposes, is 1⁄12 gallon per maximum-except-takeoff (METO) horsepower. It is the maximum amount of fuel that could be used in weight and balance computations when low fuel might adversely affect the most critical balance conditions. To determine the weight of the minimum fuel in pounds, divide the METO horsepower by two."
In this package: an adverse loading's `minimumFuel`, given directly or as `metoHorsepower` on a profile in pounds. It is split across the tanks in proportion to their usable fuel.

**METO horsepower (maximum except takeoff HP)** (p. G‑4). "The maximum power allowed to be produced continuously by an engine. Takeoff power is usually limited to a given amount of time, such as 1 minute or 5 minutes."

**Undrainable oil** (p. G‑5). "The oil that does not drain from an engine lubricating system when the aircraft is in the normal ground attitude and the drain valve is left open. The weight of the undrainable oil is part of the empty weight of the aircraft."
In this package, an aircraft item with `contents: 'oil'` on a profile whose `oilInEmptyWeight` is `full` is a `countedTwice` problem.
Oil is entered as weight. `findOilWeight` turns a volume of oil into weight with an `OilDensity`, the weight of one `usQuart`, `usGallon` or `liter` in the profile's weight unit, and `findOilVolume` turns it back. `oilDensityPresets` holds the FAA's 7.5 lb per US gallon (p. 3‑4) and the same as 1.875 lb per US quart. The glossary has no term for oil density.

## CG limits and envelopes

**CG limits** (GAMA, p. G‑2). "The extreme CG locations within which the aircraft must be operated at a given weight. These limits are indicated on pertinent FAA aircraft type certificate data sheets, specifications, or weight and balance records."
In this package, a `CgEnvelope` gives `forwardLimits` and `aftLimits`, each a list of weight and arm points with a straight line between them. The line is straight in arm, or straight in moment when the envelope's `interpolation` is `moment`. Below a line's lowest point, that point's arm applies. `findCgLimits` returns both limits at a weight. Limits a manual gives as weight against moment are `CgMomentLimits`, and `convertMomentLimitsToArms` turns them into a `CgEnvelope` straight in moment, with each point's arm its full moment divided by its weight.

**CG limits envelope** (p. G‑2). "An enclosed area on a graph of the airplane loaded weight and the CG location. If lines drawn from the weight and CG cross within this envelope, the airplane is properly loaded."
In this package: each of the profile's `cgEnvelopes`. A point on a limit is within; a weight above the envelope's highest weight is outside. `checkLoadingPhases` checks zero fuel, ramp, takeoff and landing against every envelope, and a ramp weight above an envelope is checked against the limits at its highest weight. `findEnvelopePolygon` gives an envelope's corners for drawing, cut at its highest weight and held straight down to a floor weight; `findEnvelopePolygons` gives every envelope's, down to basic empty weight.
Lateral CG limits are the profile's `lateralEnvelopes`, each named by the category of a CG envelope, in one of two forms. A `LateralEnvelope` gives `leftLimits` and `rightLimits` against weight, as a `CgEnvelope` does. A `LateralBandEnvelope` gives weight bands, each covering the weights up to its `maxWeight` and above the next lower band's, with left and right limits that run along the longitudinal CG arm, as when a manual narrows the lateral limits aft of a station. `findLateralLimits` returns both limits at a weight and longitudinal CG arm, and `checkLoadingPhases` and `findViolations` check every phase's lateral CG against them, as `leftOfLimit`, `rightOfLimit` and `aboveLateralEnvelope`.

**CG moment envelope** (p. G‑2). "An enclosed area on a graph of the airplane loaded weight and loaded moment. If lines drawn from the weight and loaded moment cross within this envelope, the airplane is properly loaded."
In this package, `findMomentEnvelope` gives an envelope's corners as weight and moment, in the same order and down to the same floor as `findEnvelopePolygon`, and `findMomentEnvelopes` gives every envelope's, down to basic empty weight. A limit line that is straight in arm and slopes curves in moment, so each such edge carries a `control` point: the edge is the quadratic Bézier curve through it, which matches the limit exactly. An envelope straight in moment has straight edges here, and its `findEnvelopePolygon` edges curve instead: each sloping one carries a `control` point for a quadratic Bézier curve that meets the limit at both corners with the same slope. That curve is close to the limit, not exact.

**Empty weight center of gravity (EWCG)** (p. G‑3). "This is the center of gravity of the aircraft in the empty condition, containing only the items specified in the aircraft empty weight. This CG is an essential part of the weight and balance record of the aircraft."

**Empty weight center of gravity range** (p. G‑3). "The distance between the allowable forward and aft empty-weight CG limits."
In this package: a profile's optional `emptyWeightCgRange`, its `forwardArm` and `aftArm`. A profile without one has none, as a data sheet listing "None". `checkEmptyWeightCgRange` checks the empty CG with the installed equipment against it, and `findProfileProblems` warns when the basic empty CG is outside it, since an adverse-loading check is then needed (p. 7‑6).

**Adverse loaded CG check** (p. G‑1). "A weight and balance check to determine that no condition of legal loading of an aircraft can move the CG outside of its allowable limits."
In this package, `findAdverseLoadings` returns the most forward and most aft loading for each envelope, with the pilot and passengers at an occupant weight and the minimum fuel. `faaAdverseLoadingDefaults` holds the FAA's assumptions (p. 7‑7).

**Curtailment** (p. G‑2). "An operator created and FAA-approved operational loading envelope that is more restrictive than the manufacturer's CG envelope. It ensures that the aircraft will be operated within limits during all phases of flight. Curtailment typically accounts for, but is not limited to, in-flight movement of passengers and crew, service equipment, cargo variation, seating variation, etc."
In this package, a `CgEnvelope`'s `curtailment` gives a forward and an aft full moment. At a weight, `findCgLimits` moves the forward limit aft by the forward moment divided by the weight and the aft limit forward by the aft moment divided by the weight, so every check, margin, caution and polygon uses the curtailed limits. A maximum landing weight line is read at its least weight between the CG less the forward moment divided by the weight and the CG plus the aft moment divided by the weight, the CG range the curtailment allows for. `curtailCgEnvelopes` adds a curtailment to every envelope of a profile, summed with any already there, as AC 120‑27F combines curtailments (§2.3.4, p. 2‑7). `findSeatingCurtailment` works the moments for a weight in each seat of each cabin zone, one weight for every zone or one for each, filled forward-most and aft-most seat first against the zone's centroid (App. C and D); `findCurtailmentWeight` gives the weight for passenger-weight variation, the standard deviation times the row factor plus the average male weight less the average passenger weight (§D.2, p. D‑2), and `findRowFactor` reads the row factor from Table D‑1 (p. D‑1). The passenger-weight curtailment "is in addition to the standard curtailments" for seating (§D.1, p. D‑1): for passengers loaded at their zone's centroid, `findPassengerCurtailment` works both and their sum. Weights are in the profile's weight unit. `findCabinZone` makes a zone from the profile's seat stations. For passengers whose weights are known but who may not sit where they are loaded, `findPassengerDistributionCurtailment` works the passenger-distribution curtailment (see Passenger distribution).
A curtailment is a moment, not an arm: the same moment moves the CG less the heavier the aircraft, as 8,900 in‑lb is about 0.8 in at 11,000 lb and 0.6 in at 16,155 lb (AC 120‑27F, §C.4.8, p. C‑8). Where the curtailed lines meet, they can part again at a higher weight: `findEnvelopePolygonParts` draws a polygon for each band of weight in which they are apart, and `findEnvelopePolygon` the band reaching the highest weight. An `envelopeOutOfReach` profile problem names an envelope the curtailment leaves no loading in above basic operating weight, marked `isCausedByCurtailment` when the manufacturer's envelope has none. Violations and cautions against a curtailed limit carry the manufacturer's limit at the same weight as `uncurtailedLimit`; `findUncurtailedCgLimits` gives those limits, and `removeCgCurtailments` takes every curtailment off a profile. `findAdverseLoadings` uses the manufacturer's limits.

**Loading schedule** (p. G‑3). "A method of calculating and documenting aircraft weight and balance prior to taxiing to ensure the aircraft will remain within all required weight and balance limitations throughout the flight"
In this package, a schedule that puts a cabin zone's passengers at one arm gives it as the zone's `centroidArm`, and the zone's curtailment is worked against that arm.

**Loading envelope** (AC 120‑27F, A.13, p. A‑2). "Weight and CG envelope used in a loading schedule. Loading the aircraft within the loading envelope will maintain the aircraft weight and CG throughout the flight within the limits established by the type certificate (TC) or Supplemental Type Certificate (STC) that applies to the aircraft."
In this package, a `CgEnvelope` with a `curtailment` is the operator's loading envelope, checked and drawn with the curtailed limits.

**Passenger distribution** (AC 120‑27F, §2.3.4.1, p. 2‑7). "The operator must account for the seating of passengers in the cabin. The loading envelope does not need to be curtailed if the actual seating location of each passenger is known. If assigned seating is used to determine passenger location, the operator must implement procedures to ensure that the assignment of passenger seating is incorporated into the loading procedure. Operator procedures should take into account the possibility that passengers may not sit in their assigned seat and how this may affect CG during takeoff and landing."
In this package, `findPassengerDistributionCurtailment` takes the passengers of a loading, the person loads at each zone's seat stations less any the caller fixes in their seats, and seats them heaviest first in the forward-most and in the aft-most seats their zones allow: with `zoneControl` `count`, the default, each zone keeps as many passengers as are loaded there, any of them (AC 120‑27F, §E.3, p. E‑2: "the crew counts each seated passengers by zone"); with `passenger`, each passenger keeps to their own zone. The forward moment is the passengers' moment as loaded less the forward-most seating's, and the aft moment the aft-most seating's less the moment as loaded. With the curtailment added by `curtailCgEnvelopes` to a copy of the profile for that loading, a loading within the curtailed limits has its longitudinal CG within the manufacturer's limits however its passengers sit in their zones. Weight that moves with a person, such as a lap infant, which the AC counts in the adult's standard average weight (A.25, p. A‑3), belongs in that person's load. `unzonedPersons` lists the persons at seats in no zone, who stay where they are, and `unzonedSeats` the seat stations in no zone with a seat free, which no passenger is moved to: a seat a passenger may take belongs in a zone.

**Row factor** (AC 120‑27F, §D.1.1, p. D‑1). "The following table is a statistical measure that ensures a 95-percent confidence level of passenger weight variation, using the window-aisle-remaining seating method."
In this package, `findRowFactor` reads Table D‑1 for 2 to 18 rows at 2 to 4 seats abreast, and throws outside it.

**Standard deviation** (AC 120‑27F, A.30, p. A‑3). "One of several indexes of variability used to characterize dispersion among measures in a given population."
In this package: the first argument of `findCurtailmentWeight`, the standard deviation of the passenger weights the operator's average weight comes from.

**Zone** (AC 120‑27F, §2.3.4.1.2, p. 2‑8). "If necessary, the operator may divide the passenger cabin into subsections or “zones” and manage the loading of each zone individually." And §C.3.2 (p. C‑2): "When using cabin zones, an operator assumes that all passengers are sitting at the centroid of their zone."
In this package, a `CabinZone` is rows of passenger seats, each an arm and a number of seats, with an optional `centroidArm`. A zone of a `passengerDistributionSchema` is a list of seat and seat row station ids, its passengers held to it by count or by passenger (§E.3, p. E‑2), and no centroid is used.

## Categories

The definitions below describe part 23 before Amendment 23-64 (81 FR 96689, December 30, 2016), which replaced its airworthiness standards. Current part 23, as published on eCFR on 7 December 2026, differs:

- It sets standards for airplanes in the normal category only (14 CFR 23.2000(a)). It groups them by certification level, 1 to 4 by passenger seats, and by performance level, low or high speed (14 CFR 23.2005(a) to (c)).
- An airplane can be certified for aerobatics within the normal category (14 CFR 23.2005(d) and (e)).
- It no longer sets load factors of 3.8, 4.4 and 6.0. The applicant determines design maneuvering load factors from service history (14 CFR 23.2200(b)).

14 CFR 1.1 still lists normal, utility and acrobatic among its examples of aircraft categories.

**Normal category** (p. G‑4). "A category of aircraft certificated under 14 CFR part 23 and CAR part 3 that allows the maximum weight and CG range while restricting the maneuvers that are permitted."
In this package, each envelope names its `category`: `normal`, `utility`, `acrobatic` or any other name the profile gives.

**Utility category** (p. G‑5). "A category of aircraft certificated under 14 CFR part 23 and CAR part 3 that permits limited acrobatic maneuvers but restricts the weight and the CG range."
In this package, a utility envelope's highest weight is its maximum weight.

**Load factor** (p. G‑3). "The ratio of the maximum load an aircraft can sustain to the total weight of the aircraft. Normal category aircraft must have a load factor of a least [sic] 3.8; utility category aircraft, 4.4; and acrobatic category aircraft, 6.0."

**Category** (14 CFR 1.1). "(1) As used with respect to the certification, ratings, privileges, and limitations of airmen, means a broad classification of aircraft. Examples include: airplane; rotorcraft; glider; and lighter-than-air; and (2) As used with respect to the certification of aircraft, means a grouping of aircraft based upon intended use or operating limitations. Examples include: transport, normal, utility, acrobatic, limited, restricted, and provisional."
In this package, a profile's optional `aircraftCategory` is the first sense, one of the aircraft category ratings in 14 CFR 61.5(b)(1): airplane, rotorcraft, glider, lighter-than-air, powered-lift, powered parachute and weight-shift-control aircraft. An envelope's `category` is the second sense.

## Mean aerodynamic chord

**Chord** (p. G‑2). "A straight line distance across a wing from leading edge to trailing edge."

**Mean aerodynamic chord (MAC)** (p. G‑4). "The average distance from the leading edge to the trailing edge of the wing."

**LEMAC** (p. G‑3). "Leading edge of the mean aerodynamic chord. A reference point for measurements, and specified in inches from the datum to allow computations to relate percent MAC to the datum."
In this package, a profile's optional `meanAerodynamicChord` gives LEMAC as `leadingEdgeArm`, an arm in the profile's length unit, with the chord's `length`.

**TEMAC** (p. G‑5). "Trailing edge of the mean aerodynamic chord."

**Percent MAC** (p. G‑4). "The distance in inches of the CG from LEMAC divided by the MAC. It is a good standard for CG location in airplanes because it permits a standard weight and balance program for different types of airplanes."
In this package, `findPercentMac` and `findArmFromPercentMac` convert an arm to percent MAC and back, `convertPercentMacLimitsToArms` turns CG limits given in percent MAC into an envelope of arms, and `findPercentMacEnvelope` and `findPercentMacEnvelopes` give envelopes' corners in percent MAC for drawing.

## Ballast

**Ballast** (p. G‑1). "A weight installed or carried in an aircraft to move the center of gravity to a location within its allowable limits."
In this package, `findBallastWeight` gives the ballast that moves a CG to a fixed desired arm: the weight times the distance out of limits, divided by the distance from the ballast to the desired arm (FAA p. 7‑8). The searches below find the least ballast the engine's own checks pass instead, as limits that change with weight move when ballast is added.

**Permanent ballast (fixed ballast)** (p. G‑2). "A weight permanently installed in an aircraft to bring its CG into allowable limits. Permanent ballast is part of the aircraft empty weight."
In this package, `findPermanentBallast` gives, for ballast at an arm, the least and most weight that bring the empty-weight CG within the empty-weight CG range, the least that brings the empty weight within a category's envelopes, and the adverse loadings checked with it (FAA p. 7‑7). Its envelope result is `found` only when those adverse loadings are within the category's envelopes too. When one isn't, the result is `adverseLoadingOutside`: the empty weight is within the envelopes, but the ballast doesn't make every legal loading so.

**Temporary ballast** (p. G‑2). "Weights that can be carried in a cargo compartment of an aircraft to move the location of CG for a specific flight condition. Temporary ballast must be removed when the aircraft is weighed."
In this package, `findTemporaryBallast` gives the least object load at a seat, seat row or cargo station that brings a loading within a category's limits, for the flight (`withinFlightLimits`) or for every limit, warnings included (`withinAllLimits`).

**Ballast fuel.** The glossary has no entry. In this package it is ballast (p. G‑1) carried as fuel: a loading's `ballastFuel`, fuel kept in a tank for the whole flight on top of its fuel load and never burned, which makes it, for the flight, like unusable fuel (GAMA, p. G‑5): "The fuel remaining after a test has been completed in accordance with governmental regulations." It counts in zero fuel weight, and a variable-arm tank's fuel load sits above it in the moment table. `findBallastFuel` gives the least ballast fuel, shared among tanks by usable capacity, that keeps the CG within a category's limits until no other usable fuel is left: at zero fuel, with the gear up as well as down, and along the CG path from takeoff. Where a tank's fuel is below its moment table's lowest row, the table gives no moment, so the path there is checked only where the tank reaches that row and where it is empty.

## Weighing

**Tare weight** (p. G‑5). "The weight of any chocks or devices that are used to hold an aircraft on the scales when it is weighed. The tare weight must be subtracted from the scale reading to get the net weight of the aircraft."

**Net weight** (p. G‑4). "The weight of the aircraft minus the weight of chocks or other devices used to hold the aircraft on the scales."

## Sources

A profile file cites the documents its data comes from, each in its `sources` with the `document` kind and the parts of the profile it covers. Empty weight and its arm come from the aircraft's own weight and balance record (`weightAndBalanceRecord`), which the glossary doesn't define. A part of the profile that holds data and that no citation covers is a profile problem.

**Type certificate data sheets (TCDS)** (p. G‑5). "The official specifications issued by the FAA for an aircraft, engine, or propeller."
In this package: `tcds`.

**Aircraft specifications** (p. G‑1). "Documentation containing the pertinent specifications for aircraft certificated under the CARs."
In this package: `aircraftSpecification`.

**Pilot's operating handbook (POH)** (p. G‑4). "An FAA-approved document published by the airframe manufacturer that lists the operating conditions for a particular model of aircraft and its engine(s)."
In this package: `poh`.

**Airplane flight manual (AFM)** (p. G‑1). "An FAA-approved document, prepared by the holder of a type certificate for an aircraft, that specifies the operating limitations and contains the required markings and placards and other information applicable to the regulations under which the aircraft was certificated".
In this package: `afm`.
