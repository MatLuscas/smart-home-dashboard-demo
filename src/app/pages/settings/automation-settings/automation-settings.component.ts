import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { AUTOMATION_GROUPS, AUTOMATION_KINDS, LIVE_ACTIVITIES, PHONES, VACATION, liveActivities, notifyOptOut } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { MeService } from '../../../core/me.service';
import { tempWord } from '../../../shared/components/device-dialog/light.calc';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { distribute, responsiveColumns } from '../../../shared/utils/columns';

/** Oben Besuch und Urlaub, darunter Automatiken nach Thema. Das Symbol zeigt, was ein Schalter tut, aus ist grau, ein Tipp auf den Namen erklaert ihn. Bei Nachrichten steht unter dem Namen, wer sie bekommt, aendern laesst es sich bei der Erklaerung. */
@Component({
  selector: 'wd-automation-settings',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  templateUrl: './automation-settings.component.html',
  styleUrl: './automation-settings.component.scss',
})
export class AutomationSettingsComponent {
  protected readonly ha = inject(HassService);
  private readonly me = inject(MeService);
  private readonly cols = responsiveColumns([700]);
  /** Aufgeklappte Erklaerung */
  protected readonly open = signal<string | null>(null);

  private readonly cards = computed(() => {
    const on = <T extends { entity: string }>(items: T[]) => items.filter((a) => this.ha.entity(a.entity)).map((a) => ({ ...a, on: this.ha.isOn(a.entity) }));
    const [mode, ...topics] = AUTOMATION_GROUPS;
    const [switches, ...below] = mode.sections;
    const modes = { modes: true as const, title: mode.title, items: on(switches.items).map((a) => ({ ...a, icon: a.entity === VACATION ? 'plane' : 'home' })) };
    // Die Urlaubs-Simulation steht nur da, solange sie wirkt
    const vacation = below.filter((x) => !x.needs || this.ha.isOn(x.needs)).map((x) => ({ title: 'Im Urlaub', icon: 'plane', sections: [{ items: x.items, kind: undefined, tone: x.kind }] }));
    const cards = [...vacation, ...topics].map((g) => {
      const sections = g.sections.map((x) => {
        const kind = x.kind ? AUTOMATION_KINDS[x.kind] : null;
        const tone = 'tone' in x ? x.tone : x.kind;
        const items = on(x.items).map((a) => {
          const who = x.kind === 'notify' ? this.recipients(a) : [];
          return { ...a, who, to: who.filter((p) => p.on).map((p) => p.name).join(', ') || 'Niemand' };
        });
        return { kind, icon: AUTOMATION_KINDS[tone ?? 'control'].icon, tone: AUTOMATION_KINDS[tone ?? 'control'].tone, items };
      }).filter((x) => x.items.length);
      const all = sections.flatMap((x) => x.items);
      return { modes: false as const, title: g.title, icon: g.icon, sections, active: all.filter((a) => a.on).length, total: all.length };
    }).filter((g) => g.total);
    return [modes, ...cards];
  });

  protected readonly columns = computed(() =>
    distribute(this.cards(), this.cols(), (g) => (g.modes ? 2 : 1 + (g.title === LIVE_CARD ? this.live().length + 1 : 0) + g.sections.reduce((n, x) => n + 1 + x.items.length + (x.items.some((a) => a.entity === this.open()) ? 1 : 0), 0))));

  protected readonly liveCard = LIVE_CARD;

  /** Was gerade als Live-Aktivitaet auf dem iPhone dessen steht, der das Dashboard offen hat */
  protected readonly live = computed(() => {
    const me = this.me.person();
    if (!me) return [];
    return (this.ha.value(liveActivities(me.name)) ?? '').split(',').filter(Boolean).map((tag) => {
      const known = LIVE_ACTIVITIES[tag];
      if (known) return { tag, ...known };
      const sensor = tag.startsWith('fenster_') ? `binary_sensor.${tag.slice('fenster_'.length)}` : '';
      const name = (this.ha.entity(sensor)?.attributes['friendly_name'] as string | undefined) ?? tag;
      return { tag, name, icon: sensor === 'binary_sensor.balkon_tur' ? 'door' : 'window' };
    });
  });

  /** Nimmt sie vom eigenen iPhone, bis sie fuer beide endet (Skript live_aktivitaet mit entfernen) */
  protected removeLive(tag: string) {
    const me = this.me.person();
    if (me) this.ha.call('script', 'live_aktivitaet', undefined, { tag, ende: true, nur: me.name.toLowerCase(), entfernen: true });
  }

  /** Wer die Nachricht bekommt: in HA steht je Person, welche Automationen sie nicht schicken */
  private recipients(a: { entity: string; also?: string[] }) {
    const keys = [a.entity, ...(a.also ?? [])].map((id) => this.ha.entity(id)?.attributes['id'] as string | undefined).filter((k): k is string => !!k);
    return PHONES.filter((p) => this.ha.entity(notifyOptOut(p.name))).map((p) => {
      const off = (this.ha.value(notifyOptOut(p.name)) ?? '').split(',').filter(Boolean);
      return { name: p.name, on: keys.some((k) => !off.includes(k)), keys, off };
    });
  }

  protected setRecipient(p: { name: string; on: boolean; keys: string[]; off: string[] }) {
    const next = p.on ? [...new Set([...p.off, ...p.keys])] : p.off.filter((k) => !p.keys.includes(k));
    this.ha.call('input_text', 'set_value', notifyOptOut(p.name), { value: next.join(',') });
  }

  /** Ein Schalter fuer mehrere Automationen: alle bekommen denselben Zustand, damit sie nicht auseinanderlaufen */
  protected toggle(a: { entity: string; also?: string[]; on: boolean }) {
    if (!a.also?.length) return this.ha.toggle(a.entity);
    return this.ha.call('automation', a.on ? 'turn_off' : 'turn_on', [a.entity, ...a.also]);
  }

  /** Regler fuer einen Weisston aus einem Zahlen-Helfer in Kelvin */
  protected whiteOf(entity: string) {
    const e = this.ha.entity(entity);
    if (!e) return null;
    const value = Number(e.state);
    return { min: Number(e.attributes['min']), max: Number(e.attributes['max']), step: Number(e.attributes['step'] ?? 100), value, word: warmWord(value) };
  }

  protected setWhite(entity: string, value: string) {
    this.ha.call('input_number', 'set_value', entity, { value: Number(value) });
  }

  protected toggleInfo(entity: string) {
    this.open.update((o) => (o === entity ? null : entity));
  }
}

const LIVE_CARD = 'Sperrbildschirm';

/** Im warmen Bereich reicht Warmweiss nicht: es sagt, wie orange es wird */
function warmWord(kelvin: number): string {
  return kelvin < 2500 ? 'Sehr warm' : kelvin < 3000 ? 'Warm' : tempWord(kelvin);
}
