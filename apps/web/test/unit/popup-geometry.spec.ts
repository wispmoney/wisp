import {expect, test} from 'vitest';

import {
  type PopupParts,
  type PopupView,
  popupGeometry,
} from '../../src/components/core/popup-geometry';

const PARTS: PopupParts = {header: 50, footer: 53, row: 51, frame: 26, list: 0};
const NO_FOOTER = {...PARTS, footer: 0};
const LARGE = {header: 62, footer: 79, row: 76, frame: 26, list: 0};
const whole = (height: number) => ({top: 0, height});

type Case = [
  name: string,
  view: Omit<PopupView, 'highest'>,
  parts: PopupParts,
  wanted: Parameters<typeof popupGeometry>[2],
  expected: Partial<ReturnType<typeof popupGeometry>>,
];

const low = {top: 690, bottom: 730};
const high = {top: 149, bottom: 189};

const CASES: Case[] = [
  [
    'below its button, with room to spare',
    {windowHeight: 900, visible: whole(900), hasKeyboard: false, button: high},
    PARTS,
    {preferred: 'bottom'},
    {side: 'bottom', nearEdge: 199, room: 560, gap: 10, whole: false},
  ],
  [
    'above its button, with room to spare',
    {windowHeight: 760, visible: whole(760), hasKeyboard: false, button: low},
    PARTS,
    {preferred: 'top'},
    {side: 'top', nearEdge: 680, room: 560, gap: 10, whole: false},
  ],
  [
    'on the other side when that has clearly more room',
    {windowHeight: 760, visible: whole(760), hasKeyboard: false, button: low},
    PARTS,
    {preferred: 'bottom'},
    {side: 'top', nearEdge: 680},
  ],
  [
    'below its button in a low window',
    {windowHeight: 320, visible: whole(320), hasKeyboard: false, button: high},
    PARTS,
    {preferred: 'bottom'},
    {side: 'bottom', nearEdge: 199, room: 107, gap: 10, whole: true},
  ],
  [
    'below a button above a keyboard',
    {windowHeight: 760, visible: whole(345), hasKeyboard: true, button: high},
    PARTS,
    {kept: 'bottom'},
    {side: 'bottom', nearEdge: 199, room: 132, gap: 10, whole: true},
  ],
  [
    'below a button that a keyboard covers',
    {windowHeight: 760, visible: whole(345), hasKeyboard: true, button: {top: 400, bottom: 440}},
    PARTS,
    {kept: 'bottom'},
    {side: 'bottom', nearEdge: 203, room: 128, gap: -237, whole: true},
  ],
  [
    'above a button that a keyboard covers',
    {windowHeight: 760, visible: whole(345), hasKeyboard: true, button: low},
    PARTS,
    {kept: 'top'},
    {side: 'top', nearEdge: 331, room: 317, gap: 359, whole: false},
  ],
  [
    'above a covered button, with the view panned',
    {windowHeight: 760, visible: {top: 130, height: 345}, hasKeyboard: true, button: low},
    PARTS,
    {kept: 'top'},
    {side: 'top', nearEdge: 461, room: 317, gap: 229, whole: false},
  ],
  [
    'below a button that the panned view has left behind',
    {windowHeight: 760, visible: {top: 230, height: 345}, hasKeyboard: true, button: high},
    PARTS,
    {kept: 'bottom'},
    {side: 'bottom', nearEdge: 244, room: 317, gap: 55, whole: false},
  ],
  [
    'above a visible button that the panned view leaves too little room',
    {
      windowHeight: 760,
      visible: {top: 130, height: 345},
      hasKeyboard: true,
      button: {top: 200, bottom: 240},
    },
    PARTS,
    {kept: 'top'},
    {side: 'top', nearEdge: 272, room: 128, gap: -72, whole: true},
  ],
  [
    'back at its button once the keyboard has closed',
    {windowHeight: 760, visible: whole(760), hasKeyboard: false, button: low},
    PARTS,
    {kept: 'top'},
    {side: 'top', nearEdge: 680, gap: 10, whole: false},
  ],
  [
    'on the side with room in the window while a keyboard is still closing',
    {windowHeight: 746, visible: whole(300), hasKeyboard: true, button: {top: 190, bottom: 230}},
    PARTS,
    {preferred: 'bottom'},
    {side: 'bottom'},
  ],
  [
    'in the whole of a view too low for two rows',
    {windowHeight: 760, visible: whole(120), hasKeyboard: true, button: low},
    PARTS,
    {kept: 'top'},
    {side: 'top', nearEdge: 106, room: 92, whole: true},
  ],
  [
    'over its button by what a long list lacks beside it',
    {windowHeight: 650, visible: whole(650), hasKeyboard: false, button: {top: 280, bottom: 320}},
    {...PARTS, list: 900},
    {kept: 'bottom'},
    {side: 'bottom', nearEdge: 76, room: 560, gap: -244, whole: false},
  ],
  [
    'over a button near the foot of the window, above it',
    {windowHeight: 650, visible: whole(650), hasKeyboard: false, button: {top: 400, bottom: 440}},
    {...PARTS, list: 900},
    {kept: 'top'},
    {side: 'top', nearEdge: 574, room: 560, whole: false},
  ],
  [
    'no higher than a long list needs',
    {windowHeight: 650, visible: whole(650), hasKeyboard: false, button: {top: 280, bottom: 320}},
    {...PARTS, list: 400},
    {kept: 'bottom'},
    {nearEdge: 236, room: 400},
  ],
  [
    'between the edges of a window lower than the list',
    {windowHeight: 400, visible: whole(400), hasKeyboard: false, button: high},
    {...PARTS, list: 900},
    {kept: 'bottom'},
    {nearEdge: 14, room: 372},
  ],
  [
    'over its button above a keyboard with a long list',
    {windowHeight: 760, visible: whole(445), hasKeyboard: true, button: high},
    {...PARTS, list: 900},
    {kept: 'bottom'},
    {nearEdge: 14, room: 417, whole: false},
  ],
  [
    'on a step without buttons of its own',
    {windowHeight: 420, visible: whole(420), hasKeyboard: false, button: high},
    NO_FOOTER,
    {kept: 'bottom'},
    {room: 207, whole: false},
  ],
  [
    'on a later step that brings its own buttons',
    {windowHeight: 420, visible: whole(420), hasKeyboard: false, button: high},
    PARTS,
    {kept: 'bottom'},
    {room: 207, whole: true},
  ],
  [
    'with room for the usual text',
    {windowHeight: 480, visible: whole(480), hasKeyboard: false, button: high},
    PARTS,
    {kept: 'bottom'},
    {room: 267, whole: false},
  ],
  [
    'with too little room for 150% text',
    {windowHeight: 480, visible: whole(480), hasKeyboard: false, button: high},
    LARGE,
    {kept: 'bottom'},
    {room: 267, whole: true},
  ],
];

test.each(CASES)('a pop-up %s', (_, view, parts, wanted, expected) => {
  expect(popupGeometry({...view, highest: 560}, parts, wanted)).toMatchObject(expected);
});
