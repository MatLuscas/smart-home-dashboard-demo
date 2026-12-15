export const INTERNET = {
  online: 'binary_sensor.router_wan_status',
  download: 'sensor.router_downloadgeschwindigkeit',
  upload: 'sensor.router_uploadgeschwindigkeit',
  uptime: 'sensor.router_verbindungsverfugbarkeit',
  externalIp: 'sensor.router_externe_ip',
  /** Misst gegen Cloudflare (speedtest.sh in HA), Attribute up und ping */
  speedtest: 'sensor.speedtest',
};

/** Geraete ohne Sperr-Knopf: ohne Internet faellt das Zuhause aus. */
export const UNBLOCKABLE_DEVICES = ['device_tracker.server'];

/** Die FRITZ!Box meldet viele Geraete nur mit Hostnamen, hier die lesbaren Namen dazu. */
export const DEVICE_NAMES: Record<string, string> = {
  'device_tracker.server': 'Home Assistant',
  'device_tracker.robi': 'Robi',
  'device_tracker.androidtv': 'Fernseher',
  'device_tracker.drucker': 'Drucker',
  'device_tracker.kuche': 'HomePod Küche',
  'device_tracker.wohnzimmer': 'HomePod Wohnzimmer',
  'device_tracker.schlafzimmer': 'HomePod Schlafzimmer',
  'device_tracker.shellyschlafzimmerrolladen': 'Rollladen Schlafzimmer',
};

/** Der Home-Server selbst (Integration System Monitor, Backup-Zeiten aus HA). */
export const SERVER = {
  disk: 'sensor.system_monitor_massenspeicher_auslastung',
  diskUsed: 'sensor.system_monitor_belegter_massenspeicher',
  diskFree: 'sensor.system_monitor_freier_massenspeicher',
  memory: 'sensor.system_monitor_arbeitsspeicher_auslastung',
  memoryUsed: 'sensor.system_monitor_belegter_arbeitsspeicher',
  cpu: 'sensor.system_monitor_prozessor_auslastung',
  temperature: 'sensor.system_monitor_prozessortemperatur',
  bootedAt: 'sensor.system_monitor_betriebszeit',
  lastBackup: 'sensor.backup_last_successful_automatic_backup',
  nextBackup: 'sensor.backup_next_scheduled_automatic_backup',
  /** Ab hier wird der Balken rot */
  warnPercent: 85,
};
