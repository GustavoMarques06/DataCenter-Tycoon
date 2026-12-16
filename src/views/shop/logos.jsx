/**
 * Logotipos dos sites da DCNet. Fabricantes reais usam o símbolo oficial
 * (Simple Icons, ver src/ui/brandLogos.js); a HPE, ausente do Simple Icons,
 * usa o retângulo verde da marca. Lojas e operadora usam ícones genéricos (não os logotipos oficiais).
 */
import { BRAND_LOGOS } from '../../ui/brandLogos';

/** site → chave em BRAND_LOGOS */
const REAL = { dell: 'dell', lenovo: 'lenovo', supermicro: 'supermicro', cisco: 'cisco', mikrotik: 'mikrotik', juniper: 'juniper' };
/** fabricante (EQ[x].vendor) → chave */
const VENDOR = { Dell: 'dell', Lenovo: 'lenovo', Supermicro: 'supermicro', Cisco: 'cisco', MikroTik: 'mikrotik', Juniper: 'juniper', Schneider: 'schneider', 'Schneider Electric': 'schneider' };

/** Ícones genéricos das lojas (e HPE) em 24×24, já com fundo. */
const MARKS = {
  inicio: (
    <>
      <defs><linearGradient id="lg-dcnet" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3b82f6" /><stop offset="1" stopColor="#22d3ee" /></linearGradient></defs>
      <rect width="24" height="24" rx="6" fill="url(#lg-dcnet)" />
      <g fill="none" stroke="#fff" strokeWidth="1.6"><circle cx="12" cy="12" r="6.5" /><ellipse cx="12" cy="12" rx="2.9" ry="6.5" /><path d="M5.5 12h13" /></g>
    </>
  ),
  hpe: (
    <>
      <rect width="24" height="24" rx="5" fill="#fff" />
      <rect x="3.5" y="7.5" width="17" height="9" fill="none" stroke="#01a982" strokeWidth="2.6" />
    </>
  ),
  inframax: (
    <>
      <rect width="24" height="24" rx="6" fill="#f59e0b" />
      <path d="M13.5 3.5 6.5 13.2h4.6l-1.2 7.3 7.6-10.3h-4.8z" fill="#1c1305" />
    </>
  ),
  serverbazar: (
    <>
      <rect width="24" height="24" rx="6" fill="#eab308" />
      <path d="M4.5 5.6v5.6c0 .5.2 1 .6 1.3l7.2 7.2c.6.6 1.6.6 2.2 0l5-5c.6-.6.6-1.6 0-2.2l-7.2-7.2c-.3-.4-.8-.6-1.3-.6H5.6c-.6 0-1.1.5-1.1 1.1z" fill="#1f1802" />
      <circle cx="8.4" cy="8.4" r="1.6" fill="#eab308" />
    </>
  ),
  pecacerta: (
    <>
      <rect width="24" height="24" rx="6" fill="#0e7490" />
      <g stroke="#a5f3fc" strokeWidth="1.4" strokeLinecap="round"><path d="M9 4.5v2.5M12 4.5v2.5M15 4.5v2.5M9 17v2.5M12 17v2.5M15 17v2.5M4.5 9H7M4.5 12H7M4.5 15H7M17 9h2.5M17 12h2.5M17 15h2.5" /></g>
      <rect x="7" y="7" width="10" height="10" rx="1.6" fill="#22d3ee" />
      <path d="m9.4 12.1 1.8 1.8 3.5-3.6" fill="none" stroke="#06343d" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  fibranet: (
    <>
      <rect width="24" height="24" rx="6" fill="#7e22ce" />
      <g fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round"><path d="M3.8 16.5c2.6-8.6 13.8-8.6 16.4 0" opacity=".55" /><path d="M7 16.5c1.8-5.2 8.2-5.2 10 0" opacity=".8" /></g>
      <circle cx="12" cy="16.6" r="2" fill="#f0abfc" />
    </>
  ),
  estoque: (
    <>
      <rect width="24" height="24" rx="6" fill="#475569" />
      <g fill="none" stroke="#e2e8f0" strokeWidth="1.5" strokeLinejoin="round"><path d="M12 4.8 18.5 8.3v7.4L12 19.2 5.5 15.7V8.3z" /><path d="M5.5 8.3 12 11.8l6.5-3.5M12 11.8v7.4" /></g>
    </>
  ),
};

/** Logos que são só o nome escrito: ocupam o quadrado todo para continuar legíveis. */
const WIDE = new Set(['lenovo', 'supermicro', 'juniper', 'cisco']);

function Real({ k, size, mono }) {
  const b = BRAND_LOGOS[k];
  return (
    <svg className="logo-svg" viewBox="0 0 24 24" width={size} height={size} aria-label={b.title} role="img">
      {!mono && <rect width="24" height="24" rx="5" fill="#fff" />}
      <g transform={mono ? undefined : WIDE.has(k) ? 'translate(.8 .8) scale(.933)' : 'translate(3.6 3.6) scale(.7)'}><path d={b.path} fill={mono ? 'currentColor' : b.hex} /></g>
    </svg>
  );
}

/** Ícone quadrado do site (favicon, abas, atalhos, cabeçalhos). */
export function SiteLogo({ site, size = 16 }) {
  if (REAL[site]) return <Real k={REAL[site]} size={size} />;
  const m = MARKS[site];
  if (!m) return null;
  return <svg className="logo-svg" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">{m}</svg>;
}
export const hasSiteLogo = (site) => !!(REAL[site] || MARKS[site]);

/** Símbolo do fabricante em uma cor só (herda a cor do texto); null se não houver. */
export function VendorMark({ vendor, size = 12 }) {
  const k = VENDOR[vendor];
  if (k) return <Real k={k} size={size} mono />;
  if (vendor === 'HPE') return <svg className="logo-svg" viewBox="0 0 24 24" width={size} height={size}><rect x="2" y="7" width="20" height="10" fill="none" stroke="currentColor" strokeWidth="3" /></svg>;
  return null;
}
