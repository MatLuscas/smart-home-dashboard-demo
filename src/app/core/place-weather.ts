import { weatherIcon, WEATHER_TEXT } from './data.service';

/** WMO-Wettercode von Open-Meteo als HA-Zustand, damit Symbol und Text wie beim Wetter zu Hause entstehen */
export function conditionOf(code: number, day: boolean): string {
  if (code === 0) return day ? 'sunny' : 'clear-night';
  if (code <= 2) return 'partlycloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 95) return 'lightning-rainy';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snowy';
  if (code === 66 || code === 67) return 'snowy-rainy';
  if (code >= 82) return 'pouring';
  return 'rainy';
}

export interface PlaceWeather {
  temp: number; text: string; icon: string; hi: number; lo: number;
  hours: { time: string; icon: string; temp: number; rain: string }[];
}

interface Response {
  current: { temperature_2m: number; weather_code: number; is_day: number };
  daily: { temperature_2m_max: number[]; temperature_2m_min: number[] };
  hourly: { time: number[]; temperature_2m: number[]; precipitation_probability: number[]; weather_code: number[]; is_day: number[] };
}

/** Wetter an einem Ort von Open-Meteo: jetzt, Hoch und Tief heute und die naechsten 24 Stunden */
export async function loadPlaceWeather(latitude: number, longitude: number, now = Date.now()): Promise<PlaceWeather> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code,is_day`
    + '&hourly=temperature_2m,precipitation_probability,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&forecast_days=2&timezone=auto&timeformat=unixtime';
  const r = (await (await fetch(url)).json()) as Response;
  const cond = conditionOf(r.current.weather_code, !!r.current.is_day);
  const from = now - 3600_000;
  const hours = r.hourly.time.map((t, i) => ({ t: t * 1000, i })).filter((h) => h.t >= from).slice(0, 24).map(({ t, i }) => ({
    time: String(new Date(t).getHours()), icon: weatherIcon(conditionOf(r.hourly.weather_code[i], !!r.hourly.is_day[i])),
    temp: Math.round(r.hourly.temperature_2m[i]), rain: r.hourly.precipitation_probability[i] >= 10 ? `${r.hourly.precipitation_probability[i]} %` : '',
  }));
  return {
    temp: Math.round(r.current.temperature_2m), text: WEATHER_TEXT[cond] ?? cond, icon: weatherIcon(cond),
    hi: Math.round(r.daily.temperature_2m_max[0]), lo: Math.round(r.daily.temperature_2m_min[0]), hours,
  };
}
