import { describe, expect, it } from 'vitest';
import { personalTranspose } from './personalKey';

describe('personal key', () => {
  it('follows the leader when unset; picks the direction nearest the leader shift', () => {
    const leader = { targetFifths: -2, direction: 'down' as const }; // A♭ → B♭? orig A♭(-4) up to B♭
    expect(personalTranspose(-4, null, null)).toBeNull();
    expect(personalTranspose(-4, leader, null)).toBe(leader);
    expect(personalTranspose(-4, leader, -4)).toBeNull();
    // original G (1), leader none; member wants A (3): +2 up, not -10
    expect(personalTranspose(1, null, 3)).toEqual({ targetFifths: 3, direction: 'up' });
    // member wants F (-1): -2 down, not +10
    expect(personalTranspose(1, null, -1)).toEqual({ targetFifths: -1, direction: 'down' });
    // leader took G down to D (-5); member wants E: E is +2 from D, so down (-3) rather than up (+9)
    expect(personalTranspose(1, { targetFifths: 2, direction: 'down' }, 4)).toEqual({ targetFifths: 4, direction: 'down' });
  });
});
