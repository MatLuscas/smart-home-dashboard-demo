# Smart-Home-Dashboard

Ein eigenes Dashboard für Home Assistant, gebaut als Angular-App. Die echte Version läuft bei uns zu Hause täglich auf Mac, iPad und iPhone. Dieses Repo ist eine **Demo mit simulierten Daten**: keine echte Wohnung, keine echten Geräte, aber alles bedienbar.

**Live-Demo:** https://matluscas.github.io/smart-home-dashboard-demo/

<img src="docs/screenshots/uebersicht.png" alt="Übersicht mit Grundriss, Fahrzeit, Verbrauch, Wetter, Müllkalender und Terminen">

<p>
  <img src="docs/screenshots/energie-strom.png" alt="Energie: Verbrauch, erkannte Geräte, Strompreis" width="49%">
  <img src="docs/screenshots/uebersicht-dunkel.png" alt="Übersicht am Abend im dunklen Design" width="49%">
</p>
<p>
  <img src="docs/screenshots/mobil-uebersicht.png" alt="Übersicht am Handy" width="24%">
  <img src="docs/screenshots/mobil-energie.png" alt="Energie am Handy" width="24%">
  <img src="docs/screenshots/mobil-haushalt.png" alt="Haushalt am Handy" width="24%">
  <img src="docs/screenshots/mobil-saugroboter.png" alt="Saugroboter am Handy, dunkel" width="24%">
</p>

<details>
<summary>Weitere Ansichten</summary>

| | |
|---|---|
| ![Räume](docs/screenshots/raeume.png) Räume | ![Licht](docs/screenshots/licht.png) Licht dimmen und färben |
| ![Raumklima](docs/screenshots/raumklima.png) Raumklima mit offenen Fenstern | ![Fernbedienung](docs/screenshots/fernbedienung.png) Fernbedienung |
| ![Saugroboter](docs/screenshots/saugroboter.png) Saugroboter | ![Auto](docs/screenshots/energie-auto.png) E-Auto mit Steuerung |
| ![Nebenkosten](docs/screenshots/nebenkosten.png) Nebenkosten | ![Haushalt](docs/screenshots/haushalt.png) Haushalt |
| ![Einstellungen](docs/screenshots/einstellungen.png) Automationen | ![Auto am Handy](docs/screenshots/mobil-auto.png) Hybrid am Handy |
| ![Räume am Handy](docs/screenshots/mobil-raeume.png) Räume am Handy | |

</details>

## Was kann das System

- **Übersicht:** Grundriss der Wohnung (erstellt mit Claude) mit allen Lichtern, Fenstern, Türschloss und Rollladen zum Antippen. Daneben, was gerade wichtig ist (z. B. Trockner, Waschmaschine, Fahrzeiten), der aktuelle Stromverbrauch, Wetter mit Vorhersage, Musik und ein Müllkalender. Oben stehen höchstens drei Hinweise, die gerade zählen, etwa „3 Lichter an“ oder „Restmülltonne morgen“. Nach „Alles aus“ lassen sich die Lichter fünf Minuten lang genau so wieder einschalten, wie sie waren.
- **Räume:** Jeder Raum mit seinen Geräten, Lichtstimmungen und Raumklima. Lichter lassen sich dimmen, färben oder auf adaptives Licht stellen (ebenso im Grundriss per Long Press). Dauerlicht in der Küche endet nach einer gewählten Zeit von selbst. Das Raumklima zeigt Temperatur und Luftfeuchte im Verlauf, zusammen mit den Zeiten, in denen ein Fenster offen war. Dazu eine Fernbedienung für den Fernseher.
- **Saugroboter:** Live-Karte mit Räumen, Sperrzonen und gefahrenem Weg, Reinigung einzelner Räume, Konfigurationen und feste Reinigungspläne.
- **Energie:**
  - Strom: Verbrauch live und im Verlauf, Erkennung einzelner Geräte im Gesamtverbrauch (z.B. Trockner, Spülmaschine, Wasserkocher, E-Auto, Deckenlampen), dynamischer Stromtarif mit Viertelstundenpreisen und Hochrechnung der Jahresabrechnung. Teilweise werden die Geräte anhand der Leistungskurven erkannt und/oder bei Unklarheiten manuell zugeordnet. Diese Profile werden dann aber gespeichert und verbessern die Erkennung mit jedem Lauf (siehe Einstellungen).
  - Auto: Ladestand und Tank, Laden mit Ladeziel, Vorklimatisieren, Schloss, Fahrten je Tag mit Verbrauch und Termine wie TÜV oder Ölwechsel nach Datum und Kilometern. Die Demo zeigt ein E-Auto und einen Hybrid.
  - Nebenkosten: Zählerstände und prognostizierte Abrechnung.
- **Haushalt:** gemeinsame Einkaufsliste (Bring-Integration), wiederkehrende Aufgaben mit Fälligkeit, Wäsche (ermittelte Endzeit & „schon ausgeräumt?“), Müllabfuhr und Termine.
- **Einstellungen:** rund 35 Automationen einzeln an- und ausschalten (Urlaub mit Licht-Simulation, Fenster bei Regen, Wäsche-Erinnerung beim Heimkommen, …), Batteriestände aller Sensoren, Verlauf, Netzwerkkonfigurationen und Serverinformationen, Geräteprofile für die Stromerkennung.
- **Hell und dunkel** wechselt mit dem Sonnenstand, die Oberfläche passt sich vom Handy bis zum großen Bildschirm an.

## Wozu das System

Mich hat es die letzten Jahre immer gestört, dass alle Geräte in unterschiedlichen Apps & Konfigurationen sind. Teilweise waren ein paar Regeln bei ioBroker, einiges dann nur im DeconZ, andere Geräte waren nur über Apple Home steuerbar, Trockner und Staubsauger wieder jeweils über eine eigene App... Außerdem hatte meine Partnerin nur Zugriff auf die Daten in Apple Home und konnte daher einige Geräte nicht steuern oder hat keine Infos erhalten (Staubsauger, Endzeit Trockner, ...).

Dazu bin ich ein Zahlen-, Daten-, Fakten-Liebhaber. Ich habe regelmäßig Excel-Listen über den Stromverbrauch oder auch über die Nebenkosten geführt: Sind wir im Rahmen oder muss was angepasst werden? Heizen wir dieses Jahr besonders viel und woran liegt das? ...

Diese Systembrüche habe ich als Anlass genommen, alle Geräte zu Home Assistant umzuziehen bzw. einzubinden und das gesamte Smart-Home-System von vorne neu zu denken. Was möchten wir wirklich, was hilft uns im Alltag, welche UI-Elemente sollte ich wie platzieren? Die Frage war immer: Was muss man in diesem Moment wissen oder tun? Alles andere kann versteckt werden.

Ich wollte eine Oberfläche, die ohne Erklärung funktioniert und auf jedem Gerät gleich leicht bedienbar ist. Die Standardansichten und Plugin-Ansichten von Home Assistant können viel, waren mir für den Alltag aber zu verspielt und zu unübersichtlich. Außerdem wollte ich lieber eine eigene PWA und nicht nur die HA-App öffnen.

Vorgehensweise für neue Features: Anforderungen aus dem Alltag aufnehmen, priorisieren, in kleinen Schritten planen und umsetzen, auf einer Testseite abnehmen und nachbessern, wenn es im Alltag nicht trägt. Im Anschluss wird es dann ins produktive System eingespielt.

<details>
<summary>Drei Beispiele aus dem Alltag</summary>

| Was war das Problem? | Was habe ich geändert? |
|---|---|
| Die Waschmaschine wurde nur am Gesamtverbrauch erkannt und dabei immer wieder mit der Spülmaschine verwechselt. | Erst habe ich die Regeln ein paar Mal nachgebessert, am Ende hat die Waschmaschine eine eigene Messsteckdose bekommen welche als Indikator gilt. |
| Der Rollladen ist bei Abwesenheit kurz nach Sonnenuntergang runtergefahren, im Dezember also schon am Nachmittag. | Er wartet jetzt bis zum Abend und fährt wieder hoch, wenn jemand nach Hause kommt. |
| In der Kopfzeile waren zu viele Icons. | Dort steht nur noch, was gerade wirklich wichtig ist. |

</details>

## Entscheidungen und warum

**Produkt**

| Entscheidung | Warum |
|---|---|
| Keine Hilfstexte in der Oberfläche | Beschriftungen und echte Zustände reichen. Was eine Erklärung braucht, ist noch nicht einfach genug. Mir war wichtig, dass die Anwendung „blind“ benutzt werden kann. Dafür habe ich auch mehrfach mit Bekannten getestet, die das System so nicht kannten. |
| Eigenes Design-System (Tokens, Hell/Dunkel) | Einheitliches Aussehen auf Mac, iPad und iPhone, ohne jede Seite einzeln anzupassen. Dasselbe bedeutet überall dasselbe: Farben & UI-Elemente sind in einer Claude-MD-Doku festgesetzt. |
| Persönliche Daten erst nach der Anmeldung | Das Backend/Auth-System läuft über Home Assistant. Die App läuft auch als Web-App (für PWA-Kompatibilität), deshalb steht nichts Privates im öffentlichen Bundle. |

**Technik**

| Entscheidung | Warum |
|---|---|
| HTTPS auch im Heimnetz (eigenes Zertifikat) | Über das System läuft die gesamte Wohnungssteuerung mit teils sensiblen Keys/Daten. Mir ist wichtig, dass dies auch im Heimnetz nicht abgefangen werden kann. |
| Zugriff von unterwegs nur über VPN (WireGuard) | Home Assistant ist nicht aus dem Internet erreichbar. Der Tunnel geht am Handy automatisch an, aber nur wenn Home Assistant oder der Router aufgerufen wird. Dadurch funktionieren auch standortbezogene Automationen von unterwegs, ganz ohne Abo. |
| Live-Daten als Angular-Signals | Die Oberfläche reagiert sofort, ohne Neuladen, und jede Seite nimmt sich nur die Zustände, die sie braucht. |
| Rechenlogik getrennt von der Oberfläche (`*.calc.ts`) | Berechnungen wie die Energieauswertung lassen sich so gezielt testen. Fehler fallen in den Tests auf und nicht erst, wenn das Licht nicht angeht. Außerdem ist es aus Code-Quality-Gründen sinnvoller und ordentlicher, Anzeige- und Rechenlogik zu trennen. |
| (Hier:) Demo-Modus mit simuliertem Home Assistant | Der echte Service wird per Dependency Injection gegen einen simulierten ausgetauscht. So lässt sich alles ausprobieren, ohne dass private Daten öffentlich werden. |

## KI-Disclaimer

Das Projekt ist mit Claude Code entstanden. Anforderungen, Architektur und Abnahme lagen bei mir, die Umsetzung habe ich größtenteils über die KI machen lassen.
Wichtig ist mir von Anfang an aber gewesen, dass der Code so geschrieben ist, dass ich ihn immer verstehen kann. Daher habe ich mich auch für Angular/TypeScript entschieden.

- **Kurze Schritte:** lieber kleine Änderungen, die sich sofort prüfen lassen.
- **Plan:** Vor jedem Umbau oder großen Feature habe ich von Claude erst einmal einen Plan erstellen lassen und diesen abgesegnet.
- **CI/CD:** Lint, Tests und Build laufen automatisch, danach prüfe ich jede Änderung auf einer echten Seite (Testseite), hell und dunkel, am Handy und am großen Bildschirm.

## Gerade im Test

- **Steuerung fürs E-Auto** (Laden, Ladeziel, Klima, Schnellaktionen): Das Auto ist bestellt, bis dahin läuft die Steuerung mit simulierten Daten. Die Ansicht mit Füllständen, Fahrten und Terminen ist mit dem Hybrid schon im Alltag im Einsatz.
- **Dynamischer Stromtarif:** Ich teste gerade, ob ein dynamischer Tarif für uns der richtige ist, daher ist auch das Auto mit simulierten Ladezyklen mit drin.

## Technik

Angular 21 · TypeScript (Signals, zoneless) · SCSS · Home Assistant WebSocket API · Vitest · GitHub Actions

- Über 25.000 Zeilen, 33 Test-Suites mit 227 Tests
- CI mit Lint, Tests, Typprüfung und Build, danach Deploy der Demo auf GitHub Pages
- Die Demo (`src/app/demo/`) simuliert eine ganze Wohnung: Lichter, Stromverbrauch mit laufenden Geräten, ein ladendes E-Auto, den fahrenden Saugroboter. `?zeit=tag` oder `?zeit=abend` stellt die Tageszeit ein, `?seite=rooms|vacuum|energy|household` öffnet direkt eine Seite.

<details>
<summary>Lokal starten</summary>

Voraussetzung: Node.js 24.

```bash
npm install
npm start
```

Die Demo läuft dann unter http://localhost:4200. Tests, Lint und Build:

```bash
npm test
npm run lint
npm run build
```

</details>

<details>
<summary>Projektstruktur</summary>

```
src/app/
  core/       Verbindung zu Home Assistant, Konfiguration, Rechenlogik (*.calc.ts), Services
  demo/       simuliertes Zuhause für den Demo-Modus
  pages/      Übersicht, Räume, Saugroboter, Energie, Haushalt, Einstellungen
  shared/     Design-System (Styles, Tokens) und gemeinsame Komponenten
  layout/     Rahmen der App mit Navigation
public/       Grundriss, Schriften, Icons
tools/        Generator für den Grundriss
```

</details>

## Weitere Projekte

- **[TV-Launcher](https://github.com/MatLuscas/android-tv-launcher)** (Java): eigener Startbildschirm für Android TV, verbunden mit Home Assistant
- **[matterbridge-miot-vacuum](https://github.com/MatLuscas/matterbridge-miot-vacuum)** (TypeScript): Matter-Plugin, das den Saugroboter aus Home Assistant mit Räumen und Reinigungsmodi in Apple Home bringt

---

Foto des Xpeng L03: Pressefoto, © XPENG, alle Rechte vorbehalten, bearbeitet; Felgen von [JustAnotherCarDesigner](https://commons.wikimedia.org/wiki/File:XPeng_Mona_L03_004.jpg), gemeinfrei (CC0). Foto des Golf 8 GTE: [© M 93](https://commons.wikimedia.org/wiki/File:VW_Golf_GTE_(VIII)_%E2%80%93_f_02012021.jpg), [CC BY-SA 3.0 DE](https://creativecommons.org/licenses/by-sa/3.0/de/deed.de), bearbeitet. Die Kennzeichen sind erfunden. Das Projekt ist privat, nicht kommerziell und steht in keiner Verbindung zu XPENG oder Volkswagen.

Der Code ist zum Anschauen da. Wer etwas davon verwenden möchte, kann sich gern bei mir melden.

Mats Sauermann · https://github.com/MatLuscas
