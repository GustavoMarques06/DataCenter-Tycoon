# Data Center Tycoon

## Documento de conceito e especificação inicial

## 1. Visão geral

**Data Center Tycoon** é um jogo 2D de simulação e gerenciamento no qual
o jogador começa com uma pequena sala de servidores e precisa
transformá-la em uma operação de datacenter de grande porte.

O jogo combina construção, gestão empresarial e simulação de
infraestrutura de TI. O jogador administra servidores, redes,
virtualização, energia, refrigeração, segurança, contratos, funcionários
e incidentes operacionais.

**Conceito central:** começar com poucos recursos e evoluir de uma
pequena sala de servidores para uma infraestrutura capaz de hospedar
sistemas críticos de milhares de clientes.

### Identidade do jogo

-   **Gênero:** Tycoon, simulação, estratégia e gerenciamento.
-   **Plataforma inicial:** navegador e PC.
-   **Tecnologias:** React (com Vite), CSS3 e JavaScript; simulação em
    JavaScript puro, independente da interface.
-   **Perspectiva:** visão superior 2D.
-   **Estilo visual:** interface administrativa moderna, tema escuro,
    tons de azul, cinza e verde.

## 2. Pilares de gameplay

O jogador administra cinco áreas fundamentais:

1.  **Infraestrutura:** servidores, racks, switches, storages e
    cabeamento.
2.  **Redes:** endereçamento IP, VLANs, roteamento, links, firewalls e
    balanceamento.
3.  **Energia e refrigeração:** UPS, baterias, geradores, distribuição
    elétrica e climatização.
4.  **Segurança e disponibilidade:** controle de acesso, backups,
    redundância e monitoramento.
5.  **Gestão empresarial:** clientes, contratos, funcionários, receitas,
    despesas e expansão.

### Ciclo principal

1.  Receber contratos de clientes.
2.  Planejar a infraestrutura necessária.
3.  Comprar equipamentos.
4.  Instalar e configurar serviços.
5.  Monitorar desempenho e disponibilidade.
6.  Receber pagamentos e arcar com despesas.
7.  Reinvestir para expandir o datacenter.

O jogador poderá pausar o tempo ou avançá-lo em velocidades diferentes.

## 3. Construção física do datacenter

A área principal do jogo será uma planta baixa vista de cima. O jogador
constrói salas e posiciona equipamentos em espaços definidos.

### Salas disponíveis

  Sala                   Função
  ---------------------- ---------------------------------
  Data Hall              Abriga racks e servidores
  NOC                    Monitoramento da infraestrutura
  Sala elétrica          Distribuição de energia
  Sala UPS               Energia ininterrupta
  Sala de refrigeração   Controle térmico
  Sala de segurança      Controle de acesso
  Escritório             Funcionários e administração
  Estoque                Armazenamento de equipamentos

### Equipamentos posicionáveis

-   Racks de servidores, incluindo racks 42U.
-   Servidores físicos.
-   Switches de rede.
-   Roteadores.
-   Firewalls.
-   Storages.
-   Load balancers.
-   Unidades de ar-condicionado de precisão.
-   UPS e bancos de baterias.
-   Geradores.
-   Quadros de distribuição.

### Atributos dos equipamentos

Cada equipamento deve possuir dados próprios:

-   Custo de aquisição.
-   Espaço físico ocupado.
-   Consumo elétrico em kW.
-   Dissipação térmica em BTU/h.
-   Capacidade de processamento.
-   Memória RAM.
-   Capacidade de armazenamento.
-   Portas e capacidade de rede.
-   Custo de manutenção.
-   Vida útil.
-   Confiabilidade.

A instalação deve validar espaço, compatibilidade e requisitos de
energia e refrigeração. Concentrar muitos servidores em uma sala sem
capacidade térmica suficiente aumenta a temperatura e pode provocar
degradação de desempenho e falhas.

## 4. Servidores e virtualização

O jogador não administra apenas equipamentos físicos: também decide
quais serviços serão executados neles.

### Catálogo inicial de servidores

Os valores abaixo são fictícios e servem como ponto de partida para
balanceamento.

  Modelo                Processamento      RAM   Consumo aproximado
  ------------------- --------------- -------- --------------------
  Entry Server                8 cores    32 GB                250 W
  Business Server            24 cores   128 GB                450 W
  Enterprise Server          48 cores   512 GB                750 W
  High Performance           96 cores     1 TB              1.200 W

### Sistemas e funções instaláveis

-   Windows Server.
-   Linux Server.
-   Hypervisor.
-   Servidores web.
-   Bancos de dados.
-   Serviços de arquivos.
-   Sistemas de backup.
-   Monitoramento.
-   Armazenamento.

### Máquinas virtuais

O jogador poderá instalar um hypervisor e dividir os recursos de um
servidor físico entre máquinas virtuais.

Exemplo de distribuição em um host com 128 GB de RAM:

  Máquina virtual       RAM   vCPU
  ----------------- ------- ------
  VM-WEB-01            8 GB      4
  VM-DB-01            32 GB      8
  VM-AD-01             8 GB      4
  VM-FILE-01          16 GB      4
  VM-BACKUP-01        32 GB      8

O jogo deve controlar alocação e consumo de CPU, memória e
armazenamento. A sobrealocação excessiva pode causar degradação de
desempenho.

### Recursos avançados

-   Clusters de virtualização.
-   Migração de máquinas virtuais.
-   Alta disponibilidade (HA).
-   Balanceamento de carga.
-   Replicação de dados.
-   Storage compartilhado.
-   Snapshots.
-   Backup automatizado.

Uma decisão estratégica recorrente será comprar mais servidores físicos
ou otimizar a infraestrutura existente por meio de virtualização.

## 5. Sistema de redes

A rede deve ser uma mecânica funcional, e não apenas um indicador
abstrato. O jogador monta uma topologia conectando equipamentos.

### Componentes

  Equipamento     Responsabilidade
  --------------- ------------------------------------
  Router          Conectividade externa e roteamento
  Core Switch     Núcleo da rede
  Access Switch   Conexão dos servidores
  Firewall        Proteção e filtragem
  Load Balancer   Distribuição de tráfego
  ISP Link        Conexão com a internet

### Configurações disponíveis

-   Endereçamento IPv4.
-   Máscaras de sub-rede.
-   Gateway.
-   VLANs.
-   DHCP.
-   DNS.
-   NAT.
-   Roteamento.
-   Regras de firewall.
-   Redundância de links.

### Exemplo de problema

O jogador possui 20 servidores conectados a um único switch de baixa
capacidade. Quando um cliente gera muito tráfego, a rede fica
congestionada.

O jogador deve identificar o gargalo e decidir se troca o switch,
adiciona outro link ou reorganiza a topologia.

Ao selecionar um equipamento, poderá abrir uma interface de configuração
simulada.

## 6. Energia e refrigeração

Energia e refrigeração são sistemas centrais para a operação. O jogador
precisa dimensionar a infraestrutura conforme a carga instalada.

### Energia

Possíveis equipamentos e melhorias:

-   UPS.
-   Bancos de baterias.
-   Geradores.
-   Quadros de distribuição.
-   Circuitos redundantes.
-   Monitoramento energético.

Se houver interrupção no fornecimento e a autonomia disponível for
insuficiente, os servidores poderão desligar. O sistema deve considerar
carga, capacidade, autonomia e redundância.

### Refrigeração

A geração de calor deve ser calculada a partir dos equipamentos
instalados. O jogador precisa considerar:

-   Potência térmica dos equipamentos.
-   Capacidade de refrigeração.
-   Distribuição dos racks.
-   Temperatura ambiente.
-   Fluxo de ar.
-   Organização de corredores quentes e frios.

Temperaturas inadequadas podem reduzir a confiabilidade, causar falhas e
afetar contratos.

### Indicadores

-   Temperatura da sala.
-   Consumo elétrico em kW.
-   Capacidade e carga da UPS.
-   Capacidade de refrigeração.
-   Eficiência energética (PUE).

O PUE (Power Usage Effectiveness) representa a relação entre a energia
total consumida pelo datacenter e a energia utilizada pelos equipamentos
de TI. Quanto mais próximo de 1, maior a eficiência energética.

## 7. Clientes e contratos

A principal fonte de receita será a contratação de serviços pelos
clientes. Cada contrato possui requisitos técnicos, receita recorrente e
nível de serviço esperado.

### Tipos de clientes

  Cliente                 Necessidade                   Dificuldade
  ----------------------- ----------------------------- -------------
  Pequena empresa         Hospedagem de site            Baixa
  Loja virtual            Servidores e banco de dados   Média
  Banco                   Alta disponibilidade          Alta
  Hospital                Sistemas críticos e backup    Alta
  Empresa de tecnologia   Infraestrutura escalável      Alta
  Governo                 Segurança e redundância       Muito alta

### Modalidades de contrato

-   Hospedagem compartilhada.
-   Servidor dedicado.
-   VPS.
-   Cloud Computing.
-   Colocation.
-   Backup como serviço.
-   Disaster Recovery.

### Requisitos de cada contrato

-   Receita mensal.
-   Consumo de CPU.
-   Consumo de RAM.
-   Armazenamento necessário.
-   Tráfego de rede.
-   SLA exigido.
-   Penalidades por indisponibilidade.

Um contrato de alto valor pode exigir disponibilidade de 99,99%.
Aceitá-lo sem redundância adequada pode representar um risco financeiro.

## 8. Incidentes e problemas operacionais

A infraestrutura deve exigir manutenção e resposta a incidentes. Os
problemas podem surgir por desgaste, falha de componentes, erros de
configuração ou eventos externos.

### Eventos possíveis

  Incidente               Consequência
  ----------------------- -----------------------------
  Falha em servidor       Serviço indisponível
  Disco defeituoso        Risco de perda de dados
  Temperatura elevada     Desempenho reduzido
  Link de internet fora   Perda de conectividade
  Ataque DDoS             Congestionamento de rede
  Falha na UPS            Risco de desligamento
  Erro de configuração    Interrupção de serviços
  Falha de backup         Risco durante a recuperação

### Fluxo de resolução

1.  O sistema gera um alerta.
2.  O jogador identifica os ativos e clientes afetados.
3.  O jogador investiga a causa.
4.  Escolhe uma ação corretiva.
5.  O sistema calcula tempo, custo e impacto.
6.  Os serviços são restaurados, ou o incidente evolui se a resposta for
    inadequada.

Ações possíveis incluem diagnóstico, substituição de equipamento,
failover, rollback de configuração e restauração de backup.

## 9. Funcionários e administração

Com o crescimento da empresa, o jogador precisará contratar
profissionais.

  Profissional                Especialidade
  --------------------------- ------------------------
  Técnico de infraestrutura   Hardware e servidores
  SysAdmin                    Sistemas operacionais
  Network Engineer            Redes
  Security Analyst            Segurança
  DBA                         Bancos de dados
  NOC Analyst                 Monitoramento
  Facilities Engineer         Energia e refrigeração

Cada funcionário possui:

-   Salário.
-   Experiência.
-   Especialização.
-   Velocidade de atendimento.
-   Probabilidade de erro.
-   Produtividade.

Profissionais experientes custam mais, mas podem reduzir o tempo de
resolução de incidentes e a frequência de erros.

## 10. Progressão do datacenter

A progressão deve apresentar novas capacidades, desafios e tipos de
clientes.

### Nível 1 --- Server Room

-   Uma sala.
-   Dois racks.
-   Poucos clientes.
-   Equipamentos básicos.
-   Orçamento limitado.

### Nível 2 --- Enterprise Data Center

-   Três a cinco salas.
-   Clusters de virtualização.
-   Redundância de energia.
-   Equipe técnica.
-   Contratos corporativos.

### Nível 3 --- Colocation Facility

-   Dezenas de racks.
-   Alta disponibilidade.
-   Múltiplos provedores de internet.
-   Clientes de grande porte.
-   Operação 24/7.

### Nível 4 --- Hyperscale Data Center

-   Centenas de racks.
-   Múltiplos prédios.
-   Cloud Computing.
-   Automação avançada.
-   Expansão internacional.

## 11. Pesquisa e desenvolvimento

Uma árvore tecnológica permitirá desbloquear equipamentos, sistemas e
melhorias.

### Trilhas sugeridas

**Infraestrutura básica** - Racks. - Servidores. - Switches. -
Armazenamento básico.

**Virtualização avançada** - Hypervisors. - Clusters. - Alta
disponibilidade. - Migração de VMs.

**Cloud Computing** - VPS. - Infraestrutura como serviço. - Automação. -
Provisionamento de recursos.

**Hyperscale Infrastructure** - Orquestração. - Automação avançada. -
Múltiplas regiões. - Infraestrutura de grande escala.

Outras pesquisas podem melhorar eficiência energética, segurança,
refrigeração e confiabilidade.

## 12. Economia e balanceamento

O jogador precisa equilibrar receita, custos operacionais, investimentos
e riscos.

### Fontes de receita

-   Contratos de hospedagem.
-   Servidores dedicados.
-   Backup e armazenamento.
-   VPS e cloud.
-   Colocation.
-   Serviços adicionais.

### Despesas

-   Energia elétrica.
-   Internet e trânsito IP.
-   Salários.
-   Manutenção.
-   Aquisição e substituição de equipamentos.
-   Aluguel e expansão.
-   Licenças e seguros.

### Eventos econômicos

-   Aumento no preço da energia.
-   Clientes inadimplentes.
-   Concorrentes com preços menores.
-   Equipamentos obsoletos.
-   Despesas inesperadas.
-   Multas por descumprimento de SLA.

### Exemplo de balanço mensal fictício

  Item                                 Valor
  ------------------------- ----------------
  Contratos de hospedagem         R\$ 35.000
  Servidores dedicados            R\$ 10.000
  Backup e armazenamento           R\$ 3.500
  **Receita total**           **R\$ 48.500**
  Energia elétrica                R\$ 12.000
  Internet                         R\$ 4.000
  Funcionários                     R\$ 9.000
  Manutenção                       R\$ 3.000
  Outros custos                    R\$ 2.500
  **Despesas totais**         **R\$ 30.500**
  **Lucro mensal**            **R\$ 18.000**

Os números são ilustrativos e deverão ser ajustados durante o
balanceamento.

## 13. Modos de jogo

### Campanha

O jogador começa do zero e precisa cumprir objetivos, como conquistar o
primeiro contrato empresarial, atingir 99,9% de disponibilidade e
expandir a capacidade.

### Sandbox

Dinheiro ilimitado, equipamentos desbloqueados e liberdade para
construir.

### Desafios

Cenários com condições específicas:

-   Datacenter com orçamento reduzido.
-   Recuperação após falha elétrica.
-   Infraestrutura sob ataque.
-   Migração de infraestrutura antiga.
-   Operação com disponibilidade extremamente elevada.

## 14. Interface e experiência do usuário

A interface deve lembrar um software profissional de gerenciamento de
infraestrutura, com tema escuro e informações organizadas.

### Layout principal

-   Menu lateral com as áreas do jogo.
-   Barra superior com dinheiro, reputação e data.
-   Painel central com a planta do datacenter.
-   Painel inferior com alertas e eventos.
-   Painel direito com detalhes do equipamento selecionado.

### Telas principais

1.  Dashboard.
2.  Construção.
3.  Servidores.
4.  Virtualização.
5.  Rede.
6.  Energia e refrigeração.
7.  Clientes e contratos.
8.  Funcionários.
9.  Financeiro.
10. Incidentes.
11. Pesquisa e desenvolvimento.
12. Estatísticas.

### Indicadores do dashboard

-   Saldo financeiro.
-   Receita mensal.
-   Despesas mensais.
-   Lucro.
-   Número de racks.
-   Número de servidores.
-   Consumo elétrico.
-   Temperatura média.
-   Disponibilidade.
-   Alertas ativos.

Todos os indicadores devem ser derivados do estado real da simulação.

## 15. Diagnóstico técnico interativo

Um diferencial importante será permitir que o jogador investigue
problemas por meio de um terminal simulado.

Exemplos de comandos:

``` bash
ping 192.168.10.10
ipconfig
tracert 8.8.8.8
nslookup empresa.local
```

Comandos Linux:

``` bash
ip addr
ping 192.168.10.1
df -h
free -h
systemctl status nginx
```

Os comandos devem ser interpretados por um simulador interno. Eles não
devem ser executados no sistema operacional real do jogador.

O resultado dos comandos deve refletir o estado da infraestrutura
simulada. Assim, o jogador poderá diagnosticar conectividade, uso de
disco, memória e estado de serviços.

## 16. Arquitetura técnica sugerida

### Stack

  Tecnologia     Utilização
  -------------- ----------------------------------------
  React 19       Interface, telas e painéis
  Vite           Servidor de desenvolvimento e build
  CSS3           Tema escuro e layout
  JavaScript     Mecânicas e simulação (sem DOM/React)
  Canvas 2D      Planta baixa e mapa de calor
  SVG            Gráficos e indicadores
  LocalStorage   Salvamento local

### Estrutura de arquivos

``` text
data-center-tycoon/
│
├── index.html                 # entrada do Vite
├── package.json
├── vite.config.js
│
├── src/
│   ├── main.jsx               # inicializa a simulação e monta o React
│   ├── App.jsx                # layout, estado da UI, atalhos, save/load
│   ├── styles.css
│   │
│   ├── game/                  # simulação: JavaScript puro, sem DOM
│   │   ├── index.js           # ordem de carregamento dos módulos
│   │   ├── data/              # config.js, equipment.js, clients.js
│   │   ├── core/              # utils, state, log, engine (loop de tempo)
│   │   ├── sim/               # infrastructure, power, cooling, network,
│   │   │                      # services, economy, customers, incidents,
│   │   │                      # objectives, simulation (tick)
│   │   └── systems/           # save-system.js
│   │
│   ├── ui/                    # ponte React ↔ simulação e helpers
│   ├── components/            # TopBar, Sidebar, DetailsPanel, EventLog...
│   └── views/                 # Dashboard, FloorPlan, Shop, Contracts,
│                              # Incidents, Finance
│
└── tests/
    └── simulation.test.cjs    # testes da simulação (Node)
```

A estrutura poderá evoluir conforme o projeto. A lógica de simulação
deve permanecer separada da interface, e os dados dos equipamentos devem
ser configuráveis.

### Princípios técnicos

-   Não concentrar todas as funcionalidades em um único arquivo.
-   Separar lógica de negócio e interface.
-   Utilizar dados estruturados para equipamentos e contratos.
-   Criar um sistema de simulação baseado em ticks de tempo.
-   Calcular indicadores a partir do estado do jogo.
-   Validar instalações e compatibilidade.
-   Evitar botões decorativos ou funcionalidades falsas.
-   Salvar e carregar o estado do jogo.
-   Comentar as partes importantes do código.
-   Projetar módulos para permitir expansão futura.

## 17. MVP --- Primeira versão jogável

A primeira versão deve entregar um ciclo de jogo completo, ainda que
simplificado.

### Estado inicial

-   Saldo inicial: R\$ 100.000.
-   Uma sala vazia.
-   Nenhum rack ou servidor instalado.
-   Possibilidade de comprar equipamentos básicos.

### Funcionalidades do MVP

-   [x] Dashboard funcional.
-   [x] Planta baixa de uma sala.
-   [x] Construção e posicionamento de racks.
-   [x] Loja de equipamentos.
-   [x] Instalação de servidores nos racks.
-   [x] Cálculo de consumo elétrico.
-   [x] Simulação de temperatura.
-   [x] Compra de refrigeração.
-   [x] Conectividade básica entre equipamentos.
-   [x] Sistema financeiro básico.
-   [x] Relógio e passagem de tempo.
-   [x] Contratos simples com clientes.
-   [x] Incidentes básicos.
-   [x] Salvamento e carregamento do progresso.

### Regras essenciais do MVP

A infraestrutura precisa ser interdependente:

-   Instalar servidores aumenta consumo elétrico e geração de calor.
-   A refrigeração reduz a temperatura conforme sua capacidade.
-   Equipamentos de rede precisam estar conectados para permitir
    comunicação.
-   Clientes consomem recursos e geram receita.
-   Falhas em componentes afetam os serviços que dependem deles.
-   Despesas recorrentes são descontadas do caixa.
-   O jogador precisa manter saldo suficiente para evitar insolvência.

## 18. Roadmap de desenvolvimento

  Etapa   Entrega
  ------- -------------------------------------
  1       Interface principal e dashboard
  2       Planta baixa e construção
  3       Compra e instalação de equipamentos
  4       Energia e refrigeração
  5       Servidores e virtualização
  6       Redes e conectividade
  7       Clientes e contratos
  8       Economia e funcionários
  9       Incidentes e eventos
  10      Progressão, pesquisas e salvamento

Cada etapa deve ser testada antes de iniciar a seguinte. O MVP deve
permanecer jogável durante o desenvolvimento.

## 19. Prompt inicial para desenvolvimento com Claude

> Quero desenvolver um jogo de simulação e gerenciamento chamado Data
> Center Tycoon.
>
> O jogo será 2D e executado no navegador, com interface em React e a
> simulação em JavaScript puro, separada da interface.
>
> O jogador começa com uma sala vazia e R\$ 100.000. Seu objetivo é
> construir uma empresa de infraestrutura de TI, instalando racks,
> servidores, switches, storages, energia e refrigeração, e conquistando
> clientes.
>
> Desenvolva uma arquitetura modular, separando a interface da lógica de
> simulação. Utilize Canvas 2D para a planta baixa, dados estruturados
> para os equipamentos e LocalStorage para salvar o progresso.
>
> A primeira entrega deve conter:
>
> 1.  Dashboard funcional.
> 2.  Planta baixa de uma sala de datacenter.
> 3.  Sistema de posicionamento de racks.
> 4.  Loja de equipamentos.
> 5.  Instalação de servidores nos racks.
> 6.  Cálculo de consumo elétrico.
> 7.  Simulação de temperatura.
> 8.  Sistema financeiro básico.
> 9.  Relógio e passagem de tempo.
> 10. Salvamento e carregamento.
>
> Não implemente todas as funcionalidades em um único arquivo. Não crie
> botões decorativos nem indicadores fictícios desconectados da
> simulação. Valide espaço, compatibilidade e capacidade dos
> equipamentos.
>
> Antes de implementar, apresente a arquitetura técnica e o modelo de
> dados. Em seguida, desenvolva a primeira versão funcional e teste os
> principais fluxos.
>
> Priorize um jogo realmente funcional, com sistemas interligados, em
> vez de uma interface bonita sem mecânicas reais.

## 20. Direção de produto

O diferencial de Data Center Tycoon deve ser a combinação de três
experiências:

1.  **Simulador de construção:** projetar e expandir fisicamente o
    datacenter.
2.  **Simulador empresarial:** administrar clientes, contratos, custos e
    crescimento.
3.  **Simulador de infraestrutura de TI:** configurar e manter redes,
    servidores, virtualização, energia e refrigeração.

O jogador não será apenas o dono de um datacenter: também será
responsável pelas decisões técnicas que mantêm a operação funcionando.

A prioridade de desenvolvimento deve ser construir uma simulação
pequena, consistente e interligada. Depois, novas camadas de
complexidade podem ser adicionadas sem comprometer a base do jogo.
