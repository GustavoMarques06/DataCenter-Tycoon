/**
 * Segurança: vetores de DDoS, planos de proteção da operadora e boletins de
 * atualização dos hosts.
 *
 * Vetores: ataques volumétricos reais. A banda (Gbps) é sorteada na faixa e
 * multiplicada pelo nível da instalação (alvos maiores atraem ataques maiores).
 * Qualquer um deles enche um link de 100 Mbps a 10 Gbps; a defesa é tirar o
 * tráfego antes do link: blackhole na operadora (RTBH) ou limpeza (scrubbing).
 */
globalThis.DCT = globalThis.DCT || {};
DCT.data = DCT.data || {};

DCT.data.security = {
  vectors: {
    dns_amp: { name: 'Amplificação DNS', proto: 'UDP', sport: 53, gbps: [2, 18], hours: [1, 6], weight: 3, desc: 'Consultas ANY com IP de origem falsificado a resolvedores abertos; as respostas, até 50× maiores, vêm para o alvo.' },
    ntp_amp: { name: 'Amplificação NTP (monlist)', proto: 'UDP', sport: 123, gbps: [1, 12], hours: [1, 4], weight: 2, desc: 'O comando monlist de servidores NTP antigos devolve até 600 endereços por consulta forjada.' },
    cldap: { name: 'Reflexão CLDAP', proto: 'UDP', sport: 389, gbps: [3, 20], hours: [1, 5], weight: 1.5, desc: 'Controladores de domínio expostos na internet respondem a buscas LDAP sem conexão com pacotes grandes.' },
    syn: { name: 'SYN flood', proto: 'TCP', sport: null, dport: 443, gbps: [0.6, 4], hours: [2, 8], weight: 2, desc: 'Milhões de pedidos de conexão TCP por segundo, de origens falsificadas, contra a porta 443.' },
    memcached: { name: 'Amplificação memcached', proto: 'UDP', sport: 11211, gbps: [15, 60], hours: [1, 3], weight: 0.5, minLevel: 2, desc: 'Servidores memcached com UDP aberto amplificam a consulta em até 50 mil vezes.' },
  },
  /** Peso de cada segmento como alvo (lojas, bancos e governo apanham mais). */
  targetWeight: { ecommerce: 1.6, startup: 1, small_biz: 0.6, corporate: 1, hospital: 0.6, bank: 1.6, government: 1.8, ai_training: 0.5, ai_inference: 1, ai_vision: 0.8 },
  /** Nível da instalação → multiplicador da banda do ataque. */
  levelScale: [1, 1.6, 2.6, 4],

  /** Proteção Anti-DDoS contratada com a operadora (FibraNet). */
  plans: {
    none: { name: 'Sem proteção', monthly: 0, capGbps: 0, delay: 0, desc: 'O ataque chega inteiro ao seu link. Dá para pedir blackhole (grátis) ou scrubbing avulso.' },
    basic: { name: 'Mitigação sob demanda', monthly: 2400, capGbps: 10, delay: 1, desc: 'A operadora detecta o ataque pelo NetFlow e desvia o tráfego para o centro de limpeza em cerca de 1 hora. Limpa até 10 Gbps.' },
    pro: { name: 'Always-on', monthly: 7500, capGbps: 100, delay: 0, desc: 'Todo o tráfego passa pelo centro de limpeza o tempo todo: o ataque é filtrado desde o primeiro minuto. Limpa até 100 Gbps.' },
  },
  /** Scrubbing avulso, sem plano: desvio por BGP para o centro de limpeza. */
  SCRUB_ONCE: 9000,
  SCRUB_DELAY: 1,
  /** Técnico remoto para fechar a gerência do roteador de borda. */
  HARDEN_COST: 400,
  /** Atualização feita pelo suporte (por host); com automação (Ansible) é grátis. */
  PATCH_COST: 150,

  /** Boletins de segurança do sistema dos hosts (Ubuntu 24.04 LTS). */
  advisories: {
    openssh: {
      name: 'OpenSSH: execução remota de código antes da autenticação', pkg: 'openssh-server', reboot: false, weight: 1,
      desc: 'Uma condição de corrida no tratamento de sinais do sshd permite executar código como root sem login. A correção é o pacote novo do openssh-server; o serviço reinicia sozinho, sem derrubar as VMs.',
    },
    kernel: {
      name: 'Kernel Linux: escalonamento de privilégio local', pkg: 'linux-image-generic', reboot: true, weight: 1.2,
      desc: 'Um use-after-free num subsistema do kernel deixa um processo comum virar root. O pacote novo só vale depois de reiniciar o host: migre as VMs antes ou aceite a parada.',
    },
    libvirt: {
      name: 'libvirt: negação de serviço e leitura indevida pela API', pkg: 'libvirt-daemon-system', reboot: false, weight: 0.8,
      desc: 'Chamadas malformadas à API do libvirt derrubam o libvirtd ou expõem dados de outras VMs. Atualizar e reiniciar o serviço não para as VMs em execução.',
    },
  },
};
