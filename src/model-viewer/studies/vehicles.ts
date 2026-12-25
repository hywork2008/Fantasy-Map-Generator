import { B2, createB2 } from "@/buildings/vehicles/b2Bomber";
import { B29, createB29 } from "@/buildings/vehicles/b29Bomber";
import { BENZ_MOTORWAGEN, createBenzMotorwagen } from "@/buildings/vehicles/benzMotorwagen";
import { COVERED_WAGON, createCoveredWagon } from "@/buildings/vehicles/coveredWagon";
import {
  AIRSHIP,
  createAirship,
  createHotAirBalloon,
  createSteamLocomotive,
  HOT_AIR_BALLOON,
  STEAM_LOCOMOTIVE
} from "@/buildings/vehicles/industrialVehicles";
import { createMedievalWagon, MEDIEVAL_WAGON } from "@/buildings/vehicles/medievalWagon";
import { createMinecart, MINECART } from "@/buildings/vehicles/minecart";
import { createNobleCarriage, NOBLE_CARRIAGE } from "@/buildings/vehicles/nobleCarriage";
import { createTigerTank, TIGER_I } from "@/buildings/vehicles/tigerTank";
import { createWarWagon, WAR_WAGON } from "@/buildings/vehicles/warWagon";
import { createWrightFlyer, WRIGHT_FLYER } from "@/buildings/vehicles/wrightFlyer";
import { triangleTotal } from "./modelBounds";
import { addModelStudy } from "./modelStudy";
import type { Viewer } from "./studyView";

function addIndustrialVehicles(viewer: Viewer, vehicles: HTMLElement): void {
  for (const [info, create, id] of [
    [HOT_AIR_BALLOON, createHotAirBalloon, "hotAirBalloon"],
    [AIRSHIP, createAirship, "airship"],
    [STEAM_LOCOMOTIVE, createSteamLocomotive, "steamLocomotive"]
  ] as const)
    addModelStudy(viewer, vehicles, {
      id,
      button: info.name,
      titles: [`${info.name} side elevation`, `${info.name} plan`],
      info,
      create: () => create(),
      size: [info.length, info.width, info.height],
      facts: model => [
        ["Style", "Low-poly · Untextured flat-shaded geometry"],
        ["Triangles", triangleTotal(model.pickables).toLocaleString("en-US")]
      ],
      wikipedia: info.name
    });
}

function addCarts(viewer: Viewer, vehicles: HTMLElement): void {
  addModelStudy(viewer, vehicles, {
    id: "minecart",
    button: "Minecart · Timber mining cart",
    titles: ["Minecart side elevation", "Minecart plan"],
    info: MINECART,
    create: () => createMinecart(),
    size: [MINECART.length, MINECART.width, MINECART.height],
    camera: [3.5, 2.7, 3.8],
    target: [0, 0.7, 0],
    facts: [
      ["Type", "Hand-pushed mining cart"],
      ["Body", "Empty sloping plank box, iron straps, rivets and end handles"],
      ["Running gear", "Four flanged iron wheels on two axles; short narrow-gauge track on timber sleepers"]
    ],
    wikipedia: "Minecart"
  });
  addModelStudy(viewer, vehicles, {
    id: "medievalWagon",
    button: "Medieval European wagon · Four-wheeled freight wagon",
    titles: ["Wagon side elevation", "Wagon plan"],
    info: MEDIEVAL_WAGON,
    create: () => createMedievalWagon(),
    size: [MEDIEVAL_WAGON.length, MEDIEVAL_WAGON.width, MEDIEVAL_WAGON.height],
    camera: [7, 5, 8],
    target: [0.7, 1, 0],
    facts: [
      ["Style", "Medieval Europe · Open timber freight wagon"],
      ["Running gear", "Four wooden spoked wheels with iron tires; smaller front wheels and a pivoted front axle"],
      ["Body", "Empty plank bed, iron straps, driver's bench and twin draft shafts; no animals"]
    ],
    wikipedia: "Wagon"
  });
  addModelStudy(viewer, vehicles, {
    id: "coveredWagon",
    button: "Covered wagon · Canvas-covered freight wagon",
    titles: ["Covered wagon side elevation", "Covered wagon canopy plan"],
    info: COVERED_WAGON,
    create: () => createCoveredWagon(),
    size: [COVERED_WAGON.length, COVERED_WAGON.width, COVERED_WAGON.height],
    camera: [7, 4.8, 8],
    target: [0.55, 1.65, 0],
    facts: [
      ["Style", "Pre-industrial · Timber freight wagon with a canvas cover"],
      ["Cover", "Unbleached canvas on five wooden bows; stitched seams, rope lashings and rolled end curtains"],
      ["Body", "Empty plank bed; open front and rear above the end boards"],
      ["Running gear", "Four iron-bound spoked wheels, driver's bench and twin shafts; no animals"]
    ],
    wikipedia: "Covered wagon"
  });
  addModelStudy(viewer, vehicles, {
    id: "nobleCarriage",
    button: "Noble carriage · Medieval European covered carriage",
    titles: ["Carriage side elevation", "Carriage canopy plan"],
    info: NOBLE_CARRIAGE,
    create: () => createNobleCarriage(),
    size: [NOBLE_CARRIAGE.length, NOBLE_CARRIAGE.width, NOBLE_CARRIAGE.height],
    camera: [7, 4.8, 8],
    target: [0.55, 1.65, 0],
    facts: [
      ["Style", "Late medieval Europe · Noble household traveling wagon"],
      ["Body", "Blue painted timber, burgundy textile canopy, tied curtains and gilded heraldic shields"],
      ["Interior", "Facing cushioned benches, low side doors and boarding steps; unglazed openings"],
      ["Running gear", "Four iron-bound spoked wheels, front axle pivot, driver's bench and twin shafts; no animals"]
    ],
    wikipedia: "Carriage"
  });
  addModelStudy(viewer, vehicles, {
    id: "warWagon",
    button: "War wagon · Medieval European defensive wagon",
    titles: ["War wagon side elevation", "War wagon plan"],
    info: WAR_WAGON,
    create: () => createWarWagon(),
    size: [WAR_WAGON.length, WAR_WAGON.width, WAR_WAGON.height],
    camera: [8, 6, 9],
    target: [0.6, 1.45, 0],
    facts: [
      ["Style", "Late medieval Europe · Wagon-fort inspired defensive wagon"],
      [
        "Defenses",
        "High iron-strapped timber walls with four firing apertures on each side; open fighting compartment"
      ],
      ["Running gear", "Four iron-bound spoked wheels, front axle kingpin and wooden drawbar; no animals"],
      ["Access", "Closed rear double doors, iron hinges and latch, and a boarding step"]
    ],
    wikipedia: "War wagon"
  });
}

function addMotorVehiclesAndAircraft(viewer: Viewer, vehicles: HTMLElement): void {
  addModelStudy(viewer, vehicles, {
    id: "tigerI",
    button: "Tiger I · German heavy tank, 1942–1945",
    titles: ["Tiger I side elevation", "Tiger I plan"],
    info: TIGER_I,
    create: createTigerTank,
    size: [TIGER_I.length, TIGER_I.width, TIGER_I.height],
    camera: [9, 6, 10],
    target: [0.8, 1.4, 0],
    facts: [
      ["Period", "Second World War · Germany, 1942–1945"],
      [
        "Dimensions",
        `${TIGER_I.length} m with gun forward (hull ${TIGER_I.hullLength} m) × ${TIGER_I.width} m × ${TIGER_I.height} m`
      ],
      ["Armament", "8.8 cm KwK 36 L/56 with muzzle brake; hull machine-gun ball mount"],
      ["Running gear", "Interleaved road wheels on eight stations a side, front drive sprocket, rear idler"]
    ],
    wikipedia: "Tiger I",
    lowQuality: "Low — plain track runs and simplified fittings"
  });
  addModelStudy(viewer, vehicles, {
    id: "b29",
    button: "B-29 Superfortress · US heavy bomber, 1944–1960",
    titles: ["B-29 side elevation", "B-29 plan"],
    info: B29,
    create: createB29,
    size: [B29.length, B29.span, B29.height],
    camera: [21, 10, 24],
    target: [1, 3.5, 0],
    facts: [
      ["Period", "Second World War and Korean War · United States, 1944–1960"],
      ["Dimensions", `${B29.length} m long × ${B29.span} m span × ${B29.height} m to the fin tip`],
      [
        "Powerplant",
        `Four Wright R-3350 Duplex-Cyclone 18-cylinder radials with turbosuperchargers; four-blade Hamilton Standard propellers, ${B29.propellerDiameter} m`
      ],
      [
        "Defensive armament",
        "Four remote-controlled turrets (upper and lower, forward and aft) and a manned tail position, each shown with two .50-cal machine guns"
      ],
      ["Landing gear", "Tricycle: dual main wheels retracting into the inboard nacelles, twin nose wheel"]
    ],
    wikipedia: "B-29 Superfortress",
    lowQuality: "Low — one-piece flying surfaces, plain cowlings and glazing"
  });
  addModelStudy(viewer, vehicles, {
    id: "b2",
    button: "B-2 Spirit · US stealth bomber, 1997–",
    titles: ["B-2 side elevation", "B-2 plan"],
    info: B2,
    create: createB2,
    size: [B2.length, B2.span, B2.height],
    camera: [30, 19, 26],
    target: [0, 2.5, 0],
    facts: [
      ["Period", "Late Cold War to the present · United States, in service from 1997"],
      ["Dimensions", `${B2.length} m long × ${B2.span} m span × ${B2.height} m high; leading edges swept ${B2.sweep}°`],
      [
        "Powerplant",
        "Four General Electric F118-GE-100 non-afterburning turbofans buried in the wing, fed from upper-surface intakes"
      ],
      ["Armament", "Two internal bomb bays side by side in the centre body; no defensive guns"],
      ["Landing gear", "Tricycle: four-wheel main bogies, twin nose wheel"]
    ],
    wikipedia: "Northrop B-2 Spirit",
    lowQuality: "Low — one-piece wing without control surfaces and plain gear"
  });
  addModelStudy(viewer, vehicles, {
    id: "wrightFlyer",
    button: "Wright Flyer · US pioneer aeroplane, 1903",
    titles: ["Wright Flyer side elevation", "Wright Flyer plan"],
    info: WRIGHT_FLYER,
    create: createWrightFlyer,
    size: [WRIGHT_FLYER.length, WRIGHT_FLYER.span, WRIGHT_FLYER.height],
    camera: [7.5, 4.5, 9.5],
    target: [0, 1.2, 0],
    facts: [
      ["Period", "Pioneer era of aviation · United States, first flights on 17 December 1903"],
      [
        "Dimensions",
        `${WRIGHT_FLYER.length} m long × ${WRIGHT_FLYER.span} m span × ${WRIGHT_FLYER.height} m high; wing chord ${WRIGHT_FLYER.chord} m, gap ${WRIGHT_FLYER.gap} m, camber 1:20`
      ],
      [
        "Powerplant",
        `The Wrights' own 12 hp four-cylinder water-cooled engine; two counter-rotating pusher propellers, ${WRIGHT_FLYER.propellerDiameter} m, driven by chains`
      ],
      [
        "Controls",
        "Biplane elevator ahead for pitch, wing warping from the pilot's hip cradle for roll, twin rudders aft"
      ],
      ["Undercarriage", "Two wooden skids; it took off from a wooden launching rail (not modelled)"]
    ],
    wikipedia: "Wright Flyer",
    lowQuality: "Low — plain wings without ribs or bracing wires, a block engine and no chains"
  });
  addModelStudy(viewer, vehicles, {
    id: "benzMotorwagen",
    button: "Benz Patent-Motorwagen · German motor car, 1886",
    titles: ["Benz Patent-Motorwagen side elevation", "Benz Patent-Motorwagen plan"],
    info: BENZ_MOTORWAGEN,
    create: createBenzMotorwagen,
    size: [BENZ_MOTORWAGEN.length, BENZ_MOTORWAGEN.width, BENZ_MOTORWAGEN.height],
    camera: [2.6, 1.8, 3.2],
    target: [0, 0.6, 0],
    facts: [
      ["Period", "Second Industrial Revolution · Mannheim, Germany; patented 29 January 1886, built 1886–1893"],
      [
        "Dimensions",
        `${BENZ_MOTORWAGEN.length} m long × ${BENZ_MOTORWAGEN.width} m wide × ${BENZ_MOTORWAGEN.height} m high; wheelbase ${BENZ_MOTORWAGEN.wheelbase} m`
      ],
      [
        "Powerplant",
        "954 cc horizontal single-cylinder four-stroke, about 2/3 hp at 400 rpm; vertical crankshaft, horizontal flywheel, evaporative cooling"
      ],
      [
        "Drive",
        "Flat belt to a countershaft with differential, then a chain to each rear wheel; one speed, no reverse"
      ],
      ["Steering", "Tiller turning the single front wheel through a rack and pinion"]
    ],
    wikipedia: "Benz Patent-Motorwagen",
    lowQuality: "Low — eight spokes per wheel, a block engine, no belt or chains"
  });
}

export function addVehicles(viewer: Viewer): void {
  const vehicles = viewer.catalogue.category("Vehicles");
  addIndustrialVehicles(viewer, vehicles);
  addCarts(viewer, vehicles);
  addMotorVehiclesAndAircraft(viewer, vehicles);
}
