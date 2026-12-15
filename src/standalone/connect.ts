import {
  Auth, createConnection, createLongLivedTokenAuth, getAuth, subscribeEntities, AuthData, HassEntities, Connection,
  ERR_INVALID_AUTH,
} from 'home-assistant-js-websocket';
import { HassHost as Host } from '../app/core/backend/hass-backend';
import { Hass } from '../app/core/hass.types';
const TOKENS_KEY = 'wd_auth';

/**
 * Eigenstaendige Seite (index.html ohne HA-Oberflaeche): einmal ueber die normale HA-Anmeldung einloggen,
 * danach bleiben die Zugangsdaten (Refresh-Token) im localStorage dieses Browsers.
 */
export async function connectWithLogin(element: Host) {
  for (;;) {
    try {
      await login(element);
      return;
    } catch (e) {
      // Token widerrufen: alte Zugangsdaten vergessen, der naechste Versuch fuehrt zur Anmeldung
      if (e === ERR_INVALID_AUTH) localStorage.removeItem(TOKENS_KEY);
      element.offline = true;
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

async function login(element: Host) {
  const auth = await getAuth({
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
  // Code und State aus der Rueckleitung nicht in der Adresszeile (und in Lesezeichen) stehen lassen
  if (location.search.includes('auth_callback')) history.replaceState(null, '', location.pathname);
  await connect(element, auth);
}

/**
 * Nur fuer `npm start`: verbindet die lokale Entwicklungsseite ueber den Dev-Proxy (proxy.conf.json) mit Home Assistant.
 * Der Long-Lived-Token wird einmalig abgefragt und nur im localStorage dieses Browsers gespeichert.
 */
export async function connectDevHass(element: Host) {
  let token = localStorage.getItem('wd_token');
  if (!token) {
    token = prompt('Home Assistant Long-Lived Access Token (Profil → Sicherheit):') ?? '';
    if (!token) return;
    localStorage.setItem('wd_token', token);
  }
  await connect(element, createLongLivedTokenAuth(location.origin, token));
}

async function connect(element: Host, auth: Auth) {
  const conn: Connection = await createConnection({ auth });
  element.offline = false;
  conn.addEventListener('disconnected', () => (element.offline = true));
  conn.addEventListener('ready', () => (element.offline = false));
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
}
