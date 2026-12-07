/**
 * Tecnologia: árvore de projetos de engenharia e de negócio. Cada ramo é uma
 * faixa; as linhas ligam pré-requisitos. Um projeto por vez, pago no início.
 */
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useAct, useUI } from '../ui/UIContext';
import { U, CFG } from '../ui/helpers';
import {
  FlaskConical, DoorClosed, Thermometer, Wind, Droplets, BatteryCharging, Handshake, Sun, Package, Activity, Bot,
  Megaphone, ShieldCheck, Award, Lock, Check, Hourglass, Gauge, Zap, X, CircleCheck, CircleX, Play, Boxes,
} from 'lucide-react';

const T = DCT.data.research;
const BR = DCT.data.researchBranches;
const EQ = DCT.data.equipment;
const ICONS = {
  containment: DoorClosed, setpoint: Thermometer, freecooling: Wind, liquid: Droplets,
  eco_ups: BatteryCharging, free_market: Handshake, solar: Sun,
  spares: Package, monitoring: Activity, automation: Bot,
  crm: Megaphone, iso27001: ShieldCheck, tier3: Award,
};

// Geometria da árvore (px).
const LANE_W = 110, NODE_W = 226, NODE_H = 80, COL_GAP = 52, ROW_GAP = 12, LANE_GAP = 18, PAD = 10;

/** Posição de cada tecnologia: ramo = faixa, tier = coluna, row = linha dentro da faixa. */
function layout() {
  const pos = {}, lanes = [];
  let y = PAD;
  for (const b of Object.keys(BR)) {
    const ids = Object.keys(T).filter((id) => T[id].branch === b);
    const rows = Math.max(...ids.map((id) => T[id].row || 0)) + 1;
    const h = rows * NODE_H + (rows - 1) * ROW_GAP;
    lanes.push({ id: b, y, h });
    for (const id of ids) pos[id] = { x: LANE_W + COL_GAP / 2 + T[id].tier * (NODE_W + COL_GAP), y: y + (T[id].row || 0) * (NODE_H + ROW_GAP) };
    y += h + LANE_GAP;
  }
  const cols = Math.max(...Object.values(T).map((t) => t.tier)) + 1;
  return { pos, lanes, width: LANE_W + COL_GAP / 2 + cols * NODE_W + (cols - 1) * COL_GAP + PAD, height: y - LANE_GAP + PAD };
}
const L = layout();

function Node({ state, id, sel, onSelect }) {
  const t = T[id], st = DCT.sim.research.status(state, id), p = L.pos[id];
  const Ic = ICONS[id] || FlaskConical;
  const color = BR[t.branch].color;
  return (
    <button className={'rs-node ' + st.state + (sel ? ' sel' : '')} style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H, '--c': color }}
      onClick={() => onSelect(id)} aria-pressed={sel}>
      <span className="rs-ico"><Ic size={17} /></span>
      <b className="rs-name">{t.name}</b>
      <span className="rs-st">
        {st.state === 'done' && <><Check size={12} /> Implantada</>}
        {st.state === 'active' && <><Hourglass size={12} /> {U.fmtPct(st.progress * 100, 0)} · faltam {U.fmtDuration(st.left)}</>}
        {st.state === 'available' && <>{U.fmtMoney(t.cost)} · {t.days} dias</>}
        {st.state === 'locked' && <><Lock size={11} /> {t.needs.some((n) => !DCT.sim.research.has(state, n)) ? 'Requer ' + T[t.needs.find((n) => !DCT.sim.research.has(state, n))].name.split(' (')[0] : 'Nível ' + t.level}</>}
      </span>
      {st.state === 'active' && <i className="rs-prog" style={{ width: st.progress * 100 + '%' }} />}
    </button>
  );
}

/** Linhas de pré-requisito: cheias quando a origem já foi implantada. */
function Edges({ state }) {
  const R = DCT.sim.research;
  const paths = [];
  for (const [id, t] of Object.entries(T)) {
    for (const n of t.needs) {
      const a = L.pos[n], b = L.pos[id];
      const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
      const mx = (x1 + x2) / 2;
      const on = R.has(state, n);
      paths.push(
        <path key={n + '>' + id} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
          className={'rs-edge' + (on ? ' on' : '') + (on && R.has(state, id) ? ' done' : '')} style={{ '--c': BR[t.branch].color }} />,
      );
    }
  }
  return <svg className="rs-edges" width={L.width} height={L.height} aria-hidden="true">{paths}</svg>;
}

/** Ficha da tecnologia selecionada (mostrada no painel da direita). */
export function TechDetail({ state, id }) {
  const act = useAct();
  const R = DCT.sim.research;
  const t = T[id], st = R.status(state, id), b = BR[t.branch];
  const Ic = ICONS[id] || FlaskConical;
  const cur = R.ensure(state).current;
  const levelOk = (state.level || 1) >= t.level;
  return (
    <div className="rs-detail" style={{ '--c': b.color }}>
      <header>
        <span className="rs-ico big"><Ic size={22} /></span>
        <div><small style={{ color: b.color }}>{b.name}</small><h2>{t.name}</h2></div>
      </header>
      <p className="rs-desc">{t.desc}</p>
      <h3>Efeitos</h3>
      <ul className="rs-effects">{t.summary.map((s) => <li key={s}><Check size={13} /> {s}</li>)}</ul>
      {t.effects.unlock && (
        <>
          <h3>Equipamentos liberados</h3>
          <div className="rs-unlocks">{t.effects.unlock.map((m) => <span key={m}><Boxes size={12} /> {EQ[m].name}</span>)}</div>
        </>
      )}
      <h3>Requisitos</h3>
      <ul className="rs-reqs">
        {t.needs.map((n) => <li key={n} className={R.has(state, n) ? 'ok' : 'no'}>{R.has(state, n) ? <CircleCheck size={13} /> : <CircleX size={13} />} {T[n].name}</li>)}
        <li className={levelOk ? 'ok' : 'no'}>{levelOk ? <CircleCheck size={13} /> : <CircleX size={13} />} Instalação nível {t.level} ({DCT.data.levels[t.level - 1].name})</li>
      </ul>
      <div className="rs-cost">
        <div><span>Investimento</span><b>{U.fmtMoney(t.cost)}</b></div>
        <div><span>Implantação</span><b>{t.days} dias</b></div>
      </div>
      {st.state === 'done' && <div className="rs-done"><CircleCheck size={15} /> Implantada: os efeitos já valem.</div>}
      {st.state === 'active' && (
        <>
          <div className="rs-bar"><i style={{ width: st.progress * 100 + '%' }} /></div>
          <p className="muted small">{U.fmtPct(st.progress * 100, 0)} concluído · faltam {U.fmtDuration(st.left)}</p>
          <button className="btn danger" onClick={() => act(R.cancel(state))}><X size={14} /> Cancelar projeto (recupera {U.fmtMoney(Math.round(t.cost / 2))})</button>
        </>
      )}
      {st.state === 'available' && (
        <button className="btn primary" disabled={!!cur || state.money < t.cost} onClick={() => act(R.start(state, id), { sound: 'click' })}>
          <Play size={14} /> Iniciar projeto
        </button>
      )}
      {st.state === 'available' && cur && <p className="muted small">Só um projeto por vez: {T[cur.id].name} está em andamento.</p>}
      {st.state === 'available' && !cur && state.money < t.cost && <p className="c-amber small">Saldo insuficiente.</p>}
      {st.state === 'locked' && <p className="muted small"><Lock size={12} /> {st.reason}.</p>}
      <ActiveEffects state={state} />
    </div>
  );
}

/** Soma dos efeitos já implantados, em linguagem de operação. */
function ActiveEffects({ state }) {
  const R = DCT.sim.research;
  const pct = (m) => U.fmtPct(Math.abs(1 - m) * 100, 0);
  const rows = [
    [R.mult(state, 'coolingCap'), (m) => '+' + pct(m) + ' de capacidade de ar'],
    [R.mult(state, 'coolingPower'), (m) => '−' + pct(m) + ' no consumo da refrigeração'],
    [R.mult(state, 'loss'), (m) => '−' + pct(m) + ' nas perdas de UPS'],
    [R.mult(state, 'energyPrice'), (m) => '−' + pct(m) + ' no preço do kWh'],
    [R.mult(state, 'repairHw'), (m) => 'reparos de hardware ' + pct(m) + ' mais rápidos'],
    [R.mult(state, 'hwFailure'), (m) => '−' + pct(m) + ' de falhas de hardware'],
    [R.mult(state, 'offerRate'), (m) => '+' + pct(m) + ' de ofertas novas'],
  ].filter(([m]) => m !== 1).map(([m, f]) => f(m));
  if (R.flag(state, 'autoSoftware')) rows.push('VM travada e disco cheio resolvidos pela automação');
  const renew = R.add(state, 'renew');
  if (renew) rows.push('+' + U.fmtPct(renew * 100, 0) + ' de renovação');
  return (
    <>
      <h3 className="rs-sep">Efeitos ativos (todas as tecnologias)</h3>
      {rows.length ? <ul className="rs-effects">{rows.map((r) => <li key={r}><Check size={13} /> {r}</li>)}</ul>
        : <p className="muted small">Nenhuma tecnologia implantada ainda. Comece pela base de cada ramo.</p>}
    </>
  );
}

export default function Research() {
  const { state, snap } = useGame();
  const R = DCT.sim.research;
  const Rs = R.ensure(state);
  const { tech: sel, setTech: setSel } = useUI();
  const cur = Rs.current, curSt = cur ? R.status(state, cur.id) : null;
  const total = Object.keys(T).length;
  const kwh = DCT.sim.economy.kwhPrice(state);
  const avail = Object.keys(T).filter((id) => R.status(state, id).state === 'available').length;
  return (
    <div className="view-scroll mk rs">
      <h1 className="view-title">Tecnologia</h1>
      <div className="ct-kpis">
        <div className="ct-kpi"><span><FlaskConical size={13} /> Tecnologias implantadas</span><b>{Rs.done.length}<small> de {total}</small></b><small className="muted">{avail} disponíveis agora</small></div>
        <div className="ct-kpi rs-kpi-cur"><span><Hourglass size={13} /> Projeto em andamento</span>
          {cur ? <><b className="rs-kpi-name">{T[cur.id].name}</b><div className="rs-bar small"><i style={{ width: curSt.progress * 100 + '%' }} /></div></>
            : <><b className="muted">—</b><small className="muted">escolha um projeto na árvore</small></>}
        </div>
        <div className="ct-kpi"><span><Gauge size={13} /> PUE agora</span><b>{snap.pue ? U.fmtNum(snap.pue, 2) : '—'}</b><small className="muted">energia total ÷ energia de TI</small></div>
        <div className="ct-kpi"><span><Zap size={13} /> Preço do kWh</span><b>R$ {U.fmtNum(kwh, 2)}</b><small className="muted">{kwh > CFG.ENERGY_PRICE_KWH + 0.001 ? 'com bandeira vermelha' : kwh < CFG.ENERGY_PRICE_KWH ? 'tarifa cheia: R$ ' + U.fmtNum(CFG.ENERGY_PRICE_KWH, 2) : 'tarifa da distribuidora'}</small></div>
      </div>

      <section className="mk-panel rs-tree-wrap">
          <h3>Árvore de tecnologias</h3>
          <div className="rs-tree" style={{ width: L.width, height: L.height }}>
            {L.lanes.map((l) => (
              <div key={l.id} className="rs-lane" style={{ top: l.y - 6, height: l.h + 12, '--c': BR[l.id].color }}>
                <span>{BR[l.id].name}</span>
              </div>
            ))}
            <Edges state={state} />
            {Object.keys(T).map((id) => <Node key={id} state={state} id={id} sel={sel === id} onSelect={setSel} />)}
          </div>
      </section>
      <p className="muted small">Um projeto por vez, pago no início. Clique numa tecnologia para ver os detalhes ao lado; as linhas ligam os pré-requisitos.</p>
    </div>
  );
}
