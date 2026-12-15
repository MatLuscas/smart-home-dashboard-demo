import { describe, expect, it } from 'vitest';
import { appName, padKey } from './tv-remote.calc';

describe('padKey', () => {
  it('Tippen in die Mitte ist OK', () => expect(padKey(0, 0, 10, -5, 100)).toBe('DPAD_CENTER'));
  it('Tippen am Rand nach der Stelle', () => {
    expect(padKey(0, 0, 0, -80, 100)).toBe('DPAD_UP');
    expect(padKey(2, 1, 70, 10, 100)).toBe('DPAD_RIGHT');
    expect(padKey(0, 0, -60, 20, 100)).toBe('DPAD_LEFT');
    expect(padKey(0, 0, 5, 90, 100)).toBe('DPAD_DOWN');
  });
  it('Wischen nach der Richtung, egal wo es anfaengt', () => {
    expect(padKey(-60, 10, 0, 0, 100)).toBe('DPAD_LEFT');
    expect(padKey(5, 50, 0, -80, 100)).toBe('DPAD_DOWN');
  });
});

describe('appName', () => {
  const names = { 'io.example.launcher': 'Startseite' };
  it('bekanntes Paket mit Namen', () => expect(appName('io.example.launcher', names)).toBe('Startseite'));
  it('unbekanntes Paket bleibt weg', () => expect(appName('com.example.app', names)).toBe(''));
  it('ein Name ohne Punkt bleibt', () => expect(appName('Netflix', names)).toBe('Netflix'));
  it('nichts gemeldet', () => expect(appName(undefined, names)).toBe(''));
});
