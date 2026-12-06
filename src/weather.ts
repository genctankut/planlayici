export interface Weather {
  temp: number;
  max: number;
  min: number;
  rain: number;
  code: number;
}

export async function fetchWeather(lat: number, lon: number): Promise<Weather> {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1`;
  const r = await fetch(u);
  if (!r.ok) throw new Error('hava');
  const j = await r.json();
  return {
    temp: Math.round(j.current.temperature_2m),
    code: j.current.weather_code,
    max: Math.round(j.daily.temperature_2m_max[0]),
    min: Math.round(j.daily.temperature_2m_min[0]),
    rain: j.daily.precipitation_probability_max[0] ?? 0
  };
}

export function describeCode(c: number): string {
  if (c === 0) return 'Açık';
  if (c <= 2) return 'Az bulutlu';
  if (c === 3) return 'Bulutlu';
  if (c <= 48) return 'Sisli';
  if (c <= 57) return 'Çisenti';
  if (c <= 67) return 'Yağmurlu';
  if (c <= 77) return 'Karlı';
  if (c <= 82) return 'Sağanak';
  if (c <= 86) return 'Kar sağanağı';
  return 'Fırtına';
}

export interface DayWeather { max: number; min: number; code: number; }

// Günlük tahmin (16 gün). Tek istek, sayfa boyunca saklanır. Hata olursa boş döner.
let dailyCache: { key: string; p: Promise<Record<string, DayWeather>> } | null = null;
export function fetchDaily(lat: number, lon: number): Promise<Record<string, DayWeather>> {
  const key = `${lat},${lon},${new Date().toDateString()}`;
  if (dailyCache?.key === key) return dailyCache.p;
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Europe%2FIstanbul&forecast_days=16`;
  const p = fetch(u)
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      const out: Record<string, DayWeather> = {};
      const d = j?.daily;
      if (!d?.time) return out;
      d.time.forEach((t: string, i: number) => {
        if (d.temperature_2m_max[i] == null) return;
        out[t] = { max: Math.round(d.temperature_2m_max[i]), min: Math.round(d.temperature_2m_min[i]), code: d.weather_code[i] };
      });
      return out;
    })
    .catch(() => ({}));
  dailyCache = { key, p };
  return p;
}

export function weatherEmoji(c: number): string {
  if (c === 0) return '☀️';
  if (c <= 2) return '🌤️';
  if (c === 3) return '☁️';
  if (c <= 48) return '🌫️';
  if (c <= 67) return '🌧️';
  if (c <= 77) return '❄️';
  if (c <= 82) return '🌦️';
  if (c <= 86) return '🌨️';
  return '⛈️';
}
