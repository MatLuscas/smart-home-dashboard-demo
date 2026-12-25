import {
  ChangeDetectionStrategy,
  Component,
  ViewEncapsulation,
  computed,
  linkedSignal,
  effect,
  inject,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { CostSettings, METERS, Meter, PAST_BILLS } from '../../../core/config';
import { MetersService } from '../../../core/meters.service';
import { HassService } from '../../../core/hass.service';
import {
  BillLine,
  bill,
  daysSince,
  fixedTotal,
  implausible,
  perYear,
  prepaidIn,
  unitPrice,
} from '../../../core/meters.calc';
import { buildHistory, compareBills, date, fmt } from './utilities.calc';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { SwapDirective } from '../../../shared/directives/swap.directive';
import { SoftCloseDirective } from '../../../shared/directives/soft-close.directive';

const num = (raw: string) =>
  parseFloat(raw.replace(/\./g, raw.includes(',') ? '' : '.').replace(',', '.'));
const DUE_DAYS = 31;

/** Raten eines Jahres zusammengefasst: „12 × 200 €“, nach einer Aenderung „3 × 180 € · 9 × 230 €“. */
function rateText(rates: number[]) {
  const runs: { n: number; amount: number }[] = [];
  for (const r of rates) {
    const last = runs.at(-1);
    if (last && last.amount === r) last.n++;
    else runs.push({ n: 1, amount: r });
  }
  return runs
    .filter((r) => r.amount)
    .map((r) => `${r.n} × ${fmt(r.amount, 0)} €`)
    .join(' · ');
}

/**
 * Nebenkosten aus abgelesenen Zaehlern: letzter Stand, Hochrechnung aufs Jahr mit Kosten,
 * Ablesen fuer einen beliebigen Tag und der Verlauf je Zaehler (antippen) mit Loeschen.
 * Preise, feste Posten und Vorauszahlungen lassen sich im Dialog „Kosten“ ansehen und aendern.
 */
@Component({
  selector: 'wd-utilities',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, NgTemplateOutlet, SoftCloseDirective, SwapDirective],
  templateUrl: './utilities.component.html',
  styleUrl: './utilities.component.scss',
})
export class UtilitiesComponent {
  private readonly svc = inject(MetersService);
  protected readonly ha = inject(HassService);
  /** Offene Erklaerung im Diagramm (per Tippen auf die Beschriftung, am Desktop auch beim Drueberfahren) */
  protected readonly info = signal<string | null>(null);
  private readonly loadWeather = effect(() => {
    if (METERS.find((m) => m.id === this.selected())?.kind === 'heat') void this.svc.loadWeather();
  });
  protected readonly regular = METERS.filter((m) => !m.rare);
  protected readonly rare = METERS.filter((m) => m.rare);
  protected readonly year = new Date().getFullYear();
  protected readonly saving = signal(false);
  /** Die Rechnung hinter der Abrechnung, eingeklappt bis zum Antippen */
  private readonly wide =
    typeof matchMedia === 'function' && matchMedia('(min-width: 768px)').matches;
  protected readonly showCalc = signal(this.wide);
  /** Vergleich der letzten beiden erhaltenen Abrechnungen, eingeklappt bis zum Antippen */
  protected readonly showPast = signal(false);
  protected readonly past = computed(() => (this.ha.ready() ? compareBills(PAST_BILLS) : null));
  /** Wie weit die Abrechnung hochgescrollt ist, 0 bis 1: die Zahl im Kopf schrumpft im Gleichschritt */
  protected readonly fold = signal(0);
  protected scrolled(e: Event) {
    this.fold.set(Math.min(1, Math.max(0, (e.target as HTMLElement).scrollTop / 60)));
  }
  /** Mac und iPad haben Platz: dort ist die Heizung gleich aufgeklappt und bleibt es */
  protected readonly selected = signal<string | null>(
    this.wide ? (METERS.find((m) => m.kind === 'heat')?.id ?? null) : null,
  );
  /** Der Zaehler im Verlauf: beim Zuklappen bleibt der letzte stehen, bis die Bewegung fertig ist */
  protected readonly shown = linkedSignal<string | null, string | null>({ source: this.selected, computation: (id, prev) => id ?? prev?.value ?? null });
  protected readonly showRare = signal(false);
  /** Angetippter Monat im Diagramm, sonst der letzte. */
  protected readonly pick = signal<number | null>(null);
  protected readonly draft = signal<CostSettings | null>(null);
  protected readonly readDate = signal('');
  /** Aufgeklappter Posten im Kosten-Dialog */
  protected readonly openItem = signal<number | null>(null);
  protected readonly fmt = fmt;
  protected readonly fixedSum = fixedTotal;
  protected readonly prepaid = (c: CostSettings) => prepaidIn(this.year, c);

  protected readonly due = computed(() => {
    const ts = this.regular.flatMap((m) => (this.svc.readings()[m.id] ?? []).map((r) => r.t));
    return ts.length ? daysSince(Math.max(...ts)) : null;
  });

  /** Nur als Erinnerung, wenn die letzte Wasser-Ablesung laenger her ist */
  protected readonly dueText = computed(() => {
    const d = this.due();
    return d !== null && d > DUE_DAYS ? `Letzte Ablesung vor ${d} Tagen` : '';
  });

  protected readonly tiles = computed(() =>
    METERS.map((m) => {
      const list = this.svc.readings()[m.id] ?? [];
      const last = list[list.length - 1];
      const y = perYear(list);
      return {
        ...m,
        stand: last ? `${fmt(last.state, m.decimals)} ${m.unit}` : '–',
        when: last ? `Abgelesen ${date(last.t)}` : 'Noch nicht abgelesen',
        year: y ? `≈ ${fmt(y.value, m.unit === 'kWh' ? 0 : 1)} ${m.unit}/Jahr` : '',
        yearCost: y ? `${fmt(y.value * unitPrice(m, this.svc.costs()), 0)} €` : '',
      };
    }),
  );

  /**
   * Erwartete Abrechnung fuers laufende Jahr als Rechnung: Vorauszahlung minus Verbrauch je Zaehler minus feste Kosten.
   * Darueber zwei gleich lange Balken, bezahlt gegen Kosten; die Luecke ist Guthaben oder Nachzahlung.
   */
  protected readonly forecast = computed(() => {
    const c = this.svc.costs();
    const month = new Date().getMonth() + 1;
    const b = bill(METERS, this.svc.readings(), c, this.year, month);
    if (!b) return null;
    const gain = b.balance >= 0;
    const scale = Math.max(b.prepaid, b.cost) / 100;
    const part = (kind: BillLine['kind']) =>
      b.lines.filter((l) => l.kind === kind).reduce((a, l) => a + l.cost, 0);
    const posts = c.fixed.length;
    return {
      year: this.year,
      gain,
      result: `≈ ${fmt(Math.abs(b.balance), 0)} €`,
      prepaid: `${fmt(b.prepaid, 0)} €`,
      cost: `${fmt(b.cost, 0)} €`,
      paidBar: [
        { kind: 'paid', w: b.prepaid / scale },
        ...(gain ? [] : [{ kind: 'loss', w: -b.balance / scale }]),
      ],
      costBar: [
        { kind: 'heat', w: part('heat') / scale },
        { kind: 'water', w: part('water') / scale },
        { kind: 'fixed', w: b.fixed / scale },
        ...(gain ? [{ kind: 'gain', w: b.balance / scale }] : []),
      ].filter((p) => p.w > 0),
      lines: [
        {
          sign: '',
          kind: 'paid',
          name: 'Vorauszahlung',
          detail: rateText(b.rates),
          value: `${fmt(b.prepaid, 0)} €`,
        },
        ...b.lines.map((l) => ({
          sign: '−',
          kind: l.kind,
          name: l.name,
          value: `${fmt(l.cost, 0)} €`,
          detail: `≈ ${fmt(l.amount, l.amount < 10 ? 1 : 0)} ${l.unit} × ${l.price < 1 ? `${fmt(l.price * 100, 0)} ct` : `${fmt(l.price, 2)} €`}`,
        })),
        ...(posts
          ? [
              {
                sign: '−',
                kind: 'fixed',
                name: 'Feste Kosten',
                detail: `${posts} Posten`,
                value: `${fmt(b.fixed, 0)} €`,
              },
            ]
          : []),
      ],
      paidUntil: new Date().toLocaleDateString('de-DE', { month: 'long' }),
      paid: `${fmt(b.paid, 0)} €`,
      fit: `${fmt(b.fit, 0)} € / Monat`,
    };
  });

  protected readonly history = computed(() => {
    const meter = METERS.find((m) => m.id === this.shown());
    return meter
      ? buildHistory(meter, this.svc.readings()[meter.id] ?? [], this.svc.weather(), this.pick())
      : null;
  });

  protected val(e: Event) {
    return (e.target as HTMLInputElement).value;
  }

  protected lastText(m: Meter) {
    const list = this.svc.readings()[m.id] ?? [];
    const last = list[list.length - 1];
    return last ? `Zuletzt ${fmt(last.state, m.decimals)}` : '';
  }

  protected openForm(dlg: HTMLDialogElement, form: HTMLFormElement) {
    form.reset();
    this.showRare.set(false);
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    (form.elements.namedItem('date') as HTMLInputElement).value = today;
    this.lastDate = today;
    this.readDate.set(this.dayText(today));
    dlg.showModal();
    dlg.querySelector('.dialog-body')?.scrollTo(0, 0);
  }

  private lastDate = '';

  private dayText(iso: string) {
    const [y, m, d] = iso.split('-').map(Number);
    const day = new Date(y, m - 1, d);
    return day.toDateString() === new Date().toDateString()
      ? 'Heute'
      : day.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  /** „Zuruecksetzen“ im iOS-Datumsrad leert das Feld, dann gilt der letzte Tag weiter. */
  protected onDate(e: Event) {
    const input = e.target as HTMLInputElement;
    if (!input.value) {
      input.value = this.lastDate;
      return;
    }
    this.lastDate = input.value;
    this.readDate.set(this.dayText(input.value));
  }

  /** Am Desktop oeffnet ein Klick aufs Feld den Kalender sonst nur ueber dessen kleines Symbol. */
  protected showPicker(e: Event) {
    try {
      (e.target as HTMLInputElement).showPicker?.();
    } catch {
      /* iOS oeffnet ihn selbst */
    }
  }

  protected monthText(from: string) {
    const [y, m] = from.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  }

  protected toggleItem(i: number) {
    this.openItem.update((o) => (o === i ? null : i));
  }

  protected stepPersons(by: number) {
    this.update((c) => (c.persons = Math.max(1, c.persons + by)));
  }

  protected toggle(id: string) {
    this.selected.update((s) => (s === id && !this.wide ? null : id));
    this.pick.set(null);
  }

  protected async submit(dlg: HTMLDialogElement, form: HTMLFormElement) {
    const data = new FormData(form);
    const [y, mo, d] = String(data.get('date')).split('-').map(Number);
    const values: Record<string, number> = {};
    for (const m of METERS) {
      const v = num(String(data.get(m.id) ?? ''));
      if (!Number.isNaN(v)) values[m.id] = v;
    }
    if (!y || !Object.keys(values).length) return;
    const day = new Date(y, mo - 1, d, 12).getTime();
    for (const m of METERS) {
      if (values[m.id] === undefined) continue;
      const doubt = implausible(this.svc.readings()[m.id] ?? [], day, values[m.id]);
      if (
        doubt === 'lower' &&
        !confirm(
          `${m.name}: ${fmt(values[m.id], m.decimals)} ${m.unit} ist weniger als der Stand davor. Wurde der Zähler getauscht?`,
        )
      )
        return;
      if (
        doubt === 'jump' &&
        !confirm(
          `${m.name}: ${fmt(values[m.id], m.decimals)} ${m.unit} wäre ungewöhnlich viel Verbrauch. Trotzdem speichern?`,
        )
      )
        return;
    }
    this.saving.set(true);
    try {
      await this.svc.save(new Date(y, mo - 1, d), values);
      dlg.close();
    } catch (e) {
      this.ha.fail(e);
    } finally {
      this.saving.set(false);
    }
  }

  protected remove(meter: Meter, t: number) {
    if (confirm(`Ablesung vom ${date(t)} löschen?`))
      this.svc.remove(meter, t).catch((e) => this.ha.fail(e));
  }

  /** Bewusst ohne Rueckgabewert: gibt ein Listener false zurueck, ruft Angular preventDefault auf (Aufklappen und Absenden gehen dann nicht). */
  protected closeOnBackdrop(e: Event, dlg: HTMLDialogElement) {
    if (e.target === dlg) dlg.close();
  }

  protected openCosts(dlg: HTMLDialogElement) {
    this.draft.set(structuredClone(this.svc.costs()));
    this.openItem.set(null);
    dlg.showModal();
    dlg.querySelector('.dialog-body')?.scrollTo(0, 0);
  }

  private update(fn: (c: CostSettings) => void) {
    const c = structuredClone(this.draft()!);
    fn(c);
    this.draft.set(c);
  }

  protected setBasis(v: string) {
    this.update((c) => (c.basis = v));
  }

  protected patch(key: 'waterPrice' | 'sewagePrice' | 'heatPrice', raw: string) {
    const v = num(raw);
    if (!Number.isNaN(v)) this.update((c) => (c[key] = v));
  }

  protected editFixed(i: number, key: 'name' | 'perYear' | 'perPerson', v: string | boolean) {
    this.update((c) => {
      const f = c.fixed[i];
      if (key === 'name') f.name = String(v);
      else if (key === 'perPerson') f.perPerson = !!v;
      else if (!Number.isNaN(num(String(v)))) f.perYear = num(String(v));
    });
  }

  protected addFixed() {
    this.update((c) => c.fixed.push({ name: 'Neuer Posten', perYear: 0 }));
    this.openItem.set(this.draft()!.fixed.length - 1);
  }

  protected removeFixed(i: number) {
    this.update((c) => c.fixed.splice(i, 1));
    this.openItem.set(null);
  }

  protected editPrepay(i: number, key: 'from' | 'amount', v: string) {
    this.update((c) => {
      if (key === 'from') {
        if (v) c.prepayments[i].from = v;
      } else if (!Number.isNaN(num(v))) c.prepayments[i].amount = num(v);
    });
  }

  protected addPrepay() {
    const d = new Date();
    const last = this.draft()!.prepayments.at(-1)?.amount ?? 0;
    this.update((c) =>
      c.prepayments.push({
        from: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        amount: last,
      }),
    );
  }

  protected removePrepay(i: number) {
    this.update((c) => c.prepayments.splice(i, 1));
  }

  protected async saveCosts(dlg: HTMLDialogElement) {
    const c = this.draft()!;
    this.saving.set(true);
    try {
      await this.svc.saveCosts({
        ...c,
        prepayments: [...c.prepayments].sort((a, b) => a.from.localeCompare(b.from)),
      });
      dlg.close();
    } catch (e) {
      this.ha.fail(e);
    } finally {
      this.saving.set(false);
    }
  }
}
