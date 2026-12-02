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
  created_at: string;
}

// Yapılacak gibi görünen satırları işaretle (Claude sınıflandırması gelene kadar basit kural)
const TODO_HINT = /\b(yarın|bugün|ara|al|gönder|yap|sor|hazırla|kontrol|bitir|öde|pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar|\d{1,2}[:.]\d{2})\b/i;

// Bugünün günlük not defteri: İş / Kişisel, her satır tek dokunuşla Inbox'a atılır.
export function Notebook() {
  const { add, tasks } = useStore();
  const [kind, setKind] = useState<'is' | 'kisisel'>('is');
  const [notes, setNotes] = useState<Note[]>([]);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('plan_notes').select('*').eq('day', today()).order('created_at');
    if (error) setErr(error.message);
    else setNotes((data || []) as Note[]);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    setText('');
    const { data, error } = await supabase
      .from('plan_notes')
      .insert(lines.map((body) => ({ body, kind, day: today() })))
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

  const list = notes.filter((n) => n.kind === kind);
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
        {list.length === 0 && <p className="muted small">Bugün henüz not yok.</p>}
        {list.map((n) => {
          const sent = !!n.sent_task_id;
          const hint = !sent && TODO_HINT.test(n.body);
          return (
            <div key={n.id} className={'bline' + (sent ? ' is-sent' : hint ? ' is-hint' : '')}>
              <span className="bline-ts">{hm(n.created_at)}</span>
              <span className="bline-tx">
                {n.body}
                {hint && <span className="bline-tag">Yapılacak gibi görünüyor</span>}
              </span>
              {sent ? (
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
