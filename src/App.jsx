/**
 * Componente raiz: layout, estado da interface, atalhos de teclado,
 * salvar/carregar e diálogos.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DCT from './game';
import { UIContext } from './ui/UIContext';
import { play } from './ui/sound';
import TopBar from './components/TopBar';
import Sidebar from './components/Sidebar';
import EventLog from './components/EventLog';
import Sheet from './components/Sheet';
import DetailsPanel from './components/DetailsPanel';
import Tutorial from './components/Tutorial';
import SaveManager from './components/SaveManager';
import { Toasts, WelcomeModal, GameOverModal, ConfirmModal, HelpModal } from './components/Overlays';
import { setting, onSettings } from './ui/settings';
import Guide from './components/Guide';
import Dashboard from './views/Dashboard';
import FloorPlan from './views/FloorPlan';
import Shop from './views/Shop';
import Contracts from './views/Contracts';
import Incidents from './views/Incidents';
import Finance from './views/Finance';
import Dcim from './views/Dcim';
import Terminal, { queueTerminal } from './views/Terminal';
import Company from './views/Company';
import Virtualization from './views/Virtualization';
import Market from './views/Market';
import Research from './views/Research';
import Events from './views/Events';
import Security from './views/Security';
import Sites from './views/Sites';
import WinDesktop from './views/WinDesktop';
import Office from './views/Office';
import Exterior from './views/Exterior';

/** Atalhos de tela (H liga o mapa de calor). */
const GO = { i: 'incidents', n: 'contracts', o: 'office', p: 'exterior', m: 'floor', h: 'floor' };
const VIEW_COMPONENTS = { office: Office, exterior: Exterior, dashboard: Dashboard, floor: FloorPlan, shop: Shop, contracts: Contracts, incidents: Incidents, finance: Finance, dcim: Dcim, terminal: Terminal, company: Company, virt: Virtualization, market: Market, research: Research, events: Events, security: Security, sites: Sites };

export default function App({ isNew }) {
  const [view, setView] = useState('floor');
  const [dcimTab, setDcimTab] = useState('topology');
  const [cableDraft, setCableDraft] = useState(null);
  const [selection, select] = useState(null);
  const [buildModel, setBuildModel] = useState(null);
  const [heatmap, setHeatmap] = useState(false);
  const [tech, setTech] = useState(() => { const c = DCT.engine.state.research && DCT.engine.state.research.current; return c ? c.id : 'containment'; });
  const [toasts, setToasts] = useState([]);
  const [rdp, setRdp] = useState(null);
  useEffect(() => DCT.bus.on('rdp', (id) => setRdp(id)), []);
  const [modal, setModal] = useState(() => (DCT.engine.state.gameOver ? { type: 'gameover' } : isNew ? { type: 'welcome' } : null));
  const toastSeq = useRef(0);

  const toast = useCallback((msg, level = 'info') => {
    const id = ++toastSeq.current;
    setToasts((t) => [...t.slice(-2), { id, msg, level }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2800);
  }, []);

  const resetUI = () => { select(null); setBuildModel(null); };

  const newGame = useCallback(() => {
    DCT.engine.setState(DCT.sim.newGame());
    DCT.save.save(DCT.engine.state);
    resetUI();
    setView('floor');
    setModal({ type: 'welcome' });
  }, []);

  /** Coloca um save já validado (DCT.save.load/parse) em jogo. */
  const applyLoaded = useCallback((r) => {
    play('success');
    DCT.engine.setState(r.state);
    DCT.save.save(DCT.engine.state); // vira o save automático, para não se perder ao fechar a aba
    resetUI();
    setModal(r.state.gameOver ? { type: 'gameover' } : null);
    toast(r.msg, 'success');
  }, [toast]);

  const loadGame = useCallback(() => {
    const r = DCT.save.load();
    if (!r.ok) { play('error'); toast(r.msg, 'error'); return; }
    applyLoaded(r);
  }, [toast, applyLoaded]);

  const openSaves = useCallback(() => setModal({ type: 'saves' }), []);

  const saveGame = useCallback(() => {
    const r = DCT.save.save(DCT.engine.state);
    play(r.ok ? 'success' : 'error');
    toast(r.msg, r.ok ? 'success' : 'error');
  }, [toast]);

  /** Começa o tutorial do zero com o tempo pausado e a planta aberta. */
  const startTutorial = useCallback(() => {
    DCT.sim.tutorial.start(DCT.engine.state);
    if (!DCT.engine.paused) DCT.engine.togglePause();
    setView('floor');
    DCT.engine.refresh();
  }, []);

  const viewRef = useRef(view);
  viewRef.current = view;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const buildModelRef = useRef(buildModel);
  buildModelRef.current = buildModel;
  const saveGameRef = useRef(saveGame);
  saveGameRef.current = saveGame;

  const confirm = useCallback((opts) => setModal({ type: 'confirm', ...opts }), []);
  const confirmNewGame = useCallback(() => confirm({
    title: 'Novo jogo', text: 'O progresso atual será substituído pelo novo jogo. Continuar?',
    confirmLabel: 'Começar do zero', danger: true, onConfirm: newGame,
  }), [confirm, newGame]);

  // Falência
  useEffect(() => DCT.bus.on('gameover', () => setModal({ type: 'gameover' })), []);
  useEffect(() => DCT.bus.on('help', () => setModal({ type: 'help' })), []);
  const [guide, setGuide] = useState(null);
  useEffect(() => DCT.bus.on('guide', (id) => setGuide({ id: typeof id === 'string' ? id : null, k: Date.now() })), []);
  useEffect(() => DCT.bus.on('goview', (v) => VIEW_COMPONENTS[v] && setView(v)), []);

  // Pausa ao sair da aba (opcional) e classe de "menos animação"
  useEffect(() => {
    const onVis = () => { if (document.hidden && setting('pauseOnBlur') && !DCT.engine.paused) DCT.engine.togglePause(); };
    document.addEventListener('visibilitychange', onVis);
    const rm = () => document.body.classList.toggle('reduce-motion', !!setting('reduceMotion'));
    rm(); const off = onSettings(rm);
    return () => { document.removeEventListener('visibilitychange', onVis); off(); };
  }, []);

  // Salva ao fechar a aba
  useEffect(() => {
    const onUnload = () => DCT.save.save(DCT.engine.state);
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  // Atalhos de teclado
  useEffect(() => {
    const onKey = (e) => {
      // Não intercepta digitação em campos de texto/listas (checkbox continua liberando atalhos).
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveGameRef.current(); return; }
      if (e.target.closest('select, textarea, input:not([type=checkbox]):not([type=radio])')) return;
      if (e.code === 'Space') { e.preventDefault(); play('toggle'); DCT.engine.togglePause(); }
      else if (e.key === '1' || e.key === '2' || e.key === '3') { play('toggle'); DCT.engine.setSpeed(Number(e.key) - 1); }
      else if ((e.key === 'g' || e.key === 'G') && !e.ctrlKey && !e.metaKey && !document.querySelector('.modal, .wd-screen, .gd')) { e.preventDefault(); setGuide({ id: null, k: Date.now() }); }
      else if (e.key === '?') { if (!document.querySelector('.modal')) setModal({ type: 'help' }); }
      else if (!e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('.modal, .wd-screen') && GO[e.key.toLowerCase()]) {
        const k = e.key.toLowerCase();
        if (k === 'h') { if (viewRef.current !== 'floor') setView('floor'); setHeatmap((v) => !v); }
        else setView(GO[k]);
        play('click');
      }
      else if (e.key === 'Escape') {
        if (document.querySelector('.modal, .wd-screen')) return;
        if (viewRef.current !== 'floor' && !selectionRef.current && !buildModelRef.current) { setView('floor'); return; }
        if (!buildModelRef.current) select(null);
        setBuildModel(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** Passa a operar outro site: limpa seleção, construção e cabo em andamento. */
  const switchSite = useCallback((id) => {
    const r = DCT.sim.sites.switchTo(DCT.engine.state, id);
    play(r.ok ? 'toggle' : 'error');
    if (r.ok) { select(null); setBuildModel(null); setCableDraft(null); toast(r.msg, 'success'); }
    DCT.engine.refresh();
  }, [toast]);

  const ui = useMemo(() => ({
    view, setView, selection, select, buildModel, setBuildModel, heatmap, setHeatmap, switchSite,
    dcimTab, setDcimTab, cableDraft, setCableDraft, tech, setTech,
    openTerminal: (cmds) => { queueTerminal(cmds || []); setView('terminal'); },
    openRdp: (id) => setRdp(id),
    toast, confirm, newGame, loadGame, saveGame, confirmNewGame, startTutorial, openSaves,
  }), [view, selection, buildModel, heatmap, dcimTab, cableDraft, tech, toast, confirm, newGame, loadGame, saveGame, confirmNewGame, startTutorial, openSaves, switchSite]);

  const View = VIEW_COMPONENTS[view];
  const closeModal = () => setModal(null);

  return (
    <UIContext.Provider value={ui}>
      <div className="app">
        <TopBar />
        <Sidebar />
        <main className={'main' + (view !== 'floor' && view !== 'office' && view !== 'exterior' ? ' has-sheet' : '')}>
          {view === 'office' ? <Office /> : view === 'exterior' ? <Exterior /> : <FloorPlan />}
          {view !== 'floor' && view !== 'office' && view !== 'exterior' && <Sheet><View /></Sheet>}
        </main>
        <DetailsPanel />
        <EventLog />
      </div>
      <Tutorial />
      <Toasts toasts={toasts} />
      {rdp && <WinDesktop key={rdp} devId={rdp} onClose={() => setRdp(null)} />}
      {modal?.type === 'welcome' && <WelcomeModal onClose={closeModal} onTutorial={() => { startTutorial(); closeModal(); }} />}
      {modal?.type === 'gameover' && <GameOverModal onNewGame={newGame} onLoad={openSaves} />}
      {modal?.type === 'saves' && <SaveManager onClose={() => setModal(DCT.engine.state.gameOver ? { type: 'gameover' } : null)} onLoaded={applyLoaded} toast={toast} />}
      {modal?.type === 'confirm' && <ConfirmModal {...modal} onClose={closeModal} />}
      {modal?.type === 'help' && <HelpModal onClose={closeModal} />}
      {guide && <Guide start={guide.id} onClose={() => setGuide(null)} onGo={([v, tab]) => { setGuide(null); if (tab) setDcimTab(tab); setView(v); }} />}
    </UIContext.Provider>
  );
}
