# SXO Lab

O SXO Lab é o artefato tecnológico de um TCC de Ciência da Computação sobre Search Experience Optimization. Ele mede, em uma página estática de produto, três intervenções isoladas:

- R versus L: imagem hero eager versus lazy, com LCP como desfecho primário;
- R versus D: dimensões explícitas presentes versus ausentes, com CLS como desfecho primário;
- R versus J: script clássico defer versus síncrono, com FCP como desfecho primário.

A especificação normativa é [docs/especificacao-experimental-v1.0.md](docs/especificacao-experimental-v1.0.md). O arquivo copiado tem SHA-256 64518e3a5827fdefbbb0fd1f27f6ce6b1ebbbbdf937573fd153b649abd575518.

## Arquitetura

- app/template: fonte HTML única;
- app/assets/originals: imagens geradas para o projeto;
- app/assets/prepared: JPEGs derivados e congeláveis;
- app/build: preparação dos JPEGs, geração das variantes e gzip nível 6;
- app/server: servidor HTTP/1.1 em memória;
- variants: R, L, D e J materializadas;
- experiment/config: tratamentos, schema e configuração Lighthouse;
- experiment/randomization: cronogramas PCG64 materializados;
- experiment/runner: fases, preflight, Chrome isolado, CLI e preservação;
- experiment/validation: equivalência, schema, QA e smoke;
- data/raw: artefatos integrais por execução;
- analysis: randomização pareada, Holm, bootstrap e precisão;
- tests: testes Node e Python com dados analíticos sintéticos.

## Requisitos e instalação

O script baixa e verifica as versões normativas em .tools, sem usar instalações globais:

    powershell.exe -ExecutionPolicy Bypass -File tools/setup-toolchain.ps1

Versões: Node.js 22.19.0, Lighthouse 13.4.1 local, Chrome for Testing 153.0.8010.36 win64 completo, Python 3.13.7, NumPy 2.3.3 e SciPy 1.16.2. O package-lock.json, hashes de executáveis/downloads e hashes das wheels fixam o ambiente. .tools não entra no Git.

## Build e validação

    .\.tools\node\node.exe app\build\prepare-images.mjs
    .\.tools\node\node.exe app\build\build-variants.mjs
    .\.tools\python\python.exe experiment\randomization\generate.py
    .\.tools\node\node.exe experiment\validation\validate-all.mjs

O build aplica qualidade JPEG 82 com os mesmos parâmetros, remove metadados, gera gzip antecipadamente e registra bytes e SHA-256. As quatro páginas são sempre regeneradas do template e de experiment/config/variants.json.

## Testes e QA

    .\.tools\node\node.exe --test --test-concurrency=1
    .\.tools\node\node.exe experiment\runner\run-phase.mjs --phase=qa

O QA funcional verifica quantidade, cor, carrinho, mensagem, details, miniaturas e equivalência do DOM normalizado. O QA geométrico mantém a requisição do hero pendente, sem abortá-la, mede R e D e depois confirma a geometria final.

## Servidor

    .\.tools\node\node.exe app\server\server.mjs

O endereço é fixo em http://127.0.0.1:4173. Porta ocupada causa falha. HTML, CSS e JavaScript usam gzip nível 6 pré-gerado; JPEG não usa compressão HTTP. Toda resposta usa Cache-Control: no-store, sem ETag ou Last-Modified.

## Smoke

    .\.tools\node\node.exe experiment\runner\run-cpu-baseline.mjs
    .\.tools\node\node.exe experiment\runner\run-phase.mjs --phase=smoke --baseline-id=<baseline_id>
    .\.tools\node\node.exe experiment\validation\smoke-validator.mjs

O smoke executa R, L, D e J com perfil novo por navegação e preserva LHR JSON, HTML, trace, DevTools log, stdout, stderr, configurações, argumentos, log HTTP, sidecar e hashes. O sidecar é lido do DOM ainda vivo depois da captura e antes do encerramento do Chrome. Os dados ficam somente em data/smoke e data/raw/smoke.

O baseline v1.1 coleta 600 intervalos de CPU sem iniciar servidor, Chrome ou Lighthouse. Smoke, piloto e main exigem um `baseline_id` válido e aplicável. O runner rejeita bypass em todas essas fases.

## Piloto

O piloto oficial não foi executado. O comando futuro é:

    .\.tools\node\node.exe experiment\runner\run-phase.mjs --phase=pilot --baseline-id=<baseline_id>

O runner lê o cronograma persistido, executa quatro warmups por sessão, limita seis tentativas de bloco por sessão, respeita o intervalo entre sessões, interrompe blocos após falha, materializa not_run, usa reposições já sorteadas e aplica as regras de pausa. O alvo é fixo em 12 blocos completos.

## Main

    .\.tools\node\node.exe experiment\runner\run-phase.mjs --phase=main

O comando permanece bloqueado por experiment/manifests/freeze.json. Só pode iniciar depois da aprovação do piloto, planejamento de precisão, fixação de N entre 30 e 100 e preenchimento de todos os identificadores.

## Dados e reprodutibilidade

JSONL é a representação tipada canônica; null nunca vira zero. CSV usa ponto decimal, célula vazia para null e JSON escapado para arrays/objetos. Caminhos publicados são relativos. data/raw é preservado; correções de extração geram saídas processadas.

Seeds: piloto 2026091301, main 2026091302, precisão 2026091303, H1/H2/H3 2026091304–2026091306 e bootstrap final 2026091307. O Node apenas lê as ordens geradas por NumPy PCG64.

## Limites causais

Com conformidade, randomização e ausência de interferência relevante, diferenças podem ser atribuídas à alteração especificada nesta página, versões, máquina e navegação inicial. O laboratório não identifica efeito causal sobre ranking do Google, conversão, satisfação, outros sites, dispositivos ou tráfego real. O estudo SerpApi/PageSpeed anterior permanece contexto associativo e não integra estes dados.
