/** Fernseher im Wohnzimmer ueber Android TV Remote. Die Fernbedienung steht im Raum Wohnzimmer. */
export const TV = {
  room: 'wohnzimmer',
  name: 'Fernseher',
  media: 'media_player.wohnzimmer_fernseher',
  remote: 'remote.wohnzimmer_fernseher',
  /** Weckt ihn per Wake-on-LAN, wenn HA ihn nicht erreicht, und schaltet ihn ein */
  powerOn: 'script.fernseher_an',
  /** Platz auf dem Grundriss (Hochkant, wie make_demo_plan.py): an der Wand ueber dem Lowboard */
  x: 28,
  y: 285,
  /** Apps zum direkten Starten, Paketname fuer remote.turn_on */
  /** Android TV meldet die laufende App nur als Paket: Namen fuer die Anzeige, unbekannte Pakete bleiben ohne Namen */
  appNames: {
    'io.github.customhome.launcher': 'Startseite',
    'org.droidtv.playtv': 'Fernsehen',
    'com.netflix.ninja': 'Netflix',
    'com.google.android.youtube.tv': 'YouTube',
    'com.amazon.amazonvideo.livingroom': 'Prime Video',
    'com.disney.disneyplus': 'Disney+',
    'com.spotify.tv.android': 'Spotify',
    'com.google.android.tvlauncher': 'Startseite',
  } as Record<string, string>,
  apps: [
    { name: 'Netflix', activity: 'com.netflix.ninja' },
    { name: 'YouTube', activity: 'com.google.android.youtube.tv' },
  ],
};
