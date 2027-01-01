// The name plate of a room on the 2D plan: its size, its text, and whether it fits at all.
import type { Point } from '../types';
import { boundsOf, polygonArea } from './geometry';
import { measureTextPx } from './textMeasure';
import { formatArea, type Units } from './units';

/** Konva's default line height is 1.0, which crowds a wrapped room name. */
export const NAME_LINE_H = 1.12;

/**
 * Size and text of a room's name plate at this zoom, or null when the room is
 * too small on screen to carry one. Laid out apart from the drawing so the
 * dimension layer can be told where the plates are and keep off them.
 */
export function layoutRoomLabel(points: Point[], nameText: string, zoom: number, units: Units, allowArea = true) {
  // Sizing is SCREEN-space: font and box scale by 1/zoom so names
  // never wrap mid-word when zoomed out (a fixed cm box did exactly
  // that — "Great Room" became "Gre / at / Roo / m").
  const { min, max } = boundsOf(points);
  const screenW = (max.x - min.x) * zoom;
  const screenH = (max.y - min.y) * zoom;
  // Only label a room big enough on screen to hold one.
  if (!(screenW > 34 && screenH > 20)) return null;
  const showArea = allowArea && screenH > 40;
  const areaFs = 11 / zoom;
  const lineGap = 3 / zoom;
  const areaText = formatArea(polygonArea(points), units);
  // Never wider than the room itself, so a long name in a narrow room
  // is ellipsised instead of running into the room next door —
  // "Living R" ended up printed across "Kitchen & Dining".
  const padX = 6 / zoom;
  const padY = 4 / zoom;
  // Clamp the PLATE, not the text — padding is added after the text is
  // sized, so clamping the text still let the plate itself overrun the
  // room by 2x padX. Measured on the suburban template: 8 of 13 plates
  // hung over a neighbouring room that way.
  const maxPlateW = Math.min(186 / zoom, (max.x - min.x) * 0.94);
  const avail = Math.max(0, maxPlateW - padX * 2);
  // The box a text of width w is laid out in is a little wider, out of the plate's own padding.
  // Widths are measured at 100 px and scaled. Safari's come out a hair wider at the real
  // size at about every second zoom (rounding), and Chinese and Japanese names up to 1.8%
  // in Chrome on a Mac. In a box of exactly that width Konva then wraps the name and cuts
  // what is left: "Room 1" stood on the plan as "R…" (1 Jan 2027).
  const roomFor = (w: number): number => w + Math.min(padX, w * 0.03);
  // What Konva can put on one line there. Counting with less planned two lines for a name
  // that just fits on one, and left an empty line under it. Not for Chinese and Japanese:
  // they may need that width themselves (see above), and an empty line beats a cut name.
  const perLine = /[぀-ヿ㐀-鿿]/.test(nameText) ? avail : roomFor(avail) * 0.999;
  // At the default fit-the-whole-plan zoom a 5m room is only ~70
  // screen px wide, and "Sitting Room" needs ~85px at 13px bold. It
  // does not fit on one line at any honest size, so it wraps rather
  // than being cut to "Sittin…". Shrinking alone was tried and made it
  // worse — truncated AND small reads worse than truncated at full
  // size. Wrapping plus a modest shrink actually fits the longest word.
  const wantW = measureTextPx(nameText, 13 / zoom, true);
  const fit = wantW > 0 ? avail / wantW : 1;
  let nameFs = (13 / zoom) * (fit >= 1 ? 1 : fit >= 0.75 ? fit : 0.78);
  // Greedy word wrap, the way Konva's wrap="word" lays the name out. The old check
  // ("wider than one line → 2 lines") missed names that need THREE lines at this width:
  // "Cozinha e sala de jantar" printed its third line over its own area figure.
  const wrappedLines = (fs: number): number => {
    let lines = 1;
    let line = '';
    for (const word of nameText.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && measureTextPx(next, fs, true) > perLine) { lines += 1; line = word; } else line = next;
    }
    return lines;
  };
  const longestWord = (fs: number) => Math.max(...nameText.split(/\s+/).map((w) => measureTextPx(w, fs, true)));
  // Two lines at most, and no word wider than the room: shrink a little (to 0.7
  // of the normal size) before giving up. German room names are one long word.
  while ((wrappedLines(nameFs) > 2 || longestWord(nameFs) > avail) && nameFs > (13 / zoom) * 0.7) nameFs *= 0.95;
  // Konva falls back to breaking mid-WORD when a single word is wider
  // than the box, which turns a 2.4m hallway into "Hal / lwa / y". If
  // the longest word cannot fit, no honest label exists at this zoom —
  // drop it and let the user zoom in, rather than print debris.
  if (longestWord(nameFs) > avail) return null;
  const nameLines = Math.min(2, wrappedLines(nameFs));
  // Same rule for the area line: a truncated "1…" says nothing, so it
  // is shown only when it fits whole.
  const areaW = showArea ? measureTextPx(areaText, areaFs) : 0;
  const withArea = showArea && areaW <= avail;
  // Measured, not estimated. The plate and the text derive from ONE
  // width, so truncation lands exactly at the plate's inner edge and
  // the name can never hang outside its own backing.
  const textW = Math.max(0, Math.min(
    avail,
    Math.max(nameLines > 1 ? avail : measureTextPx(nameText, nameFs, true), withArea ? areaW : 0),
  ));
  const boxW = roomFor(textW);
  const nameH = nameFs * NAME_LINE_H * nameLines;
  const plateW = textW + padX * 2;
  const plateH = (withArea ? nameH + areaFs + lineGap : nameH) + padY * 2;
  return { plateW, plateH, boxW, nameFs, nameH, withArea, areaFs, lineGap, nameText, areaText };
}
