import { useEffect, useRef, useState } from 'react';

// Excel gibi tablo: hücreler arasında ok/Tab/Enter ile gezilir, yazınca değişir, Excel'den kopyala-yapıştır,
// sağ tık (telefonda basılı tut) menüsüyle satır/sütun ekle-sil, sütun adını değiştir, sırala.
// Altta ve sağda hep bir boş satır/sütun durur: oraya yazınca tablo kendiliğinden büyür.
// rows[0] sütun başlıklarıdır. Kütüphane: jspreadsheet-ce (MIT), yalnızca tablo açılınca yüklenir.

const TR: Record<string, string> = {
  'Insert a new column before': 'Sola sütun ekle',
  'Insert a new column after': 'Sağa sütun ekle',
  'Delete selected columns': 'Seçili sütunları sil',
  'Rename this column': 'Sütun adını değiştir',
  'Order ascending': 'A → Z sırala',
  'Order descending': 'Z → A sırala',
  'Insert a new row before': 'Üstüne satır ekle',
  'Insert a new row after': 'Altına satır ekle',
  'Delete selected rows': 'Seçili satırları sil',
  'Copy': 'Kopyala',
  'Paste': 'Yapıştır',
  'Save as': 'Farklı kaydet',
  'About': 'Hakkında',
  'Column name': 'Sütun adı',
  'Are you sure to delete the selected rows?': 'Seçili satırlar silinsin mi?',
  'Are you sure to delete the selected columns?': 'Seçili sütunlar silinsin mi?',
  'No cells selected': 'Hücre seçilmedi',
  'Comments': 'Yorum',
  'Clear comments': 'Yorumu sil',
  'Merge the selected cells': 'Hücreleri birleştir'
};
const HIDE = new Set(['Save as', 'About', 'Kaydet', 'Farklı kaydet', 'Hakkında']);

const empty = (r: string[]) => r.every((c) => !String(c ?? '').trim());
function trim(rows: string[][]): string[][] {
  const r = rows.map((x) => x.map((c) => String(c ?? '')));
  while (r.length > 1 && empty(r[r.length - 1])) r.pop();
  // sondaki boş sütunlar (başlığı da boşsa) atılır
  let cols = Math.max(1, ...r.map((x) => x.length));
  while (cols > 1 && r.every((x) => !String(x[cols - 1] ?? '').trim())) cols--;
  return r.map((x) => Array.from({ length: cols }, (_, j) => x[j] ?? ''));
}

export function Sheet({ rows, onChange }: { rows: string[][]; onChange: (rows: string[][]) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const cb = useRef(onChange);
  cb.current = onChange;
  const [failed, setFailed] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wsRef = useRef<any>(null);
  const sel = useRef<[number, number, number, number] | null>(null);

  useEffect(() => {
    let dead = false;
    let el: HTMLDivElement | null = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let jss: any = null;
    (async () => {
      try {
        const [{ default: J }] = await Promise.all([
          import('jspreadsheet-ce'),
          import('jspreadsheet-ce/dist/jspreadsheet.css'),
          import('jsuites/dist/jsuites.css')
        ]);
        if (dead || !box.current) return;
        jss = J;
        J.setDictionary(TR);
        el = document.createElement('div');
        box.current.appendChild(el);
        const start = trim(rows.length ? rows : [['Sütun 1', 'Sütun 2', 'Sütun 3'], ['', '', '']]);
        const head = start[0];
        const data = start.slice(1).length ? start.slice(1) : [head.map(() => '')];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let ws: any = null;
        const sync = () => {
          if (!ws) return;
          const h = ws.getHeaders(true) as string[];
          const d = (ws.getData() as unknown[][]).map((r) => r.map((c) => String(c ?? '')));
          cb.current(trim([h.map((x) => String(x ?? '')), ...d]));
        };
        const narrow = window.matchMedia('(max-width: 760px)').matches;
        const sheets = J(el, {
          worksheets: [{
            data,
            columns: head.map((title) => ({ title: title || ' ', type: 'text', align: 'left', width: narrow ? 120 : 160, wrap: true })),
            minDimensions: [Math.max(3, head.length), 3],
            minSpareRows: 1,
            allowRenameColumn: true,
            columnSorting: true,
            columnDrag: true,
            rowDrag: true,
            wordWrap: true,
            tableOverflow: false
          }],
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          contextMenu: (_w: any, _x: any, _y: any, _e: any, items: any[]) =>
            (items || []).filter((i) => !i || !HIDE.has(i.title)),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          onselection: (_w: any, x1: number, y1: number, x2: number, y2: number) => { sel.current = [x1, y1, x2, y2]; },
          onafterchanges: sync,
          oninsertrow: sync,
          ondeleterow: sync,
          oninsertcolumn: sync,
          ondeletecolumn: sync,
          onchangeheader: sync,
          onmoverow: sync,
          onmovecolumn: sync,
          onsort: sync,
          onundo: sync,
          onredo: sync
        });
        ws = sheets[0];
        wsRef.current = ws;
      } catch {
        if (!dead) setFailed(true);
      }
    })();
    return () => {
      dead = true;
      try { if (el && jss) jss.destroy(el, true); } catch { /* yok */ }
      el?.remove();
    };
    // Tablo bir kere kurulur; sonraki değişiklikler tablonun kendi içinden gelir.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Excel'deki şerit gibi: seçili hücreye göre çalışır (telefonda basılı tutma menüsü olmadığı için).
  const act = (fn: (ws: any, x: number, y: number) => void) => () => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const ws = wsRef.current;
    if (!ws) return;
    const [x, y] = sel.current ?? [0, 0];
    fn(ws, Math.max(0, x), Math.max(0, y));
  };
  const tools: [string, () => void][] = [
    ['Altına satır', act((ws, _x, y) => ws.insertRow(1, y, false))],
    ['Sağa sütun', act((ws, x) => ws.insertColumn(1, x, false, [{ title: 'Yeni', type: 'text', align: 'left', width: 140 }]))],
    ['Başlığı değiştir', act((ws, x) => { const v = window.prompt('Sütun adı', (ws.getHeaders(true) as string[])[x] || ''); if (v !== null) ws.setHeader(x, v); })],
    ['A → Z', act((ws, x) => ws.orderBy(x, 0))],
    ['Satırı sil', act((ws, _x, y) => ws.deleteRow(y, 1))],
    ['Sütunu sil', act((ws, x) => ws.deleteColumn(x, 1))]
  ];

  if (failed) return <p className="muted small">Tablo yüklenemedi. İnternet bağlantısını kontrol edip sayfayı yenile.</p>;
  return (
    <div className="sheet-x">
      <div className="sheet-tools" role="toolbar" aria-label="Tablo araçları">
        {tools.map(([l, fn]) => <button key={l} type="button" onMouseDown={(e) => e.preventDefault()} onClick={fn}>{l}</button>)}
      </div>
      <div ref={box} className="sheet-box" />
      <small className="muted sheet-hint">Hücreye dokun ve yaz; en alttaki boş satıra yazınca tablo kendiliğinden uzar. Excel'den kopyala-yapıştır çalışır. Bilgisayarda sağ tık menüsü de var.</small>
    </div>
  );
}
