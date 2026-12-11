/**
 * A new AudioContext. iOS/iPadOS Safari mutes Web Audio in silent mode unless the page declares
 * media playback (Safari 17+); while a mic is open it is 'play-and-record' instead, which is kept.
 */
export function newAudioContext(): AudioContext {
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session && session.type !== 'play-and-record') session.type = 'playback';
  return new AudioContext();
}
