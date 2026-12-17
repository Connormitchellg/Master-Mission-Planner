/* Preset bar shared by the fire mode and threat library editors: pick, save as, rename, delete.
   The built-in preset is never changed; the first edit to it saves a copy. */
import { esc, flash, uid } from '../lib/dom';

export interface Named { id: string; name: string }
export interface PresetLib<P extends Named> { presets: P[]; cur: string }

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

function freeName<P extends Named>(lib: PresetLib<P>, base: string): string {
  const used = new Set(lib.presets.map(p => p.name));
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

export class Presets<P extends Named> {
  constructor(private lib: () => PresetLib<P>, private builtIn: () => P, private genId: string) {}

  cur(): P { const l = this.lib(); return (l.cur !== this.genId && l.presets.find(p => p.id === l.cur)) || this.builtIn(); }
  isBuiltIn(): boolean { return this.cur().id === this.genId; }

  /** The preset to edit: a copy of the built-in one on the first edit. */
  own(): P {
    if (!this.isBuiltIn()) return this.cur();
    return this.saveAs('Custom', true);
  }

  saveAs(base = 'Preset', note = false): P {
    const l = this.lib(), p = clone(this.cur());
    p.id = uid(); p.name = freeName(l, base);
    l.presets.push(p); l.cur = p.id;
    if (note) flash(`Saved as ${p.name}`);
    return p;
  }

  html(): string {
    const l = this.lib(), c = this.cur(), all = [this.builtIn(), ...l.presets];
    return `<div class="pbar"><span class="lb">Preset</span><select data-pb="sel">${all.map(p => `<option value="${p.id}"${p.id === c.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`
      + `<button data-pb="save">Save as</button>${this.isBuiltIn() ? '' : '<button data-pb="del">Delete</button>'}</div>`
      + (this.isBuiltIn() ? '' : `<div class="pbar"><span class="lb">Name</span><input data-pb="name" value="${esc(c.name)}"></div>`);
  }

  /** Handles a preset bar event. True when it was one. */
  handle(e: Event): boolean {
    const t = e.target as HTMLInputElement, k = t.dataset ? t.dataset.pb : undefined;
    if (!k) return false;
    const l = this.lib();
    if (e.type === 'change' && k === 'sel') l.cur = t.value;
    else if (e.type === 'change' && k === 'name') { const n = t.value.trim(); if (n && !this.isBuiltIn()) this.cur().name = n; }
    else if (e.type === 'click' && k === 'save') this.saveAs();
    else if (e.type === 'click' && k === 'del') {
      const c = this.cur();
      if (this.isBuiltIn() || !confirm(`Delete preset ${c.name}?`)) return true;
      l.presets = l.presets.filter(p => p.id !== c.id); l.cur = this.genId;
    } else return false;
    return true;
  }
}
