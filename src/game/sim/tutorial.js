/**
 * Tutorial guiado das primeiras horas.
 *
 * Cada passo diz o que fazer, onde (view, site da DCNet, elementos destacados
 * via data-tut) e quando está cumprido (check lê só o estado real). O passo
 * avança sozinho quando o check passa; passos sem check (intro, fim) avançam
 * pelo botão. Progresso em state.tutorial, salvo junto com o jogo.
 *
 *  go      { view, site?, select? }  o botão "Mostrar" leva até lá
 *  targets valores de data-tut destacados na tela
 */
globalThis.DCT = globalThis.DCT || {};
DCT.sim = DCT.sim || {};

DCT.sim.tutorial = (function () {
  const infra = () => DCT.sim.infra;
  const EQ = () => DCT.data.equipment;
  /** Quantos itens da categoria a empresa tem: no estoque, no piso ou instalados num rack. */
  const owned = (s, cat) =>
    s.inventory.filter((i) => EQ()[i.model].category === cat).length + infra().floorOf(s, cat).length + infra().devicesOf(s, cat).length;
  const inStock = (s, cat) => s.inventory.some((i) => EQ()[i.model].category === cat);
  const firstRack = (s) => infra().racks(s)[0];

  const STEPS = [
    {
      id: 'intro', title: 'Bem-vindo à sua sala',
      text: 'Você tem uma sala vazia e R$ 100 mil. Nos próximos passos vamos montar o primeiro rack, ligar a rede, colocar um servidor no ar, protegê-lo e fechar o primeiro contrato.',
      tip: 'O tempo está pausado. Nada acontece até você apertar o play, então leia com calma.',
    },
    {
      id: 'buy_rack', title: 'Compre um rack',
      text: 'Abra as Compras (DCNet) e entre na Ingram Micro, a distribuidora de infraestrutura. Compre o APC NetShelter SX 42U: é nele que ficam roteador, switch e servidores.',
      tip: 'Um rack 42U comporta 42 unidades de altura (U). Um servidor 1U ocupa uma.',
      go: { view: 'shop', site: 'inframax' }, targets: ['nav-shop', 'site-inframax', 'card-rack_sx42'],
      check: (s) => owned(s, 'rack') > 0,
    },
    {
      id: 'place_rack', title: 'Posicione o rack na planta',
      text: 'Na Construção, escolha o rack na paleta à esquerda e clique num quadrado livre da sala. Deixe espaço ao lado para o ar-condicionado.',
      tip: 'Esc cancela a construção. Dá para arrastar para mover depois.',
      go: { view: 'floor' }, targets: ['nav-floor', 'tool-rack'],
      check: (s) => infra().racks(s).length > 0,
    },
    {
      id: 'buy_net', title: 'Compre roteador e switch',
      text: 'Na MikroTik, compre o roteador CCR2004 (faz a borda com a internet) e o switch CRS326 (liga os servidores ao roteador).',
      tip: 'Equipamento de rede MikroTik é barato e roda RouterOS, que você poderá configurar no Terminal.',
      go: { view: 'shop', site: 'mikrotik' }, targets: ['nav-shop', 'site-mikrotik', 'card-rt_ccr2004', 'card-sw_crs326'],
      check: (s) => owned(s, 'router') > 0 && owned(s, 'switch') > 0,
    },
    {
      id: 'install_net', title: 'Instale a rede no rack',
      text: 'Clique no rack na planta. No painel da direita aparece o rack por dentro: arraste cada equipamento do estoque até uma U livre, ou use o botão Auto.',
      tip: 'Com o cabeamento automático ligado, os cabos de rede e de energia são passados sozinhos.',
      go: { view: 'floor', select: 'rack' }, targets: ['nav-floor', 'rb-stock'],
      check: (s) => infra().devicesOf(s, 'router').length > 0 && infra().devicesOf(s, 'switch').length > 0,
    },
    {
      id: 'buy_server', title: 'Compre um servidor',
      text: 'Cada fabricante (Dell, HPE, Lenovo, Supermicro) vende servidores com configurações prontas. Para começar, o Dell PowerEdge R250 na configuração Equilibrado (16 vCPU, 64 GB) é barato e atende vários clientes pequenos.',
      tip: 'Servidores maiores rendem mais por U de rack, mas o caixa do começo é curto: guarde dinheiro para refrigeração, UPS e as primeiras contas do mês.',
      go: { view: 'shop', site: 'dell' }, targets: ['nav-shop', 'site-dell', 'card-dell_r250'],
      check: (s) => owned(s, 'server') > 0,
    },
    {
      id: 'install_server', title: 'Instale o servidor',
      text: 'Volte à planta, selecione o rack e instale o servidor numa U livre, do mesmo jeito que a rede.',
      go: { view: 'floor', select: 'rack' }, targets: ['nav-floor', 'rb-stock'],
      check: (s) => infra().servers(s).length > 0,
    },
    {
      id: 'isp', title: 'Contrate a internet',
      text: 'Sem link não há cliente. No site Operadoras, escolha uma operadora e contrate um link dedicado. O de 100 Mbps basta para os primeiros contratos.',
      tip: 'O link é cobrado todo mês. Dá para trocar de plano depois, quando a demanda crescer.',
      go: { view: 'shop', site: 'fibranet' }, targets: ['nav-shop', 'site-fibranet', 'isp-plans'],
      check: (s) => s.isp.plan !== 'none',
    },
    {
      id: 'online', title: 'Servidor no ar',
      text: 'Com rack, rede, servidor e link, o servidor deve ficar online. Se não ficar, selecione-o no rack para ver o motivo (sem cabo, sem energia, desligado).',
      go: { view: 'floor', select: 'rack' }, targets: ['nav-floor'],
      check: (s, snap) => !!snap && snap.serversOnline > 0,
    },
    {
      id: 'cooling', title: 'Refrigere a sala',
      text: 'Servidor ligado esquenta a sala. Na Ingram Micro, compre um split de 36.000 BTU/h e posicione-o na planta ao lado do rack.',
      tip: 'Acima de ~27 °C na entrada do rack os servidores reduzem o desempenho; muito acima disso, desligam.',
      go: { view: 'shop', site: 'inframax' }, targets: ['nav-shop', 'site-inframax', 'card-ac_split36', 'tool-cooling'],
      check: (s) => infra().floorOf(s, 'cooling').length > 0,
      stockHint: { cat: 'cooling', text: 'O split já está no estoque: abra a Construção e posicione-o ao lado do rack.', view: 'floor' },
    },
    {
      id: 'ups', title: 'Proteja com uma UPS',
      text: 'Quedas de energia da concessionária acontecem. Uma UPS (nobreak) segura a carga de TI pelos primeiros minutos. Compre a APC Smart-UPS SRT 6 kVA e posicione-a na planta.',
      tip: 'Mais tarde, um gerador a diesel garante horas de autonomia; a UPS cobre o tempo até ele partir.',
      go: { view: 'shop', site: 'inframax' }, targets: ['nav-shop', 'site-inframax', 'card-ups_srt6', 'tool-ups'],
      check: (s) => infra().floorOf(s, 'ups').length > 0,
      stockHint: { cat: 'ups', text: 'A UPS já está no estoque: abra a Construção e posicione-a na planta.', view: 'floor' },
    },
    {
      id: 'contract', title: 'Primeiro contrato',
      text: 'Abra Contratos: já há clientes pedindo proposta. Escolha uma oferta que caiba no servidor e aceite. Se outras empresas disputam o cliente, sua proposta concorre com a delas e o resultado sai em algumas horas, com o tempo correndo.',
      tip: 'Cada contrato tem SLA: se o serviço ficar fora do ar além do combinado, você paga crédito ao cliente e perde reputação.',
      go: { view: 'contracts' }, targets: ['nav-contracts', 'accept'],
      check: (s) => s.contracts.length > 0 || s.stats.contractsCompleted > 0,
    },
    {
      id: 'done', title: 'Seu data center está no ar',
      text: 'Aperte o play (ou Espaço) para o tempo correr; 1, 2 e 3 mudam a velocidade. Daqui em diante, os objetivos no Dashboard sugerem os próximos passos e dão bônus, Incidentes mostra o que quebrou e o Terminal deixa você operar os equipamentos por CLI. Antes do primeiro mês, passe em Segurança e feche a gerência do roteador de borda: robôs varrem a internet atrás dela.',
      tip: 'Você pode rever este tutorial pelo botão Tutorial no rodapé do menu.',
      targets: ['play', 'nav-dashboard', 'nav-incidents', 'nav-security', 'nav-terminal'],
    },
  ];

  const api = {
    STEPS,
    initial() { return { active: false, step: 0, done: false }; },
    ensure(state) {
      if (!state.tutorial) state.tutorial = api.initial();
      return state.tutorial;
    },
    current(state) {
      const T = api.ensure(state);
      return T.active ? STEPS[Math.min(T.step, STEPS.length - 1)] : null;
    },
    /** Começa (ou recomeça) do primeiro passo ainda não cumprido. */
    start(state) {
      const T = api.ensure(state);
      Object.assign(T, { active: true, step: 0, done: false });
      return { ok: true, msg: 'Tutorial iniciado.' };
    },
    skip(state) {
      const T = api.ensure(state);
      T.active = false;
      return { ok: true, msg: 'Tutorial encerrado. Ele pode ser retomado pelo botão Tutorial no menu.' };
    },
    /** Passos sem check avançam pelo botão "Próximo". */
    next(state) {
      const T = api.ensure(state);
      if (!T.active) return { ok: false, msg: 'O tutorial não está ativo.' };
      if (T.step >= STEPS.length - 1) { T.active = false; T.done = true; return { ok: true, msg: 'Tutorial concluído.' }; }
      T.step++;
      return { ok: true };
    },
    /**
     * Avança enquanto o passo atual estiver cumprido (pula o que o jogador já fez).
     * Retorna quantos passos avançou.
     */
    update(state, snap) {
      const T = api.ensure(state);
      if (!T.active) return 0;
      let n = 0;
      while (T.step < STEPS.length - 1) {
        const st = STEPS[T.step];
        if (!st.check || !st.check(state, snap)) break;
        T.step++; n++;
      }
      return n;
    },
    /** Texto extra quando o item do passo já foi comprado mas falta posicioná-lo. */
    stockHint(state, step) {
      return step.stockHint && inStock(state, step.stockHint.cat) ? step.stockHint : null;
    },
    /** Rack para o botão "Mostrar" dos passos de instalação. */
    focusRack(state) { const r = firstRack(state); return r ? r.id : null; },
  };
  return api;
})();
