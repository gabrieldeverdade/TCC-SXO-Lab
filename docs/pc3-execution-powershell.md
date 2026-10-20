# Roteiro PowerShell — coleta main do PC3

**Freeze aprovado pelo pesquisador em 20/10/2026, com N=30 blocos.** A proposta verificada foi aplicada ao manifesto efetivo; sua aprovação deve estar versionada e o verificador da seção 2 deve retornar `FROZEN_INPUTS_VERIFIED`. O ambiente Windows atual é uma condição documentada da main, sem presumir equivalência de desempenho com o piloto. Um novo baseline válido é obrigatório antes da coleta. Os comandos abaixo não atualizam o freeze. Não executar a coleta com Codex/ChatGPT ativo.

## 1. Preparar um PowerShell externo

Fechar Codex/ChatGPT completamente, IDEs, navegadores de usuário, Spotify, launchers, sincronizadores e cargas de VMware/WSL. Conectar à tomada; verificar o plano fixado. Encerrar servidor experimental anterior. Aguardar no mínimo cinco minutos após boot/retomada e preparação. Não desativar proteções do Windows nem usar bypass.

```powershell
Set-Location -LiteralPath 'C:\Users\gabri\.codex\.chatgpt-projects\g-p-6a863f7adff88191b0afd9f846e04372\sxo-lab'
$ErrorActionPreference = 'Stop'
$node = Join-Path (Get-Location) '.tools\node\node.exe'
$freeze = Get-Content -Raw -LiteralPath 'experiment\manifests\freeze.json' | ConvertFrom-Json
if ($freeze.complete -ne $true -or $freeze.pilotApproved -ne $true -or
    $freeze.sampleSizeFinalized -ne $true -or $freeze.sampleSizeBlocks -ne 30) {
    throw 'BLOCKED: freeze ainda não aprovado e completo com N=30.'
}
foreach ($field in @('implementationCommit','assetManifestSha256','configSha256','environmentId')) {
    if ([string]::IsNullOrWhiteSpace($freeze.$field)) { throw "BLOCKED: campo $field ausente." }
}
powercfg /getactivescheme
git status --short
$executionId = Get-Date -Format 'yyyyMMdd-HHmmss'
$runDirectory = Join-Path (Get-Location) "results\execution-main\$executionId"
New-Item -ItemType Directory -Path $runDirectory | Out-Null
$runDirectory
```

A próxima seção é para a **primeira execução**, com main vazia. Se houver dados, usar a seção de retomada com journal; nunca apagar dados ou reiniciar da primeira permutação.

```powershell
$existing = @(Get-ChildItem -LiteralPath 'data\main' -Force | Where-Object Name -ne '.gitkeep')
$rawExisting = @()
if (Test-Path -LiteralPath 'data\raw\main') {
    $rawExisting = @(Get-ChildItem -LiteralPath 'data\raw\main' -Force)
}
if ($existing.Count -gt 0 -or $rawExisting.Count -gt 0) {
    throw 'BLOCKED: main já contém arquivos; preservar e revisar retomada.'
}
```

## 2. Gerar baseline e capturar seu ID real

```powershell
Start-Sleep -Seconds 300
& $node 'tools\verify-main-readiness.mjs'
if ($LASTEXITCODE -ne 0) { throw 'Freeze ou integridade reprovado; não iniciar baseline.' }
$baselineOutput = & $node 'experiment\runner\run-cpu-baseline.mjs'
$baselineExit = $LASTEXITCODE
$baselineText = $baselineOutput -join [Environment]::NewLine
$baselineText | Set-Content -LiteralPath (Join-Path $runDirectory 'baseline-output.json') -Encoding UTF8
if ($baselineExit -ne 0) { throw 'Baseline inválido: preservar manifesto e examinar invalidReasons.' }
$baseline = $baselineText | ConvertFrom-Json
if ($baseline.status -ne 'valid' -or [string]::IsNullOrWhiteSpace($baseline.baselineId)) {
    throw 'Baseline válido não foi produzido.'
}
$baselineId = $baseline.baselineId
$baselineId | Set-Content -LiteralPath (Join-Path $runDirectory 'baseline-id.txt') -Encoding ASCII
& $node 'experiment\validation\baseline-validator.mjs' "--baseline-id=$baselineId"
if ($LASTEXITCODE -ne 0) { throw 'Manifesto do baseline reprovado.' }
"Baseline real: $baselineId"
```

Se a calibração falhar por processo concorrente, encerrar esse processo antes de repetir e conservar os manifestos. Depois de timeout de preflight, não recalibrar como tentativa de aumentar os limiares. Novo baseline somente pelos gatilhos objetivos da emenda; não reaproveitar baselines históricos de setembro.

## 3. Primeira execução main — somente após liberação

```powershell
$mainLog = Join-Path $runDirectory 'main-console.txt'
$ErrorActionPreference = 'Continue'
& $node 'experiment\runner\run-phase.mjs' '--phase=main' "--baseline-id=$baselineId" 2>&1 |
    Tee-Object -FilePath $mainLog
$mainExit = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
$mainExit | Set-Content -LiteralPath (Join-Path $runDirectory 'main-exit-code.txt') -Encoding ASCII
if ($mainExit -ne 0) {
    throw "Coleta interrompida (exit $mainExit). Preservar dados e log; verificar a seção de retomada."
}
```

O runner organiza sessões, quatro warmups R–L–D–J e pausas. Não encurtar as pausas, escolher a ordem manualmente nem alterar N. Exit 0 sozinho não substitui a validação final. O encerramento por regra de falhas ou preflight não significa conclusão.

## 4. Acompanhar sem abrir Codex

Em um segundo PowerShell, usar a mesma pasta. A leitura leve de arquivos evita iniciar outro processo Node durante o preflight.

```powershell
Set-Location -LiteralPath 'C:\Users\gabri\.codex\.chatgpt-projects\g-p-6a863f7adff88191b0afd9f846e04372\sxo-lab'
if (Test-Path -LiteralPath 'data\main\blocks.csv') {
    $blocks = @(Import-Csv -LiteralPath 'data\main\blocks.csv')
    "Tentativas registradas: $($blocks.Count)"
    "Blocos completos: $(@($blocks | Where-Object status -eq 'complete').Count)/30"
    $blocks | Select-Object -Last 3 | Format-Table
}
if (Test-Path -LiteralPath 'data\main\runs.jsonl') {
    Get-Content -LiteralPath 'data\main\runs.jsonl' -Tail 4 |
        ForEach-Object { $_ | ConvertFrom-Json } |
        Select-Object run_id,variant,status,block_status,preflight_window_attempt
}
$latestRun = Get-ChildItem -LiteralPath 'results\execution-main' -Directory |
    Sort-Object Name | Select-Object -Last 1
Get-Content -LiteralPath (Join-Path $latestRun.FullName 'main-console.txt') -Tail 15 -Wait
```

Os registros consolidados são gravados no fim do bloco; o console pode mostrar progresso antes deles. Ctrl+C no segundo terminal encerra apenas a leitura do log. Não iniciar outro processo Node para acompanhar uma coleta em andamento: ele é um concorrente relevante do preflight. Após interrupção real, preservar também pastas raw ainda não consolidadas e `data/operational/main`.

## 4.1 Interrupção controlada

No terminal coletor, pressionar Ctrl+C uma vez e aguardar a auditoria atual terminar. Alternativamente, no segundo PowerShell:

```powershell
New-Item -ItemType File -Path 'data\operational\main\stop.request'
```

O runner termina a auditoria em curso, preserva o bloco parcial como inválido, marca o restante `not_run` e encerra a sessão. No preflight, a solicitação é observada antes da próxima janela; nas pausas, a cada segundo. Não forçar o encerramento nem desligar a máquina como forma rotineira de parar.

## 4.2 Retomada persistente

Após o processo encerrar, consultar o estado. Este comando inicia Node e deve ser usado somente com a coleta parada:

```powershell
& $node 'tools\collection-status.mjs'
```

Se o estado exigir revisão por falhas recorrentes, conflito/truncamento de dados, gravação parcial do journal ou integridade, não continuar. `--resume=true` não contorna esses bloqueios. Após queda abrupta, confirmar que não restaram Chrome/CLI do experimento antes de qualquer nova medição; não encerrar processos de terceiros indiscriminadamente.

Se o baseline ainda for aplicável, reutilizar exatamente seu ID. Timeout não é gatilho para recalibrar. Se houve reboot, suspensão, atualização do SO/sampler, mudança de energia/plano ou expiração de 24 h, gerar novo baseline pela seção 2, após fechar Codex e aguardar a preparação exigida. Preservar ambos os manifestos.

```powershell
# Reutilização explícita do ID registrado; não selecionar o "melhor" baseline histórico.
$baselineId = (Get-Content -Raw -LiteralPath (Join-Path $runDirectory 'baseline-id.txt')).Trim()
$resumeLog = Join-Path $runDirectory ("main-resume-{0}.txt" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
& $node 'tools\verify-main-readiness.mjs'
if ($LASTEXITCODE -ne 0) { throw 'Integridade reprovada.' }
$ErrorActionPreference = 'Continue'
& $node 'experiment\runner\run-phase.mjs' '--phase=main' '--resume=true' "--baseline-id=$baselineId" 2>&1 |
    Tee-Object -FilePath $resumeLog
$resumeExit = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($resumeExit -ne 0) { throw "Retomada interrompida (exit $resumeExit); preservar evidência." }
```

`$runDirectory` deve apontar à execução original; em PowerShell novo, atribuir o caminho que foi mostrado na seção 1. Se um novo baseline foi necessário por gatilho objetivo, usar o `$baselineId` recém-retornado, sem executar a linha que relê o ID antigo; salvar esse novo ID em outro arquivo, conservando o original.

Cada retomada abre uma nova sessão, com a pausa mínima de dez minutos desde o encerramento registrado e quatro warmups com IDs novos. Os warmups iniciados anteriormente continuam contando para o teto de 52. Tentativas iniciadas, falhas acumuladas, blocos válidos e índice do cronograma são recuperados do journal. Não é necessário nem permitido editar o cronograma.

## 5. Validar conclusão ou interrupção

No primeiro terminal, preservando `$runDirectory` e `$node`:

```powershell
& $node 'tools\audit-collection.mjs' '--phase=main' "--output=$runDirectory\main-integrity.json"
$integrityExit = $LASTEXITCODE
if ($integrityExit -ne 0) { throw 'Main incompleta ou falha de integridade: não declarar confirmação concluída.' }
& $node 'experiment\validation\validate-all.mjs' "--report-path=$runDirectory\structural-validation.json"
if ($LASTEXITCODE -ne 0) { throw 'Validação estrutural reprovada.' }
git status --short
```

O auditor verifica métricas contra LHR, arquivos e hashes, configurações, schema, ordem, baseline, recursos locais, perfis e sidecars. Conclusão exige 30 blocos completos e 120 auditorias elegíveis; tentativas falhas adicionais permanecem preservadas e fora da análise pareada.

Somente após conclusão validada, executar as estimativas congeladas:

```powershell
.\.tools\python\python.exe 'analysis\confirmatory.py' "--output=$runDirectory\confirmatory-estimates.json"
if ($LASTEXITCODE -ne 0) { throw 'Análise bloqueada: verificar N, freeze e integridade dos blocos.' }
```

O programa não lê piloto e não muda N. Não usar p-valores para continuar, parar ou repetir coleta. Outputs novos são exclusivos; uma tentativa de validar/analisar novamente deve escolher outro nome de saída em vez de sobrescrever a evidência anterior.
