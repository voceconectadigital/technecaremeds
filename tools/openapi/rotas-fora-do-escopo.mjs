/**
 * Aurora — rotas com identificador que o ScopeGuard NÃO cobre, e por quê (IT-SEC-14).
 *
 * O guard (`apps/api/src/common/scope.guard.ts`) casa o caminho com uma lista
 * fechada: rota que ninguém cadastrou passa sem recorte de cliente e setor. O
 * isolamento entre organizações continua valendo pelo banco, mas quem só enxerga
 * o Hospital A leria o registro do Hospital B da mesma organização.
 *
 * `npm run openapi:check` falha quando uma rota com parâmetro não está no guard
 * nem aqui, e quando uma entrada daqui sobra. Cada linha foi conferida no código
 * em 29/12/2026. Para acrescentar uma, leia o handler antes de escolher o motivo.
 */

/** A tabela não tem cliente nem setor: é configuração da organização inteira. */
const CONFIGURACAO = 'configuração da organização, sem cliente nem setor';
/** O handler (ou a consulta dele) recorta pelo cliente e pelo setor do vínculo. */
const NO_HANDLER = 'escopo conferido no handler ou na própria consulta';
/** O registro pertence a uma pessoa, e a consulta confere o vínculo dela. */
const DA_PESSOA = 'registro da própria pessoa, conferido pelo vínculo';
/** Gestão de pessoas e papéis: vale a regra de não conceder mais do que se tem. */
const ACESSOS = 'gestão de acessos, com regra própria contra escalada';
/** O recorte é por almoxarifado visível, e não por cliente. */
const ALMOXARIFADO = 'recorte por almoxarifado visível';
/** `audit.read` é perícia: lê a trilha da organização inteira, por definição. */
const PERICIA = 'perícia: a permissão alcança a organização inteira';
/** Sem herança do escopo de quem criou: decisão pendente do cliente (IT-SEC-11). */
const AUTOMACAO = 'automação age na organização inteira (IT-SEC-11, decisão do cliente)';

export const ROTAS_FORA_DO_ESCOPO = {
  'PATCH /asset-categories/:id': CONFIGURACAO,
  'POST /catalog-items/:id/archive': CONFIGURACAO,
  'POST /catalog-items/:id/merge': CONFIGURACAO,
  'GET /catalogs/:catalog/items': CONFIGURACAO,
  'POST /catalogs/:catalog/items': CONFIGURACAO,
  'GET /catalogs/:catalog/merge-suggestions': CONFIGURACAO,
  'GET /checklist-templates/:id': CONFIGURACAO,
  'POST /checklist-templates/:id/publish': CONFIGURACAO,
  'POST /checklist-templates/:id/revisions': CONFIGURACAO,
  'GET /custom-fields/:entity': CONFIGURACAO,
  'POST /custom-fields/:entity': CONFIGURACAO,
  'PATCH /indicator-targets/:id': CONFIGURACAO,
  'DELETE /indicator-targets/:id': CONFIGURACAO,
  'GET /instruments/:id': CONFIGURACAO,
  'PATCH /instruments/:id': CONFIGURACAO,
  'POST /instruments/:id/certificates': CONFIGURACAO,
  'POST /instrument-certificates/:id/files': CONFIGURACAO,
  'POST /instrument-certificates/:id/revocation': CONFIGURACAO,
  'PATCH /inventory/items/:id': CONFIGURACAO,
  'PUT /store/items/:id/audience': CONFIGURACAO,
  'PUT /organizations/current/logos/:slot': CONFIGURACAO,
  'DELETE /organizations/current/logos/:slot': CONFIGURACAO,
  'PATCH /teams/:id': CONFIGURACAO,
  'PUT /teams/:id/members/:membershipId': CONFIGURACAO,
  'DELETE /teams/:id/members/:membershipId': CONFIGURACAO,
  // Adaptador de transporte: marca a entrega de uma mensagem.
  'POST /notifications/outbox/:id/sent': CONFIGURACAO,
  'POST /notifications/outbox/:id/failed': CONFIGURACAO,

  'GET /customers/:id': NO_HANDLER,
  'PATCH /customers/:id': NO_HANDLER,
  'GET /customers/:id/contacts': NO_HANDLER,
  'POST /customers/:id/contacts': NO_HANDLER,
  'PUT /field/attachments/:id/bytes': NO_HANDLER,
  'GET /portal/documents/:id/pdf': NO_HANDLER,
  'POST /portal/quotes/:id/decision': NO_HANDLER,
  'GET /portal/requests/:id': NO_HANDLER,
  'POST /portal/requests/:id/rating': NO_HANDLER,
  'GET /portal/work-orders/:id/comments': NO_HANDLER,
  'DELETE /quality-records/:id': NO_HANDLER,
  'GET /quality-records/:id/file': NO_HANDLER,
  'PUT /quality-records/:id/file': NO_HANDLER,
  'GET /store-orders/:id': NO_HANDLER,
  'POST /store-orders/:id/cancel': NO_HANDLER,
  'POST /store-orders/:id/status': NO_HANDLER,
  'GET /store-orders/:id/invoice': NO_HANDLER,
  'PUT /store-orders/:id/invoice': NO_HANDLER,
  // Só os tipos da lista fechada do controller respondem, e cada um tem regra no guard.
  'GET /audit/timeline/:entityType/:entityId': NO_HANDLER,

  'GET /automation-report-outputs/:id': DA_PESSOA,
  'POST /automation-tasks/:id/advance': DA_PESSOA,
  'POST /field/attention/:id/resolve': DA_PESSOA,

  'GET /organizations/current/members/:id': ACESSOS,
  'PATCH /organizations/current/members/:id': ACESSOS,
  'POST /organizations/current/members/:id/password': ACESSOS,
  'PATCH /organizations/current/members/:id/scope': ACESSOS,
  'POST /organizations/current/members/:id/status': ACESSOS,
  'POST /organizations/current/members/:id/suspension': ACESSOS,
  'GET /memberships/:id/permissions': ACESSOS,
  'PUT /memberships/:id/permissions/:key': ACESSOS,
  'DELETE /memberships/:id/permissions/:key': ACESSOS,
  'PUT /memberships/:id/roles': ACESSOS,
  'GET /roles/:id/permissions': ACESSOS,

  'POST /inventory/movements/:id/reversal': ALMOXARIFADO,

  'GET /audit/by-request/:requestId': PERICIA,

  'POST /automations/:id/activate': AUTOMACAO,
  'POST /automations/:id/pause': AUTOMACAO,
  'POST /automations/:id/run-now': AUTOMACAO,
  'GET /automations/:id/runs': AUTOMACAO,
  'POST /automations/:id/simulate': AUTOMACAO,

  // Pública: a etiqueta física. Limitada por origem, sem dado de cliente.
  'GET /q/:token': 'rota pública do QR, sem vínculo a recortar',
};
