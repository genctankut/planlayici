import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { useStore } from '../store';
import { today } from '../dates';
import { hm, isTodayIso, WORK } from '../today';
import { Icon } from './Icon';

interface Note {
  id: string;
  day: string;
  kind: 'is' | 'kisisel';
  body: string;
  sent_task_id: string | null;
  done_at: string | null;
  created_at: string;
}

// Yapılacak gibi görünen satırları işaretle (Claude sınıflandırması gelene kadar basit kural)
const TODO_HINT = /\b(yarın|bugün|ara|al|gönder|yap|sor|hazırla|kontrol|bitir|öde|pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar|\d{1,2}[:.]\d{2})\b/i;

// Bugünün günlük not defteri: İş / Kişisel, her satır tek dokunuşla Inbox'a atılır.
export function Notebook({ day }: { day?: string } = {}) {
  const d = day || today();
  const { add, tasks } = useStore();
  const [kind, setKind] = useState<'is' | 'kisisel'>('is');
  const [notes, setNotes] = useState<Note[]>([]);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('plan_notes').select('*').eq('day', d).order('created_at');
    if (error) setErr(error.message);
    else setNotes((data || []) as Note[]);
  }, [d]);
  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    setText('');
    const { data, error } = await supabase
      .from('plan_notes')
      .insert(lines.map((body) => ({ body, kind, day: d })))
      .select();
    if (error) return setErr(error.message);
    setNotes((n) => [...n, ...((data || []) as Note[])]);
  };

  const toInbox = async (n: Note) => {
    const t = await add({ title: n.body, bucket: 'inbox', area: n.kind === 'is' ? WORK : null });
    if (!t) return;
    setNotes((ns) => ns.map((x) => (x.id === n.id ? { ...x, sent_task_id: t.id } : x)));
    await supabase.from('plan_notes').update({ sent_task_id: t.id }).eq('id', n.id);
  };

  const toggleDone = async (n: Note) => {
    const done_at = n.done_at ? null : new Date().toISOString();
    setNotes((ns) => ns.map((x) => (x.id === n.id ? { ...x, done_at } : x)));
    const { error } = await supabase.from('plan_notes').update({ done_at }).eq('id', n.id);
    if (error) {
      setErr(error.message);
      setNotes((ns) => ns.map((x) => (x.id === n.id ? { ...x, done_at: n.done_at } : x)));
    }
  };

  // Açık notlar üstte, tamamlananlar altta (üstü çizili).
  const list = notes.filter((n) => n.kind === kind).sort((a, b) => Number(!!a.done_at) - Number(!!b.done_at));
  const doneCount = list.filter((n) => n.done_at).length;
  const sentToday = tasks
    .filter((t) => t.bucket === 'inbox' && t.source === 'app' && isTodayIso(t.created_at))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  return (
    <section className="bpanel bnotebook" aria-label="Günlük not defteri">
      <h2 className="bpanel-h">Günlük not defteri</h2>
      <div className="btabs" role="tablist">
        <button type="button" role="tab" aria-selected={kind === 'is'} className={'btab' + (kind === 'is' ? ' is-on' : '')} onClick={() => setKind('is')}>İş notları</button>
        <button type="button" role="tab" aria-selected={kind === 'kisisel'} className={'btab' + (kind === 'kisisel' ? ' is-on' : '')} onClick={() => setKind('kisisel')}>Kişisel</button>
      </div>
      {err && <p className="error">{err}</p>}
      <div className="bnotes">
        {list.length === 0 && <p className="muted small">{d === today() ? 'Bugün' : 'Bu gün'} henüz not yok.</p>}
        {doneCount > 0 && <p className="muted small">{list.length - doneCount} açık, {doneCount} tamamlandı</p>}
        {list.map((n) => {
          const done = !!n.done_at;
          const sent = !!n.sent_task_id;
          const hint = !sent && !done && TODO_HINT.test(n.body);
          return (
            <div key={n.id} className={'bline' + (done ? ' is-done' : sent ? ' is-sent' : hint ? ' is-hint' : '')}>
              <button
                type="button"
                className={'bline-chk' + (done ? ' is-on' : '')}
                aria-pressed={done}
                aria-label={done ? 'Tamamlandı, geri al' : 'Tamamlandı işaretle'}
                title={done ? 'Geri al' : 'Tamamlandı'}
                onClick={() => toggleDone(n)}
              >
                {done && <Icon name="check" size={13} />}
              </button>
              <span className="bline-ts">{hm(n.created_at)}</span>
              <span className="bline-tx">
                {n.body}
                {hint && <span className="bline-tag">Yapılacak gibi görünüyor</span>}
              </span>
              {done ? null : sent ? (
                <span className="bline-ok"><Icon name="check" size={13} /> Inbox'ta</span>
              ) : (
                <button type="button" className="bline-go" onClick={() => toInbox(n)}>Inbox'a at <Icon name="right" size={13} /></button>
              )}
            </div>
          );
        })}
      </div>
      <div className="bcomposer">
        <textarea
          className="field"
          rows={3}
          placeholder="Toplantıda ya da çalışırken not al. Enter yeni satır, Ctrl+Enter kaydet."
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              save();
            }
          }}
          aria-label="Not yaz"
        />
        <div className="row-between">
          <span className="muted small">Her satır ayrı not olur.</span>
          <button type="button" className="btn btn-ghost bbtn-sm" disabled={!text.trim()} onClick={save}>Kaydet</button>
        </div>
      </div>
      <div className="binbox">
        <h3 className="bpanel-h">Bugün Inbox'a gidenler <span className="bpanel-n">{sentToday.length}</span></h3>
        {sentToday.slice(0, 8).map((t) => <div key={t.id} className="binbox-item ellipsis">{t.title}</div>)}
      </div>
    </section>
  );
}
