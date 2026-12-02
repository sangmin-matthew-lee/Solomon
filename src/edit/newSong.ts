// Blank score for a new song: SATB on four staves, or a melody with chord symbols.

export interface NewSongOptions {
  title: string;
  composer: string;
  voicing: 'satb' | 'melody';
  fifths: number;
  beats: number;
  beatType: number;
  measures: number;
  tempo: number;
}

const DIVISIONS = 4; // a 16th; parts are rescaled automatically when finer values are entered

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface PartDef {
  name: string;
  clef: string;
}

const PARTS: Record<NewSongOptions['voicing'], PartDef[]> = {
  satb: [
    { name: 'Soprano', clef: '<sign>G</sign><line>2</line>' },
    { name: 'Alto', clef: '<sign>G</sign><line>2</line>' },
    { name: 'Tenor', clef: '<sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change>' },
    { name: 'Bass', clef: '<sign>F</sign><line>4</line>' },
  ],
  melody: [{ name: 'Melody', clef: '<sign>G</sign><line>2</line>' }],
};

export function newSongXml(o: NewSongOptions): string {
  const len = Math.round((o.beats * 4 * DIVISIONS) / o.beatType);
  const parts = PARTS[o.voicing];
  const partList = parts.map((p, i) => `<score-part id="P${i + 1}"><part-name>${esc(p.name)}</part-name></score-part>`).join('');
  const body = parts
    .map((p, i) => {
      const measures = Array.from({ length: o.measures }, (_, m) => {
        const attrs =
          m === 0
            ? `<attributes><divisions>${DIVISIONS}</divisions><key><fifths>${o.fifths}</fifths><mode>major</mode></key><time><beats>${o.beats}</beats><beat-type>${o.beatType}</beat-type></time><clef>${p.clef}</clef></attributes>` +
              (i === 0 ? `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${o.tempo}</per-minute></metronome></direction-type><sound tempo="${o.tempo}"/></direction>` : '')
            : '';
        const bar = m === o.measures - 1 ? '<barline location="right"><bar-style>light-heavy</bar-style></barline>' : '';
        return `<measure number="${m + 1}">${attrs}<note><rest measure="yes"/><duration>${len}</duration><voice>1</voice><staff>1</staff></note>${bar}</measure>`;
      }).join('');
      return `<part id="P${i + 1}">${measures}</part>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><work><work-title>${esc(o.title)}</work-title></work><identification><creator type="composer">${esc(o.composer)}</creator><encoding><software>Solomon</software></encoding></identification><part-list>${partList}</part-list>${body}</score-partwise>`;
}
