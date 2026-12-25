import { Injectable, inject } from '@angular/core';
import { CarRun } from '../../../core/config';
import { DataService } from '../../../core/data.service';
import { HassService } from '../../../core/hass.service';
import { runLeft } from './car.calc';

/** Restzeit von Klima, Enteisen und Sitzen, aus dem Endzeitpunkt des Autos oder der festen Dauer */
@Injectable({ providedIn: 'root' })
export class CarRunService {
  private readonly ha = inject(HassService);
  private readonly data = inject(DataService);

  of(id: string, run: CarRun | undefined) {
    const end = run?.end ? Date.parse(this.ha.value(run.end)) : NaN;
    return runLeft(Date.parse(this.ha.entity(id)?.last_changed ?? ''), this.data.now().getTime(), run?.minutes, end);
  }
}
