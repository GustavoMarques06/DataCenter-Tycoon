/**
 * Gerenciador de saves: slot automático, slots manuais, exportar/importar
 * arquivo .json e o save de exemplo (Hyperscale completo).
 */
import { useRef, useState } from 'react';
import DCT from '../game';
import { CompanyLogo } from './CompanyIdentity';
import { U } from '../ui/helpers';
import { play } from '../ui/sound';
import { Modal, ConfirmModal } from './Overlays';
import { Save, FolderOpen, Download, Upload, Trash2, Sparkles, Clock, HardDrive } from 'lucide-react';

const BASE = import.meta.env.BASE_URL;

function ago(ts) {
  if (!ts) return '';
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'há instantes';
  if (s < 3600) return 'há ' + Math.floor(s / 60) + ' min';
  if (s < 86400) return 'há ' + Math.floor(s / 3600) + ' h';
  return new Date(ts).toLocaleDateString('pt-BR') + ' ' + new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function SaveManager({ onClose, onLoaded, toast }) {
  const [, setV] = useState(0);
  const [ask, confirm] = useState(null);
  const refresh = () => setV((v) => v + 1);
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const slots = DCT.save.slots();
  const state = DCT.engine.state;

  const result = (r) => { play(r.ok ? 'success' : 'error'); toast(r.msg, r.ok ? 'success' : 'error'); return r; };
  const saveTo = (sl) => {
    const doIt = () => { result(DCT.save.save(DCT.engine.state, sl.id)); refresh(); };
    if (sl.empty || sl.id === 'auto') doIt();
    else confirm({ title: 'Sobrescrever ' + sl.label + '?', text: 'O save de ' + U.fmtDate(sl.meta.hour, false) + ' (nível ' + sl.meta.level + ', ' + U.fmtMoney(sl.meta.money) + ') será substituído pelo jogo atual.', confirmLabel: 'Sobrescrever', danger: true, onConfirm: doIt });
  };
  const loadFrom = (sl) => {
    const r = DCT.save.load(sl.id);
    if (!r.ok) return result(r);
    onLoaded(r);
  };
  const exportSlot = (sl) => {
    const raw = sl.id === 'auto' && sl.empty ? null : localStorage.getItem(sl.id === 'auto' ? DCT.config.SAVE_KEY : DCT.config.SAVE_KEY + '.slot' + sl.id);
    if (!raw) return;
    const r = DCT.save.parse(raw);
    if (!r.ok) return result(r);
    play('click');
    download(DCT.save.fileName(r.state).replace('.json', '_' + (sl.id === 'auto' ? 'auto' : 'slot' + sl.id) + '.json'), raw);
  };
  const exportCurrent = () => {
    play('click');
    download(DCT.save.fileName(state), DCT.save.exportText(state));
  };
  const remove = (sl) => confirm({
    title: 'Apagar ' + sl.label + '?', text: 'O save será apagado deste navegador. Exporte antes se quiser guardar uma cópia.', confirmLabel: 'Apagar', danger: true,
    onConfirm: () => { result(DCT.save.remove(sl.id)); refresh(); },
  });
  const importFile = (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      const r = DCT.save.parse(String(rd.result));
      if (!r.ok) return result(r);
      r.msg = 'Save importado de ' + f.name + '.';
      onLoaded(r);
    };
    rd.onerror = () => result({ ok: false, msg: 'Não foi possível ler o arquivo.' });
    rd.readAsText(f);
  };
  const loadSample = async () => {
    setBusy(true);
    try {
      const res = await fetch(BASE + 'saves/save-full.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const r = DCT.save.parse(await res.text());
      if (!r.ok) return result(r);
      r.msg = 'Save de exemplo carregado: Hyperscale completo.';
      onLoaded(r);
    } catch (err) {
      result({ ok: false, msg: 'Não foi possível baixar o save de exemplo (' + err.message + ').' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Saves" className="saves-modal" onClose={onClose}
      actions={<button className="btn" onClick={onClose}>Fechar</button>}>
      <p className="muted small">Os saves ficam neste navegador. O automático é gravado todo dia de jogo e ao fechar a aba; os slots só mudam quando você salva neles.</p>
      <ul className="save-slots">
        {slots.map((sl) => (
          <li key={sl.id} className={'save-slot' + (sl.empty ? ' empty' : '') + (sl.id === 'auto' ? ' auto' : '')}>
            <span className="save-ico">{sl.meta && sl.meta.company ? <CompanyLogo company={sl.meta.company} size={30} /> : sl.id === 'auto' ? <Clock size={18} /> : <HardDrive size={18} />}</span>
            <div className="save-info">
              <b>{sl.label}{sl.meta && sl.meta.company ? <span className="save-co"> · {sl.meta.company.name}</span> : null}</b>
              {sl.empty ? <small className="muted">{sl.broken ? 'Save corrompido' : 'Vazio'}</small> : (
                <>
                  <small>{U.fmtDate(sl.meta.hour, false)} · Nv {sl.meta.level} {sl.meta.levelName} · {sl.meta.racks} rack(s) · {sl.meta.contracts} cliente(s){sl.meta.gameOver ? ' · faliu' : ''}</small>
                  <small className="muted">Saldo {U.fmtMoney(sl.meta.money)} · {U.fmtMoney(sl.meta.mrr)}/mês{sl.meta.savedAt ? ' · salvo ' + ago(sl.meta.savedAt) : ''}</small>
                </>
              )}
            </div>
            <div className="save-acts">
              <button className="btn small" onClick={() => saveTo(sl)} title={'Salvar o jogo atual em ' + sl.label}><Save size={13} /> Salvar</button>
              <button className="btn small primary" disabled={sl.empty} onClick={() => loadFrom(sl)}><FolderOpen size={13} /> Carregar</button>
              <button className="icon-btn" disabled={sl.empty} onClick={() => exportSlot(sl)} title="Exportar para arquivo .json"><Download size={14} /></button>
              {sl.id !== 'auto' && <button className="icon-btn" disabled={sl.empty} onClick={() => remove(sl)} title="Apagar"><Trash2 size={14} /></button>}
            </div>
          </li>
        ))}
      </ul>
      <div className="save-files">
        <button className="btn small" onClick={exportCurrent}><Download size={13} /> Exportar jogo atual</button>
        <button className="btn small" onClick={() => fileRef.current && fileRef.current.click()}><Upload size={13} /> Importar arquivo…</button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={importFile} />
      </div>
      <div className="save-sample">
        <Sparkles size={16} />
        <div>
          <b>Save de exemplo: Hyperscale completo</b>
          <small className="muted">Nível 4, toda a tecnologia, equipe 24×7, 16 racks (3 de IA com refrigeração líquida), cluster com Ceph e HA, 68 clientes e R$ 25 milhões.</small>
        </div>
        <button className="btn small" disabled={busy} onClick={loadSample}>{busy ? 'Baixando…' : 'Carregar'}</button>
      </div>
      {ask && <ConfirmModal {...ask} onClose={() => confirm(null)} />}
    </Modal>
  );
}
