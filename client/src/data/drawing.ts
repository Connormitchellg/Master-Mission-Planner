/* Free-draw features (lines of kind line, squares, circles, crosses) are for the PowerPoint products only:
   they are never sent to JMPS or ATAK. Phase lines, routes and points are the exportable mission data. Pure. */
import type { OverlayLine, OverlayShape } from './types';

/** Stroke colors offered for free-draw features, hex without #. */
export const DRAW_COLORS: Record<string, string> = {
  '000000': 'Black', 'FF0000': 'Red', '0070C0': 'Blue', '00B050': 'Green', 'FFC000': 'Yellow', 'ED7D31': 'Orange', '7030A0': 'Purple', 'FFFFFF': 'White',
};

/** Dash patterns in symbol units at stroke width 4: dashes as long as their gaps are wide enough to read as a broken line. */
export const DASH: Record<string, string> = { solid: '', dashed: '16 12', dotted: '4.2 4.2' };

export const isFreeDraw = (x: OverlayLine | OverlayShape): boolean => !('pts' in x) || (x.kind || 'line') === 'line';

/** Lines that go to JMPS / ATAK exports: everything but free-draw lines. */
export const exportLines = (lines: OverlayLine[]): OverlayLine[] => lines.filter(l => !isFreeDraw(l));

export const drawColor = (x: { color?: string }): string => '#' + (x.color && /^[0-9A-Fa-f]{6}$/.test(x.color) ? x.color : '000000');
