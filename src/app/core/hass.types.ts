/** Minimaler Ausschnitt des `hass`-Objekts, das Home Assistant an Custom Panels uebergibt. */
export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_changed: string;
  last_updated: string;
  last_reported?: string;
  /** Wer es geschaltet hat; ohne `user_id` war es eine Automation oder ein Taster */
  context?: { user_id?: string | null };
}

export interface HassConnection {
  readonly connected?: boolean;
  subscribeMessage<T>(callback: (msg: T) => void, message: Record<string, unknown>): Promise<() => void>;
  sendMessagePromise<T>(message: Record<string, unknown>): Promise<T>;
}

export interface Hass {
  states: Record<string, HassEntity>;
  user?: { name: string };
  themes?: { darkMode?: boolean };
  language?: string;
  connection: HassConnection;
  callService(domain: string, service: string, data?: Record<string, unknown>, target?: Record<string, unknown>): Promise<unknown>;
  callApi<T>(method: 'GET' | 'POST', path: string, data?: Record<string, unknown>): Promise<T>;
}

export interface ForecastDay {
  datetime: string;
  condition: string;
  temperature: number;
  templow?: number;
  precipitation?: number;
  wind_speed?: number;
  wind_bearing?: number;
  humidity?: number;
  precipitation_probability?: number;
}

export interface CalendarEvent {
  summary: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
}
