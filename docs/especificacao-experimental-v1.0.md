# Especificação Experimental v1.0

**Projeto:** TCC de Ciência da Computação — dimensão técnica de Search Experience Optimization (SXO).  
**Data de conclusão:** 14 de setembro de 2026; pesquisa iniciada em 13/09/2026.  
**Estado:** especificação para implementação e piloto; coleta confirmatória ainda não autorizada pelo congelamento operacional.  
**Entrega:** desenho experimental, sem implementação, sem resultados e sem redação do artigo final.

Este documento é a fonte normativa da futura implementação. “Deve” indica requisito. “Não deve” indica proibição metodológica. As escolhas numéricas, critérios de aceitação, conteúdo da página e limites de execução são **decisões metodológicas deste protocolo (M)**, e não recomendações universais extraídas da literatura. Afirmações de funcionamento de ferramentas são identificadas por fontes de **documentação técnica (D)**; trabalhos científicos são identificados como **literatura acadêmica (A)**. Links estão próximos das afirmações que sustentam.

A v1.0 fixa as regras agora. Os valores que dependem de um artefato ainda inexistente — hashes, bytes efetivos, identificação da máquina e N calculado pelo piloto — serão preenchidos mecanicamente no manifesto de congelamento. Não são escolhas abertas para o agente. Mudanças de método, fatores, recursos para intensificar efeitos ou critérios analíticos exigem emenda explícita; não podem ser introduzidas silenciosamente durante a implementação.

## 1. Revisão crítica e escopo

São mantidas exatamente três intervenções: lazy/eager da imagem principal; reserva de espaço por width/height; script clássico externo síncrono/defer. São mantidos quatro tratamentos R, L, D e J e três contrastes com R. CSR/SSR e hidratação ficam fora do estudo principal.

Correções em relação à proposta preliminar:

1. **FCP passa a ser o desfecho primário de J.** LCP permanece primário de L; CLS, de D. LCP, CLS e Performance Score serão coletados em todas as execuções. O script síncrono bloqueia o parser, mas o scanner antecipado pode solicitar imagens antes de o parser avançar. Logo, o efeito de defer sobre LCP depende de outros gargalos; não é razoável aumentar artificialmente o script para torná-lo obrigatório. FCP corresponde mais diretamente à hipótese de primeira exibição. Isso não garante efeito positivo. Base D: [elemento script](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/script), [processamento e preload scanner](https://web.dev/learn/performance/optimize-resource-loading).
2. **Piloto não precisa produzir melhoria, p significativo ou CLS positivo.** Deve validar tratamento e mensuração. Ausência de efeito observável é resultado admissível.
3. **Mudança legítima do elemento LCP não invalida a execução.** Pode ser consequência do tratamento. Exclusão com base nesse desfecho selecionaria resultados.
4. **30 blocos são piso operacional, não garantia de precisão.** N será escolhido por regra de precisão, usando apenas dispersão do piloto, com teto de 100 blocos válidos.
5. **O teste de randomização tem hipótese nula forte de ausência de efeito por oportunidade de execução.** Não será apresentado como teste exato de toda hipótese de efeito médio zero com efeitos individuais heterogêneos. A diferença média e seu IC serão apresentados separadamente. Base A: Wu e Ding, [Randomization Tests for Weak Null Hypotheses in Randomized Experiments](https://arxiv.org/abs/1809.07419), versão de trabalho do artigo publicado no JASA.
6. **O experimento estima efeitos condicionais.** Não mede interações entre os três fatores e não autoriza somar ganhos ou comparar qual intervenção é universalmente melhor.

**Pergunta de pesquisa revisada:** Em uma página experimental de produto de e-commerce, quais são os efeitos das decisões de carregamento da imagem principal, reserva prévia de espaço e adiamento de JavaScript sobre o carregamento inicial (LCP e FCP), a estabilidade visual (CLS) e o Lighthouse Performance Score, nas condições controladas deste protocolo?

**Objetivo geral:** construir e avaliar um ambiente reprodutível para estimar esses efeitos e verificar os mecanismos de carregamento envolvidos.

**Objetivos específicos:** (1) produzir quatro configurações equivalentes, com diferenças limitadas às intervenções; (2) automatizar randomização, auditorias, validação e preservação dos registros; (3) estimar magnitude e incerteza dos efeitos, incluindo resultados nulos, adversos e limitações.

## A. Página experimental

### A.1 Conteúdo e estrutura fixos

A página será HTML estático, CSS próprio e um único arquivo JavaScript clássico próprio. Não haverá framework, renderização dinâmica, hidratação, API, banco de dados, conteúdo remoto em tempo de execução, carrossel automático ou temporizadores de atualização.

Produto fictício: **Mochila Urbana 20 L**, marca fictícia **Trilha**. A página deve indicar no rodapé que é demonstração acadêmica, sem vendas reais.

Ordem do DOM e conteúdo:

| Ordem | Elemento / ID estável             | Conteúdo obrigatório                                                                                                           |
| ----- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1     | header, `#site-header`            | Marca textual “Trilha”; indicador “Carrinho: 0”                                                                                |
| 2     | nav, `#breadcrumb`                | “Início / Mochilas / Urbana 20 L”                                                                                              |
| 3     | imagem, `#product-hero`           | Foto de uma mochila; alt “Mochila Urbana 20 L vista de frente”                                                                 |
| 4     | seção, `#purchase-info`           | Título, avaliação, preço, opções, quantidade e botão                                                                           |
| 5     | h1, `#product-title`              | “Mochila Urbana 20 L”                                                                                                          |
| 6     | avaliação textual                 | “4,8 de 5 — 128 avaliações”                                                                                                    |
| 7     | preço, `#product-price`           | “R$ 249,90”; abaixo, “ou 5x de R$ 49,98 sem juros”                                                                             |
| 8     | opções                            | Cor: Preto, Cinza ou Azul; Preto selecionado. Quantidade: 1 a 5, inicialmente 1                                                |
| 9     | botão, `#add-to-cart`             | “Adicionar ao carrinho”                                                                                                        |
| 10    | status, `#cart-status`            | Área vazia inicialmente, com espaço fixo de uma linha para mensagem após clique                                                |
| 11    | descrição, `#description`         | Dois parágrafos definidos abaixo                                                                                               |
| 12    | especificações, `#specifications` | Capacidade 20 L; dimensões 45 × 30 × 15 cm; massa 650 g; material poliéster; compartimento para notebook de até 15,6 polegadas |
| 13    | galeria, `#secondary-gallery`     | Três miniaturas com legendas “Vista lateral”, “Parte traseira” e “Compartimentos”                                              |
| 14    | detalhes                          | Elemento details/summary nativo: “Entrega e conservação”; conteúdo abaixo                                                      |
| 15    | footer                            | “Demonstração acadêmica. Produto e condições de compra fictícios.”                                                             |

Descrição exata:

> A Mochila Urbana 20 L foi pensada para acompanhar a rotina de estudos e trabalho. O compartimento principal acomoda cadernos e acessórios, enquanto o bolso acolchoado mantém o notebook separado dos demais objetos. As alças ajustáveis permitem adaptar o uso ao corpo.
>
> Os bolsos laterais facilitam o acesso a uma garrafa de água e a pequenos itens. A abertura com zíper permite organizar o conteúdo com praticidade. Consulte as dimensões antes da compra para verificar a compatibilidade com seus equipamentos.

Texto de entrega e conservação:

> Esta página é uma demonstração e não calcula frete. Para conservar o produto, utilize pano úmido e sabão neutro. Não utilize alvejante e deixe secar à sombra.

Não acrescentar banners, avaliações dinâmicas, selos gráficos, vídeos, mapas, chat ou recomendações. Não solicitar recursos para favicon: usar ícone embutido pequeno e idêntico. Não adicionar nomes de variante visíveis ou comentários diferentes no HTML.

### A.2 Geometria e aparência

Viewport experimental: **412 × 823 pixels CSS**, DPR **1,75**. Uma coluna; margem interna horizontal de 16 px; área útil de 380 px. Cabeçalho de 56 px; breadcrumb de 24 px, com 8 px acima e 16 px abaixo. Assim, o topo do hero deve estar em **y = 104 px**, com tolerância de 1 px na verificação geométrica.

Hero: origem visual **x = 16, y = 104**, largura **380 px**, altura final **285 px**, razão 4:3. Não usar bordas ou padding que alterem essa caixa. A imagem deve aparecer integralmente na primeira tela em R, L e J. Em D, sua posição superior e tamanho final serão iguais; antes de conhecer suas dimensões, a altura poderá ser zero. A região de compra começa 16 px após a imagem.

CSS: box-sizing consistente; body sem margem; fonte **Arial**, fallback sans-serif; corpo 16 px e line-height 24 px; título 24 px e line-height 30 px; preço 28 px e line-height 34 px; botão com 48 px de altura; espaçamentos em múltiplos de 8 px. Fundo branco, texto #1F2937, botão #14532D e texto branco. Galeria com três colunas de miniaturas de razão 4:3. Não usar animações, transições, sticky, position absolute ou content-visibility nas regiões medidas. O único espaço vazio reservado fora do hero é a linha de status, idêntica em todas as condições.

Não separar título, preço ou botão do fluxo normal. Esses elementos precisam poder se deslocar quando a imagem ganha altura em D. Depois da carga completa, caixas correspondentes das quatro páginas devem coincidir dentro de 1 px.

### A.3 Recursos e orçamento

| Recurso     | Especificação                                                                                                                                         | Orçamento de tamanho                                    |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Hero        | Um JPEG baseline, 1200 × 900 px, sRGB, sem EXIF; foto ou fotografia de produto com licença compatível, mochila ocupando parcela substancial do quadro | Referência aproximada de 100–300 KiB; limite de 400 KiB |
| Secundárias | Três JPEG baseline, 600 × 450 px, sRGB, sem EXIF; mesma mochila em vistas diferentes ou recortes da mesma foto                                        | Aproximadamente 20–80 KiB cada; limite de 100 KiB cada  |
| HTML        | Conteúdo acima, sem dados volumosos embutidos                                                                                                         | Até 20 KiB não comprimidos                              |
| CSS         | Um arquivo externo; apenas regras usadas pelo layout                                                                                                  | Até 12 KiB não comprimidos                              |
| JavaScript  | Um arquivo externo com as funções de E                                                                                                                | Até 12 KiB não comprimidos; sem tamanho mínimo          |
| Fontes      | Arial do sistema                                                                                                                                      | Zero arquivos de fonte                                  |

KiB = 1024 bytes. Os valores aproximados não são metas de peso mínimo. Não inserir padding, metadados ou código para atingir uma faixa. Para preparar imagens, usar qualidade JPEG 82 e os mesmos parâmetros para todas; se o limite máximo não for atendido, registrar a necessidade de emenda, sem testar encoders ou qualidade em busca de efeito maior. Fixar a versão do encoder no manifesto de recursos.

A seleção estética do arquivo de origem pode ocorrer na implementação, antes de qualquer auditoria de desempenho: deve atender ao produto, licença, razão e orçamento definidos. Guardar fonte, licença, original e derivados. Não escolher entre fotografias com base em diferenças de LCP ou CLS. Uma vez escolhido o conjunto inicial, não trocar arquivos por efeitos pequenos.

Todas as secundárias terão width/height corretos, loading eager, fetchpriority low e decoding auto, inclusive quando estiverem abaixo da dobra. Essa escolha fixa a demanda de recursos e evita que o deslocamento em D altere quais imagens cruzam o limiar de lazy loading. É uma decisão experimental, não recomendação geral para lojas.

### A.4 Invariantes

Devem ser idênticos: texto, DOM salvo os atributos previstos, ordem, acessibilidade, recursos e respectivos URLs, CSS, fonte, JavaScript, dados internos, estado funcional inicial, cookies, cabeçalhos salvo Content-Length e metadados inevitáveis, origem, protocolo e layout final. Não igualar artificialmente os bytes do HTML: a pequena diferença causada pelos próprios atributos pertence ao tratamento. Recursos compartilhados devem ter hashes exatamente iguais.

## B. Tratamentos e verificação automática

| Condição | Hero loading | width/height no hero | Script no head        | Desfecho primário do contraste |
| -------- | ------------ | -------------------- | --------------------- | ------------------------------ |
| R        | eager        | 1200 e 900           | defer                 | Referência compartilhada       |
| L        | lazy         | 1200 e 900           | defer                 | LCP: R − L                     |
| D        | eager        | Ambos ausentes       | defer                 | CLS: R − D                     |
| J        | eager        | 1200 e 900           | Sem defer e sem async | FCP: R − J                     |

Em todos: hero com fetchpriority auto, decoding auto, src direto no HTML inicial; ausência de srcset/sizes, preload, prefetch, preconnect e Early Hints. Script clássico, sem type module e sem async, localizado depois do link do CSS no head. Não mudar essa ordem entre condições.

**Mecanismos esperados:** L modifica a elegibilidade temporal da solicitação do hero; D modifica a reserva geométrica antes de conhecer dimensões intrínsecas; J modifica a dependência do parser em relação ao carregamento/execução do script.

**Secundários:** L: CLS, Score e FCP; D: LCP, Score e FCP; J: LCP, CLS e Score. TBT e Speed Index são diagnósticos em todos. Não haverá testes confirmatórios adicionais para esses desfechos.

As quatro páginas devem ser geradas antecipadamente de **um único template** e de um manifesto declarativo com os três parâmetros, sem lógica de variante no JavaScript enviado ao navegador. Cada contraste possui uma lista fechada de diferenças autorizadas:

- R/L: apenas o valor de loading do `#product-hero`.
- R/D: apenas presença/ausência de width e height do `#product-hero`.
- R/J: apenas presença/ausência de defer do script externo.

O validador deve comparar os HTMLs por árvore sintática preservando texto e ordem; normalizar somente esses atributos autorizados e exigir igualdade de todo o restante. Além disso, comparar SHA-256 dos recursos, cabeçalhos esperados e manifestos de build. Não basta comparar screenshots.

Em uma verificação funcional separada, testar em todas as variantes: quantidade 1, depois 2; cor Cinza; adicionar ao carrinho; contador resultante 2; mesma mensagem; abertura do details; clique em miniatura e troca da foto. O DOM final deve ser equivalente após normalizar apenas os atributos experimentais. Durante auditorias não executar esses cliques.

## C. Experimento L — lazy versus eager

O arquivo, resolução, geometria, alt, estilos, prioridade, decoding e posição do hero serão exatamente os mesmos. A imagem inicial deve ser a maior imagem visível; nenhum bloco de texto deve ocupar área próxima à sua área exibida. Não usar imagem de fundo CSS, placeholder, blur ou ocultação.

**Não é possível ordenar ao navegador que um elemento seja sempre o LCP.** O protocolo garante elegibilidade por construção e verifica a identidade observada. A documentação define candidatos e critérios próprios do navegador; identidade final e tamanho precisam ser registrados. Base D: [Largest Contentful Paint](https://web.dev/articles/lcp).

No piloto, R, L e J devem ter o hero como LCP final em pelo menos **10 de 12 execuções válidas de cada condição**. Esse é um critério de adequação do estímulo, não de melhoria. D não tem esse requisito porque seu desfecho primário é CLS. Se o critério falhar, verificar implementação, geometria e classificação do navegador. Corrigir desvios do documento; se a página estiver correta e ainda não atender, registrar impedimento de adequação e propor emenda antes do congelamento. Não selecionar as dez melhores execuções.

Na coleta principal, qualquer troca legítima de candidato é preservada: a análise continua sendo do LCP da página. A fração de hero-LCP é descrita por condição, sem reanálise confirmatória restrita às execuções favoráveis.

Fetchpriority será auto; não haverá preload; dimensões estarão presentes em R/L. Novo navegador e perfil em cada execução, com cache vazio e política no-store. Registrar request start, response start/end e prioridade inicial/final do hero quando expostas no log de rede.

Lazy pode apresentar ganho nulo ou muito pequeno, pois a imagem já está visível e o navegador possui heurísticas próprias. O piloto está operacional se o atributo correto foi entregue, o hero carregou, a mensuração está íntegra e o estímulo atende ao critério de identidade, **independentemente do sinal ou magnitude de R − L**. Base D: [lazy loading nativo](https://web.dev/articles/browser-level-image-lazy-loading).

## D. Experimento D — reserva de espaço

R, L e J: atributos width 1200 e height 900; CSS comum com largura de 100% da coluna e altura automática. D: retirar ambos os atributos; conservar exatamente o mesmo CSS e arquivo. O hero será display block, sem altura fixa, aspect-ratio explícito, min-height, placeholder, pseudo-elemento de proporção ou contêiner que reserve altura. width/height do HTML permitem antecipar a proporção mesmo com tamanho responsivo. Base D: [imagens responsivas](https://web.dev/learn/design/responsive-images).

**Teste de implementação fora das medições:** executar uma navegação de QA em R e D suspendendo a solicitação do hero em ambas, por interceptação de rede. Mantê-la pendente, sem abortar, devolver erro ou criar uma imagem quebrada. Não aguardar load, pois a solicitação permanece pendente. Após aplicar o CSS, exigir altura do hero 285 ± 1 px em R e 0 ± 1 px em D; exigir diferença correspondente na posição do bloco de compra. Depois liberar a solicitação e exigir geometria final equivalente. Essas navegações não são auditorias, não entram no piloto/dataset analítico e nunca usam a suspensão para estimar CLS.

Durante auditorias, todas as respostas serão servidas imediatamente, sem atrasos exclusivos. O CLS poderá acontecer quando o navegador conhecer as dimensões, inclusive antes do fim do download, ou poderá ser zero se a informação chegar antes da primeira pintura relevante.

Preservar eventos LayoutShift, timestamps, score de cada evento, informação de entrada recente, retângulos e identificadores dos nós deslocados quando disponíveis. Preservar a sequência de candidatos LCP, rede e filmstrip. O CLS oficial vem do Lighthouse; não substituir pela soma simples de todos os eventos, pois sua agregação usa janelas de sessão. Base D: [definição de CLS](https://web.dev/articles/cls).

O diagnóstico automático deve classificar `hero_cls_evidence` como:

- `none`: nenhum layout shift elegível observado;
- `compatible`: o insight de causas do CLS da versão fixada aponta o hero sem dimensões, e há nós deslocados no bloco de compra/descrição coerentes com sua expansão;
- `ambiguous`: existem deslocamentos, mas os artefatos não permitem essa associação;
- `unavailable`: diagnóstico não extraível, com causa técnica registrada.

Não concluir que um nó deslocado é a causa: ele pode ser a vítima. Não exigir coincidência com responseEnd. Inspecionar visualmente todos os traces de D e seus pares R no piloto; registrar, por bloco, se a expansão do hero explica o movimento, se há outra causa ou se não é possível atribuir. A intervenção isolada fundamenta o efeito causal global; o trace sustenta a explicação do mecanismo, não funciona como prova automática infalível de causalidade por evento. Base D: [diagnóstico de causas de layout shift](https://developer.chrome.com/docs/performance/insights/cls-culprit).

**Se R e D produzirem CLS zero:** executar o QA geométrico e revisar janela/trace. Se houver erro, corrigir e repetir o piloto final. Se a reserva estiver realmente diferente e a mensuração correta, manter o experimento com resultado operacional “sem deslocamento observado”. Não aumentar a imagem, injetar conteúdo, atrasar respostas, trocar rede ou alterar CSS para obter CLS. Registrar possível efeito de piso; aplicar a regra de N e manter a hipótese planejada.

## E. Experimento J — script próprio

Um único `product.js`, clássico e externo, deve fornecer:

1. Delegação de eventos para trocar o src e alt do hero ao clicar em uma das três miniaturas.
2. Validação da quantidade inteira entre 1 e 5 e seleção da cor.
3. Carrinho demonstrativo em memória: somar quantidade, calcular subtotal em centavos e exibir mensagem na área de status.
4. Atualização do contador textual do carrinho após clique.

O script deve conter somente funções necessárias, dados do produto e registros mínimos de diagnóstico. Não usar bibliotecas, fetch, armazenamento persistente, preload programático, geração de catálogo, trabalho repetitivo sem função, esperas, temporizadores ou dependências externas. Não impor peso mínimo. Uma implementação de poucos KiB é aceitável; o mecanismo medido inclui a dependência de rede criada pelo script externo, não apenas custo de CPU.

A avaliação inicial apenas define funções, estado e listener de inicialização. Se o documento ainda estiver sendo processado, aguardar DOMContentLoaded por evento; caso contrário, inicializar imediatamente. A inicialização anexa listeners e valida referências, mas **não modifica texto, atributos de imagem, geometria ou classes** no carregamento sem interação. Deve executar exatamente uma vez. Essa mesma lógica serve nos modos síncrono e defer.

São permitidas três marcas User Timing idênticas em todas as condições: início e fim da avaliação do arquivo e conclusão da inicialização. Não adicionar observers de métricas ao aplicativo: usar os artefatos do Lighthouse. Estado interno de prontidão pode ser inspecionado somente após o encerramento da captura.

R e J devem receber os mesmos bytes e SHA-256 de product.js; mesma posição no head; mesma ordem relativa ao CSS. Não mover script para o fim do body nem combinar defer com async. O momento de disponibilidade da função é parte do tratamento, mas o resultado funcional deve ser equivalente no QA.

Medir FCP como primário. Registrar LCP, CLS, Score, TBT, solicitação/avaliação do script, DOMContentLoaded e marca de inicialização. Não exigir TBT menor: defer não elimina o trabalho e a janela de contabilização de TBT começa após FCP. Base D: [TBT](https://web.dev/articles/tbt).

## F. Lighthouse e versões

### F.1 Ferramentas fixadas

| Item        | Requisito                                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------- |
| Lighthouse  | **13.4.1**, dependência local com lockfile; não usar instalação global nem latest                              |
| Chrome      | **Chrome for Testing 153.0.8010.36, win64**, binário completo em modo headless, sem usar chrome-headless-shell |
| Node.js     | **22.19.0**                                                                                                    |
| Python      | **3.13.7**                                                                                                     |
| Estatística | **NumPy 2.3.3 e SciPy 1.16.2**; dependências fixadas com hashes quando disponíveis                             |
| SO          | Windows x64 da máquina do pesquisador; edição/build, CPU, RAM e plano de energia preenchidos no manifesto      |

As versões de Lighthouse e Chrome foram verificadas no [release 13.4.1](https://github.com/GoogleChrome/lighthouse/releases/tag/v13.4.1) e no [catálogo oficial Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) em 13/09/2026. Disponibilidade não equivale a compatibilidade já testada: a combinação deve passar no smoke test antes do piloto. Chrome for Testing permite fixar o executável sem atualização automática. Base D: [Chrome for Testing](https://developer.chrome.com/docs/automation-and-testing/chrome-for-testing). Node 22.19.0 atende à exigência publicada do Lighthouse. [Manifesto do Lighthouse](https://raw.githubusercontent.com/GoogleChrome/lighthouse/v13.4.1/package.json), [Node 22.19.0](https://nodejs.org/en/blog/release/v22.19.0), [Python 3.13.7](https://www.python.org/downloads/release/python-3137/).

Se uma versão não estiver disponível/compatível, não substituir silenciosamente. Registrar impedimento e emenda técnica, realizar novamente smoke tests e piloto antes do congelamento. O agente pode escolher detalhes internos que não alterem o método, mas não versões alternativas sem registrar a mudança.

### F.2 Configuração única de medição

Lighthouse deve ser chamado pela **CLI**, por um orquestrador, com configuração única versionada. O orquestrador abre previamente um Chrome isolado, fornece sua porta de depuração à CLI, aguarda sua conclusão, coleta verificação pós-auditoria e encerra esse Chrome. Não executar auditoria pela UI do DevTools nem pelo PageSpeed Insights.

| Parâmetro                                     | Valor fixo                                                                                                                        |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Modo                                          | Navigation; navegação inicial completa                                                                                            |
| Categorias                                    | Apenas performance; todos os audits dessa categoria, sem lista seletiva de métricas                                               |
| Form factor                                   | mobile                                                                                                                            |
| Viewport                                      | 412 × 823 pixels CSS                                                                                                              |
| DPR                                           | 1,75                                                                                                                              |
| Screen emulation                              | Habilitada, mobile true                                                                                                           |
| User agent                                    | Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Mobile Safari/537.36 |
| Locale do relatório                           | en-US; página em pt-BR                                                                                                            |
| Throttling                                    | **devtools**, aplicado durante a navegação                                                                                        |
| CPU slowdown                                  | 4 vezes; fator relativo à máquina, não promessa de equivalência a celular específico                                              |
| requestLatencyMs                              | 562,5 ms                                                                                                                          |
| downloadThroughputKbps                        | 1474,56                                                                                                                           |
| uploadThroughputKbps                          | 675                                                                                                                               |
| Perda de pacotes adicional                    | Não introduzir                                                                                                                    |
| maxWaitForFcp                                 | 30.000 ms                                                                                                                         |
| maxWaitForLoad                                | 45.000 ms                                                                                                                         |
| pauseAfterFcpMs / pauseAfterLoadMs            | 5.250 / 5.250 ms                                                                                                                  |
| networkQuietThresholdMs / cpuQuietThresholdMs | 5.250 / 5.250 ms                                                                                                                  |
| Timeout externo do processo CLI               | 120 s                                                                                                                             |
| Storage reset                                 | Habilitado; perfil novo independentemente desse reset                                                                             |
| Screenshot de página inteira                  | Desabilitada; manter filmstrip nativo                                                                                             |
| Formatos                                      | JSON LHR e HTML; trace JSON e DevTools log JSON obrigatórios                                                                      |

Os valores de rede são parâmetros de limitação por requisição. Não chamar 562,5 ms de RTT real nem apresentar loopback como rede móvel física. Não aplicar limitação simultânea pelo SO, proxy ou outro navegador. Campos de simulação que apareçam nos defaults devem ser preservados no registro da configuração resolvida, mas não apresentados como parâmetros ativos do modo devtools.

A escolha de limitação aplicada prioriza observar eventos sob a restrição. Simulated é mais rápido e pode reduzir variabilidade, mas estima outra condição a partir da navegação capturada; não é o modo deste estudo. DevTools também é aproximação, sobretudo para rede. Base D: [throttling](https://github.com/GoogleChrome/lighthouse/blob/v13.4.1/docs/throttling.md). Tempos de espera são explicitados para não depender de mudanças futuras dos [defaults](https://raw.githubusercontent.com/GoogleChrome/lighthouse/v13.4.1/core/config/constants.js).

Salvar a configuração efetivamente resolvida e todos os argumentos de execução, não só a configuração pretendida. A CLI oferece preservação de trace e log por save-assets. Base D: [opções da CLI na versão fixada](https://raw.githubusercontent.com/GoogleChrome/lighthouse/v13.4.1/cli/cli-flags.js).

### F.3 Métricas e diagnósticos

Fonte de verdade: numericValue dos audits largest-contentful-paint, cumulative-layout-shift, first-contentful-paint, total-blocking-time e speed-index; Score = 100 × categories.performance.score, sem arredondar na base. Conservar também score original 0–1. Pesos da versão 13.4.1: FCP 10, LCP 25, TBT 30, CLS 25, Speed Index 10. Base D: [configuração 13.4.1](https://raw.githubusercontent.com/GoogleChrome/lighthouse/v13.4.1/core/config/default-config.js).

Registrar adicionalmente: TTFB do documento, DOMContentLoaded e load, início/fim da captura, duração observada, requests e bytes transferidos, sequência LCP, identidade/URL/área do LCP final, eventos LayoutShift, prioridades e tempos do hero e script, tarefas longas e tempo de avaliação do script quando extraíveis, benchmarkIndex, warnings e código de saída. Guardar integralmente insights de LCP discovery/breakdown, CLS culprits e render blocking.

Não reconstruir LCP/CLS com fórmulas diferentes para substituir resultados do Lighthouse. Não transformar diagnóstico indisponível em zero. INP não será desfecho: não haverá interações na auditoria. TBT não é equivalente a INP. Score não é confirmação independente de suas métricas componentes.

## G. Ambiente e reset

Servidor próprio mínimo em Node, na mesma máquina, **HTTP/1.1 em http://127.0.0.1:4173**, acessível apenas por loopback. Origem fixa; se a porta estiver ocupada, parar com erro, sem escolher outra silenciosamente. Não usar file://, TLS, proxy, CDN, Vite dev server, hot reload ou renderização sob demanda.

URLs das páginas: /R.html, /L.html, /D.html e /J.html. Recursos compartilhados em /assets/. As rotas de documento possuem o mesmo comprimento. Os quatro HTMLs são materializados antes da coleta; o servidor carrega recursos em memória no início da sessão. Não haverá alternância de conteúdo na mesma URL, nem cookie de tratamento ou query string por execução.

Cache-Control no-store para todos os recursos, sem ETag/Last-Modified e sem respostas 304. HTML, CSS e JS devem usar gzip pré-gerado, nível 6; JPEG sem compressão HTTP adicional. Registrar bytes comprimidos e não comprimidos. Não comprimir sob demanda. Protocolos e compressão são condições do experimento, não fatores. Conexões HTTP podem ser reutilizadas dentro da navegação; entre auditorias, o processo novo do Chrome elimina a reutilização pelo navegador. O servidor e seu estado de memória permanecem estáveis.

Sem service worker, localStorage, sessionStorage, IndexedDB, cookies, A/B externo, consent manager ou chamadas externas. Conexão à internet pode ser desligada depois de instalar dependências. Não desativar antivírus nem proteções do SO; registrar presença e manter configuração constante.

Máquina conectada à tomada; modo Windows “Melhor desempenho”, ou nome exato equivalente existente, fixado no manifesto. Não usar economia de bateria. Fechar jogos, IDE, sincronização em nuvem e outros navegadores durante coleta. Não mudar resolução do sistema ou executar tarefas pesadas. Registrar plano de energia, fonte de alimentação e processos concorrentes antes da sessão.

**Sessão:** no máximo 10 tentativas de bloco principal; depois, intervalo mínimo de 10 minutos e nova preparação. Piloto: no máximo seis tentativas por sessão; são duas sessões se não houver falhas. Após reiniciar equipamento, aguardar ao menos cinco minutos sem uso pesado. Começar cada sessão com quatro auditorias de aquecimento, uma por condição, ordem fixa R–L–D–J; são registradas como warmup e nunca entram na análise nem no cálculo de N. Cada sessão pode ser encerrada antes do limite por impedimento operacional; isso deve ser registrado. O teto de aquecimentos principal continua sendo 52, mesmo com sessões antecipadamente encerradas; se ele for atingido, não abrir outra sessão sem emenda de viabilidade.

**Entre auditorias:** encerrar o Chrome e a CLI da execução, confirmar término dos processos filhos, aguardar pelo menos 30 s; nos 20 s finais desse intervalo observar CPU total a cada segundo. Liberar a próxima execução apenas se a média for inferior a 10% e nenhuma amostra ultrapassar 25%. Se não passar, aguardar em janelas de 20 s, até cinco minutos; persistência encerra a sessão antes da próxima tentativa. A regra usa estado anterior à auditoria, nunca o resultado de performance. Durante a captura não fazer monitoramento pesado; apenas relógio, estado de energia/suspensão e logs mínimos do orquestrador.

Temperatura de CPU, ambiente e frequência podem ser registradas se o sensor já estiver disponível; ausência vira null com motivo. Temperatura não será limiar de exclusão, porque sensores e limites variam por máquina. Aquecimento é mitigado por intervalos, sessões, energia constante e randomização, não declarado como totalmente eliminado. Não excluir benchmarkIndex baixo ou uma execução lenta presumindo calor.

**Reset de cada execução:** criar diretório de perfil novo, vazio e exclusivo; iniciar binário fixado sem extensões e em about:blank; fornecer porta de depuração local efêmera à CLI; aplicar configuração; navegar uma vez para a condição planejada. Não fazer pré-navegação da página de tratamento. Após a captura, ler estado final/DOM para QA sem cliques, gravar sidecar e encerrar tudo. Diretórios de perfil podem ser removidos depois de preservar artefatos e metadados; nunca reutilizados. O diretório descartável deve estar dentro da pasta temporária exclusiva do experimento.

Variabilidade de hardware, competição por recursos e navegador não desaparece completamente. Base D: [variabilidade do Lighthouse](https://github.com/GoogleChrome/lighthouse/blob/v13.4.1/docs/variability.md).

## H. Randomização, blocos e falhas

Uma **oportunidade de execução** é uma navegação com navegador novo em uma posição cronológica. Um **bloco** é uma sequência próxima de quatro oportunidades, recebendo R, L, D e J exatamente uma vez. O bloco é a unidade de pareamento/re-amostragem; a página não se transforma em quatro sites independentes.

Gerar uniformemente uma das 24 permutações por bloco, independentemente entre blocos. Não impor balanceamento posterior, alternância manual ou reordenamento por conveniência. Usar NumPy Generator PCG64, versão fixada. Gerar todos os índices antes da etapa e salvar a lista materializada; a lista salva é a autoridade da execução. Base M aplicada ao princípio D de [blocos randomizados do NIST](https://www.itl.nist.gov/div898/handbook/pri/section3/pri332.htm).

Seeds fixas, em fluxos separados:

| Uso                               | Seed                                 |
| --------------------------------- | ------------------------------------ |
| Ordem de piloto e suas reposições | 2026091301                           |
| Ordem principal e suas reposições | 2026091302                           |
| Planejamento de precisão          | 2026091303                           |
| Permutação H1 / H2 / H3           | 2026091304 / 2026091305 / 2026091306 |
| Bootstrap final comum             | 2026091307                           |

Para cada etapa, enumerar as permutações lexicograficamente sobre [R,L,D,J] na ordem de rótulos declarada e sortear um inteiro entre 0 e 23. Salvar permutation_index e os quatro rótulos: isso elimina ambiguidade entre bibliotecas. Piloto: gerar 24 tentativas possíveis; principal: gerar 125, usar as primeiras necessárias até N blocos completos ou teto. Se um bloco falhar, a próxima tentativa utiliza a próxima permutação já salva, sem ressorteio seletivo. Reposição recebe novo attempt_block_id e referência ao bloco malsucedido; não apagar seu histórico.

Se uma auditoria falhar, interromper esse bloco e marcar posições restantes como not_run. As auditorias anteriores, mesmo válidas, permanecem arquivadas, mas o bloco inteiro fica fora da análise confirmatória. Depois de resolver a falha transitória, iniciar um novo bloco completo. Nunca substituir apenas um valor isolado de um bloco antigo por uma execução distante no tempo.

Falhas podem ser causadas pelo tratamento; repetir apenas sucessos pode selecionar resultados. Portanto, reportar falhas por condição/motivo, com número de tentativas efetivamente iniciadas como denominador. Pausar a etapa se houver três blocos inválidos consecutivos, três falhas do mesmo motivo na mesma condição ou mais de 10% de blocos inválidos após pelo menos 20 tentativas. Falha funcional determinística ou incompatibilidade de tratamento exige revisão, não repetição até passar. Coleta interrompida não será declarada concluída nem analisada como confirmação sem registrar a limitação de seleção.

## I. Piloto metodológico

Objetivo: validar implementação, estímulo, operação e dispersão; não selecionar hipóteses por resultado.

**Quantidade:** 12 blocos completos, 48 auditorias válidas, aproximadamente a proposta inicial de dez por condição. Por versão candidata, limite de 24 tentativas de bloco, até 96 auditorias de tentativa. Se houver correção, os dados da versão anterior são arquivados, e o piloto usado para N deve conter 12 blocos da implementação final. A v1.0 permite apenas um reinício integral do piloto por correção de conformidade: no máximo 48 tentativas/192 auditorias de tentativa somando as duas versões e, separadamente, 32 aquecimentos. Necessidade de outro reinício ou de ultrapassar esses tetos exige emenda registrada e reavaliação de viabilidade. O mesmo calendário do piloto pode ser reutilizado após reinício porque a fase não é confirmatória, mas deve receber novo identificador de versão.

**Examinar sem testes confirmatórios:** pontos por condição; mediana, média, IQR e desvio-padrão; diferenças por bloco; métricas e diferenças ao longo do tempo e por posição; taxas de falha; frequência do hero como LCP; waterfall; filmstrip e eventos LayoutShift; distribuição do tempo de script. Não usar barras sem pontos individuais nem apenas a melhor execução.

**Critérios objetivos para aprovação operacional:**

- 12 blocos finais completos, todos com seis métricas e arquivos obrigatórios íntegros.
- Zero divergência de versão, configuração, hashes, atributos e lista de recursos esperados.
- QA geométrico com e sem imagem satisfatório; QA funcional nas quatro condições satisfatório.
- Geometria final e conteúdo equivalentes; ausência de rolagem/interação durante captura.
- Hero com LCP final em pelo menos 10/12 execuções por condição R, L e J, conforme C.
- Script avaliado e inicializado exatamente uma vez em todas as condições.
- Logs comprovam recursos locais e aplicação da configuração de throttling; um smoke test deve confirmar que métricas não foram produzidas pelo modo simulated.
- Parser de artefatos validado contra ao menos um trace de cada condição; revisão de todos os pares D/R do piloto.
- Sem falha recorrente que ative os critérios de pausa de H.

O piloto pode ser aprovado com diferenças próximas de zero, Score igual a 100 ou CLS zero. Não é exigido valor mínimo de atraso, deslocamento ou TBT.

**Mudanças permitidas antes de congelar:** corrigir bug funcional, recurso faltante, atributo incorreto, dimensão fora da especificação, CSS que reserva espaço indevidamente, erro do extrator ou divergência entre configuração pretendida e efetiva. Documentar motivo e evidência sem utilizar p-valores.

**Mudanças não permitidas como ajuste automático:** aumentar script/imagens, introduzir espera, alterar rede/CPU, substituir intervenção, trocar desfecho, escolher apenas execuções do hero ou excluir outlier para “melhorar o experimento”. Se o problema for de desenho e não de conformidade, propor v1.1 antes de prosseguir; não decidir por conta própria.

## J. Tamanho da coleta por precisão

Escolha principal: **planejamento aproximado de precisão da diferença média pareada**, sem alegar poder de 80% para o teste de randomização. O efeito real ainda é desconhecido; prever poder a partir do efeito estimado em um piloto pequeno seria instável.

Metas M de meia largura do IC marginal de 95%:

| Contraste primário | Meta h |
| ------------------ | ------ |
| R − L em LCP       | 100 ms |
| R − D em CLS       | 0,01   |
| R − J em FCP       | 100 ms |

Essas metas indicam resolução desejada para relatar o efeito; não são limiares oficiais de experiência, equivalência ou relevância para usuários.

Regra fechada:

1. Para cada contraste, calcular as 12 diferenças pareadas e seu desvio-padrão amostral s, com denominador n−1.
2. Gerar 10.000 reamostragens de 12 **blocos inteiros**, com reposição e índices comuns aos três contrastes. Calcular o desvio-padrão das diferenças em cada uma.
3. Definir s_planejamento = máximo entre s observado e o percentil 90 desses desvios-padrão bootstrap. Percentis usam interpolação linear. É uma margem prudencial heurística, não limite superior garantido de confiança.
4. Para cada contraste, encontrar o menor inteiro n ≥ 30 que satisfaça t(0,975; n−1) × s_planejamento / raiz(n) ≤ h. Procurar até n = 10.000; se não houver solução, marcar requisito acima de 10.000.
5. Tomar o maior n dos três, arredondar para cima ao próximo múltiplo de dez e aplicar piso 30 e teto **100 blocos**.
6. Se algum requisito exceder 100, coletar 100 blocos e declarar antecipadamente que a meta de precisão pode não ser atingida. Não modificar a meta depois de ver os resultados.

A expressão t × s/raiz(n) deriva do planejamento usual do intervalo para média; aqui é aplicada às diferenças pareadas como aproximação. O IC principal final será bootstrap, portanto essa regra não promete sua largura exata. Base D: [NIST: Confidence Limits for the Mean](https://www.itl.nist.gov/div898/handbook/eda/section3/eda352.htm).

Se todas as diferenças de um contraste forem zero no piloto, não inferir variância populacional zero. Marcar degenerate_pilot, não usar esse contraste para reduzir N abaixo de 30 e conservar o contraste na análise. Se os três forem degenerados, N = 30, como observação limitada, sem promessa de precisão sobre eventos raros.

Salvar cálculo, dispersões, metas, N requerido e N final antes de gerar relatórios da coleta principal. Não incorporar piloto à amostra confirmatória, não atualizar N com dados principais e não interromper por significância ou ausência dela.

**Teto principal:** 100 blocos completos = 400 auditorias válidas; no máximo 125 tentativas de bloco = 500 auditorias de tentativa. Aquecimento: quatro por sessão de até dez tentativas, no máximo 52 se forem necessárias 13 sessões. Tentativas parciais contam para o teto. Atingir teto de tentativas sem N completo encerra a coleta como incompleta; apresentar dados disponíveis com essa limitação, sem aumentar teto.

## K. Hipóteses formais

Seja Y(b,s,v) o resultado potencial na oportunidade s do bloco b se recebesse a condição v. As condições de máquina e protocolo definem a população operacional de repetições; não uma população de sites.

| Hipótese | Nula forte usada no teste                           | Alternativa formal                     | Direção esperada e estimativa                               |
| -------- | --------------------------------------------------- | -------------------------------------- | ----------------------------------------------------------- |
| H1       | LCP(b,s,R) = LCP(b,s,L) para todas as oportunidades | Ao menos uma diferença causal não nula | Média de R − L < 0; eager mais rápido                       |
| H2       | CLS(b,s,R) = CLS(b,s,D) para todas as oportunidades | Ao menos uma diferença causal não nula | Média de R − D < 0; menor deslocamento com reserva          |
| H3       | FCP(b,s,R) = FCP(b,s,J) para todas as oportunidades | Ao menos uma diferença causal não nula | Média de R − J < 0; primeira exibição mais rápida com defer |

Os três testes serão **bilaterais**, apesar da expectativa direcional, para permitir registrar piora. Não confundir alternativa bilateral com comprovação de melhoria: reportar sinal e IC. Não rejeitar a nula não prova igualdade, equivalência nem ausência de efeitos raros.

Alpha familiar = 0,05. Aplicar Holm exclusivamente aos três p-valores primários. Score, TBT, Speed Index e demais contrastes de métricas não recebem hipóteses confirmatórias adicionais.

## L. Plano estatístico

### L.1 Estimativas e unidade

Para cada bloco válido b e variante V, diferença d(b,V,m) = Y(b,R,m) − Y(b,V,m). Calcular usando números brutos, antes de arredondar. Para LCP, FCP, TBT e Speed Index: milissegundos; CLS: sem unidade; Score: pontos na escala 0–100. Negativo favorece R nas métricas de tempo e CLS; positivo favorece R no Score.

Estimativa principal: média aritmética das diferenças por bloco. Não calcular diferença entre “melhores runs”. Para cada condição, apresentar média, mediana, desvio-padrão e IQR. Para cada contraste, apresentar média das diferenças e mediana das diferenças; esta última não é necessariamente igual à diferença de medianas marginais.

A média expressa custo médio nas repetições e inclui episódios lentos legítimos. A mediana descreve o comportamento típico e a assimetria. O efeito absoluto na unidade original é o tamanho de efeito principal; não exigir Cohen d. Percentual exploratório só para tempos com média da variante > 0: 100 × (média R − média V) / média V, claramente identificado. Não apresentar redução percentual de CLS com referência zero nem confundir pontos de Score com porcentagem de velocidade.

### L.2 Teste de randomização pareado

Para cada contraste primário, fixar quais duas posições daquele bloco receberam R e V e condicionar nas posições das outras duas condições. Sob a nula forte, os rótulos R/V podem ser trocados entre essas duas posições com probabilidade 1/2. A permutação equivale a multiplicar cada diferença por +1 ou −1 independentemente entre blocos. Ela **não troca observações entre blocos**.

Estatística T = média das diferenças. Gerar **99.999** vetores aleatórios de sinais. Comparar |T permutado| com |T observado|; p = (1 + número de permutações tão ou mais extremas)/(99.999 + 1). Contar empates como extremos, usando tolerância numérica de 100 × epsilon de float64 × máximo(1, |T observado|) na unidade da estatística. Se T observado for zero, p = 1. Preservar zeros e empates, sem jitter. Não usar automaticamente a convenção bilateral de outra função se ela diferir desta definição.

O fundamento é a randomização das posições, sob ausência de interferência/carryover entre auditorias e sem seleção de blocos dependente do resultado. O teste não depende de assumir normalidade. A validade como teste exato refere-se à nula forte e ao esquema ideal; o p computado é aproximação Monte Carlo. Não reivindicar exatidão para qualquer nula fraca de média zero. Base A: [Wu e Ding](https://arxiv.org/abs/1809.07419). Base D de implementação: [SciPy permutation_test](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.permutation_test.html), distinguindo troca de amostras pareadas de troca de pareamentos usada em correlação.

Aplicar Holm: ordenar p(1) ≤ p(2) ≤ p(3); p ajustado da posição i = mínimo entre 1 e o máximo acumulado de (3−j+1) × p(j), para j ≤ i. Mapear de volta às hipóteses. Rejeitar quando p ajustado ≤ 0,05. O compartilhamento de R correlaciona contrastes; Holm não exige independência. Base D: [multipletests](https://www.statsmodels.org/stable/generated/statsmodels.stats.multitest.multipletests.html).

### L.3 Intervalos de confiança

Usar **bootstrap percentil com 20.000 reamostragens de blocos completos**, com reposição. Em cada amostra selecionar n blocos e conservar conjuntamente R/L/D/J e todas as métricas. Recalcular a média das diferenças. Percentis 2,5 e 97,5, interpolação linear. Usar os mesmos índices para todos os contrastes e salvar seed/versões.

Os intervalos são **marginais de 95%**, não simultâneos para a família. Não concluir rejeição familiar apenas porque um desses ICs exclui zero. A decisão confirmatória é a de Holm; IC informa magnitude/incerteza. Não são ICs obtidos por inversão do teste de Fisher.

O bootstrap de blocos pressupõe repetições operacionais suficientemente comparáveis e sem dependência serial forte. Os blocos são tratados como unidades de reamostragem, não como garantia de independência física. Traçar diferenças por tempo, posição e sessão; relatar autocorrelação de defasagem 1 quando definida. Se houver dependência forte, reconhecer limitação da cobertura e não trocar de método depois de ver significância. Em caso de falha de estabilização percebida no piloto, corrigir a operação antes do congelamento. Base D: [SciPy bootstrap](https://docs.scipy.org/doc/scipy-1.16.2/reference/generated/scipy.stats.bootstrap.html).

Distribuição degenerada: se todos os valores de diferença coincidirem, registrar intervalo empírico degenerado e flag; não afirmar certeza populacional. Se CLS for zero em todas as condições, informar ausência de deslocamentos observados e limitação para eventos raros; p = 1 para H2.

### L.4 Ausências, extremos e apresentação

Não imputar desfechos. Falta de qualquer uma das seis métricas ou arquivo obrigatório invalida tecnicamente a execução e retira o bloco da análise principal; preservar o registro. Campo diagnóstico opcional indisponível não invalida o bloco e precisa de motivo, nunca zero fictício.

Outliers válidos permanecem, sem corte por IQR, z-score, percentil, Score ou direção. Não winsorizar nem substituir métricas. Gráficos devem mostrar todos os pontos; eventuais escalas logarítmicas precisam ser identificadas e não podem ocultar zeros de CLS.

Entregas analíticas: tabela por condição; tabela dos três contrastes primários com n, média pareada, IC, mediana pareada, p bruto e Holm; tabela de secundários sem testes adicionais; pontos/boxplots; diferenças por bloco e tempo; frequência de candidato LCP; tabela de falhas; exemplos de traces pré-selecionados como o primeiro bloco válido de cada sessão, não os de maior efeito. Disponibilizar todos os traces para inspeção.

## M. Inclusão e exclusão prévias

| Situação                                                                                                         | Regra                                                                    |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Execução planejada, seis métricas válidas, artefatos íntegros e protocolo conforme                               | Incluída se seu bloco estiver completo                                   |
| Erro fatal Lighthouse, saída CLI não zero, crash ou timeout externo                                              | Falha técnica; não converter em Score zero                               |
| Métrica central ausente, NaN/infinita, LCP/FCP não positivos, CLS/TBT/Speed Index negativos ou Score fora de 0–1 | Falha de medição/extração; preservar números originais e investigar      |
| Exceção não tratada de product.js, inicialização ausente/duplicada ou falha funcional verificada                 | Falha da aplicação; investigar antes de repetir                          |
| HTTP do documento diferente de 200; redirect não previsto                                                        | Falha técnica                                                            |
| Hero, CSS, JS ou uma das três imagens esperadas falha ou não conclui até fim da captura                          | Falha técnica; aplicar investigação de falha dependente do tratamento    |
| Recurso diferente do manifesto, hash divergente ou versão/configuração divergente                                | Falha de integridade; interromper sessão                                 |
| Trace/log obrigatório ausente, JSON inválido ou navegação principal não identificável                            | Falha técnica; conservar arquivos parciais                               |
| Detector secundário de causa do CLS indisponível, mas métricas/trace íntegros                                    | Manter; diagnóstico unavailable                                          |
| LCP final é título/outro elemento legítimo, com hero correto carregado                                           | **Manter**, registrar mudança de candidato                               |
| Hero errado, dimensions/src errados, viewport errado                                                             | Falha de implementação, distinta de candidato legítimo                   |
| CPU/benchmarkIndex desfavorável, mas sem evento externo demonstrado                                              | Manter como variação válida                                              |
| Suspensão do SO, desconexão da energia ou alteração de plano registrada durante captura                          | Invalidar por quebra do protocolo                                        |
| Abertura/uso de aplicativo pesado, atualização ou scan com evidência temporal independente                       | Invalidar; anexar evidência e timestamp, nunca inferir apenas da métrica |
| Valor extremo, CLS zero, Score 100, melhoria nula ou piora                                                       | **Manter**                                                               |
| Warmup, QA, piloto, bloco interrompido e auditoria não planejada                                                 | Preservar separados; não integrar amostra principal                      |
| Warnings não fatais do Lighthouse                                                                                | Manter, exceto quando comprovem um critério acima                        |

Erro HTTP incidental de endpoint fora da página não deve ser inventado como causa de exclusão; a lista fechada de recursos da página é validada. Recursos inesperados iniciados pela página indicam não conformidade. Em background do navegador, registrar separadamente e avaliar apenas interferência documentada.

Não usar cutoffs de LCP, CLS ou Score como qualidade de execução. Timeout é limite operacional de medição, não critério para apagar desempenho muito ruim: se reincidir numa condição, o estudo fica bloqueado para conclusão confirmatória de performance até esclarecimento, mantendo falha como resultado de operação.

## N. Dataset e artefatos de reprodução

### N.1 Organização dos dados

Uma linha por **oportunidade planejada**, incluindo not_run, em runs.csv UTF-8 e runs.jsonl. Dicionário de tipos separado, sem depender da inferência de planilha. Datas em ISO 8601 UTC; registrar timezone da máquina no manifesto. CSV usa ponto decimal, vírgula separadora e string vazia para null; JSONL é a representação tipada canônica com null explícito. Não arredondar métricas em nenhum dos dois.

### N.2 Schema de runs

| Campos                                                                                                    | Tipo / regra                                                                                                  |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| schema_version, protocol_version                                                                          | String; inicialmente 1.0                                                                                      |
| study_id, phase                                                                                           | String fixa do estudo; phase em qa, warmup, pilot, main                                                       |
| session_id, planned_block_id, attempt_block_id                                                            | Strings únicas; planned liga reposições ao bloco a completar                                                  |
| replacement_of                                                                                            | ID da tentativa substituída ou null                                                                           |
| run_id, chronological_index                                                                               | String única e inteiro crescente                                                                              |
| position, permutation_index, variant                                                                      | Inteiro 1–4; inteiro 0–23; R/L/D/J                                                                            |
| randomization_seed, rng_algorithm                                                                         | Inteiro e string PCG64                                                                                        |
| started_at_utc, ended_at_utc                                                                              | Timestamp ou null para não iniciado                                                                           |
| requested_url, final_url, origin, document_http_status, protocol                                          | Strings; HTTP status inteiro                                                                                  |
| app_commit, asset_manifest_sha256, config_sha256, environment_id                                          | Strings SHA/IDs para manifestos                                                                               |
| lighthouse_version, chrome_version, node_version, python_version, numpy_version, scipy_version            | Strings completas; as versões analíticas podem ser juntadas pelo manifesto, mas devem constar no export final |
| chrome_binary_sha256, os_build, cpu_model, ram_gib                                                        | Strings e número; podem ser referenciados por environment_id na base normalizada                              |
| form_factor, viewport_width_css, viewport_height_css, dpr, user_agent                                     | String, inteiros, número, string                                                                              |
| throttling_method, cpu_slowdown, request_latency_ms, download_kbps, upload_kbps                           | String devtools e números                                                                                     |
| cache_policy, compression_manifest_id, fresh_profile                                                      | Strings e booleano                                                                                            |
| lcp_ms, cls, performance_score_0_1, performance_score_points                                              | Float64 ou null; CLS sem unidade                                                                              |
| fcp_ms, tbt_ms, speed_index_ms                                                                            | Float64 ou null; seis métricas centrais contando Score uma vez                                                |
| ttfb_ms, dom_content_loaded_ms, load_event_ms                                                             | Float64 relativo à navegação, ou null com motivo                                                              |
| trace_start_ms, trace_end_ms, trace_duration_ms                                                           | Float64; início/fim relativos ao navigationStart principal (início pode ser negativo); duração = fim − início |
| lcp_element_id, lcp_backend_node_id, lcp_resource_url, lcp_area_css_px2                                   | Strings/inteiro/número nullable                                                                               |
| lcp_is_hero, hero_candidate_seen                                                                          | Booleanos nullable; ausência de extração não equivale a false                                                 |
| hero_request_start_ms, hero_response_start_ms, hero_response_end_ms                                       | Números relativos à navegação                                                                                 |
| hero_initial_priority, hero_final_priority                                                                | Enum de prioridade reportada ou null                                                                          |
| hero_transfer_bytes, total_transfer_bytes, page_request_count                                             | Inteiros ou null; explicitar se inclui cabeçalhos no campo derivado                                           |
| script_request_start_ms, script_response_end_ms, script_eval_start_ms, script_eval_end_ms, script_init_ms | Números relativos à navegação ou null                                                                         |
| script_init_count, app_ready, final_dom_check                                                             | Inteiro, booleano, enum pass/fail/unavailable                                                                 |
| layout_shift_event_count, hero_cls_evidence                                                               | Inteiro e enum de D                                                                                           |
| benchmark_index, preflight_cpu_mean_pct, preflight_cpu_max_pct                                            | Números nullable                                                                                              |
| power_connected, power_plan_id, cpu_temp_c, ambient_temp_c                                                | Booleano/string/números; sensores ausentes = null                                                             |
| gap_before_run_s, cli_exit_code, cli_wall_time_s                                                          | Números e inteiro                                                                                             |
| status                                                                                                    | planned, not_run, valid, invalid                                                                              |
| block_status                                                                                              | planned, complete, interrupted, invalid                                                                       |
| primary_included                                                                                          | Booleano, true apenas main + execução válida + bloco completo                                                 |
| failure_code, failure_detail, evidence_path                                                               | Strings nullable; motivo codificado e evidência                                                               |
| warnings, diagnostic_missing_reasons                                                                      | Arrays/objetos no JSONL; serializados como JSON entre aspas no CSV                                            |
| lhr_path, html_report_path, trace_path, devtools_log_path, sidecar_path                                   | Caminhos relativos ao repositório                                                                             |
| artifacts_manifest_path                                                                                   | Manifesto com hashes dos arquivos brutos                                                                      |

Não copiar paths pessoais desnecessários para o dataset público. environment_id permite disponibilizar características técnicas sem nome da conta do sistema. Esse tratamento não muda dados de performance.

### N.3 Tabelas auxiliares

| Arquivo                 | Conteúdo                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| blocks.csv              | IDs, sequência planejada, ordem executada, reposição, status e motivo do bloco               |
| contrasts.csv           | Uma linha por bloco completo × contraste × métrica; valores R/V, diferença e inclusão        |
| resource_requests.jsonl | run_id, URL, tipo, status, initiator, prioridade, timings, cache e bytes                     |
| lcp_candidates.jsonl    | run_id, timestamp, node/URL/área, elegibilidade e sequência observada                        |
| layout_shifts.jsonl     | run_id, evento, timestamp, score, entrada recente, nós/retângulos e janela quando disponível |
| pilot_precision.json    | Dispersões, bootstrap, metas, n requerido, N final e flags de degeneração                    |
| estimates.csv           | Contraste, métrica, n, média/mediana pareada, IC, p e Holm quando aplicável                  |
| deviations.csv          | Data, etapa, desvio, evidência, decisão e eventual emenda                                    |

### N.4 Arquivos preservados

Para toda execução iniciada: JSON LHR, HTML, trace, DevTools log, stdout/stderr, configuração resolvida, metadados, log HTTP relacionado e sidecar pós-captura. Para falhas: tudo que existir, mesmo incompleto. Guardar screenshots/filmstrip incluídos nos artefatos, sem recompactação que prejudique a inspeção. Preservar manifests, hashes, arquivos de origem/derivados das imagens, licença, HTMLs gerados, CSS, JS, lockfiles, versões, sequências sorteadas e parâmetros da análise.

raw é imutável: o processamento escreve apenas em processed/results. Uma correção de extrator não altera raw; recebe versão, relatório de diferenças e execução rastreável. Não guardar apenas os CSVs resumidos.

## O. Arquitetura conceitual do repositório

Raiz futura: **sxo-lab/**. A tabela descreve responsabilidades, não implementa módulos.

| Caminho proposto          | Responsabilidade                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------- |
| app/template/             | Fonte única do HTML e conteúdo fixo                                                 |
| app/assets/originals/     | Originais das imagens e licenças                                                    |
| app/assets/prepared/      | JPEGs finais, CSS e product.js compartilhados                                       |
| app/build/                | Quatro HTMLs materializados e cópias/compressões necessárias, com manifesto         |
| app/server/               | Servidor estático em memória, HTTP/1.1, cabeçalhos e logs                           |
| variants/                 | Manifesto R/L/D/J e lista fechada de diferenças permitidas                          |
| experiment/config/        | Configuração Lighthouse, versões e regras operacionais                              |
| experiment/randomization/ | Seeds e cronogramas materializados, imutáveis por etapa                             |
| experiment/runner/        | Sessões, preflight, processos Chrome/CLI, reset, intervalos e reposições            |
| experiment/validation/    | Integridade, atributos, geometria, equivalência funcional e validação dos artefatos |
| experiment/manifests/     | Ambiente, assets, hashes, protocolo congelado e cálculo de N                        |
| data/raw/                 | Pastas separadas por fase/sessão/tentativa/run; artefatos imutáveis                 |
| data/processed/           | Tabelas tipadas, contrastes e diagnósticos derivados                                |
| analysis/                 | Extração versionada, precisão, randomização, bootstrap e Holm                       |
| results/pilot/            | Relatório operacional e planejamento de N, sem conclusões confirmatórias            |
| results/main/             | Tabelas, gráficos e relatório de resultados/limitações                              |
| docs/                     | Esta especificação, dicionário, instruções, emendas e checklist                     |
| tests/                    | Testes de integridade e análises em dados sintéticos explicitamente identificados   |
| README.md                 | Finalidade, requisitos, preparação, fluxo, limites e como reproduzir                |

Node cuida de build, servidor, CLI e controle de navegador; Python cuida da randomização materializada e análise. Não duplicar geradores independentes de ordem em Node/Python. O runner lê a sequência persistida. Uma biblioteca de automação pode ser usada apenas no controle do Chrome/QA, sem entrar no bundle da página; sua versão precisa ser fixada no lockfile antes do piloto.

Testes de análise devem incluir dados sintéticos com diferença zero, diferença constante, CLS com empates, falha de bloco e contraste com efeito de sinal conhecido. São testes de software, nunca dados experimentais. O teste de permutação deve ser confrontado com enumeração exata em amostra sintética pequena; testar Holm com vetores de p conhecidos. O modo de demonstração não pode escrever em main.

## P. Contribuição e limites causais

**Contribuição tecnológica:** ambiente executável e auditável para gerar variantes controladas, validar diferenças, automatizar coleta em blocos, preservar traces e produzir análises reproduzíveis. Não reivindicar algoritmo de otimização inédito.

**Contribuição científica:** estimativas de efeitos condicionais de três decisões de implementação, com medida de incerteza e evidências dos mecanismos, inclusive em cenários de efeito pequeno, zero ou adverso. Uma contribuição aplicada pode reproduzir mecanismos conhecidos sem apresentar sua confirmação como descoberta universal.

**Conclusão causal admissível:** sob conformidade, randomização e ausência de interferência relevante, atribuir diferenças medidas entre R e cada variante à alteração especificada, nesta página, nestas versões, nesta máquina e nestas condições de navegação inicial. A estimativa diz respeito à política implementada como um todo; não separa seus possíveis caminhos mediadores.

**Não generalizar:** para ranking do Google, conversão, satisfação, comportamento humano, todos os produtos, todos os sites, todos os dispositivos, HTTP/2/3, visitas com cache quente, sessões com rolagem ou interações, ou ambientes com terceiros. Não afirmar que o percentil de repetições laboratoriais representa o percentil 75 de usuários reais. Não somar contrastes nem inferir interações não medidas.

O CLS do Lighthouse cobre a janela capturada, não toda a vida de uso da página. A janela pode terminar em instantes diferentes conforme os critérios fixos de quiescência; registrar sua duração e manter a aplicação sem eventos tardios programados. A fonte de variação temporal é uma limitação reconhecida, não uma diferença a apagar por seleção de runs. Base D: [CLS em laboratório e campo](https://web.dev/articles/optimize-cls).

O piloto SerpApi + PageSpeed anterior permanece como motivação/contexto observacional, separado deste dataset. Suas correlações fracas e diferenças descritivas não são hipóteses causais confirmadas pelo novo experimento. O uso de Core Web Vitals em experiência de busca não autoriza inferir uma relação causal entre este Score de laboratório e posição orgânica. Base D: [Google Search Central](https://developers.google.com/search/docs/appearance/core-web-vitals).

## Q. Checklist de congelamento

O congelamento operacional exige um manifesto datado, associado ao commit e contendo todas as marcas abaixo. Valores ainda desconhecidos devem permanecer explicitamente pendentes; não escrever “congelado” antes de verificá-los.

- [ ] Página, texto, geometria e recursos atendem a A.
- [ ] Fotos, licenças, parâmetros de exportação, bytes efetivos e SHA-256 arquivados.
- [ ] Um único template e um único product.js; comparador aprova somente as diferenças de B.
- [ ] QA funcional e geométrico aprovado nas quatro variantes.
- [ ] Contraste J tem FCP primário; LCP/CLS/Score continuam medidos.
- [ ] Versões exatas e checksums dos executáveis registrados; combinação passou no smoke test.
- [ ] Configuração resolvida confirma devtools, viewport, DPR, CPU, rede e tempos de espera.
- [ ] Máquina, SO, energia, servidor, gzip e cache documentados.
- [ ] Reset de perfil e ausência de processos órfãos verificados.
- [ ] Todos os campos obrigatórios e arquivos brutos validados.
- [ ] Extrator de LCP/CLS revisado contra traces do piloto; diagnósticos indisponíveis identificados.
- [ ] Doze blocos do piloto final aprovados operacionalmente, sem requisito de significância.
- [ ] Problemas corrigidos têm registro; dados antigos permanecem separados.
- [ ] Cálculo de precisão executado e N final entre 30 e 100 registrado antes da coleta principal.
- [ ] Teto de tentativas e regras de pausa habilitados.
- [ ] Seeds e cronograma principal materializado arquivados.
- [ ] Hipóteses, teste bilateral, Holm, bootstrap, unidades e tratamento de zeros fixados.
- [ ] Critérios de falha não utilizam magnitude/sinal das métricas.
- [ ] Testes dos extratores e estatística aprovados com dados sintéticos identificados.
- [ ] Não há decisões metodológicas abertas; eventual mudança necessária recebeu emenda.

## R. Instruções para o Codex

1. Implementar este documento como especificação normativa, preservando seus parâmetros. Não criar novos fatores, pacotes de otimização ou comparações CSR/SSR.
2. Criar sxo-lab no workspace; tratar sources/ como referência somente leitura. Não modificar arquivos sincronizados do projeto.
3. Construir a página estática e o conjunto de recursos antes de executar benchmarks. Registrar a origem/licença das imagens e congelar sua escolha sem comparar efeitos de performance.
4. Gerar R/L/D/J do mesmo template, com mudanças exclusivamente previstas em B. Usar exatamente os mesmos arquivos CSS, JS e imagens em todas as condições.
5. Implementar o script funcional mínimo de E. Não inflar arquivo, criar catálogo artificial ou executar trabalho sem função para intensificar efeito.
6. Implementar primeiro os validadores de diferença, geometria, equivalência funcional, recursos e versões. Corrigir não conformidades antes de medir.
7. Preparar ferramentas nas versões de F. Qualquer indisponibilidade ou incompatibilidade deve produzir relatório de impedimento e proposta de emenda, sem substituição silenciosa.
8. Implementar servidor, gzip pré-gerado, cache no-store, origem fixa, Chrome novo por execução, chamada CLI e preservação dos artefatos exatamente conforme F/G.
9. Implementar randomização única em Python, persistir sequências e fazer o runner consumi-las; nunca embaralhar novamente durante a coleta.
10. Implementar flags de fase e isolamento de QA/warmup/pilot/main. Dados sintéticos e auditorias de teste nunca podem entrar em main.
11. Executar smoke tests e o piloto metodológico; gerar relatório operacional com todos os resultados, inclusive zeros, valores extremos e efeitos nulos.
12. Se R/D tiverem CLS zero com intervenção e ferramenta corretas, manter o estudo. Se J não alterar LCP ou TBT, não aumentar script; FCP já é seu desfecho primário.
13. Calcular N apenas pela regra de J, registrar o resultado e preencher o checklist. Não usar p-valores do piloto para selecionar conteúdo, condições ou amostra.
14. A coleta principal só começa após o manifesto de congelamento estar completo. Esse requisito é técnico/metodológico; não substitui a autorização de escopo da futura tarefa. Se a futura tarefa autorizar implementação e execução integral, prosseguir automaticamente quando os critérios estiverem satisfeitos; se autorizar somente implementação, entregar o ambiente pronto sem iniciar a coleta principal.
15. Na fase principal, executar até N blocos completos, respeitando teto e regras de falha. Não monitorar significância para decidir quando parar.
16. Implementar estatística exatamente como L: diferenças por bloco, três testes de randomização bilaterais, 99.999 sorteios de sinais, Holm, 20.000 reamostragens de blocos para ICs marginais de 95%.
17. Preservar outliers válidos, zeros e mudanças legítimas do elemento LCP. Falhas devem ter código/evidência, e blocos interrompidos ficam arquivados fora da análise principal.
18. Entregar dataset, brutos, documentação, testes e relatórios rastreáveis. Não inventar dados, preencher ausências com zero nem afirmar resultado antes da coleta.
19. Restringir a linguagem causal à página e ao ambiente medido. Manter o estudo observacional anterior separado como contexto; não concluir efeitos sobre ranking, conversão ou satisfação.

**Fim da especificação v1.0.**
