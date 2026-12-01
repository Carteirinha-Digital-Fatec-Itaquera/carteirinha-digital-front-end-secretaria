# Importação de funcionários e modais de fotos

Issue #92; entrega em Draft, sem merge/deploy. Requer o backend da issue #108. O Portal da issue #14 representa validade pendente sem redesign.

## Uso

Em /funcionarios/importar, selecione CSV/XLSX de até 2 MB e clique Analisar planilha. Selecionar não chama cadastro. A prévia exibe os sete campos oficiais, linha, decisão e erros; o modelo legado permanece aceito. Somente grupos READY_CREATE podem ser confirmados. O modal informa a quantidade de novos funcionários e permite cancelar antes do POST.

Após confirmar, a interface consulta o lote durável a cada dois segundos (com recuo em falhas), apresentando a porcentagem e contadores reais do servidor. Não existe avanço artificial. Escape/clique fora não fecham o processamento. A perda da resposta do POST gera acompanhamento de estado desconhecido, sem repetir automaticamente o cadastro.

Somente IDs opacos do lote/requestId ficam em sessionStorage, sob chave derivada por SHA-256 da sessão. Nenhum nome, e-mail, matrícula ou token é gravado nessa chave. Troca/encerramento da sessão limpa os dados locais; o backend também restringe lote/linhas/relatório ao autor. Atualizar a página recupera o lote sem novo POST.

COMPLETED só apresenta sucesso integral quando todos os grupos selecionados foram cadastrados. PARTIAL, falha total, CANCELLED e EXPIRED possuem resultados próprios. O relatório autenticado é disponibilizado; OK atualiza a listagem quando houve cadastro. Não há sobrescrita automática nem envio de convite.

## Fotografias de alunos

PhotosScreen reutiliza MessageModal, como a fila de funcionários. Cada resposta é verificada individualmente, inclusive HTTP 409 e rejeição de rede. Sucessos individuais e múltiplos possuem títulos próprios; resultado parcial/falha nunca anuncia sucesso total. Somente fotos confirmadas são retiradas; seleção e motivo de fotos que falharam permanecem disponíveis. São no máximo quatro operações simultâneas. Cards, ampliação, motivo e fila de funcionários foram preservados.

## Desenvolvimento local e testes

1. No VS Code, npm ci.
2. Configure VITE_BASE_URL=http://localhost:3099 para o harness descartável descrito no backend.
3. npm run build e npm run dev para navegação local; npm test -- --run executa Vitest.
4. Instale Chromium pelo Playwright do Portal. Com o harness ativo e IMPORT_TEST_SESSION_FILE apontando para a sessão sintética: EMPLOYEE_BACKEND_DIR, EMPLOYEE_PORTAL_DIR e opcional IMPORT_EVIDENCE_DIR; execute node tests/employee-import.browser.mjs.

O roteiro Playwright usa HTTP/PostgreSQL reais e dados fictícios na importação, incluindo perda da resposta de confirmação, reload, conflito real após análise e relatório parcial. Para fotos de alunos, a API é explicitamente simulada. Todas as conexões externas são bloqueadas. As capturas em docs/evidencias/importacao usam somente fixtures fictícias. Testes simulados não representam homologação de produção.

Larguras previstas: 320, 390, 768 e 1440 px. Homologação visual final e importação real permanecem pendentes da equipe. Nenhum merge, deploy ou alteração de dados reais deve ser feito nesta etapa.

## Resultados locais — 01/12/2026

Build/TypeScript e lint dos arquivos modificados aprovados. Suíte completa: 436 testes em 70 arquivos. Após adicionar a cobertura explícita de API indisponível durante acompanhamento, a suíte focada de importação passou em 11/11 testes; TypeScript foi revalidado.

Playwright de importação com API/PostgreSQL reais passou em 320/390/768/1440: análise separada, confirmação, progresso durável, reload sem novo POST, resposta perdida com reconexão, conflito real e relatório parcial, OK e busca na lista. Modais de fotos passaram nas quatro larguras com API simulada: sucesso, parcial HTTP 409, preservação de motivo/seleção e nova tentativa. Os dois conjuntos podem ser executados separadamente com IMPORT_BROWSER_PART=import ou photos; padrão all. O arquivo real foi usado no parser, e somente fixtures fictícias equivalentes foram cadastradas no banco local e usadas nas capturas.

npm audit --omit=dev conserva o passivo do lockfile inalterado: 7 pacotes apontados, 6 altos e 1 moderado. Homologação visual/funcional pela equipe e correção do passivo de segurança permanecem pendentes; sem merge/deploy nesta etapa.
