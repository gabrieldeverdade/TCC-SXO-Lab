# Emenda Metodológica v1.1 à Especificação Experimental v1.0

**Objeto:** critério operacional de preflight de CPU.  
**Caráter:** prospectivo, anterior a qualquer dado experimental.  
**Situação na emissão:** 0 sessões de piloto, 0 warmups, 0 blocos, 0 auditorias válidas, 0 oportunidades consumidas e coleta main não iniciada.  
**Efeito normativo:** a Especificação Experimental v1.0 permanece íntegra. Esta emenda substitui somente as passagens da seção G expressamente indicadas na seção 5 deste documento. Todos os demais elementos da v1.0 continuam sem alteração.

## 1. Problema operacional

A regra v1.0 exige, em uma janela de 20 segundos, média de CPU estritamente inferior a 10% e nenhuma amostra igual ou superior a 25%, com espera máxima de cinco minutos. Ela bloqueou duas tentativas antes da primeira auditoria. Em observação operacional anterior, mesmo depois do fechamento de aplicações pesadas, a máquina apresentou média aproximada de 15,5% e máximo de 23,9%. Esses números não são dados do experimento e não foram obtidos de resultados do Lighthouse.

O limite de 10% não é metodologicamente incorreto em si. É uma salvaguarda conservadora e simples. Contudo, mostrou-se incompatível com o estado ocioso alcançável nesta máquina Windows. Um limite absoluto não distingue carga estrutural do sistema — serviços, drivers, interrupções e trabalho em kernel — de atividade concorrente adicionada durante a coleta. A documentação do Node define `os.cpus().times` como tempos acumulados por processador lógico nos modos user, sys, idle e irq; a documentação do Windows também trata uso total como diferença entre tempos acumulados e informa que o valor `_Total` é uma média entre processadores. Portanto, o que precisa permanecer constante é a distância em relação ao estado ocioso observável da máquina, acompanhada de proteção contra picos, e não necessariamente um valor universal de 10%.

Esta conclusão é restrita a esta máquina e a este método de amostragem. A emenda não afirma que computadores Windows normalmente permaneçam acima de 10% quando ociosos.

## 2. Avaliação das alternativas

| Alternativa | Vantagens | Limitações e risco de viés | Decisão |
|---|---|---|---|
| Elevar o limiar absoluto | Regra muito simples; comparação direta entre sessões | Um novo valor escolhido depois de observar 15,5% pode parecer calibrado apenas para permitir a execução; continua sem considerar diferenças legítimas entre máquinas e pode ser permissivo para uma máquina cujo repouso real seja baixo | Rejeitada |
| Baseline ocioso específico da máquina | Adapta o critério ao sistema efetivamente usado; separa repouso alcançável de carga adicional | Um baseline sem guardas pode normalizar uma máquina já ocupada; recalibrações oportunistas poderiam aumentar o limite após falhas | Rejeitada isoladamente |
| Baseline específico + limite de picos e tetos absolutos | Adapta a média ao repouso real, conserva capacidade de detectar concorrência e impede tolerâncias ilimitadas; todos os parâmetros podem ser congelados antes dos resultados | Exige uma calibração documentada e alguns campos adicionais no manifesto | **Escolhida** |

A abordagem híbrida oferece o melhor equilíbrio entre reprodutibilidade, simplicidade e controle de ruído. O baseline é medido antes de qualquer navegação experimental e não recebe LCP, CLS, FCP, Score, TBT ou Speed Index como entrada. O critério é idêntico para R, L, D e J.

## 3. Nova regra formal de preflight

### 3.1 Medida de CPU

Seja `u_t` o percentual total de CPU no intervalo `t`, obtido pela mesma implementação já usada pelo runner: duas leituras consecutivas dos tempos agregados de `os.cpus()` no Node.js 22.19.0, separadas por intervalo nominal de um segundo, com:

`u_t = 100 × [1 − (Δ idle / Δ total)]`.

`Δ total` é a soma dos deltas de user, nice, sys, idle e irq em todos os processadores lógicos. O sampler, a versão do Node e o intervalo nominal não podem mudar entre baseline, smoke, piloto e main sem nova emenda e revalidação.

### 3.2 Baseline ocioso

Antes da primeira auditoria oficial de cada ciclo de inicialização da máquina:

1. conectar a máquina à tomada e confirmar o plano de energia fixado;
2. fechar as aplicações concorrentes previstas na seção G;
3. depois de boot, reinicialização ou retomada de suspensão/hibernação, aguardar ao menos cinco minutos sem uso pesado;
4. manter Chrome, Lighthouse e servidor experimental desligados;
5. coletar **600 intervalos válidos de um segundo**, equivalentes a aproximadamente **10 minutos**, com timestamps e duração real de cada intervalo;
6. não descartar amostras altas ou substituir amostras válidas;
7. considerar a medição inválida se faltar amostra ou se a duração real de qualquer intervalo ficar abaixo de 0,8 s ou acima de 1,5 s.

As 600 amostras são particionadas cronologicamente em **30 janelas não sobrepostas de 20 amostras**. Para cada janela `k`, calcular a média `m_k`.

Definir:

- `B = mediana(m_1, ..., m_30)`;
- `P95 = percentil empírico de ordem 95 das 600 amostras u_t`, pelo método nearest-rank: ordenar as amostras e selecionar a 570ª observação, com índice iniciado em 1;
- `B_início = mediana(m_1, ..., m_15)`;
- `B_fim = mediana(m_16, ..., m_30)`.

O baseline é válido somente quando:

- `B < 25,0%`;
- `P95 < 40,0%`;
- `|B_início − B_fim| ≤ 3,0` pontos percentuais;
- energia, plano e lista de processos concorrentes permanecerem constantes durante a medição.

Se qualquer condição falhar, nenhuma auditoria pode começar. O baseline inválido é preservado com seu motivo.

### 3.3 Limites derivados e guardas absolutas

Para cada baseline válido, congelar:

- `T_média = min(B + 5,0 pontos percentuais, 25,0%)`;
- `T_pico = min(P95 + 10,0 pontos percentuais, 40,0%)`.

Os acréscimos de 5 e 10 pontos percentuais e os tetos de 25% e 40% são decisões de desenho desta emenda. Não são limites prescritos pela Microsoft, pelo Node, pelo Lighthouse ou pela literatura citada. Eles formam uma margem fixa para pequenas oscilações acima do repouso mediano, mantendo uma barreira absoluta contra baseline ou pico excessivos.

### 3.4 Liberação de uma auditoria

Antes de cada warmup ou auditoria:

1. confirmar que o baseline aplicável continua válido e que energia e plano não mudaram;
2. entre auditorias, encerrar Chrome e CLI, confirmar processos filhos encerrados e manter intervalo mínimo total de 30 segundos;
3. usar os 20 segundos finais desse intervalo para coletar 20 amostras consecutivas de CPU, uma por segundo;
4. antes da primeira auditoria da sessão, aguardar 10 segundos após a preparação e então coletar a janela de 20 segundos;
5. calcular a média aritmética `M_w` e o máximo `P_w` da janela.

A execução é liberada somente se, simultaneamente:

- `M_w < T_média`; e
- `P_w < T_pico`.

As desigualdades permanecem estritas. Uma janela com amostra ausente ou intervalo de amostragem inválido falha operacionalmente.

Se a janela falhar, observar imediatamente outra janela não sobreposta de 20 segundos. O limite é de **15 janelas consecutivas**, contando a primeira, totalizando no máximo **300 segundos**. Se nenhuma passar, encerrar a sessão antes da próxima navegação. Não recalibrar o baseline como resposta ao timeout, não usar bypass e não consumir uma oportunidade ainda não iniciada. Se o timeout ocorrer durante um bloco já iniciado, aplicar sem alteração as regras de interrupção, `not_run`, preservação e próxima tentativa previstas nas seções H e M.

### 3.5 Validade temporal e repetição do baseline

O mesmo baseline é usado nas sessões realizadas no mesmo ciclo de boot, por no máximo 24 horas. Um novo baseline é obrigatório após qualquer um destes eventos objetivos:

- boot ou reinicialização;
- suspensão ou hibernação;
- desconexão da tomada;
- mudança do plano de energia;
- atualização de Windows, driver, firmware, Node ou implementação do sampler;
- passagem de mais de 24 horas desde o fim da calibração.

O baseline **não** pode ser repetido porque um preflight expirou, uma auditoria foi lenta, o benchmarkIndex foi baixo, o Lighthouse apresentou um resultado inesperado ou o efeito observado foi pequeno, nulo ou contrário à hipótese. Depois de um timeout sem evento objetivo, a sessão termina e uma retomada no mesmo ciclo de boot reutiliza o baseline ainda válido. Todos os baselines, inclusive inválidos e substituídos por gatilho objetivo, permanecem arquivados.

### 3.6 Registro no manifesto

Cada baseline recebe `baseline_id` único e é gravado antes de qualquer auditoria que o referencie. O manifesto deve conter:

- versão da emenda e SHA-256 deste documento;
- `baseline_id`, status e motivo de invalidade, quando aplicável;
- início e fim UTC, ciclo de boot e gatilho da medição;
- commit da aplicação e hash da implementação do sampler;
- Node, SO/build, CPU, número de processadores lógicos e RAM;
- estado da tomada, bateria e identificador/nome do plano de energia;
- lista de processos concorrentes sem conteúdo de janelas ou dados pessoais;
- 600 valores, timestamps, durações reais e SHA-256 do arquivo;
- 30 médias de janela;
- `B`, `P95`, `B_início`, `B_fim` e diferença de estabilidade;
- fórmulas e valores resolvidos de `T_média` e `T_pico`;
- número de amostras, método do percentil e verificações de validade.

Cada registro de warmup/pilot/main deve referenciar `baseline_id` e conservar `M_w`, `P_w`, `T_média`, `T_pico`, número da janela tentada e decisão. O timeout também deve gerar registro operacional, ainda que nenhuma navegação seja iniciada.

## 4. Proteção contra viés

A emenda é admissível porque não há dado experimental e porque a regra completa será versionada antes de nova execução. A carga de CPU é observada antes da navegação, sem consultar métricas ou identidade do LCP. Os mesmos limites se aplicam a todas as condições e a ordem permanece previamente randomizada.

Não se deve recalibrar após resultados desfavoráveis, alterar margens, selecionar janelas retrospectivamente ou descartar auditorias válidas por CPU medida durante/depois da captura. A CPU durante a auditoria continua sendo fonte residual de variação tratada por bloqueamento, randomização e repetição; não é critério de exclusão baseado no desfecho.

A literatura de benchmarking sustenta a necessidade de tratar fontes de variação e incerteza e alerta que detalhes aparentemente neutros do ambiente podem introduzir viés. Ela não fornece os limiares numéricos desta emenda. A escolha numérica é uma regra operacional prospectiva e explicitamente limitada a este artefato e máquina.

## 5. Alterações exatas na seção G

Nenhum texto deve ser removido do arquivo v1.0. Na interpretação conjunta, aplicar as seguintes substituições normativas.

### 5.1 Acréscimo após o parágrafo iniciado por “Máquina conectada à tomada”

> **Baseline ocioso de CPU (v1.1):** antes da primeira auditoria oficial de cada ciclo de boot, após a preparação descrita, coletar 600 intervalos válidos de CPU total, um por segundo, por aproximadamente dez minutos, usando o mesmo sampler do preflight. Particionar em 30 janelas não sobrepostas de 20 amostras. Definir B como a mediana das 30 médias e P95 como a 570ª amostra após ordenar as 600 observações. O baseline é válido somente com B < 25%, P95 < 40%, diferença absoluta entre as medianas das primeiras e últimas 15 médias ≤ 3 pontos percentuais, energia/plano constantes e amostragem completa. Fixar T_média = min(B + 5 pontos percentuais, 25%) e T_pico = min(P95 + 10 pontos percentuais, 40%). Preservar amostras, estatísticas, processos, ambiente, fórmulas, limites e hashes em manifesto versionado antes da primeira auditoria.

### 5.2 Substituição da frase da subseção “Sessão” sobre reinicialização

Substituir:

> Após reiniciar equipamento, aguardar ao menos cinco minutos sem uso pesado.

por:

> Após boot, reinicialização, suspensão ou hibernação, aguardar ao menos cinco minutos sem uso pesado e obter novo baseline ocioso válido antes de qualquer warmup ou auditoria.

### 5.3 Substituição integral do parágrafo “Entre auditorias”

> **Entre auditorias (v1.1):** encerrar o Chrome e a CLI da execução, confirmar término dos processos filhos e aguardar pelo menos 30 s; nos 20 s finais observar CPU total a cada segundo com o mesmo sampler usado no baseline. Antes da primeira auditoria da sessão, aguardar 10 s após a preparação e observar uma janela de 20 s. Liberar a execução apenas quando a média da janela for estritamente inferior a T_média e seu máximo for estritamente inferior a T_pico do baseline aplicável. Se não passar, observar janelas consecutivas, não sobrepostas, de 20 s, até 15 janelas ou 300 s contados desde o início da primeira janela. Persistência encerra a sessão antes da próxima navegação. Timeout não autoriza novo baseline, bypass, mudança de limites ou consumo da oportunidade não iniciada. Novo baseline ocorre apenas pelos gatilhos objetivos da emenda e deve ser arquivado. A regra usa somente estado anterior à auditoria e nunca resultados de performance. Durante a captura não fazer monitoramento pesado; apenas relógio, energia/suspensão e logs mínimos do orquestrador.

## 6. Checklist atualizado

- [ ] Confirmar que não existem dados de pilot/main e registrar a contagem zero antes da emenda.
- [ ] Preservar a v1.0 e registrar seus hashes antes/depois.
- [ ] Versionar a emenda v1.1 e seu SHA-256 antes de novo baseline ou auditoria.
- [ ] Confirmar que página, variantes, assets, Chrome, Lighthouse, throttling, hipóteses, métricas, randomização, blocos, estatística e cronogramas não mudaram.
- [ ] Confirmar tomada, bateria, plano de energia e processos concorrentes.
- [ ] Aguardar cinco minutos após boot/retomada e coletar exatamente 600 intervalos válidos.
- [ ] Registrar todas as amostras e estatísticas sem remoção de picos.
- [ ] Validar B, P95, estabilidade entre metades, energia e plano.
- [ ] Congelar `T_média` e `T_pico` antes das auditorias.
- [ ] Associar cada warmup/auditoria ao `baseline_id` aplicável.
- [ ] Exigir média e pico estritamente abaixo dos limites na janela anterior.
- [ ] Limitar espera a 15 janelas/300 s e registrar todas as janelas tentadas.
- [ ] Encerrar a sessão após timeout, sem recalibrar ou usar bypass.
- [ ] Recalibrar somente após gatilho objetivo e preservar o baseline anterior.
- [ ] Confirmar que decisões de preflight não consultam métricas Lighthouse.
- [ ] Reexecutar testes, validadores, QA de regressão e smoke v1.1 antes do piloto.
- [ ] Manter a fase main bloqueada.

## 7. Instruções objetivas para modificar o runner

1. Criar um módulo isolado de baseline/preflight, sem importar parser ou métricas do Lighthouse.
2. Reutilizar a fórmula atual baseada nos deltas de `os.cpus()`; registrar timestamps e duração real.
3. Implementar funções puras para particionar 600 amostras, calcular medianas, nearest-rank P95, estabilidade e limites.
4. Criar um comando operacional de baseline que nunca inicie servidor, Chrome ou Lighthouse.
5. Gravar manifestos imutáveis em diretório próprio, por exemplo `experiment/manifests/cpu-baselines/<baseline_id>.json`.
6. Fazer pilot/main recusarem baseline ausente, inválido, expirado ou incompatível com boot, energia, plano, sampler e emenda.
7. Implementar a janela de preflight com 20 amostras e no máximo 15 tentativas não sobrepostas.
8. Remover qualquer possibilidade de bypass em pilot/main; manter erro explícito se o argumento aparecer.
9. Em timeout, gravar todas as janelas e encerrar antes da navegação. Não avançar o cronograma quando nenhuma oportunidade foi iniciada.
10. Se o timeout ocorrer dentro de bloco já iniciado, delegar a marcação ao fluxo existente das seções H/M, sem alterar a randomização.
11. Acrescentar ao schema e aos registros: `baseline_id`, limiares resolvidos, média/máximo da janela, número da tentativa e decisão.
12. Não alterar arquivos da página, variantes, assets, configuração Lighthouse, seeds, cronogramas ou análise.

Testes mínimos do módulo:

- 600 amostras e 30 janelas exatas;
- mediana par de 30 valores;
- nearest-rank P95 selecionando a 570ª observação;
- tetos de 25% e 40%;
- comparação estrita nos limites;
- baseline instável, incompleto ou com intervalo inválido;
- passagem na primeira janela e passagem posterior;
- timeout exato após 15 janelas;
- proibição de recalibração por timeout;
- invalidação após reboot, suspensão, energia/plano ou expiração;
- ausência de consumo do cronograma antes da navegação;
- serialização, hashes e preservação de baselines inválidos.

## 8. Revalidação antes do piloto

Após modificar o runner:

1. confirmar novamente que pilot/main continuam vazios;
2. conferir que o diff não alterou v1.0, template, variantes, assets, CSS, JavaScript, servidor, Lighthouse, throttling, seeds, cronogramas ou análise;
3. executar os testes unitários novos e toda a suíte existente;
4. executar validadores estruturais, hashes e toolchain;
5. executar novamente o QA funcional e geométrico como teste de regressão; a repetição não é necessária por mudança do estímulo, mas é exigida aqui para detectar alteração acidental durante a edição do runner;
6. executar **obrigatoriamente um novo smoke completo R–L–D–J**, sem bypass, usando baseline v1.1 válido, e validar manifestos, limites, timeout, perfil, recursos e sidecars;
7. registrar a emenda, baseline, implementação e smoke em commits anteriores ao piloto;
8. iniciar o piloto somente se todos os itens passarem.

O smoke precisa ser repetido porque o mecanismo operacional que decide quando cada auditoria pode começar mudou. O QA é repetido como regressão de baixo custo; seus critérios e resultados esperados permanecem os mesmos.

## 9. Bases e natureza das decisões

**Documentação oficial:**

- [Node.js 22.19.0 — `os.cpus()`](https://nodejs.org/download/release/v22.19.0/docs/api/os.html#oscpus): define os tempos acumulados user, sys, idle e irq usados pelo sampler.
- [Microsoft — GetSystemTimes](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getsystemtimes): descreve tempos agregados de idle, kernel e user no Windows.
- [Microsoft — Collecting Performance Data](https://learn.microsoft.com/en-us/windows/win32/perfctrs/collecting-performance-data): esclarece que CPU `_Total` representa a média entre processadores.
- [Microsoft — About Performance Counters](https://learn.microsoft.com/en-us/windows/win32/perfctrs/about-performance-counters): recomenda não coletar performance counters mais de uma vez por segundo, consistente com a frequência proposta.
- [Lighthouse 13.4.1 — Variability](https://github.com/GoogleChrome/lighthouse/blob/v13.4.1/docs/variability.md): reconhece fontes de variabilidade nas auditorias.

**Literatura acadêmica:**

- Kalibera, T.; Jones, R. E. (2013). [Rigorous Benchmarking in Reasonable Time](https://doi.org/10.1145/2464157.2464160). Fundamenta a identificação de fontes de variação, repetição e quantificação de incerteza em benchmarking.
- Mytkowicz, T. et al. (2009). [Producing Wrong Data Without Doing Anything Obviously Wrong!](https://doi.org/10.1145/1508244.1508275). Demonstra que detalhes do ambiente podem introduzir viés relevante e apoia a predefinição e randomização do arranjo experimental.
- [NIST/SEMATECH Engineering Statistics Handbook](https://www.itl.nist.gov/div898/handbook/): referência para estatísticas descritivas robustas, incluindo mediana e percentis.

**Decisões inferenciais desta emenda:** duração de dez minutos, 600 amostras, 30 janelas, margem de 5 pontos para média, margem de 10 pontos para P95, tetos de 25%/40%, estabilidade de 3 pontos e validade de 24 horas. Esses parâmetros são transparentes, congelados antes de dados experimentais e sujeitos a revisão metodológica externa; não devem ser apresentados como recomendações universais dos documentos citados.

## 10. Estado após a emenda

A emenda define o método, mas não autoriza automaticamente o piloto. O runner deve ser modificado e revalidado conforme as seções 7 e 8. A coleta main permanece proibida e bloqueada.

**STATUS DOCUMENTAL: EMENDA_V1.1_DEFINIDA_ANTES_DO_PILOTO**
