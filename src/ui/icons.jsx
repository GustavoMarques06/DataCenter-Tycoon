/**
 * Ícones (Lucide — ISC, ver CREDITS.md).
 * Um só mapa por categoria de equipamento, usado na interface React e,
 * convertido em imagem, no Canvas da planta.
 */
import {
  Server, Network, Router, Fan, BatteryCharging, Zap, Fuel, Box,
} from 'lucide-react';
import * as LucideNodes from 'lucide';
import DCT from '../game';

/** Nome do ícone (pacote lucide) por categoria, para o Canvas. */
const CANVAS_NODE = {
  rack: LucideNodes.Box, cooling: LucideNodes.Fan, ups: LucideNodes.BatteryCharging, panel: LucideNodes.Zap,
  generator: LucideNodes.Fuel, server: LucideNodes.Server, switch: LucideNodes.Network, router: LucideNodes.Router,
};

/** Converte a geometria de um ícone Lucide em uma string SVG. */
function svgString(node, color) {
  const children = node.map(([tag, attrs]) =>
    '<' + tag + ' ' + Object.entries(attrs).map(([k, v]) => k + '="' + v + '"').join(' ') + '/>').join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="' + color +
    '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + children + '</svg>';
}

export const CATEGORY_ICON = {
  rack: Box,
  cooling: Fan,
  ups: BatteryCharging,
  panel: Zap,
  generator: Fuel,
  server: Server,
  switch: Network,
  router: Router,
};

export function CategoryIcon({ category, size = 16, ...rest }) {
  const Icon = CATEGORY_ICON[category] || Box;
  return <Icon size={size} {...rest} />;
}

/**
 * Imagens dos ícones para o Canvas, por "categoria:cor".
 * Carregam de forma assíncrona; ao concluir, pedem um novo desenho.
 */
const images = {};
export function canvasIcon(category, color) {
  const key = category + ':' + color;
  if (images[key]) return images[key].complete ? images[key] : null;
  const svg = svgString(CANVAS_NODE[category], color);
  const img = new Image();
  img.onload = () => DCT.bus.emit('changed');
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  images[key] = img;
  return null;
}
