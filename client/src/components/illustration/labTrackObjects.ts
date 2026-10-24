export type LabTrackObject = {
  /** Matches the stable data-object value on the SVG group. */
  id: string;
  name: string;
  type: string;
  description: string;
};

/**
 * Demonstration copy only. No live inventory quantities, barcode values,
 * availability states, or university records are represented here.
 */
export const LABTRACK_OBJECTS = [
  {
    id: 'instrument-station',
    name: 'Instrument station',
    type: 'Bench storage',
    description:
      'A compact shelving tower that keeps frequently used instruments, sample boxes, and small consumables within arm’s reach of the bench.',
  },
  {
    id: 'microscope',
    name: 'Compound microscope',
    type: 'Optical instrument',
    description:
      'A binocular compound microscope with a rotating objective turret, a mechanical stage, and coaxial focus controls for examining prepared slides.',
  },
  {
    id: 'beakers',
    name: 'Beaker set',
    type: 'Glassware',
    description:
      'Low-form beakers with a pour spout and molded graduations. Lime-tinted liquid is used here to make the fill level readable in the technical drawing.',
  },
  {
    id: 'flasks',
    name: 'Erlenmeyer flasks',
    type: 'Glassware',
    description:
      'Conical Erlenmeyer flasks with tapered necks for swirling and mixing. The amber and lime fills are demonstration colors, not chemical identities.',
  },
  {
    id: 'graduated-cylinders',
    name: 'Graduated cylinders',
    type: 'Volumetric glassware',
    description:
      'Tall measuring cylinders with stable hexagonal bases. The clear scale marks read against the dark bench shadow.',
  },
  {
    id: 'test-tube-rack',
    name: 'Test-tube rack',
    type: 'Bench organization',
    description:
      'A two-tier rack that holds tubes upright between shallow drilled holes and a top guide rail, keeping samples organized during a session.',
  },
  {
    id: 'analytical-balance',
    name: 'Analytical balance',
    type: 'Measurement instrument',
    description:
      'A draft-shielded analytical balance with a glass enclosure and a leveling foot. The enclosure protects the weighing pan from air movement.',
  },
  {
    id: 'round-bottom-flask',
    name: 'Round-bottom flask and tubing',
    type: 'Laboratory glassware',
    description:
      'A round-bottom flask clamped to a retort stand. Bent glass tubing carries vapor toward the small receiving flask on the bench.',
  },
  {
    id: 'pipette-stand',
    name: 'Pipette stand',
    type: 'Bench support',
    description:
      'A weighted stand with a vertical post and clip that keeps a micropipette upright, visible, and out of the way between transfers.',
  },
  {
    id: 'micropipette',
    name: 'Adjustable micropipette',
    type: 'Liquid handling',
    description:
      'A single-channel adjustable micropipette with a volume window, plunger, and tip ejector. The lime tip is highlighted for visibility.',
  },
  {
    id: 'barcode-scanner',
    name: 'Barcode scanner and ID label',
    type: 'Tracking hardware',
    description:
      'A handheld barcode scanner seated in its dock next to a printed equipment label. In the app, a scanned unit code opens the matching record.',
  },
  {
    id: 'wash-bottle',
    name: 'Wash bottle',
    type: 'Bench accessory',
    description:
      'A squeeze wash bottle with a bent delivery tube for rinsing glassware and moving small volumes of water around the bench.',
  },
] as const satisfies readonly LabTrackObject[];

export const LABTRACK_OBJECT_MAP: ReadonlyMap<string, LabTrackObject> = new Map(
  LABTRACK_OBJECTS.map((object) => [object.id, object]),
);

export function getLabTrackObject(id: string | null | undefined): LabTrackObject | undefined {
  return id ? LABTRACK_OBJECT_MAP.get(id) : undefined;
}
