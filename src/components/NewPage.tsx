import { useState } from 'react';
import { Icon } from './Icon';
import { BASICS, MODULE_GROUPS, type Module } from '../modules';

// "Yeni sayfa" seçici: temel sayfalar + 22 modül. Proje panosu seçilirse proje adı sorulur.
export function NewPagePicker({ where, onPick, onProject, onClose, hideGo }: {
  where: string;
  hideGo?: boolean;
  onPick: (m: Module) => void;
  onProject: (name: string) => void;
  onClose: () => void;
}) {
  const [proj, setProj] = useState<string | null>(null);
  const btn = (m: Module) => (hideGo && m.go) ? null : (
    <button key={m.id} type="button" className="npk-i" onClick={() => (m.go === 'project' ? setProj('') : onPick(m))}>
      <b>{m.title}</b><span>{m.desc}</span>
    </button>
  );
  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet npk" role="dialog" aria-label="Yeni sayfa">
        <div className="sheet-head">
          <strong>Yeni sayfa <small className="muted">· {where}</small></strong>
          <button type="button" className="icon-btn" aria-label="Kapat" onClick={onClose}><Icon name="close" /></button>
        </div>
        {proj !== null ? (
          <form className="row-gap" onSubmit={(e) => { e.preventDefault(); if (proj.trim()) onProject(proj.trim()); }}>
            <input className="field" autoFocus value={proj} onChange={(e) => setProj(e.target.value)} placeholder="Proje adı" aria-label="Proje adı" />
            <button className="btn btn-primary" disabled={!proj.trim()}>Aç</button>
          </form>
        ) : (
          <>
            <h4 className="npk-g">Temel</h4>
            <div className="npk-grid">{BASICS.map(btn)}</div>
            {MODULE_GROUPS.map(([g, ms]) => (
              <div key={g}>
                <h4 className="npk-g">{g}</h4>
                <div className="npk-grid">{ms.map(btn)}</div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
