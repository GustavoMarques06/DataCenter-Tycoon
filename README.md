<p align="center"><img src="public/images/logo-720.png" alt="Data Center Tycoon" width="560"></p>

# Data Center Tycoon

Jogo de simulação e gerenciamento no navegador: comece com uma sala vazia e R$ 100.000 e transforme-a em um data center hyperscale. Tudo é baseado no mundo real: equipamentos de fabricantes reais com suas configurações, falhas com taxas reais, cabeamento porta a porta no estilo NetBox, um terminal com os comandos de cada sistema (Linux, iDRAC/iLO/XCC, Cisco, RouterOS, Junos) e clusters de virtualização com live migration, Ceph e HA.

![Planta isométrica do data center](docs/screenshots/construcao.jpg)

O documento de conceito completo está em [data_center_tycoon.md](data_center_tycoon.md).

## Telas

| | |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.jpg) **Dashboard (NOC)**: saúde da operação, saldo, receita, energia, refrigeração, temperatura, UPS e mapa de racks. | ![Compras](docs/screenshots/dcnet-loja.jpg) **Compras (DCNet)**: um navegador dentro do jogo, com os sites dos fabricantes, distribuidora, marketplace de usados, loja de peças e operadora. |
| ![DCIM](docs/screenshots/dcim.jpg) **DCIM / IPAM**: topologia ao vivo, cabeamento pelas portas, energia A/B, circuitos, mapa de IPs e tenants. | ![Virtualização](docs/screenshots/virtualizacao.jpg) **Virtualização**: arraste VMs entre hosts e hosts entre clusters; o jogo mostra antes se a migração vai ser live, a frio ou impossível. |
| ![Contratos](docs/screenshots/contratos.jpg) **Contratos**: ofertas com os servidores que cabem cada pedido, SLA e orçamento de indisponibilidade de cada cliente. | ![Incidentes](docs/screenshots/incidentes.jpg) **Incidentes**: linha do tempo, gravidade, o que mais falha e as ações de reparo. |
| ![Financeiro](docs/screenshots/financeiro.jpg) **Financeiro**: cascata do resultado projetado, receita x despesas por mês e saldo diário. | ![Empresa](docs/screenshots/empresa.jpg) **Empresa**: perfil da empresa (logo, slogan, CEO, sede e posição na região), caminho de expansão ilustrado, escala semanal da equipe e objetivos. |
| ![Terminal](docs/screenshots/terminal.jpg) **Terminal**: sessões ssh e BMC em abas, com comandos reais; o que se muda aqui muda o jogo. | ![DCNet](docs/screenshots/dcnet.jpg) **Página inicial da DCNet**: busca de produtos e atalhos para todos os sites. |
| ![Mercado](docs/screenshots/mercado.jpg) **Mercado**: fatia de cada empresa na receita da região, os concorrentes (preço, reputação, foco, apagões e promoções) e as notícias do setor. | ![Tecnologia](docs/screenshots/tecnologia.jpg) **Tecnologia**: árvore de projetos de refrigeração, energia, operação e comercial, com pré-requisitos e efeitos. |
| ![Eventos](docs/screenshots/eventos.jpg) **Eventos e campanhas**: linha do tempo dos próximos 30 dias, decisões de cada evento, auditorias com checklist e campanhas de marketing. | ![Tutorial](docs/screenshots/tutorial.jpg) **Tutorial guiado**: o passo atual num cartão, com o lugar certo destacado na tela; o passo conclui sozinho quando a ação é feita. |
| ![Segurança](docs/screenshots/seguranca.jpg) **Segurança**: ataques DDoS em andamento com o NetFlow e as defesas, blackholes, planos Anti-DDoS, gerência do roteador de borda e boletins de segurança dos hosts. | ![Mapa de sites](docs/screenshots/mapa.jpg) **Mapa de sites**: globo para girar e dar zoom, com 41 cidades dos principais polos de data centers do mundo; cada uma mostra latência até a sede, clima, energia, terreno e demanda. |
| ![Segundo site](docs/screenshots/segundo-site.jpg) **Segundo data center**: troca de site no topo; cada site tem a sua sala, rede, contratos e equipe, e os dois rodam ao mesmo tempo. | |

## Como rodar

Requer Node.js 18+.

```bash
npm install
npm run dev      # abre em http://localhost:5173
npm test         # testes da simulação (Node, sem navegador)
npm run build    # gera a versão final em dist/
```

## Como jogar

Num jogo novo, primeiro dê identidade à sua empresa: nome (ou sorteie um), fundador(a) e CEO, slogan, cidade-sede, símbolo e cor da logo. O nome e a logo aparecem na barra do topo, no Mercado, nas notícias do setor e na lista de saves; tudo pode ser mudado depois em **Empresa › Editar perfil** (a sede, só enquanto a sala estiver vazia), e trocar o nome vira notícia.

Depois, escolha **Começar com tutorial**. Com o tempo pausado, ele leva da sala vazia ao primeiro contrato em 13 passos: comprar e posicionar o rack, comprar e instalar roteador, switch e servidor, contratar o link, colocar o servidor no ar, refrigerar a sala, instalar a UPS e assinar o primeiro contrato. Cada passo destaca onde clicar (menu, site da DCNet, produto, ferramenta da planta, estoque do rack ou botão de aceitar), tem um botão *Mostrar onde* e conclui sozinho quando o jogo detecta a ação. O cartão pode ser minimizado ou encerrado, e o botão **Tutorial** no rodapé do menu recomeça, pulando o que já foi feito.

1. **Compras (DCNet)**: é a internet do jogo, com abas, barra de endereço, favoritos e carrinho. Compre racks, refrigeração e energia na distribuidora **Ingram Micro** (APC, Vertiv, Schneider, Stemac, Cummins), servidores nos sites da **Dell**, **HPE**, **Lenovo** e **Supermicro** e equipamentos de rede na **Cisco**, **MikroTik** e **Juniper**. Servidores vêm com presets ou são montados no configurador: processador, quantidade de CPUs, memória, discos, RAID e fontes. O **ServerBazar** vende usados mais baratos, com laudo e risco de defeito; a **PeçaCerta** vende CPU, memória, discos e fontes para upgrade; a operadora **FibraNet** vende o link de internet e blocos IPv4. A **Intranet** mostra o estoque já comprado.
2. **Construção**: posicione o rack na planta isométrica (gire com `Q`/`E`, roda do mouse dá zoom e o botão *Calor* mostra o mapa térmico). Clique no rack e instale os equipamentos pelo painel à direita. A elevação do rack mostra a frente (discos) e a traseira (fontes, placas de rede) de cada equipamento, com LEDs e falhas visíveis. Pelo painel de detalhes de um servidor dá para fazer upgrade de hardware com as peças compradas.
3. **Contratos**: aceite ofertas escolhendo em qual servidor cada cliente será hospedado. Cada cliente vira um *tenant* com VLAN, rede privada e IPv4 públicos próprios.
4. **DCIM / IPAM** (inspirado no NetBox): topologia, dispositivos, cabos (interface a interface), circuitos da operadora, alimentação A/B das PDUs, prefixos, IPs, VLANs e tenants. Com o cabeamento automático ligado, cada equipamento instalado já sai conectado; dá para refazer tudo à mão.
5. **Terminal**: acesse os equipamentos por ssh a partir do jump host do NOC, com os comandos reais de cada sistema (veja abaixo). Problemas de software se resolvem de graça por aqui, ou pagando suporte.
6. **Virtualização**: agrupe servidores em clusters, ative Ceph e HA e migre VMs entre hosts (veja abaixo).
7. **Empresa**: contrate a equipe e expanda a instalação quando cumprir os requisitos (veja abaixo).
8. Mantenha a operação: refrigeração (ar de precisão perto dos racks), energia (UPS e gerador para quedas da concessionária), capacidade do link e reparo de incidentes.

A disponibilidade de cada contrato é apurada no fechamento do mês. Ficar abaixo do SLA gera crédito ao cliente (10% da mensalidade até 0,5 ponto abaixo, 25% até 1,5, 50% até 5 e 100% além disso) e perda de reputação. A reputação do mês é uma média ponderada pela receita: clientes dentro do SLA somam até +3 (+4 com SLA de 99,9% ou mais), violações tiram até −6 ou −12 nas graves, e renovações e auditorias também contam. Reputação alta atrai clientes maiores, como hospitais, bancos e governo. Com 30 dias seguidos de saldo negativo, a empresa vai à falência.

Atalhos: `Espaço` pausa · `1` `2` `3` velocidade (1, 4 ou 16 horas de jogo por segundo) · `Esc` cancela a construção · `Ctrl+S` salva.

**Saves** (botão *Carregar* no topo): o slot automático é gravado a cada dia de jogo e ao fechar a aba; há mais 3 slots manuais, cada um com data, nível, saldo e receita do save. Qualquer save pode ser exportado para um arquivo `.json` e importado de volta (inclusive em outro navegador). `Ctrl+S` salva no automático. O **save de exemplo** (Hyperscale completo: nível 4, toda a tecnologia, equipe 24×7, 16 racks com 3 de IA em refrigeração líquida, cluster com Ceph e HA, 68 clientes) carrega com um clique, para explorar o jogo inteiro. Saves da versão anterior são convertidos ao carregar: os equipamentos são cabeados e endereçados automaticamente.

## Terminal simulado

O jump host do NOC (`noc-jump01`, 10.0.0.250) fica na rede de gerência. `hosts` lista os equipamentos; `ssh <host>` entra em um deles e `bmc <servidor>` abre o BMC. Cada sessão fica numa aba (até 8), e o explorador de hosts ao lado, agrupado por rack, abre ssh ou BMC com um clique. A trilha acima da saída mostra a pilha de sessões (NOC › servidor › console) e volta a qualquer ponto dela. Tab completa, → aceita a sugestão vinda do histórico, ↑/↓ percorre o histórico, `Ctrl+L` limpa a tela e os pipes `| grep`, `| head`, `| tail`, `| wc -l` (Cisco: `| include`; Junos: `| match`) funcionam.

| Sistema | Equipamentos | Comandos |
|---|---|---|
| Ubuntu 24.04 + KVM | servidores | `ip a`, `ip -br a`, `ethtool`, `df -h`, `du`, `lsblk`, `free -h`, `lscpu`, `sensors`, `dmesg`, `journalctl` (incl. `--vacuum-size`), `storcli64`/`perccli64 /c0 show`, `smartctl -d megaraid,N`, `ipmitool sdr/sel`, `nvidia-smi`, `rocm-smi`, `lspci`, `virsh list/start/reset/destroy/resume`, `reboot` (com molly-guard) |
| iDRAC9 / iLO 6 / XCC2 / Supermicro | BMC dos servidores | `getsel`, `getsensorinfo`, `serveraction powerup/powerdown/powercycle`, `show /system1/log1`, `power`, `console com2` / `vsp` / `console 1` (console serial, funciona com a rede do servidor fora) |
| Cisco IOS XE / NX-OS | Catalyst 9200L, ASR 1001-X, Nexus 93180 | `show interfaces status [err-disabled]`, `show ip interface brief`, `show lldp neighbors`, `show logging`, `show environment`, `show ip route`, `show ip bgp summary`, `conf t` → `interface` → `shutdown`/`no shutdown`. Aceita abreviações (`sh int st`). |
| MikroTik RouterOS 7 | CRS326, CCR2004, CCR2116 | `/interface print`, `/interface disable/enable`, `/ip address print`, `/ip route print`, `/ip neighbor print`, `/system resource print`, `/system health print`, `/log print`, `/export` |
| Juniper Junos | MX204 | `show interfaces terse`, `show chassis hardware/environment/alarms`, `show lldp neighbors`, `show route`, `show bgp summary`, `show log messages`, `configure` → `set interfaces X disable` → `show \| compare` → `commit` / `rollback 0` |

O que aparece vem do estado do jogo: discos com falha aparecem como `UBad` no storcli e no SEL do BMC, portas sem cabo como `notconnect`, os vizinhos LLDP seguem o cabeamento do DCIM e cada contrato é uma VM `tnt-<vlan>-<cliente>` no `virsh`. O que se muda aqui muda o jogo: desativar a porta errada derruba clientes, e derrubar o uplink do switch em que você está conectado corta a sua própria sessão (`Broken pipe`). Desligar ou reiniciar um servidor pelo BMC deixa os clientes fora durante o boot (1 hora).

Incidentes que se resolvem pelo terminal (sem custo; o suporte pago continua disponível):

- **VM do cliente travou**: `virsh list --all` mostra `crashed`; `virsh reset <vm>` (ou `destroy` + `start`).
- **Disco do host cheio**: `df -h` mostra `/` em 100% e as VMs pausadas por `ENOSPC`; `journalctl --vacuum-size=500M` libera espaço e `virsh resume <vm>` retoma cada VM.
- **Porta em err-disable** (BPDU guard no Cisco, loop protect no RouterOS): `shutdown` seguido de `no shutdown` na interface, ou `/interface disable` + `/interface enable`.

## Progressão e equipe

A campanha tem quatro níveis. Cada expansão é uma obra (investimento) que aumenta a sala, a energia de entrada e o aluguel, e libera clientes e equipamentos maiores:

| Nível | Instalação | Sala | Entrada | Aluguel | Obra | Para chegar |
|---|---|---|---|---|---|---|
| 1 | Server Room | 18×11 | 25 kW | R$ 3.000 | — | — |
| 2 | Enterprise Data Center | 26×15 | 100 kW | R$ 9.000 | R$ 150 mil | reputação 55, 8 contratos, R$ 25 mil de MRR, UPS e gerador, disponibilidade ≥ 99,5% |
| 3 | Colocation Facility | 34×20 | 400 kW | R$ 25.000 | R$ 600 mil | reputação 70, 20 contratos, R$ 120 mil de MRR, tudo nas PDUs A e B, link redundante, refrigeração N+1, plantão 24×7 |
| 4 | Hyperscale Data Center | 44×26 | 1,5 MW | R$ 80.000 | R$ 3,5 mi | reputação 85, 50 contratos, R$ 500 mil de MRR, 60 servidores, 32 GPUs, PUE ≤ 1,6 |

Hospitais e clientes de IA de visão e inferência só fecham a partir do nível 2; bancos, governo e laboratórios de treino de IA, a partir do 3. Racks de alta densidade, InRow, UPS de 40 kW, gerador de 150 kVA, ASR 1001-X, Nexus 93180, servidores com GPU PCIe e o link de 10 Gbps exigem nível 2. O Juniper MX204 e os servidores HGX de 8 GPUs exigem nível 3. O rack com porta traseira refrigerada, as CDUs e o XE9680L exigem, além disso, a tecnologia **Refrigeração líquida**.

**Equipe.** Cada posto é uma função (técnico de data center, analista de redes, sysadmin Linux, técnico de facilities), com senioridade (júnior, pleno, sênior: muda custo e velocidade de reparo) e cobertura (horário comercial seg–sex 8h–18h com 1 pessoa, ou plantão 24×7 em escala 12×36 com 5 pessoas). O custo inclui encargos CLT (≈ 1,8× o salário); contratar custa meio mês de recrutamento e desligar, 1,3 mês de rescisão. Durante o turno, o posto assume sozinho os incidentes da sua função e paga só as peças. Fora do turno, o incidente espera (ou você resolve).

## Concorrentes

Quatro empresas reais (com números inventados pelo jogo) disputam os mesmos clientes da região:

| Empresa | Foco | Preço | Reputação |
|---|---|---|---|
| Locaweb | pequenas empresas, lojas virtuais, startups | 16% abaixo | 48 |
| Magalu Cloud | empresas em crescimento, hospitais, visão computacional | 3% abaixo | 62 |
| Ascenty | corporações, hospitais, bancos e governo | 18% acima | 78 |
| CoreWeave | clientes de IA | 6% acima | 66 |

- **Propostas disputadas**: a oferta mostra quem também propôs e por quanto. Você escolhe o seu preço (de 40% de desconto a 15% acima do pedido) e vê a chance de fechar antes de enviar. O cliente pesa reputação, preço e histórico de SLA, e decide na hora. Se você demora, ele pode fechar com um rival antes. Até o primeiro contrato não há disputa.
- **Clientes que saem**: na renovação, quem teve violação de SLA ou recebe oferta mais barata pode ir para um concorrente. Uma violação grave pode fazer o cliente rescindir na hora.
- **Eventos**: apagão de um rival (ele sai das disputas por alguns dias e clientes dele pedem proposta a você), promoções, expansões e prêmios. Tudo aparece em **Mercado › Notícias do setor**.
- **Objetivos**: vencer uma concorrência, chegar a 5% do mercado e ficar entre as 3 maiores da região.

## Tecnologia

Projetos de engenharia e de negócio, um por vez: você paga no início e os efeitos valem quando a implantação termina. Cancelar devolve metade do valor.

| Ramo | Tecnologias (em ordem) | Efeitos |
|---|---|---|
| Refrigeração | Contenção de corredor frio → Setpoint de 27 °C (ASHRAE A1) → Free cooling; Contenção → Refrigeração líquida | +15% de capacidade dos aparelhos de ar; −12% e depois −30% no consumo da refrigeração (sala 1,5 °C mais quente com o setpoint); a líquida libera o rack com porta traseira, as CDUs e o XE9680L |
| Energia | UPS em modo ECO → Mercado livre de energia → Usina solar | −40% nas perdas de UPS; −18% e depois −15% no preço do kWh |
| Operação | Estoque de peças → Monitoramento preditivo; Automação (Ansible) | reparos de hardware 40% mais rápidos; −20% de falhas de hardware; VM travada e disco cheio resolvidos sozinhos em até 1 h |
| Comercial | Equipe comercial e CRM → ISO 27001 → Uptime Tier III | +30% de ofertas e 2 dias a mais para responder; mais peso nas disputas por empresas, hospitais, bancos, governo e treino de IA; +8% de renovação e reputação |

As tecnologias que reduzem o consumo da refrigeração e as perdas baixam o PUE, que aparece no topo da tela. Algumas exigem nível 2 ou 3 da instalação.

## Eventos e campanhas

O mundo lá fora também mexe na operação. Os eventos são anunciados com antecedência e aparecem na tela **Eventos**, com a previsão do impacto e as decisões possíveis:

| Evento | Quando | O que muda | O que dá para fazer |
|---|---|---|---|
| Onda de calor (alerta do INMET) | mais no verão | −15% de capacidade dos aparelhos de ar, +20% de consumo, free cooling desligado | alugar um chiller portátil (+30 kW) |
| Bandeira tarifária vermelha (ANEEL) | mais na estação seca | +R$ 0,045 ou +R$ 0,079 por kWh durante 30 dias | migrar para o mercado livre, que não paga bandeira |
| Risco de corte de carga (ONS) | o ano todo | a concessionária cai por 3 a 8 horas | testar o gerador e completar o diesel (ele não falha na partida) |
| Black Friday | todo novembro, dia 26 | tráfego das lojas virtuais 3×, pequenas empresas 1,5×, startups 1,3× | contratar banda de pico; vender o "pacote Black Friday" (+40% se a loja ficar ≥ 99,9% no ar) |
| Auditoria de cliente | clientes corporativos, hospitais, bancos, governo e treino de IA | o auditor confere PDUs A e B, BMC na rede de gerência, entrada de ar ≤ 27 °C, UPS e gerador, incidentes pendentes e SLA | corrigir o que estiver vermelho no checklist antes do dia |
| Pedido urgente | o ano todo | um cliente precisa de capacidade em 48 h, paga 30% a mais e uma taxa de implantação | aceitar em Contratos dentro do prazo (não há disputa) |

Aprovado na auditoria, o cliente renova com mais facilidade; reprovado, perde-se reputação e a renovação fica em risco.

**Campanhas de marketing**: anúncios segmentados (+40% de ofertas, a maioria do segmento escolhido), patrocínio de evento do setor (+3 de reputação e mais ofertas de empresas grandes) e programa de indicação (+6% de renovação).

## Segurança

A tela **Segurança** reúne três frentes, todas com a saída paga (operadora ou técnico) e a saída de graça pelo terminal:

- **Ataques DDoS**: depois do primeiro mês, ataques volumétricos reais (amplificação DNS, NTP monlist, reflexão CLDAP, SYN flood e, do nível 2 em diante, memcached) chegam contra o IP público de um cliente. Lojas, bancos e governo são os alvos favoritos, e a banda cresce com o tamanho da instalação. O tráfego do ataque divide o link com todos os clientes, então poucos Gbps derrubam a sala inteira num link de 100 Mbps. Defesas:
  - **Blackhole (RTBH)** pelo portal da operadora: grátis, entra em ~1 h e sai sozinho no fim do ataque. A sala volta, mas o cliente atacado fica fora enquanto isso.
  - **Blackhole pelo roteador de borda**: na hora, e fica até ser removido (`/ip route add dst-address=<IP>/32 blackhole` no RouterOS, `ip route <IP> 255.255.255.255 Null0` no IOS XE, `set routing-options static route <IP>/32 discard` no Junos).
  - **Scrubbing avulso** (R$ 9.000): a operadora limpa o tráfego e o cliente segue no ar.
  - **Planos Anti-DDoS**: sob demanda (R$ 2.400/mês, até 10 Gbps, ~1 h para entrar) ou always-on (R$ 7.500/mês, até 100 Gbps, desde o primeiro minuto). Acima do limite, o excesso passa.
- **Roteador de borda**: vem com telnet, ftp, web, API e Winbox abertos para a internet. Fechar custa R$ 400 com o técnico remoto ou é de graça pelo terminal (`/ip service disable ...` ou uma regra de input drop na WAN; `no ip http server`; `delete system services ...` + `commit`). Exposto, ele acaba numa botnet: dispara ataques, ocupa 60% do link e, depois de 12 h, a operadora suspende o circuito por abuso. A limpeza é reinstalar ou, no RouterOS, remover o agendador e o usuário do invasor e fechar a gerência.
- **Boletins de segurança**: a cada 40 a 70 dias sai uma falha no OpenSSH, no kernel ou no libvirt dos hosts. A exploração começa em poucos dias; host sem a correção pode ser invadido por um minerador de criptomoeda (`kdevtmpfsi`), que rouba CPU das VMs (uptime × 0,6). Atualize pelo suporte (R$ 150 por host, grátis com a tecnologia de Automação) ou pelo terminal (`apt update` → `apt upgrade`). A correção do kernel só vale depois do reboot. Para limpar uma invasão pelo terminal: `kill -9 <pid>` **e** `crontab -r`; só o kill, o minerador volta em 1 h.

## Mapa de sites

A tela **Mapa de sites** é um globo terrestre: arraste para girar, use a roda do mouse para zoom e clique numa cidade. A faixa escura mostra onde é noite na hora do jogo. São 41 cidades com coordenadas reais: 12 no Brasil (onde fica a sede) e os principais polos de data centers do mundo, como Ashburn, Nova York, Santa Clara, Londres, Frankfurt, Amsterdã, Estocolmo, Singapura, Tóquio, Mumbai, Joanesburgo e Dubai.

- **Latência** até a sede: a luz anda ~200 km/ms na fibra e a rota real é ~1,5× a distância em linha reta, mais ~2 ms de equipamentos. São Paulo–Rio dá ~7 ms; São Paulo–Tóquio, ~280 ms.
- **Free cooling**: quanto mais fria a cidade, mais horas por ano o ar de fora resfria a sala (Estocolmo 95%, Curitiba 50%, Fortaleza 0%).
- **Energia, terreno, conectividade e rede elétrica**: Ashburn e Dallas têm energia barata; Londres, Frankfurt e Singapura são caras; Joanesburgo tem cortes programados.
- **Demanda**: Brasília atrai governo, Nova York e Londres atraem bancos, Ashburn e Santa Clara atraem treinamento de IA.
- **Riscos** reais de cada região: terremotos, furacões, enchentes, restrições a novos data centers.

Dá para marcar a cidade do segundo data center desde o começo; a obra libera no nível 3.

### Segundo data center

No nível 3, o card da cidade escolhida ganha o botão **Construir aqui**. A obra leva 30 dias e custa R$ 300 mil numa cidade com terreno igual ao da sede (proporcional ao terreno da cidade e 40% a mais fora do Brasil): Fortaleza sai por R$ 185 mil, Frankfurt por R$ 615 mil. O site abre como um Enterprise Data Center (26×15, 100 kW) vazio, sem link e sem equipe, e pode ser ampliado até o nível da empresa.

- **Troca de site** no topo da tela: cada site tem a sua sala, equipamentos, estoque, cabos, IPAM, link, contratos, incidentes, segurança e equipe. Compras vão para o estoque do site em operação e os contratos novos usam os servidores dele. O número vermelho no botão do outro site mostra os incidentes abertos lá.
- **Os dois sites rodam juntos**: enquanto você opera um, o outro continua envelhecendo equipamentos, tendo falhas, apurando o SLA e pagando as contas. As mensagens dele aparecem no log com o nome da cidade, por exemplo `[Fortaleza]`.
- **Custos da cidade**: energia e aluguel seguem a proporção da cidade em relação à sede; a refrigeração gasta menos onde é mais frio (free cooling) e mais onde é mais quente.
- **Empresa**: saldo, reputação, nível, tecnologias, ofertas e concorrentes são da empresa. Os requisitos de nível olham a infraestrutura da sede e somam contratos e receita de todos os sites. O Financeiro projeta o resultado somando os sites.

## IA e GPUs

Os clientes de IA pagam bem, mas exigem hardware caro e uma sala preparada para o calor.

| Cliente | GPUs | Memória por GPU | Paga (aprox.) | Nível |
|---|---|---|---|---|
| Visão computacional | 1 | ≥ 24 GB | R$ 7 mil/mês | 2 |
| Inferência de LLM | 2 | ≥ 48 GB | R$ 24 mil/mês | 2 |
| Treino de modelos | 8, com NVLink | ≥ 80 GB | R$ 180 mil/mês | 3 |

- **GPUs**: NVIDIA L4, L40S, H100 PCIe, H100 SXM5, H200 e AMD Instinct MI300X, com memória, TDP, desempenho FP16 e taxa de falhas reais.
- **Servidores**: Dell R760xa (4 GPUs PCIe) e Lenovo SR675 V3 (8 PCIe) no nível 2. Dell XE9680, XE9680L (refrigeração líquida direct-to-chip) e Supermicro SYS-821GE (placa HGX ou OAM, sempre 8 GPUs) no nível 3. Um XE9680 com 8× H100 consome ~7,7 kW e custa ~R$ 2,1 milhões.
- **Fontes N+N**: com 4 ou 6 fontes, metade delas precisa sustentar o consumo máximo, para que a perda de uma PDU inteira não derrube o servidor. Num XE9680 com 6 fontes, 3 podem falhar; com a 4ª, ele cai.
- **Passthrough (VFIO)**: cada GPU é dedicada a um cliente. VMs com GPU não fazem live migration, só migração a frio.
- **Falha de GPU (Xid 79, "GPU has fallen off the bus")**: só o cliente daquela GPU cai. Às vezes `nvidia-smi -r -i <gpu>` traz a GPU de volta; senão, a troca expressa (8 h) ou a garantia (RMA, 96 h) desligam o servidor inteiro.
- **Refrigeração líquida**: o rack Vertiv com porta traseira Liebert DCD tira até 35 kW do ar quente, e servidores DLC mandam 80% do calor direto para a água. Tudo isso precisa de CDUs (100 ou 600 kW). Sem CDU, ou com CDU sobrecarregada, o calor volta para o ar da sala. Servidores DLC só são instalados em racks com água.
- **Terminal**: `nvidia-smi`, `nvidia-smi -L`, `nvidia-smi -r -i N`, `rocm-smi` (MI300X), `lspci` (a GPU que caiu aparece como `rev ff`) e `dmesg` com as mensagens `NVRM: Xid`.

## Virtualização

A tela **Virtualização** é um quadro interativo no estilo vCenter/Proxmox. Arraste uma VM para outro host para migrá-la: antes de soltar, cada host mostra se a migração vai ser *live*, *a frio* (com parada) ou impossível, e o motivo. Os hosts também se arrastam entre clusters.

- **Cluster** (Pacemaker/Corosync): pelo menos 2 hosts, sem misturar Intel e AMD. As VMs usam o modelo de CPU da geração mais antiga do cluster.
- **Live migration** (`virsh migrate --live`): dentro do cluster, a VM muda de host sem parar. Com disco local, o disco é copiado junto (`--copy-storage-all`) e o tempo depende do link. Com Ceph, só a RAM trafega. Fora do cluster, a migração é a frio, com a VM desligada.
- **Ceph** (réplica 3, min_size 2): exige pelo menos 3 hosts e rede de 10 Gbps. Os discos viram OSDs e as VMs usam o pool `rbd`. O Ceph tolera 1 host fora; com 2 fora, os PGs ficam inativos e o I/O de todas as VMs para. Disco com falha não derruba array.
- **HA**: exige Ceph, quorum e fencing (STONITH) pelo BMC via IPMI. Quando um host cai, as VMs religam em outro em poucos minutos. Sem BMC na rede de gerência, o cluster não religa nada, para evitar split-brain.
- **Modo de manutenção** (`pcs node standby`): evacua o host com live migrations. Um alerta preditivo de memória (erros ECC corrigíveis) avisa antes de o DIMM falhar. A troca desliga o host, então evacue antes; o técnico da equipe faz isso sozinho quando o host está num cluster.
- **Terminal**: `virsh migrate`, `virsh domjobinfo`, `ceph -s`, `ceph health detail`, `ceph osd tree`, `ceph df`, `pcs status`, `pcs node standby|unstandby`.

## Arquitetura

```
src/game/   simulação em JavaScript puro (sem DOM nem React), testável em Node
src/ui/     ponte React ↔ simulação (useGame), contexto de UI, helpers e renderizador da planta (Canvas 2D)
src/components/, src/views/   interface React (src/views/shop/ = sites da DCNet, src/views/dcim/ = abas do DCIM)
```

- **Estado** (`src/game/core/state.js`): um objeto JSON puro, salvo diretamente no LocalStorage. Guarda equipamentos de piso, equipamentos de rack, estoque, contratos, ofertas, incidentes, finanças, amostras e log.
- **Snapshot** (`src/game/sim/services.js`): todos os valores derivados (consumo, PUE, temperatura de cada rack, topologia de rede, status dos servidores, uptime dos contratos e alertas), recalculados a cada tick. A interface lê só o estado e o snapshot; nenhum indicador é fixo.
- **Tick** (`src/game/sim/simulation.js`): 1 tick = 1 hora de jogo. A ordem é incidentes → energia → térmica → custos e uptime → ciclos diários (faturamento, despesas fixas, ofertas) → ciclo mensal (SLA, fechamento).
- **Ações do jogador** (comprar, posicionar, instalar, aceitar contrato, reparar...) ficam nos módulos de `src/game/sim/`. Elas validam espaço, compatibilidade e capacidade, e retornam `{ ok, msg }`.
- **DCIM/IPAM** (`src/game/sim/dcim.js`, catálogo em `src/game/data/dcim.js`): interfaces por modelo, cabos, circuitos, PDUs A/B, topologia (busca em largura a partir do roteador de borda, com carga por cabo) e endereçamento IP.
- **Terminal** (`src/game/terminal/`): `core.js` (sessões em pilha, pipes, resolução de nomes/IPs, alcance pela topologia, ping/traceroute e o shell do NOC), `linux.js`, `bmc.js` e `netos.js` (Cisco, RouterOS, Junos). Saídas determinísticas (MACs e números de série derivados do id do equipamento). As VMs dos clientes ficam em `src/game/sim/vms.js`.
- **Progressão e equipe** (`src/game/sim/progression.js`, dados em `src/game/data/progression.js`): requisitos de cada nível, obra de expansão, travas de equipamentos/links/clientes, folha de pagamento e a atribuição automática de incidentes aos postos de plantão.
- **Tutorial** (`src/game/sim/tutorial.js`, cartão em `src/components/Tutorial.jsx`): passos com verificação sobre o estado real, progresso salvo em `state.tutorial`; a interface destaca os elementos marcados com `data-tut`.
- **Eventos e campanhas** (`src/game/sim/events.js`, dados em `src/game/data/events.js`): agenda, início e fim de cada evento, ações do jogador, auditoria e campanhas. `DCT.sim.mods` junta os efeitos de tecnologias, eventos e campanhas.
- **Empresa** (`src/game/sim/company.js`, dados em `src/game/data/company.js`): identidade do jogador em `state.company` (nome, fundador, slogan, sede, logo e cor), validação, sugestões e as cidades com coordenadas reais.
- **Sites** (`src/game/sim/sites.js`, cidades em `src/game/data/cities.js`, globo em `src/components/Globe.jsx`): distância (haversine), latência, free cooling, obra e ampliação. Os campos de cada site (`sites.LOCAL`) ficam no topo do estado só para o site ativo; os outros esperam em `state.siteData`. O tick troca cada site para o topo (`withSite`) e roda a hora dele; o que é da empresa (eventos, ofertas, concorrentes, fechamento) roda depois, no contexto da sede. O globo usa projeção ortográfica do d3-geo sobre o mapa do Natural Earth (world-atlas) desenhado em Canvas 2D, com o mapa detalhado carregado sob demanda.
- **Segurança** (`src/game/sim/security.js`, dados em `src/game/data/security.js`): ataques DDoS e a mitigação de cada um (`mitigation`), tráfego hostil somado ao link no snapshot, blackholes, planos Anti-DDoS, estado da gerência de cada roteador de borda e boletins por host. Os comandos ficam em `terminal/netos.js` e `terminal/linux.js`.
- **Tecnologia** (`src/game/sim/research.js`, dados em `src/game/data/research.js`): projeto em andamento e os efeitos (`mult`, `add`, `flag`, `bidBonus`) que energia, refrigeração, incidentes, ofertas e disputas consultam.
- **Virtualização** (`src/game/sim/virt.js`, terminal em `src/game/terminal/cluster.js`): clusters, pool Ceph, plano e execução de migrações, saúde do cluster, evacuação e HA com fencing.
- **React** assina o evento `changed` do motor via `useSyncExternalStore`, com no máximo cerca de 10 renderizações por segundo.

### Regras principais

| Sistema | Regra |
|---|---|
| Hardware | Peças precisam ser compatíveis: soquete da CPU (LGA1200, LGA4677, SP5), tipo de memória (DDR4 UDIMM, DDR5 RDIMM), slots por CPU instalada, interfaces das baias (SATA, SAS, NVMe), formato da GPU (PCIe, SXM/HGX, OAM), mínimos de cada RAID e fontes capazes de sustentar o consumo máximo (1+1: uma fonte sozinha; N+N: metade delas). vCPU = threads; o consumo varia de ~45% (ocioso) a 100% do máximo conforme a CPU alocada. |
| Energia | A sala tem 25 kW de entrada (+60 kW por quadro de distribuição). Cada rack tem a PDU do modelo (7 ou 15 kW). A instalação é bloqueada se exceder a capacidade. |
| Quedas | A UPS segura a carga durante a partida do gerador (transferência transparente). Sem gerador, a bateria dura minutos e só cobre parte da hora; depois vem o blackout. Sem UPS, os servidores caem até o gerador assumir na hora seguinte. O gerador pode não partir. |
| Térmica | A sala tende ao equilíbrio entre o calor gerado e a capacidade de refrigeração. Cada rack tem um ponto quente que depende da própria carga, dos vizinhos e da distância dos aparelhos de ar. Acima de 35 °C há throttling; acima de 45 °C, desligamento. |
| Rede (DCIM) | Cada modelo tem suas interfaces reais (ex.: CRS326 = 24× 1GE RJ45 + 2× 10GE SFP+ de uplink; R660 = iDRAC + 2× 1GE + 2× 25GE SFP28). Um servidor está online se houver caminho físico, com cabos íntegros e equipamentos ligados, até o roteador onde o circuito da operadora está terminado. RJ45 só liga com RJ45 (Cat6); SFP/QSFP usam DAC (até ~5 m) ou fibra com transceivers. A velocidade de cada link é a da porta mais lenta, e o tráfego dos contratos satura portas, uplinks, a porta de terminação, a vazão do roteador e o circuito. Dois cabos em switches diferentes dão redundância. O BMC (iDRAC/iLO/XCC) na rede de gerência acelera reparos em 25%. |
| Circuitos | O circuito principal e o redundante terminam em portas de roteador. Uma porta de 1GE limita um circuito de 10G; os dois circuitos no mesmo roteador criam um ponto único de falha. |
| Energia A/B | Cada rack tem PDU-A e PDU-B. Cada fonte de cada equipamento vai numa PDU. Disjuntores podem desarmar (mais com carga alta): só fica de pé quem tem fonte íntegra na outra PDU. Switches de fonte única são pontos únicos de falha. |
| IPAM | O link traz um bloco /29 (1 endereço é o gateway). Cada contrato exige IPv4 públicos; sem endereços livres, contrate blocos /29, /28 ou /27 (aluguel mensal). Gerência em 10.0.0.0/24 (VLAN 10), servidores em 10.0.1.0/24 (VLAN 20), tenants em VLANs a partir de 100 com redes 172.16.x.0/24. |
| Incidentes | Falhas por componente (também cabo/transceiver com defeito e disjuntor de PDU) com taxa anual (AFR) real, acelerada pelo jogo e agravada por calor e idade: disco (RAID degradado → troca → rebuild; falhas além da tolerância perdem o array e os dados), fonte (com 1+1 o servidor segue no ar), memória ECC, ventoinha (+8 °C), placa-mãe (RMA ou técnico on-site), rede, ar-condicionado, UPS e gerador. Também há rompimento de fibra e queda da concessionária, além dos incidentes de segurança (DDoS, roteador em botnet e host invadido). |
| Economia | Energia R$ 0,85/kWh, aluguel, link e manutenção (1% do valor instalado ao mês). Compras contam como investimento, separado do resultado operacional. |

Os valores de balanceamento estão em `src/game/data/` (`config.js`, `hardware.js`, `equipment.js`, `dcim.js`, `clients.js`). Preços são aproximações de mercado em R$, não cotações.

### Imagens e marcas

As ilustrações de equipamentos (`src/components/EquipmentArt.jsx`), peças avulsas (`src/components/PartArt.jsx`) e prédios de cada nível (`src/components/BuildingArt.jsx`) são SVG próprios, desenhados para o projeto, e refletem a configuração e o estado de cada equipamento.

Nos sites da DCNet, os fabricantes reais aparecem com o símbolo da marca, extraído do [Simple Icons](https://simpleicons.org) (dados SVG sob CC0). As marcas pertencem aos seus donos e são usadas apenas para identificar os produtos; o projeto não tem relação com essas empresas. Distribuidora, marketplace, loja de peças, operadora, concorrentes e clientes também usam nomes reais; preços, apagões, promoções e notícias envolvendo essas empresas são inventados pela simulação. Os endereços usam o esquema `dcnet://`, que não existe fora do jogo.

Para usar fotos de equipamentos, coloque as imagens em `public/images/equipment/` e registre-as em `manifest.json` (veja o `LEIA-ME.md` da pasta).

## Créditos

Sons, ícones, fontes e marcas: veja [CREDITS.md](CREDITS.md).

## Licença

O código está sob a licença [MIT](LICENSE). Os assets de terceiros (sons, ícones, fontes e símbolos de marcas) seguem as próprias licenças, listadas em [CREDITS.md](CREDITS.md), e as marcas continuam sendo de seus donos.
