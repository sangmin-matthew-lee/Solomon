// NWCTXT → MusicXML.
// TypeScript port of nwc2musicxml (https://github.com/musescore/nwc2musicxml), MIT License,
// Copyright (c) 2017 Nicolas Froment. Behaviour follows the Java original, with these fixes:
//  - grace notes don't advance voice offsets/backups (they have no duration),
//  - text fields keep everything after the first ':' (titles with colons),
//  - part name falls back to the staff Name when there is no Label,
//  - final barline style uses the part's own EndingBar.

export const DIV = 480; // divisions per quarter note

// ---------------------------------------------------------------------------------------------
// model

class Note {
  kind = 'note' as const;
  dur = '';
  opts: string | null = null;
  chord = false;
  firstInChord = false;
  rest = false;
  alt = 0;
  accidental = false;
  rPos = 0;
  startTie = false;
  stem: string | null = null;
  notehead: string | null = null;

  dots() {
    return this.dur.includes('DblDotted') ? 2 : this.dur.includes('Dotted') ? 1 : 0;
  }
  setPos(pos: string) {
    let tmp = pos;
    const c0 = pos[0];
    if ('#nbxv'.includes(c0)) {
      this.alt = { '#': 1, n: 0, b: -1, x: 2, v: -2 }[c0 as '#']!;
      tmp = pos.slice(1);
      this.accidental = true;
    } else this.accidental = false;
    tmp = tmp.replace(/!.*/, '').replace(/[^0-9-]/g, '');
    this.rPos = parseInt(tmp, 10);
    let headPos = pos.length - 1;
    if (pos[pos.length - 1] === '^') {
      this.startTie = true;
      headPos = pos.length - 2;
    }
    if (headPos !== 0) {
      const h = pos[headPos];
      if (h === 'x') this.notehead = 'x';
      else if (h === 'X') this.notehead = 'diamond';
      else if (h === 'z') this.notehead = 'none';
      else if (h === 'o') this.notehead = 'normal';
    }
  }
  setOpts(opts: string) {
    this.opts = opts;
    if (opts.includes('Stem=Up')) this.stem = 'up';
    else if (opts.includes('Stem=Down')) this.stem = 'down';
  }
  isLyricNever = () => !!this.opts?.includes('Lyric=Never');
  isLyricAlways = () => !!this.opts?.includes('Lyric=Always');
  isBeamed = () => !!this.opts?.includes('Beam');
  isBeamEnd = () => !!this.opts?.includes('Beam=End');
  type(): string | null {
    const d = this.dur;
    if (d.includes('Whole')) return 'whole';
    if (d.includes('Half')) return 'half';
    if (d.includes('64th')) return '64th';
    if (d.includes('4th')) return 'quarter';
    if (d.includes('8th')) return 'eighth';
    if (d.includes('16th')) return '16th';
    if (d.includes('32nd')) return '32nd';
    return null;
  }
  triplet = () => this.dur.includes('Triplet');
  tripletStart = () => this.dur.includes('Triplet=First');
  tripletEnd = () => this.dur.includes('Triplet=End');
  slur = () => this.dur.includes('Slur');
  grace = () => this.dur.includes('Grace');
  isAccent = () => this.dur.includes('Accent');
  isStaccato = () => this.dur.includes('Staccato');
  isTenuto = () => this.dur.includes('Tenuto');
  stemFlags(): number {
    if (this.rest) return 0;
    const d = this.dur;
    if (d.includes('8th')) return 1;
    if (d.includes('16th')) return 2;
    if (d.includes('32nd')) return 3;
    if (d.includes('64th')) return 4;
    return 0;
  }
  duration(): number {
    const d = this.dur;
    let r = DIV;
    if (d.includes('Whole')) r = 4 * DIV;
    else if (d.includes('Half')) r = 2 * DIV;
    else if (d.includes('64th')) r = DIV / 16;
    else if (d.includes('4th')) r = DIV;
    else if (d.includes('8th')) r = DIV / 2;
    else if (d.includes('16th')) r = DIV / 4;
    else if (d.includes('32nd')) r = DIV / 8;
    let dot = r;
    for (let i = 0; i < this.dots(); i++) {
      dot = Math.floor(dot / 2);
      r += dot;
    }
    if (this.triplet()) r = Math.floor((r * 2) / 3);
    return r;
  }
  /** time the note takes in its voice (grace notes take none) */
  advance() {
    return this.grace() ? 0 : this.duration();
  }
  private base(clef: Clef) {
    const t = clef.type.toLowerCase();
    let n = 6;
    if (t.includes('treble')) n = 6;
    else if (t.includes('bass')) n = -6;
    else if (t.includes('alto')) n = 0;
    else if (t.includes('tenor')) n = -2;
    return n + this.rPos;
  }
  step(clef: Clef) {
    const n = this.base(clef);
    return String.fromCharCode(65 + (((n + 2 + 70) % 7) + 7) % 7);
  }
  octave(clef: Clef) {
    const n = this.base(clef);
    return Math.trunc((70 + n) / 7) - 6 + clef.octaveShift;
  }
}

class Clef {
  kind = 'clef' as const;
  type = 'Treble';
  octaveShift = 0;
  sign() {
    const t = this.type.toLowerCase();
    if (t.includes('treble')) return 'G';
    if (t.includes('bass')) return 'F';
    if (t.includes('alto') || t.includes('tenor')) return 'C';
    if (t.includes('percussion')) return 'percussion';
    return 'G';
  }
  line() {
    const t = this.type.toLowerCase();
    if (t.includes('treble')) return '2';
    if (t.includes('bass')) return '4';
    if (t.includes('alto')) return '3';
    if (t.includes('tenor')) return '4';
    if (t.includes('percussion')) return '3';
    return '2';
  }
}

const SHARPS = 'FCGDAEB';
const NATURAL = 1000;

class Key {
  kind = 'key' as const;
  keys = [0, 0, 0, 0, 0, 0, 0];
  parse(k: string) {
    for (const s of k.toUpperCase().split(',')) {
      if (s.length !== 2) continue;
      const i = SHARPS.indexOf(s[0]);
      if (i < 0) continue;
      if (s[1] === '#') this.keys[i] = 1;
      else if (s[1] === 'B') this.keys[i] = -1;
    }
  }
  alterFor(step: string) {
    const i = SHARPS.indexOf(step);
    return i < 0 ? 0 : this.keys[i];
  }
  fifths(): number {
    const k = this.keys;
    if (!k.some((x) => x !== 0)) return 0;
    const ref = k[0];
    if (ref === 0) {
      const last = k.length - 1;
      if (k[last] === -1) {
        let i = last - 1;
        for (; i > 0; i--) if (k[i] !== -1) break;
        for (let j = i; j > 0; j--) if (k[j] !== 0) return 0; // custom key signature
        return i - 6;
      }
      return 0;
    }
    if (ref === 1) {
      let i = 1;
      for (; i < k.length; i++) if (k[i] !== 1) break;
      for (let j = i; j < k.length; j++) if (k[j] !== 0) return 0;
      return i;
    }
    if (ref === -1) return k.slice(1).every((x) => x === -1) ? -7 : 0;
    return 0;
  }
}
const alterFromNoteKeys = (step: string, noteKeys: number[]) => {
  const i = SHARPS.indexOf(step);
  return i < 0 ? 0 : noteKeys[i];
};

class TimeSig {
  kind = 'time' as const;
  beats = 4;
  beatType = 4;
  symbol: string | null = null;
  parse(sig: string) {
    this.beats = 4;
    this.beatType = 4;
    this.symbol = null;
    if (sig.includes('Common')) this.symbol = 'common';
    else if (sig.includes('AllaBreve')) {
      this.beats = 2;
      this.beatType = 2;
      this.symbol = 'cut';
    } else {
      const a = sig.split('/');
      if (a.length === 2 && /^\d+$/.test(a[0]) && /^\d+$/.test(a[1])) {
        this.beats = Number(a[0]);
        this.beatType = Number(a[1]);
      }
    }
  }
}

const TEMPO_BASE: Record<string, number> = { Eighth: 0.5, 'Eighth Dotted': 0.75, Quarter: 1, 'Quarter Dotted': 1.5, Half: 2, 'Half Dotted': 3 };
class Tempo {
  kind = 'tempo' as const;
  tempo = 120;
  base = 'Quarter';
  text = '';
  pos = 0;
  parse(fields: string[]) {
    for (const f of fields) {
      const v = after(f);
      if (f.startsWith('Tempo')) this.tempo = parseInt(v, 10) || 120;
      else if (f.startsWith('Base')) this.base = v;
      else if (f.startsWith('Text')) this.text = unquote(v);
      else if (f.startsWith('Pos')) this.pos = parseFloat(v) || 0;
    }
  }
  absolute() {
    const v = this.tempo * (TEMPO_BASE[this.base] ?? 1);
    return String(Math.round(v * 100) / 100);
  }
  baseLen() {
    if (this.base.includes('Quarter')) return 'quarter';
    if (this.base.includes('Eighth')) return 'eighth';
    if (this.base.includes('Half')) return 'half';
    return 'quarter';
  }
}

class Text {
  kind = 'text' as const;
  text: string;
  constructor(text: string) {
    this.text = text;
  }
}
class Dynamics {
  kind = 'dynamics' as const;
  text: string;
  constructor(text: string) {
    this.text = text;
  }
}
class Flow {
  kind = 'flow' as const;
  flow: string;
  constructor(flow: string) {
    this.flow = flow;
  }
  tag() {
    if (this.flow.startsWith('Coda')) return 'coda';
    if (this.flow.startsWith('Segno')) return 'segno';
    return '';
  }
  words() {
    const f = this.flow;
    const map: [string, string][] = [
      ['DSalCoda', 'D.S. al Coda'],
      ['DSalFine', 'D.S. al Fine'],
      ['DCalCoda', 'D.C. al Coda'],
      ['DCalFine', 'D.C. al Fine'],
      ['Fine', 'Fine'],
      ['ToCoda', 'To Coda'],
      ['DalSegno', 'D.S.'],
      ['DaCapo', 'D.C.'],
    ];
    return map.find(([k]) => f.startsWith(k))?.[1] ?? '';
  }
  soundNum() {
    const f = this.flow;
    if (f.startsWith('Coda')) return 'coda';
    if (f.startsWith('DSalCoda') || f.startsWith('DSalFine')) return 'dalsegno';
    if (f.startsWith('Fine')) return 'fine';
    if (f.startsWith('Segno')) return 'segno';
    if (f.startsWith('DalSegno')) return 'dalsegno';
    return '';
  }
  soundYes() {
    return this.flow.startsWith('DCalCoda') || this.flow.startsWith('DCalFine') ? 'dacapo' : '';
  }
}
class Ending {
  kind = 'ending' as const;
  number = '';
  type = '';
  lastInSet = false;
}
class TempoVariance {
  kind = 'tempoVariance' as const;
  type: string;
  constructor(type: string) {
    this.type = type;
  }
  words() {
    const m: Record<string, string> = {
      Accelerando: 'accel.',
      Allargando: 'allarg.',
      Ritenuto: 'riten.',
      Rallentando: 'rall.',
      Ritardando: 'rit.',
      Rubato: 'rubato',
      Stringendo: 'string.',
    };
    return m[this.type] ?? '';
  }
}
class Wedge {
  kind = 'wedge' as const;
  type: string;
  constructor(type: string) {
    this.type = type;
  }
}
class Forward {
  kind = 'forward' as const;
  duration: number;
  constructor(duration: number) {
    this.duration = duration;
  }
}

type Elem = Note | Clef | Key | TimeSig | Tempo | Text | Dynamics | Flow | Ending | TempoVariance | Wedge | Forward;

class Measure {
  voices = new Map<number, Elem[]>([[1, []]]);
  lineBreak = false;
  leftBarType: string | null = null;
  rightBarType: string | null = null;
  leftRepeat = false;
  rightRepeat = false;
  repeatTimes: string | null = null;
  wholeRest = false;
  notesCount = 0;
  measureOffset = 0;
  isFullRest() {
    return this.wholeRest && this.notesCount === 1;
  }
  add(e: Elem, voice: number) {
    if (!this.voices.has(voice)) this.voices.set(voice, []);
    if (e instanceof Note && (e.firstInChord || e.rest)) this.measureOffset += e.advance();
    this.voices.get(voice)!.push(e);
  }
  isEmpty() {
    return [...this.voices.values()].every((v) => v.length === 0);
  }
  hasVoices() {
    return this.voices.size >= 2;
  }
}

class Lyric {
  syllabic = 'single';
  endLine = false;
  endParagraph = false;
  text: string;
  constructor(t: string) {
    this.text = t.replace(/_/g, ' ').replace(/\\'/g, "'").replace(/\\"/g, '"');
  }
}

class Lyrics {
  list: Lyric[] = [];
  index = 0;
  next() {
    return this.index < this.list.length ? this.list[this.index++] : null;
  }
  parse(input: string) {
    const lines = input.split(/\\r\\n|\\n/);
    lines.forEach((line, i) => {
      for (const word of line.split(/\s/)) {
        if (!word) continue;
        const parts = word.split('-');
        // Java's split drops trailing empty strings
        while (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
        if (parts.length > 1) {
          parts.forEach((p, k) => {
            const l = new Lyric(p);
            l.syllabic = k === 0 ? 'begin' : k === parts.length - 1 ? 'end' : 'middle';
            this.list.push(l);
          });
        } else {
          this.list.push(new Lyric(parts[0]));
        }
      }
      if (i !== lines.length - 1 && this.list.length) {
        const l = this.list[this.list.length - 1];
        if (l.endLine) {
          l.endLine = false;
          l.endParagraph = true;
        } else l.endLine = true;
      }
    });
  }
}

class Staff {
  name = '';
  measures: Measure[] = [];
  visible = true;
  lyricsLine: Lyrics[] = [];
  currentClef = new Clef();
  currentKey = new Key();
  tieList = new Set<number>();
  noteKeys = [0, 0, 0, 0, 0, 0, 0];
  slurStarted: Note | null = null;
  currentBeamCount = 0;
  transformKeyListForTie() {
    const tmp = [0, 0, 0, 0, 0, 0, 0];
    for (const s of this.tieList) {
      const note = 'CDEFGAB'[s % 7];
      const i = SHARPS.indexOf(note);
      const v = this.noteKeys[i];
      if (v === 1 || v === -1 || v === NATURAL) tmp[i] = v;
    }
    this.noteKeys = tmp;
    return this.noteKeys;
  }
}

class Part {
  name: string | null = null;
  channel: string | null = null;
  program = -1;
  trans = 0;
  endRepeat = false;
  barLineStyle = 'light-heavy';
  staves: Staff[] = [];
  currentTimeSig = new TimeSig();
  visible() {
    return this.staves.every((s) => s.visible);
  }
}

class EndingSet {
  private endings = new Map<string, string>();
  private closes = new Map<string, string>();
  addEnding(staff: number, measure: number, type: string) {
    this.endings.set(`${staff}:${measure + 1}`, type);
  }
  prepare() {
    let lastKey: string | null = null;
    for (const key of this.endings.keys()) {
      if (lastKey !== null) {
        const ending = this.endings.get(key)!;
        const [s, b] = lastKey.split(':');
        if (ending.startsWith('1')) {
          this.closes.set(`${s}:${b}`, `${this.endings.get(lastKey)}:discontinue`);
        } else {
          const [ks, kb] = key.split(':');
          this.closes.set(`${ks}:${Number(kb) - 1}`, `${this.endings.get(lastKey)}:stop`);
        }
      }
      lastKey = key;
    }
    if (lastKey !== null) this.closes.set(lastKey, `${this.endings.get(lastKey)}:discontinue`);
  }
  get(staff: number, measure: number) {
    return this.closes.get(`${staff}:${measure}`) ?? '';
  }
}

function after(field: string) {
  const i = field.indexOf(':');
  return i < 0 ? '' : field.slice(i + 1);
}
function unquote(v: string) {
  return v.length >= 2 && v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'") : v;
}

// ---------------------------------------------------------------------------------------------
// parsing NWCTXT

export class NwcConversionError extends Error {}

interface Metadata {
  title: string;
  author: string;
  lyricist: string;
  copyright: string;
}

class Converter {
  version = 0;
  parts: Part[] = [];
  metadata: Metadata | null = null;
  staff: Staff | null = null;
  p: Part | null = null;
  measure: Measure = new Measure();
  currentStaffId = 0;
  measureId = 0;
  endingSet = new EndingSet();
  currentWedge: string | null = null;

  convert(text: string) {
    const lines = text.split(/\r?\n/);
    // first pass: endings
    for (const line of lines) {
      if (this.header(line) === 'old') throw new NwcConversionError('old');
      if (line.startsWith('!NoteWorthyComposer-End') || line.startsWith('!NoteWorthyComposerClip-End')) break;
      if (!line.startsWith('|')) continue;
      const a = line.split('|');
      if (a[1] === 'AddStaff') {
        this.currentStaffId++;
        this.measureId = 0;
      } else if (a[1] === 'Bar') this.measureId++;
      else if (a[1] === 'Ending') for (const f of a.slice(2)) if (f.includes('Endings')) this.endingSet.addEnding(this.currentStaffId, this.measureId, f.split(':')[1]);
    }
    this.currentStaffId = 0;
    this.measureId = 0;
    this.endingSet.prepare();
    // second pass
    for (const line of lines) {
      if (this.processLine(line) === 'end') break;
    }
  }

  header(line: string): 'old' | null {
    if (this.version < 1 && line.startsWith('[NoteWorthy ArtWare]') && !line.includes('!NoteWorthyComposer(')) return 'old';
    if (this.version < 1 && line.includes('!NoteWorthyComposer(')) {
      const m = /!NoteWorthyComposer\(([0-9]*\.?[0-9]*)/.exec(line);
      this.version = m && m[1] ? Number(m[1]) : 9999;
    }
    return null;
  }

  init(): boolean {
    if (this.staff) return false;
    this.p = new Part();
    this.parts.push(this.p);
    this.currentStaffId = 1;
    this.staff = new Staff();
    this.p.staves.push(this.staff);
    this.measure = new Measure();
    this.staff.measures.push(this.measure);
    return true;
  }

  findWedges(opts: string[], voice: number) {
    let none = true;
    for (const s of opts) {
      if (s.includes('Diminuendo')) {
        if (this.currentWedge === 'Crescendo') {
          this.measure.add(new Wedge('Stop'), voice);
          this.currentWedge = null;
        }
        if (!this.currentWedge) {
          this.measure.add(new Wedge('Diminuendo'), voice);
          this.currentWedge = 'Diminuendo';
        }
        none = false;
      } else if (s.includes('Crescendo')) {
        if (this.currentWedge === 'Diminuendo') {
          this.measure.add(new Wedge('Stop'), voice);
          this.currentWedge = null;
        }
        if (!this.currentWedge) {
          this.measure.add(new Wedge('Crescendo'), voice);
          this.currentWedge = 'Crescendo';
        }
        none = false;
      }
    }
    if (none && this.currentWedge) {
      this.measure.add(new Wedge('Stop'), voice);
      this.currentWedge = null;
    }
  }

  closeEnding(voice: number) {
    const e = this.endingSet.get(this.currentStaffId, this.measureId);
    if (!e) return;
    const ending = new Ending();
    [ending.number, ending.type] = e.split(':');
    this.measure.add(ending, voice);
  }

  processLine(line: string): 'end' | null {
    if (line.startsWith('#') || !line.trim()) return null;
    if (this.header(line) === 'old') throw new NwcConversionError('old');
    let voiceId = (this.currentStaffId - 1) * 4 + 1;

    if (line.startsWith('!NoteWorthyComposer-End') || line.startsWith('!NoteWorthyComposerClip-End')) {
      if (this.currentWedge) this.measure.add(new Wedge('Stop'), voiceId);
      this.closeEnding(voiceId);
      this.currentWedge = null;
      if (this.staff && this.measure.isEmpty()) this.staff.measures.splice(this.staff.measures.indexOf(this.measure), 1);
      return 'end';
    }
    if (!line.startsWith('|')) return null;

    const chordHasTwoVoices = line.includes('Pos2') && line.includes('Chord') && line.includes('Stem=');
    const a = line.split('|');
    const type = a[1];
    const fields = a.slice(2);

    switch (type) {
      case 'AddStaff': {
        if (this.currentWedge) this.measure.add(new Wedge('Stop'), voiceId);
        this.currentWedge = null;
        if (this.staff && this.measure.isEmpty()) this.staff.measures.splice(this.staff.measures.indexOf(this.measure), 1);
        this.staff = new Staff();
        this.measureId = 0;
        this.measure = new Measure();
        this.staff.measures.push(this.measure);
        this.p = new Part();
        this.currentStaffId = 1;
        this.parts.push(this.p);
        this.p.staves.push(this.staff);
        for (const f of fields) {
          if (f.startsWith('Label')) {
            const v = unquote(after(f));
            if (v) this.p.name = v;
          } else if (f.startsWith('Name')) this.staff.name = unquote(after(f));
        }
        if (!this.p.name && this.staff.name) this.p.name = this.staff.name;
        break;
      }
      case 'StaffProperties': {
        this.init();
        for (const f of fields) {
          const v = after(f);
          if (f.startsWith('Visible') && v.includes('N')) this.staff!.visible = false;
          else if (f.startsWith('Style') && v.includes('Lower Grand Staff')) {
            const prev = this.parts[this.parts.length - 2];
            if (prev) {
              this.parts.splice(this.parts.indexOf(this.p!), 1);
              this.p = prev;
              this.p.staves.push(this.staff!);
            }
          } else if (f.startsWith('Channel')) this.p!.channel = v;
          else if (f.startsWith('EndingBar')) {
            if (v === 'Double') this.p!.barLineStyle = 'light-light';
            else if (v === 'MasterRepeatClose') {
              this.p!.barLineStyle = 'light-heavy';
              this.p!.endRepeat = true;
            } else if (v === 'Section Close') this.p!.barLineStyle = 'light-heavy';
            else if (v === 'Single') this.p!.barLineStyle = 'regular';
          }
        }
        break;
      }
      case 'StaffInstrument': {
        this.init();
        for (const f of fields) {
          if (f.startsWith('Patch')) this.p!.program = parseInt(after(f), 10) || -1;
          else if (f.startsWith('Trans')) this.p!.trans = parseInt(after(f), 10) || 0;
        }
        break;
      }
      case 'SongInfo': {
        const m: Metadata = { title: '', author: '', lyricist: '', copyright: '' };
        for (const f of fields) {
          const v = unquote(after(f));
          if (f.startsWith('Title')) m.title = v;
          else if (f.startsWith('Author')) m.author = v;
          else if (f.startsWith('Lyricist')) m.lyricist = v;
          else if (f.startsWith('Copyright1')) m.copyright = v;
          else if (f.startsWith('Copyright2') && v) m.copyright = m.copyright ? `${m.copyright}\n${v}` : v;
        }
        this.metadata = m;
        break;
      }
      case 'Clef': {
        this.init();
        const clef = new Clef();
        for (const f of fields) {
          if (f.includes('Type')) clef.type = after(f);
          else if (f.includes('OctaveShift')) clef.octaveShift = after(f).includes('Down') ? -1 : after(f).includes('Up') ? 1 : 0;
        }
        this.measure.add(clef, voiceId);
        break;
      }
      case 'Note': {
        this.init();
        this.measure.notesCount++;
        voiceId = (this.currentStaffId - 1) * 4 + 1;
        const note = new Note();
        note.firstInChord = true;
        let opts: string[] = [];
        for (const f of fields) {
          if (f.includes('Pos')) note.setPos(after(f));
          else if (f.includes('Dur')) note.dur = after(f);
          else if (f.includes('Opts')) {
            note.setOpts(after(f));
            opts = after(f).split(',');
          }
        }
        let offset = 0;
        if (this.measure.hasVoices() && opts.some((s) => s.startsWith('Stem') && s.split('=')[1] === 'Down')) offset = 1;
        this.findWedges(opts, voiceId + offset);
        this.measure.add(note, voiceId + offset);
        break;
      }
      case 'Chord':
      case 'RestChord': {
        this.init();
        this.measure.notesCount++;
        voiceId = (this.currentStaffId - 1) * 4 + 1;
        let dur = '';
        let dur2 = '';
        const notes: Note[] = [];
        let opts: string[] = [];
        for (const f of fields) if (f.startsWith('Opts') && after(f)) opts = after(f).split(',');
        this.findWedges(opts, voiceId);
        let pos1 = false;
        let pos2 = false;
        let voiceAdj = 0;
        let stemActive = '';
        const m = this.measure;
        for (const f of fields) {
          if (f.includes('Pos2')) {
            pos2 = true;
            const ps = after(f).split(',');
            ps.forEach((p, j) => {
              const note = new Note();
              note.dur = dur2;
              note.setPos(p);
              if (stemActive === 'Up') note.stem = 'down';
              else if (stemActive === 'Down') note.stem = 'up';
              note.chord = ps.length > 1;
              if (j === 0) {
                note.firstInChord = true;
                if (m.measureOffset > 0 && 1 - voiceAdj === 1) m.add(new Forward(m.measureOffset), voiceId + 1 - voiceAdj);
              }
              m.add(note, voiceId + 1 - voiceAdj);
              m.measureOffset = -1 * note.advance();
            });
          } else if (f.includes('Dur2')) dur2 = after(f);
          else if (f.includes('Pos')) {
            pos1 = true;
            for (const o of opts) {
              if (!o.startsWith('Stem')) continue;
              const v = o.split('=')[1];
              voiceAdj = chordHasTwoVoices ? (v === 'Up' ? 0 : 1) : 0;
              stemActive = v ?? '';
            }
            if (f.split(':')[0] === 'Pos') {
              const ps = after(f).split(',');
              ps.forEach((p, j) => {
                const note = new Note();
                note.dur = dur;
                note.setPos(p);
                note.chord = ps.length > 1;
                if (j === 0) {
                  note.firstInChord = true;
                  if (m.measureOffset > 0 && voiceAdj === 1) m.add(new Forward(m.measureOffset), voiceId + voiceAdj);
                }
                m.add(note, voiceId + voiceAdj);
                if (line.includes('Dur2')) m.measureOffset -= note.advance();
                notes.push(note);
              });
            }
          } else if (f.includes('Dur')) {
            if (f.split(':')[0] === 'Dur') dur = after(f);
          } else if (f.includes('Opts')) {
            for (const n of notes) n.setOpts(after(f));
          }
        }
        if (type === 'RestChord') {
          if (!pos1) {
            const note = new Note();
            note.rest = true;
            note.firstInChord = true;
            note.dur = dur;
            m.add(note, voiceId);
            if (line.includes('Dur2')) m.measureOffset -= note.advance();
          }
          if (!pos2) {
            const note = new Note();
            note.rest = true;
            note.firstInChord = true;
            note.dur = dur2;
            if (m.measureOffset > 0) m.add(new Forward(m.measureOffset), voiceId + 1);
            m.add(note, voiceId + 1);
            m.measureOffset = -1 * note.advance();
          }
        }
        break;
      }
      case 'Rest': {
        this.init();
        this.measure.notesCount++;
        voiceId = (this.currentStaffId - 1) * 4 + 1;
        const note = new Note();
        note.rest = true;
        note.firstInChord = true;
        let opts: string[] = [];
        for (const f of fields) {
          if (f.includes('Dur')) note.dur = after(f);
          else if (f.includes('Opts')) opts = f.split(':');
        }
        if (note.dur === 'Whole') this.measure.wholeRest = true;
        this.findWedges(opts, voiceId);
        this.measure.add(note, voiceId);
        break;
      }
      case 'Bar': {
        this.measureId++;
        let next: Measure;
        if (!this.init()) {
          const st = this.staff!;
          if (st.measures.length === 1) {
            if (st.measures[0].notesCount > 0) {
              next = new Measure();
              st.measures.push(next);
            } else next = this.measure; // a left barline: keep using this measure
          } else {
            next = new Measure();
            st.measures.push(next);
          }
        } else next = this.measure;
        this.closeEnding(voiceId);
        for (const f of fields) {
          const v = after(f);
          if (f.startsWith('SysBreak') && v === 'Y') this.measure.lineBreak = true;
          else if (f.startsWith('Style')) {
            if (v === 'Double') this.measure.rightBarType = 'light-light';
            else if (v === 'MasterRepeatOpen' || v === 'LocalRepeatOpen') {
              next.leftBarType = 'heavy-light';
              next.leftRepeat = true;
            } else if (v === 'MasterRepeatClose' || v === 'LocalRepeatClose') {
              this.measure.rightBarType = 'light-heavy';
              this.measure.rightRepeat = true;
            } else if (v === 'SectionOpen') next.leftBarType = 'heavy-light';
            else if (v === 'SectionClose') this.measure.rightBarType = 'light-heavy';
          } else if (f.startsWith('Repeat')) {
            // NWC uses the repeat count only on local repeats; a master repeat (with 1st/2nd endings)
            // always plays twice. Old binary files (e.g. 1.70) store 1 there, which would skip it.
            if (!fields.some((x) => after(x) === 'MasterRepeatClose' && x.startsWith('Style'))) this.measure.repeatTimes = v;
          }
        }
        this.measure = next;
        break;
      }
      case 'Key': {
        this.init();
        const key = new Key();
        for (const f of fields) if (f.startsWith('Signature')) key.parse(after(f));
        this.measure.add(key, voiceId);
        break;
      }
      case 'TimeSig': {
        this.init();
        const t = new TimeSig();
        for (const f of fields) if (f.startsWith('Signature')) t.parse(after(f));
        this.measure.add(t, voiceId);
        break;
      }
      case 'Tempo': {
        this.init();
        const t = new Tempo();
        t.parse(fields);
        this.measure.add(t, voiceId);
        break;
      }
      case 'Text': {
        this.init();
        for (const f of fields) if (f.startsWith('Text') && after(f).length > 2) this.measure.add(new Text(unquote(after(f))), voiceId);
        break;
      }
      case 'Dynamic': {
        this.init();
        for (const f of fields) if (f.includes('Style')) this.measure.add(new Dynamics(after(f)), voiceId);
        break;
      }
      case 'Flow': {
        this.init();
        for (const f of fields) if (f.includes('Style')) this.measure.add(new Flow(after(f)), voiceId);
        break;
      }
      case 'Ending': {
        this.init();
        for (const f of fields) {
          if (!f.includes('Endings')) continue;
          const e = new Ending();
          e.number = after(f);
          e.type = 'start';
          this.measure.add(e, voiceId);
        }
        break;
      }
      case 'TempoVariance': {
        this.init();
        for (const f of fields) if (f.includes('Style')) this.measure.add(new TempoVariance(after(f)), voiceId);
        break;
      }
      default:
        if (/^Lyric[1-9]$/.test(type)) {
          for (const f of fields) {
            if (!f.includes('Text')) continue;
            const i = f.indexOf(':');
            if (i > 3) {
              const l = new Lyrics();
              const v = f.slice(i + 1);
              l.parse(v.slice(1, -1));
              this.staff?.lyricsLine.push(l);
            }
          }
        }
    }
    return null;
  }

  // -------------------------------------------------------------------------------------------
  // writing MusicXML

  toMusicXml(): string {
    const doc = document.implementation.createDocument(null, 'score-partwise', null);
    const root = doc.documentElement;
    root.setAttribute('version', '3.1');
    const el = (name: string, text?: string, parent?: Element) => {
      const e = doc.createElement(name);
      if (text !== undefined) e.textContent = text;
      parent?.appendChild(e);
      return e;
    };
    const md = this.metadata;
    if (md?.title) {
      const work = el('work', undefined, root);
      el('work-title', md.title, work);
    }
    el('movement-title', md?.title ?? '', root);
    const ident = el('identification', undefined, root);
    if (md) {
      el('creator', md.author, ident).setAttribute('type', 'composer');
      el('creator', md.lyricist, ident).setAttribute('type', 'poet');
      el('rights', md.copyright, ident);
    }
    const enc = el('encoding', undefined, ident);
    el('software', 'Solomon (nwc2musicxml port)', enc);

    const parts = this.parts.filter((p) => p.visible());
    const partList = el('part-list', undefined, root);
    parts.forEach((part, i) => {
      const sp = el('score-part', undefined, partList);
      sp.setAttribute('id', `P${i + 1}`);
      el('part-name', part.name ?? '', sp);
    });

    parts.forEach((part, pi) => {
      const partEl = el('part', undefined, root);
      partEl.setAttribute('id', `P${pi + 1}`);
      let attributesEl: Element | null = null;
      let attributesMeasure = -1;
      const count = part.staves[0].measures.length;
      for (let mId = 0; mId < count; mId++) {
        let stId = 1;
        const measureEl = el('measure', undefined, partEl);
        measureEl.setAttribute('number', String(mId + 1));
        attributesEl = null;
        const m0 = part.staves[0].measures[mId];
        if (m0.lineBreak) el('print', undefined, measureEl).setAttribute('new-system', 'yes');
        if (m0.leftBarType === 'light-light' || m0.leftBarType === 'heavy-light') {
          const bl = el('barline', undefined, measureEl);
          bl.setAttribute('location', 'left');
          el('bar-style', m0.leftBarType, bl);
          if (m0.leftRepeat) el('repeat', undefined, bl).setAttribute('direction', 'forward');
        }
        let backupStaff = 0;
        let backupVoice = 0;
        const backup = (d: number) => {
          const b = el('backup', undefined, measureEl);
          el('duration', String(d), b);
        };
        for (const staff of part.staves) {
          if (mId >= staff.measures.length) break;
          let addedNote = false;
          const noteKeys = staff.transformKeyListForTie();
          if (backupStaff !== 0) {
            backup(backupStaff);
            backupStaff = 0;
          }
          const m = staff.measures[mId];
          for (const voiceId of [...m.voices.keys()].sort((x, y) => x - y)) {
            if (backupVoice !== 0) {
              backup(backupVoice);
              backupVoice = 0;
            }
            let carried: Element | null = null;
            for (const e of m.voices.get(voiceId)!) {
              if (e instanceof Clef) {
                staff.currentClef = e;
                if (!attributesEl) {
                  attributesEl = this.attributes(doc, e, null, null, part.staves.length, stId);
                  measureEl.appendChild(attributesEl);
                  attributesMeasure = mId;
                } else if (mId === attributesMeasure) {
                  if (stId > 1) attributesEl.appendChild(this.clefEl(doc, e, stId));
                } else {
                  attributesEl = this.attributes(doc, staff.currentClef, null, null, part.staves.length, stId);
                  measureEl.appendChild(attributesEl);
                  attributesMeasure = mId;
                }
              } else if (e instanceof TimeSig) {
                if (!attributesEl) {
                  if (!addedNote) {
                    attributesEl = this.attributes(doc, null, null, e, part.staves.length, stId);
                    measureEl.appendChild(attributesEl);
                    attributesMeasure = mId;
                  }
                } else this.appendTime(doc, attributesEl, e);
                part.currentTimeSig = e;
              } else if (e instanceof Key) {
                if (!attributesEl) {
                  if (!addedNote) {
                    attributesEl = this.attributes(doc, null, e, null, part.staves.length, stId);
                    measureEl.appendChild(attributesEl);
                    attributesMeasure = mId;
                  }
                } else this.appendKey(doc, attributesEl, e);
                staff.currentKey = e;
              } else if (e instanceof Wedge) {
                const d = el('direction', undefined, measureEl);
                d.setAttribute('placement', 'below');
                const w = el('wedge', undefined, el('direction-type', undefined, d));
                w.setAttribute('type', e.type.toLowerCase());
                w.setAttribute('spread', e.type === 'Stop' ? '0' : '11');
              } else if (e instanceof TempoVariance) {
                if (e.type === 'Breath Mark' || e.type === 'Fermata') {
                  carried = doc.createElement('notations');
                  if (e.type === 'Breath Mark') el('breath-mark', undefined, el('articulations', undefined, carried));
                  else el('fermata', undefined, carried);
                } else {
                  const d = el('direction', undefined, measureEl);
                  el('words', e.words(), el('direction-type', undefined, d));
                }
              } else if (e instanceof Note) {
                if (!attributesEl && mId === 0) {
                  attributesEl = this.attributes(doc, staff.currentClef, null, null, part.staves.length, stId);
                  measureEl.appendChild(attributesEl);
                  attributesMeasure = mId;
                }
                const full = m.isFullRest() ? Math.round((part.currentTimeSig.beats * 4 * DIV) / part.currentTimeSig.beatType) : -1;
                const noteEl = this.noteEl(doc, e, stId, voiceId, staff, noteKeys, full);
                if (carried) {
                  noteEl.appendChild(carried);
                  carried = null;
                }
                measureEl.appendChild(noteEl);
                if (e.firstInChord) backupVoice += full > 0 ? full : e.advance();
                addedNote = true;
              } else if (e instanceof Forward) {
                const f = el('forward', undefined, measureEl);
                el('duration', String(e.duration), f);
                backupVoice += e.duration;
              } else if (e instanceof Tempo) {
                const d = el('direction', undefined, measureEl);
                d.setAttribute('placement', e.pos >= 0 ? 'above' : 'below');
                const dt = el('direction-type', undefined, d);
                if (e.text) el('words', e.text, dt);
                else {
                  const met = el('metronome', undefined, dt);
                  el('beat-unit', e.baseLen(), met);
                  if (e.base.includes('Dotted')) el('beat-unit-dot', undefined, met);
                  el('per-minute', String(e.tempo), met);
                }
                el('sound', undefined, d).setAttribute('tempo', e.absolute());
              } else if (e instanceof Text || e instanceof Dynamics) {
                const d = el('direction', undefined, measureEl);
                const dt = el('direction-type', undefined, d);
                if (e instanceof Text) el('words', e.text, dt);
                else el(e.text, undefined, el('dynamics', undefined, dt));
                if (part.staves.length > 1) el('staff', String(stId), d);
              } else if (e instanceof Flow) {
                const d = el('direction', undefined, measureEl);
                const dt = el('direction-type', undefined, d);
                if (e.words()) el('words', e.words(), dt);
                else if (e.tag()) el(e.tag(), undefined, dt);
                el('voice', String(voiceId), d);
                el('staff', String(stId), d);
                if (e.soundNum()) el('sound', undefined, d).setAttribute(e.soundNum(), String(mId));
                if (e.soundYes()) el('sound', undefined, d).setAttribute(e.soundYes(), 'yes');
              } else if (e instanceof Ending) {
                const start = e.type === 'start';
                if (e.lastInSet && e.type === 'stop') e.type = 'discontinue';
                const endingEl = doc.createElement('ending');
                endingEl.setAttribute('number', e.number);
                endingEl.setAttribute('type', e.type);
                const bls = Array.from(measureEl.getElementsByTagName('barline'));
                let bl = bls.find((b) => b.getAttribute('location') === (start ? 'left' : 'right'));
                if (!bl) {
                  bl = doc.createElement('barline');
                  bl.setAttribute('location', start ? 'left' : 'right');
                  // a left barline must come first in the measure
                  if (start) measureEl.insertBefore(bl, measureEl.firstChild);
                  else measureEl.appendChild(bl);
                }
                bl.appendChild(endingEl);
              }
            }
          }
          stId++;
          backupStaff = backupVoice;
          backupVoice = 0;
        }
        // right barline
        const rightBarline = () => Array.from(measureEl.getElementsByTagName('barline')).find((b) => b.getAttribute('location') === 'right');
        const styleFirst = (bl: Element, style: string) => {
          const bs = doc.createElement('bar-style');
          bs.textContent = style;
          bl.insertBefore(bs, bl.firstChild);
        };
        if (m0.rightBarType === 'light-light' || m0.rightBarType === 'light-heavy') {
          let bl = rightBarline();
          const existed = !!bl;
          if (!bl) {
            bl = doc.createElement('barline');
            bl.setAttribute('location', 'right');
          }
          styleFirst(bl, m0.rightBarType);
          if (m0.rightRepeat) {
            const r = el('repeat', undefined, bl);
            r.setAttribute('direction', 'backward');
            if (m0.repeatTimes) {
              r.setAttribute('times', m0.repeatTimes);
              const d = doc.createElement('direction');
              el('words', `Play ${m0.repeatTimes} times`, el('direction-type', undefined, d));
              measureEl.insertBefore(d, existed ? bl : null);
            }
          }
          if (!existed) measureEl.appendChild(bl);
        }
        if (mId === 0 && attributesEl && part.trans !== 0) {
          const tr = el('transpose', undefined, attributesEl);
          el('chromatic', String(part.trans), tr);
        }
        if (mId === count - 1 && !rightBarline()) {
          const bl = el('barline', undefined, measureEl);
          bl.setAttribute('location', 'right');
          el('bar-style', part.barLineStyle, bl);
          if (part.endRepeat) {
            const r = el('repeat', undefined, bl);
            r.setAttribute('direction', 'backward');
            if (m0.repeatTimes) r.setAttribute('times', m0.repeatTimes);
          }
        }
      }
    });
    return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(doc)}`;
  }

  attributes(doc: Document, clef: Clef | null, key: Key | null, time: TimeSig | null, staves: number, staffId: number) {
    const a = doc.createElement('attributes');
    const add = (name: string, text?: string, parent: Element = a) => {
      const e = doc.createElement(name);
      if (text !== undefined) e.textContent = text;
      parent.appendChild(e);
      return e;
    };
    add('divisions', String(DIV));
    if (key) a.appendChild(this.keyEl(doc, key));
    if (time) a.appendChild(this.timeEl(doc, time));
    if (staves > 1) add('staves', String(staves));
    if (clef) {
      const c = this.clefEl(doc, clef, staffId);
      if (staves <= 1) c.removeAttribute('number');
      a.appendChild(c);
    }
    return a;
  }
  clefEl(doc: Document, clef: Clef, staffId: number) {
    const c = doc.createElement('clef');
    c.setAttribute('number', String(staffId));
    const s = doc.createElement('sign');
    s.textContent = clef.sign();
    const l = doc.createElement('line');
    l.textContent = clef.line();
    c.append(s, l);
    if (clef.octaveShift) {
      const o = doc.createElement('clef-octave-change');
      o.textContent = String(clef.octaveShift);
      c.appendChild(o);
    }
    return c;
  }
  keyEl(doc: Document, key: Key) {
    const k = doc.createElement('key');
    const f = doc.createElement('fifths');
    f.textContent = String(key.fifths());
    const m = doc.createElement('mode');
    m.textContent = 'major';
    k.append(f, m);
    return k;
  }
  timeEl(doc: Document, t: TimeSig) {
    const e = doc.createElement('time');
    const b = doc.createElement('beats');
    b.textContent = String(t.beats);
    const bt = doc.createElement('beat-type');
    bt.textContent = String(t.beatType);
    e.append(b, bt);
    if (t.symbol) e.setAttribute('symbol', t.symbol);
    return e;
  }
  /** key and time go before <staves>/<clef> (MusicXML order) */
  appendKey(doc: Document, a: Element, key: Key) {
    if (a.getElementsByTagName('key').length) return;
    const before = a.getElementsByTagName('time')[0] ?? a.getElementsByTagName('staves')[0] ?? a.getElementsByTagName('clef')[0] ?? null;
    a.insertBefore(this.keyEl(doc, key), before);
  }
  appendTime(doc: Document, a: Element, t: TimeSig) {
    if (a.getElementsByTagName('time').length) return;
    const before = a.getElementsByTagName('staves')[0] ?? a.getElementsByTagName('clef')[0] ?? null;
    a.insertBefore(this.timeEl(doc, t), before);
  }

  noteEl(doc: Document, note: Note, staffId: number, voiceId: number, staff: Staff, noteKeys: number[], fullRest: number): Element {
    const clef = staff.currentClef;
    const key = staff.currentKey;
    let tieStop = false;
    let slurStart = false;
    let slurStop = false;
    let prevSlurIsGrace = false;
    if (note.slur()) {
      if (!staff.slurStarted) {
        staff.slurStarted = note;
        slurStart = true;
      }
    } else if (!note.grace() && staff.slurStarted) {
      prevSlurIsGrace = staff.slurStarted.grace();
      staff.slurStarted = null;
      slurStop = true;
    }
    const n = doc.createElement('note');
    const add = (name: string, text?: string, parent: Element = n) => {
      const e = doc.createElement(name);
      if (text !== undefined) e.textContent = text;
      parent.appendChild(e);
      return e;
    };
    if (note.rest) add('rest');
    else {
      if (note.grace()) add('grace');
      const step = note.step(clef);
      const octave = note.octave(clef);
      const keyAlter = key.alterFor(step);
      const noteAlter = alterFromNoteKeys(step, noteKeys);
      if (note.chord && !note.firstInChord) add('chord');
      const pitch = add('pitch');
      add('step', step, pitch);
      if (note.accidental) {
        add('alter', String(note.alt), pitch);
        noteKeys[SHARPS.indexOf(step)] = note.alt === 0 ? NATURAL : note.alt;
      } else if (noteAlter === NATURAL || (noteAlter >= -2 && noteAlter <= 2 && noteAlter !== 0)) {
        if (noteAlter !== NATURAL) add('alter', String(noteAlter), pitch);
      } else if (keyAlter !== 0) add('alter', String(keyAlter), pitch);
      add('octave', String(octave), pitch);
    }
    if (!note.grace()) add('duration', String(fullRest !== -1 ? fullRest : note.duration()));
    if (!note.rest) {
      const step = 'CDEFGABC'.indexOf(note.step(clef));
      if (staff.tieList.has(step)) {
        add('tie').setAttribute('type', 'stop');
        staff.tieList.delete(step);
        tieStop = true;
      }
      if (note.startTie) {
        add('tie').setAttribute('type', 'start');
        staff.tieList.add(step);
      }
    }
    add('voice', String(voiceId));
    if (fullRest === -1 || !note.rest) {
      const t = note.type();
      if (t) add('type', t);
    }
    for (let i = 0; i < note.dots(); i++) add('dot');
    if (note.accidental) add('accidental', { [-2]: 'flat-flat', [-1]: 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' }[note.alt] ?? 'natural');
    if (note.triplet()) {
      const tm = add('time-modification');
      add('actual-notes', '3', tm);
      add('normal-notes', '2', tm);
    }
    if (note.stem) add('stem', note.stem);
    if (note.notehead) {
      const h = add('notehead', note.notehead);
      if (note.notehead === 'diamond') h.setAttribute('filled', 'no');
    }
    add('staff', String(staffId));
    if (note.isBeamed() && note.firstInChord) {
      const run = staff.currentBeamCount;
      const flags = note.stemFlags();
      const end = note.isBeamEnd();
      for (let f = 1; f <= Math.max(run, flags); f++) {
        let seg: string;
        if (end) seg = f > run ? 'backward hook' : 'end';
        else if (f > flags) seg = 'end';
        else if (f > run) seg = 'begin';
        else seg = 'continue';
        add('beam', seg).setAttribute('number', String(f));
      }
      staff.currentBeamCount = end ? 0 : flags;
    }
    let notations: Element | null = null;
    const nots = () => (notations ??= add('notations'));
    if (note.startTie || tieStop) {
      if (tieStop) add('tied', undefined, nots()).setAttribute('type', 'stop');
      if (note.startTie) add('tied', undefined, nots()).setAttribute('type', 'start');
    }
    if (note.tripletStart()) add('tuplet', undefined, nots()).setAttribute('type', 'start');
    if (note.tripletEnd()) add('tuplet', undefined, nots()).setAttribute('type', 'stop');
    if (slurStart || slurStop) {
      if (slurStart) {
        const s = add('slur', undefined, nots());
        s.setAttribute('type', 'start');
        s.setAttribute('number', '1');
      }
      if (slurStop) {
        const s = add('slur', undefined, nots());
        s.setAttribute('type', 'stop');
        s.setAttribute('number', '1');
      }
    }
    if (note.firstInChord && (note.isAccent() || note.isStaccato() || note.isTenuto())) {
      const art = add('articulations', undefined, nots());
      if (note.isAccent()) add('accent', undefined, art);
      if (note.isStaccato()) add('staccato', undefined, art);
      if (note.isTenuto()) add('tenuto', undefined, art);
    }
    if ((note.firstInChord && voiceId % 4 === 1 && !note.rest && !note.isLyricNever() && !note.grace()) || note.isLyricAlways()) {
      const skip = (tieStop || (note.slur() && !slurStart) || (slurStop && !prevSlurIsGrace)) && !note.isLyricAlways();
      if (!skip) {
        staff.lyricsLine.forEach((lyrics, i) => {
          const l = lyrics.next();
          if (!l) return;
          const ly = add('lyric');
          if (staff.lyricsLine.length > 1) ly.setAttribute('number', String(i + 1));
          add('syllabic', l.syllabic, ly);
          add('text', l.text, ly);
          if (l.endLine) add('end-line', undefined, ly);
          else if (l.endParagraph) add('end-paragraph', undefined, ly);
        });
      }
    }
    return n;
  }
}

/** Convert NWCTXT text to a MusicXML string. Throws NwcConversionError('old') for pre-2.75 text. */
export function nwctxtToMusicXml(text: string): string {
  const c = new Converter();
  c.convert(text);
  if (!c.parts.length) throw new NwcConversionError('empty');
  return c.toMusicXml();
}
