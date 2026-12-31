import {POPUP_GAP, SCREEN_EDGE_GAP} from './popup';

export type Side = 'top' | 'bottom';

export type PopupParts = {
  header: number;
  footer: number;
  row: number;
  frame: number;
  list: number;
};

export type PopupView = {
  windowHeight: number;
  visible: {top: number; height: number};
  hasKeyboard: boolean;
  button: {top: number; bottom: number};
  highest: number;
};

export const UNMEASURED: PopupParts = {header: 0, footer: 0, row: 0, frame: 0, list: 0};

const CLEARLY_MORE = 1.5;
const ROWS_IN_REACH = 2;

const rowsInReach = ({frame, row}: PopupParts) => frame + ROWS_IN_REACH * row;

export const isTooLow = (room: number, parts: PopupParts) =>
  room < parts.header + parts.footer + rowsInReach(parts);

function sideWithRoom({windowHeight, button, highest}: PopupView, preferred: Side): Side {
  const taken = POPUP_GAP + SCREEN_EDGE_GAP;
  const room = {top: button.top - taken, bottom: windowHeight - button.bottom - taken};
  const other = preferred === 'top' ? 'bottom' : 'top';
  const isTight = room[preferred] < highest;
  return isTight && room[other] > room[preferred] * CLEARLY_MORE ? other : preferred;
}

export function popupGeometry(
  view: PopupView,
  parts: PopupParts,
  wanted: {preferred: Side} | {kept: Side},
) {
  const {visible, button, hasKeyboard, highest} = view;
  const side = 'kept' in wanted ? wanted.kept : sideWithRoom(view, wanted.preferred);
  const first = visible.top + SCREEN_EDGE_GAP;
  const last = visible.top + visible.height - SCREEN_EDGE_GAP;
  const needed = Math.max(Math.min(parts.list, highest), hasKeyboard ? rowsInReach(parts) : 0);
  const least = Math.min(needed, last - first);
  const besideButton = side === 'top' ? button.top - POPUP_GAP : button.bottom + POPUP_GAP;
  let nearEdge = besideButton;
  if (least > 0)
    nearEdge =
      side === 'top'
        ? Math.max(Math.min(besideButton, last), first + least)
        : Math.min(Math.max(besideButton, first), last - least);
  const room = Math.min(side === 'top' ? nearEdge - first : last - nearEdge, highest);
  return {
    side,
    room,
    nearEdge,
    gap: side === 'top' ? button.top - nearEdge : nearEdge - button.bottom,
    whole: isTooLow(room, parts),
  };
}
