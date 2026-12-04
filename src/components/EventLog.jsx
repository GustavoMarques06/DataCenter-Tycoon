import { useGame } from '../ui/useGame';
import { U } from '../ui/helpers';

export default function EventLog() {
  const { state } = useGame();
  return (
    <footer className="eventlog">
      <div className="eventlog-head">Eventos e alertas</div>
      <ul>
        {state.log.slice(0, 80).map((e, i) => (
          <li key={state.log.length - i} className={'lvl-' + e.level}>
            <time>{U.fmtDate(e.h)}</time>
            <span>{e.msg}</span>
          </li>
        ))}
      </ul>
    </footer>
  );
}
