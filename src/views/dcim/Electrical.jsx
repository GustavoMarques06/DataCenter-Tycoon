/**
 * DCIM › Elétrica: diagrama unifilar do site, redundância (N, N+1, 2N), Tier estimado
 * e "e se falhar?" — clique num componente para ver o que aconteceria.
 */
import { useState } from 'react';
import DCT from '../../game';
import { U } from '../../ui/helpers';
import { Panel, Badge } from '../../components/common';
import { Zap, BookOpen, ShieldCheck, Snowflake, TriangleAlert, CircleCheck, CircleAlert } from 'lucide-react';

const E = () => DCT.sim.electrical;
const RED_TONE = { '2n': 'green', n2: 'green', n1: 'green', n: 'amber', short: 'red', none: 'red', idle: 'gray' };
const guide = (id) => DCT.bus.emit('guide', id);

function Node({ x, y, w = 120, h = 46, title, sub, tone = 'ok', on, sel, onClick }) {
  return (
    <g className={'un-node t-' + tone + (on ? ' live' : '') + (sel ? ' sel' : '') + (onClick ? ' click' : '')} transform={`translate(${x},${y})`} onClick={onClick}>
      <rect width={w} height={h} rx="7" />
      <text x={10} y={19} className="un-t">{title}</text>
      {sub && <text x={10} y={35} className="un-s">{sub}</text>}
    </g>
  );
}
const Wire = ({ d, live, color }) => <path d={d} className={'un-wire' + (live ? ' live' : '')} style={color ? { stroke: color } : undefined} />;

function RedChip({ label, r, onLearn }) {
  const tone = RED_TONE[r.level] || 'gray';
  return (
    <div className={'un-red t-' + tone}>
      <span>{label}</span>
      <b>{r.label}</b>
      <small>{r.k} unid. · {U.fmtNum(r.total)} kW para {U.fmtNum(r.load, 1)} kW{r.n ? ' · N = ' + r.n : ''}</small>
      {onLearn && <button className="eg-learn" onClick={onLearn}><BookOpen size={11} /></button>}
    </div>
  );
}

export default function Electrical({ state, snap }) {
  const [sel, setSel] = useState({ kind: 'utility' });
  const C = E().chain(state, snap);
  const T = E().tier(state, snap);
  const mode = state.power.mode;
  const wi = E().whatIf(state, snap, sel.kind, sel.id);
  const pick = (kind, id) => setSel({ kind, id });
  const isSel = (kind, id) => sel.kind === kind && (id == null || sel.id === id);

  // energização dos trechos conforme a fonte atual
  const fromGrid = mode === 'utility', fromGen = mode === 'generator', fromUps = mode === 'ups';
  const itLive = mode !== 'blackout';
  const genCol = fromGen ? '#f59e0b' : undefined;
  // muitos UPS/geradores viram um bloco agregado para o diagrama caber na tela
  const group = (list, max) => {
    if (list.length <= max) return list;
    const rest = list.slice(max - 1);
    return [...list.slice(0, max - 1), { id: rest[0].id, name: '+' + rest.length + ' em paralelo', kw: U.sum(rest, (x) => x.kw), kwh: U.sum(rest, (x) => x.kwh || 0), charge: U.sum(rest, (x) => x.charge || 0), ok: rest.every((x) => x.ok), agg: true }];
  };
  const upsV = group(C.ups, 3), genV = group(C.gens, 4);
  const upsN = Math.max(1, upsV.length), genN = Math.max(1, genV.length);
  const H = 330;
  const genY = H - 70;
  const upsY0 = 40, upsStep = 56;

  return (
    <div className="un">
      <div className="un-top">
        <div className={'un-tier t' + T.tier}>
          <ShieldCheck size={22} />
          <div>
            <small>Tier estimado pela topologia</small>
            <b>{T.tier ? 'Tier ' + ['', 'I', 'II', 'III', 'IV'][T.tier] : 'Sem classificação'}</b>
            {T.why[0] && <span className="muted">Próximo passo: {T.why[0]}.</span>}
          </div>
          <button className="eg-learn" onClick={() => guide('tier')}><BookOpen size={12} />Tiers</button>
        </div>
        <RedChip label="Geradores" r={C.red.gen} onLearn={() => guide('redundancia')} />
        <RedChip label="UPS" r={C.red.ups} onLearn={() => guide('ups')} />
        <RedChip label="Ar da sala" r={C.red.cool} onLearn={() => guide('crac')} />
        <div className={'un-red t-' + (C.feeds.single ? 'amber' : 'green')}>
          <span>Alimentação A+B</span>
          <b>{C.feeds.single ? C.feeds.single + ' só A ou B' : 'Tudo A+B'}</b>
          <small>{C.feeds.ab} equipamento(s) com fonte dupla{C.feeds.tripped ? ' · ' + C.feeds.tripped + ' PDU desarmada' : ''}</small>
          <button className="eg-learn" onClick={() => guide('ab')}><BookOpen size={11} /></button>
        </div>
      </div>

      <Panel title={<span><Zap size={14} /> Diagrama unifilar</span>} right={<span className="muted">Clique num componente para simular a falha · <button className="eg-learn" onClick={() => guide('unifilar')}><BookOpen size={11} />Como ler</button></span>}>
        <div className="un-svg-wrap">
          <svg viewBox={`0 0 1000 ${H}`} className="un-svg">
            {/* concessionária → trafo → QGBT/ATS */}
            <Wire d={`M130 80 H180`} live={fromGrid} />
            <Wire d={`M300 80 H350`} live={fromGrid} />
            <Node x={10} y={57} title="Concessionária" sub={C.utility.up ? 'rede ok · ' + U.fmtNum(C.utility.kw) + ' kW' : 'FORA DO AR'} tone={C.utility.up ? 'ok' : 'bad'} on={fromGrid} sel={isSel('utility')} onClick={() => pick('utility')} />
            <Node x={180} y={57} title="Transformador" sub={U.fmtNum(C.transformer.kva) + ' kVA'} on={fromGrid} />
            <Node x={350} y={57} w={130} title="QGBT + ATS" sub={fromGen ? 'no gerador' : fromGrid ? 'na rede' : fromUps ? 'sem fonte (bateria)' : 'sem energia'} tone={mode === 'blackout' ? 'bad' : fromGrid ? 'ok' : 'warn'} on={fromGrid || fromGen} />
            {/* geradores → ATS */}
            {genV.length ? genV.map((g, i) => {
              const gx = 330 + (i - (genN - 1) / 2) * 130;
              return (
                <g key={g.id}>
                  <Wire d={`M${gx + 60} ${genY} V${genY - 20} H415 V103`} live={fromGen && g.ok} color={genCol} />
                  <Node x={gx} y={genY} title={g.name} sub={U.fmtNum(g.kw) + ' kW' + (g.ok ? '' : ' · FALHA')} tone={g.ok ? 'ok' : 'bad'} on={fromGen && g.ok} sel={isSel('gen', g.id)} onClick={() => pick('gen', g.id)} />
                </g>
              );
            }) : <Node x={355} y={genY} title="Sem gerador" sub="compre na Loja" tone="bad" />}
            {/* ATS → barramento da UPS */}
            <Wire d={`M480 80 H520 V${upsY0 + 23}`} live={itLive && !fromUps} />
            {upsV.length ? upsV.map((u, i) => {
              const uy = upsY0 + i * upsStep;
              const pct = u.kwh ? Math.round((u.charge / u.kwh) * 100) : 0;
              return (
                <g key={u.id}>
                  <Wire d={`M520 ${uy + 23} H545`} live={itLive} />
                  <Wire d={`M665 ${uy + 23} H690`} live={itLive} />
                  <Node x={545} y={uy} title={u.name} sub={U.fmtNum(u.kw) + ' kW · bat ' + pct + '%' + (u.ok ? '' : ' · FALHA')} tone={u.ok ? (fromUps ? 'warn' : 'ok') : 'bad'} on={itLive && u.ok} sel={isSel('ups', u.id)} onClick={() => pick('ups', u.id)} />
                </g>
              );
            }) : (
              <g><Wire d={`M520 ${upsY0 + 23} H690`} live={itLive} /><Node x={545} y={upsY0} title="Sem UPS" sub="a TI sente toda piscada" tone="bad" /></g>
            )}
            <Wire d={`M520 ${upsY0 + 23} V${upsY0 + (upsN - 1) * upsStep + 23}`} live={itLive && !fromUps} />
            <Wire d={`M690 ${upsY0 + 23} V${upsY0 + (upsN - 1) * upsStep + 23}`} live={itLive} />
            {/* ramais A e B → racks */}
            <Wire d={`M690 ${upsY0 + 23} V95 H730`} live={itLive} />
            <Wire d={`M690 ${upsY0 + 23} V195 H730`} live={itLive} />
            <Node x={730} y={72} w={110} title="Ramal A" sub="PDUs A" sel={isSel('feedA')} onClick={() => pick('feedA')} on={itLive} />
            <Node x={730} y={172} w={110} title="Ramal B" sub="PDUs B" sel={isSel('feedB')} onClick={() => pick('feedB')} on={itLive} />
            <Wire d={`M840 95 H870 V140 H880`} live={itLive} />
            <Wire d={`M840 195 H870 V140 H880`} live={itLive} />
            <Node x={880} y={117} w={110} title={C.racks.length + ' racks'} sub={U.fmtNum(C.load.it, 1) + ' kW de TI'} tone={C.feeds.tripped ? 'warn' : 'ok'} on={itLive} />
            <text x={10} y={H - 8} className="un-leg">Fonte agora: {mode === 'utility' ? 'concessionária' : mode === 'generator' ? 'gerador' : mode === 'ups' ? 'bateria da UPS' : 'nenhuma (blackout)'} · carga crítica {U.fmtNum(C.load.critical, 1)} kW (TI {U.fmtNum(C.load.it, 1)} + ar {U.fmtNum(C.load.cool, 1)} + perdas)</text>
          </svg>
        </div>
      </Panel>

      <div className="un-grid">
        <Panel title={<span>{wi.tone === 'green' ? <CircleCheck size={14} /> : wi.tone === 'amber' ? <CircleAlert size={14} /> : <TriangleAlert size={14} />} E se falhar: {wi.title}</span>} className={'un-wi t-' + wi.tone}>
          <ul>{wi.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </Panel>
        <Panel title={<span><Snowflake size={14} /> Refrigeração</span>} right={<Badge tone={RED_TONE[C.red.cool.level]}>{C.red.cool.label}</Badge>}>
          {C.coolers.length ? (
            <div className="un-cool">
              {C.coolers.map((c) => (
                <button key={c.id} className={'un-cool-i' + (c.ok ? '' : ' bad') + (isSel('cool', c.id) ? ' sel' : '')} onClick={() => pick('cool', c.id)} title={c.model}>
                  <b>{c.name}</b><small>{U.fmtNum(c.kw, 1)} kW</small>
                </button>
              ))}
            </div>
          ) : <p className="muted">Nenhum ar-condicionado de sala.</p>}
          {C.cdus.length > 0 && <p className="muted">{C.cdus.length} CDU(s) de líquido: {U.fmtNum(U.sum(C.cdus, (c) => c.kw))} kW direto nos racks.</p>}
        </Panel>
      </div>
    </div>
  );
}
