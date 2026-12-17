/* Slide content as plain shapes in page pixels (100 per inch), between the rendered page and the PowerPoint writer. */
import type { Seg } from '../analysis/svgpath';

export type Dash = 'solid' | 'sysDot' | 'sysDash' | 'dash' | 'lgDash';
export interface Stroke { color: string; width: number; dash: Dash; transparency: number }
export interface Fill { color: string; transparency: number }

export interface Run { text: string; color: string; size: number; bold: boolean; italic: boolean; font: string; underline?: boolean }
export interface Para { runs: Run[]; align: 'left' | 'center' | 'right' }
export interface TextBlock {
  paras: Para[];
  valign: 'top' | 'middle' | 'bottom';
  /** Inner margins left, top, right, bottom. */
  inset: [number, number, number, number];
  /** Line pitch, when lines are spaced by hand. */
  pitch?: number;
}

export interface Cell { text: string; fill?: string; color: string; size: number; bold: boolean; align: 'left' | 'center' | 'right'; span: number; border?: Stroke }

export type Node =
  | { k: 'path'; segs: Seg[]; fill?: Fill; line?: Stroke; name: string }
  | { k: 'box'; x: number; y: number; w: number; h: number; rot: number; ellipse?: boolean; fill?: Fill; line?: Stroke; text?: TextBlock; name: string }
  | { k: 'img'; data: string; x: number; y: number; w: number; h: number; name: string; lock?: boolean }
  | { k: 'table'; x: number; y: number; colW: number[]; rowH: number[]; rows: Cell[][]; name: string };

/** Page size in page pixels and the shapes on it, bottom to top. */
export interface PageCapture { w: number; h: number; nodes: Node[] }
