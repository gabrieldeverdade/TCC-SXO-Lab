# Síntese do piloto oficial — SXO Lab

Data de referência: 15/09/2026.

Este documento resume o piloto oficial do SXO Lab e serve como registro de alto nível dos resultados preliminares e do planejamento da coleta principal. Os dados brutos permanecem preservados separadamente e não são substituídos por esta síntese.

## Integridade da execução

- 12 blocos completos;
- 48 auditorias Lighthouse válidas;
- quatro variantes por bloco: R, L, D e J;
- duas sessões experimentais;
- quatro execuções de aquecimento no início de cada sessão;
- randomização previamente materializada com NumPy PCG64;
- preflight de CPU v1.1 aplicado antes das navegações;
- perfis novos de Chrome por auditoria;
- preservação de LHR, traces, DevTools logs, configurações e sidecars no armazenamento bruto local.

## Critério de identidade do LCP

O protocolo exigia confirmação da imagem principal como LCP final em pelo menos 10 das 12 execuções de R, L e J.

A revisão derivada de `data/pilot/lcp_candidates.jsonl` confirmou:

- R: 12/12;
- L: 12/12;
- J: 12/12;
- D: 12/12.

O critério operacional foi, portanto, atendido.

## Resultados preliminares

As diferenças são pareadas e seguem a convenção R−V.

| Contraste | Métrica primária | Diferença média |
| --- | --- | ---: |
| R−L | LCP | −400,03 ms |
| R−D | CLS | 0,000 |
| R−J | FCP | −22,84 ms |

Esses resultados são descritivos e preliminares. O piloto não foi usado para testes de significância, seleção de hipóteses ou parada antecipada.

## Planejamento de precisão

O planejamento utilizou 12 diferenças pareadas por contraste, 10.000 reamostragens bootstrap e metas prospectivas de meia largura do intervalo de confiança.

| Contraste | SD observado | P90 bootstrap SD | SD de planejamento | N requerido |
| --- | ---: | ---: | ---: | ---: |
| H1: R−L / LCP | 103,42 | 113,08 | 113,08 | 30 |
| H2: R−D / CLS | 0,000 | 0,000 | 0,000 | 30 |
| H3: R−J / FCP | 38,60 | 44,30 | 44,30 | 30 |

**N final da coleta principal: 30 blocos completos.**

Isso corresponde a 120 auditorias válidas caso não ocorram falhas de bloco.

## Interpretação restrita

No piloto, a condição eager apresentou LCP menor do que lazy, o contraste de CLS ficou em zero e defer apresentou FCP ligeiramente menor do que o script síncrono. Essas observações não constituem resultados confirmatórios e não devem ser generalizadas para ranking do Google, conversão, satisfação, outros sites ou outros dispositivos.

## Próxima etapa

A próxima etapa é a coleta principal com 30 blocos completos, preservando o mesmo protocolo, variantes, versões, randomização e plano estatístico.
