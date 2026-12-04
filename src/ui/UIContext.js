/**
 * Estado da interface (não salvo): tela atual, seleção, modo de construção,
 * mapa de calor, notificações e diálogos.
 */
import { createContext, useContext } from 'react';
import DCT from '../game';
import { play } from './sound';

export const UIContext = createContext(null);

export function useUI() {
  return useContext(UIContext);
}

/**
 * Executa o resultado de uma ação da simulação ({ ok, msg }): mostra a
 * notificação e o som correspondentes e recalcula o snapshot.
 */
export function useAct() {
  const { toast } = useUI();
  return (result, { quiet = false, sound = 'success' } = {}) => {
    if (result) play(result.ok ? sound : 'error');
    if (result && result.msg && (!result.ok || !quiet)) toast(result.msg, result.ok ? 'success' : 'error');
    DCT.engine.refresh();
    return result;
  };
}
