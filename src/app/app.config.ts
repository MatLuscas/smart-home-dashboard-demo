import { ApplicationConfig, provideBrowserGlobalErrorListeners, provideZonelessChangeDetection } from '@angular/core';
import { environment } from '../environments/environment';
import { HassBackend } from './core/backend/hass-backend';
import { HomeAssistantBackend } from './core/backend/home-assistant.backend';
import { DemoBackend } from './demo/demo.backend';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    { provide: HassBackend, useClass: environment.demo ? DemoBackend : HomeAssistantBackend },
  ],
};
