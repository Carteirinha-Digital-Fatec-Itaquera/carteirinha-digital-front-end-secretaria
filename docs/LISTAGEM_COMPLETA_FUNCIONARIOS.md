# Listagem completa e pesquisa automática de funcionários

Issue #94. Branch feature/issue-94-listagem-completa-pesquisa. Base main deb79cd2fb1e431027f9137c8006e625bf7bc256. Entrega em PR Draft, sem merge ou deploy de produção.

## Funcionamento

A API continua recebendo o limite existente de 25 por requisição. A listagem percorre nextCursor sequencialmente até a última resposta, reunindo registros por ID em um Map. As páginas são apresentadas progressivamente na mesma tabela, sem botões de navegação e sem limite oculto de quantidade. Cursores repetidos e três páginas consecutivas sem novos IDs interrompem a consulta com erro visível, sem declarar que ela terminou.

Total: X funcionários corresponde à quantidade de IDs únicos recebidos após a última página. Durante carregamento e pesquisa, aparece Total: carregando…; em falha, Total: indisponível. A quantidade parcial carregada aparece separadamente e não é apresentada como total definitivo. A nova tentativa refaz a leitura desde a primeira página para evitar combinar snapshots incompletos.

A pesquisa usa o parâmetro q do backend por nome, e-mail ou matrícula, com debounce de 300 ms, sem Enter nem clique na lupa. A lupa mantém apenas a função visual. Ao alterar texto/filtros ou sair da tela, o AbortController cancela a consulta antiga; respostas tardias não entram na lista. Cada consulta possui seu próprio conjunto de registros e cursores. Espaços externos não causam nova requisição quando a consulta normalizada não muda. O filtro de arquivados acompanha todas as páginas e permanece selecionado ao pesquisar/limpar o campo.

A consulta anterior pode permanecer visível e identificada enquanto a próxima é carregada, para evitar piscadas. Ao chegar a primeira página nova, seus registros substituem integralmente os anteriores; as páginas nunca são misturadas. As linhas são memoizadas para preservar componentes e blobs de fotografias enquanto novas páginas chegam.

Tabela, colunas, fotografia privada, placeholders, badges, cabeçalho, botões administrativos e links de detalhes foram preservados. Não houve alteração do backend, API compartilhada, importação, cadastro ou edição.

## Validação

Os testes de componentes cobrem 0/12/25/26/151 funcionários, cursor opaco, duplicidades, progresso, falha parcial e recuperação, loop de cursor, ausência de avanço, debounce, nome/e-mail/matrícula além da primeira página, maiúsculas/minúsculas, arquivados, limpeza e resposta atrasada. A autenticação e o componente de fotos existentes também são verificados na suíte geral.

O roteiro tests/employees-complete-list.browser.mjs usa apenas API simulada, com 125 funcionários não arquivados e 127 incluindo arquivados. Inclui página duplicada, progresso controlado por resposta pendente, foto privada válida/indisponível, placeholder e ausência de download de foto pendente. Exercita busca automática, fim da lista e larguras 320/390/768/1440. Em desktop também verifica falha intermediária/nova tentativa, resposta atrasada, detalhes/ampliação, links de cadastro/importação e revogação da sessão; sessão inicialmente expirada não consulta endpoints privados. As conexões externas e operações de escrita são bloqueadas.

Os resultados finais, o PR e as capturas estão no relatório da entrega. API simulada não equivale a homologação contra produção. As issues e o Draft aguardam validação visual/funcional da equipe.

## Executar no VS Code

- npm ci
- npm test -- --maxWorkers=2
- npm run build
- npx eslint src/screens/employees/EmployeesList.tsx src/screens/employees/EmployeesList.test.tsx src/screens/employees/useEmployeesList.ts

Para Playwright, utilize o mesmo suporte dos roteiros existentes: EMPLOYEE_PORTAL_DIR aponta para um checkout do Portal com Playwright/Chromium instalados. Configure VITE_BASE_URL=http://localhost:3099 ao gerar o build de teste; não é necessário iniciar backend. Defina PLAYWRIGHT_BROWSERS_PATH se seus binários estiverem fora do diretório padrão. Execute node tests/employees-complete-list.browser.mjs. O roteiro abre preview local na porta 4295 e gera capturas em docs/evidencias/listagem-funcionarios, somente com dados fictícios. Não utiliza contas reais.

## Desempenho e limites

Há uma requisição de listagem por vez e uma por cursor, sem polling ou pré-carregamento duplicado. Atualizações são feitas por página; React.memo evita re-renderizar linhas com o mesmo registro. Não há virtualização: todos os registros continuam no DOM e as fotos aprovadas mantêm seu mecanismo privado existente. Portanto, volumes muito grandes aumentam memória, quantidade de elementos e chamadas de foto; não foi estabelecida garantia de desempenho para dezenas de milhares de registros. Nenhum limite artificial foi introduzido para ocultar esse custo.

## Resultado da validação local

- 456/456 testes aprovados em 70 arquivos, incluindo 24 cenários específicos da listagem.
- TypeScript, build e ESLint dos arquivos TS/TSX modificados aprovados; sintaxe do roteiro MJS validada.
- Playwright aprovado em 320, 390, 768 e 1440 px; sessão expirada sem consultas privadas, sessão revogada e navegação administrativa também verificadas.
- 21 capturas fictícias incluídas; inspeção representativa de mobile/desktop realizada. Aguardam validação visual e funcional da equipe.
- A suíte final foi executada com npx vitest run --maxWorkers=4, sem alterar timeouts. A alta concorrência inicial do ambiente causou timeouts em telas não modificadas; a execução final passou integralmente.
- O build mantém o aviso existente de chunk maior que 500 KB e dados Browserslist antigos. Não foi feita alteração ampla de bundle/dependências neste escopo.

![Lista completa desktop](evidencias/listagem-funcionarios/listagem-completa-1440.png)

![Pesquisa automática mobile](evidencias/listagem-funcionarios/pesquisa-automatica-390.png)
