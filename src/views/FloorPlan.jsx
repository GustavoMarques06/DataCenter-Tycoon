/**
 * Tela de construção: planta baixa da sala (Canvas 2D), modo de
 * posicionamento de equipamentos de piso e mapa de calor.
 */
import { useEffect, useRef, useState } from 'react';
import DCT from '../game';
import { useGame } from '../ui/useGame';
import { useUI, useAct } from '../ui/UIContext';
import { U, EQ, inventoryGroups } from '../ui/helpers';
import { drawFloor, tileFromEvent, PAD } from '../ui/floorRenderer';
import { CategoryIcon } from '../ui/icons';
import { play } from '../ui/sound';
import { MousePointer2, Flame } from 'lucide-react';

function Tooltip({ state, snap, hover }) {
  if (!hover) return null;
  const I = DCT.sim.infra;
  const ent = I.floorAt(state, hover.tile.x, hover.tile.y);
  const temp = DCT.sim.cooling.tileTemp(state, snap.thermalCtx, hover.tile.x, hover.tile.y);
  let lines = [];
  if (ent) {
    const m = EQ[ent.model];
    lines.push(<b key="n">{ent.name} · {m.name}</b>);
    if (m.category === 'rack') {
      const devs = I.devicesInRack(state, ent.id);
      lines.push(<span key="r">{devs.length} equipamento(s) · {U.fmtNum(snap.rackKW[ent.id] || 0, 2)} kW</span>);
    }
    if (m.category === 'ups') lines.push(<span key="u">Bateria {U.fmtNum(ent.charge || 0, 1)} / {m.batteryKWh} kWh</span>);
    if (ent.status !== 'ok') lines.push(<span key="s" className="c-red">{ent.status === 'repairing' ? 'Em reparo' : 'Com falha'}</span>);
  }
  lines.push(<span key="t">Posição ({hover.tile.x + 1}, {hover.tile.y + 1}) · {U.fmtNum(temp, 1)} °C</span>);
  return <div className="floor-tip" style={{ left: hover.px + 14, top: hover.py + 14 }}>{lines}</div>;
}

export default function FloorPlan() {
  const { state, snap } = useGame();
  const ui = useUI();
  const act = useAct();
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const [tile, setTile] = useState(40);
  const [hover, setHover] = useState(null); // { tile:{x,y}, px, py }

  // Ajusta o tamanho do tile à largura disponível.
  useEffect(() => {
    const el = wrapRef.current;
    const ro = new ResizeObserver(() => {
      const t = Math.floor((el.clientWidth - PAD * 2 - 4) / state.room.width);
      setTile(U.clamp(t, 28, 64));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [state.room.width]);

  useEffect(() => {
    drawFloor(canvasRef.current, state, snap, {
      tile, hover: hover && hover.tile, selection: ui.selection, buildModel: ui.buildModel, heatmap: ui.heatmap,
    });
  });

  const onMove = (e) => {
    const t = tileFromEvent(e, canvasRef.current, state, tile);
    const rect = wrapRef.current.getBoundingClientRect();
    setHover(t ? { tile: t, px: e.clientX - rect.left + wrapRef.current.scrollLeft, py: e.clientY - rect.top + wrapRef.current.scrollTop } : null);
  };

  const onClick = (e) => {
    const t = tileFromEvent(e, canvasRef.current, state, tile);
    if (!t) return;
    if (ui.buildModel) {
      const r = act(DCT.sim.infra.placeFloor(state, ui.buildModel, t.x, t.y), { sound: 'place' });
      if (r.ok) {
        if (!DCT.sim.infra.inventoryCount(state, ui.buildModel)) ui.setBuildModel(null);
        if (EQ[DCT.sim.infra.floorById(state, r.id).model].category === 'rack') ui.select(r.id);
      }
      return;
    }
    const ent = DCT.sim.infra.floorAt(state, t.x, t.y);
    if (ent) play('click');
    ui.select(ent ? ent.id : null);
  };

  const floorStock = inventoryGroups(state, 'floor');
  const buildName = ui.buildModel ? EQ[ui.buildModel].name : null;

  return (
    <div className="floor-view">
      <div className="floor-toolbar">
        <button className={'tool' + (!ui.buildModel ? ' on' : '')} onClick={() => ui.setBuildModel(null)}><MousePointer2 size={15} />Selecionar</button>
        {floorStock.map(({ model, count }) => (
          <button key={model} className={'tool' + (ui.buildModel === model ? ' on' : '')} onClick={() => { play('click'); ui.setBuildModel(model); }}>
            <CategoryIcon category={EQ[model].category} size={15} />{EQ[model].name} <span className="tool-count">×{count}</span>
          </button>
        ))}
        {!floorStock.length && (
          <span className="muted small">Estoque de piso vazio — <button className="link" onClick={() => ui.setView('shop')}>compre racks, refrigeração e energia na Loja</button>.</span>
        )}
        <div className="spacer" />
        <label className="toggle">
          <input type="checkbox" checked={ui.heatmap} onChange={(e) => { play('toggle'); ui.setHeatmap(e.target.checked); }} /><Flame size={15} /> Mapa de calor
        </label>
      </div>
      <div className="floor-hint">
        {buildName
          ? <>Posicionando <b>{buildName}</b>: clique em uma posição livre. Botão direito ou <kbd>Esc</kbd> cancela.</>
          : 'Clique em um equipamento para ver detalhes. Racks recebem servidores, switches e roteadores pelo painel à direita.'}
      </div>
      <div className="floor-wrap" ref={wrapRef} onMouseLeave={() => setHover(null)}>
        <canvas ref={canvasRef} className={ui.buildModel ? 'building' : ''}
          onMouseMove={onMove} onClick={onClick}
          onContextMenu={(e) => { e.preventDefault(); ui.setBuildModel(null); }} />
        <Tooltip state={state} snap={snap} hover={hover} />
      </div>
      <div className="floor-legend">
        <span className="lg-rack"><CategoryIcon category="rack" size={14} />Rack</span>
        <span className="lg-crac"><CategoryIcon category="cooling" size={14} />Ar de precisão</span>
        <span className="lg-ups"><CategoryIcon category="ups" size={14} />UPS</span>
        <span className="lg-panel"><CategoryIcon category="panel" size={14} />Quadro elétrico</span>
        <span className="lg-gen"><CategoryIcon category="generator" size={14} />Gerador</span>
        <span className="muted">Barras no rack: <b className="c-blue">servidor</b> · <b className="c-green">switch</b> · <b className="c-purple">roteador</b> · <b className="c-red">falha</b></span>
      </div>
    </div>
  );
}
