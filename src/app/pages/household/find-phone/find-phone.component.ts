import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { PEOPLE, PHONES } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { IconComponent } from '../../../shared/components/icon/icon.component';

/** Handy suchen als kleine Knoepfe im Kopf der Haushalt-Seite; wer unterwegs ist, hat das Symbol dafuer am Knopf. */
@Component({
  selector: 'wd-find-phone',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  templateUrl: './find-phone.component.html',
  styleUrl: './find-phone.component.scss',
})
export class FindPhoneComponent {
  private readonly ha = inject(HassService);
  protected readonly ringing = signal('');
  // PHONES fuellt erst die private Konfiguration nach der Anmeldung: ready() macht die Liste davon abhaengig
  protected readonly phones = computed(() => (this.ha.ready() ? PHONES : []).map((p) => {
    const person = PEOPLE.find((x) => x.name === p.name);
    return { ...p, away: !!person && this.ha.available(person.entity) && this.ha.value(person.entity) !== 'home' };
  }));

  /** Kritischer Hinweis: toent auch im Lautlos-Modus, wenn er in der HA-App erlaubt ist. */
  protected ring(p: (typeof PHONES)[number]) {
    this.ringing.set(p.name);
    setTimeout(() => this.ringing.set(''), 8000);
    void this.ha.call('notify', p.service, undefined, {
      title: 'Handy suchen', message: 'Hier bin ich',
      data: { push: { sound: { name: 'default', critical: 1, volume: 1.0 } } },
    });
  }
}
