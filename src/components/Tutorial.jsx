/**
 * Cartão do tutorial guiado: mostra o passo atual, destaca na tela onde
 * clicar (elementos com data-tut) e avança sozinho quando o estado real
 * cumpre o passo (DCT.sim.tutorial).
 */
import { useEffect, useRef, useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { play } from '../ui/sound';
import { openShopSite } from '../views/Shop';
import { GraduationCap, Lightbulb, ChevronDown, ChevronUp, X, MapPin, ArrowRight, Check, PackageCheck } from 'lucide-react';

const overlaps = (a, b) => b.width > 0 && !(b.right < a.left || b.left > a.right || b.bottom < a.top || b.top > a.bottom);

/**
 * Aplica a classe de destaque nos alvos do passo, rola até cada alvo novo e
 * troca o cartão de lado quando ele cobriria um alvo.
 */
function useHighlight(targets, view, stepId, cardRef, setSide) {
  const scrolled = useRef(new Set());
  useEffect(() => {
    scrolled.current = new Set();
  }, [stepId]);
  useEffect(() => {
    // O link do menu só pisca enquanto o jogador não está na tela certa.
    const list = targets.filter((k) => !(k.startsWith('nav-') && k === 'nav-' + view));
    const apply = () => {
      document.querySelectorAll('.tut-hl').forEach((el) => { if (!(el.dataset.tut || '').split(' ').some((t) => list.includes(t))) el.classList.remove('tut-hl'); });
      for (const k of list) {
        document.querySelectorAll('[data-tut~="' + k + '"]').forEach((el) => {
          el.classList.add('tut-hl');
          if (!k.startsWith('nav-') && !k.startsWith('site-') && k !== 'play' && !scrolled.current.has(k)) {
            scrolled.current.add(k);
            el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
          }
        });
      }
      const card = cardRef.current;
      if (!card) return;
      const c = card.getBoundingClientRect();
      const hl = [...document.querySelectorAll('.tut-hl')].map((el) => el.getBoundingClientRect());
      if (!hl.some((r) => overlaps(c, r))) return;
      // Lado oposto: mesma altura, espelhado na área principal (entre o menu e o painel da direita).
      const main = document.querySelector('.main');
      if (!main) return;
      const m = main.getBoundingClientRect();
      const onLeft = c.left - m.left < m.right - c.right;
      const left = onLeft ? m.right - 12 - c.width : m.left + 12;
      const alt = { left, right: left + c.width, top: c.top, bottom: c.bottom };
      if (!hl.some((r) => overlaps(alt, r))) setSide(onLeft ? 'right' : 'left');
    };
    apply();
    const id = setInterval(apply, 350);
    return () => { clearInterval(id); document.querySelectorAll('.tut-hl').forEach((el) => el.classList.remove('tut-hl')); };
  }, [targets.join(','), view, cardRef, setSide]);
}

export default function Tutorial() {
  const { state, snap } = useGame();
  const ui = useUI();
  const act = useAct();
  const T = DCT.sim.tutorial;
  const tut = T.ensure(state);
  const step = T.current(state);
  const [min, setMin] = useState(false);
  const [flash, setFlash] = useState(false);
  const [side, setSide] = useState('left');
  const cardRef = useRef(null);

  // Avança sozinho quando o passo é cumprido.
  useEffect(() => {
    if (T.update(state, snap) > 0) {
      play('objective');
      setMin(false);
      setFlash(true);
      DCT.engine.refresh();
    }
  });
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(false), 900);
    return () => clearTimeout(t);
  }, [flash]);

  useHighlight(step && !min ? step.targets || [] : [], ui.view, step && step.id, cardRef, setSide);
  useEffect(() => {
    document.body.classList.toggle('tut-right', !!step && side === 'right');
    return () => document.body.classList.remove('tut-right');
  }, [side, !!step]);
  if (!step) return null;

  const total = T.STEPS.length;
  const idx = tut.step;
  const hint = T.stockHint(state, step);
  const go = hint ? { view: hint.view } : step.go;
  const show = () => {
    play('click');
    ui.setView(go.view);
    if (go.site) openShopSite(go.site);
    if (go.select === 'rack') { const r = T.focusRack(state); if (r) ui.select(r); }
    setMin(false);
  };
  const last = idx === total - 1;

  if (min) {
    return (
      <button className={'tut-pill side-' + side} onClick={() => { play('click'); setMin(false); }} title="Abrir o tutorial">
        <GraduationCap size={15} /> Tutorial {idx + 1}/{total} · <b>{step.title}</b> <ChevronUp size={14} />
      </button>
    );
  }

  return (
    <aside ref={cardRef} className={'tut-card side-' + side + (flash ? ' flash' : '')} role="dialog" aria-label="Tutorial">
      <header>
        <GraduationCap size={16} className="tut-ico" />
        <span className="tut-count">Tutorial · passo {idx + 1} de {total}</span>
        <button className="icon-btn" onClick={() => setMin(true)} title="Minimizar"><ChevronDown size={15} /></button>
        <button className="icon-btn" onClick={() => act(T.skip(state))} title="Encerrar o tutorial"><X size={15} /></button>
      </header>
      <div className="tut-bar"><i style={{ width: ((idx + (last ? 1 : 0)) / total) * 100 + '%' }} /></div>
      <h3>{step.title}</h3>
      <p>{step.text}</p>
      {hint && <p className="tut-hint"><PackageCheck size={14} /> {hint.text}</p>}
      {step.tip && <p className="tut-tip"><Lightbulb size={13} /> {step.tip}</p>}
      <footer>
        {step.check
          ? <span className="tut-wait"><span className="tut-dot" /> O passo conclui sozinho quando você fizer isso.</span>
          : <span className="tut-wait" />}
        {go && <button className="btn small" onClick={show}><MapPin size={13} /> Mostrar onde</button>}
        {!step.check && (
          <button className="btn small primary" onClick={() => act(T.next(state), { quiet: !last, sound: last ? 'success' : 'click' })}>
            {last ? <><Check size={13} /> Concluir</> : <>Próximo <ArrowRight size={13} /></>}
          </button>
        )}
      </footer>
    </aside>
  );
}
