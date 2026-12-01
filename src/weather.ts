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
