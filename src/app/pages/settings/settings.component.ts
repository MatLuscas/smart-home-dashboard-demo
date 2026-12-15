import { ChangeDetectionStrategy, Component, ViewEncapsulation, inject, signal } from '@angular/core';
import { JumpService } from '../../core/jump.service';
import { AutomationSettingsComponent } from './automation-settings/automation-settings.component';
import { BatterySettingsComponent } from './battery-settings/battery-settings.component';
import { HistorySettingsComponent } from './history-settings/history-settings.component';
import { NetworkSettingsComponent } from './network-settings/network-settings.component';
import { PowerSettingsComponent } from './power-settings/power-settings.component';

type Section = 'automations' | 'network' | 'batteries' | 'power' | 'history';

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'automations', label: 'Automationen' },
  { id: 'network', label: 'Netzwerk' },
  { id: 'batteries', label: 'Batterien' },
  { id: 'power', label: 'Strom' },
  { id: 'history', label: 'Verlauf' },
];

/**
 * Einstellungen, fuenf Bereiche: Automatiken nach Thema, Netzwerk mit Speedtest und Geraeten, Batterien, Strom (Gelerntes
 * und freie Profile), Verlauf.
 * Breit fuellt jeder Bereich den Bildschirm und scrollt in sich, am Handy scrollt die Seite.
 */
@Component({
  selector: 'wd-settings',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AutomationSettingsComponent, BatterySettingsComponent, HistorySettingsComponent, NetworkSettingsComponent, PowerSettingsComponent],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss',
})
export class SettingsComponent {
  protected readonly sections = SECTIONS;
  private readonly target = inject(JumpService).target();
  /** Von einem Hinweis aus geoeffnet (Batterie schwach): gleich der passende Bereich */
  protected readonly section = signal<Section>(SECTIONS.find((s) => s.id === this.target)?.id ?? 'automations');
}
