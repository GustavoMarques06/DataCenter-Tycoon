/**
 * Notificações (toasts) e diálogos modais.
 */
import { useState, useEffect } from 'react';
import DCT from '../game';
import { U } from '../ui/helpers';
import { GraduationCap } from 'lucide-react';

export function Toasts({ toasts }) {
  return (
    <div className="toasts">
      {toasts.map((t) => <div key={t.id} className={'toast lvl-' + t.level}>{t.msg}</div>)}
    </div>
  );
}

export function Modal({ title, children, actions, onClose, className }) {
  useEffect(() => {
    // A simulação fica pausada enquanto um diálogo está aberto.
    DCT.engine.hold();
    return () => DCT.engine.release();
  }, []);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && onClose) onClose(); }}>
      <div className={'modal' + (className ? ' ' + className : '')} role="dialog" aria-modal="true">
        <h2>{title}</h2>
        <div className="modal-body">{children}</div>
        <div className="modal-actions">{actions}</div>
      </div>
    </div>
  );
}

/** Logo do jogo (public/images/logo-720.png, reduzida de logo.png). Sem o arquivo, não mostra nada. */
export function GameLogo({ className = '' }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return <img className={'game-logo ' + className} src={import.meta.env.BASE_URL + 'images/logo-720.png'} alt="Data Center Tycoon" onError={() => setOk(false)} />;
}

export function WelcomeModal({ onClose, onTutorial }) {
  return (
    <Modal title="Bem-vindo ao Data Center Tycoon"
      actions={<>
        <button className="btn" onClick={onClose}>Jogar sem tutorial</button>
        <button className="btn primary" onClick={onTutorial}><GraduationCap size={15} /> Começar com tutorial</button>
      </>}>
      <GameLogo className="welcome" />
      <p>Você tem <b>{U.fmtMoney(DCT.config.START_MONEY)}</b> e uma sala vazia. Transforme-a em um datacenter lucrativo.</p>
      <ol className="welcome-steps">
        <li><b>Loja</b>: compre um rack, um roteador, um switch e um servidor (use um preset ou monte peça por peça: CPU, memória, discos, RAID e fontes).</li>
        <li><b>Construção</b>: posicione o rack na planta e instale os equipamentos nele.</li>
        <li><b>Loja › Serviços</b>: contrate um link de internet.</li>
        <li><b>Contratos</b>: aceite clientes e aloque-os nos servidores.</li>
        <li>Cuide de <b>energia</b>, <b>refrigeração</b> e <b>incidentes</b> para cumprir os SLAs.</li>
      </ol>
      <p className="muted">O tutorial mostra cada passo na tela, com o tempo pausado, até o primeiro contrato. Os objetivos no Dashboard guiam o resto e dão bônus em dinheiro.</p>
    </Modal>
  );
}

export function GameOverModal({ onNewGame, onLoad }) {
  return (
    <Modal title="Falência"
      actions={<>
        <button className="btn" onClick={onLoad}>Carregar último save</button>
        <button className="btn primary" onClick={onNewGame}>Novo jogo</button>
      </>}>
      <p>A empresa ficou {DCT.config.INSOLVENCY_DAYS} dias com saldo negativo e encerrou as operações.</p>
    </Modal>
  );
}

export function ConfirmModal({ title, text, confirmLabel = 'Confirmar', danger, onConfirm, onClose }) {
  return (
    <Modal title={title} onClose={onClose}
      actions={<>
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className={'btn ' + (danger ? 'danger' : 'primary')} onClick={() => { onClose(); onConfirm(); }}>{confirmLabel}</button>
      </>}>
      <p>{text}</p>
    </Modal>
  );
}
