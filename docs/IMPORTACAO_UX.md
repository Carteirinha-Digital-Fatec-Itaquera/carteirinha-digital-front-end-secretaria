# Ajustes visuais da importação de funcionários

Atualização no mesmo PR Draft #95 e na branch feature/issue-94-listagem-completa-pesquisa, conforme solicitação. Sem nova issue/branch/PR, merge ou deploy de produção.

## Interface

O retorno Voltar para Funcionários fica acima do título, com seta e um único link. Foi acrescentado um slot opcional beforeTitle ao EmployeesLayout para essa posição; as demais telas não passam esse slot e mantêm seu cabeçalho anterior.

Selecionar planilha e Analisar planilha usam ícones, hierarquia secundária/primária, alvos mínimos de 48 px, estados de hover/foco/desabilitado e empilhamento no mobile. O arquivo selecionado aparece integralmente, com quebra de nomes longos. Os limites, extensões e seleção/validação permanecem no fluxo existente.

A prévia tem cabeçalho e nome do arquivo quando disponível na seleção local, cinco indicadores vindos diretamente de batch.counts (totalRows, readyCreate, exists, invalid e ambiguous) e tabela com linha, validação, matrícula, nome, e-mail, contrato, cargo/função, admissão e validade. Não foi criado contador de pendências ausente no contrato: ambiguous é apresentado como Conflitos a revisar, e validade pendente continua indicada na própria linha.

As decisões existentes recebem rótulos legíveis; mensagens de erro da API são mostradas sem substituir seu conteúdo por códigos. Campos ausentes usam placeholders, sem inventar contrato/data. A tabela tem região rolável por teclado e rolagem horizontal interna; validações vêm no início e linhas inválidas/conflitantes têm destaque discreto. Botões de relatório e confirmação continuam usando os mesmos handlers e grupos elegíveis.

## Modal de análise e ajuste técnico

busy já representava análise e leitura das linhas. Agora controla um Modal nativo com spinner institucional, título e mensagem; não há porcentagem nessa etapa. O mesmo gate impede repetição, e o modal não fecha por Escape/clique fora. Ele desaparece ao obter a análise e todas as linhas ou ao receber erro. No sucesso, o foco segue para a prévia; no erro, volta à ação de análise.

Foi necessário acrescentar um AbortController local ligado à sessão/tela e um limite de 120 segundos para análise/leitura da prévia. Isso permite recuperar uma resposta que não termina, com mensagem clara e botão novamente disponível. O limite não se aplica ao cadastro em lote. A análise não cadastra funcionários; nenhuma confirmação é repetida automaticamente. Nenhum endpoint, DTO, parser ou regra de validação foi alterado.

O modal de progresso da importação, seu polling e contadores reais, o modal de conclusão, cancelamento, relatório e isolamento do lote foram preservados.

## Validar localmente

- npm run build (inclui TypeScript).
- npx eslint src/screens/employees/EmployeeImportFlow.tsx src/screens/employees/EmployeesLayout.tsx src/screens/employees/EmployeeImportFlow.test.tsx
- npx vitest run src/screens/employees src/App.routes.test.tsx --maxWorkers=4
- Roteiro visual: node tests/employee-import-ux.browser.mjs.

O roteiro segue o suporte dos testes existentes: EMPLOYEE_PORTAL_DIR para acessar Playwright/Chromium e EMPLOYEE_BACKEND_DIR apenas para acessar a biblioteca XLSX que gera uma planilha fictícia válida. Não inicia nem modifica backend. O build de teste usa VITE_BASE_URL=http://localhost:3099; a API é simulada pelo Playwright e conexões externas são bloqueadas. O preview local usa porta 4296. PLAYWRIGHT_BROWSERS_PATH pode indicar a pasta dos binários.

São verificadas larguras 320/390/768/1440, retorno, arquivo, análise lenta/erro/recuperação, foco, Escape/clique fora, linhas paginadas, prévia com erros, relatório, grupos elegíveis, cancelamento da confirmação, progresso e sucesso/parcial. As capturas em docs/evidencias/importacao-ux usam somente registros fictícios. Isso não é homologação contra a API de produção.

A entrega continua aguardando validação visual e funcional da equipe. Os resultados e o novo hash estão no relatório de atualização.

## Resultados desta atualização

TypeScript/build aprovados; lint dos arquivos alterados aprovado; 6 arquivos de testes e 73 testes aprovados, incluindo 22 da importação. Playwright aprovado em 320, 390, 768 e 1440 px, com 28 capturas. Os fluxos foram exercitados com API simulada e planilha fictícia; não representam homologação em produção. O build mantém o aviso de tamanho do chunk existente.

Capturas: [prévia desktop](evidencias/importacao-ux/previa-da-importacao-1440.png), [prévia mobile](evidencias/importacao-ux/previa-da-importacao-320.png), [análise](evidencias/importacao-ux/analisando-planilha-390.png).
