# Relatório operacional do piloto — bloqueio no preflight

Data: 15/09/2026. O piloto metodológico não foi iniciado. A coleta main também não foi iniciada.

## Pré-condições

| Item | Resultado | Evidência |
|---|---|---|
| Estado pronto para piloto | Aprovado | commit `5d129b76b53f2b96a16f90c7e628451ed9638bfa`, mensagem `implementation-ready-for-pilot` |
| Especificação v1.0 | Aprovado | SHA-256 `64518e3a5827fdefbbb0fd1f27f6ce6b1ebbbbdf937573fd153b649abd575518` |
| Assets e variantes | Aprovado | validador estrutural; hashes em `experiment/manifests/image-assets.json` e `validation.json` |
| Toolchain | Aprovado | Node 22.19.0, Lighthouse 13.4.1, Chrome 153.0.8010.36, Python 3.13.7, NumPy 2.3.3 e SciPy 1.16.2 |
| Testes | Aprovado | 8 grupos aprovados, 0 falhos |
| QA funcional e geométrico | Aprovado | quatro variantes funcionais; R 380×285 px; D 380×0 px pendente e 380×285 px carregado |
| Dados científicos anteriores | Aprovado | `data/pilot`, `data/main` e `data/warmup` contêm somente `.gitkeep`; nenhum diretório raw de pilot/main |
| Cronograma | Aprovado | NumPy PCG64, seed `2026091301`, 24 tentativas persistidas, SHA-256 `46d8e24815d260c7318aa93f3c90254367e9a9eb54af3bfc34fbd04a5b599349` |
| Energia | Aprovado | tomada conectada, bateria 100%, plano Alto desempenho (`8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c`) |
| Preflight de CPU | **Bloqueado** | `PREFLIGHT_CPU_TIMEOUT` após cinco minutos, sem bypass |

Brave, o processo de usuário do OneDrive, Riot Client e Spotify Launcher foram encerrados antes da tentativa. O serviço protegido `OneDrive.Sync.Service` permaneceu em segundo plano. A amostra anterior ao fechamento teve média de CPU 16,82% e máximo de 22,07%; depois do fechamento, média de 15,51% e máximo de 23,89%. O runner aguardou novas janelas por cinco minutos e encerrou antes do primeiro warmup porque a média não estabilizou abaixo de 10%.

## Contagem operacional

| Medida | Quantidade |
|---|---:|
| Sessões iniciadas | 0 |
| Warmups iniciados | 0 |
| Blocos tentados | 0 |
| Blocos completos | 0 |
| Blocos inválidos/interrompidos | 0 |
| Auditorias válidas de piloto | 0 |
| Oportunidades do cronograma consumidas | 0 |

Não existem métricas, frequências de hero como LCP, revisão R/D, estatísticas descritivas, gráficos ou cálculo de precisão a apresentar. Produzi-los sem os 12 blocos completos violaria a especificação. `N_H1`, `N_H2`, `N_H3` e `N_FINAL` permanecem não calculados. O manifesto candidato a congelamento não foi criado e a fase main continua bloqueada.

## Retomada

Retomar em outra sessão, com atividade de fundo menor. Confirmar novamente energia e plano, fechar processos concorrentes, executar as pré-condições e usar o mesmo cronograma materializado. Não realizar novo sorteio, não usar bypass e não modificar ativos, variantes ou throttling.

STATUS: PILOT_BLOCKED
