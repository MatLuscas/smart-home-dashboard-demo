/** Saugroboter "Robi" (Xiaomi Miot). Raum-IDs = room_id aus der Xiaomi-Karte. */
export const VACUUM = {
  entity: 'vacuum.robi_robot_cleaner',
  battery: 'sensor.robi_battery_level',
  /** Rohstatus (sweeping, paused, go charging, ...), reagiert schneller als der vacuum-Zustand */
  status: 'sensor.robi_status',
  /** Was Roboter und Station gerade tun (WashMop, BackWashMop, HotDry, ...) */
  robotStatus: 'sensor.robi_robot_status',
  error: 'sensor.robi_error',
  mode: 'select.robi_clean_mode',
  setMode: 'select.robi_set_clean_mode',
  stop: 'button.robi_stop_clean',
  script: 'robi_raeume',
  /** Zur Station wie die Taste am Geraet: Auftrag beenden, dann heim */
  dockScript: 'robi_zur_station',
  /** Vom Skript gespeicherte Raum-IDs der letzten Raumreinigung, z. B. "[7,8]" */
  job: 'input_text.robi_auftrag',
  /** Letzter Lauf, von einer HA-Automation beim Start gespeichert: Zeit|Modus|Raum-IDs */
  lastRun: 'input_text.robi_letzter_lauf',
  /** Kartendatei in der Xiaomi-Cloud (uid/did/0), enthaelt Position und Raumumrisse */
  mapObject: '',
  /** Robo-Kartenkoordinaten -> Grundriss (hochkant): x = ax*rx + bx*ry + cx, y = ay*rx + by*ry + cy. Position, Station,
   *  Fahrtverlauf und Sperrzonen liefert der Roboter mit vertauschten Achsen; eine Einheit sind hier 2 Punkte im Grundriss. */
  gridShift: 0,
  toPlan: { ax: 0, bx: 2, cx: 0, ay: 2, by: 0, cy: 0 },
  cleanArea: 'sensor.robi_clean_area',
  cleanTime: 'sensor.robi_clean_time',
  /** Gezeichneter Roboter an der Station (make_demo_plan.py), dort steht das Symbol, solange er angedockt ist */
  dock: { x: 250, y: 488 },
  /** Ab dieser Entfernung (Robo-Einheiten = 5 cm) von der Station gilt er nicht mehr als angedockt */
  dockRadius: 6,
  /** Aussenmasse der Wohnung im Grundriss (Sperrzonen werden darauf zugeschnitten) */
  flatBounds: { minX: 5, maxX: 795, minY: 20, maxY: 1100 },
  seek: 'button.robi_seek_robot',
  /** Letzte Cloud-Nachricht des Xiaomi-Kontos (z. B. "Robi: Nicht genügend Wasser ...") */
  cloudMessage: '',
  /** Station: MIoT-Aktionen (siid 17), Parameter true startet, false stoppt. Die Schalter collect_dust/wash_mop/dry_mop
   *  von Xiaomi Miot schreiben nur die Eigenschaften 17.3-17.5, die der Roboter nicht annimmt. */
  station: { siid: 17, collectDust: 42, dryMop: 41, washMop: 40 },
  /** Plaene als JSON (Format in vacuum-plans.calc.ts), ausgefuehrt von script.robi_plan_pruefen in HA */
  plans: ['input_text.robi_plan_1', 'input_text.robi_plan_2', 'input_text.robi_plan_3'],
  fanModes: [['Quiet', 'Leise'], ['Auto', 'Auto'], ['Strong', 'Stark'], ['Max', 'Max']],
  waterModes: [['Low', 'Wenig'], ['Mid', 'Mittel'], ['High', 'Viel']],
  modes: [
    { value: 'BothWork', label: 'Beides' },
    { value: 'OnlySweep', label: 'Nur saugen' },
    { value: 'OnlyMop', label: 'Nur wischen' },
  ],
  /** Raeume: id = room_id des Roboters, area = Umriss im Grundriss (hochkant, wie make_demo_plan.py) zum Antippen */
  rooms: [
    { id: 4, name: 'Wohnzimmer', label: 'Wohn- & Esszimmer', area: [[5, 20], [540, 20], [540, 520], [5, 520]] },
    { id: 7, name: 'Küche', label: 'Küche', area: [[540, 20], [795, 20], [795, 330], [540, 330]] },
    { id: 8, name: 'Flur', label: 'Flur', area: [[5, 520], [540, 520], [540, 640], [470, 640], [470, 1100], [330, 1100], [330, 640], [5, 640]] },
    { id: 5, name: 'Schlafzimmer', label: 'Schlafzimmer', area: [[470, 640], [795, 640], [795, 1100], [470, 1100]] },
    { id: 3, name: 'Büro', label: 'Büro', area: [[5, 640], [330, 640], [330, 1100], [5, 1100]] },
    { id: 6, name: 'Bad', label: 'Bad', area: [[540, 330], [795, 330], [795, 640], [540, 640]] },
  ] as { id: number; name: string; label: string; area: [number, number][] }[],
};

/** Trockner (Bauknecht ueber HomeWhiz). */
export const DRYER = {
  state: 'sensor.trockner_zustand',
  remaining: 'sensor.trockner_restzeit',
  end: 'sensor.trockner_endzeit_des_programms',
  program: 'sensor.trockner_programm',
  finished: 'binary_sensor.trockner_programmende',
  delayedStart: 'sensor.trockner_verzogerter_startzeitpunkt',
  phase: 'sensor.trockner_sub_zustand',
  duration: 'sensor.trockner_programmdauer',
  /** Von HA gemerkt (Automation trockner_waesche): Programm fertig, Tuer seitdem nicht offen gewesen */
  laundryInside: 'input_boolean.wasche_im_trockner',
  /** Warnungen am Geraet. Die Tuer bleibt nach dem Trocknen offen, sie zaehlt nur waehrend eines Programms. */
  warnings: [
    { entity: 'binary_sensor.trockner_tur_ist_offen', text: 'Tür offen', onlyActive: true },
    { entity: 'binary_sensor.trockner_wassertank_voll', text: 'Wassertank voll' },
    { entity: 'binary_sensor.trockner_filter_prufen', text: 'Filter prüfen' },
    { entity: 'binary_sensor.trockner_kondensatorfilter_prufen', text: 'Kondensatorfilter prüfen' },
    { entity: 'binary_sensor.trockner_trommel_leer', text: 'Trommel leer' },
  ],
};

/** Waschmaschine: erkannt an ihrer Steckdose im Keller (wohnung_waschmaschine). */
export const WASHER = {
  /** Leistung an der Steckdose (Tapo P110) */
  power: 'sensor.keller_waschmaschine_steckdose_derzeitiger_verbrauch',
  /** An vom Beginn bis zum Programmende, Attribut `seit` = Beginn */
  running: 'binary_sensor.waschmaschine_laeuft',
  /** Programmende: zuletzt Strom an der Steckdose */
  end: 'sensor.waschmaschine_programmende',
  /** Von HA gemerkt (Automation waschmaschine_waesche): fertig, noch nicht ausgeraeumt */
  laundryInside: 'input_boolean.wasche_in_der_waschmaschine',
};

export const SPEAKERS = [
  { entity: 'media_player.wohnzimmer_homepod_wohnzimmer', name: 'Wohnzimmer' },
  { entity: 'media_player.kuche_homepod_kuche', name: 'Küche' },
  { entity: 'media_player.schlafzimmer_homepod_schlafzimmer', name: 'Schlafzimmer' },
  { entity: 'media_player.av_soundbar_wohnzimmer', name: 'Soundbar' },
];

export const PRINTER = {
  status: 'sensor.buro_hp_drucker',
  toners: [
    { match: 'black_toner', name: 'Schwarz', ink: 'black' },
    { match: 'cyan_toner', name: 'Cyan', ink: 'cyan' },
    { match: 'magenta_toner', name: 'Magenta', ink: 'magenta' },
    { match: 'yellow_toner', name: 'Gelb', ink: 'yellow' },
  ],
};

/** Spotify je Person (Name wie in PEOPLE -> media_player). Ohne Eintrag sucht die Musik-Karte einen Player, dessen Name den der Person enthaelt. Quelle: private Konfiguration. */
export const SPOTIFY: Record<string, string> = {};

/** Herd und Backofen, nur am Strom erkannt (wohnung_strom, binary_sensor.py) */
export const COOKING = [
  { entity: 'binary_sensor.herd_an', name: 'Herd' },
  { entity: 'binary_sensor.backofen_an', name: 'Backofen' },
];
