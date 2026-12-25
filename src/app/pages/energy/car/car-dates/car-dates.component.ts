import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, computed, inject, input, signal, viewChild } from '@angular/core';
import { TASKS } from '../../../../core/config';
import { DataService } from '../../../../core/data.service';
import { HassService } from '../../../../core/hass.service';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { CarDatesService } from '../car-dates.service';
import { CarDateRule, SOON_MONTHS, afterDone, carDates, dayText, daysText, describeDate, pairText } from '../car.calc';
import { SoftCloseDirective } from '../../../../shared/directives/soft-close.directive';

/**
 * Termine eines Autos (TÜV, Inspektion, Reifen) nach Datum, km oder beidem. Sie liegen in der Aufgabenliste von HA, damit beide
 * dieselben sehen, erscheinen aber nicht unter den Aufgaben im Haushalt.
 */
@Component({
  selector: 'wd-car-dates',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SoftCloseDirective],
  templateUrl: './car-dates.component.html',
  styleUrl: './car-dates.component.scss',
})
export class CarDatesComponent {
  private readonly ha = inject(HassService);
  private readonly data = inject(DataService);
  private readonly store = inject(CarDatesService);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  /** Nicht required: die Karte liest soon(), bevor Angular den Wert hier setzt */
  readonly car = input('');
  /** Kilometerstand jetzt, null solange das Auto keinen meldet */
  readonly odometer = input<number | null>(null);
  /** Offenes Formular: ein Termin (uid) oder 'new', sonst die Liste */
  protected readonly editing = signal<string | null>(null);
  /** Gewaehlte Tage im Formular, die Felder zeigen sie als Text */
  protected readonly due = signal('');
  protected readonly last = signal('');

  private readonly list = computed(() => carDates(this.store.items(), this.car(), this.data.now(), this.odometer()));
  protected readonly dates = computed(() => this.list().map((d) => ({
    ...d, daysText: daysText(d), soon: d.left <= SOON_MONTHS,
    lines: [
      pairText(d.due, d.dueKm),
      d.forecast && d.dueKm !== null ? `Prognose km: ${d.forecast.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}` : '',
      d.last || d.lastKm !== null ? `Zuletzt: ${pairText(d.last, d.lastKm)}` : '',
    ].filter(Boolean),
  })));
  /** Fuer die Karte: was in den naechsten zwei Monaten faellig oder schon vorbei ist, "Ölwechsel in 10 Tagen" */
  readonly soon = computed(() => this.dates().filter((d) => d.soon).map((d) => ({
    uid: d.uid, name: d.name, text: `${d.name} ${d.daysText.charAt(0).toLowerCase()}${d.daysText.slice(1)}`, tone: d.left < 0 ? 'red' : 'amber',
  })));
  /** Schmal passt nur ein kurzer Hinweis neben das Kennzeichen: "Ölwechsel" oder "2 Termine" */
  readonly brief = computed(() => {
    const s = this.soon();
    return s.length ? { text: s.length > 1 ? `${s.length} Termine` : s[0].name, tone: s.some((d) => d.tone === 'red') ? 'red' : 'amber' } : null;
  });
  protected readonly date = computed(() => this.dates().find((d) => d.uid === this.editing()) ?? null);
  protected readonly dayText = dayText;
  protected readonly suggestions = ['TÜV', 'Inspektion', 'Ölwechsel', 'Sommerreifen', 'Winterreifen', 'Verbandskasten'];

  open() {
    this.editing.set(null);
    this.dlg().nativeElement.showModal();
  }

  protected close() {
    this.dlg().nativeElement.close();
  }

  protected closeOnBackdrop(e: Event) {
    if (e.target === this.dlg().nativeElement) this.close();
  }

  protected edit(uid: string) {
    this.editing.set(uid);
    this.due.set(this.date()?.due ?? '');
    this.last.set(this.date()?.last ?? '');
  }

  protected value(e: Event) {
    return (e.target as HTMLInputElement).value;
  }

  protected showPicker(e: Event) {
    try { (e.target as HTMLInputElement).showPicker?.(); } catch { /* Feld geht auch ohne */ }
  }

  protected save(e: Event) {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const f = new FormData(form);
    const item = String(f.get('name') ?? '').trim();
    const number = (key: string) => { const v = Math.round(Number(f.get(key))); return f.get(key) && v >= 0 ? v : null; };
    const dueKm = number('dueKm');
    const field = form.elements.namedItem('dueKm') as HTMLInputElement;
    field.setCustomValidity(this.due() || dueKm !== null ? '' : 'Datum oder km angeben');
    if (!item || !form.reportValidity()) return;
    this.write(this.date()?.uid, item, {
      due: this.due(), dueKm, every: number('every') ?? 0, everyKm: number('everyKm') ?? 0, last: this.last(), lastKm: number('lastKm'),
    });
  }

  /** Ohne `uid` ein neuer Termin; ein leeres Datum loescht das alte */
  private write(uid: string | undefined, item: string, rule: CarDateRule) {
    const description = describeDate(this.car(), rule);
    if (uid) void this.ha.call('todo', 'update_item', TASKS.entity, { item: uid, rename: item, due_date: rule.due || null, description });
    else void this.ha.call('todo', 'add_item', TASKS.entity, { item, ...(rule.due ? { due_date: rule.due } : {}), description });
    this.editing.set(null);
  }

  /** Mit Intervall rueckt der Termin weiter, ohne ist er damit weg */
  protected done() {
    const d = this.date();
    if (!d) return;
    const next = afterDone(d, this.data.now(), this.odometer());
    if (next) { this.write(d.uid, d.name, next); return; }
    void this.ha.call('todo', 'update_item', TASKS.entity, { item: d.uid, status: 'completed' });
    this.editing.set(null);
  }

  protected remove() {
    const d = this.date();
    if (d) void this.ha.call('todo', 'remove_item', TASKS.entity, { item: d.uid });
    this.editing.set(null);
  }
}
