/**
 * Empresa: caminho de expansão da instalação (com ilustrações de cada nível),
 * escala semanal da equipe, cartões dos postos, contratação e objetivos.
 */
import { useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U } from '../ui/helpers';
import { Panel, Empty } from '../components/common';
import { useWidth } from '../components/charts';
import BuildingArt from '../components/BuildingArt';
import { CompanyLogo, CompanyEditModal } from '../components/CompanyIdentity';
import {
  Building2, Users, Check, Lock, UserPlus, Wrench, Network, SquareTerminal, Fan, Trophy, Star,
  MapPin, Zap, Ruler, Wallet, Gift, ChevronRight, X, Clock, Moon, Sun, Pencil, CalendarDays, Medal, UserRound,
  Handshake, Coins, Gem, Building, Shield, Rocket, LayoutGrid, Cpu, KeyRound, Globe, TrendingUp, ShieldCheck, Award, Flame, History,
} from 'lucide-react';

const SD = DCT.data.staff;
const LEVELS = DCT.data.levels;
const DAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const ROLE_UI = {
  tech: { color: '#338ced', icon: Wrench },
  net: { color: '#e76624', icon: Network },
  sys: { color: '#00a888', icon: SquareTerminal },
  fac: { color: '#d28e05', icon: Fan },
};
const SEN_STARS = { jr: 1, pl: 2, sr: 3 };

const ACH_ICON = { handshake: Handshake, users: Users, coins: Coins, gem: Gem, building: Building, shield: Shield, rocket: Rocket, layout: LayoutGrid, cpu: Cpu, key: KeyRound, globe: Globe, star: Star, trending: TrendingUp, zap: Zap, shieldcheck: ShieldCheck, award: Award, wrench: Wrench };
const TL_ICON = { achievement: Medal, build: Building2, fire: Flame, peak: TrendingUp, visit: Star, lease: KeyRound, net: Globe };

/** Requisito com check (reaproveita o visual dos requisitos de nível). */
function Req({ r }) {
  return (
    <div className={'co-req' + (r.ok ? ' ok' : '')}>
      <span className="co-req-ico">{r.ok ? <Check size={13} /> : <X size={13} />}</span>
      <span className="co-req-txt">{r.text}</span>
      {r.value != null && <span className="co-req-val">{r.value}</span>}
    </div>
  );
}

/** Gráfico simples do preço da ação. */
function Spark({ pts }) {
  if (pts.length < 2) return null;
  const w = 220, h = 48, ys = pts.map((p) => p.price), lo = Math.min(...ys), hi = Math.max(...ys), k = hi - lo || 1;
  const d = pts.map((p, i) => (i ? 'L' : 'M') + ((i / (pts.length - 1)) * w).toFixed(1) + ',' + (h - 4 - ((p.price - lo) / k) * (h - 8)).toFixed(1)).join(' ');
  const up = ys[ys.length - 1] >= ys[0];
  return <svg width={w} height={h} className="eg-spark"><path d={d} fill="none" stroke={up ? '#22c55e' : '#ef4444'} strokeWidth="2" /></svg>;
}

/** Depois do nível 4: Tier IV, compra de concorrentes e abertura de capital. */
function Endgame({ state }) {
  const ui = useUI();
  const act = useAct();
  const G = DCT.sim.endgame, E = G.ensure(state);
  const R = DCT.data.rivals, L = DCT.sim.rivals.ensure(state);
  const locked = !G.unlocked(state);
  const t4 = G.tier4Reqs(state), ipo = G.ipoReqs(state);
  const subs = G.subsidiaries(state);
  return (
    <Panel title={<><Rocket size={14} /> Depois do nível 4</>} right={<span className="muted small">{locked ? 'libera no Hyperscale Data Center' : 'metas de empresa grande'}</span>}>
      <div className={'eg-grid' + (locked ? ' locked' : '')}>
        <div className="eg-card">
          <h4><ShieldCheck size={15} /> Certificação Tier IV</h4>
          {E.tier4 ? <p className="c-green small">Sede certificada em {U.fmtDate(E.tier4.at, false)}. Bancos, governo e hospitais pagam +15%.</p> : (
            <>
              <p className="muted small">Auditoria de {U.fmtMoney(G.TIER4_COST)}. Dá +5 de reputação e +15% nas propostas de bancos, governo e hospitais.</p>
              <div className="co-reqs">{t4.map((r) => <Req key={r.text} r={r} />)}</div>
              <button className="btn small primary" disabled={locked || !t4.every((r) => r.ok)} onClick={() => act(G.certify(state), { sound: 'success' })}>Chamar a auditoria</button>
            </>
          )}
        </div>
        <div className="eg-card">
          <h4><Handshake size={15} /> Comprar concorrentes</h4>
          <p className="muted small">A empresa comprada sai das disputas e a carteira dela vira receita (35% de margem por mês).</p>
          <div className="eg-rivals">
            {Object.keys(R).map((id) => {
              const s = L.list[id], why = G.buyBlock(state, id), price = G.price(state, id);
              return (
                <div key={id} className="eg-rival" style={{ '--c': R[id].color }}>
                  <b>{R[id].name}</b>
                  <small className="muted">{U.fmtMoney(s.mrr)}/mês · reputação {U.fmtNum(s.rep)}</small>
                  {s.acquired ? <span className="small c-green">Sua desde {U.fmtDate(s.acquired, false)}</span> : (
                    <button className="btn tiny" disabled={!!why} title={why || ''} onClick={() => ui.confirm({ title: 'Comprar a ' + R[id].name, text: 'Oferta de ' + U.fmtMoney(price) + ' (cerca de 18 meses da receita dela). Ela deixa de disputar clientes com você e passa a render ' + U.fmtMoney(Math.round(s.mrr * 0.35)) + '/mês.', confirmLabel: 'Fechar a compra', onConfirm: () => act(G.buy(state, id), { sound: 'success' }) })}>Comprar · {U.fmtMoney(price)}</button>
                  )}
                </div>
              );
            })}
          </div>
          {subs.length > 0 && <p className="small">Controladas rendem {U.fmtMoney(Math.round(G.subsidiaryIncome(state)))}/mês.</p>}
        </div>
        <div className="eg-card">
          <h4><TrendingUp size={15} /> Abertura de capital (IPO)</h4>
          {E.ipo ? (
            <>
              <p className="small">Ação a <b>R$ {U.fmtNum(E.ipo.price, 2)}</b> · {E.ipo.beats} trimestre(s) acima da meta, {E.ipo.misses} abaixo.</p>
              <Spark pts={E.ipo.history} />
              <p className="muted small">Meta do trimestre: receita {G.Q_TARGET * 100}% acima de {U.fmtMoney(E.ipo.qBase)} até {U.fmtDate(E.ipo.qAt + 3 * CFG_MONTH, false)}.</p>
            </>
          ) : (
            <>
              <p className="muted small">Vende 25% da empresa na B3 (avaliação hoje: {U.fmtMoney(G.valuation(state))}). Depois, o mercado cobra {G.Q_TARGET * 100}% de crescimento por trimestre.</p>
              <div className="co-reqs">{ipo.map((r) => <Req key={r.text} r={r} />)}</div>
              <button className="btn small primary" disabled={locked || !ipo.every((r) => r.ok)} onClick={() => ui.confirm({ title: 'Abrir o capital', text: 'Você recebe ' + U.fmtMoney(Math.round(G.valuation(state) * 0.25)) + ' agora. A cada trimestre: crescer ' + G.Q_TARGET * 100 + '% sobe a ação e a reputação; ficar abaixo derruba os dois.', confirmLabel: 'Tocar o sino', onConfirm: () => act(G.goPublic(state), { sound: 'success' }) })}>Abrir capital</button>
            </>
          )}
        </div>
      </div>
    </Panel>
  );
}
const CFG_MONTH = DCT.config.HOURS_PER_DAY * DCT.config.DAYS_PER_MONTH;

/** Conquistas: marcos da empresa (sem prêmio em dinheiro). */
function Achievements({ state }) {
  const A = DCT.sim.achievements, done = A.ensure(state).done;
  const list = A.LIST;
  return (
    <Panel title={<><Medal size={14} /> Conquistas</>} right={<span className="muted small">{Object.keys(done).length}/{list.length}</span>}>
      <div className="ach-grid">
        {list.map((a) => {
          const Ic = ACH_ICON[a.icon] || Medal, at = done[a.id];
          return (
            <div key={a.id} className={'ach' + (at != null ? ' on' : '')} title={a.desc + (at != null ? ' · ' + U.fmtDate(at, false) : '')}>
              <span className="ach-ico">{at != null ? <Ic size={16} /> : <Lock size={14} />}</span>
              <div><b>{a.name}</b><small className="muted">{at != null ? U.fmtDate(at, false) : a.desc}</small></div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

/** Linha do tempo: obras, inaugurações, conquistas, incêndios, picos e visitas. */
function CompanyTimeline({ state }) {
  const tl = DCT.sim.achievements.ensure(state).timeline;
  const founded = (state.company && state.company.founded) || 0;
  return (
    <Panel title={<><History size={14} /> Linha do tempo da empresa</>}>
      <ul className="co-tl">
        {tl.slice(0, 30).map((e, i) => {
          const Ic = TL_ICON[e.kind] || Clock;
          return <li key={i} className={'tl-' + e.kind}><span className="co-tl-dot"><Ic size={12} /></span><small className="muted">{U.fmtDate(e.at, false)}</small><span>{e.text}</span></li>;
        })}
        <li className="tl-build"><span className="co-tl-dot"><Building2 size={12} /></span><small className="muted">{U.fmtDate(founded, false)}</small><span>Fundação da {DCT.sim.company.name(state)}</span></li>
      </ul>
    </Panel>
  );
}

/* ---------- tempo e turnos ---------- */

/** Dia da semana (segunda = 0), mesma convenção de DCT.sim.staff.onDuty. */
const weekday = (hour) => (U.dateParts(hour).totalDays + 4) % 7;
/** Hora da semana corrente (0..167, segunda 0h). */
const weekHour = (hour) => weekday(hour) * 24 + (hour % 24);
/** O posto cobre esta hora da semana? */
const covers = (post, wh) => post.coverage === '24x7' || (Math.floor(wh / 24) < 5 && wh % 24 >= 8 && wh % 24 < 18);

/** Escala 12×36: turnos 7h–19h e 19h–7h, quatro turmas em rodízio e um folguista. */
function onShift(post, hour) {
  if (post.coverage !== '24x7') return { name: post.names[0], night: false };
  const s = Math.floor((hour + 5) / 12);
  return { name: post.names[s % 4], night: s % 2 === 0 };
}

const initials = (name) => name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function Face({ name, role, size = 30, dim }) {
  return <span className={'co-face' + (dim ? ' dim' : '')} title={name}
    style={{ width: size, height: size, fontSize: size * 0.38, background: ROLE_UI[role].color }}>{initials(name)}</span>;
}

function Stars({ n }) {
  return <span className="co-stars" title={['', 'Júnior', 'Pleno', 'Sênior'][n]}>{[1, 2, 3].map((i) => <Star key={i} size={11} className={i <= n ? 'on' : ''} />)}</span>;
}

/* ---------- perfil ---------- */

function age(hours) {
  const d = Math.floor(hours / 24);
  if (d < 30) return d + (d === 1 ? ' dia' : ' dias');
  const m = Math.floor(d / 30);
  if (m < 12) return m + (m === 1 ? ' mês' : ' meses');
  const y = Math.floor(m / 12), r = m % 12;
  return y + (y === 1 ? ' ano' : ' anos') + (r ? ' e ' + r + (r === 1 ? ' mês' : ' meses') : '');
}

function Profile({ state }) {
  const [edit, setEdit] = useState(false);
  const C = DCT.sim.company.ensure(state);
  const city = DCT.sim.company.city(state);
  const sh = DCT.sim.rivals.shares(state);
  const lv = DCT.sim.progression.level(state);
  return (
    <section className="co-profile" style={{ '--c': C.color }}>
      <CompanyLogo company={C} size={76} />
      <div className="co-profile-main">
        <h1>{C.name}</h1>
        {C.slogan ? <p className="co-slogan">“{C.slogan}”</p> : <p className="co-slogan muted">Sem slogan: defina um em Editar perfil.</p>}
        <div className="co-profile-facts">
          <span><UserRound size={13} /> {C.founder ? C.founder + ', fundador(a) e CEO' : 'Fundador(a) sem nome'}</span>
          <span><MapPin size={13} /> Sede em {city.name} ({city.uf})</span>
          <span><CalendarDays size={13} /> Fundada em {U.fmtDate(C.founded || 0, false)} · {age(state.time.hour - (C.founded || 0))}</span>
          <span><Building2 size={13} /> {lv.name}</span>
        </div>
      </div>
      <div className="co-profile-side">
        <div><span><Medal size={13} /> Posição na região</span><b>{sh.rank}º</b><small className="muted">{U.fmtPct(sh.player * 100, 1)} da receita do mercado</small></div>
        <button className="btn small" onClick={() => setEdit(true)}><Pencil size={13} /> Editar perfil</button>
      </div>
      {edit && <CompanyEditModal onClose={() => setEdit(false)} />}
    </section>
  );
}

/* ---------- expansão ---------- */

function levelReqs(state, snap, L) {
  const reqs = DCT.sim.progression.requirements(state, snap, L.id);
  const cash = { text: 'Caixa para a obra: ' + U.fmtMoney(L.cost), ok: state.money >= L.cost, value: U.fmtMoney(state.money), progress: Math.max(0, Math.min(1, state.money / L.cost)), cash: true };
  return [...reqs, cash];
}
const avgProgress = (reqs) => (reqs.length ? U.sum(reqs, (r) => r.progress) / reqs.length : 0);

function LevelPath({ state, snap, sel, onSel }) {
  const cur = state.level || 1;
  return (
    <div className="co-path">
      {LEVELS.map((L, i) => {
        const st = L.id < cur ? 'done' : L.id === cur ? 'current' : L.id === cur + 1 ? 'next' : 'locked';
        const prog = st === 'next' ? avgProgress(levelReqs(state, snap, L)) : st === 'done' || st === 'current' ? 1 : 0;
        return (
          <div key={L.id} className="co-path-seg">
            {i > 0 && <div className={'co-link ' + st}><i style={{ width: prog * 100 + '%' }} /></div>}
            <button className={'co-node ' + st + (sel === L.id ? ' sel' : '')} onClick={() => onSel(L.id)}>
              <div className="co-node-art"><BuildingArt level={L.id} title={L.name} /></div>
              <div className="co-node-tag">
                {st === 'done' && <><Check size={12} /> Concluído</>}
                {st === 'current' && <><MapPin size={12} /> Você está aqui</>}
                {st === 'next' && <>{Math.round(prog * 100)}% pronto</>}
                {st === 'locked' && <><Lock size={11} /> Bloqueado</>}
              </div>
              <div className="co-node-name"><span className="co-node-num">{L.id}</span>{L.name}</div>
              <div className="co-node-facts">{L.room.w}×{L.room.h} · {U.fmtNum(L.supplyKW)} kW</div>
            </button>
          </div>
        );
      })}
    </div>
  );
}

function Spec({ icon: Ic, label, from, to, fmt, lowerBetter }) {
  const diff = to - from;
  const good = lowerBetter ? diff < 0 : diff > 0;
  return (
    <div className="co-spec">
      <span><Ic size={13} /> {label}</span>
      <b>{fmt(to)}</b>
      {diff !== 0 && <small className={good ? 'c-green' : 'c-amber'}>{diff > 0 ? '+' : '−'}{fmt(Math.abs(diff))} vs. hoje</small>}
    </div>
  );
}

/** Halls extras no mesmo prédio (sede): obra, tipo e aluguel do hall inteiro. */
function HallsBox({ state }) {
  const ui = useUI();
  const act = useAct();
  const H = DCT.sim.halls;
  const hq = DCT.sim.sites.bundle(state, 'hq');
  const halls = (hq.room && hq.room.halls) || [];
  const max = H.max(state);
  if (!max) return <div className="co-halls muted small">No nível 2 dá para construir halls extras no mesmo prédio, cada um com a sua própria refrigeração.</div>;
  const build = (kind) => {
    const sp = H.spec(state, kind);
    ui.confirm({
      title: kind === 'ia' ? 'Construir um hall de IA' : 'Construir um novo hall',
      text: 'Obra de ' + U.fmtMoney(sp.cost) + ': um hall de ' + sp.w + '×' + hq.room.height + ' ao lado da sala, separado por parede com porta, com mais ' + U.fmtNum(sp.supplyKW) + ' kW de entrada e ' + U.fmtMoney(sp.rent) + '/mês de aluguel.' + (kind === 'ia' ? ' Piso de alta densidade: a refrigeração rende 20% mais dentro dele.' : '') + ' O calor de um hall não passa para o outro.',
      confirmLabel: 'Fazer a obra',
      onConfirm: () => act(H.add(state, kind), { sound: 'success' }),
    });
  };
  const lease = (h) => {
    const o = H.leaseOffer(state, h);
    ui.confirm({
      title: 'Alugar o ' + h.name + ' inteiro',
      text: o.client + ' quer o hall inteiro por ' + o.months + ' meses: ' + U.fmtNum(o.kW) + ' kW reservados da sua entrada de energia, ' + U.fmtMoney(o.monthly) + '/mês. O cliente traz os próprios racks. Se a energia de TI cair, a multa é de 5% da mensalidade por hora.',
      confirmLabel: 'Assinar',
      onConfirm: () => act(H.lease(state, h.name), { sound: 'success' }),
    });
  };
  const endLease = (h) => ui.confirm({
    title: 'Encerrar o aluguel do ' + h.name,
    text: 'Encerrar antes do prazo custa até 3 mensalidades de multa (' + U.fmtMoney(h.lease.monthly * Math.min(3, h.lease.monthsLeft)) + ') e −3 de reputação.',
    confirmLabel: 'Encerrar', danger: true,
    onConfirm: () => act(H.endLease(state, h.name)),
  });
  const why = H.block(state), whyIa = H.block(state, 'ia');
  return (
    <div className="co-halls">
      <div className="co-req-head"><span>Halls do prédio</span><b>{1 + halls.length}/{1 + max}</b></div>
      <div className="co-hall-rows">
        <div className="co-hall-row"><b>Hall A</b><span className="muted small">{H.baseW(hq) || hq.room.width}×{hq.room.height} · sala principal</span></div>
        {halls.map((h) => {
          const o = H.leaseOffer(state, h), lb = H.leaseBlock(state, h);
          return (
            <div key={h.name} className="co-hall-row">
              <b>{h.name}{h.kind === 'ia' ? ' · IA' : ''}</b>
              <span className="muted small">{h.w}×{hq.room.height} · {U.fmtNum(h.supplyKW)} kW</span>
              {h.lease ? (
                <>
                  <span className="small c-green">Alugado para {h.lease.client} · {U.fmtMoney(h.lease.monthly)}/mês · {h.lease.monthsLeft} mês(es)</span>
                  <button className="btn small" onClick={() => endLease(h)}>Encerrar</button>
                </>
              ) : (
                <button className="btn small" disabled={!!lb} title={lb || ''} onClick={() => lease(h)}>Alugar para {o.client} · {U.fmtMoney(o.monthly)}/mês</button>
              )}
              {!h.lease && lb && <span className="muted small">{lb}</span>}
            </div>
          );
        })}
      </div>
      {halls.length < max && (
        <div className="co-hall-build">
          <button className="btn small" disabled={!!why} title={why || ''} onClick={() => build('padrao')}>Construir hall · {U.fmtMoney(H.spec(state).cost)}</button>
          <button className="btn small" disabled={!!whyIa} title={whyIa || ''} onClick={() => build('ia')}>Hall de IA · {U.fmtMoney(H.spec(state, 'ia').cost)}</button>
        </div>
      )}
      {why && halls.length < max && <div className="muted small">{why}</div>}
    </div>
  );
}

function LevelDetail({ state, snap, id }) {
  const ui = useUI();
  const act = useAct();
  const P = DCT.sim.progression;
  const cur = P.level(state);
  const L = LEVELS[id - 1];
  const isNext = L.id === cur.id + 1;
  const reqs = L.id > cur.id ? levelReqs(state, snap, L) : [];
  const ready = isNext && reqs.every((r) => r.ok);
  const area = (lv) => lv.room.w * lv.room.h;
  const clients = L.clients.map((c) => DCT.data.clientTypes[c].label);
  const upgrade = () => ui.confirm({
    title: 'Expandir para ' + L.name,
    text: 'A obra custa ' + U.fmtMoney(L.cost) + ' (investimento). O aluguel passa de ' + U.fmtMoney(cur.rent) + ' para ' + U.fmtMoney(L.rent) + '/mês. Seus equipamentos continuam onde estão.',
    confirmLabel: 'Fazer a obra',
    onConfirm: () => act(P.upgrade(state), { sound: 'success' }),
  });
  return (
    <div className="co-detail">
      <div className="co-detail-l">
        <div className="muted small">{L.id < cur.id ? 'Nível concluído' : L.id === cur.id ? 'Você opera' : isNext ? 'Próxima expansão' : 'Expansão futura'}</div>
        <h3>{L.name}</h3>
        <p className="muted small">{L.desc}</p>
        <div className="co-specs">
          <Spec icon={Ruler} label="Sala" from={area(cur)} to={area(L)} fmt={(v) => U.fmtNum(v) + ' tiles'} />
          <Spec icon={Zap} label="Energia de entrada" from={cur.supplyKW} to={L.supplyKW} fmt={(v) => U.fmtNum(v) + ' kW'} />
          <Spec icon={Wallet} label="Aluguel" from={cur.rent} to={L.rent} fmt={(v) => U.fmtMoney(v) + '/mês'} lowerBetter />
          <Spec icon={Users} label="Postos de trabalho" from={cur.maxPosts} to={L.maxPosts} fmt={(v) => String(v)} />
        </div>
        {L.id === cur.id && <div className="muted small">{(() => { const hq = DCT.sim.sites.bundle(state, 'hq'); return 'A sede usa ' + hq.room.width + '×' + hq.room.height + ' tiles, ' + U.fmtNum(hq.room.baseSupplyKW) + ' kW de entrada e ' + hq.staff.posts.length + ' de ' + cur.maxPosts + ' postos.'; })()}</div>}
        {clients.length > 0 && <div className="co-clients">{L.id === 1 ? 'Clientes' : 'Novos clientes'}: {clients.map((c) => <span key={c} className="co-chip">{c}</span>)}</div>}
        {L.unlocks && <ul className="co-unlocks">{L.unlocks.map((u) => <li key={u}><Gift size={12} /> {u}</li>)}</ul>}
      </div>
      <div className="co-detail-r">
        {L.id <= cur.id ? (
          <div className="co-done-box">
            {L.id < cur.id ? <><Check size={22} /> <span>Expansão concluída.</span></> : <><MapPin size={22} /> <span>Esta é a sua instalação hoje. {P.next(state) ? 'Veja à direita no caminho o que falta para crescer.' : 'Nível máximo: siga crescendo a receita e a eficiência.'}</span></>}
          </div>
        ) : null}
        {L.id === cur.id && <HallsBox state={state} />}
        {L.id <= cur.id ? null : (
          <>
            <div className="co-req-head">
              <span>Requisitos</span>
              <b>{reqs.filter((r) => r.ok).length}/{reqs.length}</b>
            </div>
            <div className="co-reqs">
              {reqs.map((r) => (
                <div key={r.text} className={'co-req' + (r.ok ? ' ok' : '')}>
                  <span className="co-req-ico">{r.ok ? <Check size={13} /> : <X size={13} />}</span>
                  <span className="co-req-txt">{r.text}</span>
                  {r.value != null && <span className="co-req-val">{r.value}</span>}
                  <div className="co-req-bar"><i style={{ width: r.progress * 100 + '%' }} /></div>
                </div>
              ))}
            </div>
            {isNext ? (
              <button className={'btn primary co-go' + (ready ? ' ready' : '')} disabled={!ready} onClick={upgrade}>
                {ready ? <><Building2 size={15} /> Fazer a obra · {U.fmtMoney(L.cost)}</> : <><Lock size={14} /> Faltam {reqs.filter((r) => !r.ok).length} requisito(s)</>}
              </button>
            ) : <div className="muted small co-later"><Lock size={12} /> Disponível depois do nível {L.id - 1}. O progresso acima já conta.</div>}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- escala semanal ---------- */

function ShiftBoard({ state }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const posts = state.staff.posts;
  const now = weekHour(state.time.hour);
  const today = Math.floor(now / 24);
  const KINDS = DCT.sim.incidents.KINDS;
  const waiting = (role) => state.incidents.filter((i) => i.status === 'open' && SD.roles[role].handles.includes(i.kind)).length;
  const LW = 168, RW = 92, RH = 30, HEAD = 22;
  const roles = Object.keys(SD.roles);
  const cw = Math.max(1, (width - LW - RW) / 168);
  const H = HEAD + roles.length * RH;
  const rows = roles.map((r) => {
    const ps = posts.filter((p) => p.role === r);
    const cnt = Array.from({ length: 168 }, (_, wh) => ps.filter((p) => covers(p, wh)).length);
    return { r, ps, cnt, pct: cnt.filter((c) => c > 0).length / 168, wait: waiting(r) };
  });
  const move = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left - LW, y = e.clientY - box.top - HEAD;
    const wh = Math.floor(x / cw), ri = Math.floor(y / RH);
    if (wh < 0 || wh >= 168 || ri < 0 || ri >= roles.length) return setHover(null);
    setHover({ wh, ri, x: e.clientX - box.left, y: e.clientY - box.top });
  };
  let tip = null;
  if (hover) {
    const row = rows[hover.ri];
    const who = row.ps.filter((p) => covers(p, hover.wh));
    const abs = state.time.hour - now + hover.wh;
    tip = (
      <div className="co-tip" style={{ left: Math.min(hover.x + 12, width - 240), top: hover.y + 14 }}>
        <b>{DAYS[Math.floor(hover.wh / 24)]} {String(hover.wh % 24).padStart(2, '0')}h · {SD.roles[row.r].short}</b>
        {who.length ? who.map((p) => <div key={p.id}>{onShift(p, abs).name} <span className="muted">({SD.seniority[p.seniority].label.toLowerCase()}{p.coverage === '24x7' ? ', plantão' : ''})</span></div>)
          : <div className="c-amber">Sem cobertura: {SD.roles[row.r].handles.slice(0, 3).map((k) => KINDS[k].title.toLowerCase()).join(', ')}… esperam você.</div>}
      </div>
    );
  }
  return (
    <div className="co-shift" ref={ref}>
      {width > 0 && (
        <svg width={width} height={H} onMouseMove={move} onMouseLeave={() => setHover(null)}>
          {DAYS.map((d, i) => (
            <g key={d}>
              {i >= 5 && <rect x={LW + i * 24 * cw} y={HEAD} width={24 * cw} height={H - HEAD} className="co-sh-weekend" />}
              <text x={LW + (i * 24 + 12) * cw} y={14} className={'co-sh-day' + (i === today ? ' today' : '')} textAnchor="middle">{d}</text>
              {i > 0 && <line x1={LW + i * 24 * cw} x2={LW + i * 24 * cw} y1={HEAD - 4} y2={H} className="co-sh-sep" />}
            </g>
          ))}
          {rows.map((row, ri) => {
            const y = HEAD + ri * RH;
            const RI = ROLE_UI[row.r];
            return (
              <g key={row.r}>
                <foreignObject x={0} y={y} width={LW - 8} height={RH}>
                  <div className="co-sh-label"><RI.icon size={13} style={{ color: RI.color }} /><span>{SD.roles[row.r].short}</span><small>{row.ps.length || ''}</small></div>
                </foreignObject>
                <rect x={LW} y={y + 5} width={168 * cw} height={RH - 10} rx={4} className="co-sh-empty" />
                {row.cnt.map((c, wh) => {
                  if (!c) return null;
                  const run = wh > 0 && row.cnt[wh - 1] === c;
                  if (run) return null;
                  let end = wh;
                  while (end + 1 < 168 && row.cnt[end + 1] === c) end++;
                  return <rect key={wh} x={LW + wh * cw + 0.5} y={y + 5} width={(end - wh + 1) * cw - 1} height={RH - 10} rx={4} fill={RI.color} opacity={c > 1 ? 0.95 : 0.7} />;
                })}
                <foreignObject x={LW + 168 * cw + 8} y={y} width={RW - 8} height={RH}>
                  <div className="co-sh-pct">
                    <b>{Math.round(row.pct * 100)}%</b>
                    {row.wait > 0 && <span className={'co-wait' + (row.pct < 1 ? ' hot' : '')} title={row.wait + ' incidente(s) aberto(s) dessa função'}>{row.wait}</span>}
                  </div>
                </foreignObject>
              </g>
            );
          })}
          <line x1={LW + (now + 0.5) * cw} x2={LW + (now + 0.5) * cw} y1={HEAD - 6} y2={H} className="co-sh-now" />
          <circle cx={LW + (now + 0.5) * cw} cy={HEAD - 6} r={3.5} className="co-sh-now-dot" />
          {hover && <rect x={LW + hover.wh * cw} y={HEAD + hover.ri * RH + 3} width={Math.max(cw, 2)} height={RH - 6} className="co-sh-hover" />}
        </svg>
      )}
      {tip}
      <div className="co-sh-legend muted small">
        <span><i className="sw one" /> 1 posto</span><span><i className="sw two" /> 2+ postos</span><span><i className="sw none" /> sem cobertura</span>
        <span><i className="sw now" /> agora</span><span className="co-wait">n</span> incidentes abertos da função
      </div>
    </div>
  );
}

/* ---------- postos ---------- */

function WeekStrip({ post, now }) {
  return (
    <svg className="co-week" viewBox="0 0 168 8" preserveAspectRatio="none">
      {DAYS.map((_, d) => <rect key={d} x={d * 24 + 0.5} y={0} width={23} height={8} className="co-week-bg" />)}
      {post.coverage === '24x7'
        ? <rect x={0} y={0} width={168} height={8} fill={ROLE_UI[post.role].color} opacity={0.75} />
        : [0, 1, 2, 3, 4].map((d) => <rect key={d} x={d * 24 + 8} y={0} width={10} height={8} fill={ROLE_UI[post.role].color} opacity={0.75} />)}
      <rect x={now} y={-1} width={1.2} height={10} fill="#fff" />
    </svg>
  );
}

function PostCard({ state, post }) {
  const ui = useUI();
  const act = useAct();
  const St = DCT.sim.staff;
  const I = DCT.sim.incidents;
  const h = state.time.hour;
  const role = SD.roles[post.role];
  const RI = ROLE_UI[post.role];
  const st = St.status(state, post);
  const job = St.job(state, post);
  const shift = onShift(post, h);
  const kinds = I.KINDS;
  const fire = () => ui.confirm({
    title: 'Desligar ' + role.label,
    text: 'A rescisão (aviso prévio, multa do FGTS e verbas) custa ' + U.fmtMoney(St.severance(post)) + '. Incidentes dessa função voltam a depender de você.',
    confirmLabel: 'Desligar', danger: true,
    onConfirm: () => act(St.fire(state, post.id)),
  });
  const STATUS = { busy: 'Em atendimento', idle: 'No turno, livre', off: 'Fora do turno' };
  const prog = job ? Math.min(1, (h - job.repairStartedAt) / Math.max(1, job.repairEndsAt - job.repairStartedAt)) : 0;
  return (
    <div className={'co-post st-' + st} style={{ '--role': RI.color }}>
      <div className="co-post-top">
        <span className="co-post-ico"><RI.icon size={17} /></span>
        <div className="co-post-title">
          <b>{role.label}</b>
          <span className="muted small"><Stars n={SEN_STARS[post.seniority]} /> {SD.seniority[post.seniority].label} · {SD.coverage[post.coverage].label}</span>
        </div>
        <button className="btn small ghost danger" onClick={fire} title="Desligar">Desligar</button>
      </div>
      <div className="co-faces">
        {post.names.map((n) => <Face key={n} name={n} role={post.role} size={28} dim={st === 'off' || n !== shift.name} />)}
        <span className="co-faces-txt">{post.coverage === '24x7'
          ? <>{shift.night ? <Moon size={12} /> : <Sun size={12} />} No turno: <b>{shift.name}</b> <span className="muted">({shift.night ? '19h–7h' : '7h–19h'})</span></>
          : <>{post.names[0]} <span className="muted">· seg–sex 8h–18h</span></>}</span>
      </div>
      <div className={'co-post-status ' + st}>
        <span className="co-pulse" />{STATUS[st]}
        {st === 'off' && <span className="muted small"> · volta {weekday(h) >= 4 && (weekday(h) > 4 || h % 24 >= 18) ? 'segunda' : h % 24 < 8 ? 'hoje' : 'amanhã'} às 8h</span>}
      </div>
      {job && (
        <div className="co-job">
          <div><Wrench size={12} /> {I.title(state, job)} <span className="muted">· faltam {U.fmtDuration(job.repairEndsAt - h)}</span></div>
          <div className="co-job-bar"><i style={{ width: prog * 100 + '%' }} /></div>
        </div>
      )}
      <CrewBox state={state} post={post} />
      <WeekStrip post={post} now={weekHour(h)} />
      <div className="co-post-foot">
        <span className="co-handles">{role.handles.map((k) => <span key={k} className="co-chip sm">{kinds[k].title}</span>)}</span>
      </div>
      <div className="co-post-foot">
        <span className="muted small" title={'Desde ' + U.fmtDate(post.hiredAt, false)}><Check size={11} /> {post.jobs} atendimento(s)</span>
        <b className="mono">{U.fmtMoney(St.postCost(post))}<small className="muted">/mês</small></b>
      </div>
    </div>
  );
}

/** Moral, cansaço, férias, curso e pedido de aumento de um posto. */
function CrewBox({ state, post }) {
  const act = useAct();
  const C = DCT.sim.crew;
  C.ensure(post);
  const h = state.time.hour;
  const away = C.away(state, post);
  const T = C.TRAIN[post.seniority], tb = C.trainBlock(state, post);
  const bar = (v, bad) => <div className="crew-bar"><i style={{ width: v + '%', background: bad ? '#ef4444' : v > 60 ? '#22c55e' : '#f59e0b' }} /></div>;
  return (
    <div className="crew">
      <div className="crew-row" title="Moral: abaixo de 30 a pessoa pode pedir demissão; acima de 80 repara 10% mais rápido">
        <span>Moral</span>{bar(post.morale, post.morale < 30)}<small className="muted">{C.mood(post)}</small>
      </div>
      <div className="crew-row" title="Cansaço: sobe atendendo chamados (mais de madrugada) e desce fora do turno; acima de 70 o reparo leva 30% mais">
        <span>Cansaço</span><div className="crew-bar"><i style={{ width: post.fatigue + '%', background: post.fatigue > 70 ? '#ef4444' : post.fatigue > 45 ? '#f59e0b' : '#38bdf8' }} /></div><small className="muted">{Math.round(post.fatigue)}%</small>
      </div>
      {away === 'vacation' && <div className="crew-note">De férias até {U.fmtDate(post.vacation.to, false)}</div>}
      {away === 'training' && <div className="crew-note">Em curso até {U.fmtDate(post.training.until, false)}: vira {SD.seniority[post.training.to].label.toLowerCase()}</div>}
      {!away && post.vacation && post.vacation.from > h && (
        <div className="crew-note">Férias a partir de {U.fmtDate(post.vacation.from, false)} <button className="btn tiny" onClick={() => act(C.postponeVacation(state, post.id))}>Adiar (−moral)</button></div>
      )}
      {post.quitAt && <div className="crew-note bad">Pediu demissão: sai em {U.fmtDate(post.quitAt, false)}</div>}
      {post.ask && (
        <div className="crew-note warn">
          Pediu {Math.round(post.ask.pct * 100)}% de aumento (+{U.fmtMoney(Math.round(DCT.sim.staff.postCost(post) * post.ask.pct))}/mês)
          <span className="crew-btns"><button className="btn tiny primary" onClick={() => act(C.answerRaise(state, post.id, true))}>Dar aumento</button><button className="btn tiny" onClick={() => act(C.answerRaise(state, post.id, false))}>Negar</button></span>
        </div>
      )}
      {T && !away && (
        <button className="btn tiny" disabled={!!tb} title={tb || ''} onClick={() => act(C.train(state, post.id))}>Curso para {SD.seniority[T.to].label.toLowerCase()} · {U.fmtMoney(T.cost)} · {T.days} dias</button>
      )}
    </div>
  );
}

function Slots({ used, max, next }) {
  return (
    <div className="co-slots" title={used + ' de ' + max + ' postos usados'}>
      {Array.from({ length: max }, (_, i) => <i key={i} className={i < used ? 'on' : ''} />)}
      {next && <span className="muted small">+{next.maxPosts - max} no {next.short}</span>}
    </div>
  );
}

function HireForm({ state, onDone }) {
  const act = useAct();
  const St = DCT.sim.staff;
  const [role, setRole] = useState('tech');
  const [sen, setSen] = useState('pl');
  const [cov, setCov] = useState('business');
  const monthly = St.monthlyCost(role, sen, cov);
  const fee = St.hireCost(role, sen, cov);
  const max = DCT.sim.sites.tierLevel(state).maxPosts;
  const full = state.staff.posts.length >= max;
  const R = SD.roles[role];
  const kinds = DCT.sim.incidents.KINDS;
  const ps = state.staff.posts.filter((p) => p.role === role);
  const covNow = Array.from({ length: 168 }, (_, wh) => ps.some((p) => covers(p, wh))).filter(Boolean).length;
  const fake = { coverage: cov };
  const covAfter = Array.from({ length: 168 }, (_, wh) => ps.some((p) => covers(p, wh)) || covers(fake, wh)).filter(Boolean).length;
  const hire = () => { const r = St.hire(state, role, sen, cov); act(r, { sound: 'success' }); if (r.ok) onDone(); };
  return (
    <div className="co-hire">
      <div className="co-hire-roles">
        {Object.entries(SD.roles).map(([id, r]) => {
          const RI = ROLE_UI[id];
          return (
            <button key={id} className={'co-hire-role' + (id === role ? ' on' : '')} style={{ '--role': RI.color }} onClick={() => setRole(id)}>
              <span className="co-post-ico"><RI.icon size={16} /></span>
              <b>{r.label}</b>
              <span className="muted small">{r.desc}</span>
              <span className="small mono">{U.fmtMoney(r.salary)} de salário</span>
            </button>
          );
        })}
      </div>
      <div className="co-hire-opts">
        <div className="muted small">Senioridade</div>
        <div className="co-seg">
          {Object.entries(SD.seniority).map(([id, s]) => (
            <button key={id} className={id === sen ? 'on' : ''} onClick={() => setSen(id)}>
              <Stars n={SEN_STARS[id]} /><b>{s.label}</b><small>reparo ×{s.speed} · custo ×{s.mult}</small>
            </button>
          ))}
        </div>
        <div className="muted small">Cobertura</div>
        <div className="co-seg">
          {Object.entries(SD.coverage).map(([id, c]) => (
            <button key={id} className={id === cov ? 'on' : ''} onClick={() => setCov(id)}>
              {id === '24x7' ? <Moon size={14} /> : <Clock size={14} />}<b>{c.label}</b><small>{c.detail}</small>
            </button>
          ))}
        </div>
        <div className="co-hire-impact">
          <span>Cobertura semanal de {R.short}</span>
          <div className="co-impact-bar"><i className="after" style={{ width: (covAfter / 168) * 100 + '%', background: ROLE_UI[role].color }} /><i style={{ width: (covNow / 168) * 100 + '%' }} /></div>
          <b>{Math.round((covNow / 168) * 100)}% → {Math.round((covAfter / 168) * 100)}%</b>
        </div>
        <div className="muted small">Atende sozinho: {R.handles.map((k) => kinds[k].title.toLowerCase()).join(', ')}.</div>
        <div className="co-hire-foot">
          <div>
            <div><b className="mono">{U.fmtMoney(monthly)}</b><span className="muted">/mês com encargos</span></div>
            <div className="muted small">Recrutamento {U.fmtMoney(fee)} · rescisão {U.fmtMoney(monthly * SD.SEVERANCE_MONTHS)}</div>
          </div>
          <button className="btn primary" disabled={full || state.money < fee} onClick={hire}>
            <UserPlus size={14} /> {full ? 'Limite de postos' : 'Contratar'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Team({ state }) {
  const St = DCT.sim.staff;
  const P = DCT.sim.progression;
  const [hiring, setHiring] = useState(false);
  const posts = state.staff.posts;
  const SI = DCT.sim.sites;
  const lv = SI.tierLevel(state);
  return (
    <Panel title={<><Users size={14} /> Equipe{SI.many(state) ? ' · ' + SI.name(state) : ''}</>}
      right={<button className={'btn small' + (hiring ? '' : ' primary')} onClick={() => setHiring(!hiring)}>{hiring ? <><X size={13} /> Fechar</> : <><UserPlus size={13} /> Contratar</>}</button>}>
      <div className="co-team-head">
        <Slots used={posts.length} max={lv.maxPosts} next={SI.isHq(state) ? P.next(state) : null} />
        <span className="muted small">{St.headcount(state)} pessoa(s) · folha {U.fmtMoney(St.payroll(state))}/mês</span>
      </div>
      {hiring && <HireForm state={state} onDone={() => setHiring(false)} />}
      {posts.length ? (
        <div className="co-posts">{posts.map((p) => <PostCard key={p.id} state={state} post={p} />)}</div>
      ) : !hiring && (
        <Empty>Ninguém contratado: todo incidente depende de você (ou de suporte terceirizado, pago por chamado). Durante o turno, cada posto pega sozinho os incidentes da sua função e paga só as peças.</Empty>
      )}
    </Panel>
  );
}

/* ---------- objetivos ---------- */

const CHAPTERS = [
  { title: 'Primeiros passos', ids: ['rack', 'network', 'isp', 'server_online', 'first_contract', 'cooling'] },
  { title: 'Operação', ids: ['oob', 'ups', 'staff', 'cluster', 'live_migration', 'ha'] },
  { title: 'Crescimento', ids: ['profit_month', 'contracts_5', 'mrr_20k', 'racks_5', 'rep_70'] },
  { title: 'Mercado', ids: ['rival_win', 'share_5', 'top_3'] },
  { title: 'Eventos', ids: ['campaign', 'urgent_ok', 'audit_ok', 'bf_ok'] },
  { title: 'Tecnologia', ids: ['tech_first', 'pue_15', 'tech_6'] },
  { title: 'Segurança', ids: ['edge_hardened', 'patch_all', 'ddos_mitigated'] },
  { title: 'IA e GPUs', ids: ['gpu_first', 'ai_client', 'liquid'] },
  { title: 'Expansão', ids: ['level_2', 'level_3', 'level_4'] },
];
const GO = {
  rack: 'floor', network: 'shop', isp: 'shop', server_online: 'dcim', first_contract: 'contracts', cooling: 'shop',
  oob: 'dcim', ups: 'shop', cluster: 'virt', live_migration: 'virt', ha: 'virt',
  rival_win: 'contracts', share_5: 'market', top_3: 'market',
  gpu_first: 'shop', ai_client: 'contracts', liquid: 'research',
  campaign: 'events', urgent_ok: 'contracts', audit_ok: 'events', bf_ok: 'events',
  tech_first: 'research', pue_15: 'research', tech_6: 'research',
  edge_hardened: 'security', patch_all: 'security', ddos_mitigated: 'security',
  profit_month: 'finance', contracts_5: 'contracts', mrr_20k: 'contracts', racks_5: 'floor', rep_70: 'contracts',
};

function Ring({ value, size = 34 }) {
  const r = size / 2 - 3, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="co-ring">
      <circle cx={size / 2} cy={size / 2} r={r} className="bg" />
      <circle cx={size / 2} cy={size / 2} r={r} className="fg" strokeDasharray={c} strokeDashoffset={c * (1 - value)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </svg>
  );
}

function Objectives({ state }) {
  const ui = useUI();
  const LIST = DCT.sim.objectives.LIST;
  const by = Object.fromEntries(LIST.map((o) => [o.id, o]));
  const done = state.objectives.done;
  const earned = U.sum(LIST.filter((o) => done.includes(o.id)), (o) => o.reward);
  const total = U.sum(LIST, (o) => o.reward);
  const nextId = LIST.find((o) => !done.includes(o.id))?.id;
  return (
    <Panel title={<><Trophy size={14} /> Objetivos</>} right={<span className="muted small">{done.length}/{LIST.length} · bônus {U.fmtMoney(earned)} de {U.fmtMoney(total)}</span>}>
      <div className="co-chapters">
        {CHAPTERS.map((ch) => {
          const items = ch.ids.map((id) => by[id]).filter(Boolean);
          const n = items.filter((o) => done.includes(o.id)).length;
          return (
            <div key={ch.title} className={'co-chapter' + (n === items.length ? ' complete' : '')}>
              <div className="co-ch-head">
                <Ring value={n / items.length} />
                <div><b>{ch.title}</b><span className="muted small">{n}/{items.length} concluídos</span></div>
              </div>
              <ul>
                {items.map((o) => {
                  const ok = done.includes(o.id);
                  const go = GO[o.id];
                  return (
                    <li key={o.id} className={(ok ? 'ok' : '') + (o.id === nextId ? ' next' : '')}>
                      <span className="co-obj-check">{ok ? <Check size={12} /> : null}</span>
                      <span className="co-obj-txt">{o.text}</span>
                      <b className="co-obj-rew">{ok ? '✓ ' : '+'}{U.fmtMoney(o.reward)}</b>
                      {!ok && go && <button className="co-obj-go" title="Ir para a tela" onClick={() => ui.setView(go)}><ChevronRight size={14} /></button>}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

/* ---------- tela ---------- */

export default function Company() {
  const { state, snap } = useGame();
  const P = DCT.sim.progression;
  const cur = P.level(state);
  const nx = P.next(state);
  const [sel, setSel] = useState(null);
  const selId = sel || (nx ? nx.id : cur.id);
  const St = DCT.sim.staff;
  const posts = state.staff.posts;
  const onDuty = posts.filter((p) => St.onDuty(state, p)).length;
  const since = state.time.hour - 30 * 24;
  const recent = state.incidents.filter((i) => i.resolvedAt != null && i.resolvedAt >= since);
  const byTeam = recent.filter((i) => i.staff).length;
  const nxReqs = nx ? levelReqs(state, snap, nx) : [];
  const LIST = DCT.sim.objectives.LIST;
  return (
    <div className="view-scroll co">
      <Profile state={state} />
      <div className="ct-kpis">
        <div className="ct-kpi"><span><Building2 size={13} /> Instalação</span><b>Nível {cur.id}</b><small className="muted">{cur.name}</small></div>
        <div className="ct-kpi"><span><ChevronRight size={13} /> Próxima expansão</span><b>{nx ? Math.round(avgProgress(nxReqs) * 100) + '%' : '—'}</b>
          <small className="muted">{nx ? nxReqs.filter((r) => r.ok).length + '/' + nxReqs.length + ' requisitos · ' + nx.short : 'nível máximo'}</small></div>
        <div className="ct-kpi"><span><Users size={13} /> Equipe</span><b>{onDuty}<small> de {posts.length} no turno</small></b><small className="muted">{St.headcount(state)} pessoa(s) · folha {U.fmtMoney(St.payroll(state))}/mês</small></div>
        <div className="ct-kpi"><span><Wrench size={13} /> Incidentes (30 dias)</span><b>{byTeam}<small> de {recent.length}</small></b><small className="muted">resolvidos pela equipe</small></div>
        <div className="ct-kpi"><span><Trophy size={13} /> Objetivos</span><b>{state.objectives.done.length}<small>/{LIST.length}</small></b><small className="muted">reputação {U.fmtNum(state.reputation)}</small></div>
      </div>

      <Panel title={<><Building2 size={14} /> Caminho de expansão</>} right={<span className="muted small">Clique num nível para ver detalhes</span>}>
        <LevelPath state={state} snap={snap} sel={selId} onSel={setSel} />
        <LevelDetail state={state} snap={snap} id={selId} />
      </Panel>

      <Panel title={<><Clock size={14} /> Escala da semana</>} right={<span className="muted small">{DAYS[weekday(state.time.hour)]} {String(state.time.hour % 24).padStart(2, '0')}h · passe o mouse para ver quem está no turno</span>}>
        <ShiftBoard state={state} />
      </Panel>

      <Team state={state} />
      <Objectives state={state} />
      <Endgame state={state} />
      <Achievements state={state} />
      <CompanyTimeline state={state} />
    </div>
  );
}
