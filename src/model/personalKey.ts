import type { TransposeSetting } from './types';
import { intervalBetweenKeys } from './pitch';
import { semitoneShift } from '../render/transposeXml';

/** A member's own key: the direction whose shift is closest to the leader's (so octaves stay put). */
export function personalTranspose(orig: number, leader: TransposeSetting | null, myKey: number | null): TransposeSetting | null {
  if (myKey === null) return leader;
  if (myKey === orig) return null;
  const leaderShift = semitoneShift(orig, leader);
  const up = intervalBetweenKeys(orig, myKey, 'up').semitones;
  const down = intervalBetweenKeys(orig, myKey, 'down').semitones;
  return { targetFifths: myKey, direction: Math.abs(up - leaderShift) <= Math.abs(down - leaderShift) ? 'up' : 'down' };
}
