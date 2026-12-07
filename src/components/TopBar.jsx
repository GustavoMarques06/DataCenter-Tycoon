import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI } from '../ui/UIContext';
import { U, CFG, POWER_MODE, tempTone } from '../ui/helpers';
import { Meter } from './common';
import { CompanyLogo } from './CompanyIdentity';
import { useEffect, useState } from 'react';
import { Pause, Play, FastForward, ChevronsRight, Save, FolderOpen, FilePlus, Volume2, VolumeX } from 'lucide-react';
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

export default function TopBar() {
  const { state, snap, engine } = useGame();
  const ui = useUI();
  const mode = POWER_MODE[state.power.mode];
  const paused = engine.paused;

  return (
    <header className="topbar">
      <button className="brand co-brand" onClick={() => ui.setView('company')} title={DCT.sim.company.name(state) + (state.company && state.company.slogan ? ': ' + state.company.slogan : '') + ' (Empresa)'}>
        <CompanyLogo company={state.company} size={26} /><span>{DCT.sim.company.name(state)}</span>
      </button>
      <button className="lvl-pill" onClick={() => ui.setView('company')} title={'Nível ' + state.level + ': ' + DCT.sim.progression.level(state).name + ' (Empresa)'}>Nv {state.level}<span className="lvl-pill-name"> · {DCT.sim.progression.level(state).short}</span></button>
      <TopStat label="Saldo" tone={state.money < 0 ? 'red' : undefined}>{U.fmtMoney(state.money)}</TopStat>
      <TopStat label="Receita recorrente">{U.fmtMoney(DCT.sim.customers.mrr(state))}/mês</TopStat>
      <div className="top-stat rep">
        <label>Reputação</label>
        <div className="rep-row"><Meter value={state.reputation} max={100} tone="green" small /><b>{U.fmtNum(state.reputation)}</b></div>
      </div>
      <TopStat label="Energia" tone={mode.tone}>{mode.label}</TopStat>
      <TopStat label="Sala" tone={tempTone(snap.roomTemp)}>{U.fmtNum(snap.roomTemp, 1)} °C</TopStat>
      <div className="spacer" />
      <TopStat label={'Data · ' + (paused ? 'pausado' : engine.speed + ' h/s')}>{U.fmtDate(state.time.hour)}</TopStat>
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
      <div className="sys">
        <button onClick={ui.saveGame}><Save size={15} />Salvar</button>
        <button onClick={ui.openSaves} title="Slots de save, exportar e importar arquivo"><FolderOpen size={15} />Carregar</button>
        <button onClick={ui.confirmNewGame}><FilePlus size={15} />Novo jogo</button>
        <MuteButton />
      </div>
    </header>
  );
}
