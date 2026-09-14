# Dicionário de dados

O schema tipado canônico de uma oportunidade está em experiment/config/run.schema.json. JSONL preserva null; CSV usa célula vazia para null, ponto decimal e vírgula separadora. Arrays e objetos são serializados como JSON dentro do campo CSV. Métricas nunca são arredondadas na base.

Arquivos de QA e smoke ficam em data/qa e data/smoke. O runner rejeita qualquer tentativa de gravar essas fases em data/pilot ou data/main.
