import { describe, expect, it } from 'vitest';
import { ping } from '../weight-and-balance.js';

describe('ping', () => {
  it('answers pong', () => {
    expect(ping()).toBe('pong');
  });
});
