/** Grundriss-Dateien (Generator: tools/floorplan/make_demo_plan.py). Die Adressen kommen aus der privaten Konfiguration. */
export const FLOORPLAN = {
  portrait: '',
  landscape: '',
  /** viewBox-Versatz der Hochkant-Datei, muss zu make_demo_plan.py (VX) passen */
  offsetX: -4,
  width: 808,
  height: 1120,
  /** floorplan_balkon.svg: Zeichenflaeche nach oben erweitert (VY), y < 0 ist der Balkon */
  balcony: { offsetY: -52, height: 1172 },
};

/** Einstellung "Balkon im Grundriss" (Einstellungen > Automationen > Aussehen), gilt auch fuers Widget */
export const BALCONY_SHOWN = 'input_boolean.grundriss_balkon';

/** Balkon vor Ess- und Wohnzimmer: nicht in Robis Karte, aber das Licht der Lichterkette endet an seinem Rand */
export const BALCONY: [number, number][] = [[40, -40], [500, -40], [500, 20], [40, 20]];

/** Lichterkette an der Balkonbruestung: geht mit der Sonne an, nach Gute Nacht aus und frueh wieder an (Automation balkon_lichterkette), deshalb nicht bei Alles aus */
export const BALCONY_LIGHTS = 'switch.lichterkette_balkon';

/** Einstellung "Weihnachtsdeko": Deko auf dem Grundriss und auf der Seite (Lichterkette, Schnee, Muetze) */
export const XMAS = 'input_boolean.weihnachtsdeko';

/** Advent bis Heilige Drei Koenige: so viele Kerzen brennen am Adventskranz auf dem Grundriss, sonst keine */
export function adventCandles(now: Date): number | null {
  const y = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
  const xmas = new Date(y, 11, 25);
  // 4. Advent ist der letzte Sonntag vor dem 25.12.
  const fourth = new Date(y, 11, 25 - (xmas.getDay() || 7));
  const first = new Date(fourth.getFullYear(), fourth.getMonth(), fourth.getDate() - 21);
  const end = new Date(y + 1, 0, 7);
  if (now < first || now >= end) return null;
  return Math.min(4, Math.floor((now.getTime() - first.getTime()) / (7 * 86_400_000)) + 1);
}

export interface Room {
  id: string;
  name: string;
  icon: string;
  /** Raum-Schalter (Template-Licht in HA), schaltet alle members gemeinsam */
  toggle: string;
  members: string[];
  /** Weitere Geraete im Raum: in Raum-Ansicht, "Alles aus" und Lichter-Zaehler, aber nicht im Raumlicht (toggle) */
  extras?: string[];
  /** Schalter, ob der Bewegungsmelder das Licht ausschalten darf (aus: Dauerlicht, Automation kuche_automatisch_aus) */
  autoOff?: string;
  /** Ende des Dauerlichts (input_datetime), gesetzt vom Skript STEADY_SCRIPT; vor 2001 heisst bis Gute Nacht */
  steadyUntil?: string;
}

/** Dauerlicht mit Ablauf: Skript in HA, bekommt die Stunden (0: bis Gute Nacht) */
export const STEADY_SCRIPT = 'dauerlicht';

export const ROOMS: Room[] = [
  { id: 'wohnzimmer', name: 'Wohnzimmer', icon: 'sofa', toggle: 'light.wohnzimmer_licht', members: ['light.stehlampe', 'light.schnapsregal'] },
  { id: 'esszimmer', name: 'Esszimmer', icon: 'fork', toggle: 'light.esszimmer_licht',
    members: ['light.tisch', 'light.glasschrank', 'light.regal', 'light.esszimmer_schrank'] },
  { id: 'kuche', name: 'Küche', icon: 'pot', toggle: 'light.kuche_licht', members: ['switch.kuchenlampe'],
    autoOff: 'input_boolean.kuche_automatisch_aus', steadyUntil: 'input_datetime.kuche_dauerlicht_bis' },
  { id: 'flur', name: 'Flur', icon: 'hall', toggle: 'light.flur_licht', members: ['light.router', 'switch.lichterkette'] },
  // Deckenlicht bewusst nicht im Raumlicht: "Licht an" (Siri, Raum-Kachel) soll nur die Betten einschalten
  { id: 'schlafzimmer', name: 'Schlafzimmer', icon: 'bed', toggle: 'light.schlafzimmer_licht', members: [],
    extras: ['switch.deckenlicht_schlafzimmer'] },
  { id: 'buro', name: 'Büro', icon: 'desk', toggle: 'light.buro_licht', members: ['switch.stehlampe_buro'] },
];

/** Lampen auf dem Grundriss, Koordinaten im Hochkant-Grundriss (wie make_demo_plan.py). Steht eine in keinem Raum von ROOMS,
 * sagt `room`, wo sie fuer den Strom hingehoert; jede Lampe hier zaehlt dort mit (lamps() in energy.ts). */
export interface Lamp { entity: string; label: string; x: number; y: number; icon?: string; room?: string }

export const LAMPS: Lamp[] = [
  { entity: 'switch.stehlampe_buro', label: 'Stehlampe Büro', x: 300, y: 985, icon: 'floorLamp' },
  { entity: 'light.esszimmer_schrank', label: 'Sideboard', x: 516, y: 380 },
  { entity: 'light.glasschrank', label: 'Vitrine', x: 375, y: 494 },
  { entity: 'light.tisch', label: 'Tisch', x: 410, y: 180 },
  { entity: 'light.regal', label: 'Glasregal', x: 28, y: 75 },
  { entity: 'light.stehlampe', label: 'Stehlampe', x: 296, y: 170, icon: 'floorLamp' },
  { entity: 'light.schnapsregal', label: 'Barwagen', x: 60, y: 470 },
  { entity: 'light.router', label: 'Flurlampe', x: 29, y: 548 },
  { entity: 'switch.lichterkette', label: 'Lichterkette', x: 368, y: 975, icon: 'stringLights' },
  { entity: BALCONY_LIGHTS, label: 'Lichterkette Balkon', x: 270, y: -20, icon: 'stringLights', room: 'Balkon' },
  { entity: 'light.kuche_licht', label: 'Küche', x: 650, y: 110, icon: 'ceiling' },
  { entity: 'switch.deckenlicht_schlafzimmer', label: 'Deckenlicht Schlafzimmer', x: 650, y: 960, icon: 'ceiling' },
];

/** Sensoren, die nur bei Ausloesung auf der Karte erscheinen. */
export const MAP_SENSORS = [
  { entity: 'binary_sensor.presence_45', label: 'Bewegung Flur', x: 400, y: 600, kind: 'motion' as const },
  { entity: 'binary_sensor.presence_46', label: 'Bewegung Küche', x: 610, y: 290, kind: 'motion' as const },
  { entity: 'binary_sensor.balkon_tur', label: 'Balkontür', x: 335, y: 30, kind: 'open' as const },
  { entity: 'binary_sensor.schlafzimmer_fenster', label: 'Schlafzimmerfenster', x: 783, y: 900, kind: 'open' as const, icon: 'window' },
  { entity: 'binary_sensor.kuche_fenster', label: 'Küchenfenster', x: 680, y: 32, kind: 'open' as const, icon: 'window' },
  { entity: 'binary_sensor.buro_fenster', label: 'Bürofenster', x: 170, y: 1088, kind: 'open' as const, icon: 'window' },
  { entity: 'binary_sensor.wohnungstur', label: 'Wohnungstür', x: 370, y: 1088, kind: 'open' as const },
];

/** Fenster, Balkon- und Wohnungstuer: erscheinen oben als Warnung, wenn offen. Raumtueren bewusst nicht. */

export const OUTER_CONTACTS = [
  { entity: 'binary_sensor.balkon_tur', label: 'Balkontür offen' },
  { entity: 'binary_sensor.schlafzimmer_fenster', label: 'Schlafzimmerfenster offen' },
  { entity: 'binary_sensor.kuche_fenster', label: 'Küchenfenster offen' },
  { entity: 'binary_sensor.buro_fenster', label: 'Bürofenster offen' },
  { entity: 'binary_sensor.wohnungstur', label: 'Wohnungstür offen' },
];

/** Tuer- und Fensterkontakte, deren Ausfall auffallen soll: ohne Signal gelten sie sonst stillschweigend als zu. Steht im Verlauf und bei den Batterien, nicht mehr oben. */
export const WATCHED_CONTACTS = [
  { entity: 'binary_sensor.balkon_tur', name: 'Balkontür' },
  { entity: 'binary_sensor.schlafzimmer_fenster', name: 'Schlafzimmerfenster' },
  { entity: 'binary_sensor.buro_fenster', name: 'Bürofenster' },
  { entity: 'binary_sensor.kuche_fenster', name: 'Küchenfenster' },
  { entity: 'binary_sensor.wohnungstur', name: 'Wohnungstür' },
];

/** Welcher Melder das Licht eines Raums schaltet. Die Regel laeuft ausserhalb von HA (Phoscon), das Logbuch nennt sie deshalb nicht. off: Sekunden nach der letzten Bewegung, bis sie ausschaltet. */
export const MOTION_ROOMS = [
  { sensor: 'binary_sensor.presence_45', room: 'flur', name: 'Flur', off: 120 },
  { sensor: 'binary_sensor.presence_46', room: 'kuche', name: 'Küche', off: 60 },
];

/** Konten ohne Person in HA, damit der Verlauf sie benennen kann: Benutzer-ID und Name (private Konfiguration). */
export const LOG_USERS: Record<string, string> = {};

/** Haustuer: Nuki Smart Lock Go (Matter). Oeffnen braucht ein zweites Tippen. */
export const LOCK = { entity: 'lock.haustuer', name: 'Haustür', x: 432, y: 1062 };

/** Zeitplan in der Nuki-App selbst; HA erfaehrt nur den neuen Zustand. Tage wie Date.getDay(), 0 ist Sonntag. */
export const LOCK_SCHEDULE = [
  { state: 'locked', time: '22:30', days: [0, 1, 2, 3, 4, 5, 6] },
  { state: 'unlocked', time: '06:20', days: [1, 2, 3, 4, 5] },
  { state: 'unlocked', time: '09:00', days: [0, 6] },
];

export const COVER = { entity: 'cover.schlafzimmer_rolladen', label: 'Rollladen Schlafzimmer', x: 783, y: 800 };

/** Szenen-Kacheln. "Gute Nacht" (alles aus + Rollladen) bleibt fuer Siri/Apple Home, im Dashboard reicht "Alles aus". */
export const SCENES = [
  { entity: 'scene.fernsehen', name: 'Fernsehen', icon: 'tv' },
];

/** Namen im Verlauf, wo der aus HA nichts sagt: die Pause gehoert zur Szene Fernsehen, der Grund steht dahinter */
export const SCENE_NAMES: Record<string, string> = { 'scene.fernsehen_pause': 'Fernsehen', 'scene.fernsehen_hell': 'Fernsehen hell' };

export const VACATION = 'input_boolean.urlaubsmodus';
export const GUEST = 'input_boolean.besuch_da';
/** Nach dem letzten Schliessen der Wohnungstuer hat sich drinnen jemand bewegt: es ist jemand da, auch ohne Handy */
export const MOVED_INSIDE = 'binary_sensor.bewegung_nach_wohnungstur';
/** Lampen, deren Weiss dem Tageslicht folgt (Automation licht_adaptiv), durch Kommas getrennt */
export const LIGHT_ADAPTIVE = 'input_text.licht_adaptiv';
/** Lampen, deren Adaptiv eine Szene gerade aussetzt, bis sie ausgehen (Automation licht_adaptiv_pause) */
export const LIGHT_ADAPTIVE_PAUSE = 'input_text.licht_adaptiv_pause';

/** Was vor "Alles aus" brannte, fuer alle Geraete (undo.calc.ts, pack) */
export const ALL_OFF_BEFORE = 'input_text.licht_vor_alles_aus';

/** Personen in HA: Anwesenheit aus WLAN (FRITZ!Box) und, wo die App installiert ist, GPS. */
export const PEOPLE: { entity: string; name: string }[] = [];

export const PHONES: { name: string; service: string }[] = [];

/** Je Person die Automationen (ihre id), deren Nachricht sie nicht bekommt: input_text.nachrichten_aus_<name> */
export const notifyOptOut = (name: string) => `input_text.nachrichten_aus_${name.toLowerCase()}`;
/** Je Person die Tags der Live-Aktivitaeten, die gerade auf ihrem iPhone stehen (Skript live_aktivitaet) */
export const liveActivities = (name: string) => `input_text.live_aktivitaten_${name.toLowerCase()}`;
/** Name und Symbol einer Live-Aktivitaet nach ihrem Tag; die Fenster heissen fenster_<object_id des Sensors> */
export const LIVE_ACTIVITIES: Record<string, { name: string; icon: string }> = {
  trockner: { name: 'Trockner', icon: 'dryer' },
  waschmaschine: { name: 'Waschmaschine', icon: 'washer' },
  fernseher: { name: 'Fernseher', icon: 'tv' },
};

/** Was zusaetzlich zu den Lampen zu einem Raum gehoert (Raum-ID wie in ROOMS). */
/** Wo die Batterie-Geraete auf dem Grundriss sitzen (Koordinaten im Hochkant-Grundriss wie bei LAMPS und MAP_SENSORS) und ihr Symbol im Ring.
 * Der Stromzaehler haengt im Treppenhaus vor der Wohnungstuer, der Klima-Sensor steht auf dem rechten Nachttisch. */
export const BATTERY_SPOTS: { battery: string; x: number; y: number; icon: string }[] = [
  { battery: 'sensor.balkon_tur_battery', x: 335, y: 30, icon: 'door' },
  { battery: 'sensor.buro_fenster_battery', x: 170, y: 1088, icon: 'window' },
  { battery: 'sensor.robi_battery_level', x: 250, y: 488, icon: 'robot' },
  { battery: 'sensor.stromzaehler_batteriestand', x: 29, y: 590, icon: 'bolt' },
  { battery: 'sensor.wohnungstur_battery', x: 370, y: 1088, icon: 'door' },
  { battery: 'sensor.haustuer_batterie', x: 432, y: 1040, icon: 'smartlock' },
  { battery: 'sensor.bewegung_flur_battery', x: 400, y: 600, icon: 'motion' },
  { battery: 'sensor.bewegung_kuche_battery', x: 610, y: 290, icon: 'motion' },
  { battery: 'sensor.kuche_fenster_battery', x: 680, y: 32, icon: 'window' },
  { battery: 'sensor.schlafzimmer_fenster_battery', x: 783, y: 900, icon: 'window' },
  { battery: 'sensor.schlafzimmer_klima_batterie', x: 500, y: 1050, icon: 'thermo' },
];

export const ROOM_DEVICES: Record<string, { speakers?: string[]; batteries?: string[]; printer?: boolean }> = {
  wohnzimmer: { speakers: ['media_player.wohnzimmer_homepod_wohnzimmer', 'media_player.av_soundbar_wohnzimmer'], batteries: ['sensor.robi_battery_level'] },
  esszimmer: { batteries: ['sensor.balkon_tur_battery'] },
  kuche: { speakers: ['media_player.kuche_homepod_kuche'], batteries: ['sensor.bewegung_kuche_battery', 'sensor.kuche_fenster_battery'] },
  flur: { batteries: ['sensor.haustuer_batterie', 'sensor.wohnungstur_battery', 'sensor.bewegung_flur_battery', 'sensor.stromzaehler_batteriestand'] },
  schlafzimmer: { speakers: ['media_player.schlafzimmer_homepod_schlafzimmer'], batteries: ['sensor.schlafzimmer_fenster_battery', 'sensor.schlafzimmer_klima_batterie'] },
  buro: { batteries: ['sensor.buro_fenster_battery'], printer: true },
};

/** Hinweise aus HA: stehen oben, wenn sie seit Stunden zutreffen (Schwellen in configuration.yaml). */
export const CLIMATE_HINTS = [
  { entity: 'binary_sensor.schlafzimmer_zu_feucht', label: 'Schlafzimmer feucht' },
  { entity: 'binary_sensor.kuche_zu_feucht', label: 'Küche feucht' },
  { entity: 'binary_sensor.wohnzimmer_zu_feucht', label: 'Wohnzimmer feucht' },
  { entity: 'binary_sensor.schlafzimmer_zu_kuhl', label: 'Schlafzimmer kühl' },
  { entity: 'binary_sensor.kuche_zu_kuhl', label: 'Küche kühl' },
  { entity: 'binary_sensor.wohnzimmer_zu_kuhl', label: 'Wohnzimmer kühl' },
];

/** Klimasensoren der Raeume (Raum-ID wie in ROOMS). */
export const ROOM_CLIMATE: Record<string, { temperature: string; humidity: string; windows: string[]; second?: { temperature: string; humidity: string } }> = {
  kuche: { temperature: 'sensor.kuche_temperatur', humidity: 'sensor.kuche_luftfeuchte', windows: ['binary_sensor.kuche_fenster'] },
  wohnzimmer: { temperature: 'sensor.wohnzimmer_temperatur', humidity: 'sensor.wohnzimmer_luftfeuchte', windows: ['binary_sensor.balkon_tur'] },
  schlafzimmer: { temperature: 'sensor.schlafzimmer_klima_temperatur', humidity: 'sensor.schlafzimmer_klima_luftfeuchtigkeit', windows: ['binary_sensor.schlafzimmer_fenster'],
    second: { temperature: 'sensor.schlafzimmer_homepod_temperatur', humidity: 'sensor.schlafzimmer_homepod_luftfeuchte' } },
};

/** Darunter erinnert die Kopfzeile an den Batteriewechsel. */
export const BATTERY_LOW = 20;
