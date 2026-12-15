export const WEATHER = 'weather.forecast_home';

export const CALENDAR = { entity: '', label: '', days: 30 };

/** Text der naechsten Abholung ("Bio morgen") */
export const WASTE_NEXT = 'sensor.nachste_mullabfuhr';

export const WASTE = [
  { entity: 'sensor.biotonne', name: 'Bio', kind: 'bio' },
  { entity: 'sensor.restmull', name: 'Rest', kind: 'rest' },
  { entity: 'sensor.gelber_sack', name: 'Gelb', kind: 'yellow' },
  { entity: 'sensor.papiertonne', name: 'Papier', kind: 'paper' },
];

export const WASTE_DAYS = [
  { entity: 'sensor.waste_collection_schedule_mull_bio', name: 'Bio' },
  { entity: 'sensor.waste_collection_schedule_mull_restmull', name: 'Rest' },
  { entity: 'sensor.waste_collection_schedule_mull_gelber_sack', name: 'Gelb' },
  { entity: 'sensor.waste_collection_schedule_mull_papier', name: 'Papier' },
];

/** Amtliche Warnungen des DWD fuer den Kreis: aktuell und Vorabinformation, Stufe 1 (Wetterwarnung) bis 4 (extrem). */
export const WEATHER_WARNINGS: string[] = [];

/** Ort fuer die Wetterdaten (auf rund 1 km gerundet) und Heizgrenze: darunter zaehlt ein Tag als Heiztag. */
export const HEATING_WEATHER = { latitude: 0, longitude: 0, heatingLimit: 15 };

/** Bring-Listen (HA-Integration), die erste ist die Standardliste. */
export const BRING_LISTS: { entity: string; name: string }[] = [];

/** Wiederkehrende Aufgaben: lokale To-do-Liste in HA, Faelligkeit als Datum, Rhythmus und zuletzt erledigt in der Beschreibung */
export const TASKS = { entity: 'todo.aufgaben', rhythms: [7, 14, 30, 90] };
/** Wer die Aufgaben schon sieht (Namen wie in PEOPLE); erst einmal zum Ausprobieren */
export const TASKS_FOR: string[] = [];

/** Arbeitsorte fuers Wetter-Fenster: Name der Person, Ort und Koordinaten (private Konfiguration). */
export const WORKPLACES: { name: string; place: string; address?: string; latitude: number; longitude: number }[] = [];

/** Fahrzeit zur Arbeit je Person: Name wie in PEOPLE und der Sensor mit der Fahrzeit in Minuten (HA-Integration Waze Travel Time, mit Verkehr). Private Konfiguration. */
/** Fahrzeit-Sensoren je Person: zur Arbeit, optional zurueck nach Hause */
export const COMMUTES: { name: string; entity: string; home?: string }[] = [];
