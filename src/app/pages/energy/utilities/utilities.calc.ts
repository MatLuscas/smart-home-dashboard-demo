import { HEATING_WEATHER, Meter } from '../../../core/config';
import { MonthBar, MonthWeather, Reading, monthly } from '../../../core/meters.calc';

export const fmt = (v: number, d: number) =>
  v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
export const date = (t: number) =>
  new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** Verlauf eines Zaehlers: Tabelle, Diagramme und der Vergleich fuer den angetippten Monat. */
export function buildHistory(
  meter: Meter,
  list: Reading[],
  weather: Record<string, MonthWeather>,
  pickedMonth: number | null,
) {
  const rows = list.map((r, i) => {
    const prev = list[i - 1];
    const used = prev ? r.sum - prev.sum : null;
    const days = prev ? (r.t - prev.t) / 86_400_000 : 0;
    return {
      t: r.t,
      date: date(r.t),
      stand: fmt(r.state, meter.decimals),
      used: used === null ? '–' : `${fmt(used, meter.decimals)} ${meter.unit}`,
      perDay:
        used === null || !days
          ? '–'
          : meter.unit === 'kWh'
            ? `${fmt(used / days, 1)} kWh`
            : `${fmt((used / days) * 1000, 0)} l`,
    };
  });
  const heat = meter.kind === 'heat';
  const months = monthly(list, 24);
  const scale = <T extends { value: number; text: string }>(items: T[]) => {
    const max = Math.max(...items.map((i) => i.value), 0) || 1;
    return items.map((i) => ({ ...i, pct: i.value > 0 ? Math.max((i.value / max) * 100, 2) : 0 }));
  };
  // Wasser als Liter pro Tag: Monate sind verschieden lang, das saehe sonst nach Unterschieden aus, die keine sind
  const charts = !months.length
    ? []
    : [
        {
          label: heat ? 'Verbrauch pro Monat' : `${meter.name} pro Tag`,
          info: 'Zwischen zwei Ablesungen gleichmäßig auf die Tage verteilt. Heller: Abstand über 45 Tage, also nur grob.',
          bars: scale(
            months.map((m) =>
              heat
                ? { value: m.value, text: `${fmt(m.value, 0)} kWh` }
                : {
                    value: (m.value / m.days) * 1000,
                    text: `${fmt((m.value / m.days) * 1000, 0)} l/Tag`,
                  },
            ),
          ),
        },
      ];
  const hasWeather = heat && months.some((m) => weather[m.key]);
  if (hasWeather) {
    charts.push(
      {
        label: 'Heizgradtage',
        info: `Wie kalt ein Monat war: je Tag die Grad unter ${HEATING_WEATHER.heatingLimit} °C. Wetterdaten von Open-Meteo.`,
        bars: scale(
          months.map((m) => {
            const w = weather[m.key];
            return w
              ? { value: w.hdd, text: `${fmt(w.hdd, 0)} · Ø ${fmt(w.mean, 1)} °C` }
              : { value: 0, text: '–' };
          }),
        ),
      },
      {
        label: 'kWh je Heizgradtag',
        info: 'Verbrauch ohne den Einfluss des Wetters. Steigt der Wert, lag es nicht an der Kälte.',
        // Im Sommer ist der Wert nur Rauschen aus sehr kleinen Zahlen, bei grob verteilten Monaten gar nicht aussagekraeftig
        bars: scale(
          months.map((m) => {
            const w = weather[m.key];
            return w && w.hdd >= 40 && !m.rough
              ? { value: m.value / w.hdd, text: fmt(m.value / w.hdd, 1) }
              : { value: 0, text: '–' };
          }),
        ),
      },
    );
  }
  const pickIndex = Math.min(pickedMonth ?? months.length - 1, months.length - 1);
  const pick = months[pickIndex];
  // Vorjahresmonat und die letzten 12 Monate gegen die 12 davor, bei Wasser in Litern pro Tag wie im Diagramm
  const amount = (m: MonthBar) => (heat ? m.value : (m.value / m.days) * 1000);
  const show = (v: number) => (heat ? `${fmt(v, 0)} kWh` : `${fmt(v, 0)} l/Tag`);
  const change = (now: number, then: number) =>
    then > 0 ? ` (${now >= then ? '+' : '−'}${fmt(Math.abs(now / then - 1) * 100, 0)} %)` : '';
  const before = months[pickIndex - 12];
  const compare = before
    ? `Vorjahr: ${show(amount(before))}${before.rough ? ' grob' : ''}${change(amount(pick), amount(before))}` +
      (heat && weather[before.key] ? ` bei Ø ${fmt(weather[before.key].mean, 1)} °C` : '')
    : 'Vorjahr: keine Daten';
  const total = (part: MonthBar[]) =>
    heat
      ? part.reduce((a, m) => a + m.value, 0)
      : (part.reduce((a, m) => a + m.value, 0) / part.reduce((a, m) => a + m.days, 0)) * 1000;
  const yearly =
    months.length >= 24
      ? `Letzte 12 Monate: ${show(total(months.slice(-12)))}, 12 Monate davor: ${show(total(months.slice(-24, -12)))}${months.slice(-24, -12).some((m) => m.rough) ? ' grob' : ''}${change(total(months.slice(-12)), total(months.slice(-24, -12)))}`
      : '';
  const years: { year: string; count: number }[] = [];
  for (const m of months) {
    const year = m.key.slice(0, 4);
    if (years.at(-1)?.year === year) years.at(-1)!.count++;
    else years.push({ year, count: 1 });
  }
  return { meter, rows: rows.reverse(), charts, months, years, pickIndex, pick, compare, yearly };
}
