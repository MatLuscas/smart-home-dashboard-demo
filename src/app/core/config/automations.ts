import { BALCONY_SHOWN, GUEST, VACATION, XMAS } from './home';

export type AutomationKind = 'control' | 'notify' | 'speak' | 'vacation';

/** Was ein Eintrag tut: selbst etwas schalten, eine Nachricht schicken oder etwas ansagen. */
export const AUTOMATION_KINDS: Record<AutomationKind, { label: string; icon: string; tone: 'blue' | 'amber' | 'green' }> = {
  control: { label: 'Automatisch', icon: 'power', tone: 'blue' },
  notify: { label: 'Benachrichtigungen', icon: 'bell', tone: 'amber' },
  speak: { label: 'Ansagen', icon: 'music', tone: 'green' },
  vacation: { label: 'Im Urlaub', icon: 'plane', tone: 'blue' },
};

interface AutomationSection {
  /** Ohne Art stehen die Schalter ohne Zwischenzeile da */
  kind?: AutomationKind;
  /** Wirkt nur, solange dieser Schalter an ist */
  needs?: string;
  /** also: weitere Automationen, die mit diesem Schalter mitgehen; white: Regler fuer einen Weisston bei der Erklaerung */
  items: { entity: string; also?: string[]; white?: { entity: string; label: string }; name: string; info: string }[];
}

/** Schalter in den Einstellungen: oben das Thema, darin getrennt nach dem, was sie tun. */
export const AUTOMATION_GROUPS: { title: string; icon: string; sections: AutomationSection[] }[] = [
  { title: 'Modus', icon: 'home', sections: [
    { items: [
      { entity: GUEST, name: 'Besuch da', info: 'Solange Besuch da ist, gilt die Wohnung nie als leer: Lichter, Haustür, Rollladen, Saugroboter und Hinweise bei Abwesenheit bleiben aus. Schaltet sich ab, sobald ein Bewohner nach Hause kommt.' },
      { entity: VACATION, name: 'Urlaub', info: 'Aktiviert die Anwesenheitssimulation für Licht und Rollladen. Hinweise beim Verlassen und der Rollladen-Zeitplan pausieren.' },
    ] },
    { kind: 'vacation', needs: VACATION, items: [
      { entity: 'automation.urlaub_licht_simulieren', name: 'Licht simulieren', info: 'Schaltet abends zu zufälligen Zeiten Lichter ein und aus, damit die Wohnung bewohnt wirkt.' },
      { entity: 'automation.urlaub_rollladen_simulieren', name: 'Rollladen simulieren', info: 'Fährt die Rollläden morgens hoch und abends herunter, zufällig um bis zu 30 Minuten versetzt.' },
    ] },
  ] },
  { title: 'Wenn niemand da ist', icon: 'away', sections: [
    { kind: 'control', items: [
      { entity: 'automation.licht_alles_aus_beim_weggehen', name: 'Alle Lichter ausschalten', info: 'Schaltet alle Lichter aus, wenn niemand mehr zu Hause ist und die Bewegungsmelder 2 Minuten lang nichts melden.' },
      { entity: 'automation.flur_licht_aus_wenn_niemand_zu_hause_ist', name: 'Flurlicht ausschalten', info: 'Schaltet das Flurlicht aus, wenn niemand zu Hause ist und im Flur 2 Minuten lang keine Bewegung war.' },
      { entity: 'automation.haustur_abschliessen_wenn_beide_weg_sind', name: 'Haustür abschließen', info: 'Schließt die Haustür ab, wenn seit 10 Minuten niemand zu Hause ist und die Wohnungstür zu ist. Meldet sich nur, wenn es nicht geklappt hat.' },
      { entity: 'automation.haustur_nachts_abschliessen', name: 'Haustür nachts abschließen', info: 'Schließt die Haustür nachts ab, wenn sie 10 Minuten aufgeschlossen war. Meldet sich nur, wenn es nicht geklappt hat.' },
      { entity: 'automation.rollladen_werktags_bei_abwesenheit', name: 'Rollladen nach Zeitplan fahren', info: 'Fährt die Rollläden werktags morgens hoch und abends herunter, wenn niemand zu Hause ist.' },
    ] },
    { kind: 'notify', items: [
      { entity: 'automation.weggehen_hinweis_wenn_noch_etwas_an_oder_offen_ist', name: 'Beim Verlassen an Offenes erinnern', info: 'Meldet nach dem Verlassen der Wohnung, welche Lichter noch brennen und welche Fenster oder Türen offen sind.' },
      { entity: 'automation.herd_noch_an_wenn_niemand_da_ist', name: 'Herd oder Backofen noch an melden', info: 'Meldet, wenn Herd oder Backofen laufen und niemand mehr zu Hause ist. Erkannt am Stromverbrauch.' },
      { entity: 'automation.licht_meldung_wenn_es_nicht_ausgeht', name: 'Licht bei Abwesenheit melden', info: 'Meldet, wenn bei Abwesenheit länger als 5 Minuten ein Licht brennt.' },
      { entity: 'automation.bewegung_meldung_wenn_niemand_zu_hause_ist', name: 'Bewegung bei Abwesenheit melden', info: 'Meldet Bewegung oder eine geöffnete Wohnungstür, während niemand zu Hause ist. Höchstens einmal pro Stunde, nicht während der Saugroboter fährt.' },
      { entity: 'automation.wohnungstur_offen_geblieben', name: 'Offene Wohnungstür melden', info: 'Meldet, wenn die Wohnungstür länger als 3 Minuten offen steht.' },
    ] },
  ] },
  { title: 'Fenster und Luft', icon: 'window', sections: [
    { kind: 'notify', items: [
      { entity: 'automation.balkontur_offen_bei_regen_oder_kalte', also: ['automation.schlafzimmerfenster_offen_bei_kalte'], name: 'Offene Fenster bei Regen oder Kälte melden', info: 'Meldet offene Fenster und Türen bei Regen oder niedriger Außentemperatur. Je kälter es ist, desto früher.' },
      { entity: 'automation.schlafzimmer_luften_empfehlen', name: 'Lüften empfehlen', info: 'Meldet hohe Luftfeuchte im Schlafzimmer, wenn Lüften hilft, weil die Außenluft trockener ist.' },
      { entity: 'automation.schlafzimmerfenster_genug_geluftet', name: 'Fenster schließen nach dem Lüften', info: 'Meldet, wenn genug gelüftet ist und das Fenster wieder zu kann.' },
    ] },
    { kind: 'speak', items: [
      { entity: 'automation.gute_nacht_hinweis_bei_offenem_fenster', name: 'Offene Fenster beim Nachtmodus ansagen', info: 'Sagt beim Aktivieren des Nachtmodus im Schlafzimmer an, welche Fenster und Türen noch offen sind.' },
    ] },
  ] },
  { title: 'Haushalt', icon: 'calendar', sections: [
    { kind: 'control', items: [
      { entity: 'automation.balkon_lichterkette_mit_der_sonne', name: 'Lichterketten nach Sonnenstand schalten', info: 'Schaltet die Lichterketten bei Sonnenuntergang ein, nachts aus und morgens bis Sonnenaufgang wieder ein.' },
      { entity: 'automation.licht_adaptiv', white: { entity: 'input_number.licht_adaptiv_abends', label: 'Abends und nachts' }, name: 'Adaptives Licht', info: 'Passt die Farbtemperatur der Lampen dem Tagesverlauf an: tagsüber kühl, abends warm. Der Regler stellt ein, wie warm es abends wird.' },
    ] },
    { kind: 'notify', items: [
      { entity: 'automation.mull_erinnerung_am_vorabend', name: 'An die Müllabfuhr erinnern', info: 'Erinnert am Vorabend, welche Tonne am nächsten Tag abgeholt wird.' },
      { entity: 'automation.auto_termine_ankundigen', name: 'An Autotermine erinnern', info: 'Erinnert am Monatsanfang, wenn an einem Auto bald etwas ansteht, etwa TÜV oder Inspektion.' },
      { entity: 'automation.trockner_fertig_und_knitterschutz_endet', name: 'Trockner fertig melden', info: 'Meldet, wenn der Trockner fertig ist.' },
      { entity: 'automation.trockner_wasche_beim_heimkommen', name: 'Auf dem Heimweg an Wäsche im Trockner erinnern', info: 'Erinnert auf dem Heimweg, wenn noch Wäsche im Trockner liegt.' },
      { entity: 'automation.trockner_nach_kurzem_gang_fragen', name: 'Nach der Wäsche fragen', info: 'Fragt nach, ob die Wäsche aus dem Trockner geholt wurde, wenn das Gerät es nicht selbst erkennen kann.' },
      { entity: 'automation.waschmaschine_fertig', name: 'Waschmaschine fertig melden', info: 'Meldet, wenn die Waschmaschine fertig ist. Erkannt am Stromverbrauch.' },
      { entity: 'automation.waschmaschine_wasche_beim_heimkommen', name: 'Auf dem Heimweg an Wäsche in der Waschmaschine erinnern', info: 'Erinnert auf dem Heimweg, wenn noch Wäsche in der Waschmaschine liegt.' },
      { entity: 'automation.einkaufen_liste_beim_laden', name: 'Einkaufsliste im Supermarkt zeigen', info: 'Meldet die offenen Einträge der Einkaufsliste, sobald man im Supermarkt ist.' },
      { entity: 'automation.batterien_wochenbericht', name: 'Schwache Batterien melden', info: 'Meldet einmal pro Woche alle Sensoren mit weniger als 20 % Batterie.' },
      { entity: 'automation.nina_amtliche_warnung', name: 'Amtliche Warnungen melden', info: 'Meldet amtliche Warnungen für die Region, etwa Unwetter oder Hochwasser.' },
    ] },
  ] },
  { title: 'Aussehen', icon: 'eye', sections: [
    { items: [
      { entity: BALCONY_SHOWN, name: 'Balkon zeigen', info: 'Zeigt den Balkon mit seiner Beleuchtung im Grundriss.' },
      { entity: XMAS, name: 'Weihnachtsdeko zeigen', info: 'Schmückt den Grundriss zur Adventszeit und lässt es leise schneien.' },
    ] },
  ] },
  { title: 'Sperrbildschirm', icon: 'phone', sections: [
    { kind: 'notify', items: [
      { entity: 'automation.mitteilungen_wegraumen_wenn_erledigt', name: 'Erledigte Mitteilungen entfernen', info: 'Entfernt Mitteilungen vom Handy, sobald sie nicht mehr zutreffen.' },
      { entity: 'automation.live_aktivitat_trockner', name: 'Trockner auf dem Sperrbildschirm', info: 'Zeigt die Restzeit des Trockners als Live-Aktivität auf dem Sperrbildschirm.' },
      { entity: 'automation.live_aktivitat_waschmaschine', name: 'Waschmaschine auf dem Sperrbildschirm', info: 'Zeigt die Restzeit der Waschmaschine als Live-Aktivität auf dem Sperrbildschirm.' },
      { entity: 'automation.live_aktivitat_fenster_offen', name: 'Lüftzeit auf dem Sperrbildschirm', info: 'Zeigt bei offenem Fenster, wie lange noch gelüftet werden sollte.' },
      { entity: 'automation.live_aktivitat_fernseher', name: 'Fernbedienung auf dem Sperrbildschirm', info: 'Zeigt die Fernbedienung auf dem Sperrbildschirm, solange der Fernseher läuft.' },
    ] },
  ] },
];
