# SXO Lab

O **SXO Lab** é o artefato tecnológico de um TCC de Ciência da Computação sobre **Search Experience Optimization (SXO)**. O projeto foi criado para medir, de forma controlada e reproduzível, como decisões específicas de implementação front-end afetam métricas técnicas de desempenho em uma página de produto de e-commerce.

O laboratório utiliza uma mesma página-base e modifica **uma única decisão por vez**, mantendo as demais condições fixadas.

## Pergunta experimental

> Em uma página experimental de produto de e-commerce, quais são os efeitos das decisões de carregamento da imagem principal, reserva prévia de espaço e adiamento de JavaScript sobre o carregamento inicial (LCP e FCP), a estabilidade visual (CLS) e o Lighthouse Performance Score, nas condições controladas deste protocolo?

## Variantes experimentais

| Variante | Alteração em relação à referência | Métrica primária |
| --- | --- | --- |
| **R** | Referência: imagem eager, dimensões presentes e JavaScript com defer | — |
| **L** | Imagem principal com `loading="lazy"` | LCP |
| **D** | Imagem principal sem `width` e `height` | CLS |
| **J** | JavaScript clássico síncrono, sem `defer` | FCP |

Os contrastes confirmatórios definidos são:

- **H1 — R vs L:** LCP;
- **H2 — R vs D:** CLS;
- **H3 — R vs J:** FCP.

## Estado atual do projeto

**Status experimental:** piloto concluído e coleta principal ainda não iniciada.

O piloto oficial foi executado com:

- **12 blocos completos**;
- **48 auditorias Lighthouse válidas**;
- quatro variantes por bloco, em ordem previamente randomizada;
- duas sessões experimentais, cada uma precedida por execuções de aquecimento;
- validação de ambiente, CPU, versões, artefatos e integridade da coleta.

A imagem principal foi confirmada como elemento LCP final em **12/12 execuções de R, 12/12 de L e 12/12 de J**, superando o critério operacional mínimo de 10/12. A variante D também apresentou 12/12 na revisão derivada dos candidatos LCP preservados.

### Resultados preliminares do piloto

Os valores abaixo são **descritivos e preliminares**. O piloto não foi utilizado para testes de significância nem para conclusões confirmatórias.

| Contraste | Métrica | Diferença média R−V | Leitura preliminar |
| --- | --- | ---: | --- |
| R−L | LCP | **−400,03 ms** | eager apresentou LCP menor no piloto |
| R−D | CLS | **0,000** | não houve diferença observável de CLS |
| R−J | FCP | **−22,84 ms** | defer apresentou FCP ligeiramente menor |

O planejamento de precisão resultou em:

- **N H1 = 30 blocos**;
- **N H2 = 30 blocos**;
- **N H3 = 30 blocos**;
- **N final = 30 blocos completos** para a coleta principal.

A coleta principal permanece como próxima etapa e deverá preservar o mesmo protocolo experimental.

## Demonstração rápida do laboratório

Depois de preparar o ambiente, inicie o servidor local:

```powershell
.\.tools\node\node.exe app\server\server.mjs
```

O servidor escuta em:

```text
http://127.0.0.1:4173
```

Abra no navegador:

```text
http://127.0.0.1:4173/R.html
http://127.0.0.1:4173/L.html
http://127.0.0.1:4173/D.html
http://127.0.0.1:4173/J.html
```

As quatro páginas devem parecer praticamente iguais. Isso é intencional: cada variante altera apenas a decisão técnica prevista pelo protocolo, e não o design da página.

> **Importante:** as variantes experimentais R/L/D/J devem permanecer congeladas até a conclusão da coleta principal. Melhorias visuais para demonstração devem ser feitas posteriormente ou em uma versão separada de showcase, para não alterar o estímulo experimental.

## Arquitetura

```text
app/
  template/       fonte HTML única
  assets/         recursos visuais e arquivos preparados
  build/          geração das variantes e recursos congelados
  server/         servidor HTTP/1.1 local

variants/         definição das variantes R/L/D/J
experiment/
  config/         tratamentos, schema e configuração Lighthouse
  randomization/  cronogramas PCG64 materializados
  runner/         sessões, preflight, Chrome e Lighthouse
  validation/     equivalência, schema, QA e smoke
  manifests/      ambiente, baseline, versões e evidências operacionais

data/
  pilot/          tabelas e registros derivados do piloto
  warmup/         registros das execuções de aquecimento
  raw/            artefatos integrais preservados localmente

analysis/         planejamento de precisão e análise estatística
tests/            testes automatizados Node e Python
docs/             protocolo, emenda e relatórios metodológicos
```

## Documentação metodológica

Os documentos principais são:

- [`docs/especificacao-experimental-v1.0.md`](docs/especificacao-experimental-v1.0.md) — especificação normativa original;
- [`docs/emenda-metodologica-v1.1.md`](docs/emenda-metodologica-v1.1.md) — emenda do preflight de CPU definida antes do piloto;
- [`docs/revalidation-report-v1.1.md`](docs/revalidation-report-v1.1.md) — revalidação técnica da emenda;
- [`docs/implementation-report.md`](docs/implementation-report.md) — relatório da implementação;
- [`docs/pilot-summary.md`](docs/pilot-summary.md) — síntese do piloto oficial e planejamento da amostra principal.

SHA-256 da Especificação v1.0:

```text
64518e3a5827fdefbbb0fd1f27f6ce6b1ebbbbdf937573fd153b649abd575518
```

SHA-256 da Emenda v1.1:

```text
4bba020bb1466aae2842ee68fff7201184442c334feb317534bb703c3d7e22f3
```

## Requisitos e instalação

O projeto fixa as versões principais da toolchain e não depende de instalações globais para a execução experimental.

```powershell
powershell.exe -ExecutionPolicy Bypass -File tools/setup-toolchain.ps1
```

Versões normativas utilizadas no piloto:

- Node.js **22.19.0**;
- Lighthouse **13.4.1**;
- Chrome for Testing **153.0.8010.36**;
- Python **3.13.7**;
- NumPy **2.3.3**;
- SciPy **1.16.2**.

A pasta `.tools/` não é versionada no Git.

## Build e validação

```powershell
.\.tools\node\node.exe app\build\prepare-images.mjs
.\.tools\node\node.exe app\build\build-variants.mjs
.\.tools\python\python.exe experiment\randomization\generate.py
.\.tools\node\node.exe experiment\validation\validate-all.mjs
```

O build regenera as quatro páginas a partir do template e da configuração de variantes, preservando os recursos e hashes necessários à validação.

## Testes e QA

```powershell
.\.tools\node\node.exe --test --test-concurrency=1
.\.tools\node\node.exe experiment\runner\run-phase.mjs --phase=qa
```

O QA funcional verifica os principais comportamentos da página, e o QA geométrico valida a diferença autorizada entre as variantes de reserva de espaço.

## Baseline de CPU e preflight

A Emenda Metodológica v1.1 substituiu o antigo limiar absoluto por um baseline ocioso específico da máquina combinado com tetos absolutos.

Para gerar um baseline:

```powershell
.\.tools\node\node.exe experiment\runner\run-cpu-baseline.mjs
```

Smoke, piloto e main exigem um `baseline_id` válido e aplicável. O runner rejeita bypass nessas fases.

## Smoke

```powershell
.\.tools\node\node.exe experiment\runner\run-phase.mjs --phase=smoke --baseline-id=<baseline_id>
.\.tools\node\node.exe experiment\validation\smoke-validator.mjs
```

O smoke executa R, L, D e J e verifica integração entre servidor, navegador, Lighthouse, coleta e validação.

## Piloto

O piloto oficial já foi concluído. O comando utilizado segue a mesma forma abaixo:

```powershell
.\.tools\node\node.exe experiment\runner\run-phase.mjs --phase=pilot --baseline-id=<baseline_id>
```

O protocolo fixa 12 blocos completos para o piloto e utiliza o resultado apenas para validação operacional e planejamento da amostra principal.

## Coleta principal

A próxima etapa experimental é a coleta principal com **30 blocos completos**, equivalente a **120 auditorias válidas** caso não haja falhas de bloco.

A fase main deve ser executada somente após o congelamento operacional correspondente e com baseline v1.1 válido:

```powershell
.\.tools\node\node.exe experiment\runner\run-phase.mjs --phase=main --baseline-id=<baseline_id>
```

Não deve haver alteração das variantes, métricas, randomização ou regras estatísticas entre o piloto e a main.

## Dados e reprodutibilidade

Os dados tabulares e registros derivados do piloto são versionados neste repositório. Os artefatos brutos do Lighthouse — especialmente traces, relatórios completos e logs — somam centenas de megabytes e são preservados localmente, fora do Git normal.

Isso evita inflar o repositório sem perder a cadeia de evidência do experimento.

Entre os arquivos versionados estão:

- `data/pilot/runs.csv` e `runs.jsonl`;
- `data/pilot/blocks.csv`;
- `data/pilot/lcp_candidates.jsonl`;
- `data/pilot/layout_shifts.jsonl`;
- `data/pilot/resource_requests.jsonl`;
- manifestos de baseline e eventos de preflight.

Os artefatos brutos permanecem imutáveis no ambiente local. Correções de extração devem gerar novas saídas processadas, sem sobrescrever o material original.

## Seeds

- piloto: `2026091301`;
- main: `2026091302`;
- precisão: `2026091303`;
- H1/H2/H3: `2026091304`, `2026091305`, `2026091306`;
- bootstrap final: `2026091307`.

O Node apenas lê as ordens previamente geradas por NumPy PCG64.

## Limites causais

Com conformidade do protocolo, randomização e ausência de interferência relevante, as diferenças observadas podem ser atribuídas às alterações especificadas **dentro desta página, máquina, versões e condições experimentais**.

O SXO Lab **não** demonstra efeito causal sobre:

- posição no Google;
- conversão;
- satisfação de usuários;
- outros sites;
- outros dispositivos;
- tráfego real.

O estudo observacional anterior com SerpApi/PageSpeed permanece apenas como contexto associativo e não é combinado com os dados deste experimento.

## Próximas etapas

1. executar a coleta principal com 30 blocos completos;
2. calcular as diferenças pareadas dos três contrastes;
3. aplicar os testes de permutação com correção de Holm;
4. gerar intervalos de confiança por bootstrap;
5. produzir tabelas e gráficos finais;
6. discutir os resultados frente à literatura;
7. preparar a demonstração e a versão final do artigo para a banca.

---

Projeto acadêmico desenvolvido como parte do Trabalho de Conclusão de Curso em Ciência da Computação — PUC Minas.