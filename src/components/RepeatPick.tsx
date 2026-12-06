import { useEffect, useState } from 'react';
import { DAY_SHORT } from '../dates';
import { weeklyRule } from '../recurrence';

// Tekrar seçici: Her gün · Haftanın günleri · Ayın günü (1–31 ya da son gün) · Her yıl (gün + ay).
// Seçim tamamlanınca rrule verir, eksikse null.
type Mode = 'hafta' | 'ay' | 'yil' | 'gun';
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

export function RepeatPick({ onChange }: { onChange: (rrule: string | null) => void }) {
  const [mode, setMode] = useState<Mode>('hafta');
  const [days, setDays] = useState<number[]>([]);
  const [md, setMd] = useState(1); // -1 = ayın son günü
  const [mon, setMon] = useState(new Date().getMonth() + 1);

  useEffect(() => {
    if (mode === 'gun') onChange('FREQ=DAILY');
    else if (mode === 'hafta') onChange(days.length ? weeklyRule(days) : null);
    else if (mode === 'ay') onChange(`FREQ=MONTHLY;BYMONTHDAY=${md}`);
    else onChange(`FREQ=YEARLY;BYMONTH=${mon};BYMONTHDAY=${Math.max(1, md)}`);
  }, [mode, days, md, mon]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="rpick">
      <div className="chips">
        {([['gun', 'Her gün'], ['hafta', 'Haftalık'], ['ay', 'Aylık'], ['yil', 'Yıllık']] as [Mode, string][]).map(([k, l]) => (
          <button key={k} type="button" className={'pill pill-sm' + (mode === k ? ' is-on' : '')} onClick={() => setMode(k)}>{l}</button>
        ))}
      </div>
      {mode === 'hafta' && (
        <div className="chips">
          {DAY_SHORT.map((d, i) => (
            <button key={d} type="button" className={'pill pill-sm' + (days.includes(i) ? ' is-on' : '')}
              onClick={() => setDays((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]))}>{d}</button>
          ))}
        </div>
      )}
      {mode === 'ay' && (
        <label className="rpick-row">Her ayın
          <select className="field" value={md} onChange={(e) => setMd(Number(e.target.value))}>
            {Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}.</option>)}
            <option value={-1}>son</option>
          </select>
          günü
        </label>
      )}
      {mode === 'yil' && (
        <label className="rpick-row">Her yıl
          <select className="field" value={Math.max(1, md)} onChange={(e) => setMd(Number(e.target.value))}>
            {Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
          </select>
          <select className="field" value={mon} onChange={(e) => setMon(Number(e.target.value))}>
            {AYLAR.map((a, i) => <option key={a} value={i + 1}>{a}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}
