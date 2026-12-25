import { HEATING_WEATHER, CALENDAR, BRING_LISTS, TASKS_FOR, WEATHER_WARNINGS, WORKPLACES, COMMUTES } from './household';
import { FLOORPLAN, LAMPS, LOG_USERS, Lamp, PEOPLE, PHONES, ROOMS } from './home';
import { SPOTIFY, VACUUM } from './devices';
import { CostSettings, DEFAULT_COSTS, ENERGY, PAST_BILLS, PastBill } from './energy';

/** Schluessel in den Systemdaten von HA, gelesen wird erst nach der Anmeldung. */
export const PRIVATE_KEY = 'wohnung_privat';

/**
 * Werte, die nichts in einer Datei ohne Anmeldung zu suchen haben: /local liefert das Bundle an jeden im Netz aus.
 * Quelle ist tools/ha/private-config.json, deploy.sh schreibt sie nach HA.
 */
export interface PrivateConfig {
  floorplan: { portrait: string; landscape: string };
  people: typeof PEOPLE;
  phones: typeof PHONES;
  bedroomLights: string[];
  bedroomLamps: Lamp[];
  calendar: { entity: string; label: string };
  bringLists: typeof BRING_LISTS;
  weatherWarnings: string[];
  location: { latitude: number; longitude: number };
  vacuum: { cloudMessage: string; mapObject: string };
  cars: typeof ENERGY.cars;
  wallbox?: typeof ENERGY.wallbox;
  costs: CostSettings;
  pastBills?: PastBill[];
  logUsers?: Record<string, string>;
  tasksFor?: string[];
  spotify?: Record<string, string>;
  workplaces?: typeof WORKPLACES;
  commutes?: typeof COMMUTES;
}

/** Fuellt die Konfiguration, bevor die erste Ansicht entsteht (HassService.ready). */
export function applyPrivateConfig(p: PrivateConfig) {
  Object.assign(FLOORPLAN, p.floorplan);
  PEOPLE.push(...p.people);
  PHONES.push(...p.phones);
  ROOMS.find((r) => r.id === 'schlafzimmer')?.members.push(...p.bedroomLights);
  LAMPS.push(...p.bedroomLamps);
  Object.assign(CALENDAR, p.calendar);
  BRING_LISTS.push(...p.bringLists);
  WEATHER_WARNINGS.push(...p.weatherWarnings);
  Object.assign(HEATING_WEATHER, p.location);
  Object.assign(VACUUM, p.vacuum);
  ENERGY.cars.push(...p.cars);
  Object.assign(ENERGY.wallbox, p.wallbox);
  Object.assign(DEFAULT_COSTS, p.costs);
  PAST_BILLS.push(...(p.pastBills ?? []));
  Object.assign(LOG_USERS, p.logUsers);
  Object.assign(SPOTIFY, p.spotify);
  COMMUTES.push(...(p.commutes ?? []));
  WORKPLACES.push(...(p.workplaces ?? []));
  TASKS_FOR.push(...(p.tasksFor ?? []));
}
