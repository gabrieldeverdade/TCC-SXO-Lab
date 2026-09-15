# Relatório de implementação

Data da verificação: 14/09/2026. Escopo: implementação, testes de software, QA e smoke. O piloto oficial e a coleta main não foram executados.

## Implementação entregue

A página estática “Mochila Urbana 20 L”, marca fictícia Trilha, foi implementada a partir de um único template. CSS e product.js são compartilhados. O JavaScript contém somente miniaturas, seleção de cor, quantidade 1–5, carrinho em memória, subtotal, contador, status e três marcas User Timing.

Variantes geradas por manifesto:

- R: eager, 1200 × 900, defer;
- L: lazy, 1200 × 900, defer;
- D: eager, sem width/height, defer;
- J: eager, 1200 × 900, script síncrono.

O comparador remove apenas o atributo permitido em cada par e exige igualdade de árvore, texto, ordem e demais atributos. Também valida recursos e orçamentos. O servidor em memória usa apenas 127.0.0.1:4173, HTTP/1.1, no-store, gzip antecipado nível 6 para HTML/CSS/JS e JPEG sem Content-Encoding.

O runner exige fase, cria perfil e porta novos, inicia o Chrome fixado em about:blank, chama a CLI local do Lighthouse uma vez, preserva artefatos, extrai diagnósticos, lê o DOM ainda vivo após a captura, encerra o navegador e registra a checagem de processo/perfil. Um módulo carregado somente na CLI adia o fechamento da página auditada até essa leitura. QA, smoke e warmup são isolados; main é bloqueado pelo congelamento incompleto.

## Toolchain verificado

| Item | Versão | SHA-256 do executável |
|---|---:|---|
| Node.js | 22.19.0 | 995a3fb3cefad590cd3f4b321532a4b9582fb9c6575320ed2e3e894caac3e362 |
| Lighthouse | 13.4.1 | dependência local no lockfile |
| Chrome for Testing win64 | 153.0.8010.36 | 7fb90b3b1f14ffae3d5e9be32204ff09e47ec3dba4721cb5e55b0a34c766d9d0 |
| Python | 3.13.7 | d932e5e2f324d57f392e8fd063dcf6d0185be8a664c57c6d24e7762ed02c28ca |
| NumPy | 2.3.3 | wheel fixada por hash |
| SciPy | 1.16.2 | wheel fixada por hash |

experiment/manifests/toolchain.json contém paths relativos e hashes dos downloads.

## Ativos

As quatro fotografias foram geradas para este artefato com a ferramenta de geração de imagens da OpenAI, sem marca ou banco de imagens. Os PNGs originais são preservados. A preparação usa sharp/libvips, recorte central 4:3, qualidade 82, JPEG baseline, 4:4:4, sem perfil/EXIF e sem modo progressivo.

| Arquivo | Dimensão | Bytes | SHA-256 |
|---|---:|---:|---|
| hero-front.jpg | 1200 × 900 | 88.200 | 3337480c108b52b9cabf187355d7ab5afc5222ee3c574e6a0d47a072f56419c0 |
| side.jpg | 600 × 450 | 20.795 | 1ffb473ccb98cbe160588ff88e388b3b6e69f96ab1c084f15b32b99b66255d58 |
| back.jpg | 600 × 450 | 24.001 | cbefaeda000b95396d3e3f3bda2085f93cf06d525e7688eefdaa5985ca2be219 |
| compartments.jpg | 600 × 450 | 24.013 | 5baa4218d25a6b94d9eeeb7bdf5f4429b3f3dc8ce0df80f5887d699c75f89150 |

O hero ficou ligeiramente abaixo da faixa aproximada de 100–300 KiB, mas dentro do máximo normativo de 400 KiB. A escolha e a preparação foram feitas antes do smoke e não usaram resultados do Lighthouse.

## Testes e QA

A suíte Node executa 8 grupos, incluindo os testes Python. Resultado: 8 aprovados e 0 falhos.

Foram verificados build determinístico, estrutura, hashes, servidor, headers, gzip, fases, bloqueio main, schema, parser, métricas, randomização PCG64, diferenças pareadas, zeros, constante, empates CLS, ausências, sinal conhecido, enumeração exata, Holm, bootstrap e precisão sintética.

O QA funcional passou nas quatro condições: quantidade 2, Cinza, carrinho 2, mensagem idêntica, details aberto e hero trocado pela miniatura lateral.

O QA geométrico passou:

- R pendente: x 16, y 104, largura 380 e altura 285 px;
- D pendente: x 16, y 104, largura 380 e altura 0 px;
- após liberação: R e D em x 16, y 104, largura 380 e altura 285 px.

## Smoke operacional

A sessão aceita smoke-2026-09-14T14-43-48-022Z executou R–L–D–J sobre o commit 1635d51fd2e2a796df3a70e4b0c5ef60a9b46ff3. As quatro auditorias foram válidas. Cada uma preservou seis métricas centrais, LHR JSON, HTML, trace, DevTools log, stdout/stderr, configuração, argumentos, log HTTP, diagnósticos, sidecar e hashes.

A configuração resolvida confirmou navigation, performance only, mobile 412 × 823, DPR 1,75, UA fixado, en-US, devtools, CPU 4×, latência 562,5 ms, download 1474,56 kbps, upload 675 kbps, esperas fixadas, reset de storage e screenshot integral desabilitada. Não houve solicitação externa da página. product.js inicializou uma vez em cada condição.

Intervalos anteriores a L, D e J: 30,069 s, 30,080 s e 30,126 s. Médias de CPU: 6,56%–8,28%; picos: 10,65%–19,03%. A opção de bypass não foi acionada nessa sessão.

Os valores smoke permanecem nos arquivos, mas não são interpretados como resultado científico, usados para escolher ativos, formular hipóteses ou estimar N.

Após corrigir a leitura pós-captura, a sessão diagnóstica smoke-2026-09-15T02-39-18-891Z executou novamente R–L–D–J sobre o commit 3887d405d718ce4abbece2be26ec15209e2a0f08. Os quatro sidecars foram obtidos diretamente das páginas ainda abertas e confirmaram readyState complete, hero carregado, texto esperado, rolagem zero, appReady, uma inicialização e finalDomCheck pass, sem campo de fallback. A atividade de fundo da máquina permaneceu acima do protocolo em R, L e D; o bypass exclusivo de smoke marcou essas execuções como inelegíveis para piloto/main. J iniciou dentro do limite. Essa sessão comprova o mecanismo de leitura ao vivo; a sessão anterior, sem bypass, permanece a evidência da execução completa dentro dos limites de CPU.

## Problemas e correções

1. npm global quebrado: substituído por Node 22.19.0 portátil com npm interno.
2. Python global não iniciava: usado Python embedded 3.13.7 com wheels por hash.
3. Uma checagem de versão abriu Chrome órfão: processo encerrado e verificação alterada para ProductVersion sem iniciar o binário.
4. Primeiro preflight encontrou CPU alta e bloqueou corretamente antes de qualquer auditoria.
5. Uma auditoria R gerou artefatos, mas o runner falhou ao ler manifesto com BOM. A tentativa foi preservada em data/raw/smoke, a gravação passou a UTF-8 sem BOM e R foi repetida.
6. npm audit reportou vulnerabilidade alta em sharp 0.34.5/libvips, corrigida apenas em versão posterior. Sharp processa somente quatro PNGs locais congelados no build e não integra página ou servidor. Atualizá-lo mudaria encoder e hashes após o smoke; a versão e o risco residual foram registrados.
7. A CLI fechava a página antes da leitura pós-captura e o sidecar recorria aos artefatos. Um módulo de inicialização agora mantém somente a página local auditada aberta até a leitura ao vivo; uma sessão diagnóstica completa confirmou o comportamento nas quatro variantes.
8. Ao repetir o smoke, o preflight não encontrou uma janela de CPU válida em cinco minutos e encerrou corretamente antes da primeira auditoria. Dez janelas adicionais também ficaram acima do limite. A repetição usou o bypass restrito ao smoke e preservou avisos de inelegibilidade; nenhum dado oficial foi produzido.

Decisões internas: Puppeteer somente em controle/QA; Chrome recebe --no-sandbox porque o sandbox do Chrome não acessou o executável no workspace restrito. O servidor fica no loopback e a medição usa o Chrome completo fixado, headless e a CLI Lighthouse.

## Pendências antes do piloto

O piloto ainda não existe. Antes dele, o pesquisador deve manter energia conectada, registrar o plano “Melhor desempenho” ou equivalente, fechar aplicações pesadas e aguardar o preflight. Temperaturas permanecem null quando não há sensor.

O manifesto main permanece incompleto até 12 blocos do piloto, revisão dos traces, planejamento de precisão e fixação de N. Isso bloqueia main, mas não o início do piloto.

Comando futuro:

    .\.tools\node\node.exe experiment\runner\run-phase.mjs --phase=pilot
