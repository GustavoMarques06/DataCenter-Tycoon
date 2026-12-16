/**
 * Ícones no estilo Windows 11 / Server 2025, desenhados à mão em SVG
 * (viewBox 48x48) para a Área de Trabalho Remota.
 */
const G = ({ id, a, b, x2 = 0, y2 = 1 }) => (
  <linearGradient id={id} x1="0" y1="0" x2={x2} y2={y2}><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
);

export function WinLogoSvg({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48">
      <defs><G id="wl" a="#28aefc" b="#0a78d4" x2="1" /></defs>
      <rect x="4" y="4" width="19" height="19" rx="1.5" fill="url(#wl)" /><rect x="25" y="4" width="19" height="19" rx="1.5" fill="url(#wl)" />
      <rect x="4" y="25" width="19" height="19" rx="1.5" fill="url(#wl)" /><rect x="25" y="25" width="19" height="19" rx="1.5" fill="url(#wl)" />
    </svg>
  );
}

const ICONS = {
  /* File Explorer: pasta amarela com a faixa azul */
  fe: (
    <>
      <defs><G id="fe1" a="#ffd75e" b="#f0b429" /><G id="fe2" a="#ffe38a" b="#ffc83d" /></defs>
      <path d="M4 12a3 3 0 0 1 3-3h11l4 4h19a3 3 0 0 1 3 3v22a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="url(#fe1)" />
      <path d="M4 19a3 3 0 0 1 3-3h34a3 3 0 0 1 3 3v19a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="url(#fe2)" />
      <rect x="4" y="30" width="40" height="5" fill="#1e90e8" />
    </>
  ),
  /* PowerShell: paralelogramo azul com >_ */
  ps: (
    <>
      <defs><G id="ps1" a="#3a96dd" b="#1b5da8" /></defs>
      <path d="M10 8h34a2 2 0 0 1 1.9 2.5l-7.6 28A3 3 0 0 1 35.4 41H4a2 2 0 0 1-1.9-2.5l7-28A3 3 0 0 1 10 8z" fill="url(#ps1)" />
      <path d="M12 16l10 8.5-13 8.5" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22 33h10" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
    </>
  ),
  /* Task Manager: janela com gráfico de desempenho */
  tm: (
    <>
      <defs><G id="tm1" a="#4fb46a" b="#1f7a3c" /></defs>
      <rect x="4" y="7" width="40" height="34" rx="4" fill="#e9eef2" stroke="#9aa6b0" strokeWidth="1.5" />
      <rect x="4" y="7" width="40" height="7" rx="3" fill="#5c6b78" />
      <path d="M8 34l7-9 6 5 8-12 5 7 6-6v18H8z" fill="url(#tm1)" opacity=".35" />
      <path d="M8 34l7-9 6 5 8-12 5 7 6-6" fill="none" stroke="#1f7a3c" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
    </>
  ),
  /* Event Viewer: livro de registro com alerta */
  ev: (
    <>
      <rect x="8" y="5" width="28" height="36" rx="3" fill="#f5f6f8" stroke="#8b96a3" strokeWidth="1.5" />
      <path d="M13 13h18M13 19h18M13 25h12" stroke="#7d8a99" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M33 24l11 19H22z" fill="#fcc419" stroke="#b07b00" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M33 31v5" stroke="#3b2a00" strokeWidth="2.6" strokeLinecap="round" /><circle cx="33" cy="39.5" r="1.5" fill="#3b2a00" />
    </>
  ),
  /* Settings: engrenagem */
  wu: (
    <>
      <defs><G id="st1" a="#8a96a3" b="#4f5b67" /></defs>
      <path fill="url(#st1)" d="M27.6 4l1.2 5.1a15 15 0 0 1 4.1 2.4l5-1.6 3.6 6.2-3.9 3.6a15 15 0 0 1 0 4.7l3.9 3.6-3.6 6.2-5-1.6a15 15 0 0 1-4.1 2.4L27.6 40h-7.2l-1.2-5.1a15 15 0 0 1-4.1-2.4l-5 1.6-3.6-6.2 3.9-3.6a15 15 0 0 1 0-4.7l-3.9-3.6 3.6-6.2 5 1.6a15 15 0 0 1 4.1-2.4L20.4 4z" transform="translate(0 2)" />
      <circle cx="24" cy="24" r="7" fill="#eef1f4" />
    </>
  ),
  /* Windows Security: escudo azul */
  sec: (
    <>
      <defs><G id="sc1" a="#2f9bf0" b="#0b5cad" /></defs>
      <path d="M24 3c6 4 12 5.5 18 5.5V22c0 11-7.6 19-18 23C13.6 41 6 33 6 22V8.5C12 8.5 18 7 24 3z" fill="url(#sc1)" />
      <path d="M24 3c6 4 12 5.5 18 5.5V22c0 11-7.6 19-18 23z" fill="#fff" opacity=".14" />
    </>
  ),
  /* Notepad: bloco azul com espiral */
  np: (
    <>
      <rect x="9" y="7" width="30" height="36" rx="3" fill="#fdfdfd" stroke="#2f7fd8" strokeWidth="2" />
      <rect x="9" y="7" width="30" height="8" rx="3" fill="#3b8be0" />
      {[15, 21, 27, 33].map((x) => <rect key={x} x={x - 1} y="3" width="2.5" height="8" rx="1.2" fill="#5d6b78" />)}
      <path d="M15 22h18M15 28h18M15 34h11" stroke="#9fb3c8" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  /* Server Manager: servidor com maleta de ferramentas */
  sm: (
    <>
      <defs><G id="sm1" a="#6d7c8c" b="#3b4754" /></defs>
      <rect x="6" y="4" width="24" height="38" rx="3" fill="url(#sm1)" />
      {[10, 19, 28].map((y) => <g key={y}><rect x="9" y={y} width="18" height="6" rx="1" fill="#2c353f" /><circle cx="23.5" cy={y + 3} r="1.3" fill="#5fd068" /></g>)}
      <rect x="22" y="26" width="22" height="17" rx="2.5" fill="#e0a526" stroke="#9c6a06" strokeWidth="1.2" />
      <path d="M29 26v-3h8v3" fill="none" stroke="#9c6a06" strokeWidth="2" />
      <rect x="22" y="32" width="22" height="2.4" fill="#9c6a06" />
    </>
  ),
  /* Hyper-V Manager: monitor com VM em camadas */
  hv: (
    <>
      <rect x="4" y="6" width="40" height="28" rx="3" fill="#2c3e57" />
      <rect x="7" y="9" width="34" height="22" rx="1.5" fill="#4aa3f0" />
      <rect x="12" y="13" width="18" height="12" rx="1.5" fill="#dbeeff" /><rect x="18" y="17" width="18" height="12" rx="1.5" fill="#fff" stroke="#1d5fa8" strokeWidth="1.4" />
      <path d="M18 38h12l2 5H16z" fill="#6c7a89" />
    </>
  ),
  /* Task Scheduler: calendário com relógio */
  ts: (
    <>
      <rect x="4" y="8" width="32" height="30" rx="3" fill="#fff" stroke="#8b96a3" strokeWidth="1.5" />
      <rect x="4" y="8" width="32" height="8" rx="3" fill="#d13438" />
      {[11, 18, 25].map((x) => [21, 27].map((y) => <rect key={x + '-' + y} x={x} y={y} width="4" height="3.5" fill="#b8c2cc" />))}
      <circle cx="34" cy="34" r="11" fill="#f5f9ff" stroke="#2266c4" strokeWidth="2.5" />
      <path d="M34 27v7l5 3" fill="none" stroke="#2266c4" strokeWidth="2.6" strokeLinecap="round" />
    </>
  ),
  /* Virtual Machine Connection */
  vmc: (
    <>
      <rect x="4" y="7" width="40" height="27" rx="3" fill="#2c3e57" />
      <rect x="7" y="10" width="34" height="21" rx="1.5" fill="#0a78d4" />
      <path d="M20 14v13l11-6.5z" fill="#fff" />
      <path d="M18 38h12l2 5H16z" fill="#6c7a89" />
    </>
  ),
  /* This PC */
  pc: (
    <>
      <rect x="3" y="7" width="42" height="28" rx="3" fill="#3b4754" />
      <rect x="6" y="10" width="36" height="22" rx="1.5" fill="#46a6f5" />
      <path d="M6 26l11-8 9 6 7-5 9 7v6H6z" fill="#1f6fbf" opacity=".6" />
      <path d="M18 38h12l2 5H16z" fill="#7d8a99" />
    </>
  ),
  /* Recycle Bin */
  bin: (
    <>
      <path d="M10 13h28l-3 30H13z" fill="#dce6f0" stroke="#7d93ab" strokeWidth="1.6" strokeLinejoin="round" />
      <rect x="7" y="9" width="34" height="5" rx="1.5" fill="#b4c4d6" stroke="#7d93ab" strokeWidth="1.4" />
      <path d="M18 19l1 19M24 19v19M30 19l-1 19" stroke="#9fb3c8" strokeWidth="1.6" />
      <path d="M21 27l3-5 3 5" fill="none" stroke="#1d9e5a" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
};

export function AppSvg({ app, size = 16 }) {
  return <svg width={size} height={size} viewBox="0 0 48 48" style={{ flex: 'none' }}>{ICONS[app] || ICONS.vmc}</svg>;
}
