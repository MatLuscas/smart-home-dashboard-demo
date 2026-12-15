import { Injectable, computed, inject } from '@angular/core';
import { PEOPLE } from './config';
import { HassService } from './hass.service';

/** Wer gerade am Dashboard sitzt: die Person in HA, die zum angemeldeten Benutzer gehoert (Attribut user_id). */
@Injectable({ providedIn: 'root' })
export class MeService {
  private readonly ha = inject(HassService);

  readonly person = computed(() => PEOPLE.find((p) => !!this.ha.userId() && this.ha.entity(p.entity)?.attributes['user_id'] === this.ha.userId()));
  readonly home = computed(() => {
    const me = this.person();
    return !!me && this.ha.value(me.entity) === 'home';
  });
}
