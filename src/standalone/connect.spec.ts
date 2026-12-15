import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ERR_CANNOT_CONNECT, ERR_INVALID_AUTH, createConnection, getAuth } from 'home-assistant-js-websocket';
import { connectDevHass, connectWithLogin, retryDelay } from './connect';

vi.mock('home-assistant-js-websocket', async (original) => ({
  ...(await original<typeof import('home-assistant-js-websocket')>()),
  getAuth: vi.fn(), createConnection: vi.fn(), subscribeEntities: vi.fn(),
}));

type Host = Parameters<typeof connectWithLogin>[0];
const never = () => new Promise<never>(() => undefined);

/** Verbindung, deren Ereignisse der Test ausloest */
function connection() {
  const on: Record<string, () => void> = {};
  return { on, close: vi.fn(), addEventListener: (type: string, cb: () => void) => { on[type] = cb; } };
}

describe('Verbindung zu Home Assistant', () => {
  const store = new Map<string, string>();
  let win: EventTarget;
  const replaceState = vi.fn();
  const ask = vi.fn<(text: string) => string | null>();
  let host: Host;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    store.clear();
    // Je Test neu, sonst reagieren noch wartende Schleifen aus dem vorigen
    win = new EventTarget();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    vi.stubGlobal('location', { origin: 'https://ha.test', pathname: '/local/', search: '' });
    vi.stubGlobal('history', { replaceState });
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
    vi.stubGlobal('window', win);
    vi.stubGlobal('prompt', ask);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(getAuth).mockResolvedValue({} as never);
    host = {} as Host;
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it('wartet nach jedem Fehlversuch laenger, hoechstens 30 Sekunden', () => {
    expect([1, 2, 3, 4, 5, 20].map(retryDelay)).toEqual([2000, 4000, 8000, 16_000, 30_000, 30_000]);
  });

  it('behaelt die Anmeldung bei einem Netzwerkfehler und versucht es nacheinander wieder', async () => {
    store.set('wd_auth', '{}');
    vi.mocked(createConnection).mockRejectedValue(ERR_CANNOT_CONNECT);
    void connectWithLogin(host);
    await settle();
    expect(host.offline).toBe(true);
    await vi.advanceTimersByTimeAsync(1999);
    expect(createConnection).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(createConnection).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3999);
    expect(createConnection).toHaveBeenCalledTimes(2);
    expect(store.has('wd_auth')).toBe(true);
  });

  it('versucht es sofort, wenn das Netz wieder da ist', async () => {
    vi.mocked(createConnection).mockRejectedValueOnce(ERR_CANNOT_CONNECT).mockResolvedValue(connection() as never);
    void connectWithLogin(host);
    await settle();
    win.dispatchEvent(new Event('online'));
    await settle();
    expect(createConnection).toHaveBeenCalledTimes(2);
    expect(host.offline).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(createConnection).toHaveBeenCalledTimes(2);
  });

  it('vergisst abgelehnte Zugangsdaten und geht gleich zur Anmeldung', async () => {
    store.set('wd_auth', '{}');
    vi.mocked(getAuth).mockResolvedValueOnce({} as never).mockImplementation(never);
    vi.mocked(createConnection).mockRejectedValue(ERR_INVALID_AUTH);
    void connectWithLogin(host);
    await settle();
    expect(store.has('wd_auth')).toBe(false);
    expect(getAuth).toHaveBeenCalledTimes(2);
  });

  it('meldet neu an, wenn HA die Zugangsdaten im laufenden Betrieb ablehnt', async () => {
    store.set('wd_auth', '{}');
    const conn = connection();
    vi.mocked(createConnection).mockResolvedValue(conn as never);
    void connectWithLogin(host);
    await settle();
    expect(getAuth).toHaveBeenCalledTimes(1);
    vi.mocked(getAuth).mockImplementation(never);
    conn.on['reconnect-error']();
    await settle();
    expect(conn.close).toHaveBeenCalled();
    expect(host.offline).toBe(true);
    expect(store.has('wd_auth')).toBe(false);
    expect(getAuth).toHaveBeenCalledTimes(2);
  });

  it('nimmt den Code aus der Rueckleitung auch nach einem Fehler aus der Adresse', async () => {
    vi.stubGlobal('location', { origin: 'https://ha.test', pathname: '/local/', search: '?auth_callback=1&code=x' });
    vi.mocked(getAuth).mockRejectedValueOnce(ERR_INVALID_AUTH).mockImplementation(never);
    void connectWithLogin(host);
    await settle();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/local/');
  });

  it('fragt in der Entwicklung nach einem neuen Token, wenn der alte nicht mehr gilt', async () => {
    store.set('wd_token', 'alt');
    ask.mockReturnValue('neu');
    vi.mocked(createConnection).mockRejectedValueOnce(ERR_INVALID_AUTH).mockResolvedValue(connection() as never);
    void connectDevHass(host);
    await settle();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0]).toContain('abgelehnt');
    expect(store.get('wd_token')).toBe('neu');
    expect(host.offline).toBe(false);
  });

  it('hoert in der Entwicklung auf, wenn niemand einen Token eingibt', async () => {
    ask.mockReturnValue(null);
    await connectDevHass(host);
    expect(createConnection).not.toHaveBeenCalled();
  });
});
