import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, from, switchMap } from 'rxjs';
import { AUTOMATION_GROUPS, COVER, LOCK, LOG_USERS, MOTION_ROOMS, PEOPLE, SCENE_NAMES } from '../../../core/config';

/** Geraete, deren Name in HA der des Herstellers ist */
const FIXED_NAMES: Record<string, string> = { [LOCK.entity]: LOCK.name, [COVER.entity]: COVER.label };
import { HassService } from '../../../core/hass.service';
import { LogKind, LogbookEntry, logLines } from '../../../core/logbook';
import { IconComponent } from '../icon/icon.component';

/** Zeilen aus dem Logbuch von HA: wann, was, und wer es ausgeloest hat, soweit HA das weiss. */
@Component({
  selector: 'wd-history-list',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  templateUrl: './history-list.component.html',
  styleUrl: './history-list.component.scss',
})
export class HistoryListComponent {
  private readonly ha = inject(HassService);
  readonly entities = input.required<string[]>();
  readonly from = input.required<number>();
  readonly to = input.required<number>();
  /** Bewegung kommt mehrere hundert Mal am Tag, in "Alles" wuerde sie den Rest verdecken */
  readonly kind = input<LogKind | 'all'>('all');
  /** Antippen zeigt nur noch dieses Geraet */
  readonly pick = output<string>();
  /** Wo eine Zeile nicht weiterfuehrt, ist sie kein Knopf */
  readonly pickable = input(false);

  protected readonly rows = signal<LogbookEntry[]>([]);
  /** Namen aller HA-Konten, soweit das Konto sie lesen darf (nur Admins): so steht auch ein neues Konto mit Namen da */
  private readonly accounts = signal<Record<string, string>>({});
  protected readonly loading = signal(true);
  /** Die erste Antwort ist da, ab dann steht die Hoehe fest und die Liste kann aufklappen */
  readonly loaded = signal(false);
  /** Szenen und Melder kommen immer mit: an ihnen sieht man, warum eine Lampe geschaltet hat */
  private readonly scenes = computed(() => Object.keys(this.ha.states()).filter((id) => id.startsWith('scene.')).join());
  private readonly request = computed(() => ({
    hass: !!this.ha.hass(), from: this.from(), to: this.to(),
    entities: [...new Set([...this.entities(), ...this.scenes().split(',').filter(Boolean), ...MOTION_ROOMS.map((m) => m.sensor)])].join(),
  }));

  constructor() {
    effect(() => {
      const hass = this.ha.hass();
      if (!hass || !this.ha.isAdmin()) return;
      untracked(() => hass.connection.sendMessagePromise<{ id: string; name: string }[]>({ type: 'config/auth/list' })
        .then((users) => this.accounts.set(Object.fromEntries(users.map((u) => [u.id, u.name]))))
        .catch(() => undefined));
    });
    toObservable(this.request).pipe(
      switchMap((r) => {
        const hass = this.ha.hass();
        if (!r.hass || !hass || !this.entities().length) return EMPTY;
        this.loading.set(true);
        return from(hass.connection.sendMessagePromise<LogbookEntry[]>({
          type: 'logbook/get_events', start_time: new Date(r.from).toISOString(), end_time: new Date(r.to).toISOString(), entity_ids: r.entities.split(','),
        })).pipe(catchError((e) => { this.ha.fail(e); this.loading.set(false); this.loaded.set(true); return EMPTY; }));
      }),
      takeUntilDestroyed(),
    ).subscribe((rows) => {
      this.rows.set(rows);
      this.loading.set(false);
      this.loaded.set(true);
    });
  }

  protected readonly lines = computed(() => {
    const people = Object.values(this.ha.states()).filter((e) => e.entity_id.startsWith('person.'));
    const short = (entity: string) => PEOPLE.find((x) => x.entity === entity)?.name;
    const personOf = (user: string) => {
      const p = people.find((x) => x.attributes['user_id'] === user);
      return LOG_USERS[user] ?? (p ? short(p.entity_id) ?? this.ha.name(p.entity_id) : this.accounts()[user]);
    };
    // Regeln mit dem Namen aus den Einstellungen, nicht dem internen aus HA
    const rule = (entity: string) => AUTOMATION_GROUPS.flatMap((g) => g.sections.flatMap((x) => x.items)).find((i) => i.entity === entity || i.also?.includes(entity))?.name;
    const all = logLines(this.rows(), (id) => short(id) ?? rule(id) ?? SCENE_NAMES[id] ?? FIXED_NAMES[id] ?? this.ha.name(id), personOf);
    const kind = this.kind();
    const single = this.entities().length === 1;
    // Melder und Szenen werden fuer die Gruende immer mitgeladen, angezeigt nur, wenn sie gefragt sind
    const wanted = all.filter((l) => (single ? l.entity === this.entities()[0] : l.entity.startsWith('scene.') || this.entities().includes(l.entity)));
    const shown = kind === 'all' ? wanted.filter((l) => l.kind !== 'motion' || single) : wanted.filter((l) => l.kind === kind);
    // Ueber mehrere Tage sagt die Uhrzeit allein nicht, wann es war
    const days = new Set(shown.map((l) => l.day)).size > 1;
    return shown.map((l, i) => ({ ...l, head: days && l.day !== shown[i - 1]?.day ? l.day : '' }));
  });
}
