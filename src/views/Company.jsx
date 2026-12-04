/**
 * Empresa: nível da instalação (expansão) e quadro de funcionários.
 */
import { useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U } from '../ui/helpers';
import { Panel, Badge, Empty } from '../components/common';
import { Building2, Users, Check, X, UserPlus, Lock, Wrench } from 'lucide-react';

const SD = DCT.data.staff;
const LEVELS = DCT.data.levels;

function LevelTrack({ level }) {
  return (
    <div className="lvl-track">
      {LEVELS.map((l) => (
        <div key={l.id} className={'lvl-step' + (l.id < level ? ' done' : l.id === level ? ' current' : '')}>
          <span className="lvl-num">{l.id < level ? <Check size={13} /> : l.id}</span>
          <span className="lvl-name">{l.short}</span>
        </div>
      ))}
    </div>
  );
}

function Facility({ state, snap }) {
  const ui = useUI();
  const act = useAct();
  const P = DCT.sim.progression;
  const cur = P.level(state);
  const nx = P.next(state);
  const reqs = nx ? P.requirements(state, snap) : [];
  const allOk = reqs.every((r) => r.ok);
  const canPay = nx && state.money >= nx.cost;
  const upgrade = () => ui.confirm({
    title: 'Expandir para ' + nx.name,
    text: 'A obra custa ' + U.fmtMoney(nx.cost) + ' (investimento). O aluguel passa de ' + U.fmtMoney(cur.rent) + ' para ' + U.fmtMoney(nx.rent) + '/mês. Seus equipamentos continuam onde estão.',
    confirmLabel: 'Fazer a obra',
    onConfirm: () => act(P.upgrade(state), { sound: 'success' }),
  });

  return (
    <Panel title={<><Building2 size={14} /> Instalação</>} right={<Badge tone="blue">Nível {cur.id}</Badge>}>
      <LevelTrack level={cur.id} />
      <div className="grid-2 tight">
        <div className="lvl-card">
          <div className="muted small">Você opera</div>
          <h3>{cur.name}</h3>
          <p className="muted small">{cur.desc}</p>
          <div className="lvl-facts">
            <span><b>{state.room.width}×{state.room.height}</b> tiles</span>
            <span><b>{U.fmtNum(state.room.baseSupplyKW)} kW</b> de entrada</span>
            <span><b>{U.fmtMoney(cur.rent)}</b>/mês de aluguel</span>
            <span><b>{state.staff.posts.length}/{cur.maxPosts}</b> postos de trabalho</span>
          </div>
        </div>
        {nx ? (
          <div className="lvl-card next">
            <div className="muted small">Próxima expansão</div>
            <h3>{nx.name}</h3>
            <p className="muted small">{nx.desc}</p>
            <ul className="lvl-unlocks">{nx.unlocks.map((u) => <li key={u}>{u}</li>)}</ul>
            <div className="lvl-reqs">
              {reqs.map((r) => (
                <div key={r.text} className={'lvl-req' + (r.ok ? ' ok' : '')}>
                  {r.ok ? <Check size={14} /> : <X size={14} />}
                  <span>{r.text}</span>
                  {r.value != null && <span className="muted mono small">{r.value}</span>}
                </div>
              ))}
              <div className={'lvl-req' + (canPay ? ' ok' : '')}>
                {canPay ? <Check size={14} /> : <X size={14} />}
                <span>Caixa para a obra: {U.fmtMoney(nx.cost)}</span>
                <span className="muted mono small">{U.fmtMoney(state.money)}</span>
              </div>
            </div>
            <div className="lvl-foot">
              <span className="muted small">Aluguel novo: {U.fmtMoney(nx.rent)}/mês · até {nx.maxPosts} postos</span>
              <button className="btn primary" disabled={!allOk || !canPay} onClick={upgrade}>
                {allOk ? 'Expandir por ' + U.fmtMoney(nx.cost) : <><Lock size={13} /> Requisitos pendentes</>}
              </button>
            </div>
          </div>
        ) : (
          <div className="lvl-card next">
            <h3>Nível máximo</h3>
            <p className="muted">Você construiu um hyperscaler. Siga crescendo a receita e a eficiência.</p>
          </div>
        )}
      </div>
    </Panel>
  );
}

function HireForm({ state }) {
  const act = useAct();
  const St = DCT.sim.staff;
  const [role, setRole] = useState('tech');
  const [sen, setSen] = useState('pl');
  const [cov, setCov] = useState('business');
  const monthly = St.monthlyCost(role, sen, cov);
  const fee = St.hireCost(role, sen, cov);
  const max = DCT.sim.progression.level(state).maxPosts;
  const full = state.staff.posts.length >= max;
  const R = SD.roles[role];
  const kinds = DCT.sim.incidents.KINDS;
  return (
    <div className="hire">
      <div className="hire-roles">
        {Object.entries(SD.roles).map(([id, r]) => (
          <button key={id} className={'hire-role' + (id === role ? ' on' : '')} onClick={() => setRole(id)}>
            <b>{r.label}</b>
            <span className="muted small">{r.desc}</span>
            <span className="small mono">{U.fmtMoney(r.salary)} de salário</span>
          </button>
        ))}
      </div>
      <div className="hire-opts">
        <div>
          <div className="muted small">Senioridade</div>
          <div className="chips">
            {Object.entries(SD.seniority).map(([id, s]) => (
              <button key={id} className={'chip' + (id === sen ? ' on' : '')} onClick={() => setSen(id)} title={'Tempo de reparo ×' + s.speed}>
                {s.label} · reparo ×{s.speed}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="muted small">Cobertura</div>
          <div className="chips">
            {Object.entries(SD.coverage).map(([id, c]) => (
              <button key={id} className={'chip' + (id === cov ? ' on' : '')} onClick={() => setCov(id)}>{c.label} · {c.detail}</button>
            ))}
          </div>
        </div>
        <div className="hire-handles muted small">
          Atende sozinho: {R.handles.map((k) => kinds[k].title.toLowerCase()).join(', ')}.
        </div>
        <div className="hire-foot">
          <div>
            <div><b className="mono">{U.fmtMoney(monthly)}</b><span className="muted">/mês com encargos</span></div>
            <div className="muted small">Recrutamento: {U.fmtMoney(fee)} · rescisão: {U.fmtMoney(monthly * SD.SEVERANCE_MONTHS)}</div>
          </div>
          <button className="btn primary" disabled={full || state.money < fee} onClick={() => act(St.hire(state, role, sen, cov), { sound: 'success' })}>
            <UserPlus size={14} /> {full ? 'Limite de postos' : 'Contratar'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Team({ state }) {
  const ui = useUI();
  const act = useAct();
  const St = DCT.sim.staff;
  const I = DCT.sim.incidents;
  const h = state.time.hour;
  const posts = state.staff.posts;
  const max = DCT.sim.progression.level(state).maxPosts;
  const STATUS = { busy: ['amber', 'Em atendimento'], idle: ['green', 'No turno, livre'], off: ['gray', 'Fora do turno'] };
  const fire = (p) => ui.confirm({
    title: 'Desligar ' + SD.roles[p.role].label,
    text: 'A rescisão (aviso prévio, multa do FGTS e verbas) custa ' + U.fmtMoney(St.severance(p)) + '. Incidentes dessa função voltam a depender de você.',
    confirmLabel: 'Desligar', danger: true,
    onConfirm: () => act(St.fire(state, p.id)),
  });
  return (
    <Panel title={<><Users size={14} /> Equipe</>} right={<span className="muted small">{posts.length}/{max} postos · {St.headcount(state)} pessoas · folha {U.fmtMoney(St.payroll(state))}/mês</span>}>
      <p className="muted small">Durante o turno, cada posto pega sozinho os incidentes da sua função e paga só as peças — a mão de obra já está na folha. Fora do turno, o incidente espera (ou você resolve). Plantão 24×7 é exigido para virar Colocation.</p>
      <HireForm state={state} />
      {posts.length ? (
        <table className="table staff-table">
          <thead><tr><th>Função</th><th>Pessoas</th><th>Cobertura</th><th>Custo/mês</th><th>Status</th><th>Atendimento atual</th><th>Feitos</th><th /></tr></thead>
          <tbody>
            {posts.map((p) => {
              const st = St.status(state, p);
              const job = St.job(state, p);
              return (
                <tr key={p.id}>
                  <td><b>{SD.roles[p.role].label}</b><div className="muted small">{SD.seniority[p.seniority].label}</div></td>
                  <td className="small" title={p.names.join(', ')}>{St.label(p)}</td>
                  <td className="small">{SD.coverage[p.coverage].label}</td>
                  <td className="mono">{U.fmtMoney(St.monthlyCost(p.role, p.seniority, p.coverage))}</td>
                  <td><Badge tone={STATUS[st][0]}>{STATUS[st][1]}</Badge></td>
                  <td className="small">{job ? <><Wrench size={12} className="inline-ico" /> {I.title(state, job)} <span className="muted">· {U.fmtDuration(job.repairEndsAt - h)}</span></> : <span className="muted">—</span>}</td>
                  <td>{p.jobs}</td>
                  <td className="right"><button className="btn small danger" onClick={() => fire(p)}>Desligar</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : <Empty>Ninguém contratado: todo incidente depende de você (ou de suporte terceirizado, pago por chamado).</Empty>}
    </Panel>
  );
}

export default function Company() {
  const { state, snap } = useGame();
  return (
    <div className="view-scroll">
      <h1 className="view-title">Empresa</h1>
      <p className="muted">Cresça de uma sala de servidores até um hyperscaler. Cada expansão é uma obra que aumenta a sala, a energia de entrada e o aluguel, e libera clientes e equipamentos maiores. A equipe resolve incidentes sozinha durante o turno.</p>
      <Facility state={state} snap={snap} />
      <Team state={state} />
    </div>
  );
}
