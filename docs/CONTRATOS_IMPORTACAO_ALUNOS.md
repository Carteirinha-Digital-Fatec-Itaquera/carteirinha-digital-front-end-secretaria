# Contratos e importação de alunos — Secretaria

Issue #96. Branch feature/issue-96-contratos-importacao-alunos. Base main dd23530d80f8b2d5c885e37f04a37df4e62786c1. Dependências: backend #110, #111 e #112, branch feature/issue-111-contratos-importacao-alunos. A integração anterior da listagem/importação de funcionários já estava na main. Não há dependência do PR de CORS #101. Entrega Draft: sem merge ou deploy de produção.

## Funcionários

O menu e a listagem compartilham uma consulta a GET /funcionarios/contratos/atencao. O contador vem do backend, não das 25 linhas visíveis nem da quantidade de vínculos. A consulta é deduplicada entre componentes, tem cache de 30 segundos e atualização em foco/retorno à aba e a cada 60 segundos enquanto visível. Um evento employees:updated invalida uma vez por alteração concluída (cadastro, edição, função, arquivamento/restauração ou decisão de contrato). Respostas tardias são descartadas ao mudar/encerrar sessão. A falha de consulta não vira um falso zero.

O aviso acima dos filtros distingue contratos expirados dos que vencem hoje/até três dias. O modal apresenta as datas, matrícula, cargo, tipo, admissão, dias restantes/atraso e ações por vínculo. A API ordena por vencimento. A conta continua com seu badge próprio; outro badge mostra Próximo do vencimento, Contrato expirado — renovação pendente, Contrato encerrado ou Validade pendente de prorrogação. Pesquisa automática, lista completa, total, arquivados, consulta individual, cadastro, importação, edição e restauração foram preservados.

Renovar contrato mostra vencimento atual e próximo vencimento retornados pela API (um ano-calendário desde a data anterior). Não renovar explica o encerramento e o arquivamento quando for o último vínculo aberto; os demais vínculos são explicitamente preservados. Ambas as decisões exigem confirmação e motivo, enviam versão/data esperadas e chave UUID e impedem duplo clique. Falha de rede permite repetir a mesma chave; conflito 409 recarrega detalhes para nova decisão. O sucesso só aparece após confirmação da API, com mensagem de arquivamento ou de preservação da conta conforme o resultado real. Nenhum vencimento arquiva ou renova sozinho.

## Importação de alunos

A tela usa o padrão visual aprovado de funcionários: retorno superior, cartão de seleção, ações secundária/primária, nome completo do arquivo, modal protegido de análise sem percentual, cinco indicadores, tabela rolável, confirmação, progresso real, resultado e relatório.

Selecionar arquivo não analisa nem cadastra. Analisar planilha chama apenas POST /secretaria/importacoes-alunos/analisar. Os formatos XLSX, XLS, CSV, TXT e PDF textual do modelo legado foram preservados. Limites do novo fluxo: 10 MB e 1.000 registros. A tabela mostra RA, nome, e-mail, curso, turno, situação acadêmica, ingresso e mensagens reais da validação. Não utiliza o parser/modelo de funcionários. Os indicadores Total analisado, Alunos aptos, Alunos já cadastrados, Registros inválidos e Registros com problemas correspondem ao retorno real do backend. Os dados existentes não são sobrescritos.

Somente IDs aptos entram na confirmação. Ela exige revisão e digest da prévia, além de UUID de idempotência. Depois, o servidor processa o lote durável; o percentual vem de processed/total, sem timers de progresso. A interface apenas consulta o estado. Perda de conexão informa que o resultado é desconhecido e retoma a consulta antes de permitir nova confirmação. O acompanhamento sobrevive ao reload usando somente batchId/requestId em sessionStorage, numa chave derivada de hash da sessão, sem token ou dados pessoais persistidos ali. A API continua exigindo o proprietário do lote; sessão encerrada cancela requisições e limpa acompanhamento. Timeout de análise de 120 segundos permite nova tentativa sem cadastrar ninguém.

Resultados parciais mostram cadastrados, ignorados, falhas, processados/total e acesso ao CSV detalhado. Não há mensagem de sucesso total com falha. O endpoint legado POST /secretaria/upload-alunos continua disponível apenas para compatibilidade de consumidores existentes; esta tela não o chama.

Foi reutilizado o CSS da importação de funcionários e o slot de cabeçalho existente. Não houve redesenho da carteirinha nem alteração no Portal ou na identidade azul da Secretaria. Os modais nativos mantêm foco e proteção de Escape conforme a operação; botões têm nomes, estados e alvos adequados ao mobile. As capturas usam apenas pessoas fictícias. A verificação técnica de acessibilidade cobre teclado, foco, rótulos e ausência de overflow da página; não representa uma certificação WCAG completa.

## Validar no VS Code

1. Abra backend e Secretaria nas branches desta entrega. Use somente PostgreSQL local descartável; veja docs/CONTRATOS_IMPORTACAO_ALUNOS.md do backend para aplicar a migração de teste.
2. No backend, configure NODE_ENV=test, EMPLOYEE_TEST_DATABASE_URL/DATABASE_URL/DIRECT_URL para 127.0.0.1 e banco disposable_employee_*, TS_NODE_FILES=true e FIXTURE_STATE_FILE para um JSON temporário fora do repositório. Execute node -r ts-node/register -r tsconfig-paths/register scripts/serve-contract-student-fixtures.ts. O servidor escuta 127.0.0.1:3099, cria apenas fixtures e bloqueia entregas externas.
3. Na Secretaria, configure VITE_BASE_URL=http://localhost:3099 e execute npm run build. Para executar a UI manualmente use npm run dev -- --host localhost --port 4297 --strictPort e uma sessão de teste emitida pelo backend local. A API de fixtures permite CORS nessa origem. Encerre esse dev server antes de executar o roteiro Playwright, que usa a mesma porta. Nunca copie sessão ou URL de banco de produção para os testes.
4. Execute npm test -- --maxWorkers=4. Os testes de componentes usam API simulada; a suíte HTTP e o roteiro abaixo usam API e PostgreSQL locais reais.
5. Para Playwright, indique EMPLOYEE_PORTAL_DIR (instalação de Playwright/Chromium já usada pelos roteiros existentes), PLAYWRIGHT_BROWSERS_PATH quando necessário, e o mesmo FIXTURE_STATE_FILE. Execute node tests/contracts-student-import.browser.mjs. O roteiro inicia preview na porta 4297, impede conexões externas, valida 320/390/768/1440 e salva capturas em docs/evidencias/contratos-importacao-alunos. O JSON temporário contém sessão fictícia e não deve ser commitado.
6. Confira renovação, cancelamento, não renovação, conta com múltiplos vínculos, alterações do contador e badges. Confira selecionar/analisar, dados válidos/inválidos/duplicados/existentes, cancelar/confirmar, relatório, reload durante acompanhamento e resultado. Para erro parcial/rede/conflito, execute também os testes de componente e integração documentados.

## Integração futura e pendências

Integrar primeiro o backend e sua migração aditiva após revisão; verificar contratos e saúde; depois a Secretaria. O frontend depende dos endpoints novos, portanto não deve ser publicado contra o backend antigo. Não foi realizado merge nem deploy de produção. Preview automático do PR, quando disponível, serve apenas à revisão. A validação visual e funcional final continua com a equipe. Contratos sem vencimento confirmado e prorrogações que ainda terminariam no passado exigem o fluxo administrativo já descrito, sem datas inventadas.

## Resultados técnicos desta entrega

Backend: build de produção aprovado; lint dos arquivos alterados sem erros/avisos; 461 testes unitários/HTTP sem PostgreSQL em 56 suítes aprovados, contra 437 testes/55 suítes na main. PostgreSQL isolado: 25 testes novos de integração/HTTP e 15 regressões HTTP existentes aprovados. As duas migrações aditivas foram aplicadas em banco novo; migrate diff confirmou ausência de diferenças em relação ao schema.

Secretaria: TypeScript/build aprovados; suíte completa com 489 testes/73 arquivos aprovada; 11 testes da importação reexecutados após refinamento das mensagens, aprovados. Lint dos arquivos alterados sem erros/avisos. Playwright com API e PostgreSQL locais reais em 320/390/768/1440; capturas e relatório da execução final acompanham a entrega. Testes de componentes usam mocks; a suíte HTTP e esse Playwright não usam mock da API de negócio.

O tsc --noEmit global do backend ainda apresenta 21 diagnósticos em testes legados. A execução contra a main reproduziu os mesmos 21 diagnósticos (mesmos arquivos/códigos/mensagens), sem novos erros. O build de produção, que exclui esses testes legados, passa. Essa pendência não foi escondida nem corrigida fora do escopo. A execução inicial da suíte ampla também identificou ausência de JWT_SECRET no ambiente de teste; um segredo efêmero foi gerado em memória, e as suítes completas da main e da branch passaram na reexecução.

Avisos herdados do build frontend: chunk acima de 500 kB e base Browserslist antiga. Não foram alterados lockfiles, dependências, configurações de hospedagem ou dados de produção. A validação visual final permanece com a equipe.

As migrações foram separadas por funcionalidade: 20261207235000_employee_contract_decisions e 20261207235100_student_import_batches. Os limites do novo analisador não alteram os limites do endpoint legado. XLS binário e XLSX foram exercitados também no legado, além de CSV/TXT/PDF. As 40 capturas finais estão na documentação da Secretaria e foram inspecionadas tecnicamente; aprovação visual permanece pendente da equipe.
