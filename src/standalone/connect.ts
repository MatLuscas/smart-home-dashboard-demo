import {
  Auth, createConnection, createLongLivedTokenAuth, getAuth, subscribeEntities, AuthData, HassEntities, Connection,
  ERR_INVALID_AUTH,
} from 'home-assistant-js-websocket';
import { HassHost as Host } from '../app/core/backend/hass-backend';
import { Hass } from '../app/core/hass.types';
const TOKENS_KEY = 'wd_auth';
const DEV_TOKEN_KEY = 'wd_token';

/** Wartezeit nach dem n-ten Fehlversuch in Folge: 2, 4, 8, 16, dann immer 30 Sekunden */
export const retryDelay = (failures: number) => Math.min(30_000, 2_000 * 2 ** (failures - 1));

/**
 * Eigenstaendige Seite (index.html ohne HA-Oberflaeche): einmal ueber die normale HA-Anmeldung einloggen,
 * danach bleiben die Zugangsdaten (Refresh-Token) im localStorage dieses Browsers.
 *
 * Skripte auf derselben Adresse koennten sie dort lesen. Die HA-Oberflaeche legt ihre Anmeldung genauso ab, und die Seite
 * muss nach einem Neustart ohne Anmeldung weiterlaufen. Deshalb bleibt es dabei; Text aus HA kommt nie als HTML in die Seite.
 */
export function connectWithLogin(element: Host) {
  return keepConnected(element, login, () => localStorage.removeItem(TOKENS_KEY));
}

/**
 * Nur fuer `npm start`: verbindet die lokale Entwicklungsseite ueber den Dev-Proxy (proxy.conf.json) mit Home Assistant.
 * Der Long-Lived-Token wird einmalig abgefragt und nur im localStorage dieses Browsers gespeichert. Er gilt jahrelang:
 * nach der Entwicklung im HA-Profil widerrufen. Lehnt HA ihn ab, wird er geloescht und neu abgefragt.
 */
export function connectDevHass(element: Host) {
  let question = 'Home Assistant Long-Lived Access Token (Profil → Sicherheit):';
  const auth = async () => {
    let token = localStorage.getItem(DEV_TOKEN_KEY);
    if (!token) {
      token = prompt(question)?.trim() ?? '';
      if (!token) return null;
      localStorage.setItem(DEV_TOKEN_KEY, token);
    }
    return createLongLivedTokenAuth(location.origin, token);
  };
  return keepConnected(element, auth, () => {
    localStorage.removeItem(DEV_TOKEN_KEY);
    question = `Home Assistant hat den Token abgelehnt. Neuer ${question}`;
  });
}

/**
 * Haelt die Verbindung, solange die Seite offen ist, immer nur ein Versuch zur Zeit. Reisst sie ab, verbindet die Bibliothek
 * selbst neu; hier geht es um den ersten Aufbau und um abgelehnte Zugangsdaten. `getLogin` liefert null, wenn niemand
 * sich anmelden will.
 */
async function keepConnected(element: Host, getLogin: () => Promise<Auth | null>, forget: () => void) {
  for (let failures = 0; ;) {
    try {
      const auth = await getLogin();
      if (!auth) return;
      const { rejected } = await connect(element, auth);
      failures = 0;
      // Erst wieder weiter, wenn HA die Zugangsdaten im laufenden Betrieb ablehnt
      await rejected;
      throw ERR_INVALID_AUTH;
    } catch (e) {
      element.offline = true;
      // Widerrufen oder abgelaufen: vergessen, der naechste Versuch fuehrt sofort zur Anmeldung
      if (e === ERR_INVALID_AUTH) {
        console.warn('Home Assistant hat die Zugangsdaten abgelehnt');
        forget();
        continue;
      }
      const wait = retryDelay(++failures);
      console.warn(`Home Assistant nicht erreichbar, neuer Versuch in ${wait / 1000} s`, e);
      await pause(wait);
    }
  }
}

/** Wartet, aber nicht laenger als bis das Netz wieder da ist oder jemand die Seite wieder ansieht */
function pause(ms: number) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('online', done);
      document.removeEventListener('visibilitychange', visible);
      resolve();
    };
    const visible = () => { if (document.visibilityState === 'visible') done(); };
    const timer = setTimeout(done, ms);
    window.addEventListener('online', done);
    document.addEventListener('visibilitychange', visible);
  });
}

async function login() {
  try {
    return await getAuth({
      hassUrl: location.origin,
      loadTokens: async () => {
        try { return JSON.parse(localStorage.getItem(TOKENS_KEY) ?? 'null'); } catch { return null; }
      },
      saveTokens: (data: AuthData | null) => {
        try {
          if (data) localStorage.setItem(TOKENS_KEY, JSON.stringify(data));
          else localStorage.removeItem(TOKENS_KEY);
        } catch { /* privat */ }
      },
    });
  } finally {
    // Code und State aus der Rueckleitung nicht in der Adresszeile (und in Lesezeichen) stehen lassen. Auch nach einem Fehler:
    // der Code gilt nur einmal, sonst scheitert jeder weitere Versuch daran
    if (location.search.includes('auth_callback')) history.replaceState(null, '', location.pathname);
  }
}

/** Verbindet und liefert ein Versprechen, das sich erfuellt, wenn HA die Zugangsdaten spaeter ablehnt */
async function connect(element: Host, auth: Auth): Promise<{ rejected: Promise<void> }> {
  const conn: Connection = await createConnection({ auth });
  element.offline = false;
  conn.addEventListener('disconnected', () => (element.offline = true));
  conn.addEventListener('ready', () => (element.offline = false));
  const rejected = new Promise<void>((resolve) => conn.addEventListener('reconnect-error', () => { conn.close(); resolve(); }));
  const make = (states: HassEntities): Hass => ({
    states: states as Hass['states'],
    user: { name: '' },
    connection: conn as unknown as Hass['connection'],
    callService: (domain, service, data, target) =>
      conn.sendMessagePromise({ type: 'call_service', domain, service, service_data: data ?? {}, target }),
    callApi: async (method, path, data) => {
      if (auth.expired) await auth.refreshAccessToken();
      const res = await fetch(`${location.origin}/api/${path}`, {
        method, headers: { Authorization: `Bearer ${auth.accessToken}`, 'Content-Type': 'application/json' },
        body: data ? JSON.stringify(data) : undefined,
      });
      return res.json();
    },
  });
  subscribeEntities(conn, (states) => (element.hass = make(states)));
  return { rejected };
}
