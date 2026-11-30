import type { CastleKitInput, KitPoint } from "./castleKit";

/** The castle kit's parts as the viewer shows them alone: id, name, what it is, and its input. */
export const CASTLE_KIT_PARTS: readonly [string, string, string, Partial<CastleKitInput> & { id: string }][] = [
  [
    "curtain-gate",
    "Castle kit · Curtain with gate tower",
    "A 30 m stretch of curtain, 10 m high and 3 m thick, its battlements on the field side, and a gate tower a storey above it over a 4.5 m passage.",
    {
      id: "curtain-gate",
      inside: [0, 20],
      walls: [
        {
          line: [
            [-15, 0],
            [15, 0]
          ],
          closed: false,
          thicknessMeters: 3,
          heightMeters: 10,
          material: "stone"
        }
      ],
      gates: [
        { at: [0, 0], wallAngle: 0, widthMeters: 4.5, wallHeightMeters: 10, wallThicknessMeters: 3, material: "stone" }
      ]
    }
  ],
  [
    "drum-tower",
    "Castle kit · Drum tower",
    "A round flanking tower, 4 m in radius and 14 m high, slightly battered, with battlements round its top.",
    { id: "drum-tower", towers: [{ kind: "drum", at: [0, 0], radiusMeters: 4, heightMeters: 14 }] }
  ],
  [
    "square-tower",
    "Castle kit · Square tower",
    "A square flanking tower, 8 m a side and 14 m high, with battlements.",
    { id: "square-tower", towers: [{ kind: "square", at: [0, 0], radiusMeters: 4, heightMeters: 14 }] }
  ],
  [
    "gun-tower",
    "Castle kit · Gun tower (rondel)",
    "An artillery castle's tower cut down to the curtain: squat and battered, 9 m high, its guns behind embrasures under a low open parapet.",
    { id: "gun-tower", towers: [{ kind: "gun", at: [0, 0], radiusMeters: 6, heightMeters: 9 }] }
  ],
  [
    "bastion",
    "Castle kit · Bastion",
    "A bastion for a 70 m curtain: stone-faced rampart 6 m high, faces 2/7 of the curtain, an earthen parapet along its faces and flanks, its gorge open to the court, a gun on each flank.",
    { id: "bastion", bastions: [{ outline: bastionOutline(15.7), heightMeters: 6 }] }
  ],
  [
    "keep",
    "Castle kit · Keep",
    "A great tower 20 × 16 m and 24 m high with battlements and corner turrets.",
    { id: "keep", buildings: [{ kind: "keep", outline: rect(20, 16), heightMeters: 24, roof: "battlements" }] }
  ],
  [
    "hall-chapel",
    "Castle kit · Hall and chapel",
    "A great hall 22 × 10 m under a gable roof, and a chapel with its bell-cote.",
    {
      id: "hall-chapel",
      buildings: [
        { kind: "hall", outline: rect(22, 10, [0, -8]), heightMeters: 12, roof: "gable" },
        { kind: "chapel", outline: rect(12, 7, [0, 8]), heightMeters: 14, roof: "gable" }
      ]
    }
  ],
  [
    "ranges",
    "Castle kit · Ranges against the curtain",
    "Service ranges 6 m deep built against the inner face of a curtain, their lean-to roofs rising to it.",
    {
      id: "ranges",
      inside: [0, 20],
      walls: [
        {
          line: [
            [-25, 0],
            [25, 0]
          ],
          closed: false,
          thicknessMeters: 3,
          heightMeters: 10,
          material: "stone"
        }
      ],
      buildings: [-13, 9].map(x => ({
        kind: "service" as const,
        outline: rect(18, 6, [x, 4.7]),
        heightMeters: 7,
        roof: "lean-to" as const,
        highSide: [x, 0] as KitPoint
      }))
    }
  ],
  [
    "motte",
    "Castle kit · Motte with timber tower",
    "A motte 32 m across at its foot and 7 m high, a palisade round its summit and a timber tower on it.",
    {
      id: "motte",
      motte: { center: [0, 0], baseRadiusMeters: 16, summitRadiusMeters: 8.3, heightMeters: 7 },
      buildings: [{ kind: "timber-keep", outline: rect(9, 9), heightMeters: 12, roof: "timber-deck", baseMeters: 7 }]
    }
  ]
];

/** Whole castles the meshless CE's planner lays out on a square curtain of `side` metres. */
export const CASTLE_KIT_SAMPLES: readonly {
  id: string;
  name: string;
  note: string;
  side: number;
  style: "motte-bailey" | "norman-keep" | "concentric" | "bastion-citadel";
  artillery?: boolean;
}[] = [
  {
    id: "motte-bailey",
    name: "Castle kit · Motte-and-bailey (63 m)",
    note: "Early medieval: a motte with its timber tower in a palisaded bailey, a hall and stables, ranges against the palisade.",
    side: 63,
    style: "motte-bailey"
  },
  {
    id: "norman-keep",
    name: "Castle kit · Keep and bailey (79 m)",
    note: "High medieval: a great tower, hall and chapel in a curtain with square towers, ranges against the curtain.",
    side: 79,
    style: "norman-keep"
  },
  {
    id: "concentric",
    name: "Castle kit · Concentric castle (79 m)",
    note: "Late medieval: an inner ward with a higher curtain and drum towers inside the outer curtain, a twin-drum gate.",
    side: 79,
    style: "concentric"
  },
  {
    id: "artillery-castle",
    name: "Castle kit · Artillery castle (79 m)",
    note: "A late medieval castle in a gunpowder age: the outer towers cut down into gun towers (castle overhaul §5.3).",
    side: 79,
    style: "concentric",
    artillery: true
  },
  {
    id: "sconce",
    name: "Castle kit · Four-bastion fort (47 m)",
    note: "A small fort of four bastions round a low rampart, barracks in its court, a ravelin before its gate.",
    side: 47,
    style: "bastion-citadel"
  },
  {
    id: "citadel",
    name: "Castle kit · Bastioned citadel (118 m)",
    note: "A large citadel: bastions with faces 2/7 of the curtain, barracks and a governor's house in a parade ground ringed with barracks.",
    side: 118,
    style: "bastion-citadel"
  }
];

function rect(length: number, depth: number, at: KitPoint = [0, 0]): KitPoint[] {
  return [
    [at[0] - length / 2, at[1] - depth / 2],
    [at[0] + length / 2, at[1] - depth / 2],
    [at[0] + length / 2, at[1] + depth / 2],
    [at[0] - length / 2, at[1] + depth / 2]
  ];
}

/** A bastion pointing along +x (`createBastionPolygon`'s outline). */
function bastionOutline(size: number): KitPoint[] {
  return [
    [size * 1.3, 0],
    [size * 0.4, size * 0.9],
    [-size * 0.5, size * 0.6],
    [-size * 0.5, -size * 0.6],
    [size * 0.4, -size * 0.9]
  ];
}
