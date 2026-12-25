import { ChangeDetectionStrategy, Component, ViewEncapsulation, inject, signal } from '@angular/core';
import { JumpService } from '../../core/jump.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { AutomationSettingsComponent } from './automation-settings/automation-settings.component';
import { BatterySettingsComponent } from './battery-settings/battery-settings.component';
import { HistorySettingsComponent } from './history-settings/history-settings.component';
import { NetworkSettingsComponent } from './network-settings/network-settings.component';
import { PowerSettingsComponent } from './power-settings/power-settings.component';
import { SegDragDirective } from '../../shared/directives/seg-drag.directive';

type Section = 'automations' | 'network' | 'batteries' | 'power' | 'history';

const SECTIONS: { id: Section; label: string; icon: string }[] = [
  { id: 'automations', label: 'Automationen', icon: 'gear' },
  { id: 'network', label: 'Netzwerk', icon: 'wifi' },
  { id: 'batteries', label: 'Batterien', icon: 'battery' },
  { id: 'power', label: 'Strom', icon: 'bolt' },
  { id: 'history', label: 'Verlauf', icon: 'clock' },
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
  imports: [IconComponent, AutomationSettingsComponent, BatterySettingsComponent, HistorySettingsComponent, NetworkSettingsComponent, PowerSettingsComponent, SegDragDirective],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.scss',
})
export class SettingsComponent {
  protected readonly sections = SECTIONS;
  private readonly target = inject(JumpService).target();
  /** Von einem Hinweis aus geoeffnet (Batterie schwach): gleich der passende Bereich */
  protected readonly section = signal<Section>(SECTIONS.find((s) => s.id === this.target)?.id ?? 'automations');
}
