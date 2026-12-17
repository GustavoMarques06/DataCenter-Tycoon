import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI } from '../ui/UIContext';
import { U, CFG, POWER_MODE, tempTone } from '../ui/helpers';
import { Meter } from './common';
import { CompanyLogo } from './CompanyIdentity';
import { useEffect, useRef, useState } from 'react';
import { Pause, Play, FastForward, ChevronsRight, Save, FolderOpen, FilePlus, Volume2, VolumeX, Building2, HardHat, Zap, Thermometer, TriangleAlert, Siren, Sun, Cloud, CloudRain, CloudLightning, ThermometerSun, Snowflake, Settings, Keyboard } from 'lucide-react';
import { getSettings, setSetting, onSettings, AUTOSAVE_OPTS } from '../ui/settings';
import { play, isMuted, setMuted, onMuteChange } from '../ui/sound';

const SPEED_ICONS = [Play, FastForward, ChevronsRight];

function MuteButton() {
  const [muted, set] = useState(isMuted());
  useEffect(() => onMuteChange(set), []);
  return (
    <button className="icon-btn" onClick={() => { setMuted(!muted); if (muted) play('toggle'); }} title={muted ? 'Ativar sons' : 'Silenciar sons'}>
      {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
    </button>
  );
}

/** Configurações: volumes, clima, animações, pausa automática e autosave. */
function SettingsButton() {
  const [open, setOpen] = useState(false);
  const [cfg, setCfg] = useState(getSettings());
  const ref = useRef(null);
  useEffect(() => onSettings(setCfg), []);
  useEffect(() => {
    if (!open) return undefined;
    const out = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('pointerdown', out); window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointerdown', out); window.removeEventListener('keydown', esc, true); };
  }, [open]);
  const vol = (k, label) => (
    <label className="set-row">
      <span>{label}</span>
      <input type="range" min="0" max="100" step="5" value={Math.round(cfg[k] * 100)} onChange={(e) => setSetting(k, Number(e.target.value) / 100)} onPointerUp={() => k === 'sfx' && play('click')} />
      <em>{Math.round(cfg[k] * 100)}%</em>
    </label>
  );
  const chk = (k, label, hint) => (
    <label className="set-row chk" title={hint}>
      <input type="checkbox" checked={!!cfg[k]} onChange={(e) => setSetting(k, e.target.checked)} />
      <span>{label}{hint && <small>{hint}</small>}</span>
    </label>
  );
  return (
    <div className="set-wrap" ref={ref}>
      <button className={'icon-btn' + (open ? ' on' : '')} onClick={() => setOpen(!open)} title="Configurações"><Settings size={16} /></button>
      {open && (
        <div className="set-pop" role="dialog" aria-label="Configurações">
          <h4>Som</h4>
          {vol('sfx', 'Efeitos')}
          {vol('ambient', 'Ambiente da sala')}
          <h4>Jogo</h4>
          {chk('weatherFx', 'Clima afeta a operação', 'Calor pesa no ar-condicionado, tempestade derruba a energia.')}
          {chk('pauseOnBlur', 'Pausar ao sair da aba', 'O tempo para quando você troca de janela.')}
          {chk('reduceMotion', 'Menos animação', 'Sem partículas de ar e com transições mais curtas.')}
          <label className="set-row">
            <span>Salvar sozinho</span>
            <select value={cfg.autosave} onChange={(e) => setSetting('autosave', Number(e.target.value))}>
              {AUTOSAVE_OPTS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
            </select>
          </label>
          <button className="set-keys" onClick={() => { setOpen(false); DCT.bus.emit('help'); }}><Keyboard size={14} /> Atalhos de teclado <kbd>?</kbd></button>
        </div>
      )}
    </div>
  );
}

/** Valor em dinheiro que "corre" até o novo número e pisca verde/vermelho ao mudar. */
function LiveMoney({ value }) {
  const [shown, setShown] = useState(value);
  const [flash, setFlash] = useState('');
  const from = useRef(value), raf = useRef(0), last = useRef(value);
  useEffect(() => {
    if (value === last.current) return undefined;
    const delta = value - last.current; last.current = value;
    if (Math.abs(delta) >= 1) { setFlash(delta > 0 ? 'up' : 'down'); }
    const a = from.current, t0 = performance.now();
    cancelAnimationFrame(raf.current);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 450), e = 1 - Math.pow(1 - k, 3);
      const v = a + (value - a) * e; from.current = v; setShown(v);
      if (k < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    const tm = setTimeout(() => setFlash(''), 700);
    return () => clearTimeout(tm);
  }, [value]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return <span className={'live-num' + (flash ? ' f-' + flash : '')}>{U.fmtMoney(Math.round(shown))}</span>;
}

function TopStat({ label, children, tone }) {
  return (
    <div className="top-stat">
      <label>{label}</label>
      <b className={tone ? 'c-' + tone : ''}>{children}</b>
    </div>
  );
}

/** Sites da empresa: troca o site em operação; mostra a obra em andamento. */
function SiteSwitch({ state, ui }) {
  const S = DCT.sim.sites;
  const sites = S.overview(state);
  const build = S.building(state);
  if (sites.length < 2 && !build) return null;
  return (
    <div className="site-switch" role="group" aria-label="Site em operação">
      {sites.length > 1 && sites.map((s) => (
        <button key={s.id} className={s.active ? 'on' : ''} onClick={() => !s.active && ui.switchSite(s.id)}
          title={(s.active ? 'Operando ' : 'Ir para ') + s.name + (s.hq ? ' (sede)' : '') + ' · ' + s.contracts + ' contrato(s)' + (s.openIncidents ? ' · ' + s.openIncidents + ' incidente(s) aberto(s)' : '')}>
          <Building2 size={13} />{s.name}{s.hq && <small>sede</small>}
          {!s.active && s.openIncidents > 0 && <i className="site-badge">{s.openIncidents}</i>}
        </button>
      ))}
      {build && (
        <button className="site-build" onClick={() => ui.setView('sites')} title={'Obra em ' + S.label(build.city) + ': pronta em ' + U.fmtDate(build.endsAt)}>
          <HardHat size={13} />{S.city(build.city).name}<small>{Math.round(S.buildProgress(state) * 100)}%</small>
        </button>
      )}
    </div>
  );
}

/** Alertas que só aparecem quando algo sai do normal (gestão por exceção). */
function StatusStrip({ state, snap, ui }) {
  const items = [];
  const mode = POWER_MODE[state.power.mode];
  if (state.power.mode !== 'utility') items.push({ tone: mode.tone, icon: Zap, text: mode.label, go: 'dashboard' });
  const tt = tempTone(snap.roomTemp);
  if (tt !== 'green') items.push({ tone: tt, icon: Thermometer, text: U.fmtNum(snap.roomTemp, 1) + ' °C', go: 'floor' });
  const pend = state.incidents.filter((i) => i.status === 'open' && !DCT.sim.incidents.KINDS[i.kind].auto).length;
  if (pend) items.push({ tone: 'red', icon: TriangleAlert, n: pend, text: pend > 1 ? 'incidentes' : 'incidente', go: 'incidents' });
  const crit = snap.alerts.filter((a) => a.level === 'error').length;
  const warn = snap.alerts.length - crit;
  if (crit) items.push({ tone: 'red', icon: Siren, n: crit, text: crit > 1 ? 'críticos' : 'crítico', go: 'dashboard' });
  else if (warn) items.push({ tone: 'amber', icon: Siren, n: warn, text: warn > 1 ? 'avisos' : 'aviso', go: 'dashboard' });
  if (!items.length) return <div className="status-strip"><span className="status-ok"><i />Operação normal</span></div>;
  return (
    <div className="status-strip">
      {items.map((it, k) => (
        <button key={k} className={'status-chip t-' + it.tone} title={(it.n != null ? it.n + ' ' : '') + it.text} onClick={() => { play('click'); ui.setView(it.go); }}>
          <it.icon size={14} />{it.n != null ? <><b>{it.n}</b><span className="sc-l">{it.text}</span></> : it.text}
        </button>
      ))}
    </div>
  );
}

const WX_ICON = { sol: Sun, nublado: Cloud, chuva: CloudRain, tempestade: CloudLightning, calor: ThermometerSun, frio: Snowflake };
/** Tempo do dia, estação e feriado; o efeito na operação aparece no título. */
function WeatherChip({ state }) {
  const W = DCT.sim.weather;
  const w = W.current(state), Icon = WX_ICON[w.kind] || Sun, hol = W.holiday(state), pk = DCT.sim.peaks.current(state);
  const fc = W.forecast(state, 2).map((f) => (f.inDays === 1 ? 'Amanhã' : 'Depois') + ': ' + W.KINDS[f.kind].label.toLowerCase() + ', ' + f.tempC + ' °C').join(' · ');
  const tone = w.kind === 'calor' || w.kind === 'tempestade' ? ' warn' : w.kind === 'frio' ? ' cool' : '';
  return (
    <div className={'top-stat wx' + tone} title={W.KINDS[w.kind].label + ', ' + w.tempC + ' °C. ' + W.effectText(state) + '.' + (hol ? ' ' + hol.label + '.' : '') + (pk ? ' Pico de demanda: ' + pk.label + '.' : '') + '\n' + fc}>
      <label>{W.SEASON_LABEL[W.season(state)]}{(pk || hol) && <span className="wx-ev">{' · ' + (pk ? pk.label : hol.label)}</span>}</label>
      <b><Icon size={15} /> {w.tempC}°C</b>
    </div>
  );
}

export default function TopBar() {
  const { state, snap, engine } = useGame();
  const ui = useUI();
  const paused = engine.paused;
  const lvl = DCT.sim.progression.level(state);
  // Título da aba: incidentes pendentes e pausa, para ver de relance com o jogo em segundo plano
  const pend = state.incidents.filter((i) => i.status === 'open' && !DCT.sim.incidents.KINDS[i.kind].auto).length;
  const title = (pend ? '(' + pend + ') ' : '') + (state.power.mode === 'blackout' ? 'BLACKOUT · ' : '') + (paused ? '⏸ ' : '') + DCT.sim.company.name(state) + ' · Data Center Tycoon';
  useEffect(() => { document.title = title; }, [title]);

  return (
    <header className={'topbar' + (DCT.sim.sites.many(state) || DCT.sim.sites.building(state) ? ' has-sites' : '')}>
      <button className="brand co-brand" onClick={() => ui.setView('company')} title={DCT.sim.company.name(state) + (state.company && state.company.slogan ? ': ' + state.company.slogan : '') + ' (Empresa)'}>
        <CompanyLogo company={state.company} size={26} />
        <span className="brand-txt"><b>{DCT.sim.company.name(state)}</b><small>Nv {state.level} · {lvl.short || lvl.name}</small></span>
      </button>
      <SiteSwitch state={state} ui={ui} />
      <div className="top-money">
        <TopStat label="Saldo" tone={state.money < 0 ? 'red' : undefined}><LiveMoney value={state.money} /></TopStat>
        <TopStat label="Receita/mês"><LiveMoney value={DCT.sim.customers.mrr(state)} /></TopStat>
        <div className="top-stat rep" title="Reputação (0 a 100)">
          <label>Reputação</label>
          <div className="rep-row"><b>{U.fmtNum(state.reputation)}</b><Meter value={state.reputation} max={100} tone="green" small /></div>
        </div>
      </div>
      <StatusStrip state={state} snap={snap} ui={ui} />
      <div className="spacer" />
      <WeatherChip state={state} />
      <div className="clock">
        <div className="top-stat"><label>{paused ? 'Pausado' : engine.speed + ' h por segundo'}</label><b>{U.fmtDate(state.time.hour)}</b></div>
        <div className="speed" role="group" aria-label="Velocidade">
          <button className={paused ? 'on' : ''} onClick={() => { play('toggle'); engine.togglePause(); }} title="Pausar (Espaço)"><Pause size={15} /></button>
          {CFG.SPEEDS.map((s, i) => {
            const Icon = SPEED_ICONS[i];
            return (
              <button key={s} data-tut={i === 0 ? 'play' : undefined} className={!paused && engine.speedIndex === i ? 'on' : ''} onClick={() => { play('toggle'); engine.setSpeed(i); }} title={s + ' hora(s) de jogo por segundo (' + (i + 1) + ')'}>
                <Icon size={15} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="sys">
        <button className="icon-btn" onClick={ui.saveGame} title="Salvar (Ctrl+S)"><Save size={16} /></button>
        <button className="icon-btn" onClick={ui.openSaves} title="Carregar: slots de save, exportar e importar arquivo"><FolderOpen size={16} /></button>
        <button className="icon-btn" onClick={ui.confirmNewGame} title="Novo jogo"><FilePlus size={16} /></button>
        <MuteButton />
        <SettingsButton />
      </div>
    </header>
  );
}
