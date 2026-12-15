import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, HostListener, inject, Input, signal, viewChild, ViewEncapsulation } from '@angular/core';
import { Jump, JumpService, View, findJumpTarget } from '../../core/jump.service';
import { DataService } from '../../core/data.service';
import { HassService } from '../../core/hass.service';
import { StatusService } from '../../core/status.service';
import { Hass } from '../../core/hass.types';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { XmasDecoComponent } from '../../shared/components/xmas-deco/xmas-deco.component';
import { XMAS } from '../../core/config';
import { ToastComponent } from '../../shared/components/toast/toast.component';
import { TvRemoteComponent } from '../../shared/components/tv-remote/tv-remote.component';
import { EnergyComponent } from '../../pages/energy/energy.component';
import { FindPhoneComponent } from '../../pages/household/find-phone/find-phone.component';
import { HouseholdComponent } from '../../pages/household/household.component';
import { OverviewComponent } from '../../pages/overview/overview.component';
import { RoomsComponent } from '../../pages/rooms/rooms.component';
import { blockDialogOverscroll } from '../../shared/utils/dialog-touch';
import { SettingsComponent } from '../../pages/settings/settings.component';
import { VacuumComponent } from '../../pages/vacuum/vacuum.component';


const NAV: { id: View; label: string; title: string; icon: string }[] = [
  { id: 'overview', label: 'Übersicht', title: 'Übersicht', icon: 'home' },
  { id: 'rooms', label: 'Räume', title: 'Räume', icon: 'rooms' },
  { id: 'vacuum', label: 'Robi', title: 'Robi', icon: 'robot' },
  { id: 'energy', label: 'Energie', title: 'Energie', icon: 'bolt' },
  { id: 'household', label: 'Haushalt', title: 'Haushalt', icon: 'receipt' },
];

const THEME_KEY = 'wd_theme';
/** Letztes Design; ohne gespeicherten Stand nach Uhrzeit (7 bis 18 Uhr hell) */
export function lastLight() {
  let saved: string | null = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch { /* privat */ }
  const h = new Date().getHours();
  return saved ? saved === 'light' : h >= 7 && h < 18;
}

const DATE = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const TIME = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Einstieg: wird von Home Assistant als Custom Panel <wohnung-dashboard> geladen und bekommt `hass` gesetzt. */
@Component({
  selector: 'wd-panel',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.light]': 'light()' },
  imports: [FindPhoneComponent, IconComponent, ToastComponent, TvRemoteComponent, OverviewComponent, RoomsComponent, VacuumComponent, EnergyComponent, HouseholdComponent, SettingsComponent, XmasDecoComponent],
  templateUrl: './panel.component.html',
  styleUrl: './panel.component.scss',
})
export class PanelComponent {
  protected readonly ha = inject(HassService);
  protected readonly status = inject(StatusService);
  private readonly data = inject(DataService);
  protected readonly nav = NAV;
  protected readonly view = signal<View>('overview');
  /** Einstellung Weihnachtsdeko: Lichterkette, Schnee und Muetze auf dem Titel */
  protected readonly xmas = computed(() => this.ha.isOn(XMAS));

  @Input() set hass(value: Hass) {
    this.ha.hass.set(value);
  }
  /** Eigene Seite: die Verbindung zu HA fehlt gerade (connect.ts versucht es weiter) */
  @Input() set offline(value: boolean) {
    this.status.disconnected.set(value);
  }
  protected readonly disconnected = this.status.disconnected;

  private readonly jumps = inject(JumpService);
  private readonly el = inject(ElementRef<HTMLElement>);

  @HostListener('wd-navigate', ['$event'])
  protected navigate(ev: Event) {
    const d = (ev as CustomEvent<View | Jump>).detail;
    this.go(typeof d === 'string' ? { view: d } : d);
  }

  /** Seite wechseln und den Block ansteuern: nach oben scrollen */
  protected go(jump: Jump) {
    this.jumps.target.set(jump.target);
    this.view.set(jump.view);
    const root = this.el.nativeElement.shadowRoot;
    const main = root?.querySelector('main');
    if (!jump.target) {
      main?.scrollTo({ top: 0 });
      return;
    }
    // Die neue Seite rendert erst im naechsten Durchlauf, Listen laden kurz danach nach und schieben den Block:
    // deshalb ohne Animation und ein zweites Mal, sobald die Seite steht
    const reach = () => root && findJumpTarget(root, jump.target!)?.scrollIntoView({ block: 'start' });
    setTimeout(reach, 100);
    setTimeout(reach, 600);
  }

  /** Hell, solange die Sonne ueber dem Horizont steht (sun.sun); bis HA antwortet, gilt der zuletzt gesehene Stand */
  protected readonly light = computed(() => {
    const sun = this.ha.value('sun.sun');
    return sun === 'unavailable' ? lastLight() : sun === 'above_horizon';
  });
  /** Erst zeichnen, wenn Zustaende da sind (sonst blitzt eine halb leere Seite auf) */
  protected readonly ready = computed(() => Object.keys(this.ha.states()).length > 0);

  private readonly remote = viewChild.required(TvRemoteComponent);
  /** Fernbedienung soll aufgehen, sobald Zustaende da sind */
  private readonly wantRemote = signal(false);
  /** Block, der angesteuert wird, sobald die Seite steht */
  private readonly wantJump = signal<Jump | undefined>(undefined);

  /** Kachel auf der Uebersicht: oeffnet die Fernbedienung, die hier fuer alle Seiten bereitliegt */
  @HostListener('wd-tv-remote')
  protected openRemote() {
    this.remote().open();
  }

  /**
   * Aus Widget und Live-Aktivitaet: ?seite=vacuum oeffnet gleich diese Seite, &ziel=laundry steuert dort den Block an,
   * ?fernbedienung oeffnet die Fernbedienung. Die HA-App meldet einen Wechsel innerhalb der App mit location-changed.
   */
  private readonly openFromUrl = () => {
    const params = new URLSearchParams(location.search);
    const page = params.get('seite');
    if (NAV.some((n) => n.id === page)) {
      this.view.set(page as View);
      const target = params.get('ziel');
      if (target) this.wantJump.set({ view: page as View, target });
    }
    if (params.has('fernbedienung')) this.wantRemote.set(true);
  };

  constructor() {
    blockDialogOverscroll();
    this.openFromUrl();
    window.addEventListener('location-changed', this.openFromUrl);
    window.addEventListener('popstate', this.openFromUrl);
    effect(() => {
      if (!this.wantRemote() || !this.ready()) return;
      this.wantRemote.set(false);
      this.remote().open();
    });
    effect(() => {
      const jump = this.wantJump();
      if (!jump || !this.ready()) return;
      this.wantJump.set(undefined);
      this.go(jump);
    });
    // Eigene Seite: Seitenhintergrund und Statusleiste mitziehen (im HA-Panel ohne Wirkung)
    effect(() => {
      const light = this.light();
      if (this.ha.available('sun.sun')) try { localStorage.setItem(THEME_KEY, light ? 'light' : 'dark'); } catch { /* privat */ }
      if (!document.querySelector('home-assistant')) document.documentElement.classList.toggle('light', light);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#eef0f3' : '#0d0f12');
    });
  }

  protected readonly title = computed(() => NAV.find((n) => n.id === this.view())?.title ?? 'Einstellungen');
  protected readonly dateLine = computed(() => `${DATE.format(this.data.now())} · ${TIME.format(this.data.now())}`);
}
