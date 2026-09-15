# Relatório de implementação e revalidação do preflight v1.1

Data: 15/09/2026. Escopo exclusivo: baseline ocioso e preflight de CPU definidos pela Emenda Metodológica v1.1. A página, as variantes R/L/D/J, os assets, o servidor, o Lighthouse, o Chrome, o throttling, as hipóteses, as métricas, a randomização, o número de blocos, a estatística e os cronogramas não foram alterados.

## Estado experimental

Antes e depois desta revalidação, `data/pilot`, `data/main`, `data/raw/pilot` e `data/raw/main` continham zero registros experimentais. Nenhum warmup, bloco, auditoria de piloto ou oportunidade do cronograma foi iniciado. A coleta main continua bloqueada pelo manifesto de congelamento.

## Implementação

O sampler baseado nos deltas agregados de `os.cpus()` foi isolado de Lighthouse e das métricas de desfecho. O comando de baseline usa Node 22.19.0, não inicia servidor, Chrome ou Lighthouse, coleta 600 intervalos nominais de um segundo e preserva valores, timestamps, durações, estados operacionais, estatísticas e hashes em manifesto imutável.

O runner exige `baseline_id` válido e aplicável para smoke, warmup, piloto e main. Antes de cada navegação, observa janelas não sobrepostas de 20 amostras, usa comparações estritas contra os limiares congelados e limita a espera a 15 janelas. Todas as tentativas são registradas, inclusive timeout anterior à navegação. Bypass é rejeitado. O schema recebeu somente os campos operacionais aditivos definidos pela emenda.

## Baseline real

Baseline: `cpu-v1.1-2026-09-15T05-16-08-358Z-7b2dafba`.

| Verificação | Resultado |
|---|---:|
| Status | válido |
| Amostras | 600 |
| Janelas | 30 × 20 |
| Duração mínima/máxima | 1000 / 1017 ms |
| B | 13,083512604019866% |
| P95 nearest-rank | 19,19862340216323% |
| B início | 13,4280887436675% |
| B fim | 11,7828393335444% |
| Diferença entre metades | 1,64524941012302 p.p. |
| T média | 18,083512604019866% |
| T pico | 29,19862340216323% |

Energia, plano “Alto desempenho”, ciclo de boot e processos observados permaneceram compatíveis. Os hashes das 600 amostras e do sampler foram recalculados com sucesso. Nenhuma amostra foi removida.

## Testes e QA

A suíte completa executou 19 testes e aprovou todos. Os 11 testes específicos da v1.1 cobrem contagem e particionamento, mediana, nearest-rank, tetos, desigualdades estritas, baseline instável/incompleto, duração inválida, passagem inicial e posterior, timeout após exatamente 15 janelas, ausência de 16ª janela e de navegação anterior, invalidações objetivas, serialização imutável, hashes, preservação de baseline inválido, proibição de bypass e isolamento em relação ao Lighthouse.

Os validadores confirmaram os hashes da especificação v1.0, da emenda v1.1 e de 27 entradas científicas protegidas, além da toolchain e das imagens. O QA funcional passou para R/L/D/J e o QA geométrico reproduziu as geometrias esperadas de R e D.

## Smoke v1.1

A sessão `smoke-2026-09-15T05-17-17-305Z` executou R–L–D–J sobre o commit `bbfc9d23bf60a3554c58c90bffcc93e98bcc594a`, sem bypass. Todas as quatro execuções foram válidas e passaram na primeira janela:

| Variante | Média CPU | Pico CPU | Intervalo anterior |
|---|---:|---:|---:|
| R | 10,324699508448353% | 14,953734302709854% | primeira auditoria |
| L | 14,642755401995924% | 18,710047533191275% | 30,923 s |
| D | 8,475423535663877% | 15,13780004849269% | 30,872 s |
| J | 12,382459181279117% | 17,693132162585535% | 30,865 s |

O validador confirmou baseline e limiares nos registros, comparações estritas, schema, perfil novo, artefatos, configuração resolvida, recursos exclusivamente locais, sidecars vivos, inicialização única do JavaScript e hashes. As métricas Lighthouse foram verificadas somente quanto à presença e validade operacional; não foram interpretadas cientificamente.

## Resultado

Os requisitos de implementação e revalidação da Emenda v1.1 foram atendidos. O artefato fica tecnicamente pronto para o piloto v1.1, que não foi iniciado por esta tarefa. Qualquer piloto futuro deverá reutilizar este baseline apenas enquanto ele continuar aplicável segundo ciclo de boot, suspensão, energia, plano, versões e validade de 24 horas; caso contrário, deverá obter novo baseline pelo gatilho objetivo correspondente.

**STATUS: READY_FOR_PILOT_V1_1**
