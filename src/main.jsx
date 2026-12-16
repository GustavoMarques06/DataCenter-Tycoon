import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import DCT from './game';
import App from './App';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import './styles.css';
import './windesktop.css';
import './theme.css';
import './ui/sound';

// Continua o jogo salvo, se houver; senão começa um novo.
const loaded = DCT.save.load();
DCT.engine.setState(loaded.ok ? loaded.state : DCT.sim.newGame());
DCT.engine.start();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App isNew={!loaded.ok} />
  </StrictMode>,
);
