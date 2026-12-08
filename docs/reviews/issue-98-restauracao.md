# Restauração de contratos — 08/12/2026

Issue #98. Branch fix/issue-98-restauracao-contratos. Base main 572485727a26ba44c418d5553b3cf9d39e511038. Draft sem merge/deploy. Depende do backend issues #114/#115.

O frontend consulta GET /funcionarios/:id/restauracao antes de restaurar. Mostra título específico e data original; exige motivo e confirmação explícita. Envia versão, vínculo, decisão e data do preview. Mudança concorrente exige atualização/nova análise. Cancelar não envia restauração; contexto incompatível bloqueia a ação. Arquivamento manual conserva o fluxo existente.

Conta ativa não é contrato vigente: detalhes/listagem mostram contrato expirado — renovação pendente, ou contrato em revisão — regularização pendente quando aplicável. O evento employees:updated invalida consultas compartilhadas; fila e contador reaparecem sem recarregar manualmente. Contratos antigos preservam a proteção da renovação e apresentam link para consultar/regularizar o vínculo. Suporte não inverte arrays: a ordem/paginação são corrigidas somente no backend.

## Testes e evidências

Build/TypeScript e lint dos arquivos alterados aprovados. Suíte final: 73 arquivos / 491 testes aprovados. Uma execução anterior apresentou instabilidade no botão OK de uma avaliação de fotos preexistente; a execução isolada e a suíte completa final passaram, sem alterar o fluxo de fotos. Testes de componentes verificam preview, cancelamento, motivo, contexto explícito, bloqueio por histórico e fluxo manual. Playwright tests/restoration.browser.mjs passou em 320,390,768,1440 usando API Nest e PostgreSQL locais reais com contas fictícias: restauração explícita, situação expirada, listagem/fila atualizadas e renovação posterior. Nenhuma escrita em produção. Capturas em evidencias/restauracao.

## VS Code

Abra esta pasta/branch, npm ci. Configure VITE_BASE_URL=http://localhost:3099 (não VITE_API_URL) e execute npm run build -- --mode test. npm test executa os componentes; npm run lint executa o lint global, enquanto a entrega validou os arquivos alterados.

Para o teste integrado, prepare o backend/banco descartável conforme o relatório do backend e execute seu scripts/serve-restoration-fixtures.ts. Informe FIXTURE_STATE_FILE fora do repositório. Na Secretaria, configure RESTORATION_FIXTURE_FILE com o mesmo caminho, EMPLOYEE_PORTAL_DIR com a pasta do Portal (Playwright existente) e opcional RESTORATION_EVIDENCE_DIR. Execute node tests/restoration.browser.mjs. Instale Chromium pelo Playwright se necessário. Não reutilize credenciais ou banco real.

Issues continuam abertas para validação visual/funcional. Ordem futura: backend/migration, Secretaria, Portal. Nenhuma alteração no frontend de alunos.
