import { describe, expect, it } from 'vitest';
import { controlOf } from './stray-click';

const el = (hit: boolean) => ({ matches: () => hit }) as unknown as Element;

describe('Knopf unter dem Finger', () => {
  it('nimmt den innersten Knopf und kommt mit Shadow-Roots zurecht', () => {
    const inner = el(true);
    expect(controlOf([el(false), {} as EventTarget, inner, el(true)])).toBe(inner);
  });
  it('kennt auch gar keinen Knopf', () => {
    expect(controlOf([el(false), {} as EventTarget])).toBeNull();
  });
});
