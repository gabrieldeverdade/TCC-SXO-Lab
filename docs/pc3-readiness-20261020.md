# Auditoria de preparação do PC3 — 20/10/2026

**STATUS: BLOCKED**. Prazo informado: 21/10/2026, 23h59, America/Sao_Paulo.

## 1. Repositório e dados

Pasta utilizada: `C:\Users\gabri\.codex\.chatgpt-projects\g-p-6a863f7adff88191b0afd9f846e04372\sxo-lab`. Branch `main`; HEAD inicial `e4029ff5335274a0d9bda1c752fe833edbe77b76`. A árvore estava limpa. Consulta somente leitura ao GitHub confirmou o mesmo commit em `origin/main` e no HEAD remoto de `gabrieldeverdade/TCC-SXO-Lab`. Nenhum pull, reset, descarte ou push foi executado.

`data/main` contém somente `.gitkeep`; não há `data/raw/main` nem logs operacionais main. Piloto e warmups foram preservados. Os arquivos novos desta tarefa são relatórios e utilitários de preparação; a única alteração em arquivo existente é o validador estrutural, que ainda exigia piloto vazio. As alterações preparatórias ficaram disponíveis para revisão, sem commit automático.

## 2. Verificações e evidências

| Verificação | Resultado | Evidência |
|---|---|---|
| Piloto | 12 tentativas, 12 blocos completos, 48 auditorias válidas, duas sessões; oito warmups | `data/pilot/runs.jsonl`, `blocks.csv`, `data/warmup/runs.jsonl` |
| Artefatos brutos | 48 pastas, 864 arquivos; 816 arquivos referenciados nos manifestos conferidos por tamanho e SHA-256, 339.075.249 bytes | `results/pc3-20261020/pilot-audit.json` |
| Métricas | numericValue e Score das 48 auditorias coincidem com os LHR; nenhuma inferência confirmatória aplicada ao piloto | mesmo relatório |
| Configuração efetiva | devtools, mobile, viewport/DPR, CPU/rede e esperas conferidos nos 48 LHR | mesmo relatório |
| Identidade do LCP | hero final em R 12/12, L 12/12, J 12/12 e D 12/12, confirmado por `nodeName` do trace e seletor/snippet de `lcp-breakdown-insight` | evidência derivada por execução em `pilot-audit.json` |
| CLS / pares D–R | todos os 12 pares mantidos; 12 eventos LayoutShift nos traces, nenhum com score positivo; CLS oficial zero preservado | mesmos traces e relatório; ausência de efeito não reprova o piloto |
| Perfil / sidecar | 48 sidecars aprovados, inicialização única, sem rolagem; perfis removidos e processo raiz encerrado | sidecars e orphan-checks; encerramento de árvore foi usado nas 48 execuções |
| Precisão | reprodução exata de N=30, seed 2026091303, 10.000 reamostragens comuns | `results/pc3-20261020/pilot-precision-reproduced.json` |
| Cronograma | 125 tentativas main já materializadas, seed 2026091302; primeiras 30 disponíveis; nenhum arquivo foi regenerado | `experiment/randomization/main.json`; testes PCG64 comparam em memória |
| Estímulos | HTML R/L/D/J, imagens, CSS, JS, servidor, configuração de medição, seeds e bibliotecas estatísticas sem diferença desde a implementação usada como referência | 27 hashes protegidos e `git diff 2ca6d7d HEAD` |
| Toolchain | Node 22.19.0, Chrome 153.0.8010.36, Python 3.13.7: hashes binários iguais; Lighthouse 13.4.1, NumPy 2.3.3, SciPy 1.16.2 | `environment-audit.json` |
| Testes | suíte Node 25/25; suíte Python inclui 17 testes; quatro testes da nova entrada confirmatória também executados diretamente | logs `tests-2026-10-20T21-57-24-709Z.*` |
| Validação estrutural | todos os checks aprovados, incluindo documentos v1.0/v1.1 e separação de fases | `structural-validation.json` |

O primeiro teste isolado sofreu restrições de abertura do Chrome e de localhost (23/25); a repetição fora dessa restrição passou 25/25, sem elevação administrativa. O build determinístico foi testado numa cópia em `tmp/`, preservando os arquivos experimentais originais.

Dispersões reproduzidas para H1/H2/H3: SD observado 103,42212860262049 / 0 / 38,59675020106396; P90 e SD de planejamento 113,07544349165534 / 0 / 44,301299921474495. Os três N requeridos são 30. O contraste CLS degenerado continua no plano e não autoriza reduzir N.

## 3. Freeze — verificação individual

O arquivo `experiment/manifests/freeze.json` não foi alterado.

| Campo | Valor atual | Situação comprovada / ação necessária |
|---|---|---|
| `pilotApproved` | false | Critérios mensuráveis do piloto conferidos nesta auditoria; a aprovação formal não deve ser inventada. Registrar aprovação após revisão das ressalvas e autorização do pesquisador. |
| `sampleSizeFinalized` | false | Cálculo canônico e reprodução sustentam true e N=30; atualização depende de autorização. |
| `sampleSizeBlocks` | ausente | Deve ser 30; o runner usa exatamente esse nome. Apenas mudar os booleanos não libera uma execução correta. |
| `complete` | false | Deve permanecer false enquanto ambiente e operação tiverem pendências. |
| `implementationCommit` | null | `2ca6d7d29a72a862576d8e47548630f4d42fbf89` é a referência de implementação cujo código coincide com o atual. Porém, 48/48 registros do piloto e o baseline têm commit vazio. Documentar a lacuna e estabelecer o commit real da preparação final; não preencher o piloto retroativamente. |
| `assetManifestSha256` | null | Comprovado: `26052348c9c8683c19a8b0e57d8d9fd6df6ac38a957fb03ac872c400afdbd1a7`. |
| `configSha256` | null | Comprovado: `9c369a8567d2e01547dbcdd8e130ae464ac6745c8e63cf23b9dd90896119ea15`. |
| `environmentId` | null | Piloto e manifesto antigo: `0596c2773db8c134`. Não é identificação atual válida sem atualizar o registro de ambiente: Windows mudou de 26200 para 26300. |

Todos os requisitos ainda não estão comprovados para a main; por isso não há proposta de `complete=true` nem pedido para aprovar um freeze que liberaria prematuramente a coleta. Depois das correções, será apresentada a proposta integral com hashes, commit, ambiente real, N e data para autorização prévia.

## 4. Bloqueios e correções mínimas

1. **Ambiente diferente:** piloto e `toolchain.json` registram `Microsoft Windows NT 10.0.26200.0`; o sistema atual informa `Microsoft Windows NT 10.0.26300.0`. Os executáveis fixados permanecem idênticos. É necessário registrar a atualização de Windows e o ambiente real, verificar configuração de energia e aprovar a transição; só então derivar o environmentId da fonte canônica atualizada. A emenda exige novo baseline após atualização do SO. Nenhum manifesto de ambiente foi alterado nesta tarefa.
2. **Timeout não encerra a sessão:** `runCollection()` captura `PREFLIGHT_CPU_TIMEOUT`, grava not_run e pode prosseguir na mesma sessão. Antes da primeira navegação do bloco, pode também consumir uma tentativa que a emenda proíbe consumir. Corrigir o fluxo para encerrar a sessão, preservar o estado e contabilizar somente oportunidades iniciadas; não alterar a sequência sorteada.
3. **Retomada não persistente:** os contadores recomeçam em zero, o loop volta à primeira tentativa e os IDs de warmup são reutilizados após reiniciar o processo. Arquivos existentes fazem a nova execução falhar por colisão, mas não oferecem recuperação segura. Implementar/revalidar checkpoint ou retomada explícita com base nos registros já persistidos. Não reiniciar o comando main após interrupção na versão atual.
4. **300 segundos:** o módulo limita 15 janelas, mas não usa `maximumPreflightSeconds` para impor o prazo real; amostragem e inspeção entre janelas acrescentam tempo. Corrigir e testar o relógio operacional sem mudar tamanho, limiares ou regras de CPU. Nos logs do piloto, a janela de maior número de tentativas foi de 14 e ocupou 290,766 s, sem timeout de piloto registrado.
5. **Identificação futura:** o runner não verifica o sucesso de `git rev-parse` antes de registrar commit e não compara os valores do freeze aos arquivos atuais. Exigir identificação válida e integridade antes de navegar. A lacuna histórica permanece preservada e explicitamente relatada.

Esses são desvios de implementação/operacionalização de regras já existentes, não propostas de mudar o método. A atualização de ambiente e as correções do runner precisam de autorização antes de mudar configurações relevantes e de serem versionadas/revalidadas antes do freeze.

## 5. Análise e comandos

As funções estatísticas canônicas permanecem intactas. A nova entrada `analysis/confirmatory.py` usa somente main, N congelado, diferenças R−V, os três sign-flips de 99.999 sorteios com seeds fixadas, Holm e bootstrap comum de 20.000 blocos. Recusa piloto, duplicação e amostra incompleta. Gera tabelas JSON primárias/secundárias, dados por bloco, autocorrelação quando definida e traces de exemplo do primeiro bloco por sessão. Gráficos e redação serão produzidos depois da coleta, sem decisões sobre parada por significância.

Os comandos exatos, condicionados à futura liberação, estão em `docs/pc3-execution-powershell.md`. O roteiro impede início enquanto o freeze continuar incompleto e obtém o baseline_id da saída da execução real, sem escolher retrospectivamente um baseline favorável.

## 6. Duração e próxima ação

Sem falhas: três sessões de até dez tentativas de bloco, quatro warmups por sessão; 120 auditorias principais + 12 warmups = 132 auditorias. Duas pausas de dez minutos. Média observada de auditoria no piloto: 23,855 s; intervalo mínimo aproximadamente 30 s. Com cinco minutos iniciais de repouso e dez de baseline, a ordem de grandeza é **2h35** em condições favoráveis; reservar **3–4 horas**, mais margem para revisão/exportação. Não é garantia: preflights repetidos, falhas, sessões antecipadamente interrompidas, atualização do Windows e teto de 125 tentativas podem prolongar a operação ou obrigar interrupção.

**Próxima ação:** revisar os cinco bloqueios e autorizar somente as correções operacionais e o registro do ambiente atual. Depois da revalidação, aprovar explicitamente a proposta completa de freeze. A coleta ficará para o usuário no PowerShell externo, com Codex fechado e os concorrentes encerrados. Nenhum baseline oficial nem coleta Lighthouse foi executado por esta tarefa.
