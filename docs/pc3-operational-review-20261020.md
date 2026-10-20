# Preparação operacional do PC3 — revisão para congelamento

**STATUS: READY_FOR_FREEZE_REVIEW**

Data: 20/10/2026, America/Sao_Paulo. Este relatório atualiza o estado de prontidão descrito na auditoria anterior. O freeze efetivo permanece intacto, com `complete=false`; a main não foi liberada nem iniciada. Nenhum baseline oficial ou nova auditoria Lighthouse foi executado nesta preparação.

## Correções implementadas

1. **Ambiente:** criado `experiment/manifests/environment-current.json`, sem substituir `toolchain.json` histórico. Windows atual: `Microsoft Windows NT 10.0.26300.0` / Windows 11 Home Single Language; piloto: build 26200. Novo environmentId, calculado do conteúdo real: **0d2de5009b719e1f**. CPU i7-10750H, 12 processadores lógicos, 15,870895385742188 GiB de RAM; tomada conectada e plano “Alto desempenho” `8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c`. Executáveis mantêm os hashes fixados.
2. **Timeout:** encerra a sessão; antes da primeira navegação não consome tentativa do cronograma. Em bloco iniciado, preserva os resultados, marca as demais posições `not_run` e usa a próxima tentativa já sorteada após retomada. Não recalibra o baseline.
3. **Persistência:** journal imutável com sequência e encadeamento SHA-256, gravações sincronizadas, identificação da coleção e lock de processo. Retomada explícita `--resume=true`, tabelas publicadas sem duplicação, novos IDs por sessão, contagem persistente de tentativas, falhas e warmups. Não reinicia a randomização. Corrupção/truncamento exige revisão e conserva os arquivos. Uma publicação interrompida entre linhas completas pode ser concluída idempotentemente; não se tenta inventar o conteúdo de uma linha parcialmente gravada.
4. **300 segundos:** o prazo usa relógio monotônico a partir do início da primeira janela. Janelas completas terminadas dentro do prazo podem liberar; uma janela parcial ou que ultrapasse o prazo falha. As 15 janelas continuam sendo o máximo, nunca uma obrigação de concluir todas após esgotar o tempo. Não há amostra abreviada ou mudança da fórmula, frequência nominal, 600 amostras, B, P95 ou limiares. A redação da emenda “até 15 janelas ou 300 s” admite esse limite concorrente. Como Windows/Node não são sistemas de tempo real, o registro/retorno pode ocorrer alguns milissegundos depois do prazo por agendamento; nenhuma decisão tardia aprova navegação.
5. **Rastreabilidade:** commit precisa ser real e obtido com sucesso. Antes de auditorias, são verificados contexto de ambiente, executáveis, dependências, arquivos congelados, configuração, relatório de N e correspondência com o commit de implementação. O freeze aprovado precisa estar versionado. Os 48 campos `app_commit` vazios do piloto e seu baseline histórico foram preservados; a recuperação nunca atribui a uma auditoria antiga o commit ou baseline da retomada.

A atualização do Windows é um gatilho objetivo de novo baseline previsto na seção 3.5 da Emenda v1.1. Não foram alterados os fatores nem o plano de análise. Não foi identificada necessidade de emenda metodológica adicional para essas correções de conformidade. A aceitação final do ambiente é parte da revisão do freeze. A mudança de SO pode afetar dispersão absoluta: N permanece 30 e não há promessa de reproduzir a precisão observada no piloto. A compatibilidade funcional foi verificada por QA; desempenho do novo ambiente não foi presumido nem medido nesta tarefa.

## Testes e integridade

- Suíte completa: **42/42 testes aprovados**, incluindo QA funcional/geométrico; log `results/pc3-20261020/tests-2026-10-20T22-27-18-206Z.txt`.
- Proteção final de freeze versionado: teste integrado reexecutado após seu acréscimo e aprovado, usando repositório e binários sintéticos identificados.
- Simulações: timeout antes/durante bloco, Ctrl+C, crash após despacho, publicação interrompida, não duplicação, contexto histórico, limites de sessões/warmups/tentativas, pausas acumuladas, lock, adulteração e truncamento, deadline e janela parcial.
- Todos os 27 inputs científicos anteriores continuam iguais. O novo manifesto de integridade inclui **66 arquivos**, com hash `06948cb19151e3d332101c6f986652f7fb263ffd23a274aa1e05d267274e6605`.
- Reauditoria do piloto: 12 blocos, 48 válidas, 816 hashes de artefatos conferidos, hero-LCP 12/12 em todas as variantes. Evidência: `results/pc3-20261020/pilot-audit-after-corrections.json`.
- N=30 reproduzido com a regra canônica; nada do piloto foi usado como inferência confirmatória.
- `data/main`, `data/raw/main` e `data/operational/main`: nenhuma execução ou registro criado.

Os testes que precisavam de Chrome, localhost, Git temporário ou renomeação atômica foram executados fora da restrição do terminal, sem privilégios administrativos. O teste de build usou cópia isolada em `tmp/`; os arquivos originais não foram regenerados.

## Processos

**Aplicativos encerrados: nenhum.** A preparação não exigia encerrá-los. Foram preservados possíveis formulários/rascunhos no navegador e Discord, a sessão ChatGPT/Codex, bancos, serviços de virtualização, antivírus, drivers e serviços do Windows. Nenhum encerramento forçado, desinstalação ou alteração de inicialização foi feito.

Snapshot real registrado em `results/pc3-20261020/process-preparation.json`: Brave 23, Discord 6, ChatGPT 14, Codex 2, Node 9, SpotifyLauncher 1, RiotClientServices 1, AdobeIPCBroker 1, CCXProcess 1, PostgreSQL 8 e serviços VMware/WSL. Contagens são apenas do instante de inspeção; não demonstram carga de CPU nem ausência de trabalho importante.

Antes do baseline e main, o usuário deve fechar ChatGPT/Codex completamente, Brave, Discord, Spotify/launcher, Riot e demais programas de usuário desnecessários. Processos Node associados aos aplicativos devem encerrar com eles; não matar todos os Node indiscriminadamente. Confirmar que PostgreSQL/VMware/WSL não estão sob carga concorrente; qualquer encerramento de banco/VM exige confirmação de que não há trabalho importante e parada própria do aplicativo. Serviços essenciais e de segurança permanecem ativos.

## Proposta exata de freeze — não aplicada

Arquivo revisável: **`experiment/manifests/freeze.proposed.json`**. Foi validado somente em leitura e retornou `PROPOSAL_VERIFIED_NOT_AUTHORIZED`. O verificador sem a opção de proposta continua retornando `BLOCKED: complete não aprovado`.

| Campo proposto | Valor |
|---|---|
| pilotApproved | true, sujeito à aprovação explícita desta proposta |
| sampleSizeFinalized | true |
| sampleSizeBlocks | 30 |
| complete | true **somente após aprovação e aplicação no freeze efetivo** |
| implementationCommit | 5cd8a5a461167173bef365730fa9b8088954c603 |
| assetManifestSha256 | 26052348c9c8683c19a8b0e57d8d9fd6df6ac38a957fb03ac872c400afdbd1a7 |
| configSha256 | 9c369a8567d2e01547dbcdd8e130ae464ac6745c8e63cf23b9dd90896119ea15 |
| environmentId | 0d2de5009b719e1f |

A proposta também fixa o manifesto de ambiente, o hash dos 66 inputs e os caminhos/hashes dos relatórios de precisão e auditoria. Todos apontam para arquivos existentes. Não há identificador, aprovação ou resultado retroativo inventado.

## Execução pelo usuário após aprovação

O roteiro completo está em **`docs/pc3-execution-powershell.md`**. Ele contém comandos exatos para gerar baseline, capturar seu ID real, iniciar main, acompanhar por leitura leve de arquivos, interromper, retomar e validar. O verificador de prontidão e o próprio runner continuam bloqueados enquanto o freeze efetivo não for aprovado e versionado.

- Início: `tools/verify-main-readiness.mjs`, baseline real, validação de seu manifesto e `run-phase.mjs --phase=main --baseline-id=<ID real>`.
- Parada controlada: Ctrl+C uma vez no coletor ou criação de `data/operational/main/stop.request`; aguardar preservação e saída.
- Retomada: `run-phase.mjs --phase=main --resume=true --baseline-id=<ID aplicável>`. Timeout não autoriza recalibração; novo baseline só por gatilho objetivo. Novas sessões têm pausa e warmups próprios, todos contabilizados.
- Após queda abrupta, verificar remanescentes do experimento antes da medição. Journal parcial, arquivo truncado ou regra de falhas ativada exige revisão, não bypass.

Sem falhas: três sessões, 120 auditorias principais e 12 warmups. Estimativa favorável ~2h35; reservar **3–4 horas** e margem adicional para falhas/preflight. Não há redução de N nem parada por significância. A validação final deve confirmar 30 blocos completos e preservar todas as tentativas.

## Versionamento e próxima ação

As correções e os arquivos preparatórios anteriores foram preservados no commit de implementação `5cd8a5a`. Esta proposta e o relatório de revisão são registrados em commit posterior, sem reescrever histórico ou executar push automático. A lista exata de arquivos está disponível em `git show --stat 5cd8a5a` e no commit documental posterior.

**Próxima ação: o pesquisador revisar e autorizar explicitamente a aplicação do freeze proposto.** Até lá, o freeze efetivo permanece inalterado e a main bloqueada. Após a autorização, o freeze será aplicado/versionado; o pesquisador fechará os concorrentes e executará as medições diretamente no PowerShell externo.
