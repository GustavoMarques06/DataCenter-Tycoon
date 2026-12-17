/**
 * Ponto de entrada da simulação.
 *
 * A simulação é JavaScript puro, sem DOM nem React: cada módulo registra sua
 * parte no namespace global DCT, na ordem abaixo. A interface React apenas
 * lê o estado/snapshot e chama as ações da simulação.
 */
// Dados
import './data/config.js';
import './data/hardware.js';
import './data/equipment.js';
import './data/dcim.js';
import './data/clients.js';
import './data/progression.js';
import './data/rivals.js';
import './data/research.js';
import './data/events.js';
import './data/security.js';
import './data/cities.js';
import './data/company.js';
import './data/peering.js';
import './data/carriers.js';
import './data/dci.js';
import './data/glossary.js';
// Núcleo
import './core/utils.js';
import './core/state.js';
import './core/log.js';
// Simulação
import './sim/hardware.js';
import './sim/infrastructure.js';
import './sim/economy.js';
import './sim/power.js';
import './sim/network.js';
import './sim/bgp.js';
import './sim/dci.js';
import './sim/electrical.js';
import './sim/capacity.js';
import './sim/dcim.js';
import './sim/cooling.js';
import './sim/customers.js';
import './sim/rivals.js';
import './sim/research.js';
import './sim/events.js';
import './sim/security.js';
import './sim/company.js';
import './sim/sites.js';
import './sim/incidents.js';
import './sim/vms.js';
import './sim/virt.js';
import './sim/market.js';
import './sim/services.js';
import './sim/progression.js';
import './sim/halls.js';
import './sim/crew.js';
import './sim/objectives.js';
import './sim/tutorial.js';
import './sim/visits.js';
import './sim/weather.js';
import './sim/peaks.js';
import './sim/achievements.js';
import './sim/endgame.js';
import './sim/simulation.js';
// Sistemas
import './systems/save-system.js';
// Terminal simulado
import './terminal/core.js';
import './terminal/vfs.js';
import './terminal/linux.js';
import './terminal/linuxfs.js';
import './terminal/bash.js';
import './terminal/pwsh.js';
import './terminal/windows.js';
import './terminal/winnet.js';
import './terminal/bmc.js';
import './terminal/netos.js';
import './terminal/cluster.js';
import './core/engine.js';

const DCT = globalThis.DCT;
export default DCT;
