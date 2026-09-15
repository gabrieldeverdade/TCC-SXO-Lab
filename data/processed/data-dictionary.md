# Dicionário de dados

O schema tipado canônico de uma oportunidade está em experiment/config/run.schema.json. JSONL preserva null; CSV usa célula vazia para null, ponto decimal e vírgula separadora. Arrays e objetos são serializados como JSON dentro do campo CSV. Métricas nunca são arredondadas na base.

Arquivos de QA e smoke ficam em data/qa e data/smoke. O runner rejeita qualquer tentativa de gravar essas fases em data/pilot ou data/main.

Registros sob o protocolo 1.1 acrescentam `baseline_id`, `baseline_B_pct`, `baseline_P95_pct`, `preflight_T_mean_pct`, `preflight_T_peak_pct`, `preflight_window_attempt` e `preflight_decision`. `preflight_cpu_mean_pct` e `preflight_cpu_max_pct` conservam os valores da janela que liberou a navegação. As tentativas completas, inclusive falhas e timeout anterior à navegação, ficam nos manifestos operacionais de preflight.
