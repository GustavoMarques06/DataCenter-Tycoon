import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI } from '../ui/UIContext';
import { U, CFG, POWER_MODE, tempTone } from '../ui/helpers';
import { Meter } from './common';
import { CompanyLogo } from './CompanyIdentity';
import { useEffect, useState } from 'react';
import { Pause, Play, FastForward, ChevronsRight, Save, FolderOpen, FilePlus, Volume2, VolumeX, Building2, HardHat, Zap, Thermometer, TriangleAlert, Siren, Sun, Cloud, CloudRain, CloudLightning, ThermometerSun, Snowflake } from 'lucide-react';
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
  if (pend) items.push({ tone: 'red', icon: TriangleAlert, text: pend + (pend > 1 ? ' incidentes' : ' incidente'), go: 'incidents' });
  const crit = snap.alerts.filter((a) => a.level === 'error').length;
  const warn = snap.alerts.length - crit;
  if (crit) items.push({ tone: 'red', icon: Siren, text: crit + (crit > 1 ? ' críticos' : ' crítico'), go: 'dashboard' });
  else if (warn) items.push({ tone: 'amber', icon: Siren, text: warn + (warn > 1 ? ' avisos' : ' aviso'), go: 'dashboard' });
  if (!items.length) return <div className="status-strip"><span className="status-ok"><i />Operação normal</span></div>;
  return (
    <div className="status-strip">
      {items.map((it, k) => (
        <button key={k} className={'status-chip t-' + it.tone} onClick={() => { play('click'); ui.setView(it.go); }}>
          <it.icon size={14} />{it.text}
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
      <label>{W.SEASON_LABEL[W.season(state)]}{pk ? ' · ' + pk.label : hol ? ' · ' + hol.label : ''}</label>
      <b><Icon size={15} /> {w.tempC}°C</b>
    </div>
  );
}

export default function TopBar() {
  const { state, snap, engine } = useGame();
  const ui = useUI();
  const paused = engine.paused;
  const lvl = DCT.sim.progression.level(state);

  return (
    <header className={'topbar' + (DCT.sim.sites.many(state) || DCT.sim.sites.building(state) ? ' has-sites' : '')}>
      <button className="brand co-brand" onClick={() => ui.setView('company')} title={DCT.sim.company.name(state) + (state.company && state.company.slogan ? ': ' + state.company.slogan : '') + ' (Empresa)'}>
        <CompanyLogo company={state.company} size={26} />
        <span className="brand-txt"><b>{DCT.sim.company.name(state)}</b><small>Nv {state.level} · {lvl.short || lvl.name}</small></span>
      </button>
      <SiteSwitch state={state} ui={ui} />
      <div className="top-money">
        <TopStat label="Saldo" tone={state.money < 0 ? 'red' : undefined}>{U.fmtMoney(state.money)}</TopStat>
        <TopStat label="Receita/mês">{U.fmtMoney(DCT.sim.customers.mrr(state))}</TopStat>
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
      </div>
    </header>
  );
}
