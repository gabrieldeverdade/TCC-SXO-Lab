# Diagnóstico da checagem de processos do baseline v1.1

Data: 15/09/2026. Manifesto examinado: `cpu-v1.1-2026-09-15T13-07-05-064Z-b8d50c99`.

## Causa raiz

O baseline foi interrompido antes da amostragem porque o snapshot inicial continha `SpotifyLauncher` com contagem 1. Esse nome já integrava a lista explícita `forbiddenConcurrentProcesses`. O precheck acrescentou `BASELINE_CONCURRENT_PROCESS`, não coletou amostras e, por consequência, a sumarização também acrescentou `BASELINE_SAMPLE_COUNT`.

O campo `processListCompatible` foi calculado como falso sempre que qualquer motivo de invalidade continha a palavra `PROCESS`. Assim, ele não distinguia a presença de uma aplicação concorrente proibida de uma mudança entre listas. Essa agregação tornou o diagnóstico ambíguo.

## Comparação dos snapshots preservados

Não houve processo ou contagem divergente entre os snapshots inicial e final: a diferença completa é vazia. Em particular, `RuntimeBroker`, `SearchFilterHost`, `SearchProtocolHost`, `WmiPrvSE`, `backgroundTaskHost`, `msedgewebview2`, `TiWorker` e os demais processos registrados conservaram suas contagens durante o precheck curto.

| Evidência | Início | Fim | Resultado |
|---|---:|---:|---|
| `SpotifyLauncher` | 1 | 1 | presença proibida |
| diferenças de processo/contagem | 0 | 0 | nenhuma |
| amostras de CPU | 0 | 0 | coleta não iniciada |
| janelas | 0 | 0 | nenhuma |

A implementação anterior não comparava a lista completa de processos do Windows. Ela recusava a presença de qualquer item da lista proibida e comparava contagem somente de `OneDrive.Sync.Service`. O problema observado foi a falta de detalhamento do motivo, acompanhada de uma política relevante estreita e dividida em dois campos pouco explícitos.

## Correção operacional

A política agora possui três classes explícitas:

- presença proibida para navegadores, IDEs, ChatGPT/Codex, jogos e launchers, Spotify, clientes de sincronização de usuário, aplicações Adobe interativas, ferramentas de desenvolvimento e benchmarks externos;
- contagem estável para serviços de sincronização, Adobe em segundo plano, VMware, WSL e Docker, cuja mera presença não demonstra carga, mas cuja mudança altera o ambiente observado;
- processos transitórios do Windows, que permanecem no snapshot completo para auditoria, mas não invalidam por aparecerem ou desaparecerem.

Uma única instância `node` é subtraída por snapshot quando o próprio coletor identifica seu executável como Node. Instâncias Node adicionais continuam classificadas como processo externo relevante. O manifesto passa a registrar separadamente presença proibida, diferenças de contagem relevante, diferenças transitórias ignoradas, diferença completa e a tolerância aplicada ao próprio runner.

Essa correção não altera a Emenda v1.1. Ela implementa diretamente a exigência já existente de estabilidade dos “processos concorrentes” e evita interpretar identidade absoluta de todos os processos efêmeros do sistema como requisito normativo. Fórmula de CPU, 600 amostras, B, P95, limiares, estímulos, Lighthouse, randomização e análise permanecem inalterados.

## Consequência operacional

O manifesto inválido permanece preservado. `SpotifyLauncher` deve ser encerrado antes da próxima tentativa. Como o sampler e sua política operacional foram versionados novamente, a próxima execução deve produzir um novo baseline; nenhum dado de piloto ou main foi produzido ou consumido.

## Verificação

A suíte completa passou com 25 testes, incluindo os seis cenários de processo solicitados. Os validadores confirmaram os hashes da Especificação v1.0, da Emenda v1.1 e dos 27 arquivos científicos protegidos. `data/pilot`, `data/main`, `data/raw/pilot` e `data/raw/main` permaneceram vazios.

Depois de aguardar cinco minutos e fechar os processos relevantes, repetir o baseline diretamente com o Node fixado:

    .\.tools\node\node.exe experiment\runner\run-cpu-baseline.mjs
