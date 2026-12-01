import { useEffect, useState } from 'react';
import { describeCode, fetchWeather, type Weather } from '../weather';
import { useStore } from '../store';

export function WeatherChip() {
  const { settings } = useStore();
  const [w, setW] = useState<Weather | null>(null);
  useEffect(() => {
    let alive = true;
    fetchWeather(settings.weather_lat, settings.weather_lon)
      .then((x) => alive && setW(x))
      .catch(() => {});
    return () => { alive = false; };
  }, [settings.weather_lat, settings.weather_lon]);
  if (!w) return null;
  return (
    <div className="weather" aria-label={`${settings.weather_place} hava durumu`}>
      <span className="weather-temp">{w.temp}°</span>
      <span className="weather-text">
        {describeCode(w.code)} · {w.min}°/{w.max}°{w.rain >= 20 ? ` · yağmur %${w.rain}` : ''}
      </span>
    </div>
  );
}
