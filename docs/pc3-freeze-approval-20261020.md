# Aprovação do congelamento — PC3, 20/10/2026

O pesquisador autorizou explicitamente nesta data a aprovação operacional do piloto de 12 blocos/48 auditorias válidas, a fixação prospectiva de N=30 blocos completos e a aplicação de `freeze.proposed.json`, condicionada às verificações de integridade. Também aceitou o Windows atual como condição documentada da main, sem presumir equivalência de desempenho com o piloto. Baseline oficial e main serão executados pelo pesquisador, com Codex/ChatGPT fechados.

## Evidências verificadas antes de versionar

- Piloto novamente auditado: 12 blocos completos, 48 auditorias válidas, 816 arquivos de artefatos conferidos, zero problemas. A identidade derivada do LCP combina trace bruto e insight do Lighthouse: hero em 12/12 execuções de cada variante. Os 48 `app_commit` históricos vazios continuam documentados e intactos; não houve preenchimento retroativo.
- Os 66 arquivos do manifesto de integridade e os 27 inputs científicos originais têm os hashes esperados. Nenhum estímulo, configuração, cronograma, dado histórico ou arquivo normativo foi alterado.
- Resultado existente do planejamento conferido por hash e conteúdo, sem novo cálculo: `required_n = [30,30,30]`, `final_n = 30`; a degenerescência do contraste CLS permanece registrada. O cronograma preservado contém 125 oportunidades pré-randomizadas para alcançar o alvo de 30 blocos, incluindo a reserva normativa para falhas.
- Commit de implementação `5cd8a5a461167173bef365730fa9b8088954c603` é ancestral do HEAD; os inputs protegidos correspondem ao código desse commit. Node 22.19.0, Chrome for Testing 153.0.8010.36, Lighthouse 13.4.1, Python 3.13.7, NumPy 2.3.3 e SciPy 1.16.2 foram preservados. O verificador conferiu executáveis, dependências, hashes e identidade real do ambiente.
- `environmentId = 0d2de5009b719e1f` corresponde ao manifesto real do Windows 26300. A seção F da v1.0 prevê o Windows x64 da máquina com edição/build documentados; a seção 3.5 da v1.1 prevê atualização de Windows como gatilho obrigatório de novo baseline. Não foi identificada proibição explícita dessa transição documentada. Isso não demonstra equivalência de desempenho nem garante a precisão projetada sob o novo ambiente.
- `data/main` contém apenas `.gitkeep`; `data/raw/main` e `data/operational/main` não existem. Nenhum baseline oficial novo, warmup ou auditoria principal foi executado nesta preparação.
- Validação estrutural antes e depois da aplicação: sete verificações aprovadas. Suíte completa em cópia isolada antes e depois: 42 testes aprovados, zero falhas em cada execução; inclui QA funcional/geométrico, recuperação, preflight e estatística sintética.

## Aplicação autorizada

`experiment/manifests/freeze.json` foi copiado byte a byte da proposta aprovada, preservando todos os campos adicionais, caminhos e hashes de relatórios. SHA-256 de ambos: `5d41ae131290159d497c53f6c99ff37162dd5355aa3fc76ab5d09b8d675f4a8f`.

| Campo | Valor aprovado e verificado |
| --- | --- |
| pilotApproved / sampleSizeFinalized / complete | true / true / true |
| sampleSizeBlocks | 30 |
| implementationCommit | 5cd8a5a461167173bef365730fa9b8088954c603 |
| assetManifestSha256 | 26052348c9c8683c19a8b0e57d8d9fd6df6ac38a957fb03ac872c400afdbd1a7 |
| configSha256 | 9c369a8567d2e01547dbcdd8e130ae464ac6745c8e63cf23b9dd90896119ea15 |
| environmentId | 0d2de5009b719e1f |
| integrityManifestSha256 | 06948cb19151e3d332101c6f986652f7fb263ffd23a274aa1e05d267274e6605 |

Após a cópia, o verificador recusou corretamente o freeze ainda não versionado com `FREEZE_NOT_COMMITTED`, sem iniciar coletor. A verificação final deve ser executada após o commit e retornar `FROZEN_INPUTS_VERIFIED`; isso não substitui o baseline operacional válido exigido antes da coleta.

Além do manifesto, foram atualizados somente este registro, o roteiro de execução e a fixture de um teste. O teste de proteção de fases deixou de pressupor que o freeze real permaneceria incompleto e passou a verificar, em diretório temporário, os dois estados sintéticos. Nenhum código do runner foi modificado nesta aprovação. A suíte completa foi repetida após esse ajuste.

## Localização da evidência

- `results/freeze-approval-20261020/pre-application.json`: autorização, hashes, planejamento preservado, ambiente e ausência de main.
- `results/freeze-approval-20261020/pilot-audit.json`: auditoria renovada e 48 linhas de evidência derivada de LCP.
- `results/freeze-approval-20261020/structural-before.json` e `structural-after.json`: validações estruturais.
- `results/pc3-20261020/tests-2026-10-20T22-41-34-157Z.*`: suíte antes da aplicação.
- `results/pc3-20261020/tests-2026-10-20T22-43-29-958Z.*`: suíte após aplicação e ajuste da fixture.

Nenhum aplicativo foi encerrado. Fechar manualmente Codex/ChatGPT, Brave, Discord, Spotify Launcher, Riot Client e demais cargas concorrentes antes de medir. Encerrar tarefas Node de desenvolvimento, sincronização e aplicativos Adobe desnecessários. Conferir cargas de PostgreSQL e VMware/WSL sem interromper trabalho ativo ou serviços essenciais.

O procedimento definitivo de baseline, captura do ID real, coleta, acompanhamento e retomada está em `docs/pc3-execution-powershell.md`. Sem falhas, são três sessões, 120 auditorias principais e 12 warmups; reservar 3–4 horas, com margem para preflight e falhas. A coleta permanece exclusivamente a cargo do pesquisador.
