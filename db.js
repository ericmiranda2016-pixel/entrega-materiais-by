/*
 * Entrega de Materiais — sistema de operação do pátio.
 * © 2026 Eric Miranda — Implementação, desenvolvido para a operação de Transferência de Materiais - BYD Auto Brasil
 * Responsável: Eric Miranda · Liderança: Daniela Menezes · Time: Entrega de Materiais — Turno B
 */
const DB = (() => {
  'use strict';

  // =========================================================================
  // 1. CONFIGURAÇÃO DO SUPABASE (TEMPO REAL + REST DIRETO)
  // =========================================================================
  const SUPABASE_URL = 'https://nsyrvgmdkdhznexbsqwz.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_5RdyvbPoKKpDgBMJEiNgcQ_bGxQ7yIz';

  // Economia de Egress (Plano Free 5GB/mês): janela de leitura operacional em dias
  const DATA_WINDOW_DAYS_GESTAO = 3;
  const DATA_WINDOW_DAYS_MOTORISTA = 2;
  // Item 1 (revisão 11/12/2026): NÃO há polling de reserva no db.js.
  // O único polling é o do app.js (backoff 15s→60s, só com realtime
  // caído). Primeira carga = sincronizarLeitura() chamado pelo app;
  // reconexão = listener 'online'/'visibilitychange' abaixo + polling
  // do app. Dois pollings de snapshot completo estouravam o egress.
  const MAX_REALTIME_FAILURES = 2;
  // Item 7: PIN só existe na consulta de autenticação (1 usuário).
  // Snapshot/sync/cache de usuários NUNCA carregam a coluna pin.
  const USUARIO_SELECT_SEM_PIN = 'matricula,nome,perfil,turno_vinculado,ativo';
  const USUARIO_SELECT_AUTH = 'matricula,nome,pin,perfil,turno_vinculado,ativo';
  // Motorista precisa das viagens lancadas pelo operador para meta/
  // ranking (regra 14/12: operador + correcoes + apoio), mas nao da
  // linha inteira: so os campos que o resumo consome.
  const APONTAMENTOS_SELECT_MOTORISTA = 'id_apontamento,id_viagem,data_hora,data_ref,turno,motorista,frota,nome_lote,qtd_enviada,status,observacao_auditoria';
  const OFFLINE_LOGIN_KEY = 'byd_offline_login_v1';
  // Item 5: evento consumível pela UI para qualquer falha definitiva
  // da fila offline (ver getQueueErrors/clearQueueErrors).
  const QUEUE_ERROR_EVENT = 'byd:fila-offline-erro';

  const CONFIG_KEY = 'byd_apps_script_url';
  const CACHE_KEY = 'byd_records_cache_v1';
  const RECORD_CACHE_KEY = 'TB_Apontamentos';
  const QUEUE_KEY = 'byd_pending_queue_v1';
  const SESSION_KEY = 'byd_session_v1';
  const LEGACY_SESSION_KEY = 'byd_auth_session_v1';
  const ADMIN_CACHE_KEY = 'byd_admin_cache_v1';
  const USER_CACHE_KEY = 'Config_Usuarios';
  const RESOURCE_CACHE_KEY = 'Cadastro_Recursos_Turno';
  const MODEL_CACHE_KEY = 'Cadastro_Modelos';
  const LOT_CACHE_KEY = 'Cadastro_Lista_Lotes';
  const LOCAL_LOTS_KEY = 'byd_lotes';
  const LEGACY_LOTS_KEY = 'byd_active_lots_v1';
  const LOT_PROGRESS_KEY = 'Progresso_Lotes';
  const SHIFT_CONTROL_CACHE_KEY = 'Controle_Turnos';
  const FROTAS_PATIO_CACHE_KEY = 'Frotas_Patio';
  const CICLOS_VIAGENS_CACHE_KEY = 'Ciclos_Viagens';
  const CONFIG_FROTA_CACHE_KEY = 'Config_Frota';
  const ENTRADAS_ESTOQUE_CACHE_KEY = 'Entradas_Estoque';
  const ESTOQUE_SALDO_CACHE_KEY = 'Estoque_Saldo';
  const PASSAGENS_TURNO_CACHE_KEY = 'Passagens_Turno';
  const RELATORIOS_TURNO_CACHE_KEY = 'Relatorios_Turno';
  const MOTORISTA_EVENTOS_CACHE_KEY = 'Motorista_Turno_Eventos';
  const AVARIAS_CACHE_KEY = 'Avarias_Turno';
  const CACHE_OWNER_KEY = 'byd_cache_owner_v1';
  // Cache operacional pertence a uma identidade (matricula+perfil+
  // turno vinculado). Trocar de usuario no mesmo aparelho NAO pode
  // reaproveitar snapshot/cache do anterior (ex.: admin -> motorista
  // enxergando usuarios/apontamentos completos offline). A fila
  // offline fica: cada item roda como quem enfileirou (_queuedSession)
  // e apagar perderia acao ja feita. Verificador offline e tema/som
  // tambem ficam (sao do aparelho, nao da operacao).
  const OPERATIONAL_CACHE_KEYS = [
    CACHE_KEY, RECORD_CACHE_KEY, ADMIN_CACHE_KEY, USER_CACHE_KEY,
    RESOURCE_CACHE_KEY, MODEL_CACHE_KEY, LOT_CACHE_KEY, LOCAL_LOTS_KEY,
    LEGACY_LOTS_KEY, LOT_PROGRESS_KEY, SHIFT_CONTROL_CACHE_KEY,
    FROTAS_PATIO_CACHE_KEY, CICLOS_VIAGENS_CACHE_KEY, CONFIG_FROTA_CACHE_KEY,
    ENTRADAS_ESTOQUE_CACHE_KEY, ESTOQUE_SALDO_CACHE_KEY,
    PASSAGENS_TURNO_CACHE_KEY, RELATORIOS_TURNO_CACHE_KEY,
    MOTORISTA_EVENTOS_CACHE_KEY, AVARIAS_CACHE_KEY,
    'byd_operator', 'byd_shift', 'byd_selected_lot_v1',
    'byd_trip_draft_v1', 'byd_ui_governance_v1',
    // 'byd_relatorio_complemento_v1' fica fora de proposito: o rascunho
    // das observacoes do turno nao pode sumir ao reabrir o app com
    // identidade de sessao diferente (Eric 16/12/2026). O cartao so
    // aparece para lideranca/suporte/admin (canCloseShift).
    'byd_estoque_handover_v1',
    'byd_dupla_entrega', 'byd_modo_apoio'
  ];

  const ALLOWED_ROLES = ['ADMIN_GERAL', 'COORDENADOR', 'LIDER_TURNO', 'SUPORTE_TURNO', 'OPERADOR', 'MOTORISTA', 'ESTOQUISTA'];

  const FALLBACK_SHIFT_CONTROLS = [
    { Turno: 'Turno A', Status: 'ABERTO', Atualizado_Por: 'Sistema', Atualizado_Em: '' },
    { Turno: 'Turno B', Status: 'ABERTO', Atualizado_Por: 'Sistema', Atualizado_Em: '' },
    { Turno: 'Turno C', Status: 'ABERTO', Atualizado_Por: 'Sistema', Atualizado_Em: '' }
  ];

  // Item 7 (revisão 11/12/2026): credenciais fixas hardcoded REMOVIDAS.
  // Login online valida no banco; login offline só para quem já logou
  // online neste aparelho (verificador local, sem PIN em texto claro —
  // saveOfflineLoginVerifier/authenticateLocal). Sem cache e sem rede,
  // não há login: era exatamente a porta dos fundos a fechar.
  const FALLBACK_USERS = [];

  const FALLBACK_RESOURCES = [
    { ID_Recurso: 'seed-m1', Tipo: 'MOTORISTA', Nome: 'ANGELO', Turno_Vinculado: 'Turno B', Ativo: 'SIM' },
    { ID_Recurso: 'seed-m2', Tipo: 'MOTORISTA', Nome: 'GENILSON', Turno_Vinculado: 'Turno B', Ativo: 'SIM' },
    { ID_Recurso: 'seed-m3', Tipo: 'MOTORISTA', Nome: 'ELIVALDO', Turno_Vinculado: 'Turno B', Ativo: 'SIM' },
    { ID_Recurso: 'seed-m4', Tipo: 'MOTORISTA', Nome: 'JUCIE', Turno_Vinculado: 'Turno B', Ativo: 'SIM' },
    { ID_Recurso: 'seed-m5', Tipo: 'MOTORISTA', Nome: 'SIDNEI', Turno_Vinculado: 'Turno B', Ativo: 'SIM' },
    { ID_Recurso: 'seed-m6', Tipo: 'MOTORISTA', Nome: 'CLEITON', Turno_Vinculado: 'Turno B', Ativo: 'SIM' },
    { ID_Recurso: 'seed-m7', Tipo: 'MOTORISTA', Nome: 'EDVALDO', Turno_Vinculado: 'Turno B', Ativo: 'SIM' },
    { ID_Recurso: 'seed-m8', Tipo: 'MOTORISTA', Nome: 'CARLEUSON', Turno_Vinculado: 'Turno B', Ativo: 'SIM' },
    { ID_Recurso: 'seed-f1', Tipo: 'FROTA', Nome: 'FROTA-17', Turno_Vinculado: 'Turno B', Ativo: 'SIM' },
    { ID_Recurso: 'seed-f2', Tipo: 'FROTA', Nome: 'FROTA-19', Turno_Vinculado: 'Turno B', Ativo: 'SIM' },
    { ID_Recurso: 'seed-f3', Tipo: 'FROTA', Nome: 'REBOCADOR', Turno_Vinculado: 'Turno B', Ativo: 'SIM' }
  ];

  let supabaseClient = null;
  let realtimeChannel = null;
  let realtimeConnected = false;
  // Canal criado mas morto (CLOSED/erro): distinto de conectando,
  // para o listener de rede saber que pode reinscrever.
  let realtimeChannelDead = false;
  let realtimeFailures = 0;
  let realtimeBlockedByNetwork = false;
  let realtimeDebounceTimer = null;
  let lifecycleListenersBound = false;
  let lastRealtimeHandlers = { onSnapshotUpdate: null, onStatusChange: null };
  let syncInFlight = null;
  // Geração do snapshot aplicado: sync completo/fatia que começou
  // antes de uma atualização mais nova não sobrescreve o novo.
  let snapshotGeneration = 0;
  // Mutex da fila offline: dois syncQueue simultâneos executariam o
  // mesmo item e o setQueue de um apagaria o resultado do outro.
  let queueSyncInFlight = null;
  // Sessão convidada do Coordenador (link direto ?coordenador=1, sem
  // login): vive SÓ em memória. Nunca é gravada no localStorage, para
  // não sobrescrever/apagar uma sessão real salva no mesmo aparelho;
  // ao sair ou fechar a aba, ela some e a sessão real continua intacta.
  let guestSession = null;

  function dateDaysAgoStr(daysAgo = 3) {
    const d = new Date();
    d.setDate(d.getDate() - Math.max(0, Number(daysAgo) || 0));
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function hasValidSupabaseConfig() {
    const url = String(SUPABASE_URL || '').trim();
    const key = String(SUPABASE_ANON_KEY || '').trim();
    return url.startsWith('https://') && /^(eyJ|sb_publishable_)/.test(key);
  }

  function getSupabase() {
    if (supabaseClient) return supabaseClient;
    if (!hasValidSupabaseConfig()) return null;
    if (!window.supabase || typeof window.supabase.createClient !== 'function') return null;
    try {
      supabaseClient = window.supabase.createClient(SUPABASE_URL.trim(), SUPABASE_ANON_KEY.trim(), {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false
        },
        realtime: { params: { eventsPerSecond: 20 } }
      });
    } catch (_) {
      supabaseClient = null;
    }
    return supabaseClient;
  }

  function withTimeout(promise, ms = 7000) {
    return Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('TIMEOUT_SUPABASE')), ms))
    ]);
  }

  async function restRequest(path, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeout || 8000);
    try {
      const headers = {
        apikey: SUPABASE_ANON_KEY.trim(),
        'Content-Type': 'application/json',
        ...(options.headers || {})
      };
      const response = await fetch(`${SUPABASE_URL.trim()}/rest/v1/${path}`, {
        method: options.method || 'GET',
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal
      });
      const text = await response.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
      if (!response.ok) {
        const msg = (data && (data.message || data.details || data.hint)) || `HTTP ${response.status}`;
        const httpError = new Error(msg);
        // Status preservado: 429/5xx é transitório (fila offline),
        // 4xx de validação não é — sem o status os dois viravam
        // SERVER_ERROR e a ação se perdia em vez de enfileirar.
        httpError.status = response.status;
        throw httpError;
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  // Leitura paginada (pacote 6 auditoria): limit fixo truncava em
  // silêncio (apontamentos 500, ciclos 300, entradas 200...) e a tela
  // mostrava menos que o banco sem aviso. Pagina com limit/offset
  // (ordem estável é responsabilidade de quem chama: sempre com
  // desempate por id) até acabar ou bater o teto de segurança; se
  // bater, o array volta com .truncado=true e quem chama marca a
  // fatia parcial (sync) ou bloqueia fail-closed (teto de escrita).
  // Dedupe por PK na paginacao (Pacote 1 graves): escrita
  // concorrente desloca o offset e a mesma linha vem em duas
  // paginas (ou some da janela). Repetida, vale a versao
  // terminal/mais recente — nunca a primeira que chegou.
  const PK_PAGINACAO = ['id_apontamento', 'id_entrada', 'id_evento',
    'id_viagem', 'id_lote', 'id_recurso', 'id', 'chave', 'matricula',
    'frota', 'turno', 'modelo_base'];
  function chaveLinhaPaginada(row) {
    if (!row || typeof row !== 'object') return '';
    for (const campo of PK_PAGINACAO) {
      const valor = row[campo];
      if (valor !== null && valor !== undefined && String(valor).trim() !== '') {
        return campo + ':' + String(valor).trim();
      }
    }
    return '';
  }
  function dedupeLinhasPaginadas(rows) {
    const ordem = [];
    const porChave = new Map();
    const rank = (row) => {
      const status = String(row?.status || '').trim().toUpperCase();
      if (status === 'ESTORNADO' || status === 'ESTORNADA') return 5;
      if (status === 'CONCLUIDA') return 4;
      if (status === 'AGUARDANDO_ENTREGA2') return 3;
      if (status === 'EM_CURSO') return 2;
      return status ? 2 : 1;
    };
    const ts = (row) => {
      const t = new Date(row?.atualizado_em || row?.registrado_em || row?.criado_em || '').getTime();
      return Number.isNaN(t) ? null : t;
    };
    (Array.isArray(rows) ? rows : []).forEach((row) => {
      const chave = chaveLinhaPaginada(row);
      if (!chave) { ordem.push({ item: row }); return; }
      const atual = porChave.get(chave);
      if (!atual) {
        const entrada = { item: row };
        porChave.set(chave, entrada);
        ordem.push(entrada);
        return;
      }
      const rNovo = rank(row), rAtual = rank(atual.item);
      const tNovo = ts(row), tAtual = ts(atual.item);
      if (rNovo > rAtual ||
          (rNovo === rAtual && tNovo !== null && (tAtual === null || tNovo >= tAtual)) ||
          (rNovo === rAtual && tNovo === null && tAtual === null)) {
        atual.item = row;
      }
    });
    const dedup = ordem.map((e) => e.item);
    if (rows && rows.truncado) dedup.truncado = true;
    return dedup;
  }
  async function restRequestPaginado(path, { pagina = 500, teto = 5000 } = {}) {
    const sep = path.includes('?') ? '&' : '?';
    const todas = [];
    let offset = 0;
    while (todas.length < teto) {
      const limite = Math.min(pagina, teto - todas.length);
      const rows = await restRequest(`${path}${sep}limit=${limite}&offset=${offset}`);
      if (!Array.isArray(rows)) {
        const err = apiError('Resposta inválida do banco na leitura paginada.', 'SERVER_ERROR');
        err.status = 503;
        throw err;
      }
      todas.push(...rows);
      if (rows.length < limite) return dedupeLinhasPaginadas(todas);
      offset += rows.length;
    }
    // Teto batido: confere se existe mais uma linha além dele.
    const extra = await restRequest(`${path}${sep}limit=1&offset=${teto}`);
    if (Array.isArray(extra) && extra.length) todas.truncado = true;
    return dedupeLinhasPaginadas(todas);
  }
  function assertLeituraCompleta(rows, rotulo) {
    if (rows && rows.truncado) {
      const err = apiError(
        `${rotulo}: leitura truncada no teto de segurança. Ação bloqueada para não gravar com total subcontado — avise a liderança.`,
        'SERVER_ERROR'
      );
      err.status = 503;
      throw err;
    }
    return rows;
  }

  function isRealtimeConnected() {
    return realtimeConnected;
  }

  // Espelho Apps Script REMOVIDO (pacote 7 auditoria): a URL era
  // livre e o login enviava matricula+PIN para ela trocar por token
  // -- qualquer deployment colheria a credencial. getApiUrl limpa
  // a URL salva de versoes antigas; setApiUrl recusa reativar.
  function getApiUrl() {
    try { localStorage.removeItem(CONFIG_KEY); } catch (_) {}
    return '';
  }

  function setApiUrl(url) {
    const value = String(url || '').trim();
    try { localStorage.removeItem(CONFIG_KEY); } catch (_) {}
    if (value) {
      throw apiError('Espelho Apps Script removido por seguranca: o PIN nao e enviado para URL externa.', 'FORBIDDEN');
    }
  }

  function readArray(key, fallback = []) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || 'null');
      return Array.isArray(value) ? value : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function getCache() {
    return readArray(RECORD_CACHE_KEY, readArray(CACHE_KEY, []));
  }

  function setCache(records) {
    const value = Array.isArray(records) ? records : [];
    localStorage.setItem(CACHE_KEY, JSON.stringify(value));
    localStorage.setItem(RECORD_CACHE_KEY, JSON.stringify(value));
  }

  function getQueue() {
    return readArray(QUEUE_KEY, []);
  }

  function setQueue(queue) {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(Array.isArray(queue) ? queue : []));
  }

  function cacheOwnerIdentity(session) {
    if (!session || !String(session.Matricula || '').trim()) return '';
    return [
      String(session.Matricula).trim(),
      String(session.Perfil || '').trim().toUpperCase(),
      String(session.Turno_Vinculado || session.Turno || '').trim()
    ].join('|');
  }
  function clearOperationalCaches() {
    OPERATIONAL_CACHE_KEYS.forEach((key) => {
      try { localStorage.removeItem(key); } catch (_) {}
    });
    try { localStorage.removeItem(CACHE_OWNER_KEY); } catch (_) {}
    lastFullSnapshot = null;
    snapshotGeneration += 1;
    pendingRealtimeTables.clear();
    pendingRealtimePayloads.clear();
    pendingFullSync = false;
  }
  function reconcileCacheOwner(session) {
    const identity = cacheOwnerIdentity(session);
    if (!identity) return;
    let owner = '';
    try { owner = String(localStorage.getItem(CACHE_OWNER_KEY) || ''); } catch (_) {}
    if (owner !== identity) clearOperationalCaches();
    try { localStorage.setItem(CACHE_OWNER_KEY, identity); } catch (_) {}
  }

  function getCachedEntradas() {
    return readArray(ENTRADAS_ESTOQUE_CACHE_KEY, []);
  }

  function getCachedEstoqueSaldo() {
    return readArray(ESTOQUE_SALDO_CACHE_KEY, []);
  }

  function apiError(message, code) {
    const error = new Error(message || 'Falha ao comunicar com o servidor.');
    error.code = code || 'SERVER_ERROR';
    return error;
  }

  function translateSupabaseError(err) {
    // Erro já classificado na camada de dados (apiError com code)
    // não perde a classificação ao passar por aqui: NETWORK_ERROR
    // precisa continuar transitório para a fila offline.
    if (err && err.code && err.code !== 'SERVER_ERROR') return err;
    const msg = String((err && (err.message || err.details || err.hint)) || '');
    if (/FROTA_OCUPADA:/i.test(msg)) {
      const clean = msg.replace(/^.*FROTA_OCUPADA:\s*/i, '').trim();
      return apiError(clean, 'FORBIDDEN');
    }
    if (/invalid api key|jwt|apikey/i.test(msg)) {
      return apiError('Chave do Supabase inválida. Confira Project Settings > API Keys no painel.', 'CONFIG_REQUIRED');
    }
    if (/duplicate key|unique constraint/i.test(msg)) {
      return apiError('Registro duplicado no banco de dados.', 'DUPLICATE_MATRICULA');
    }
    if (/violates check constraint|violates foreign key|invalid input syntax/i.test(msg)) {
      return apiError(`Dados rejeitados pelo banco: ${msg}`, 'INVALID_INPUT');
    }
    if (/load failed|failed to fetch|networkerror|fetch|abort|timeout/i.test(msg)) {
      return apiError('Falha de rede ao conectar com o Supabase.', 'NETWORK_ERROR');
    }
    const translated = apiError(msg || 'Erro no banco de dados Supabase.', 'SERVER_ERROR');
    if (err && Number(err.status)) translated.status = Number(err.status);
    return translated;
  }

  function isAuthorizationError(error) {
    return [
      'AUTH_REQUIRED', 'FORBIDDEN', 'SHIFT_CLOSED', 'INVALID_CREDENTIALS', 'INVALID_INPUT',
      'NOT_FOUND', 'INVALID_ACTION', 'DUPLICATE_MATRICULA', 'LAST_ADMIN', 'LOT_HAS_RECORDS', 'CONFIG_REQUIRED'
    ].includes(error.code);
  }

  // =========================================================================
  // 2. MAPEAMENTO DE LINHAS SQL <-> FORMATO DO APLICATIVO
  // =========================================================================
  // Por padrão SEM PIN (snapshot, cache, cadastros). Só a autenticação
  // pede incluirPin — e mesmo ela devolve o usuário sem PIN para a UI.
  function mapUserRow(row, incluirPin = false) {
    const mapped = {
      Matricula: String(row.matricula || row.Matricula || '').trim(),
      Nome: String(row.nome || row.Nome || '').trim(),
      Perfil: String(row.perfil || row.Perfil || 'OPERADOR').toUpperCase(),
      Turno_Vinculado: String(row.turno_vinculado || row.Turno_Vinculado || 'Turno B'),
      Ativo: String(row.ativo || row.Ativo || 'SIM').toUpperCase()
    };
    if (incluirPin) {
      mapped.PIN = String(row.pin || row.PIN || '').padStart(4, '0');
    }
    return mapped;
  }

  // Remove PIN/pin de qualquer estrutura (cache legado, admin cache,
  // sessão antiga) antes de ler/gravar no aparelho.
  function stripPinDeep(value) {
    if (Array.isArray(value)) return value.map(stripPinDeep);
    if (value && typeof value === 'object') {
      const out = {};
      Object.keys(value).forEach((key) => {
        if (key === 'PIN' || key === 'pin') return;
        out[key] = stripPinDeep(value[key]);
      });
      return out;
    }
    return value;
  }

  function mapResourceRow(row) {
    return {
      ID_Recurso: String(row.id || row.ID_Recurso || ''),
      Tipo: String(row.tipo || row.Tipo || 'MOTORISTA').toUpperCase(),
      Nome: String(row.nome || row.Nome || '').trim().toUpperCase(),
      Turno_Vinculado: String(row.turno_vinculado || row.Turno_Vinculado || 'Turno B'),
      Ativo: String(row.ativo || row.Ativo || 'SIM').toUpperCase(),
      Criado_Por: String(row.criado_por || row.Criado_Por || '')
    };
  }

  function mapModelRow(row) {
    const components = [
      { Nome: String(row.componente1 || '').trim(), Meta: Number(row.meta1) || 0 },
      { Nome: String(row.componente2 || '').trim(), Meta: Number(row.meta2) || 0 },
      { Nome: String(row.componente3 || '').trim(), Meta: Number(row.meta3) || 0 }
    ];
    if (String(row.componente4 || '').trim()) {
      components.push({ Nome: String(row.componente4).trim(), Meta: Number(row.meta4) || 0 });
    }
    return {
      Modelo_Base: String(row.modelo_base || '').trim(),
      Componentes: components,
      Total_Meta: Number(row.total_meta) || components.reduce((s, c) => s + c.Meta, 0)
    };
  }

  function mapLotRow(row) {
    return {
      ID_Lote: String(row.id_lote || row.ID_Lote || ''),
      Nome_Lote: String(row.nome_lote || row.Nome_Lote || '').trim(),
      Modelo_Base: String(row.modelo_base || row.Modelo_Base || '').trim(),
      Turno_Vinculado: String(row.turno_vinculado || row.Turno_Vinculado || 'Turno B'),
      Ativo: String(row.ativo || row.Ativo || 'SIM').toUpperCase(),
      Data_Criacao: String(row.data_criacao || row.Data_Criacao || '')
    };
  }

  function mapRecordRow(row) {
    return {
      ID_Apontamento: String(row.id_apontamento || row.ID_Apontamento || ''),
      ID_Viagem: String(row.id_viagem || row.ID_Viagem || ''),
      DataHora: String(row.data_hora || row.DataHora || ''),
      Data_Ref: String(row.data_ref || row.Data_Ref || ''),
      Hora_Ref: String(row.hora_ref || row.Hora_Ref || ''),
      Operador: String(row.operador || row.Operador || ''),
      Matricula_Operador: String(row.matricula_operador || row.Matricula_Operador || ''),
      Turno: String(row.turno || row.Turno || ''),
      Nome_Lote: String(row.nome_lote || row.Nome_Lote || ''),
      Modelo_Base: String(row.modelo_base || row.Modelo_Base || ''),
      Componente: String(row.componente || row.Componente || ''),
      Qtd_Enviada: Number(row.qtd_enviada ?? row.Qtd_Enviada) || 0,
      Motorista: String(row.motorista || row.Motorista || ''),
      Frota: String(row.frota || row.Frota || ''),
      Status: String(row.status || row.Status || 'ENTREGUE').toUpperCase(),
      Motivo_Estorno: String(row.motivo_estorno || row.Motivo_Estorno || ''),
      Observacao_Auditoria: String(row.observacao_auditoria || row.Observacao_Auditoria || '')
    };
  }

  function mapEntradaEstoqueRow(row) {
    return {
      ID_Entrada: String(row.id_entrada || row.ID_Entrada || ''),
      DataHora: String(row.data_hora || row.DataHora || ''),
      Data_Ref: String(row.data_ref || row.Data_Ref || ''),
      Hora_Ref: String(row.hora_ref || row.Hora_Ref || ''),
      Estoquista: String(row.estoquista || row.Estoquista || ''),
      Matricula_Estoquista: String(row.matricula_estoquista || row.Matricula_Estoquista || ''),
      Turno: String(row.turno || row.Turno || ''),
      Nome_Lote: String(row.nome_lote || row.Nome_Lote || ''),
      Modelo_Base: String(row.modelo_base || row.Modelo_Base || ''),
      Componente: String(row.componente || row.Componente || ''),
      Qtd_Recebida: Number(row.qtd_recebida ?? row.Qtd_Recebida) || 0,
      Origem: String(row.origem || row.Origem || ''),
      Status: String(row.status || row.Status || 'ATIVO').toUpperCase(),
      Motivo_Estorno: String(row.motivo_estorno || row.Motivo_Estorno || ''),
      Observacao_Auditoria: String(row.observacao_auditoria || row.Observacao_Auditoria || '')
    };
  }

  function mapEstoqueSaldoRow(row) {
    return {
      id: String(row.id || ''),
      Nome_Lote: String(row.nome_lote || row.Nome_Lote || '').trim(),
      Modelo_Base: String(row.modelo_base || row.Modelo_Base || '').trim().toUpperCase(),
      Componente: String(row.componente || row.Componente || '').trim(),
      Meta: Number(row.meta ?? row.Meta) || 0,
      Entrado_Total: Number(row.entrado_total ?? row.Entrado_Total) || 0,
      Enviado_Total: Number(row.enviado_total ?? row.Enviado_Total) || 0,
      Em_Estoque: Number(row.em_estoque ?? row.Em_Estoque) || 0,
      Atualizado_Em: String(row.atualizado_em || row.Atualizado_Em || '')
    };
  }

  function mapFrotaPatioRow(row) {
    return {
      frota: String(row.frota || '').trim().toUpperCase(),
      local_atual: String(row.local_atual || 'Tenda 10').trim(),
      ponto_referencia: String(row.ponto_referencia || '').trim(),
      status: String(row.status || 'AGUARDANDO_TURNO').trim().toUpperCase(),
      motorista_atual: String(row.motorista_atual || '').trim().toUpperCase(),
      matricula_atual: String(row.matricula_atual || '').trim(),
      turno_atual: String(row.turno_atual || '').trim(),
      ultimo_motorista: String(row.ultimo_motorista || '').trim().toUpperCase(),
      ultimo_turno: String(row.ultimo_turno || '').trim(),
      destino: String(row.destino || '').trim(),
      viagem_atual_id: String(row.viagem_atual_id || '').trim(),
      etapa_inicio: String(row.etapa_inicio || ''),
      observacao: String(row.observacao || '').trim(),
      atualizado_em: String(row.atualizado_em || '')
    };
  }

  function mapCicloViagemRow(row) {
    return {
      id_viagem: String(row.id_viagem || '').trim(),
      data_ref: String(row.data_ref || '').trim(),
      turno: String(row.turno || '').trim(),
      matricula: String(row.matricula || '').trim(),
      motorista: String(row.motorista || '').trim().toUpperCase(),
      frota: String(row.frota || '').trim().toUpperCase(),
      origem: String(row.origem || '').trim(),
      destino: String(row.destino || '').trim(),
      retorno_para: String(row.retorno_para || '').trim(),
      inicio_carregamento: String(row.inicio_carregamento || ''),
      saida_rota: String(row.saida_rota || ''),
      chegada_descarga: String(row.chegada_descarga || ''),
      fim_entrega: String(row.fim_entrega || ''),
      fim_retorno: String(row.fim_retorno || ''),
      min_carregamento: Number(row.min_carregamento) || 0,
      min_transito: Number(row.min_transito) || 0,
      min_descarga: Number(row.min_descarga) || 0,
      min_retorno: Number(row.min_retorno) || 0,
      min_total: Number(row.min_total) || 0,
      houve_ocorrencia: String(row.houve_ocorrencia || 'Não'),
      ocorrencia: String(row.ocorrencia || ''),
      status: String(row.status || 'EM_CURSO').trim().toUpperCase(),
      atualizado_em: String(row.atualizado_em || '')
    };
  }

  // ---------------------------------------------------------------------
  // Eventos do motorista (Relatório do Turno, 11/12/2026): INICIO quando
  // fica DISPONÍVEL com a frota, PASSAGEM quando lança a passagem. A
  // tabela motorista_turno_eventos ainda depende de aprovação do Eric
  // (SQL em supabase/motorista_turno_eventos.sql) — por isso o registro é
  // best-effort: fire-and-forget, erro ignorado, nunca bloqueia assumir/
  // passagem (inclusive offline, via fila). O evento também fica no cache
  // local do aparelho, então o relatório do mesmo aparelho já sai com os
  // horários reais antes mesmo de a tabela existir.
  // ---------------------------------------------------------------------
  function mapMotoristaEventoRow(row) {
    const r = row || {};
    return {
      id_evento: String(r.id_evento || r.id || ''),
      data_operacional: String(r.data_operacional || ''),
      turno: String(r.turno || ''),
      motorista: String(r.motorista || '').trim().toUpperCase(),
      matricula: String(r.matricula || ''),
      frota: String(r.frota || '').trim().toUpperCase(),
      tipo: String(r.tipo || '').trim().toUpperCase(),
      registrado_em: String(r.registrado_em || '')
    };
  }

  function getCachedMotoristaEventos() {
    return readArray(MOTORISTA_EVENTOS_CACHE_KEY, []);
  }

  // Avarias (11/12/2026): só a descrição (texto leve) grava na tabela
  // `avarias` e entra no relatório. A FOTO nunca passa por aqui — ela
  // vive em memória no app.js, vai para o WhatsApp e é descartada.
  function mapAvariaRow(row) {
    const r = row || {};
    return {
      id: String(r.id || r.ID_Avaria || ''),
      data_ref: String(r.data_ref || r.Data_Ref || '').slice(0, 10),
      turno: String(r.turno || r.Turno || ''),
      nome_lote: String(r.nome_lote || r.Nome_Lote || '').trim(),
      modelo_base: String(r.modelo_base || r.Modelo_Base || '').trim().toUpperCase(),
      componente: String(r.componente || r.Componente || '').trim(),
      quantidade: Number(r.quantidade ?? r.Quantidade) || 0,
      descricao: String(r.descricao || r.Descricao || '').trim(),
      operador: String(r.operador || r.Operador || '').trim(),
      matricula: String(r.matricula || r.Matricula || ''),
      criado_em: String(r.criado_em || r.Criado_Em || '')
    };
  }

  function getCachedAvarias() {
    return readArray(AVARIAS_CACHE_KEY, []);
  }

  function cacheMotoristaEvento(evento) {
    try {
      const list = getCachedMotoristaEventos();
      if (evento.id_evento && list.some((e) => e.id_evento === evento.id_evento)) return;
      list.push(evento);
      // Janela curta: o relatório usa a data operacional filtrada.
      localStorage.setItem(MOTORISTA_EVENTOS_CACHE_KEY, JSON.stringify(list.slice(-500)));
    } catch (_) {}
  }

  function mergeMotoristaEventos(remoteRows) {
    const byId = new Map();
    getCachedMotoristaEventos().forEach((e) => {
      const mapped = mapMotoristaEventoRow(e);
      byId.set(mapped.id_evento || `${mapped.motorista}|${mapped.tipo}|${mapped.registrado_em}`, mapped);
    });
    (Array.isArray(remoteRows) ? remoteRows : []).forEach((row) => {
      const mapped = mapMotoristaEventoRow(row);
      byId.set(mapped.id_evento || `${mapped.motorista}|${mapped.tipo}|${mapped.registrado_em}`, mapped);
    });
    return [...byId.values()]
      .sort((a, b) => String(a.registrado_em).localeCompare(String(b.registrado_em)))
      .slice(-500);
  }

  // Data operacional do evento: Turno C de madrugada pertence ao dia em
  // que começou; na PASSAGEM a margem vai até 12:00 (sábado sai 08:35).
  function operationalDateForDriverEvent(turno, tipo, when = new Date()) {
    // Margem da PASSAGEM até 12:00 é intencional (sábado sai 08:35).
    const key = window.Util.turnKey(turno);
    return window.Util.operationalDate(key === 'C' ? 'Turno C' : 'ALL', when, tipo === 'PASSAGEM' ? 12 : 9);
  }

  function buildMotoristaEvento({ tipo, motorista, matricula, frota, turno, registradoEm, idEvento }) {
    const when = registradoEm ? new Date(registradoEm) : new Date();
    const validWhen = Number.isNaN(when.getTime()) ? new Date() : when;
    // Turno desconhecido fica vazio (evento best-effort honesto),
    // nunca fabricado como Turno B.
    const turnoKeyEvento = window.Util.turnKey(turno);
    const turnoNorm = ['A', 'B', 'C'].includes(turnoKeyEvento) ? `Turno ${turnoKeyEvento}` : '';
    return {
      id_evento: /^[A-Za-z0-9._-]{3,80}$/.test(String(idEvento || '')) ? String(idEvento) : `EV-${validWhen.getTime()}-${Math.random().toString(36).slice(2, 9)}`,
      data_operacional: operationalDateForDriverEvent(turnoNorm, tipo, validWhen),
      turno: turnoNorm,
      motorista: String(motorista || '').trim().toUpperCase(),
      matricula: String(matricula || ''),
      frota: String(frota || '').trim().toUpperCase(),
      tipo,
      registrado_em: validWhen.toISOString()
    };
  }

  // Fire-and-forget: grava no cache local na hora e tenta o insert sem
  // await; qualquer erro (tabela ausente, rede, RLS) é ignorado.
  function recordMotoristaEventoBestEffort(evento) {
    if (!evento || !evento.motorista) return;
    cacheMotoristaEvento(evento);
    try {
      if (!navigator.onLine || !hasValidSupabaseConfig()) return;
      restRequest('motorista_turno_eventos?on_conflict=id_evento', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: evento
      }).catch(() => {});
    } catch (_) {}
  }


  function mapShiftControlRow(row) {
    const rawTurn = String(row.turno || row.Turno || '').trim();
    const key = window.Util.turnKey(rawTurn);
    const turno = ['A', 'B', 'C'].includes(key) ? `Turno ${key}` : (rawTurn || 'Turno B');
    const status = String(row.status || row.Status || 'ABERTO').trim().toUpperCase();
    return {
      Turno: turno,
      Status: status === 'ENCERRADO' ? 'ENCERRADO' : 'ABERTO',
      Atualizado_Por: String(row.atualizado_por || row.Atualizado_Por || '').trim(),
      Atualizado_Em: String(row.atualizado_em || row.Atualizado_Em || '').trim()
    };
  }

  function mergeShiftControls(rows) {
    const mapped = Array.isArray(rows) ? rows.map(mapShiftControlRow) : [];
    return ['Turno A', 'Turno B', 'Turno C'].map((turnName) => {
      const found = mapped.find((item) => item.Turno === turnName);
      return found || { Turno: turnName, Status: 'ABERTO', Atualizado_Por: 'Sistema', Atualizado_Em: '' };
    });
  }

  function getCachedShiftControls() {
    const cached = readArray(SHIFT_CONTROL_CACHE_KEY, []);
    return mergeShiftControls(cached.length ? cached : FALLBACK_SHIFT_CONTROLS);
  }

  function isShiftClosedForOperator(shiftName, controls = getCachedShiftControls()) {
    const key = turnKey(shiftName);
    if (!['A', 'B', 'C'].includes(key)) return false;
    const found = controls.find((item) => turnKey(item.Turno) === key);
    return Boolean(found && found.Status === 'ENCERRADO');
  }

  // Meta de viagens: individual por motorista/turno (padrão 6) e meta do
  // dia/turno para o progresso geral do Relatório do Turno (padrão 56,
  // decisão do Eric em 11/12/2026). Chaves em config_frota:
  // meta_viagens_turno[_a|_b|_c] e meta_viagens_dia[_a|_b|_c].
  function defaultConfigFrota() {
    return {
      meta_viagens_turno: 6,
      'Turno A': 6,
      'Turno B': 6,
      'Turno C': 6,
      meta_viagens_dia: 56,
      'Dia Turno A': 56,
      'Dia Turno B': 56,
      'Dia Turno C': 56,
      correcoes_conferencia: [],
      confirmacoes_sem_ciclo: [],
      confirmacoes_dupla_sem_ciclo: [],
      vinculos_ciclo_lancamento: [],
      lotes_finalizados: [],
      materiais_finalizados: [],
      lotes_estoque: []
    };
  }

  function parseConfigFrotaRows(rows) {
    const base = defaultConfigFrota();
    // JSON ilegível numa chave NÃO vira lista vazia (isso liberava
    // lançamento em lote/material finalizado e apagava o cache bom
    // no sync): mantém a última lista conhecida do aparelho.
    let cacheConfig = null;
    const doCache = (chave) => {
      if (!cacheConfig) {
        try { cacheConfig = getCachedConfigFrota(); } catch (_) { cacheConfig = defaultConfigFrota(); }
      }
      return cacheConfig[chave];
    };
    const parseListaConfig = (item) => {
      const parsed = JSON.parse(item.valor);
      // JSON valido de tipo errado ({}, "x", 123) nao e lista vazia:
      // tratar como ilegivel e manter a ultima lista conhecida, em
      // vez de zerar finalizados/correcoes no snapshot e no cache.
      if (!Array.isArray(parsed)) throw new Error(`config_frota ${item.chave} nao e lista`);
      return parsed;
    };
    (Array.isArray(rows) ? rows : []).forEach((item) => {
      if (item.chave === 'governanca_turnos') {
        try {
          const parsed = JSON.parse(item.valor);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('governanca_turnos nao e objeto');
          }
          base.governanca = parsed;
        } catch (_) { if (doCache('governanca')) base.governanca = doCache('governanca'); }
        return;
      }
      if (item.chave === 'correcoes_conferencia') {
        try { base.correcoes_conferencia = window.Util.normalizarCorrecoes(parseListaConfig(item)); }
        catch (_) { base.correcoes_conferencia = window.Util.normalizarCorrecoes(doCache('correcoes_conferencia')); }
        return;
      }
      if (item.chave === 'confirmacoes_sem_ciclo') {
        try { base.confirmacoes_sem_ciclo = window.Util.normalizarConfirmacoesSemCiclo(parseListaConfig(item)); }
        catch (_) { base.confirmacoes_sem_ciclo = window.Util.normalizarConfirmacoesSemCiclo(doCache('confirmacoes_sem_ciclo')); }
        return;
      }
      if (item.chave === 'confirmacoes_dupla_sem_ciclo') {
        try { base.confirmacoes_dupla_sem_ciclo = window.Util.normalizarConfirmacoesDuplaSemCiclo(parseListaConfig(item)); }
        catch (_) { base.confirmacoes_dupla_sem_ciclo = window.Util.normalizarConfirmacoesDuplaSemCiclo(doCache('confirmacoes_dupla_sem_ciclo')); }
        return;
      }
      if (item.chave === 'vinculos_ciclo_lancamento') {
        try { base.vinculos_ciclo_lancamento = window.Util.normalizarVinculosCicloLancamento(parseListaConfig(item)); }
        catch (_) { base.vinculos_ciclo_lancamento = window.Util.normalizarVinculosCicloLancamento(doCache('vinculos_ciclo_lancamento')); }
        return;
      }
      if (item.chave === 'lotes_finalizados') {
        try { base.lotes_finalizados = window.Util.normalizarLotesFinalizados(parseListaConfig(item)); }
        catch (_) { base.lotes_finalizados = window.Util.normalizarLotesFinalizados(doCache('lotes_finalizados')); }
        return;
      }
      if (item.chave === 'materiais_finalizados') {
        try { base.materiais_finalizados = window.Util.normalizarMateriaisFinalizados(parseListaConfig(item)); }
        catch (_) { base.materiais_finalizados = window.Util.normalizarMateriaisFinalizados(doCache('materiais_finalizados')); }
        return;
      }
      if (item.chave === 'lotes_estoque') {
        // Marca estoque x expedicao (Eric 16/12): JSON ilegivel
        // mantem a ultima lista conhecida — zerar aqui faria lote
        // do estoque vazar para Operacao/relatorio.
        try { base.lotes_estoque = window.Util.normalizarLotesEstoque(parseListaConfig(item)); }
        catch (_) { base.lotes_estoque = window.Util.normalizarLotesEstoque(doCache('lotes_estoque')); }
        return;
      }
      const val = Number(item.valor);
      if (!val || val < 1) return;
      if (item.chave === 'meta_viagens_turno') {
        base.meta_viagens_turno = val;
      } else if (item.chave === 'meta_viagens_turno_a') {
        base['Turno A'] = val;
      } else if (item.chave === 'meta_viagens_turno_b') {
        base['Turno B'] = val;
      } else if (item.chave === 'meta_viagens_turno_c') {
        base['Turno C'] = val;
      } else if (item.chave === 'meta_viagens_dia') {
        base.meta_viagens_dia = val;
      } else if (item.chave === 'meta_viagens_dia_a') {
        base['Dia Turno A'] = val;
      } else if (item.chave === 'meta_viagens_dia_b') {
        base['Dia Turno B'] = val;
      } else if (item.chave === 'meta_viagens_dia_c') {
        base['Dia Turno C'] = val;
      }
    });
    return base;
  }

  function getCachedConfigFrota() {
    try {
      const saved = JSON.parse(localStorage.getItem(CONFIG_FROTA_CACHE_KEY) || 'null');
      const base = {
        ...defaultConfigFrota(),
        ...(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {})
      };
      // Cache gravado por versao antiga/corrompido: lista com tipo
      // errado volta ao padrao vazio em vez de quebrar/mentir na tela.
      ['correcoes_conferencia', 'confirmacoes_sem_ciclo',
        'confirmacoes_dupla_sem_ciclo', 'vinculos_ciclo_lancamento',
        'lotes_finalizados', 'materiais_finalizados', 'lotes_estoque'].forEach((chave) => {
        if (!Array.isArray(base[chave])) base[chave] = [];
      });
      if (base.governanca && (typeof base.governanca !== 'object' || Array.isArray(base.governanca))) {
        delete base.governanca;
      }
      return base;
    } catch (_) {
      return defaultConfigFrota();
    }
  }

  // Estoquista precisa enxergar lotes/materiais finalizados (tela do
  // Estoque), mas nao correcoes/governanca: busca so as chaves de
  // finalizados+metas. Sem isso a tela dele usava cache velho/vazio
  // e mostrava finalizado como pendente (pacote 5 auditoria).
  const CONFIG_FROTA_ESTOQUISTA_QUERY =
    'config_frota?select=chave,valor&chave=in.(lotes_finalizados,materiais_finalizados,lotes_estoque,' +
    'meta_viagens_turno,meta_viagens_turno_a,meta_viagens_turno_b,meta_viagens_turno_c,' +
    'meta_viagens_dia,meta_viagens_dia_a,meta_viagens_dia_b,meta_viagens_dia_c)';

  // =========================================================================
  // config_frota sem lost update (pacote 5, sem migração): as listas
  // (correções, lotes/materiais finalizados) e a governança moram num
  // JSON por chave. Ler-modificar-gravar a lista inteira fazia dois
  // aparelhos simultâneos se apagarem. Agora a escrita é CAS
  // (compare-and-swap) sobre atualizado_em: lê valor+versão, aplica a
  // mutação sobre o valor FRESCO e PATCHa só se a versão ainda for a
  // lida; se outro aparelho gravou no meio, 0 linhas -> relê, reaplica
  // a mesma intenção (adicionar/remover/estornar/mesclar) sobre a lista
  // nova e tenta de novo. Erro de leitura ABORTA (nunca grava lista
  // vazia por cima). atualizado_em vira token único por escrita para
  // o CAS não casar por acidente com outra escrita no mesmo
  // milissegundo. ATENÇÃO: em produção a coluna é timestamptz (não
  // texto) — token com sufixo (ISO#aleatório) é REJEITADO pelo banco
  // e derrubava toda escrita CAS (finalizar lote, correções,
  // governança, confirmações, reserva AVULSO). O token é um
  // timestamp ISO válido com 6 dígitos fracionários: milissegundos
  // reais + microssegundos aleatórios (crypto), com monotonicidade
  // local — neste aparelho o token nunca repete nem volta, mesmo em
  // escritas rápidas no mesmo milissegundo ou relógio atrasado.
  // =========================================================================
  let ultimoTokenConfigMicros = 0;
  function novoTokenConfig() {
    let microsAleatorios;
    try {
      const sorteio = new Uint32Array(1);
      crypto.getRandomValues(sorteio);
      microsAleatorios = sorteio[0] % 1000;
    } catch (_) {
      microsAleatorios = Math.floor(Math.random() * 1000);
    }
    // Microssegundos desde a epoch (~1,7e15) cabem exatos em Number.
    let micros = Date.now() * 1000 + microsAleatorios;
    if (micros <= ultimoTokenConfigMicros) micros = ultimoTokenConfigMicros + 1;
    ultimoTokenConfigMicros = micros;
    const milissegundos = Math.floor(micros / 1000);
    const restoMicros = String(micros % 1000).padStart(3, '0');
    return `${new Date(milissegundos).toISOString().slice(0, -1)}${restoMicros}Z`;
  }
  // Versão lida do banco para o filtro CAS: aceita os formatos
  // antigos já gravados (ISO com milissegundos, com microssegundos,
  // com Z ou offset +00:00 devolvido pelo PostgREST) usando o valor
  // como veio — o Postgres compara o instante, não o texto. Token
  // legado com sufixo #aleatório (versão que errava) é reduzido ao
  // timestamp base, senão o filtro nem converte para timestamptz.
  // Retorna null para versão ausente/vazia (filtro is.null; vazio
  // não existe em timestamptz e eq. vazio também não converte).
  function versaoConfigParaFiltro(versao) {
    if (versao === null || versao === undefined) return null;
    const texto = String(versao).trim();
    if (!texto) return null;
    // Token legado ISO#aleatório: o Postgres lê o sufixo como
    // timezone e rejeita (time zone "..." not recognized). Só a
    // base ISO válida vai ao filtro, normalizada; versão ilegível
    // devolve '' e a escrita repara a linha sem filtro de versão
    // em vez de travar a operação para sempre.
    const base = texto.split('#')[0].trim();
    const t = new Date(base).getTime();
    if (!base || Number.isNaN(t)
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:?\d{2})?$/.test(base)) {
      return '';
    }
    // Preserva microssegundos do token/banco: normalizar via Date
    // (milissegundos) quebraria o CAS de versão com micros.
    return base;
  }
  async function lerConfigFrotaChave(chave) {
    const rows = await restRequest(
      `config_frota?select=valor,atualizado_em&chave=eq.${encodeURIComponent(chave)}&limit=1`
    );
    if (!Array.isArray(rows)) {
      const err = apiError(`Leitura de ${chave} inválida no banco.`, 'SERVER_ERROR');
      err.status = 503;
      throw err;
    }
    if (!rows.length) return { existe: false, valorRaw: null, atualizadoEm: null };
    return {
      existe: true,
      valorRaw: rows[0].valor,
      atualizadoEm: rows[0].atualizado_em === undefined ? null : rows[0].atualizado_em
    };
  }
  function parseConfigFrotaValor(chave, valorRaw, padrao) {
    if (valorRaw === null || valorRaw === undefined || String(valorRaw).trim() === '') {
      return padrao;
    }
    try {
      const parsed = JSON.parse(valorRaw);
      const tipoEsperadoOk = Array.isArray(padrao)
        ? Array.isArray(parsed)
        : (padrao && typeof padrao === 'object'
          ? Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed))
          : true);
      if (!tipoEsperadoOk) {
        throw new Error(`config_frota ${chave} com tipo invalido`);
      }
      return parsed;
    } catch (_) {
      // Fail-closed: JSON ilegível bloqueia a escrita/lançamento em
      // vez de tratar como lista vazia. 503 = transitório para a fila
      // offline (não perde a ação; tenta de novo quando corrigirem).
      const err = apiError(
        `Lista ${chave} ilegível no banco. Ação bloqueada por segurança — avise a liderança.`,
        'SERVER_ERROR'
      );
      err.status = 503;
      throw err;
    }
  }
  // mutator(atual) -> { valor, resultado, gravar } ; valor é o objeto
  // JSON novo. gravar=false devolve resultado sem escrever (idempotente).
  // Mutator pode lançar erro de validação: aborta sem gravar.
  async function atualizarConfigFrota(chave, padrao, mutator) {
    const MAX_TENTATIVAS = 6;
    for (let tentativa = 0; tentativa < MAX_TENTATIVAS; tentativa += 1) {
      const leitura = await lerConfigFrotaChave(chave);
      const atual = parseConfigFrotaValor(chave, leitura.valorRaw, padrao);
      const decisao = mutator(atual);
      if (!decisao || decisao.gravar === false) {
        return decisao ? decisao.resultado : undefined;
      }
      const token = novoTokenConfig();
      const body = {
        chave,
        valor: JSON.stringify(decisao.valor),
        atualizado_em: token
      };
      let gravadas;
      if (!leitura.existe) {
        gravadas = await restRequest('config_frota?on_conflict=chave', {
          method: 'POST',
          headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
          body
        });
      } else {
        const versao = versaoConfigParaFiltro(leitura.atualizadoEm);
        const filtroVersao = versao === null
          ? '&atualizado_em=is.null'
          : versao === ''
            ? '' // versão legada ilegível: repara gravando token válido
            : `&atualizado_em=eq.${encodeURIComponent(versao)}`;
        gravadas = await restRequest(
          `config_frota?chave=eq.${encodeURIComponent(chave)}${filtroVersao}`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: { valor: body.valor, atualizado_em: token }
          }
        );
      }
      if (Array.isArray(gravadas) && gravadas.length) return decisao.resultado;
      // 0 linhas = outro aparelho gravou entre a leitura e a escrita:
      // relê e reaplica a intenção sobre o valor novo (merge).
    }
    const err = apiError(
      'Outra pessoa está atualizando esta lista ao mesmo tempo. Tente de novo em instantes.',
      'SERVER_ERROR'
    );
    err.status = 503;
    throw err;
  }

  // =========================================================================
  // 3. SESSÃO E AUTENTICAÇÃO
  // =========================================================================
  function normalizeSession(source) {
    if (!source || typeof source !== 'object') return null;
    const user = source.user && typeof source.user === 'object' ? source.user : {};
    const matricula = String(source.Matricula || user.Matricula || '').trim();
    const nome = String(source.Nome || user.Nome || user.Nome_Completo || '').trim();
    let perfil = String(source.Perfil || user.Perfil || '').toUpperCase();
    if (perfil === 'ADMIN') perfil = ['9165', '1001'].includes(matricula) ? 'ADMIN_GERAL' : 'LIDER_TURNO';
    const normalizeTurn = (value) => {
      const turnValue = String(value || '').trim();
      const key = window.Util.turnKey(turnValue);
      if (key === 'TODOS') return 'TODOS';
      if (key === 'GERAL') return 'Geral';
      if (['A', 'B', 'C'].includes(key)) return `Turno ${key}`;
      return turnValue || 'Turno B';
    };
    // COORDENADOR (somente leitura): sem turno vinculado, enxerga A/B/C
    // e Geral — vínculo forçado TODOS mesmo se o cadastro vier com turno.
    const linkedTurn = perfil === 'COORDENADOR'
      ? 'TODOS'
      : normalizeTurn(source.Turno_Vinculado || user.Turno_Vinculado || source.Turno);
    const turn = normalizeTurn(source.Turno || (perfil === 'ADMIN_GERAL' ? 'Turno B' : perfil === 'COORDENADOR' ? 'Geral' : linkedTurn));
    const { PIN: _pinSessao, pin: _pinSessao2, gasToken: _gasSessao, ...sourceSemPin } = source;
    const { PIN: _pinUser, pin: _pinUser2, ...userSemPin } = user;
    return {
      ...sourceSemPin,
      Matricula: matricula,
      Nome: nome,
      Perfil: perfil,
      Turno: turn,
      Turno_Vinculado: linkedTurn,
      Convidado: source.Convidado === true,
      user: {
        ...userSemPin,
        Matricula: matricula,
        Nome: nome,
        Nome_Completo: nome,
        Perfil: perfil,
        Turno_Vinculado: linkedTurn,
        Ativo: String(source.Ativo || user.Ativo || 'SIM')
      }
    };
  }

  function getSession() {
    if (guestSession) return guestSession;
    try {
      const stored = localStorage.getItem(SESSION_KEY);
      if (stored) return normalizeSession(JSON.parse(stored));
      const legacy = sessionStorage.getItem(LEGACY_SESSION_KEY);
      if (!legacy) return null;
      const migrated = normalizeSession(JSON.parse(legacy));
      if (migrated) setSession(migrated);
      sessionStorage.removeItem(LEGACY_SESSION_KEY);
      return migrated;
    } catch (_) {
      return null;
    }
  }

  function setSession(session) {
    const normalized = normalizeSession(session);
    if (!normalized) throw apiError('Sessão inválida.', 'AUTH_REQUIRED');
    // Sessão convidada (ex.: trocar o turno na visão do Coordenador)
    // atualiza só a memória — jamais grava por cima da sessão real.
    if (normalized.Convidado) {
      guestSession = normalized;
      return normalized;
    }
    guestSession = null;
    reconcileCacheOwner(normalized);
    localStorage.setItem(SESSION_KEY, JSON.stringify(normalized));
    sessionStorage.removeItem(LEGACY_SESSION_KEY);
    return normalized;
  }

  // Acesso direto do Coordenador sem login (decisão do Eric 11/12/2026):
  // o link ?coordenador=1 abre a mesma visão somente leitura do perfil
  // COORDENADOR cadastrado (Cockpit A/B/C/Geral, relatórios PNG e Frotas
  // gestão), sem matrícula/PIN. As negações de escrita são as do perfil:
  // sendOrQueue/executeSupabaseWrite barram COORDENADOR antes da fila.
  function startGuestCoordinatorSession() {
    lastFullSnapshot = null;
    snapshotGeneration += 1;
    // Cache baixado pela visao convidada nao pertence a sessao real
    // salva: marca dono invalido para o proximo login limpar.
    try { localStorage.setItem(CACHE_OWNER_KEY, 'guest-coordenador'); } catch (_) {}
    guestSession = normalizeSession({
      Matricula: '',
      Nome: 'Coordenador',
      Perfil: 'COORDENADOR',
      Turno: 'Geral',
      Turno_Vinculado: 'TODOS',
      Convidado: true
    });
    return guestSession;
  }

  function isGuestSession() {
    return Boolean(guestSession);
  }

  function clearSession() {
    stopRealtime();
    // Sair da visão convidada não apaga a sessão real do aparelho,
    // mas o snapshot/cache que a visao convidada baixou nao fica
    // para o proximo usuario do aparelho.
    if (guestSession) {
      guestSession = null;
      clearOperationalCaches();
      return;
    }
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(LEGACY_SESSION_KEY);
    clearOperationalCaches();
  }

  function getAdminCache() {
    try {
      const raw = localStorage.getItem(ADMIN_CACHE_KEY);
      const parsed = JSON.parse(raw || 'null');
      const clean = stripPinDeep(parsed);
      // Migração: cache legado com PIN é regravado sem PIN na 1ª leitura.
      if (raw && JSON.stringify(clean) !== raw) {
        localStorage.setItem(ADMIN_CACHE_KEY, JSON.stringify(clean));
      }
      return clean;
    } catch (_) { return null; }
  }

  function setAdminCache(data) {
    localStorage.setItem(ADMIN_CACHE_KEY, JSON.stringify(stripPinDeep(data || {})));
  }

  function getCachedUsers() {
    const cached = readArray(USER_CACHE_KEY, []);
    const source = cached.length ? cached : FALLBACK_USERS;
    const mapped = source.map((row) => mapUserRow(row));
    // Migração: se o cache legado tinha PIN, regrava sem PIN.
    if (cached.some((row) => row && (row.PIN !== undefined || row.pin !== undefined))) {
      try { localStorage.setItem(USER_CACHE_KEY, JSON.stringify(mapped)); } catch (_) {}
    }
    return mapped;
  }

  function getCachedResources() {
    const cached = readArray(RESOURCE_CACHE_KEY, []);
    const source = cached.length ? cached : FALLBACK_RESOURCES;
    return source.map(mapResourceRow);
  }

  // Verificador de login offline (pacote 7 auditoria): guarda SO o
  // usuario que logou online neste aparelho, sem PIN em texto claro.
  // v2 = PBKDF2-HMAC-SHA256 (WebCrypto) com salt aleatorio de 16
  // bytes e 120 mil iteracoes; PIN curto continua fraco por
  // natureza, mas forca bruta no aparelho fica cara. Verificador
  // v1 (cyrb53 iterado) ainda entra e e migrado para v2 no login.
  // Correcao definitiva segue sendo autenticacao no servidor.
  const OFFLINE_PIN_ITERATIONS = 120000;

  function offlinePinHash(salt, matricula, pin) {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    const input = `${salt}|${matricula}|${pin}`;
    for (let round = 0; round < 2000; round++) {
      for (let i = 0; i < input.length; i++) {
        const ch = input.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
      }
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    }
    return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
  }

  function bytesToBase64(bytes) {
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin);
  }

  function base64ToBytes(text) {
    const bin = atob(String(text || ''));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  }

  function constantTimeEqual(a, b) {
    const x = String(a || '');
    const y = String(b || '');
    let diff = x.length ^ y.length;
    const len = Math.max(x.length, y.length);
    for (let i = 0; i < len; i++) {
      diff |= (x.charCodeAt(i % Math.max(1, x.length)) || 0)
        ^ (y.charCodeAt(i % Math.max(1, y.length)) || 0);
    }
    return diff === 0;
  }

  async function offlinePinHashV2(saltBase64, matricula, pin, iterations) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw', enc.encode(`${matricula}|${pin}`), 'PBKDF2', false, ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits({
      name: 'PBKDF2',
      salt: base64ToBytes(saltBase64),
      iterations: Math.max(10000, Number(iterations) || OFFLINE_PIN_ITERATIONS),
      hash: 'SHA-256'
    }, key, 256);
    return bytesToBase64(new Uint8Array(bits));
  }

  async function saveOfflineLoginVerifier(user, pin) {
    try {
      const base = {
        Matricula: user.Matricula,
        Nome: user.Nome,
        Perfil: user.Perfil,
        Turno_Vinculado: user.Turno_Vinculado,
        Ativo: user.Ativo,
        atualizadoEm: new Date().toISOString()
      };
      if (window.crypto && crypto.subtle && crypto.getRandomValues) {
        const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
        localStorage.setItem(OFFLINE_LOGIN_KEY, JSON.stringify({
          ...base,
          v: 2,
          algo: 'PBKDF2-HMAC-SHA256',
          iterations: OFFLINE_PIN_ITERATIONS,
          salt,
          pinHash: await offlinePinHashV2(salt, user.Matricula, pin, OFFLINE_PIN_ITERATIONS)
        }));
      } else {
        // Sem WebCrypto (contexto nao seguro): mantem v1 em vez de
        // quebrar o login offline; migra sozinho no proximo login.
        const salt = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
        localStorage.setItem(OFFLINE_LOGIN_KEY, JSON.stringify({
          ...base, v: 1, salt,
          pinHash: offlinePinHash(salt, user.Matricula, pin)
        }));
      }
    } catch (err) {
      try { console.warn('Verificador offline nao gravado:', err && err.message); } catch (_) {}
    }
  }

  function readOfflineLoginVerifier() {
    try {
      const parsed = JSON.parse(localStorage.getItem(OFFLINE_LOGIN_KEY) || 'null');
      return parsed && parsed.Matricula && parsed.pinHash ? parsed : null;
    } catch (_) { return null; }
  }

  async function authenticateLocal(matricula, pin, turno) {
    const verifier = readOfflineLoginVerifier();
    const identityOk = verifier
      && String(verifier.Ativo || 'SIM').toUpperCase() === 'SIM'
      && (!matricula
        ? String(verifier.Perfil || '').toUpperCase() === 'MOTORISTA'
        : String(verifier.Matricula) === String(matricula));
    let pinOk = false;
    if (identityOk) {
      try {
        pinOk = Number(verifier.v) >= 2
          ? constantTimeEqual(
              await offlinePinHashV2(verifier.salt, verifier.Matricula, pin, verifier.iterations),
              verifier.pinHash)
          : constantTimeEqual(
              offlinePinHash(verifier.salt, verifier.Matricula, pin),
              verifier.pinHash);
      } catch (_) { pinOk = false; }
    }
    if (!identityOk || !pinOk) {
      throw apiError(
        'Sem internet e sem login anterior neste aparelho. Conecte-se para entrar a primeira vez.',
        'INVALID_CREDENTIALS'
      );
    }
    // Migra verificador v1 para PBKDF2 sem exigir novo login online.
    if (!(Number(verifier.v) >= 2)) {
      await saveOfflineLoginVerifier(mapUserRow(verifier), pin);
    }
    const local = mapUserRow(verifier);
    if (!ALLOWED_ROLES.includes(local.Perfil)) {
      throw apiError('Perfil sem permissão de acesso.', 'FORBIDDEN');
    }
    const selectedTurn = ['ADMIN_GERAL', 'COORDENADOR'].includes(local.Perfil) ? turno : local.Turno_Vinculado;
    return {
      token: `offline-${local.Matricula}-${Date.now()}`,
      localFallback: true,
      expiresIn: 8 * 3600,
      Matricula: local.Matricula,
      Nome: local.Nome,
      Perfil: local.Perfil,
      Turno: selectedTurn,
      Turno_Vinculado: local.Turno_Vinculado,
      user: local
    };
  }

  async function fetchUserRowRemote(matricula, pin = '') {
    const sb = getSupabase();
    if (sb) {
      try {
        if (matricula) {
          const { data, error } = await withTimeout(
            sb.from('usuarios').select(USUARIO_SELECT_AUTH).eq('matricula', matricula).maybeSingle(),
            6000
          );
          if (error) throw error;
          return data;
        }
        if (pin) {
          const { data, error } = await withTimeout(
            sb.from('usuarios').select(USUARIO_SELECT_AUTH).eq('pin', pin).eq('perfil', 'MOTORISTA').eq('ativo', 'SIM').limit(2),
            6000
          );
          if (error) throw error;
          if (Array.isArray(data) && data.length > 1) {
            throw apiError('PIN compartilhado por mais de um motorista. Informe também sua matrícula.', 'INVALID_INPUT');
          }
          return Array.isArray(data) && data.length ? data[0] : null;
        }
      } catch (err) {
        if (isAuthorizationError(err)) throw err;
      }
    }

    if (matricula) {
      const rows = await restRequest(`usuarios?select=${USUARIO_SELECT_AUTH}&matricula=eq.${encodeURIComponent(matricula)}&limit=1`);
      return Array.isArray(rows) && rows.length ? rows[0] : null;
    }
    if (pin) {
      const rows = await restRequest(
        `usuarios?select=${USUARIO_SELECT_AUTH}&pin=eq.${encodeURIComponent(pin)}&perfil=eq.MOTORISTA&ativo=eq.SIM&limit=2`
      );
      if (Array.isArray(rows) && rows.length > 1) {
        throw apiError('PIN compartilhado por mais de um motorista. Informe também sua matrícula.', 'INVALID_INPUT');
      }
      return Array.isArray(rows) && rows.length ? rows[0] : null;
    }
    return null;
  }

  async function authenticate(credentials) {
    const matricula = String(credentials.Matricula || '').trim();
    const pin = String(credentials.PIN === null || credentials.PIN === undefined ? '' : credentials.PIN).trim();
    const turno = String(credentials.Turno || 'Turno B').trim();

    if (!navigator.onLine) {
      return authenticateLocal(matricula, pin, turno);
    }

    try {
      const data = await fetchUserRowRemote(matricula, pin);
      if (!data) throw apiError('Matrícula, PIN ou status inválido.', 'INVALID_CREDENTIALS');

      const userComPin = mapUserRow(data, true);
      if (userComPin.PIN !== pin || userComPin.Ativo !== 'SIM') {
        throw apiError('Matrícula, PIN ou status inválido.', 'INVALID_CREDENTIALS');
      }
      if (!ALLOWED_ROLES.includes(userComPin.Perfil)) {
        throw apiError('Perfil sem permissão de acesso.', 'FORBIDDEN');
      }
      const user = mapUserRow(data);
      const selectedTurn = ['ADMIN_GERAL', 'COORDENADOR'].includes(user.Perfil) ? turno : user.Turno_Vinculado;
      await saveOfflineLoginVerifier(user, pin);

      return {
        token: `sb-${user.Matricula}-${Date.now()}`,
        expiresIn: 12 * 3600,
        Matricula: user.Matricula,
        Nome: user.Nome,
        Perfil: user.Perfil,
        Turno: selectedTurn,
        Turno_Vinculado: user.Turno_Vinculado,
        user
      };
    } catch (err) {
      if (isAuthorizationError(err)) throw err;
      const translated = translateSupabaseError(err);
      if (translated.code === 'NETWORK_ERROR') {
        return authenticateLocal(matricula, pin, turno);
      }
      throw translated;
    }
  }

  // Espelho Apps Script removido (pacote 7): chamadas antigas viram
  // no-op para nao espalhar remocao por todos os fluxos de escrita.
  async function mirrorToSheets() {
    return false;
  }

  // =========================================================================
  // 5. OPERAÇÕES DE ESCRITA NO SUPABASE (REST DIRETO) + FILA OFFLINE
  // =========================================================================
  function assertPermission(session, checkFn, message = 'Seu perfil não tem permissão para esta ação.') {
    if (!session) throw apiError('Faça login para continuar.', 'AUTH_REQUIRED');
    if (!checkFn()) throw apiError(message, 'FORBIDDEN');
  }

  const turnKey = window.Util.turnKey;

  // Turno invalido/ausente devolve '' — NUNCA 'Turno B' silencioso
  // (meta, passagem e cadastro iam para o turno errado). Quem
  // escreve em turno especifico valida o '' e rejeita; ultimo_turno
  // de frota grava '' honesto quando ninguem sabe o turno.
  function normalizeShiftForSql(value) {
    const key = turnKey(value);
    if (key === 'A') return 'Turno A';
    if (key === 'B') return 'Turno B';
    if (key === 'C') return 'Turno C';
    return '';
  }

  // ---- Validação de escrita (item 4, revisão 11/12/2026) ----
  // Turno da escrita vem do vínculo da sessão, não do payload:
  // perfil de turno único só escreve no próprio turno (payload
  // divergente = FORBIDDEN, nunca reescrito em silêncio).
  // ADMIN_GERAL escreve em turno específico A/B/C (payload ou sessão);
  // "Geral"/"TODOS" não é turno de escrita. COORDENADOR já é barrado
  // antes (somente leitura) e continua barrado.
  function assertTurnoDaSessao(session, payloadTurno) {
    const role = String(session.Perfil || '').toUpperCase();
    const pedido = turnKey(payloadTurno);
    if (role === 'ADMIN_GERAL') {
      if (pedido && !['A', 'B', 'C', 'TODOS', 'GERAL', 'ALL'].includes(pedido)) {
        throw apiError('Turno inválido. Selecione um turno específico (A, B ou C) para lançar.', 'INVALID_INPUT');
      }
      const alvo = ['A', 'B', 'C'].includes(pedido)
        ? pedido
        : turnKey(session.Turno);
      if (!['A', 'B', 'C'].includes(alvo)) {
        throw apiError('Selecione um turno específico (A, B ou C) para lançar.', 'INVALID_INPUT');
      }
      return normalizeShiftForSql(alvo);
    }
    const vinculado = turnKey(session.Turno_Vinculado || session.Turno);
    if (!['A', 'B', 'C'].includes(vinculado)) {
      throw apiError('Sessão sem turno vinculado. Entre novamente.', 'FORBIDDEN');
    }
    if (pedido && pedido !== vinculado && pedido !== 'TODOS' && pedido !== 'GERAL') {
      throw apiError(
        `Você só pode lançar no seu turno vinculado (Turno ${vinculado}).`,
        'FORBIDDEN'
      );
    }
    return normalizeShiftForSql(vinculado);
  }

  function assertQuantidadeInteiraPositiva(valor, rotulo = 'A quantidade') {
    const qtd = Number(valor);
    if (!Number.isInteger(qtd) || qtd <= 0) {
      throw apiError(`${rotulo} deve ser um número inteiro maior que zero.`, 'INVALID_INPUT');
    }
    return qtd;
  }

  function assertTextoObrigatorio(valor, rotulo) {
    const texto = String(valor === null || valor === undefined ? '' : valor).trim();
    if (!texto) throw apiError(`${rotulo} é obrigatório.`, 'INVALID_INPUT');
    return texto;
  }

  // Data de escrita precisa existir no calendario: '2026-02-31'
  // passava no regex antigo e o Date rolava para 03/03 em
  // silencio. Leitura legada nao passa por aqui.
  function assertDataIsoValida(valor, rotulo) {
    const texto = String(valor === null || valor === undefined ? '' : valor).trim();
    if (!window.Util.isDataIsoValida(texto)) {
      throw apiError(`${rotulo} inválida.`, 'INVALID_INPUT');
    }
    return texto;
  }

  // Data operacional de correcao/relatorio/passagem: janela da
  // retencao (14 dias) ate amanha (Turno C/relogio). Data arbitraria
  // antiga/futura gravava fechamento/correcao fora da operacao e
  // sumia das leituras (janela curta) sem ninguem ver.
  function assertDataOperacionalJanela(valor, rotulo) {
    const texto = assertDataIsoValida(valor, rotulo);
    const min = dateDaysAgoStr(14);
    const maxDate = new Date(); maxDate.setDate(maxDate.getDate() + 1);
    const pad = (n) => String(n).padStart(2, '0');
    const max = `${maxDate.getFullYear()}-${pad(maxDate.getMonth() + 1)}-${pad(maxDate.getDate())}`;
    if (texto < min || texto > max) {
      throw apiError(`${rotulo} fora da janela operacional (ultimos 14 dias). Confira a data.`, 'INVALID_INPUT');
    }
    return texto;
  }

  function assertTimestampValido(valor, rotulo) {
    const texto = String(valor === null || valor === undefined ? '' : valor).trim();
    const prefixo = texto.slice(0, 10);
    // Só ISO estrito vai ao banco: sufixo livre (ISO#aleatório,
    // "2026-12-15 apj2er...") é lido pelo Postgres como timezone
    // e rejeitado com time zone "..." not recognized. Sem offset,
    // a hora é de parede de America/Bahia — nunca do aparelho.
    const m = texto.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/);
    if (!m || !window.Util.isDataIsoValida(prefixo)) {
      throw apiError(`${rotulo} inválido.`, 'INVALID_INPUT');
    }
    if (m[4] === undefined) return texto; // data pura AAAA-MM-DD
    if (Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6] || 0) > 59) {
      throw apiError(`${rotulo} inválido.`, 'INVALID_INPUT');
    }
    if (!m[8]) {
      const instante = window.Util.instanteHoraBahia(
        Number(m[1]), Number(m[2]), Number(m[3]),
        Number(m[4]), Number(m[5]));
      const ms = Number(String(m[7] || '0').padEnd(3, '0').slice(0, 3));
      return new Date(instante.getTime() + Number(m[6] || 0) * 1000 + ms).toISOString();
    }
    const t = new Date(texto).getTime();
    if (Number.isNaN(t)) throw apiError(`${rotulo} inválido.`, 'INVALID_INPUT');
    return new Date(t).toISOString();
  }

  // Catálogo oficial (modelos) + componente + meta, como registrar_entrada.
  async function fetchComponenteCatalogo(modeloBaseBruto, componente) {
    const modeloBase = window.Util.normalizarModeloBase(modeloBaseBruto);
    const modelRows = await restRequest(
      `modelos?select=*&modelo_base=ilike.${encodeURIComponent(modeloBase)}&limit=1`
    );
    const modelRow = Array.isArray(modelRows) && modelRows.length ? mapModelRow(modelRows[0]) : null;
    if (!modelRow) {
      throw apiError(`Modelo "${modeloBase}" não encontrado no catálogo oficial do banco.`, 'NOT_FOUND');
    }
    const comp = modelRow.Componentes.find(
      (c) => c.Nome && window.Util.normNomeChave(c.Nome) === window.Util.normNomeChave(componente)
    );
    if (!comp) {
      throw apiError(`Componente "${componente}" não pertence ao modelo ${modeloBase}.`, 'INVALID_INPUT');
    }
    return { modelRow, componente: comp };
  }

  // Lote ativo pela identidade canônica MODELO+CÓDIGO: lote antigo
  // "562" (EQE) e novo "EQE 562" são o mesmo lote — sem duplicar
  // e sem migração. Devolve a linha como está no banco.
  async function fetchLoteAtivo(nomeLote, modeloBase) {
    const canonico = window.Util.normalizarLote(modeloBase, nomeLote);
    const base = canonico ? canonico.modeloBase : window.Util.normalizarModeloBase(modeloBase);
    const rows = assertLeituraCompleta(await restRequestPaginado(
      `lotes?select=*&modelo_base=ilike.${encodeURIComponent(base)}&ativo=eq.SIM&order=id_lote.asc`,
      { pagina: 500, teto: 5000 }
    ), 'Lotes do modelo');
    const lista = Array.isArray(rows) ? rows : [];
    return lista.find((row) =>
      window.Util.mesmoLoteCanonico(row.modelo_base, row.nome_lote, base, nomeLote)
    ) || null;
  }

  // Total já enviado (não estornado) de lote+componente, opcionalmente
  // ignorando um apontamento (edição). Identidade CANÔNICA: a leitura
  // funde grafias ("560" + "EQE 560"), então o teto também soma todas
  // — consultar só a grafia exata deixava passar da meta (pacote 4).
  async function fetchEnviadoTotal(nomeLote, modeloBase, componente, ignorarId = '') {
    const base = window.Util.normalizarModeloBase(modeloBase);
    const chave = window.Util.chaveComponenteLote(base, nomeLote, componente);
    // Sem filtro ilike de componente: o Postgres nao casa acento/
    // espaco duplo ('Caixárias' x 'Caixarias') e a grafia variante
    // ficava fora do teto. Modelo filtra no banco; a identidade
    // canonica do componente filtra aqui.
    // Paginado e fail-closed: histórico do modelo acima do teto
    // antigo subcontava o enviado e o teto deixava passar da meta.
    const rows = assertLeituraCompleta(await restRequestPaginado(
      `apontamentos?select=id_apontamento,nome_lote,modelo_base,componente,qtd_enviada,status&modelo_base=ilike.${encodeURIComponent(base)}&order=id_apontamento.asc`,
      { pagina: 1000, teto: 20000 }
    ), 'Histórico de apontamentos do modelo');
    const vistos = new Set();
    return (Array.isArray(rows) ? rows : [])
      .filter((r) => window.Util.chaveComponenteLote(r.modelo_base, r.nome_lote, r.componente) === chave)
      .filter((r) => String(r.status || '').toUpperCase() !== 'ESTORNADO')
      .filter((r) => !ignorarId || String(r.id_apontamento) !== String(ignorarId))
      .filter((r) => {
        const id = String(r.id_apontamento || '');
        if (!id) return true;
        if (vistos.has(id)) return false;
        vistos.add(id);
        return true;
      })
      .reduce((sum, r) => sum + (Number(r.qtd_enviada) || 0), 0);
  }

  // Saldo agregado fundindo grafias do mesmo lote+componente, igual
  // à leitura (somarSaldoComponente): teto de entrada não pode olhar
  // só a linha da grafia exata e ignorar o recebido na outra.
  async function fetchSaldoComponenteCanonico(modeloBase, nomeLote, componente) {
    const base = window.Util.normalizarModeloBase(modeloBase);
    const rows = assertLeituraCompleta(await restRequestPaginado(
      `estoque_saldo?select=*&modelo_base=ilike.${encodeURIComponent(base)}&order=id.asc`,
      { pagina: 1000, teto: 10000 }
    ), 'Saldo do modelo');
    const mapeadas = (Array.isArray(rows) ? rows : []).map(mapEstoqueSaldoRow);
    return window.Util.somarSaldoComponente(mapeadas, base, nomeLote, componente);
  }


  // =========================================================================
  // Alocação AVULSO sem duplicar entre aparelhos (pacote 6 auditoria,
  // sem migração/RPC): dois aparelhos alocando o mesmo pool criavam
  // dois destinos e estornavam as mesmas entradas (o segundo estorno
  // virava "já estornada" = sucesso) — palete duplicado no lote.
  // Agora o destino RESERVA as entradas consumidas em config_frota
  // (chave alocacoes_avulso, escrita CAS do pacote 5) antes de
  // gravar: reserva ativa sobre a mesma entrada, ou sobre o mesmo
  // lote+componente destino, bloqueia a segunda alocação. A reserva
  // só sai quando o destino é estornado (desfeita), quando todas as
  // fontes foram estornadas e a sobra existe (concluída), ou por
  // expiração de segurança (destino nunca gravou: 15 min; sobra
  // nunca gravou: 24 h). Aparelho em versão antiga não reserva —
  // a proteção vale entre aparelhos atualizados.
  // =========================================================================
  const ALOCACOES_AVULSO_CHAVE = 'alocacoes_avulso';
  async function lerReservasAvulso() {
    const leitura = await lerConfigFrotaChave(ALOCACOES_AVULSO_CHAVE);
    const lista = parseConfigFrotaValor(ALOCACOES_AVULSO_CHAVE, leitura.valorRaw, []);
    return (Array.isArray(lista) ? lista : []).filter(
      (r) => r && typeof r === 'object' && r.grupo && Array.isArray(r.entradas));
  }
  async function statusEntradasPorId(ids) {
    const unicos = [...new Set((ids || []).map((id) => String(id || '')).filter(Boolean))];
    const mapa = new Map();
    for (let i = 0; i < unicos.length; i += 50) {
      const lote = unicos.slice(i, i + 50);
      const rows = await restRequest(
        `entradas_estoque?select=id_entrada,status,nome_lote,modelo_base,componente,qtd_recebida&id_entrada=in.(${lote.map(encodeURIComponent).join(',')})&limit=100`
      );
      (Array.isArray(rows) ? rows : []).forEach((r) => mapa.set(String(r.id_entrada), r));
    }
    return mapa;
  }
  // Grupos cuja reserva já pode sair, pelo estado REAL das entradas
  // (estornado nunca ressuscita, então podar é seguro mesmo com
  // leitura um instante velha).
  async function gruposReservaAvulsoPodaveis(lista) {
    const podaveis = new Set();
    const agora = Date.now();
    for (const r of lista) {
      const ids = [r.destino_id, r.sobra_id, ...(r.entradas || [])].filter(Boolean);
      const status = await statusEntradasPorId(ids);
      const destino = status.get(String(r.destino_id || ''));
      const idadeMs = agora - (new Date(r.criado_em || '').getTime() || agora);
      const fontesEstornadas = (r.entradas || []).every((id) => {
        const row = status.get(String(id));
        return row && String(row.status || '').toUpperCase() === 'ESTORNADO';
      });
      if (destino && String(destino.status || '').toUpperCase() === 'ESTORNADO') {
        podaveis.add(String(r.grupo));
      } else if (!destino && idadeMs > 15 * 60000) {
        podaveis.add(String(r.grupo));
      } else if (fontesEstornadas && (!r.sobra_id || status.has(String(r.sobra_id)))) {
        podaveis.add(String(r.grupo));
      } else if (fontesEstornadas && idadeMs > 24 * 3600000) {
        podaveis.add(String(r.grupo));
      }
    }
    return podaveis;
  }
  async function reservarAlocacaoAvulso(meta, destinoId, loteChave, modeloBase, componente, destinoQtd) {
    const grupo = String(meta?.grupo || '').trim();
    const entradas = [...new Set((Array.isArray(meta?.entradas) ? meta.entradas : [])
      .map((id) => String(id || '').trim()).filter(Boolean))];
    if (!grupo || !entradas.length || entradas.length > 50) {
      throw apiError('Alocação AVULSO sem identificação das entradas consumidas. Atualize o app e tente de novo.', 'INVALID_INPUT');
    }
    // Fonte precisa estar ATIVA e ser do pool/modelo/componente na
    // hora da reserva: entrada já consumida por outra alocação
    // concluída não entra de novo.
    const statusFontes = await statusEntradasPorId(entradas);
    for (const id of entradas) {
      const row = statusFontes.get(id);
      if (!row || String(row.status || '').toUpperCase() === 'ESTORNADO'
        || String(row.nome_lote || '').trim().toUpperCase() !== 'AVULSO'
        || window.Util.chaveComponenteLote(row.modelo_base, 'AVULSO', row.componente)
          !== window.Util.chaveComponenteLote(modeloBase, 'AVULSO', componente)) {
        throw apiError(
          'Uma entrada do pool AVULSO já foi consumida ou mudou. Atualize a tela do Estoque e tente de novo — nada foi alterado.',
          'INVALID_INPUT'
        );
      }
    }
    // Conservacao de quantidade (Pacote 1 graves): destino +
    // sobra = soma das fontes, conferido contra o BANCO na
    // reserva — nao so pelo calculo da tela. Fonte de 1 palete
    // gerando destino de 10 (harness da revisao) morre aqui,
    // antes de gravar qualquer coisa.
    const fontesQtd = {};
    let fontesTotal = 0;
    for (const id of entradas) {
      const qtdFonte = Number(statusFontes.get(id)?.qtd_recebida);
      if (!Number.isInteger(qtdFonte) || qtdFonte <= 0) {
        throw apiError(
          'Entrada do pool AVULSO sem quantidade válida. Atualize a tela do Estoque e tente de novo — nada foi alterado.',
          'INVALID_INPUT'
        );
      }
      fontesQtd[id] = qtdFonte;
      fontesTotal += qtdFonte;
    }
    const destinoQtdNum = Number(destinoQtd ?? meta.destino_qtd);
    if (!Number.isInteger(destinoQtdNum) || destinoQtdNum <= 0 || destinoQtdNum > fontesTotal) {
      throw apiError(
        `Alocação AVULSO não conserva quantidade: destino de ${destinoQtdNum || 0} paletes contra ${fontesTotal} nas entradas consumidas. Atualize a tela do Estoque e tente de novo — nada foi alterado.`,
        'INVALID_INPUT'
      );
    }
    const sobraEsperada = fontesTotal - destinoQtdNum;
    const sobraId = meta.sobra_id ? String(meta.sobra_id) : '';
    if ((sobraEsperada > 0) !== Boolean(sobraId) ||
        (meta.sobra_qtd !== undefined && meta.sobra_qtd !== null &&
         Number(meta.sobra_qtd) !== sobraEsperada)) {
      throw apiError(
        `Alocação AVULSO não conserva quantidade: sobra esperada de ${sobraEsperada} paletes não bate com a sobra informada. Atualize a tela do Estoque e tente de novo — nada foi alterado.`,
        'INVALID_INPUT'
      );
    }
    if (Array.isArray(meta.consumo) && meta.consumo.length) {
      const consumoOk = meta.consumo.length === entradas.length && meta.consumo.every((c) => {
        const id = String(c?.id || c?.ID_Entrada || '');
        return entradas.includes(id) &&
          Number(c.qtd) === fontesQtd[id] &&
          Number(c.usado) > 0 && Number(c.usado) <= fontesQtd[id] &&
          Number(c.sobra) === fontesQtd[id] - Number(c.usado);
      }) && meta.consumo.reduce((sum, c) => sum + Number(c.usado), 0) === destinoQtdNum;
      if (!consumoOk) {
        throw apiError(
          'Alocação AVULSO não conserva quantidade: o plano de consumo não bate com as entradas do pool. Atualize a tela do Estoque e tente de novo — nada foi alterado.',
          'INVALID_INPUT'
        );
      }
    }
    const atuais = await lerReservasAvulso();
    const podaveis = await gruposReservaAvulsoPodaveis(atuais);
    const reserva = {
      grupo,
      destino_id: String(destinoId),
      destino_qtd: destinoQtdNum,
      sobra_id: sobraId,
      sobra_qtd: sobraEsperada,
      entradas,
      fontes_qtd: fontesQtd,
      fontes_total: fontesTotal,
      modelo_base: modeloBase,
      componente,
      lote_chave: loteChave,
      criado_em: new Date().toISOString()
    };
    await atualizarConfigFrota(ALOCACOES_AVULSO_CHAVE, [], (atualBruto) => {
      const lista = (Array.isArray(atualBruto) ? atualBruto : [])
        .filter((r) => r && r.grupo && !podaveis.has(String(r.grupo)));
      const mesma = lista.find((r) => String(r.grupo) === grupo);
      if (mesma) {
        const entradasMesma = [...new Set((mesma.entradas || []).map(String))].sort();
        if (String(mesma.destino_id) !== String(destinoId) ||
            entradasMesma.join(',') !== [...entradas].sort().join(',') ||
            (mesma.destino_qtd !== undefined && Number(mesma.destino_qtd) !== destinoQtdNum) ||
            (mesma.sobra_qtd !== undefined && Number(mesma.sobra_qtd) !== sobraEsperada) ||
            String(mesma.sobra_id || '') !== sobraId) {
          throw apiError('Grupo de alocação reutilizado com outro destino/quantidade. Tente de novo.', 'INVALID_INPUT');
        }
        // Reserva legada sem quantidades: completa com o esperado
        // conferido agora, para a sobra validar depois.
        let completou = false;
        if (mesma.destino_qtd === undefined || mesma.sobra_qtd === undefined ||
            !mesma.fontes_qtd) {
          Object.assign(mesma, {
            destino_qtd: destinoQtdNum, sobra_qtd: sobraEsperada,
            fontes_qtd: fontesQtd, fontes_total: fontesTotal,
            modelo_base: modeloBase, componente
          });
          completou = true;
        }
        return { gravar: completou || lista.length !== (Array.isArray(atualBruto) ? atualBruto.length : 0), valor: lista, resultado: true };
      }
      const conflito = lista.find((r) =>
        String(r.lote_chave || '') === loteChave
        || (r.entradas || []).some((id) => entradas.includes(String(id))));
      if (conflito) {
        throw apiError(
          'Outra alocação do AVULSO está em andamento com este material/lote. Aguarde sincronizar, atualize a tela e tente de novo — nada foi alterado.',
          'INVALID_INPUT'
        );
      }
      if (lista.length >= 50) {
        const err = apiError('Muitas alocações AVULSO em andamento. Aguarde e tente de novo.', 'SERVER_ERROR');
        err.status = 503;
        throw err;
      }
      return { valor: [...lista, reserva], resultado: true };
    });
    return grupo;
  }
  async function liberarReservaAvulso(grupo) {
    if (!grupo) return;
    await atualizarConfigFrota(ALOCACOES_AVULSO_CHAVE, [], (atualBruto) => {
      const lista = Array.isArray(atualBruto) ? atualBruto : [];
      const nova = lista.filter((r) => String(r?.grupo || '') !== String(grupo));
      return { gravar: nova.length !== lista.length, valor: nova, resultado: true };
    }).catch(() => {});
  }
  // Sobra/restauração da alocação só grava com a reserva do grupo
  // viva; estorno de fonte reservada por outro grupo bloqueia.
  async function assertGrupoAlocacaoAvulso(grupo, esperado = {}) {
    const lista = await lerReservasAvulso();
    const reserva = lista.find((r) => String(r.grupo) === String(grupo));
    if (!reserva) {
      throw apiError(
        'Reserva desta alocação AVULSO não localizada (pode ter expirado ou sido desfeita). Confira o pool e o lote antes de tentar de novo.',
        'INVALID_INPUT'
      );
    }
    // Sobra/restauracao conferem com o esperado gravado na
    // reserva (Pacote 1 graves): sobra maior que fontes-destino
    // criava palete do nada no pool. Reserva legada sem
    // quantidades so confere identidade (id/fonte), para nao
    // travar alocacao enfileirada pela versao anterior.
    if (esperado.tipo === 'sobra') {
      if (String(reserva.sobra_id || '') !== String(esperado.idEntrada || '') ||
          (reserva.sobra_qtd !== undefined && Number(esperado.qtd) !== Number(reserva.sobra_qtd))) {
        throw apiError(
          'Sobra da alocação AVULSO não conserva quantidade com as entradas consumidas. Confira o pool e o lote antes de tentar de novo — nada foi alterado.',
          'INVALID_INPUT'
        );
      }
    } else if (esperado.tipo === 'restauracao') {
      const fonteId = String(esperado.fonteId || '');
      const qtdFonte = reserva.fontes_qtd ? Number(reserva.fontes_qtd[fonteId]) : NaN;
      if (!(reserva.entradas || []).map(String).includes(fonteId) ||
          (Number.isFinite(qtdFonte) && Number(esperado.qtd) !== qtdFonte)) {
        throw apiError(
          'Restauração da alocação AVULSO não conserva quantidade com a entrada original. Confira o pool e o lote antes de tentar de novo — nada foi alterado.',
          'INVALID_INPUT'
        );
      }
    }
    return reserva;
  }
  async function assertEstornoFonteAvulsoPermitido(idEntrada, grupoPayload) {
    const lista = await lerReservasAvulso();
    const reserva = lista.find((r) => (r.entradas || []).map(String).includes(String(idEntrada)));
    if (!reserva) return;
    const podaveis = await gruposReservaAvulsoPodaveis([reserva]);
    if (podaveis.has(String(reserva.grupo))) {
      await liberarReservaAvulso(reserva.grupo);
      return;
    }
    if (String(grupoPayload || '') !== String(reserva.grupo)) {
      throw apiError(
        'Esta entrada do AVULSO está reservada por uma alocação em andamento. Aguarde ela concluir e atualize a tela.',
        'INVALID_INPUT'
      );
    }
  }

  // Materiais finalizados (Eric 14/12 18:56): lista em config_frota,
  // chave materiais_finalizados. Leitura direta do banco na hora de
  // gravar: aparelho com cache velho nao lanca viagem fantasma em
  // material ja finalizado por outro aparelho.
  async function fetchMateriaisFinalizados() {
    // Fail-closed (pacote 5): erro de leitura ou JSON ilegível NÃO
    // vira lista vazia — antes, uma falha de rede liberava lançamento
    // em material finalizado (viagem fantasma). O erro sobe: rede/5xx
    // enfileira na fila offline e tenta de novo, sem perder a ação.
    const leitura = await lerConfigFrotaChave('materiais_finalizados');
    return window.Util.normalizarMateriaisFinalizados(
      parseConfigFrotaValor('materiais_finalizados', leitura.valorRaw, []));
  }
  // Lotes finalizados (Eric 14/12 18:47): config_frota chave
  // lotes_finalizados. Finalizado sai de pendentes/cobrança e o
  // saldo não vira viagem — entrada/alocação/lançamento novos
  // bloqueiam na camada de dados, não só na tela (pacote 4).
  async function fetchLotesFinalizados() {
    // Fail-closed igual a fetchMateriaisFinalizados (pacote 5).
    const leitura = await lerConfigFrotaChave('lotes_finalizados');
    return window.Util.normalizarLotesFinalizados(
      parseConfigFrotaValor('lotes_finalizados', leitura.valorRaw, []));
  }
  async function assertLoteNaoFinalizado(modelo, nomeLote) {
    if (String(nomeLote || '').trim().toUpperCase() === 'AVULSO') return;
    const lista = await fetchLotesFinalizados();
    if (window.Util.loteEstaFinalizado(lista, modelo, nomeLote)) {
      throw apiError(
        `Lote finalizado: ${window.Util.rotuloLote(modelo, nomeLote)}. ` +
        'Entrada, alocação e lançamento bloqueados. Reabra o lote no Cockpit se ele voltou.',
        'INVALID_INPUT'
      );
    }
  }
  // Lancamento da operacao so em lote de expedicao/piso: lote
  // unico do estoque nao recebe viagem (Eric 16/12), nem por
  // cliente antigo/cache. Entrada de estoque continua nos dois.
  async function assertLoteExpedicao(modelo, nomeLote) {
    const leitura = await lerConfigFrotaChave('lotes_estoque');
    const lista = window.Util.normalizarLotesEstoque(
      parseConfigFrotaValor('lotes_estoque', leitura.valorRaw, []));
    if (window.Util.loteEhEstoque(lista, modelo, nomeLote)) {
      throw apiError(
        `Lote ${window.Util.rotuloLote(modelo, nomeLote)} é lote único do estoque e não recebe lançamento da operação.`,
        'INVALID_INPUT'
      );
    }
  }
  async function assertMaterialNaoFinalizado(modelo, nomeLote, componente) {
    const lista = await fetchMateriaisFinalizados();
    if (window.Util.materialEstaFinalizado(lista, modelo, nomeLote, componente)) {
      throw apiError(
        `Material finalizado: ${window.Util.rotuloLote(modelo, nomeLote)} · ${componente}. ` +
        'Lançamento bloqueado para não gerar viagem fantasma. Reabra o material no Estoque se ele voltou.',
        'INVALID_INPUT'
      );
    }
  }

  // PATCH/DELETE que não atinge linha nenhuma NÃO é sucesso.
  function assertLinhasAfetadas(rows, mensagemNaoEncontrado) {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw apiError(mensagemNaoEncontrado, 'NOT_FOUND');
    }
    return rows;
  }

  // Timestamp de etapa de frota coerente: parseável, não futuro
  // (tolerância de relógio 5 min), não anterior à etapa anterior e
  // não velho demais para ser desta operação (fila offline longa).
  // Sem isso o SLA era falsificável com um timestamp qualquer.
  function assertTimestampEtapa(iso, anteriorIso, rotulo = 'Horário da etapa') {
    // Usa o ISO normalizado (sem offset = parede da Bahia), nunca
    // o texto cru no fuso do aparelho.
    const normalizado = assertTimestampValido(iso, rotulo);
    const t = new Date(normalizado || '').getTime();
    if (Number.isNaN(t)) {
      throw apiError(`${rotulo} inválido.`, 'INVALID_INPUT');
    }
    const agora = Date.now();
    if (t > agora + 5 * 60000) {
      throw apiError(`${rotulo} está no futuro. Confira o relógio do aparelho.`, 'INVALID_INPUT');
    }
    if (t < agora - 48 * 3600000) {
      throw apiError(`${rotulo} é antigo demais para esta operação.`, 'INVALID_INPUT');
    }
    if (anteriorIso) {
      const anterior = new Date(String(anteriorIso).split('#')[0]).getTime();
      if (!Number.isNaN(anterior) && t < anterior) {
        throw apiError(`${rotulo} é anterior à etapa anterior do ciclo.`, 'INVALID_INPUT');
      }
    }
    return new Date(t).toISOString();
  }

  function diffMinutes(startIso, endIso) {
    const s = new Date(startIso || '').getTime();
    const e = new Date(endIso || '').getTime();
    if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return 0;
    return Math.round((e - s) / 60000);
  }

  // Identidade do titular: nome/matrícula canônicos (Eric 14/12 —
  // motorista bloqueado na própria frota por acento, espaço duplo ou
  // zero à esquerda na matrícula gravada). Não afrouxa para outro
  // motorista: continua exigindo matrícula ou nome completo iguais.
  function canonMatricula(v) {
    const t = String(v || '').trim().toUpperCase();
    return /^\d+$/.test(t) ? (t.replace(/^0+/, '') || '0') : t;
  }
  function canonNomeMotorista(v) {
    return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .trim().toUpperCase().replace(/\s+/g, ' ');
  }
  // Trava motorista = matricula + turno (Eric 16/12): com as duas
  // matriculas presentes, matricula manda e nome igual NAO libera
  // homonimo; turno gravado divergente tambem nao libera (outro
  // turno nao interfere). Legado sem matricula na frota: so nome
  // completo igual no mesmo turno (ou turno gravado ausente).
  function turnoCompativel(turnoGravado, turnoSessao) {
    const gravado = turnKey(turnoGravado);
    const sessao = turnKey(turnoSessao);
    if (!['A', 'B', 'C'].includes(gravado) || !['A', 'B', 'C'].includes(sessao)) return true;
    return gravado === sessao;
  }
  function isSameDriverRecord(frotaRow, motoristaNome, matricula, turno) {
    if (!frotaRow) return false;
    if (!turnoCompativel(frotaRow.turno_atual, turno)) return false;
    const rowMat = canonMatricula(frotaRow.matricula_atual);
    const rowNome = canonNomeMotorista(frotaRow.motorista_atual);
    const mat = canonMatricula(matricula);
    const nome = canonNomeMotorista(motoristaNome);
    if (mat && rowMat) return mat === rowMat;
    if (nome && rowNome && nome === rowNome) return true;
    return false;
  }

  // Caso Angelo Jose (14/12 21:52): sessao com nome curto
  // ("Angelo Jose"), frota travada para ele, mas o ciclo gravado
  // com nome completo e matricula que nao bate com a da sessao
  // (ausente ou de cadastro duplicado) — avancar_etapa_frota so
  // olhava a matricula do ciclo e respondia "pertence a outro
  // motorista". Sem afrouxar: matricula igual libera direto;
  // sem ela, so libera se o nome da sessao for o comeco exato
  // (token a token) do nome completo do ciclo/frota E esse
  // nome completo for o UNICO do registro do turno com esse
  // comeco (homonimo completo diferente bloqueia). Quem chama
  // ainda exige a frota travada para o motorista da sessao.
  function nomeEhComecoDe(nomeCurto, nomeCompleto) {
    const curto = canonNomeMotorista(nomeCurto).split(' ').filter(Boolean);
    const completo = canonNomeMotorista(nomeCompleto).split(' ').filter(Boolean);
    if (!curto.length || curto.length > completo.length) return false;
    return curto.every((token, i) => token === completo[i]);
  }
  function nomeCurtoLinkadoUnico(motoristaNome, nomeCompletoAlvo, registroNomes) {
    const alvo = canonNomeMotorista(nomeCompletoAlvo);
    if (!alvo || !nomeEhComecoDe(motoristaNome, alvo)) return false;
    const candidatos = [...new Set((registroNomes || [])
      .map((n) => canonNomeMotorista(n))
      .filter((n) => n && nomeEhComecoDe(motoristaNome, n)))];
    // Variantes curtas do mesmo nome ("ANGELO", "ANGELO JOSE")
    // nao sao homonimos: so contam os nomes maximais, que nao
    // sao comeco de outro candidato.
    const maximais = candidatos.filter((n) =>
      !candidatos.some((outro) => outro !== n && nomeEhComecoDe(n, outro)));
    return maximais.length === 1 && maximais[0] === alvo;
  }
  function isSameCycleDriver(ciclo, frotaRow, motoristaNome, matricula, registroNomes, turno) {
    if (!ciclo) return false;
    if (!turnoCompativel(ciclo.turno, turno)) return false;
    const cicloMat = canonMatricula(ciclo.matricula);
    const mat = canonMatricula(matricula);
    if (cicloMat && mat) return cicloMat === mat;
    const registro = [...(registroNomes || []), ciclo.motorista, frotaRow?.motorista_atual];
    return nomeCurtoLinkadoUnico(motoristaNome, ciclo.motorista, registro);
  }

  function isFrotaOccupiedByOther(frotaRow, motoristaNome, matricula, turno) {
    if (!frotaRow) return false;
    const status = String(frotaRow.status || 'AGUARDANDO_TURNO').trim().toUpperCase();
    if (status === 'AGUARDANDO_TURNO' || status === 'MANUTENCAO') return false;
    const hasHolder = Boolean(String(frotaRow.motorista_atual || '').trim() || String(frotaRow.matricula_atual || '').trim());
    if (!hasHolder) return false;
    return !isSameDriverRecord(frotaRow, motoristaNome, matricula, turno);
  }

  async function assertShiftOpenForOperator(session, targetShift, checkRemote = true) {
    const role = String(session.Perfil || '').toUpperCase();
    if (!['OPERADOR', 'MOTORISTA'].includes(role)) return;
    const shiftToCheck = normalizeShiftForSql(targetShift || session.Turno || session.Turno_Vinculado);
    let controls = getCachedShiftControls();
    if (checkRemote && navigator.onLine && hasValidSupabaseConfig()) {
      try {
        const remote = await restRequest('controle_turnos?select=*');
        controls = mergeShiftControls(remote);
        localStorage.setItem(SHIFT_CONTROL_CACHE_KEY, JSON.stringify(controls));
      } catch (_) {}
    }
    if (isShiftClosedForOperator(shiftToCheck, controls)) {
      throw apiError(
        `${shiftToCheck} encerrado pela liderança. Lançamentos bloqueados.`,
        'SHIFT_CLOSED'
      );
    }
  }

  async function executeSupabaseWrite(payload, session) {
    if (!hasValidSupabaseConfig()) {
      throw apiError('Configuração do Supabase ausente.', 'CONFIG_REQUIRED');
    }

    const role = String(session.Perfil || '').toUpperCase();
    const isAdmin = role === 'ADMIN_GERAL';
    const isLeader = role === 'LIDER_TURNO';
    const isSupport = role === 'SUPORTE_TURNO';
    const isEstoquista = role === 'ESTOQUISTA';
    const isMotorista = role === 'MOTORISTA';
    const isOperador = role === 'OPERADOR';
    const isGestao = isAdmin || isLeader || isSupport;

    // COORDENADOR é somente leitura de verdade: nenhuma ação de escrita
    // passa pela camada de dados, mesmo chamada direto (sem botão na UI).
    if (role === 'COORDENADOR') {
      throw apiError('Perfil Coordenador é somente leitura: Cockpit, Relatórios e Frotas para acompanhar, sem alterar a operação.', 'FORBIDDEN');
    }

    try {
      if (payload.action === 'test_connection') {
        await restRequest('usuarios?select=matricula&limit=1');
        return {
          ok: true,
          message: 'Supabase conectado e sincronizado com sucesso!'
        };
      }

      if (payload.action === 'alterar_status_turno') {
        assertPermission(
          session,
          () => isAdmin || isLeader || isSupport,
          'Apenas Liderança, Suporte ou Admin Geral podem abrir ou encerrar turnos.'
        );
        const targetTurn = normalizeShiftForSql(payload.Turno || session.Turno);
        if (!targetTurn) {
          throw apiError('Selecione um turno específico (A, B ou C) para abrir ou encerrar.', 'INVALID_INPUT');
        }
        const nextStatus = String(payload.Status || '').trim().toUpperCase();
        if (!['ABERTO', 'ENCERRADO'].includes(nextStatus)) {
          throw apiError('Status de turno inválido.', 'INVALID_INPUT');
        }
        if ((isLeader || isSupport) && turnKey(targetTurn) !== turnKey(session.Turno_Vinculado)) {
          throw apiError('Você só pode abrir ou encerrar o seu próprio turno.', 'FORBIDDEN');
        }

        const nowIso = new Date().toISOString();
        const actor = `${session.Nome} (${session.Matricula})`;
        await restRequest('controle_turnos?on_conflict=turno', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: {
            turno: targetTurn,
            status: nextStatus,
            atualizado_por: actor,
            atualizado_em: nowIso
          }
        });

        const allControls = await restRequestPaginado('controle_turnos?select=*&order=turno.asc', { pagina: 100, teto: 200 });
        const mergedControls = mergeShiftControls(allControls);
        localStorage.setItem(SHIFT_CONTROL_CACHE_KEY, JSON.stringify(mergedControls));

        return {
          ok: true,
          mensagem: nextStatus === 'ENCERRADO'
            ? `${targetTurn} encerrado! Operadores e motoristas bloqueados.`
            : `${targetTurn} aberto! Operadores e motoristas liberados.`,
          shiftControls: mergedControls
        };
      }

      // ---------------------------------------------------------------------
      // MÓDULO DE CONTROLE DE ESTOQUE (ENTRADAS APPEND-ONLY + SALDO AGREGADO)
      // ---------------------------------------------------------------------
      if (payload.action === 'registrar_entrada') {
        assertPermission(
          session,
          () => isEstoquista || isOperador || isAdmin || isLeader || isSupport,
          'Apenas Estoquista, Operador, Liderança, Suporte ou Admin podem registrar entradas no estoque.'
        );

        const qtd = assertQuantidadeInteiraPositiva(payload.Qtd_Recebida, 'A quantidade recebida');
        let nomeLote = String(payload.Nome_Lote || '').trim();
        const modeloBase = window.Util.normalizarModeloBase(payload.Modelo_Base);
        const componente = String(payload.Componente || '').trim();
        const turno = assertTurnoDaSessao(session, payload.Turno);
        const isAvulso = nomeLote.toUpperCase() === 'AVULSO';
        if (!nomeLote || !modeloBase || !componente) {
          throw apiError('Lote, modelo e componente são obrigatórios para registrar a entrada.', 'INVALID_INPUT');
        }

        // Valida componente e meta oficial direto na tabela `modelos` do banco
        const modelRows = await restRequest(`modelos?select=*&modelo_base=ilike.${encodeURIComponent(modeloBase)}&limit=1`);
        const modelRow = Array.isArray(modelRows) && modelRows.length ? mapModelRow(modelRows[0]) : null;
        if (!modelRow) {
          throw apiError(`Modelo "${modeloBase}" não encontrado no catálogo oficial do banco.`, 'NOT_FOUND');
        }

        const compCatalog = modelRow.Componentes.find(
          (c) => window.Util.normNomeChave(c.Nome) === window.Util.normNomeChave(componente)
        );
        if (!compCatalog) {
          throw apiError(`Componente "${componente}" não pertence ao modelo ${modeloBase}.`, 'INVALID_INPUT');
        }
        if (modeloBase === 'SA2/SA6') {
          throw apiError('Modelo legado SA2/SA6 não recebe lançamento novo: escolha SA2 ou SA6.', 'INVALID_INPUT');
        }

        // Idempotência igual à do apontamento (pacote 4): replay da
        // fila/rede com o mesmo ID e mesmos dados é sucesso sem
        // gravar de novo; entrada ESTORNADA nunca ressuscita (o
        // merge-duplicates antigo voltava o status para ATIVO) e ID
        // reutilizado com outros dados é erro, não sobrescrita.
        const idEntrada = String(payload.ID_Entrada || `EN-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`);
        const existentesEntrada = await restRequest(
          `entradas_estoque?select=*&id_entrada=eq.${encodeURIComponent(idEntrada)}&limit=1`
        );
        const entradaExistente = Array.isArray(existentesEntrada) && existentesEntrada.length
          ? existentesEntrada[0] : null;
        if (entradaExistente) {
          if (String(entradaExistente.status || '').toUpperCase() === 'ESTORNADO') {
            throw apiError(
              'Esta entrada já foi estornada e não pode ser recriada. Lance uma nova entrada.',
              'INVALID_INPUT'
            );
          }
          const identica = window.Util.chaveComponenteLote(
              entradaExistente.modelo_base, entradaExistente.nome_lote, entradaExistente.componente)
            === window.Util.chaveComponenteLote(modeloBase, isAvulso ? 'AVULSO' : nomeLote, compCatalog.Nome)
            && Number(entradaExistente.qtd_recebida) === qtd;
          if (!identica) {
            throw apiError('ID de entrada já utilizado com outros dados. Lance uma nova entrada.', 'INVALID_INPUT');
          }
          // Replay de destino AVULSO tambem conserva: destino ja
          // gravado maior que as fontes nao vira sucesso silencioso.
          if (payload._alocacaoAvulso && !isAvulso) {
            const fontesReplay = await statusEntradasPorId(payload._alocacaoAvulso.entradas || []);
            const totalFontesReplay = [...fontesReplay.values()]
              .reduce((sum, row) => sum + (Number(row.qtd_recebida) || 0), 0);
            if (!totalFontesReplay || qtd > totalFontesReplay) {
              throw apiError(
                'Alocação AVULSO não conserva quantidade com as entradas consumidas. Confira o pool e o lote antes de tentar de novo.',
                'INVALID_INPUT'
              );
            }
          }
          const saldoReplay = await fetchSaldoComponenteCanonico(
            modeloBase, entradaExistente.nome_lote, compCatalog.Nome).catch(() => null);
          return {
            ok: true,
            jaGravada: true,
            ID_Entrada: idEntrada,
            entrada: mapEntradaEstoqueRow(entradaExistente),
            saldo: saldoReplay,
            mensagem: 'Entrada já estava gravada.'
          };
        }

        // Valida lote ativo (exceto pool AVULSO) e teto Entrado + qtd <= Meta (D5)
        if (!isAvulso) {
          const loteAtivo = await fetchLoteAtivo(nomeLote, modeloBase);
          if (!loteAtivo) {
            throw apiError(`Lote "${window.Util.rotuloLote(modeloBase, nomeLote)}" não está ativo ou não foi encontrado.`, 'NOT_FOUND');
          }
          // Grava com o nome como está no lote (linkage do trigger),
          // mesmo se o operador digitou outra variação do código.
          nomeLote = String(loteAtivo.nome_lote || nomeLote).trim();
          await assertLoteNaoFinalizado(modeloBase, nomeLote);
          await assertMaterialNaoFinalizado(modeloBase, nomeLote, compCatalog.Nome);

          // Saldo fundido por grafias canônicas (pacote 4): recebido
          // na grafia antiga conta no teto igual ao da grafia nova.
          const currentSaldo = await fetchSaldoComponenteCanonico(modeloBase, nomeLote, compCatalog.Nome);
          const entradoAtual = Number(currentSaldo?.Entrado_Total) || 0;
          const metaOficial = Number(compCatalog.Meta) || 0;

          // Teto de entrada: meta, ou o total já enviado ao piso se ele
          // passou da meta (acerto de divergência "Piso sem Entrada" —
          // sem isso o acerto era cortado/bloqueado e o furo nunca baixava).
          let tetoEntrada = metaOficial;
          if (entradoAtual + qtd > metaOficial) {
            let enviadoAtual = Number(currentSaldo?.Enviado_Total) || 0;
            // Fail-closed (pacote 6): leitura do enviado truncada/
            // falhando NÃO vira teto pela meta em silêncio — o erro
            // sobe (503 enfileira e tenta de novo).
            const enviadoApont = await fetchEnviadoTotal(nomeLote, modeloBase, compCatalog.Nome);
            enviadoAtual = Math.max(enviadoAtual, enviadoApont);
            tetoEntrada = Math.max(metaOficial, enviadoAtual);
          }
          if (entradoAtual + qtd > tetoEntrada && !(payload.forcar_excedente && (isAdmin || isLeader))) {
            throw apiError(
              `Quantidade (${entradoAtual + qtd}) ultrapassa a meta do lote (${metaOficial} paletes). Falta receber: ${Math.max(0, tetoEntrada - entradoAtual)}.`,
              'INVALID_INPUT'
            );
          }
        }

        const nowIso = assertTimestampValido(
          payload.DataHora || new Date().toISOString(), 'A data/hora da entrada');
        const dataRefEntrada = payload.Data_Ref
          ? assertDataIsoValida(payload.Data_Ref, 'A data operacional da entrada')
          : assertDataIsoValida(
            /^\d{4}-\d{2}-\d{2}/.test(nowIso) ? nowIso.slice(0, 10) : window.Util.todayStr(new Date(nowIso)),
            'A data operacional da entrada');
        const row = {
          id_entrada: idEntrada,
          data_hora: nowIso,
          data_ref: dataRefEntrada,
          hora_ref: String(payload.Hora_Ref || new Date().toTimeString().slice(0, 8)),
          estoquista: String(session.Nome || '').trim(),
          matricula_estoquista: String(session.Matricula || '').trim(),
          turno,
          nome_lote: isAvulso ? 'AVULSO' : nomeLote,
          modelo_base: modeloBase,
          componente: compCatalog.Nome,
          qtd_recebida: qtd,
          origem: String(payload.Origem || '').trim(),
          status: 'ATIVO',
          motivo_estorno: '',
          observacao_auditoria: ''
        };

        // Alocação AVULSO (pacote 6): destino reserva as fontes
        // antes de gravar; sobra/restauração exige a reserva viva.
        let grupoReservaAvulso = '';
        if (payload._alocacaoAvulso && !isAvulso) {
          grupoReservaAvulso = await reservarAlocacaoAvulso(
            payload._alocacaoAvulso, idEntrada,
            window.Util.chaveComponenteLote(modeloBase, nomeLote, compCatalog.Nome),
            modeloBase, compCatalog.Nome, qtd
          );
        } else if (payload._alocacaoGrupo && isAvulso) {
          await assertGrupoAlocacaoAvulso(payload._alocacaoGrupo, {
            tipo: payload._alocacaoTipo || '',
            idEntrada,
            qtd,
            fonteId: payload._alocacaoFonteId || ''
          });
        }
        // ignore-duplicates: corrida com o mesmo ID não sobrescreve
        // nem ressuscita estornado; a conferência prévia acima já
        // validou replay idêntico × ID reutilizado.
        try {
          await restRequest('entradas_estoque?on_conflict=id_entrada', {
            method: 'POST',
            headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
            body: row
          });
        } catch (errInsert) {
          // Destino não gravou: solta a reserva para não travar o pool.
          if (grupoReservaAvulso) await liberarReservaAvulso(grupoReservaAvulso);
          throw errInsert;
        }

        mirrorToSheets({ ...payload, ...row, ID_Entrada: idEntrada });

        // Saldo fundido por grafias para feedback imediato.
        const updatedSaldo = await fetchSaldoComponenteCanonico(
          modeloBase, row.nome_lote, compCatalog.Nome).catch(() => null);

        return {
          ok: true,
          ID_Entrada: idEntrada,
          entrada: mapEntradaEstoqueRow(row),
          saldo: updatedSaldo,
          mensagem: `Entrada registrada: ${row.nome_lote} · ${compCatalog.Nome} +${qtd} paletes.`
        };
      }

      if (payload.action === 'estornar_entrada') {
        assertPermission(
          session,
          () => isEstoquista || isOperador || isAdmin || isLeader || isSupport,
          'Apenas Estoquista, Operador, Liderança, Suporte ou Admin podem estornar entradas de estoque.'
        );

        const idEntrada = String(payload.ID_Entrada || '').trim();
        const motivo = String(payload.Motivo_Estorno || '').trim();
        if (!idEntrada) throw apiError('ID da entrada não informado.', 'INVALID_INPUT');
        if (!motivo) throw apiError('O motivo do estorno é obrigatório.', 'INVALID_INPUT');

        const existingRows = await restRequest(
          `entradas_estoque?select=*&id_entrada=eq.${encodeURIComponent(idEntrada)}&limit=1`
        );
        const existing = Array.isArray(existingRows) && existingRows.length ? existingRows[0] : null;
        if (!existing) throw apiError('Entrada de estoque não encontrada.', 'NOT_FOUND');
        if (String(existing.status || '').toUpperCase() === 'ESTORNADO') {
          return { ok: true, jaEstornada: true, mensagem: 'Entrada já estava estornada.' };
        }
        // Turno/dono do registro (pacote 4): entrada de lote só
        // estorna quem é do turno dela (Admin Geral qualquer turno),
        // igual ao apontamento. Pool AVULSO é compartilhado entre
        // turnos e a alocação estorna entrada de turno anterior —
        // por isso AVULSO não trava por turno.
        const ehAvulso = String(existing.nome_lote || '').trim().toUpperCase() === 'AVULSO';
        if (!isAdmin && !ehAvulso
          && turnKey(existing.turno) !== turnKey(session.Turno_Vinculado)) {
          throw apiError(
            'Você só pode estornar entradas do seu próprio turno. ' +
            'Entrada de outro turno: liderança daquele turno ou Admin Geral.',
            'FORBIDDEN'
          );
        }

        if (ehAvulso) {
          await assertEstornoFonteAvulsoPermitido(idEntrada, payload._alocacaoGrupo);
        }
        const horaAgora = window.Util.formatarDataHora(new Date());
        const auditoria = `Estornado por ${session.Nome} (${session.Matricula}) às ${horaAgora}: ${motivo}`;

        // PATCH atômico: só estorna se ainda não estiver estornada
        // (toque duplo/dois aparelhos não reescrevem a auditoria).
        const updated = await restRequest(
          `entradas_estoque?id_entrada=eq.${encodeURIComponent(idEntrada)}&status=neq.ESTORNADO`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: {
            status: 'ESTORNADO',
            motivo_estorno: motivo,
            observacao_auditoria: auditoria
          }
        });
        if (!Array.isArray(updated) || !updated.length) {
          const recheck = await restRequest(
            `entradas_estoque?select=id_entrada,status&id_entrada=eq.${encodeURIComponent(idEntrada)}&limit=1`
          ).catch(() => []);
          if (Array.isArray(recheck) && recheck.length
            && String(recheck[0].status || '').toUpperCase() === 'ESTORNADO') {
            return { ok: true, jaEstornada: true, mensagem: 'Entrada já estava estornada.' };
          }
          throw apiError('Entrada de estoque não encontrada.', 'NOT_FOUND');
        }

        // Estornar o destino desfaz a alocação: solta a reserva.
        const reservasAtuais = await lerReservasAvulso().catch(() => []);
        const reservaDestino = reservasAtuais.find(
          (r) => String(r.destino_id || '') === idEntrada);
        if (reservaDestino) await liberarReservaAvulso(reservaDestino.grupo);

        mirrorToSheets({
          ...payload,
          ID_Entrada: idEntrada,
          Motivo_Estorno: motivo,
          Observacao_Auditoria: auditoria
        });

        return { ok: true, mensagem: 'Entrada estornada e saldo recalculado.' };
      }

      // ---------------------------------------------------------------------
      // MÓDULO DE FROTAS E CICLOS DE VIAGENS (TRAVA DE TITULARIDADE + LEAD TIME)
      // ---------------------------------------------------------------------
      // Frotas (item 4): identidade SEMPRE da sessão (motorista,
      // matrícula e turno do payload são ignorados), transições de
      // etapa conferidas contra frotas_patio + ciclos_viagens, e
      // PATCH com return=representation (0 linhas não é sucesso).
      // Nada de upsert que cria frota fantasma ou troca o titular.
      const frotaIdentidade = () => ({
        motorista: String(session.Nome || '').trim().toUpperCase(),
        matricula: String(session.Matricula || '').trim()
      });
      const fetchFrotaAtual = async (frota) => {
        const rows = await restRequest(`frotas_patio?select=*&frota=eq.${encodeURIComponent(frota)}&limit=1`);
        return Array.isArray(rows) && rows.length ? rows[0] : null;
      };
      // CAS nas transições de frota (pacote 3 auditoria): o PATCH
      // só grava se a linha ainda estiver exatamente como quem
      // validou a transição leu (versão atualizado_em + status +
      // viagem + etapa). Outro aparelho no meio = 0 linhas =
      // conflito transitório (503): a fila tenta de novo e a
      // transição é revalidada/reconciliada, nunca sobrescreve a
      // etapa mais nova com a leitura velha.
      const patchFrota = async (frota, esperado, bodyOriginal) => {
        const base = esperado || await fetchFrotaAtual(frota);
        if (!base) throw apiError('Frota não encontrada no pátio.', 'NOT_FOUND');
        const body = { ...bodyOriginal };
        // Trigger bloquear_frota_ocupada compara nome gravado x novo
        // literal: sessao de nome curto ("ANGELO JOSE") avancando a
        // propria frota gravada com nome completo travava no banco
        // depois de gravar o ciclo. Sem migracao: patch de transicao
        // preserva o titular GRAVADO quando e a mesma pessoa
        // (matricula igual ou um nome comeco do outro).
        const titularGravado = String(base.motorista_atual || '').trim();
        const titularNovo = String(body.motorista_atual || '').trim();
        if (titularGravado && titularNovo
          && canonNomeMotorista(titularGravado) !== canonNomeMotorista(titularNovo)
          && (isSameDriverRecord(base, titularNovo, body.matricula_atual, body.turno_atual || base.turno_atual)
            || nomeEhComecoDe(titularNovo, titularGravado)
            || nomeEhComecoDe(titularGravado, titularNovo))) {
          body.motorista_atual = titularGravado.toUpperCase();
          if (String(base.matricula_atual || '').trim()) {
            body.matricula_atual = String(base.matricula_atual).trim();
          }
        }
        // Marcadores de carga herdada/passagem nao sobrevivem a
        // estado terminal sem viagem nem a troca de viagem: senao
        // a proxima viagem nasce "herdada" falsa (proxima=/destino2=
        // velhos no ponto, marca na observacao).
        const limparMarcadores = (texto) => String(texto || '')
          .replace(/\[PASSAGEM-AUTOMATICA-CARREGADA\]/g, '')
          .replace(/\[CARGA-HERDADA-PASSAGEM\]/g, '')
          .replace(/;proxima=[^;\s]+;destino2=[^;]*/g, '')
          .replace(/Passagem automática · CARREGADA[^;]*/g, '')
          .replace(/Carga herdada[^.]*\./g, '')
          .replace(/Descarga herdada[^.]*\./g, '')
          .replace(/Entrega 2 herdada[^.]*\./g, '')
          .replace(/\s{2,}/g, ' ').trim();
        const statusNovo = String(body.status || base.status || '').trim().toUpperCase();
        const viagemNova = body.viagem_atual_id !== undefined
          ? String(body.viagem_atual_id || '') : String(base.viagem_atual_id || '');
        const terminalSemViagem = ['DISPONIVEL', 'AGUARDANDO_TURNO', 'MANUTENCAO'].includes(statusNovo)
          && !viagemNova;
        // Troca p/ viagem NOVA (iniciar carregamento): marcador da
        // anterior sai. Ativar entrega 2 herdada (EM_ROTA) mantem.
        const trocouViagem = body.viagem_atual_id !== undefined
          && viagemNova && viagemNova !== String(base.viagem_atual_id || '')
          && statusNovo === 'CARREGANDO';
        if (terminalSemViagem || trocouViagem) {
          if (body.ponto_referencia === undefined) {
            const limpo = limparMarcadores(base.ponto_referencia);
            if (limpo !== String(base.ponto_referencia || '').trim()) body.ponto_referencia = limpo;
          } else if (terminalSemViagem) {
            body.ponto_referencia = limparMarcadores(body.ponto_referencia);
          }
          if (body.observacao === undefined) {
            const limpo = limparMarcadores(base.observacao);
            if (limpo !== String(base.observacao || '').trim()) body.observacao = limpo;
          } else if (terminalSemViagem) {
            body.observacao = limparMarcadores(body.observacao);
          }
        }
        // Um único or= (só a versão vazia legada): repetir or= na
        // query não é garantido no PostgREST. Viagem/etapa vazias
        // ficam fora — versão+status já são o CAS.
        const filtroEq = (campo, valor) => {
          const v = String(valor ?? '').trim();
          return v ? `${campo}=eq.${encodeURIComponent(v)}` : null;
        };
        // Timestamp legado com sufixo livre no filtro CAS faz o
        // Postgres rejeitar a etapa inteira (time zone "..." not
        // recognized). Filtro só com ISO válido; ilegível fica fora
        // (status+viagem continuam o CAS) e o body grava ISO novo.
        const filtroTimestampEq = (campo, valor) => {
          const v = String(valor ?? '').trim().split('#')[0].trim();
          if (!v || Number.isNaN(new Date(v).getTime())
            || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:?\d{2})?$/.test(v)) {
            return null;
          }
          return `${campo}=eq.${encodeURIComponent(v)}`;
        };
        const filtros = [
          `frota=eq.${encodeURIComponent(frota)}`,
          filtroTimestampEq('atualizado_em', base.atualizado_em),
          filtroEq('status', base.status),
          filtroEq('viagem_atual_id', base.viagem_atual_id),
          filtroTimestampEq('etapa_inicio', base.etapa_inicio)
        ].filter(Boolean);
        const updated = await restRequest(`frotas_patio?${filtros.join('&')}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body
        });
        if (!Array.isArray(updated) || !updated.length) {
          const latest = await fetchFrotaAtual(frota);
          if (!latest) throw apiError('Frota não encontrada no pátio.', 'NOT_FOUND');
          const conflito = apiError(
            `A frota ${frota} foi atualizada em outro aparelho ao mesmo tempo. Tentando de novo com o estado atual.`,
            'NETWORK_ERROR'
          );
          conflito.status = 503;
          throw conflito;
        }
        return updated[0];
      };
      const assertGestaoDoTurno = (turnoAlvo) => {
        if ((isLeader || isSupport) && turnKey(turnoAlvo) !== turnKey(session.Turno_Vinculado)) {
          throw apiError('Você só pode agir nas frotas do seu próprio turno.', 'FORBIDDEN');
        }
      };

      // Passagem automática (Eric 15/12): marcadores em texto livre
      // (sem migração) preservam frota CARREGADA/local/viagem para o
      // próximo só descarregar/retornar, sem viagem nova. A viagem
      // fechada conta para quem fez/deixou no descarregamento.
      const MARCA_PASSAGEM_AUTO_CARREGADA = '[PASSAGEM-AUTOMATICA-CARREGADA]';
      const MARCA_CARGA_HERDADA = '[CARGA-HERDADA-PASSAGEM]';
      const textoFrotaPassagem = (row) => `${row?.ponto_referencia || ''} ${row?.observacao || ''}`;
      const ehCargaPassagem = (row) => Boolean(row?.viagem_atual_id)
        && textoFrotaPassagem(row).includes(MARCA_PASSAGEM_AUTO_CARREGADA);
      const ehCargaHerdada = (row) => Boolean(row?.viagem_atual_id)
        && textoFrotaPassagem(row).includes(MARCA_CARGA_HERDADA);
      const proximaEntregaPassagem = (row) => {
        const m = textoFrotaPassagem(row).match(/proxima=([^;\s]+);destino2=([^;]+)/);
        if (!m) return null;
        try {
          return { idViagem: decodeURIComponent(m[1]), destino: decodeURIComponent(m[2]).trim() };
        } catch (_) { return null; }
      };
      const fetchCicloViagem = async (idViagem) => {
        if (!idViagem) return null;
        const rows = await restRequest(
          `ciclos_viagens?select=*&id_viagem=eq.${encodeURIComponent(idViagem)}&limit=1`
        );
        return Array.isArray(rows) && rows.length ? rows[0] : null;
      };
      const appendAuditoriaCiclo = (ciclo, texto) => {
        const atual = String(ciclo?.ocorrencia || '').trim();
        if (atual.includes(texto)) return atual;
        return [atual, texto].filter(Boolean).join(' | ');
      };
      // Titular com nome curto de sessao x nome completo gravado
      // (caso Angelo): matricula/nome exatos liberam direto; sem
      // eles, so link unico nome curto -> completo no registro do
      // turno. Homonimo completo diferente continua bloqueado.
      const souTitularFrota = async (row, motoristaNome, matriculaNome, turnoRef) => {
        if (!row) return false;
        if (!turnoCompativel(row.turno_atual, turnoRef)) return false;
        if (isSameDriverRecord(row, motoristaNome, matriculaNome, turnoRef)) return true;
        if (canonMatricula(row.matricula_atual) && canonMatricula(matriculaNome)) return false;
        if (!nomeEhComecoDe(motoristaNome, row.motorista_atual)
          && !nomeEhComecoDe(row.motorista_atual, motoristaNome)) return false;
        const turnoAlvo = turnoRef || row.turno_atual;
        const [patioRows, recursoRows, cicloRows] = await Promise.all([
          restRequest('frotas_patio?select=motorista_atual,turno_atual').catch(() => []),
          restRequest('recursos_turno?select=nome,turno_vinculado&tipo=eq.MOTORISTA&ativo=eq.SIM').catch(() => []),
          restRequest('ciclos_viagens?select=motorista,turno&status=eq.EM_CURSO').catch(() => [])
        ]);
        const mesmoTurno = (t) => !t || ['ALL', 'TODOS', 'GERAL'].includes(turnKey(t))
          || turnKey(t) === turnKey(turnoAlvo);
        const registro = [
          ...(Array.isArray(patioRows) ? patioRows : []).filter((r) => mesmoTurno(r.turno_atual)).map((r) => r.motorista_atual),
          ...(Array.isArray(recursoRows) ? recursoRows : []).filter((r) => mesmoTurno(r.turno_vinculado)).map((r) => r.nome),
          ...(Array.isArray(cicloRows) ? cicloRows : []).filter((r) => mesmoTurno(r.turno)).map((r) => r.motorista),
          row.motorista_atual
        ];
        return nomeCurtoLinkadoUnico(motoristaNome, row.motorista_atual, registro)
          || nomeCurtoLinkadoUnico(row.motorista_atual, motoristaNome, [...registro, motoristaNome]);
      };

      if (payload.action === 'assumir_frota') {
        assertPermission(session, () => isMotorista, 'Apenas motorista pode assumir uma frota.');
        const frota = assertTextoObrigatorio(payload.frota, 'A frota').toUpperCase();
        const { motorista, matricula } = frotaIdentidade();
        const turno = assertTurnoDaSessao(session, payload.turno);

        const allPatio = await restRequest('frotas_patio?select=*');
        const patio = Array.isArray(allPatio) ? allPatio : [];
        let otherActive = null;
        for (const row of patio) {
          if (row.frota === frota
            || ['AGUARDANDO_TURNO', 'MANUTENCAO'].includes(String(row.status || '').toUpperCase())) continue;
          if (await souTitularFrota(row, motorista, matricula, turno)) { otherActive = row; break; }
        }
        if (otherActive) {
          throw apiError(
            `Você já está conduzindo a frota ${otherActive.frota}. Faça a passagem de turno dela antes de assumir outra.`,
            'FORBIDDEN'
          );
        }

        const current = patio.find((row) => row.frota === frota) || null;
        const statusAtual = String(current?.status || '').toUpperCase();
        if (current && statusAtual === 'MANUTENCAO' && !payload.forcar) {
          throw apiError(`A frota ${frota} está sinalizada em MANUTENÇÃO.`, 'FORBIDDEN');
        }
        if (current && await souTitularFrota(current, motorista, matricula, turno)
          && ['CARREGANDO', 'EM_ROTA', 'DESCARREGANDO', 'RETORNANDO'].includes(statusAtual)) {
          throw apiError(
            `A frota ${frota} já está em viagem com você. Finalize o ciclo antes de assumir de novo.`,
            'FORBIDDEN'
          );
        }
        if (isFrotaOccupiedByOther(current, motorista, matricula, turno)
          && !await souTitularFrota(current, motorista, matricula, turno)) {
          throw apiError(
            `Frota bloqueada! Em condução por ${current.motorista_atual} (${current.turno_atual || 'outro turno'}). Aguarde a passagem de turno.`,
            'FORBIDDEN'
          );
        }

        const nowIso = new Date().toISOString();
        const cargaPassagem = statusAtual === 'AGUARDANDO_TURNO' && ehCargaPassagem(current);
        const localAtual = cargaPassagem
          ? String(current.local_atual || 'Tenda 10').trim()
          : String(payload.local_atual || current?.local_atual || 'Tenda 10').trim();
        const pontoRef = cargaPassagem
          ? String(current.ponto_referencia || '').trim()
          : (payload.ponto_referencia !== undefined
            ? String(payload.ponto_referencia).trim()
            : String(current?.ponto_referencia || '').trim());
        // Carregada deixada no descarregamento: próximo assume já
        // DESCARREGANDO no local, só descarrega/retorna. Se a carga
        // ainda aguardava saída (CARREGANDO no fim do turno), assume
        // CARREGANDO para seguir a mesma viagem do motorista anterior.
        const aguardavaSaida = cargaPassagem && /aguardando sa[ií]da/i.test(textoFrotaPassagem(current));
        // Re-assumir a propria frota gravada com nome completo:
        // preservar o titular gravado p/ trigger nao barrar o
        // nome curto da sessao (mesma defesa do patchFrota).
        const souTitularAssumir = !cargaPassagem && current
          && String(current.motorista_atual || '').trim()
          && await souTitularFrota(current, motorista, matricula, turno);
        const titularAssumir = souTitularAssumir
          ? String(current.motorista_atual).trim().toUpperCase() : motorista;
        const matriculaAssumir = titularAssumir !== motorista
          && String(current?.matricula_atual || '').trim()
          ? String(current.matricula_atual).trim() : matricula;
        const updateBody = cargaPassagem ? {
          local_atual: localAtual,
          ponto_referencia: pontoRef,
          status: aguardavaSaida ? 'CARREGANDO'
            : (current.destino && String(current.destino).trim() !== localAtual ? 'EM_ROTA' : 'DESCARREGANDO'),
          motorista_atual: motorista,
          matricula_atual: matricula,
          turno_atual: turno,
          destino: aguardavaSaida ? '' : String(current.destino || localAtual).trim(),
          viagem_atual_id: String(current.viagem_atual_id || ''),
          etapa_inicio: nowIso,
          observacao: `${MARCA_CARGA_HERDADA} ${String(current.observacao || '').trim()}`.trim(),
          atualizado_em: nowIso
        } : {
          local_atual: localAtual,
          ponto_referencia: pontoRef,
          status: 'DISPONIVEL',
          motorista_atual: titularAssumir,
          matricula_atual: matriculaAssumir,
          turno_atual: turno,
          destino: '',
          viagem_atual_id: '',
          etapa_inicio: nowIso,
          observacao: '',
          atualizado_em: nowIso
        };

        if (current) {
          const atomicFilter = [
            'status.eq.AGUARDANDO_TURNO',
            'motorista_atual.eq.',
            'motorista_atual.is.null',
            ...(matricula ? [`matricula_atual.eq.${encodeURIComponent(matricula)}`] : []),
            ...(motorista ? [`motorista_atual.eq.${encodeURIComponent(motorista)}`] : []),
            // Titular gravado nome completo: filtro atomico tambem
            // aceita a linha dele (sessao nome curto nao casava).
            ...(souTitularAssumir ? [
              `motorista_atual.eq.${encodeURIComponent(String(current.motorista_atual).trim())}`,
              ...(String(current.matricula_atual || '').trim()
                ? [`matricula_atual.eq.${encodeURIComponent(String(current.matricula_atual).trim())}`] : [])
            ] : []),
            ...(payload.forcar ? ['status.eq.MANUTENCAO'] : [])
          ].join(',');
          const updatedRows = await restRequest(
            `frotas_patio?frota=eq.${encodeURIComponent(frota)}&or=(${atomicFilter})`,
            {
              method: 'PATCH',
              headers: { Prefer: 'return=representation' },
              body: updateBody
            }
          );
          if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
            const latest = await fetchFrotaAtual(frota);
            const holder = latest?.motorista_atual || 'outro motorista';
            throw apiError(`Frota bloqueada! Acabou de ser assumida por ${holder}.`, 'FORBIDDEN');
          }
        } else {
          // Frota sem linha no pátio só nasce se estiver cadastrada
          // como recurso ativo do turno — nada de frota inventada.
          const recursos = await restRequest(
            `recursos_turno?select=*&tipo=eq.FROTA&nome=ilike.${encodeURIComponent(frota)}&ativo=eq.SIM&limit=5`
          );
          const cadastrada = (Array.isArray(recursos) ? recursos : []).some((r) =>
            turnKey(r.turno_vinculado) === 'TODOS' || turnKey(r.turno_vinculado) === turnKey(turno));
          if (!cadastrada) {
            throw apiError(`Frota "${frota}" não está cadastrada para o ${turno}.`, 'NOT_FOUND');
          }
          await restRequest('frotas_patio', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: { frota, ...updateBody }
          });
        }

        if (!payload._eventoRegistrado) {
          recordMotoristaEventoBestEffort(buildMotoristaEvento({
            tipo: 'INICIO', motorista, matricula, frota, turno,
            registradoEm: payload._eventoEm || nowIso
          }));
        }
        return {
          ok: true,
          carga_herdada: cargaPassagem,
          mensagem: cargaPassagem
            ? `${frota} assumida CARREGADA em ${localAtual}: descarregue e retorne, sem viagem nova.`
            : `${frota} assumida em ${localAtual}!`
        };
      }

      if (payload.action === 'passar_turno_frota') {
        const frota = assertTextoObrigatorio(payload.frota, 'A frota').toUpperCase();
        const canForceRelease = isGestao && Boolean(payload.forcar_gestao);
        assertPermission(
          session,
          () => isMotorista || canForceRelease,
          'Apenas o motorista da frota ou a liderança (liberação forçada) pode passar o turno da frota.'
        );
        const current = await fetchFrotaAtual(frota);
        if (!current) throw apiError('Frota não encontrada no pátio.', 'NOT_FOUND');
        const statusAtual = String(current.status || '').toUpperCase();
        const { motorista, matricula } = frotaIdentidade();

        if (canForceRelease) {
          assertGestaoDoTurno(current.turno_atual || payload.turno || session.Turno_Vinculado);
        } else {
          assertTurnoDaSessao(session, payload.turno);
          if (!await souTitularFrota(current, motorista, matricula, session.Turno_Vinculado)) {
            if (statusAtual === 'AGUARDANDO_TURNO'
              && (String(current.ultimo_motorista || '').trim().toUpperCase() === motorista
                || nomeEhComecoDe(motorista, current.ultimo_motorista))) {
              return { ok: true, jaPassada: true, mensagem: `Passagem da ${frota} já estava registrada.` };
            }
            throw apiError(
              `Apenas ${current.motorista_atual || 'o motorista atual'} ou a liderança pode encerrar o turno desta frota.`,
              'FORBIDDEN'
            );
          }
        }
        const cargaHerdadaManual = ehCargaHerdada(current)
          && ['CARREGANDO', 'EM_ROTA', 'DESCARREGANDO', 'RETORNANDO'].includes(statusAtual);
        if (['CARREGANDO', 'EM_ROTA', 'DESCARREGANDO', 'RETORNANDO'].includes(statusAtual) && !cargaHerdadaManual) {
          throw apiError('Finalize a viagem em andamento antes de passar o turno da frota.', 'FORBIDDEN');
        }

        const nowIso = new Date().toISOString();
        const ultimoMotorista = String(current.motorista_atual || motorista).trim().toUpperCase();
        const ultimoTurno = normalizeShiftForSql(current.turno_atual || session.Turno_Vinculado || session.Turno);
        await patchFrota(frota, current, cargaHerdadaManual ? {
          // Repassa a carga herdada sem apagar viagem/local/destino:
          // o próximo continua só descarregando/retornando.
          local_atual: String(current.local_atual || 'Tenda 10').trim(),
          ponto_referencia: String(current.ponto_referencia || '').trim(),
          status: 'AGUARDANDO_TURNO',
          motorista_atual: '',
          matricula_atual: '',
          turno_atual: '',
          ultimo_motorista: ultimoMotorista,
          ultimo_turno: ultimoTurno,
          destino: String(current.destino || '').trim(),
          viagem_atual_id: String(current.viagem_atual_id || ''),
          etapa_inicio: nowIso,
          observacao: String(current.observacao || '').trim(),
          atualizado_em: nowIso
        } : {
          local_atual: String(payload.local_atual || current.local_atual || 'Tenda 10').trim(),
          ponto_referencia: String(payload.ponto_referencia || '').trim(),
          status: 'AGUARDANDO_TURNO',
          motorista_atual: '',
          matricula_atual: '',
          turno_atual: '',
          ultimo_motorista: ultimoMotorista,
          ultimo_turno: ultimoTurno,
          destino: '',
          viagem_atual_id: '',
          etapa_inicio: nowIso,
          observacao: String(payload.observacao || '').trim(),
          atualizado_em: nowIso
        });
        if (!payload._eventoRegistrado) {
          recordMotoristaEventoBestEffort(buildMotoristaEvento({
            tipo: 'PASSAGEM',
            motorista: ultimoMotorista,
            matricula: canForceRelease ? String(current.matricula_atual || '') : matricula,
            frota, turno: ultimoTurno, registradoEm: payload._eventoEm || nowIso
          }));
        }
        return {
          ok: true,
          mensagem: canForceRelease
            ? `${frota} liberada pela gestão para o próximo motorista.`
            : `🅿️ Passagem de turno registrada! ${frota} estacionada.`
        };
      }


      if (payload.action === 'passagem_automatica_frotas') {
        // Sistema, não favor: qualquer perfil operacional logado pode
        // disparar a varredura (motorista seguinte, liderança no
        // painel, o próprio motorista), mas a camada de dados só
        // executa no fim do turno da escala — antes disso é no-op.
        // Coordenador já foi barrado no topo (somente leitura).
        assertPermission(
          session,
          () => isMotorista || isGestao || isOperador || isEstoquista,
          'Apenas motorista, operador, estoquista ou gestão pode disparar a passagem automática.'
        );
        const agoraReal = new Date();
        const executarEm = payload.executar_em ? new Date(payload.executar_em) : agoraReal;
        if (Number.isNaN(executarEm.getTime()) || executarEm.getTime() > agoraReal.getTime() + 5 * 60000) {
          throw apiError('Horário da passagem automática inválido ou no futuro.', 'INVALID_INPUT');
        }
        const frotaFiltro = String(payload.frota || '').trim().toUpperCase();
        // Snapshot do disparo (frota.js): replay offline só passa
        // quem era titular/status/etapa/viagem no momento da
        // varredura. Sem snapshot (fila antiga), valem as defesas
        // de janela/etapa/status abaixo.
        const snapshots = new Map(
          (Array.isArray(payload.snapshot_frotas) ? payload.snapshot_frotas : [])
            .map((item) => [String(item?.frota || '').trim().toUpperCase(), item])
            .filter(([frotaSnapshot]) => frotaSnapshot)
        );
        const patioRows = await restRequest('frotas_patio?select=*');
        const patio = (Array.isArray(patioRows) ? patioRows : [])
          .filter((row) => !frotaFiltro || String(row.frota || '').toUpperCase() === frotaFiltro);
        const processadas = [];
        const ignoradas = [];

        const registrarEventoPassagemAuto = async ({ frota, motoristaEvento, matriculaEvento, turnoEvento, janela }) => {
          const evento = buildMotoristaEvento({
            tipo: 'PASSAGEM',
            motorista: motoristaEvento,
            matricula: matriculaEvento,
            frota,
            turno: turnoEvento,
            registradoEm: janela.fim.toISOString(),
            idEvento: `PASSAGEM-AUTO-${String(frota).replace(/[^A-Za-z0-9_-]/g, '-')}-${janela.dataOperacional}-${janela.chave}`
          });
          cacheMotoristaEvento(evento);
          try {
            await restRequest('motorista_turno_eventos?on_conflict=id_evento', {
              method: 'POST',
              headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
              body: evento
            });
          } catch (_) { /* best-effort: auditoria principal fica na frota/ciclo */ }
          return evento;
        };

        for (const row of patio) {
          const frota = String(row.frota || '').trim().toUpperCase();
          const status = String(row.status || '').trim().toUpperCase();
          const turnoAtual = normalizeShiftForSql(row.turno_atual || row.ultimo_turno);
          if (!frota || !turnoAtual || status === 'MANUTENCAO') continue;

          // Já passada automaticamente: só garante o evento
          // determinístico (replay/retry sem duplicar passagem).
          if (status === 'AGUARDANDO_TURNO') {
            if (!String(row.observacao || '').includes('[PASSAGEM AUTOMÁTICA')) continue;
            const janela = window.Util.janelaPassagemMotorista(turnoAtual, executarEm);
            if (!janela || janela.estado !== 'VENCIDA') continue;
            // Replay só completa o evento da passagem que está
            // gravada nesta frota — nunca carimba a janela atual
            // numa passagem automática antiga de outro dia/turno.
            const marcaEsperada = `[PASSAGEM AUTOMÁTICA ${janela.dataOperacional} ${turnoAtual}]`;
            if (!String(row.observacao || '').includes(marcaEsperada)) continue;
            const etapaPassagem = row.etapa_inicio ? new Date(row.etapa_inicio) : null;
            if (!etapaPassagem || Number.isNaN(etapaPassagem.getTime())
              || Math.abs(etapaPassagem.getTime() - janela.fim.getTime()) > 60000) continue;
            await registrarEventoPassagemAuto({
              frota,
              motoristaEvento: row.ultimo_motorista,
              matriculaEvento: '',
              turnoEvento: turnoAtual,
              janela
            });
            ignoradas.push({ frota, motivo: 'ja_passada' });
            continue;
          }
          if (!String(row.motorista_atual || '').trim() && !String(row.matricula_atual || '').trim()) continue;
          const janela = window.Util.janelaPassagemMotorista(turnoAtual, executarEm);
          if (!janela || janela.estado !== 'VENCIDA') {
            if (janela) ignoradas.push({ frota, motivo: 'antes_do_fim', fim: janela.fim.toISOString() });
            continue;
          }
          // Replay antigo não força passagem fora da janela: a
          // mesma ocorrência precisa continuar vencida AGORA
          // (antes do próximo início do mesmo turno e do teto de
          // 18 h). Executar_em velho, sozinho, não autoriza nada.
          const janelaAgora = window.Util.janelaPassagemMotorista(turnoAtual, agoraReal);
          if (!janelaAgora || janelaAgora.estado !== 'VENCIDA'
            || janelaAgora.dataOperacional !== janela.dataOperacional
            || janelaAgora.fim.getTime() !== janela.fim.getTime()) {
            ignoradas.push({ frota, motivo: 'janela_expirada' });
            continue;
          }
          if (!['DISPONIVEL', 'CARREGANDO', 'EM_ROTA', 'DESCARREGANDO', 'RETORNANDO'].includes(status)) {
            ignoradas.push({ frota, motivo: `status_${status}` });
            continue;
          }
          // Snapshot do disparo: se titular/status/etapa/viagem
          // mudaram desde a varredura, quem está na frota pode ser
          // outro motorista — não passa.
          const snapshot = snapshots.get(frota);
          if (snapshots.size && !snapshot) {
            ignoradas.push({ frota, motivo: 'fora_do_snapshot' });
            continue;
          }
          if (snapshot) {
            const mesmoSnapshot = String(snapshot.motorista_atual || '') === String(row.motorista_atual || '')
              && String(snapshot.matricula_atual || '') === String(row.matricula_atual || '')
              && normalizeShiftForSql(snapshot.turno_atual) === turnoAtual
              && String(snapshot.status || '').trim().toUpperCase() === status
              && String(snapshot.etapa_inicio || '') === String(row.etapa_inicio || '')
              && String(snapshot.viagem_atual_id || '') === String(row.viagem_atual_id || '')
              && String(snapshot.data_operacional || '') === janela.dataOperacional;
            if (!mesmoSnapshot) {
              ignoradas.push({ frota, motivo: 'snapshot_divergente' });
              continue;
            }
          }
          const etapaInicio = row.etapa_inicio ? new Date(row.etapa_inicio) : null;
          const etapaValida = etapaInicio && !Number.isNaN(etapaInicio.getTime());
          if (etapaValida && janela.proximoInicio && etapaInicio >= janela.proximoInicio) {
            ignoradas.push({ frota, motivo: 'etapa_apos_proximo_turno' });
            continue;
          }
          // DISPONIVEL com etapa começada depois do fim pode ser o
          // motorista seguinte que já assumiu (assumir grava
          // etapa_inicio=agora). Sem snapshot provando o titular
          // esquecido, não expulsa: liderança resolve.
          if (!snapshot && status === 'DISPONIVEL' && etapaValida && etapaInicio > janela.fim) {
            ignoradas.push({ frota, motivo: 'disponivel_apos_fim_sem_snapshot' });
            continue;
          }
          const fimIso = janela.fim.toISOString();
          // Varredura atrasada: ciclo fecha no último marco real se
          // ele passou do fim (nunca volta no tempo); o evento de
          // passagem continua carimbado no fim do turno.
          const idViagem = String(row.viagem_atual_id || '').trim();
          const ciclo = idViagem ? await fetchCicloViagem(idViagem) : null;
          const ciclo2 = idViagem && !idViagem.endsWith('-E2')
            ? await fetchCicloViagem(`${idViagem}-E2`) : null;
          const inicioCiclo = ciclo?.inicio_carregamento ? new Date(ciclo.inicio_carregamento) : null;
          if (inicioCiclo && !Number.isNaN(inicioCiclo.getTime()) && inicioCiclo > janela.fim) {
            // Viagem começou depois do fim: não é esquecimento deste
            // turno — liderança confere, sistema não finaliza.
            ignoradas.push({ frota, motivo: 'viagem_apos_fim' });
            continue;
          }
          // Etapa ativa começada depois do fim só é esquecimento
          // se o ciclo nasceu até o fim (ele avançou a etapa e
          // esqueceu a passagem). Sem ciclo válido dessa janela,
          // pode ser trabalho novo de outro titular.
          if (!snapshot && status !== 'DISPONIVEL' && etapaValida && etapaInicio > janela.fim
            && !(inicioCiclo && !Number.isNaN(inicioCiclo.getTime()) && inicioCiclo <= janela.fim)) {
            ignoradas.push({ frota, motivo: 'etapa_apos_fim_sem_ciclo' });
            continue;
          }
          const marcosCiclo = [ciclo?.inicio_carregamento, ciclo?.saida_rota, ciclo?.chegada_descarga]
            .map((x) => new Date(x || '').getTime()).filter((x) => !Number.isNaN(x));
          const fimCicloIso = new Date(Math.max(janela.fim.getTime(), ...marcosCiclo, 0)).toISOString();
          const titular = String(row.motorista_atual || ciclo?.motorista || '').trim().toUpperCase();
          const matriculaTitular = String(row.matricula_atual || ciclo?.matricula || '').trim();
          const auditoria = `[PASSAGEM AUTOMÁTICA ${janela.dataOperacional} ${turnoAtual}] `
            + `fim do turno às ${window.Util.formatarDataHora(janela.fim, { hour: '2-digit', minute: '2-digit' })}; `
            + `disparada via ${role}`;
          let carregada = false;
          let aguardavaSaida = false;
          let localPassagem = String(row.local_atual || 'Tenda 10').trim();
          let destinoPassagem = '';
          let viagemPassagem = '';
          let proxima = proximaEntregaPassagem(row);

          const patchCicloCondicional = async (cicloAlvo, body) => {
            if (!cicloAlvo?.id_viagem) return;
            const updated = await restRequest(
              `ciclos_viagens?id_viagem=eq.${encodeURIComponent(cicloAlvo.id_viagem)}&status=eq.EM_CURSO`,
              { method: 'PATCH', headers: { Prefer: 'return=representation' }, body }
            );
            if (Array.isArray(updated) && updated.length) return;
            const relido = await fetchCicloViagem(cicloAlvo.id_viagem);
            if (!relido || String(relido.status || '').toUpperCase() !== 'CONCLUIDA') {
              throw apiError(`Não foi possível finalizar a viagem ${cicloAlvo.id_viagem}.`, 'NETWORK_ERROR');
            }
          };

          if (status === 'CARREGANDO' && String(row.destino || ciclo?.destino || '').trim().toUpperCase() === 'APOIO') {
            // Apoio encerrado pelo sistema no fim do turno: conta
            // a viagem, mas NAO inventa ocorrencia nem lead time
            // (min_total nulo = fora de SLA/media; auditoria fica
            // no evento de passagem + observacao da frota, sem nome).
            await patchCicloCondicional(ciclo, {
              saida_rota: ciclo?.saida_rota || fimCicloIso,
              chegada_descarga: ciclo?.chegada_descarga || fimCicloIso,
              fim_entrega: fimCicloIso,
              min_total: null,
              status: 'CONCLUIDA',
              atualizado_em: fimIso
            });
          } else if (status === 'CARREGANDO') {
            // Ainda não saiu: não inventa entrega. Passa CARREGADA no
            // local de carregamento e o próximo segue a mesma viagem
            // (conta para o motorista do ciclo/lançamento original).
            carregada = true;
            aguardavaSaida = true;
            viagemPassagem = idViagem;
            localPassagem = String(row.local_atual || ciclo?.origem || 'Tenda 10').trim();
            if (ciclo && String(ciclo.status || '').toUpperCase() === 'EM_CURSO') {
              await restRequest(`ciclos_viagens?id_viagem=eq.${encodeURIComponent(idViagem)}&status=eq.EM_CURSO`, {
                method: 'PATCH',
                headers: { Prefer: 'return=minimal' },
                body: {
                  houve_ocorrencia: 'Sim',
                  ocorrencia: appendAuditoriaCiclo(ciclo, `${auditoria}; carga passada aguardando saída`),
                  atualizado_em: fimIso
                }
              });
            }
          } else if (status === 'EM_ROTA' || status === 'DESCARREGANDO') {
            const destino = String(row.destino || ciclo?.destino || row.local_atual || '').trim();
            if (ciclo && String(ciclo.status || '').toUpperCase() === 'EM_CURSO') {
              // Finaliza no fim do turno: conta para quem fez e deixou
              // no ponto de descarregamento. Frota fica CARREGADA lá.
              await patchCicloCondicional(ciclo, {
                destino,
                saida_rota: ciclo.saida_rota || fimCicloIso,
                chegada_descarga: ciclo.chegada_descarga || fimCicloIso,
                fim_entrega: fimCicloIso,
                min_carregamento: Number(ciclo.min_carregamento) || diffMinutes(ciclo.inicio_carregamento, ciclo.saida_rota || fimCicloIso),
                min_transito: Number(ciclo.min_transito) || diffMinutes(ciclo.saida_rota, ciclo.chegada_descarga || fimCicloIso),
                min_descarga: diffMinutes(ciclo.chegada_descarga || fimCicloIso, fimCicloIso),
                min_total: diffMinutes(ciclo.inicio_carregamento, fimCicloIso),
                retorno_para: '',
                status: 'CONCLUIDA',
                houve_ocorrencia: 'Sim',
                ocorrencia: appendAuditoriaCiclo(ciclo, auditoria),
                atualizado_em: fimIso
              });
            } else if (ciclo && String(ciclo.status || '').toUpperCase() === 'CONCLUIDA') {
              // Carga herdada já contada para o motorista original:
              // só repassa carregada, sem finalizar/contar de novo.
              await restRequest(`ciclos_viagens?id_viagem=eq.${encodeURIComponent(idViagem)}`, {
                method: 'PATCH',
                headers: { Prefer: 'return=minimal' },
                body: {
                  houve_ocorrencia: 'Sim',
                  ocorrencia: appendAuditoriaCiclo(ciclo, `${auditoria}; carga herdada repassada`),
                  atualizado_em: fimIso
                }
              }).catch(() => {});
            }
            carregada = true;
            viagemPassagem = idViagem;
            localPassagem = destino || localPassagem;
            destinoPassagem = destino || localPassagem;
            if (ciclo2 && String(ciclo2.status || '').toUpperCase() === 'AGUARDANDO_ENTREGA2') {
              proxima = { idViagem: ciclo2.id_viagem, destino: String(ciclo2.destino || '').trim() };
            }
          } else if (status === 'RETORNANDO') {
            if (ciclo && !ciclo.fim_retorno) {
              await restRequest(`ciclos_viagens?id_viagem=eq.${encodeURIComponent(idViagem)}`, {
                method: 'PATCH',
                headers: { Prefer: 'return=minimal' },
                body: {
                  fim_retorno: fimCicloIso,
                  min_retorno: diffMinutes(ciclo.fim_entrega, fimCicloIso),
                  houve_ocorrencia: 'Sim',
                  ocorrencia: appendAuditoriaCiclo(ciclo, auditoria),
                  atualizado_em: fimIso
                }
              }).catch(() => {});
            }
            localPassagem = String(row.destino || row.local_atual || 'Tenda 10').trim();
          } else if (status !== 'DISPONIVEL') {
            ignoradas.push({ frota, motivo: `status_${status}` });
            continue;
          }

          const ponto = carregada
            ? `${MARCA_PASSAGEM_AUTO_CARREGADA} Passagem automática · CARREGADA`
              + (aguardavaSaida ? ' · aguardando saída' : ` · descarregar em ${localPassagem}`)
              + (proxima?.idViagem
                ? `;proxima=${encodeURIComponent(proxima.idViagem)};destino2=${encodeURIComponent(proxima.destino || '')}`
                : '')
            : 'Passagem automática · Vazia';
          const filtros = [
            `frota=eq.${encodeURIComponent(frota)}`,
            `status=eq.${encodeURIComponent(status)}`,
            `turno_atual=eq.${encodeURIComponent(row.turno_atual || turnoAtual)}`
          ];
          if (row.motorista_atual) filtros.push(`motorista_atual=eq.${encodeURIComponent(row.motorista_atual)}`);
          if (row.matricula_atual) filtros.push(`matricula_atual=eq.${encodeURIComponent(row.matricula_atual)}`);
          if (row.etapa_inicio) filtros.push(`etapa_inicio=eq.${encodeURIComponent(row.etapa_inicio)}`);
          if (idViagem) filtros.push(`viagem_atual_id=eq.${encodeURIComponent(idViagem)}`);
          const updated = await restRequest(`frotas_patio?${filtros.join('&')}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: {
              local_atual: localPassagem,
              ponto_referencia: ponto,
              status: 'AGUARDANDO_TURNO',
              motorista_atual: '',
              matricula_atual: '',
              turno_atual: '',
              ultimo_motorista: titular,
              ultimo_turno: turnoAtual,
              destino: destinoPassagem,
              viagem_atual_id: viagemPassagem,
              etapa_inicio: fimIso,
              observacao: auditoria + (carregada
                ? `; frota CARREGADA em ${localPassagem} para o próximo descarregar/retornar sem viagem nova`
                : '; frota liberada vazia'),
              atualizado_em: new Date().toISOString()
            }
          });
          if (!Array.isArray(updated) || !updated.length) {
            const latest = await fetchFrotaAtual(frota);
            if (String(latest?.status || '').toUpperCase() === 'AGUARDANDO_TURNO') {
              ignoradas.push({ frota, motivo: 'ja_passada_concorrente' });
              continue;
            }
            throw apiError(`Passagem automática da ${frota} conflitou com outra atualização. Tente de novo.`, 'NETWORK_ERROR');
          }
          await registrarEventoPassagemAuto({
            frota, motoristaEvento: titular, matriculaEvento: matriculaTitular, turnoEvento: turnoAtual, janela
          });
          processadas.push({ frota, motorista: titular, turno: turnoAtual, carregada, local: localPassagem });
        }
        return {
          ok: true,
          processadas,
          ignoradas,
          mensagem: processadas.length
            ? `Passagem automática registrada: ${processadas.map((x) => x.frota).join(', ')}.`
            : 'Nenhuma passagem automática vencida.'
        };
      }

      if (payload.action === 'concluir_descarga_herdada') {
        assertPermission(session, () => isMotorista, 'Apenas o motorista que assumiu a carga pode concluir a descarga herdada.');
        const frota = assertTextoObrigatorio(payload.frota, 'A frota').toUpperCase();
        const etapa = String(payload.etapa || 'DESCARGA').trim().toUpperCase();
        if (!['DESCARGA', 'RETORNO'].includes(etapa)) {
          throw apiError('Etapa da descarga herdada inválida.', 'INVALID_INPUT');
        }
        const turno = assertTurnoDaSessao(session, payload.turno);
        const { motorista, matricula } = frotaIdentidade();
        const current = await fetchFrotaAtual(frota);
        if (!current) throw apiError('Frota não encontrada no pátio.', 'NOT_FOUND');
        if (!await souTitularFrota(current, motorista, matricula, turno)) {
          throw apiError(`Frota bloqueada! Em condução por ${current.motorista_atual || 'outro motorista'}.`, 'FORBIDDEN');
        }
        const statusAtual = String(current.status || '').toUpperCase();
        const idViagem = String(payload.id_viagem || current.viagem_atual_id || '').trim();
        const nowIso = assertTimestampEtapa(
          payload.timestamp || new Date().toISOString(), null, 'Horário da descarga herdada'
        );
        if (etapa === 'DESCARGA') {
          if (statusAtual === 'RETORNANDO' && String(current.viagem_atual_id || '') === idViagem) {
            return { ok: true, jaAplicada: true, mensagem: 'Descarga herdada já concluída; frota retornando.' };
          }
          if (statusAtual !== 'DESCARREGANDO' || !ehCargaHerdada(current)
            || String(current.viagem_atual_id || '') !== idViagem) {
            throw apiError('Esta frota não está com descarga herdada para concluir.', 'INVALID_INPUT');
          }
          const ciclo = await fetchCicloViagem(idViagem);
          if (ciclo) {
            await restRequest(`ciclos_viagens?id_viagem=eq.${encodeURIComponent(idViagem)}`, {
              method: 'PATCH',
              headers: { Prefer: 'return=minimal' },
              body: {
                houve_ocorrencia: 'Sim',
                ocorrencia: appendAuditoriaCiclo(ciclo,
                  `[DESCARGA HERDADA] descarregada por ${motorista} (${turno}) sem viagem nova`),
                atualizado_em: nowIso
              }
            }).catch(() => {});
          }
          const proxima = proximaEntregaPassagem(current);
          if (proxima?.idViagem) {
            const ciclo2 = await fetchCicloViagem(proxima.idViagem);
            if (ciclo2 && String(ciclo2.status || '').toUpperCase() === 'AGUARDANDO_ENTREGA2') {
              await restRequest(
                `ciclos_viagens?id_viagem=eq.${encodeURIComponent(proxima.idViagem)}&status=eq.AGUARDANDO_ENTREGA2`,
                {
                  method: 'PATCH',
                  headers: { Prefer: 'return=representation' },
                  body: {
                    inicio_carregamento: nowIso,
                    saida_rota: nowIso,
                    min_carregamento: 0,
                    // E2 herdada continua do turno/data do ciclo 1
                    // (conta p/ original e casa na conferencia dele),
                    // nao do turno de quem seguiu a descarga.
                    turno: ciclo?.turno || ciclo2.turno,
                    data_ref: ciclo?.data_ref || ciclo2.data_ref,
                    status: 'EM_CURSO',
                    houve_ocorrencia: 'Sim',
                    ocorrencia: appendAuditoriaCiclo(ciclo2,
                      `[ENTREGA 2 HERDADA] seguida por ${motorista} (${turno}); conta para o motorista original`),
                    atualizado_em: nowIso
                  }
                }
              );
            }
            await patchFrota(frota, current, {
              local_atual: current.local_atual,
              status: 'EM_ROTA',
              motorista_atual: motorista,
              matricula_atual: matricula,
              turno_atual: turno,
              destino: proxima.destino,
              viagem_atual_id: proxima.idViagem,
              etapa_inicio: nowIso,
              observacao: `${MARCA_CARGA_HERDADA} Entrega 2 herdada: seguir para ${proxima.destino}, sem viagem nova.`,
              atualizado_em: nowIso
            });
            return { ok: true, proxima_entrega: true, mensagem: `Entrega 1 descarregada. Siga para a entrega 2 em ${proxima.destino}.` };
          }
          const retornoPara = String(payload.retorno_para || 'Tenda 10').trim() || 'Tenda 10';
          await patchFrota(frota, current, {
            local_atual: current.local_atual,
            status: 'RETORNANDO',
            motorista_atual: motorista,
            matricula_atual: matricula,
            turno_atual: turno,
            destino: retornoPara,
            viagem_atual_id: idViagem,
            etapa_inicio: nowIso,
            observacao: `${MARCA_CARGA_HERDADA} Descarga herdada concluída; retornar sem viagem nova.`,
            atualizado_em: nowIso
          });
          return { ok: true, mensagem: `Descarga herdada concluída. Retorne para ${retornoPara}.` };
        }
        // RETORNO
        if (statusAtual === 'DISPONIVEL' && !current.viagem_atual_id) {
          return { ok: true, jaAplicada: true, mensagem: 'Retorno da carga herdada já concluído.' };
        }
        if (statusAtual !== 'RETORNANDO' || !ehCargaHerdada(current)
          || String(current.viagem_atual_id || '') !== idViagem) {
          throw apiError('Esta frota não está retornando de descarga herdada.', 'INVALID_INPUT');
        }
        const chegada = String(payload.local_atual || current.destino || 'Tenda 10').trim();
        await patchFrota(frota, current, {
          local_atual: chegada,
          status: 'DISPONIVEL',
          motorista_atual: motorista,
          matricula_atual: matricula,
          turno_atual: turno,
          destino: '',
          viagem_atual_id: '',
          etapa_inicio: nowIso,
          observacao: '',
          atualizado_em: nowIso
        });
        return { ok: true, mensagem: `Retorno concluído em ${chegada}. Frota disponível.` };
      }

      if (payload.action === 'manutencao_frota') {
        const frota = assertTextoObrigatorio(payload.frota, 'A frota').toUpperCase();
        const emManutencao = payload.ativo !== false;
        const current = await fetchFrotaAtual(frota);
        if (!current) throw apiError('Frota não encontrada no pátio.', 'NOT_FOUND');
        const statusAtual = String(current.status || '').toUpperCase();
        const { motorista, matricula } = frotaIdentidade();
        const souTitular = await souTitularFrota(current, motorista, matricula, current.turno_atual || session.Turno_Vinculado);

        if (emManutencao) {
          assertPermission(
            session,
            () => isGestao || (isMotorista && souTitular),
            'Apenas o motorista da frota ou a liderança pode sinalizar manutenção.'
          );
          if (isGestao && !souTitular) assertGestaoDoTurno(current.turno_atual || payload.turno || session.Turno_Vinculado);
          if (['CARREGANDO', 'EM_ROTA', 'DESCARREGANDO', 'RETORNANDO'].includes(statusAtual)) {
            throw apiError('Finalize a viagem em andamento antes de sinalizar manutenção.', 'FORBIDDEN');
          }
          if (ehCargaPassagem(current) || ehCargaHerdada(current)) {
            throw apiError('Frota carregada aguardando descarga: conclua a descarga/passagem antes de sinalizar manutenção, para não perder a carga herdada.', 'FORBIDDEN');
          }
          if (isFrotaOccupiedByOther(current, motorista, matricula, session.Turno_Vinculado) && !isGestao) {
            throw apiError(`A frota ${frota} está em condução por ${current.motorista_atual}.`, 'FORBIDDEN');
          }
        } else {
          assertPermission(
            session,
            () => isGestao || isMotorista,
            'Apenas a liderança ou um motorista pode liberar a frota da manutenção.'
          );
          if (isGestao) assertGestaoDoTurno(current.ultimo_turno || payload.turno || session.Turno_Vinculado);
          if (statusAtual !== 'MANUTENCAO') {
            if (statusAtual === 'AGUARDANDO_TURNO') {
              return { ok: true, jaLiberada: true, mensagem: `${frota} já estava liberada no pátio.` };
            }
            throw apiError(`A frota ${frota} não está em manutenção (status ${statusAtual}).`, 'INVALID_INPUT');
          }
        }

        const nowIso = new Date().toISOString();
        await patchFrota(frota, current, {
          local_atual: String(payload.local_atual || current.local_atual || 'Oficina / Pátio').trim(),
          ponto_referencia: String(payload.ponto_referencia || '').trim(),
          status: emManutencao ? 'MANUTENCAO' : 'AGUARDANDO_TURNO',
          motorista_atual: '',
          matricula_atual: '',
          turno_atual: '',
          ultimo_motorista: String(current.motorista_atual || current.ultimo_motorista || motorista).trim().toUpperCase(),
          ultimo_turno: normalizeShiftForSql(current.turno_atual || current.ultimo_turno || session.Turno_Vinculado || session.Turno),
          destino: '',
          viagem_atual_id: '',
          etapa_inicio: nowIso,
          observacao: emManutencao ? String(payload.observacao || 'Problemas técnicos com a frota.').trim() : '',
          atualizado_em: nowIso
        });
        return {
          ok: true,
          mensagem: emManutencao
            ? `${frota} sinalizada em MANUTENÇÃO.`
            : `${frota} liberada da manutenção para o pátio.`
        };
      }

      if (payload.action === 'iniciar_carregamento_frota') {
        assertPermission(session, () => isMotorista, 'Apenas motorista pode iniciar o carregamento.');
        const frota = assertTextoObrigatorio(payload.frota, 'A frota').toUpperCase();
        const origem = String(payload.origem || 'Tenda 10').trim();
        const idViagem = assertTextoObrigatorio(payload.id_viagem, 'O ID da viagem');
        const turno = assertTurnoDaSessao(session, payload.turno);
        await assertShiftOpenForOperator(session, turno, true);
        const { motorista, matricula } = frotaIdentidade();
        const nowIso = assertTimestampEtapa(
          payload.inicio_carregamento || new Date().toISOString(), null, 'Horário de início do carregamento'
        );
        const dataRef = assertDataIsoValida(
          String(payload.data_ref || nowIso.slice(0, 10)).trim(), 'Data da viagem');

        const current = await fetchFrotaAtual(frota);
        if (!current) throw apiError('Frota não encontrada no pátio. Assuma a frota antes de carregar.', 'NOT_FOUND');
        if (!await souTitularFrota(current, motorista, matricula, turno)) {
          throw apiError(
            `Frota bloqueada! Em condução por ${current.motorista_atual || 'outro motorista'}.`,
            'FORBIDDEN'
          );
        }
        const statusAtual = String(current.status || '').toUpperCase();
        const cicloRows = await restRequest(
          `ciclos_viagens?select=*&id_viagem=eq.${encodeURIComponent(idViagem)}&limit=1`
        );
        const cicloExistente = Array.isArray(cicloRows) && cicloRows.length ? cicloRows[0] : null;
        if (cicloExistente) {
          const mesmoCiclo = String(cicloExistente.frota || '').toUpperCase() === frota
            && canonMatricula(cicloExistente.matricula) === canonMatricula(matricula)
            && String(cicloExistente.status || '').toUpperCase() === 'EM_CURSO';
          if (!mesmoCiclo) {
            throw apiError('ID de viagem já utilizado em outro ciclo. Inicie uma nova viagem.', 'INVALID_INPUT');
          }
          // Reconciliação ciclo×frota (pacote 5): a 1ª tentativa pode
          // ter gravado o ciclo e falhado no patch da frota (rede no
          // meio). Retry NÃO devolve ok com a frota ainda DISPONIVEL
          // (o avanço travaria): completa o patch. Se a frota já está
          // CARREGANDO nesta viagem, é replay idempotente. Frota em
          // outra viagem/status não é roubada — erro visível.
          const viagemNaFrota = String(current.viagem_atual_id || '');
          if (statusAtual === 'CARREGANDO' && viagemNaFrota === idViagem) {
            return { ok: true, id_viagem: idViagem, jaIniciada: true };
          }
          if (statusAtual !== 'DISPONIVEL' || (viagemNaFrota && viagemNaFrota !== idViagem)) {
            throw apiError(
              `A frota ${frota} não está disponível para retomar esta viagem (status ${statusAtual}). Avise a liderança.`,
              'FORBIDDEN'
            );
          }
          const inicioCiclo = cicloExistente.inicio_carregamento || nowIso;
          await patchFrota(frota, current, {
            local_atual: cicloExistente.origem || origem,
            ponto_referencia: '',
            status: 'CARREGANDO',
            motorista_atual: motorista,
            matricula_atual: matricula,
            turno_atual: turno,
            destino: String(cicloExistente.destino || '').trim().toUpperCase() === 'APOIO' ? 'APOIO' : '',
            viagem_atual_id: idViagem,
            etapa_inicio: inicioCiclo,
            atualizado_em: new Date().toISOString()
          });
          return { ok: true, id_viagem: idViagem, jaIniciada: true, reconciliada: true };
        }
        // Frota CARREGANDO órfã (caso Frota 12/Andre 15/12): carga
        // herdada de passagem automática cujo ciclo foi apagado na
        // limpeza — status CARREGANDO com viagem antiga sem ciclo
        // travava o motorista: sem botão de iniciar e o sair
        // morria em "viagem não encontrada". Titular iniciando
        // carregamento novo substitui a viagem órfã; ciclo ativo
        // existente continua bloqueando (viagem real em curso).
        let orfaSemCiclo = false;
        if (statusAtual === 'CARREGANDO' && String(current.viagem_atual_id || '')
          && String(current.viagem_atual_id) !== idViagem) {
          const cicloOrfao = await fetchCicloViagem(String(current.viagem_atual_id));
          orfaSemCiclo = !cicloOrfao;
        }
        if (statusAtual !== 'DISPONIVEL' && !orfaSemCiclo) {
          throw apiError(
            `A frota ${frota} não está disponível para carregar (status ${statusAtual}).`,
            'FORBIDDEN'
          );
        }

        await restRequest('ciclos_viagens', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: {
            id_viagem: idViagem,
            data_ref: dataRef,
            turno,
            matricula,
            motorista,
            frota,
            origem,
            destino: payload.apoio ? 'APOIO' : '',
            inicio_carregamento: nowIso,
            // Apoio em 2 toques: iniciar ja e a saida; lead =
            // inicio -> concluir, sem etapa de carregamento.
            saida_rota: payload.apoio ? nowIso : null,
            status: 'EM_CURSO',
            atualizado_em: nowIso
          }
        });
        await patchFrota(frota, current, {
          local_atual: origem,
          ponto_referencia: '',
          status: payload.apoio ? 'EM_ROTA' : 'CARREGANDO',
          motorista_atual: motorista,
          matricula_atual: matricula,
          turno_atual: turno,
          destino: payload.apoio ? 'APOIO' : '',
          viagem_atual_id: idViagem,
          etapa_inicio: nowIso,
          atualizado_em: nowIso
        });
        return { ok: true, id_viagem: idViagem };
      }

      if (payload.action === 'sair_entrega_frota') {
        // Motorista 3 toques (Eric 16/12): SAIR direto do
        // DISPONIVEL cria o ciclo ja em rota sem exigir INICIAR
        // CARREGAMENTO. Se o operador ja lancou a viagem
        // (CARREGANDO inferido), carregamento_desde fecha o
        // carregamento lancamento->SAIR; sem lancamento, inicio =
        // saida e carregamento fica nao medido. SAIR tambem vale
        // direto do RETORNANDO (proxima entrega sem voltar a base):
        // o retorno anterior fica sem fim_retorno = nao medido,
        // nunca trava. Dupla cria E2 aguardando no mesmo toque.
        // Replay com mesmo id reconcilia frota/E2, nunca duplica.
        assertPermission(session, () => isMotorista, 'Apenas motorista pode sair para entrega.');
        const frota = assertTextoObrigatorio(payload.frota, 'A frota').toUpperCase();
        const origem = String(payload.origem || 'Tenda 10').trim();
        const destino = assertTextoObrigatorio(payload.destino, 'O destino');
        if (destino.trim().toUpperCase() === 'APOIO') {
          throw apiError('Destino inválido para entrega; use o Modo Apoio.', 'INVALID_INPUT');
        }
        let destino2 = '';
        if (payload.duas_entregas || payload.destino2) {
          destino2 = assertTextoObrigatorio(payload.destino2, 'O destino da entrega 2');
          if (destino2.trim().toLowerCase() === destino.trim().toLowerCase()
            || destino2.trim().toUpperCase() === 'APOIO') {
            throw apiError('Entrega 1 e entrega 2 precisam de destinos diferentes.', 'INVALID_INPUT');
          }
        }
        const idViagem = assertTextoObrigatorio(payload.id_viagem, 'O ID da viagem');
        const turno = assertTurnoDaSessao(session, payload.turno);
        await assertShiftOpenForOperator(session, turno, true);
        const { motorista, matricula } = frotaIdentidade();
        const nowIso = assertTimestampEtapa(
          payload.timestamp || new Date().toISOString(), null, 'Horário de saída');
        const dataRef = assertDataIsoValida(
          String(payload.data_ref || nowIso.slice(0, 10)).trim(), 'Data da viagem');
        const current = await fetchFrotaAtual(frota);
        if (!current) throw apiError('Frota não encontrada no pátio. Assuma a frota antes de sair.', 'NOT_FOUND');
        if (!await souTitularFrota(current, motorista, matricula, turno)) {
          throw apiError(
            `Frota bloqueada! Em condução por ${current.motorista_atual || 'outro motorista'}.`,
            'FORBIDDEN');
        }
        const statusAtual = String(current.status || '').toUpperCase();
        const viagemAtual = String(current.viagem_atual_id || '');
        // Carregamento inferido: horario do lancamento do operador,
        // validado em janela sã (nunca futuro, no maximo 12h antes
        // da saida). Fora disso ignora e fica nao medido.
        let carregamentoDesdeIso = '';
        if (payload.carregamento_desde) {
          const desdeMs = new Date(payload.carregamento_desde).getTime();
          const saidaMs = new Date(nowIso).getTime();
          if (Number.isFinite(desdeMs) && desdeMs <= saidaMs
              && saidaMs - desdeMs <= 12 * 3600000) {
            carregamentoDesdeIso = new Date(desdeMs).toISOString();
          }
        }
        // Saida direta do retorno: exige ciclo anterior concluido
        // desta frota/motorista, sem fim_retorno (retorno aberto).
        const saindoDoRetorno = statusAtual === 'RETORNANDO' && Boolean(viagemAtual)
          && viagemAtual !== idViagem;
        if (saindoDoRetorno) {
          const cicloAnterior = await fetchCicloViagem(viagemAtual);
          const anteriorOk = cicloAnterior
            && String(cicloAnterior.frota || '').toUpperCase() === frota
            && canonMatricula(cicloAnterior.matricula) === canonMatricula(matricula)
            && String(cicloAnterior.status || '').toUpperCase() === 'CONCLUIDA'
            && Boolean(cicloAnterior.fim_entrega) && !cicloAnterior.fim_retorno;
          if (!anteriorOk) {
            throw apiError(
              `A frota ${frota} está retornando em outra viagem. Avise a liderança.`,
              'FORBIDDEN');
          }
        }
        let ciclo = await fetchCicloViagem(idViagem);
        if (ciclo) {
          const mesmo = String(ciclo.frota || '').toUpperCase() === frota
            && canonMatricula(ciclo.matricula) === canonMatricula(matricula)
            && String(ciclo.status || '').toUpperCase() === 'EM_CURSO';
          if (!mesmo) throw apiError('ID de viagem já utilizado em outro ciclo. Inicie uma nova viagem.', 'INVALID_INPUT');
          if (statusAtual === 'EM_ROTA' && viagemAtual === idViagem && !destino2) {
            return { ok: true, id_viagem: idViagem, jaIniciada: true };
          }
          if (!((statusAtual === 'DISPONIVEL' && !viagemAtual)
            || saindoDoRetorno
            || (statusAtual === 'EM_ROTA' && viagemAtual === idViagem))) {
            throw apiError(
              `A frota ${frota} não está disponível para retomar esta saída (status ${statusAtual}). Avise a liderança.`,
              'FORBIDDEN');
          }
        } else {
          if (!((statusAtual === 'DISPONIVEL' && !viagemAtual) || saindoDoRetorno)) {
            throw apiError(
              `A frota ${frota} não está disponível para sair (status ${statusAtual}). Finalize a etapa atual antes.`,
              'FORBIDDEN');
          }
          await restRequest('ciclos_viagens?on_conflict=id_viagem', {
            method: 'POST',
            headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
            body: {
              id_viagem: idViagem, data_ref: dataRef, turno, matricula, motorista,
              frota, origem, destino,
              inicio_carregamento: carregamentoDesdeIso || nowIso, saida_rota: nowIso,
              min_carregamento: carregamentoDesdeIso
                ? diffMinutes(carregamentoDesdeIso, nowIso) : null,
              status: 'EM_CURSO', atualizado_em: nowIso
            }
          });
          ciclo = await fetchCicloViagem(idViagem);
          if (!ciclo) throw apiError('Não foi possível registrar a saída. Tente de novo.', 'NETWORK_ERROR');
        }
        if (destino2) {
          const idViagem2 = `${idViagem}-E2`;
          const ciclo2 = await fetchCicloViagem(idViagem2);
          if (ciclo2) {
            const compativel = String(ciclo2.frota || '').toUpperCase() === frota
              && String(ciclo2.destino || '').trim().toLowerCase() === destino2.trim().toLowerCase()
              && ['AGUARDANDO_ENTREGA2', 'EM_CURSO', 'CONCLUIDA']
                .includes(String(ciclo2.status || '').toUpperCase());
            if (!compativel) throw apiError('Já existe uma entrega 2 diferente para esta viagem. Avise a liderança.', 'INVALID_INPUT');
          } else {
            await restRequest('ciclos_viagens?on_conflict=id_viagem', {
              method: 'POST',
              headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
              body: {
                id_viagem: idViagem2, data_ref: ciclo.data_ref || dataRef,
                turno: ciclo.turno || turno, matricula: ciclo.matricula || matricula,
                motorista: ciclo.motorista || motorista, frota,
                origem: destino, destino: destino2,
                inicio_carregamento: ciclo.saida_rota || nowIso,
                status: 'AGUARDANDO_ENTREGA2', atualizado_em: nowIso
              }
            });
          }
        }
        if (!(statusAtual === 'EM_ROTA' && viagemAtual === idViagem)) {
          await patchFrota(frota, current, {
            local_atual: origem, ponto_referencia: '', status: 'EM_ROTA',
            motorista_atual: motorista, matricula_atual: matricula, turno_atual: turno,
            destino, viagem_atual_id: idViagem,
            etapa_inicio: ciclo.saida_rota || nowIso, atualizado_em: nowIso
          });
        }
        return destino2
          ? { ok: true, id_viagem: idViagem, duas_entregas: true, destino2 }
          : { ok: true, id_viagem: idViagem };
      }

      if (payload.action === 'avancar_etapa_frota') {
        assertPermission(session, () => isMotorista, 'Apenas motorista pode avançar a etapa da frota.');
        const etapa = String(payload.etapa || '').toUpperCase();
        if (!['SAIDA_ROTA', 'CHEGADA_DESCARGA', 'FINALIZAR_ENTREGA', 'CONCLUIR_RETORNO', 'FINALIZAR_APOIO'].includes(etapa)) {
          throw apiError(`Etapa de frota inválida: ${etapa || '(vazia)'}`, 'INVALID_INPUT');
        }
        const frota = assertTextoObrigatorio(payload.frota, 'A frota').toUpperCase();
        const idViagem = assertTextoObrigatorio(payload.id_viagem, 'O ID da viagem');
        const turno = assertTurnoDaSessao(session, payload.turno);
        const { motorista, matricula } = frotaIdentidade();

        const cicloRows = await restRequest(
          `ciclos_viagens?select=*&id_viagem=eq.${encodeURIComponent(idViagem)}&limit=1`
        );
        let ciclo = Array.isArray(cicloRows) && cicloRows.length ? cicloRows[0] : null;
        const current = await fetchFrotaAtual(frota);
        if (!current) throw apiError('Frota não encontrada no pátio.', 'NOT_FOUND');
        if (!ciclo) {
          // Reconciliação da frota CARREGANDO órfã (Frota 12/Andre
          // 15/12): passagem automática preservou viagem/carga,
          // mas o ciclo foi apagado na limpeza do banco. O titular
          // tocando SAIR PARA ENTREGA recria o ciclo que falta —
          // início = etapa_inicio gravada (quando assumiu
          // carregada), identidade do titular atual — e a etapa
          // segue, em vez de travar em "viagem não encontrada"
          // com o lançamento do operador pendente sem ciclo.
          const statusOrfa = String(current.status || '').toUpperCase();
          if (etapa !== 'SAIDA_ROTA' || statusOrfa !== 'CARREGANDO'
            || String(current.viagem_atual_id || '') !== idViagem
            || !await souTitularFrota(current, motorista, matricula, turno)) {
            throw apiError('Viagem não encontrada. Inicie o carregamento antes de avançar.', 'NOT_FOUND');
          }
          let inicioOrfao;
          try {
            inicioOrfao = assertTimestampEtapa(
              current.etapa_inicio || payload.timestamp || new Date().toISOString(),
              null, 'Horário de início do carregamento');
          } catch (_) {
            inicioOrfao = new Date().toISOString();
          }
          await restRequest('ciclos_viagens?on_conflict=id_viagem', {
            method: 'POST',
            headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
            body: {
              id_viagem: idViagem,
              data_ref: window.Util.operationalDate(
                current.turno_atual || turno, new Date(inicioOrfao), 9),
              turno: current.turno_atual || turno,
              matricula: String(current.matricula_atual || matricula || '').trim(),
              motorista: String(current.motorista_atual || motorista || '').trim().toUpperCase(),
              frota,
              origem: String(current.local_atual || payload.origem || 'Tenda 10').trim(),
              destino: String(payload.destino || current.destino || '').trim(),
              inicio_carregamento: inicioOrfao,
              status: 'EM_CURSO',
              atualizado_em: new Date().toISOString()
            }
          });
          ciclo = await fetchCicloViagem(idViagem);
          if (!ciclo) {
            throw apiError('Não foi possível recriar o ciclo da viagem. Tente de novo.', 'NETWORK_ERROR');
          }
        }
        if (String(ciclo.frota || '').toUpperCase() !== frota) {
          throw apiError('Esta viagem pertence a outra frota.', 'FORBIDDEN');
        }
        // Matricula do ciclo igual libera direto. Sem ela (ausente
        // ou divergente da sessao de nome curto, caso Angelo Jose
        // 21:52), so o link unico nome curto -> nome completo do
        // ciclo/frota libera, conferido contra o registro de
        // motoristas do turno (patio + recursos + ciclos em
        // curso): homonimo completo diferente bloqueia.
        let registroNomes = [];
        const matriculaBate = Boolean(canonMatricula(ciclo.matricula))
          && canonMatricula(ciclo.matricula) === canonMatricula(matricula);
        if (!matriculaBate) {
          const [patioRows, recursoRows, cicloCursoRows] = await Promise.all([
            restRequest('frotas_patio?select=motorista_atual,turno_atual').catch(() => []),
            restRequest('recursos_turno?select=nome,turno_vinculado&tipo=eq.MOTORISTA&ativo=eq.SIM').catch(() => []),
            restRequest('ciclos_viagens?select=motorista,turno&status=eq.EM_CURSO').catch(() => [])
          ]);
          const mesmoTurno = (t) => !t || ['ALL', 'TODOS', 'GERAL'].includes(turnKey(t)) || turnKey(t) === turnKey(turno);
          registroNomes = [
            ...(Array.isArray(patioRows) ? patioRows : [])
              .filter((r) => mesmoTurno(r.turno_atual)).map((r) => r.motorista_atual),
            ...(Array.isArray(recursoRows) ? recursoRows : [])
              .filter((r) => mesmoTurno(r.turno_vinculado)).map((r) => r.nome),
            ...(Array.isArray(cicloCursoRows) ? cicloCursoRows : [])
              .filter((r) => mesmoTurno(r.turno)).map((r) => r.motorista)
          ];
        }
        const cargaHerdadaAvanco = ehCargaHerdada(current)
          && String(current.viagem_atual_id || '') === idViagem;
        if (!cargaHerdadaAvanco
          && !isSameCycleDriver(ciclo, current, motorista, matricula, registroNomes, turno)) {
          throw apiError('Esta viagem pertence a outro motorista.', 'FORBIDDEN');
        }
        const souTitularAtual = isSameDriverRecord(current, motorista, matricula, turno)
          || nomeCurtoLinkadoUnico(motorista, current.motorista_atual,
            [...registroNomes, ciclo.motorista, current.motorista_atual]);
        if (!souTitularAtual) {
          throw apiError(
            `Frota bloqueada! Em condução por ${current.motorista_atual || 'outro motorista'}.`,
            'FORBIDDEN'
          );
        }
        const statusAtual = String(current.status || '').toUpperCase();
        const viagemAtual = String(current.viagem_atual_id || '');
        const patchCiclo = async (body) => {
          const updated = await restRequest(`ciclos_viagens?id_viagem=eq.${encodeURIComponent(idViagem)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body
          });
          assertLinhasAfetadas(updated, 'Viagem não encontrada.');
        };
        const transicaoInvalida = (esperado) => apiError(
          `Etapa fora de ordem: a frota está em ${statusAtual || 'status desconhecido'} e esta ação exige ${esperado}.`,
          'INVALID_INPUT'
        );

        // 2 entregas mesma saída (Eric 15/12): ciclo 2 nasce
        // AGUARDANDO_ENTREGA2 (id determinístico <id1>-E2, fora de
        // meta/ranking/conferência enquanto aguarda) na SAIDA_ROTA
        // e ativa sozinho no FINALIZAR_ENTREGA da entrega 1, sem
        // retorno/carregamento. Sem migração: status é texto livre.
        const idViagem2 = idViagem.endsWith('-E2') ? '' : `${idViagem}-E2`;
        const fetchCiclo2 = async () => {
          if (!idViagem2) return null;
          const rows = await restRequest(
            `ciclos_viagens?select=*&id_viagem=eq.${encodeURIComponent(idViagem2)}&limit=1`
          );
          return Array.isArray(rows) && rows.length ? rows[0] : null;
        };
        const validarDestino2 = (destino1, destino2) => {
          const d2 = assertTextoObrigatorio(destino2, 'O destino da entrega 2');
          if (d2.trim().toLowerCase() === String(destino1 || '').trim().toLowerCase()) {
            throw apiError('Entrega 1 e entrega 2 precisam de destinos diferentes.', 'INVALID_INPUT');
          }
          if (d2.trim().toUpperCase() === 'APOIO') {
            throw apiError('Destino da entrega 2 inválido.', 'INVALID_INPUT');
          }
          return d2;
        };
        const ensureCiclo2 = async (destino1, destino2, saidaIso) => {
          const existente = await fetchCiclo2();
          if (existente) {
            const compativel = String(existente.frota || '').toUpperCase() === frota
              && String(existente.origem || '').trim().toLowerCase() === String(destino1).trim().toLowerCase()
              && String(existente.destino || '').trim().toLowerCase() === String(destino2).trim().toLowerCase()
              && ['AGUARDANDO_ENTREGA2', 'EM_CURSO', 'CONCLUIDA']
                .includes(String(existente.status || '').toUpperCase());
            if (!compativel) {
              throw apiError('Já existe uma entrega 2 diferente para esta viagem. Avise a liderança.', 'INVALID_INPUT');
            }
            return existente;
          }
          await restRequest('ciclos_viagens?on_conflict=id_viagem', {
            method: 'POST',
            headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
            body: {
              id_viagem: idViagem2,
              // E2 nasce na identidade do ciclo 1: turno novo com
              // data antiga sumia da conferencia do turno original.
              data_ref: ciclo.data_ref,
              turno: ciclo.turno || turno,
              matricula: ciclo.matricula || matricula,
              motorista: ciclo.motorista || motorista,
              frota,
              origem: destino1,
              destino: destino2,
              inicio_carregamento: saidaIso,
              status: 'AGUARDANDO_ENTREGA2',
              atualizado_em: saidaIso
            }
          });
          const criado = await fetchCiclo2();
          if (!criado) throw apiError('Não foi possível preparar a entrega 2. Tente de novo.', 'NETWORK_ERROR');
          return criado;
        };
        const ativarEntrega2 = async (ciclo2, fimEntrega1Iso) => {
          const destino1 = String(ciclo.destino || ciclo2.origem || '').trim();
          const destino2 = String(ciclo2.destino || '').trim();
          if (String(ciclo2.status || '').toUpperCase() === 'AGUARDANDO_ENTREGA2') {
            const updated = await restRequest(
              `ciclos_viagens?id_viagem=eq.${encodeURIComponent(idViagem2)}&status=eq.AGUARDANDO_ENTREGA2`,
              {
                method: 'PATCH',
                headers: { Prefer: 'return=representation' },
                body: {
                  origem: destino1,
                  destino: destino2,
                  turno: ciclo.turno || ciclo2.turno,
                  data_ref: ciclo.data_ref || ciclo2.data_ref,
                  inicio_carregamento: fimEntrega1Iso,
                  saida_rota: fimEntrega1Iso,
                  min_carregamento: 0,
                  status: 'EM_CURSO',
                  atualizado_em: fimEntrega1Iso
                }
              }
            );
            assertLinhasAfetadas(updated, 'Entrega 2 não encontrada para iniciar.');
          }
          await patchFrota(frota, current, {
            local_atual: destino1,
            status: 'EM_ROTA',
            motorista_atual: motorista,
            matricula_atual: matricula,
            turno_atual: turno,
            destino: destino2,
            viagem_atual_id: idViagem2,
            etapa_inicio: fimEntrega1Iso,
            atualizado_em: new Date().toISOString()
          });
          return { id_viagem: idViagem2, destino: destino2 };
        };

        // Reconciliação ciclo×frota (pacote 5): ciclo e frota são
        // duas escritas sem transação. Se o patch do ciclo gravou e
        // o da frota falhou (ou a resposta se perdeu), o retry da
        // fila encontra o ciclo JÁ avançado: em vez de "etapa fora
        // de ordem" definitivo (etapa perdida, motorista travado),
        // completa só o patch da frota com os marcos do ciclo. Se os
        // dois já avançaram, é replay idempotente. Só reconcilia com
        // a frota nesta viagem (ou já liberada nos estados finais) —
        // frota em outra viagem nunca é roubada.
        const reconciliarEtapa = async () => {
          const agora = new Date().toISOString();
          const baseFrota = {
            motorista_atual: motorista,
            matricula_atual: matricula,
            turno_atual: turno,
            atualizado_em: agora
          };
          const nestaViagem = viagemAtual === idViagem;
          if (etapa === 'FINALIZAR_APOIO') {
            if (!ciclo.fim_entrega
              || String(ciclo.destino || '').trim().toUpperCase() !== 'APOIO') return false;
            if (statusAtual === 'DISPONIVEL' && !viagemAtual) return true;
            if (['CARREGANDO', 'EM_ROTA'].includes(statusAtual) && nestaViagem) {
              await patchFrota(frota, current, {
                ...baseFrota,
                local_atual: current.local_atual || ciclo.origem || '',
                status: 'DISPONIVEL', destino: '', viagem_atual_id: '',
                etapa_inicio: ciclo.fim_entrega
              });
              return true;
            }
            return false;
          }
          if (etapa === 'SAIDA_ROTA') {
            if (!ciclo.saida_rota) return false;
            // Retry da saída dupla: entrega 2 pode não ter nascido
            // (falha entre patch do ciclo 1 e criação do ciclo 2).
            if (payload.duas_entregas || payload.destino2) {
              const destino1 = String(ciclo.destino || payload.destino || '').trim();
              await ensureCiclo2(destino1, validarDestino2(destino1, payload.destino2), ciclo.saida_rota);
            }
            // Replay atrasado (frota já em etapa posterior): aplicado.
            if (nestaViagem && ['EM_ROTA', 'DESCARREGANDO', 'RETORNANDO'].includes(statusAtual)) return true;
            if (viagemAtual === idViagem2 && ['EM_ROTA', 'DESCARREGANDO', 'RETORNANDO'].includes(statusAtual)) return true;
            if (statusAtual === 'DISPONIVEL' && !viagemAtual && ciclo.fim_entrega) return true;
            if (statusAtual === 'CARREGANDO' && nestaViagem) {
              await patchFrota(frota, current, {
                ...baseFrota,
                local_atual: ciclo.origem || current.local_atual || '',
                status: 'EM_ROTA',
                destino: ciclo.destino || payload.destino || '',
                viagem_atual_id: idViagem,
                etapa_inicio: ciclo.saida_rota
              });
              return true;
            }
            return false;
          }
          if (etapa === 'CHEGADA_DESCARGA') {
            if (!ciclo.chegada_descarga) return false;
            if (nestaViagem && ['DESCARREGANDO', 'RETORNANDO'].includes(statusAtual)) return true;
            if (statusAtual === 'DISPONIVEL' && !viagemAtual && ciclo.fim_entrega) return true;
            if (statusAtual === 'EM_ROTA' && nestaViagem) {
              await patchFrota(frota, current, {
                ...baseFrota,
                local_atual: ciclo.destino || current.destino || '',
                status: 'DESCARREGANDO',
                destino: ciclo.destino || current.destino || '',
                viagem_atual_id: idViagem,
                etapa_inicio: ciclo.chegada_descarga
              });
              return true;
            }
            return false;
          }
          if (etapa === 'FINALIZAR_ENTREGA') {
            if (!ciclo.fim_entrega) return false;
            // Entrega 1 de 2 já fechada: completa ativação da
            // entrega 2/frota em vez de liberar/retornar a frota.
            const ciclo2 = await fetchCiclo2();
            if (ciclo2) {
              const status2 = String(ciclo2.status || '').toUpperCase();
              if (status2 === 'AGUARDANDO_ENTREGA2') {
                if ((statusAtual === 'DESCARREGANDO' && nestaViagem)
                  || (statusAtual === 'DISPONIVEL' && !viagemAtual)
                  || (statusAtual === 'EM_ROTA' && viagemAtual === idViagem2)) {
                  await ativarEntrega2(ciclo2, ciclo.fim_entrega);
                  return true;
                }
                return false;
              }
              if (viagemAtual === idViagem2
                || (['EM_CURSO', 'CONCLUIDA'].includes(status2)
                  && (statusAtual === 'DISPONIVEL' || statusAtual === 'RETORNANDO'))) return true;
              return false;
            }
            const retornoPara = String(ciclo.retorno_para || payload.retorno_para || '').trim();
            if (statusAtual === 'RETORNANDO' && nestaViagem) return true;
            if (statusAtual === 'DISPONIVEL' && !viagemAtual) {
              // Entrega fechada sem retorno: replay ok. Com retorno
              // já gravado no ciclo e frota liberada: completa o
              // patch do retorno. Retorno só no payload (2º toque
              // "retornar vazio") segue o fluxo normal abaixo.
              if (!String(ciclo.retorno_para || '').trim()) {
                return !String(payload.retorno_para || '').trim();
              }
              await patchFrota(frota, current, {
                ...baseFrota,
                local_atual: ciclo.destino || current.local_atual || '',
                status: 'RETORNANDO',
                destino: retornoPara,
                viagem_atual_id: idViagem,
                etapa_inicio: ciclo.fim_entrega
              });
              return true;
            }
            if (['DESCARREGANDO', 'EM_ROTA'].includes(statusAtual) && nestaViagem) {
              await patchFrota(frota, current, {
                ...baseFrota,
                local_atual: ciclo.destino || current.local_atual || '',
                status: retornoPara ? 'RETORNANDO' : 'DISPONIVEL',
                destino: retornoPara,
                viagem_atual_id: retornoPara ? idViagem : '',
                etapa_inicio: ciclo.fim_entrega
              });
              return true;
            }
            return false;
          }
          // CONCLUIR_RETORNO
          if (!ciclo.fim_retorno) return false;
          if (statusAtual === 'DISPONIVEL' && !viagemAtual) return true;
          if (statusAtual === 'RETORNANDO' && nestaViagem) {
            await patchFrota(frota, current, {
              ...baseFrota,
              local_atual: String(payload.local_atual || ciclo.retorno_para || 'Tenda 10').trim(),
              status: 'DISPONIVEL', destino: '', viagem_atual_id: '',
              etapa_inicio: ciclo.fim_retorno
            });
            return true;
          }
          return false;
        };
        if (await reconciliarEtapa()) {
          return { ok: true, jaAplicada: true };
        }

        if (etapa === 'FINALIZAR_APOIO') {
          // Viagem de apoio: um toque finaliza. Marcos intermediários
          // recebem o mesmo horário; min_total é o lead time real.
          if (!['CARREGANDO', 'EM_ROTA'].includes(statusAtual) || viagemAtual !== idViagem
              || String(ciclo.destino || '').trim().toUpperCase() !== 'APOIO' || ciclo.fim_entrega) {
            throw transicaoInvalida('viagem de apoio em curso, sem finalização registrada');
          }
          const nowIso = assertTimestampEtapa(
            payload.timestamp || new Date().toISOString(), ciclo.inicio_carregamento, 'Horário de fim da viagem de apoio'
          );
          const minTotal = diffMinutes(ciclo.inicio_carregamento, nowIso);
          await patchCiclo({
            // Saida real preservada; chegada nao inventada.
            saida_rota: ciclo.saida_rota || ciclo.inicio_carregamento || nowIso,
            chegada_descarga: ciclo.chegada_descarga || null,
            fim_entrega: nowIso,
            min_total: minTotal,
            status: 'CONCLUIDA',
            atualizado_em: nowIso
          });
          await patchFrota(frota, current, {
            local_atual: current.local_atual || ciclo.origem || '',
            status: 'DISPONIVEL',
            motorista_atual: motorista,
            matricula_atual: matricula,
            turno_atual: turno,
            destino: '',
            viagem_atual_id: '',
            etapa_inicio: nowIso,
            atualizado_em: nowIso
          });
          return { ok: true };
        }

        if (etapa === 'SAIDA_ROTA') {
          if (statusAtual !== 'CARREGANDO' || viagemAtual !== idViagem || ciclo.saida_rota) {
            throw transicaoInvalida('CARREGANDO nesta viagem, sem saída registrada');
          }
          const destino = assertTextoObrigatorio(payload.destino, 'O destino');
          const destino2 = (payload.duas_entregas || payload.destino2)
            ? validarDestino2(destino, payload.destino2) : '';
          if (destino2 && String(ciclo.destino || '').trim().toUpperCase() === 'APOIO') {
            throw apiError('Viagem de apoio não tem entrega 2.', 'INVALID_INPUT');
          }
          const nowIso = assertTimestampEtapa(
            payload.timestamp || new Date().toISOString(), ciclo.inicio_carregamento, 'Horário de saída'
          );
          await patchCiclo({
            destino,
            saida_rota: nowIso,
            min_carregamento: diffMinutes(ciclo.inicio_carregamento, nowIso),
            atualizado_em: nowIso
          });
          if (destino2) await ensureCiclo2(destino, destino2, nowIso);
          await patchFrota(frota, current, {
            local_atual: ciclo.origem || payload.origem || current.local_atual || '',
            status: 'EM_ROTA',
            motorista_atual: motorista,
            matricula_atual: matricula,
            turno_atual: turno,
            destino,
            viagem_atual_id: idViagem,
            etapa_inicio: nowIso,
            atualizado_em: nowIso
          });
          return destino2
            ? { ok: true, duas_entregas: true, destino2 }
            : { ok: true };
        }

        if (etapa === 'CHEGADA_DESCARGA') {
          if (statusAtual !== 'EM_ROTA' || viagemAtual !== idViagem || !ciclo.saida_rota || ciclo.chegada_descarga) {
            throw transicaoInvalida('EM_ROTA nesta viagem, sem chegada registrada');
          }
          const destino = String(payload.destino || ciclo.destino || '').trim();
          const nowIso = assertTimestampEtapa(
            payload.timestamp || new Date().toISOString(), ciclo.saida_rota, 'Horário de chegada'
          );
          await patchCiclo({
            destino,
            chegada_descarga: nowIso,
            min_transito: diffMinutes(ciclo.saida_rota, nowIso),
            atualizado_em: nowIso
          });
          await patchFrota(frota, current, {
            local_atual: destino,
            status: 'DESCARREGANDO',
            motorista_atual: motorista,
            matricula_atual: matricula,
            turno_atual: turno,
            destino,
            viagem_atual_id: idViagem,
            etapa_inicio: nowIso,
            atualizado_em: nowIso
          });
          return { ok: true };
        }

        if (etapa === 'FINALIZAR_ENTREGA') {
          const destino = String(payload.destino || ciclo.destino || payload.local_atual || '').trim();
          const retornoPara = String(payload.retorno_para || '').trim();
          // Fluxo real da UI: finalizar sem retorno (DISPONIVEL) e
          // depois escolher "retornar vazio" repete FINALIZAR_ENTREGA
          // com retorno_para. Esse segundo passo só marca o retorno —
          // não reescreve fim_entrega/min_total (SLA já fechado).
          const retornoAposEntrega = statusAtual === 'DISPONIVEL'
            && String(ciclo.status || '').toUpperCase() === 'CONCLUIDA'
            && Boolean(ciclo.fim_entrega) && !ciclo.fim_retorno && Boolean(retornoPara);
          if (retornoAposEntrega) {
            const nowIso = assertTimestampEtapa(
              payload.timestamp || new Date().toISOString(), ciclo.fim_entrega, 'Horário de início do retorno'
            );
            await patchCiclo({ retorno_para: retornoPara, atualizado_em: nowIso });
            await patchFrota(frota, current, {
              local_atual: destino || current.local_atual || '',
              status: 'RETORNANDO',
              motorista_atual: motorista,
              matricula_atual: matricula,
              turno_atual: turno,
              destino: retornoPara,
              viagem_atual_id: idViagem,
              etapa_inicio: nowIso,
              atualizado_em: nowIso
            });
            return { ok: true };
          }
          // Esquecimento sem travar: CONCLUIR direto de EM_ROTA
          // (sem CHEGUEI) fecha a entrega; transito/descarga
          // ficam nao medidos (null), lead SAIR->CONCLUIR medido.
          if (!['DESCARREGANDO', 'EM_ROTA'].includes(statusAtual)
              || viagemAtual !== idViagem || ciclo.fim_entrega
              || (statusAtual === 'DESCARREGANDO' && !ciclo.chegada_descarga)) {
            throw transicaoInvalida('EM_ROTA ou DESCARREGANDO nesta viagem, sem entrega finalizada');
          }
          const nowIso = assertTimestampEtapa(
            payload.timestamp || new Date().toISOString(),
            ciclo.chegada_descarga || ciclo.saida_rota || ciclo.inicio_carregamento,
            'Horário de fim da entrega'
          );
          const minDescarga = ciclo.chegada_descarga
            ? diffMinutes(ciclo.chegada_descarga, nowIso) : null;
          const minTransito = (ciclo.saida_rota && ciclo.chegada_descarga)
            ? diffMinutes(ciclo.saida_rota, ciclo.chegada_descarga) : null;
          const minTotal = ciclo.saida_rota
            ? diffMinutes(ciclo.saida_rota, nowIso)
            : diffMinutes(ciclo.inicio_carregamento, nowIso);
          const ciclo2 = await fetchCiclo2();
          const temEntrega2 = Boolean(ciclo2
            && String(ciclo2.status || '').toUpperCase() === 'AGUARDANDO_ENTREGA2');
          await patchCiclo({
            fim_entrega: nowIso,
            retorno_para: temEntrega2 ? '' : retornoPara,
            min_transito: minTransito,
            min_descarga: minDescarga,
            min_total: minTotal,
            status: 'CONCLUIDA',
            atualizado_em: nowIso
          });
          if (temEntrega2) {
            const proxima = await ativarEntrega2(ciclo2, nowIso);
            mirrorToSheets({
              action: 'registrar_ciclo_frota',
              id_viagem: idViagem,
              motorista,
              frota,
              turno,
              origem: ciclo.origem || '',
              destino,
              min_total: minTotal,
              ocorrencia: ciclo.ocorrencia || 'Não'
            });
            return { ok: true, proxima_entrega: true, ...proxima };
          }
          await patchFrota(frota, current, {
            local_atual: destino,
            status: retornoPara ? 'RETORNANDO' : 'DISPONIVEL',
            motorista_atual: motorista,
            matricula_atual: matricula,
            turno_atual: turno,
            destino: retornoPara,
            viagem_atual_id: retornoPara ? idViagem : '',
            etapa_inicio: nowIso,
            atualizado_em: nowIso
          });
          mirrorToSheets({
            action: 'registrar_ciclo_frota',
            id_viagem: idViagem,
            motorista,
            frota,
            turno,
            origem: ciclo.origem || '',
            destino,
            min_total: minTotal,
            ocorrencia: ciclo.ocorrencia || 'Não'
          });
          return { ok: true };
        }

        // CONCLUIR_RETORNO
        if (statusAtual !== 'RETORNANDO' || viagemAtual !== idViagem || !ciclo.fim_entrega || ciclo.fim_retorno) {
          throw transicaoInvalida('RETORNANDO nesta viagem, sem retorno concluído');
        }
        const baseChegada = String(payload.local_atual || ciclo.retorno_para || 'Tenda 10').trim();
        const nowIso = assertTimestampEtapa(
          payload.timestamp || new Date().toISOString(), ciclo.fim_entrega, 'Horário de conclusão do retorno'
        );
        await patchCiclo({
          fim_retorno: nowIso,
          min_retorno: diffMinutes(ciclo.fim_entrega, nowIso),
          atualizado_em: nowIso
        });
        await patchFrota(frota, current, {
          local_atual: baseChegada,
          status: 'DISPONIVEL',
          motorista_atual: motorista,
          matricula_atual: matricula,
          turno_atual: turno,
          destino: '',
          viagem_atual_id: '',
          etapa_inicio: nowIso,
          atualizado_em: nowIso
        });
        return { ok: true };
      }

      if (payload.action === 'reportar_ocorrencia_frota') {
        const frota = assertTextoObrigatorio(payload.frota, 'A frota').toUpperCase();
        const idViagem = String(payload.id_viagem || '').trim();
        const ocorrencia = assertTextoObrigatorio(payload.ocorrencia, 'A ocorrência');
        const { motorista, matricula } = frotaIdentidade();
        const current = await fetchFrotaAtual(frota);
        if (!current) throw apiError('Frota não encontrada no pátio.', 'NOT_FOUND');
        if (isGestao) {
          assertGestaoDoTurno(current.turno_atual || current.ultimo_turno || payload.turno || session.Turno_Vinculado);
        } else if (!(isMotorista && await souTitularFrota(current, motorista, matricula, current.turno_atual || session.Turno_Vinculado))) {
          throw apiError('Apenas o motorista da frota ou a liderança pode registrar ocorrência nela.', 'FORBIDDEN');
        }
        const nowIso = new Date().toISOString();
        if (idViagem) {
          const cicloRows = await restRequest(
            `ciclos_viagens?select=id_viagem,frota&id_viagem=eq.${encodeURIComponent(idViagem)}&limit=1`
          );
          const ciclo = Array.isArray(cicloRows) && cicloRows.length ? cicloRows[0] : null;
          if (!ciclo) throw apiError('Viagem não encontrada para registrar a ocorrência.', 'NOT_FOUND');
          if (String(ciclo.frota || '').toUpperCase() !== frota) {
            throw apiError('Esta viagem pertence a outra frota.', 'FORBIDDEN');
          }
          const updated = await restRequest(`ciclos_viagens?id_viagem=eq.${encodeURIComponent(idViagem)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: { houve_ocorrencia: 'Sim', ocorrencia, atualizado_em: nowIso }
          });
          assertLinhasAfetadas(updated, 'Viagem não encontrada para registrar a ocorrência.');
        }
        // Ocorrencia nao apaga marcador de carga herdada/passagem
        // gravado na observacao (senao a descarga herdada some).
        const marcasPreservar = [MARCA_CARGA_HERDADA, MARCA_PASSAGEM_AUTO_CARREGADA]
          .filter((m) => textoFrotaPassagem(current).includes(m) && !ocorrencia.includes(m));
        await patchFrota(frota, current, {
          observacao: [...marcasPreservar, ocorrencia].join(' ').trim(),
          atualizado_em: nowIso
        });
        return { ok: true, mensagem: 'Ocorrência registrada no painel da gestão!' };
      }

      if (payload.action === 'registrar_evento_motorista') {
        // Pacote 3 permissoes: motorista registra SO o proprio evento
        // (identidade da sessao); gestao (Admin/Lideranca/Suporte) so
        // registra a PASSAGEM forcada do titular da frota, no proprio
        // turno. Operador/Estoquista nao forjam INICIO/PASSAGEM.
        assertPermission(
          session,
          () => isMotorista || isGestao,
          'Apenas o motorista ou a gestão pode registrar evento do motorista.'
        );
        const bruto = payload.evento || {};
        const tipo = String(bruto.tipo || '').toUpperCase();
        if (!['INICIO', 'PASSAGEM'].includes(tipo)) {
          throw apiError('Tipo de evento do motorista inválido.', 'INVALID_INPUT');
        }
        const frotaEvento = assertTextoObrigatorio(bruto.frota, 'A frota do evento').toUpperCase();
        const registradoEm = assertTimestampEtapa(
          bruto.registrado_em || new Date().toISOString(), null, 'Horário do evento do motorista'
        );
        let motoristaEvento; let matriculaEvento; let turnoEvento;
        if (isMotorista) {
          motoristaEvento = session.Nome;
          matriculaEvento = session.Matricula;
          turnoEvento = assertTurnoDaSessao(session, bruto.turno);
        } else {
          if (tipo !== 'PASSAGEM') {
            throw apiError('Gestão só registra a passagem forçada do motorista; início é do próprio motorista.', 'FORBIDDEN');
          }
          motoristaEvento = String(bruto.motorista || '').trim();
          matriculaEvento = String(bruto.matricula || '').trim();
          if (!motoristaEvento || !matriculaEvento) {
            throw apiError('Evento de passagem forçada sem identificação do motorista.', 'INVALID_INPUT');
          }
          const current = await fetchFrotaAtual(frotaEvento);
          if (!current) throw apiError('Frota não encontrada no pátio.', 'NOT_FOUND');
          turnoEvento = normalizeShiftForSql(bruto.turno || current.ultimo_turno || current.turno_atual || session.Turno_Vinculado);
          if (!turnoEvento) {
            throw apiError('Evento de passagem sem turno válido (A, B ou C).', 'INVALID_INPUT');
          }
          assertGestaoDoTurno(turnoEvento);
          const titularAtual = isSameDriverRecord(current, motoristaEvento, matriculaEvento, turnoEvento);
          const titularAnterior = Boolean(canonNomeMotorista(current.ultimo_motorista))
            && canonNomeMotorista(current.ultimo_motorista) === canonNomeMotorista(motoristaEvento)
            && turnoCompativel(current.ultimo_turno || current.turno_atual, turnoEvento)
            && (!canonMatricula(current.matricula_atual)
              || canonMatricula(current.matricula_atual) === canonMatricula(matriculaEvento));
          if (!titularAtual && !titularAnterior) {
            throw apiError('Evento de passagem não corresponde ao titular da frota.', 'FORBIDDEN');
          }
        }
        const evento = buildMotoristaEvento({
          tipo,
          motorista: motoristaEvento,
          matricula: matriculaEvento,
          frota: frotaEvento,
          turno: turnoEvento,
          registradoEm,
          idEvento: bruto.id_evento
        });
        if (!evento.motorista || !evento.matricula) {
          throw apiError('Evento do motorista sem identificação.', 'INVALID_INPUT');
        }
        cacheMotoristaEvento(evento);
        // Idempotente: replay da fila com o mesmo id_evento nao duplica.
        await restRequest('motorista_turno_eventos?on_conflict=id_evento', {
          method: 'POST',
          headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
          body: evento
        });
        return { ok: true, id_evento: evento.id_evento };
      }

      if (payload.action === 'registrar_avaria') {
        assertPermission(
          session,
          () => isAdmin || isLeader || isSupport || isOperador || isEstoquista,
          'Apenas Operador, Estoquista, Liderança, Suporte ou Admin Geral podem registrar avaria.'
        );
        const quantidade = assertQuantidadeInteiraPositiva(payload.Quantidade, 'A quantidade avariada');
        const descricao = assertTextoObrigatorio(payload.Descricao, 'A descrição da avaria');
        if (descricao.length > 300) {
          throw apiError('A descrição da avaria deve ter no máximo 300 caracteres.', 'INVALID_INPUT');
        }
        const nomeLote = assertTextoObrigatorio(payload.Nome_Lote, 'O lote');
        const modeloBase = window.Util.normalizarModeloBase(assertTextoObrigatorio(payload.Modelo_Base, 'O modelo'));
        const componente = assertTextoObrigatorio(payload.Componente, 'O componente');
        const turno = assertTurnoDaSessao(session, payload.Turno);
        const dataRef = assertDataIsoValida(
          assertTextoObrigatorio(payload.Data_Ref, 'A data operacional'),
          'Data operacional da avaria');
        const row = {
          id: assertTextoObrigatorio(payload.ID_Avaria, 'O ID da avaria'),
          data_ref: dataRef,
          turno,
          nome_lote: nomeLote,
          modelo_base: modeloBase,
          componente,
          quantidade,
          descricao,
          operador: String(session.Nome || '').trim(),
          matricula: String(session.Matricula || ''),
          criado_em: assertTimestampValido(payload.Criado_Em || new Date().toISOString(), 'A data/hora da avaria')
        };
        try {
          await restRequest('avarias?on_conflict=id', {
            method: 'POST',
            headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
            body: row
          });
        } catch (err) {
          // Tabela ainda não criada (SQL pendente de aprovação): erro
          // visível e definitivo — a UI mantém a descrição digitada.
          if (/avarias|relation|does not exist|schema cache/i.test(String(err.message || ''))) {
            throw apiError('Tabela de avarias ainda não criada no banco. A descrição ficou na tela — avise a liderança e tente de novo depois.', 'NOT_FOUND');
          }
          throw err;
        }
        return { ok: true, ID_Avaria: row.id, avaria: mapAvariaRow(row), mensagem: 'Avaria registrada.' };
      }

      if (payload.action === 'salvar_governanca') {
        assertPermission(session, () => isAdmin, 'Apenas Admin Geral pode editar as lideranças.');
        // Merge de três vias + CAS (pacote 5): a tela manda o objeto
        // inteiro, mas só o turno editado mudou. shifts_base é a foto
        // de antes da edição: turno que difere da base é intenção
        // deste aparelho e entra; turno igual à base mantém o valor
        // FRESCO do banco (outro aparelho pode ter salvo outro turno
        // no meio — antes era apagado). Payload antigo sem base
        // (fila de versão anterior) aplica o objeto inteiro, ainda
        // sob CAS. Erro de leitura aborta, não grava por cima.
        const incoming = (payload.shifts && typeof payload.shifts === 'object') ? payload.shifts : {};
        const base = (payload.shifts_base && typeof payload.shifts_base === 'object')
          ? payload.shifts_base : null;
        const normGov = (v) => ({
          coordinator: String((v && v.coordinator) || ''),
          leadership: String((v && v.leadership) || '')
        });
        const mesmoGov = (a, b) => {
          const x = normGov(a); const y = normGov(b);
          return x.coordinator === y.coordinator && x.leadership === y.leadership;
        };
        await atualizarConfigFrota('governanca_turnos', {}, (atualBruto) => {
          const atual = (atualBruto && typeof atualBruto === 'object' && !Array.isArray(atualBruto))
            ? atualBruto : {};
          const merged = {};
          const chaves = new Set([
            ...Object.keys(atual), ...Object.keys(incoming),
            ...(base ? Object.keys(base) : [])
          ]);
          chaves.forEach((turno) => {
            if (!base || !mesmoGov(incoming[turno], base[turno])) {
              if (incoming[turno] !== undefined) merged[turno] = normGov(incoming[turno]);
              else if (atual[turno] !== undefined) merged[turno] = normGov(atual[turno]);
            } else if (atual[turno] !== undefined) {
              merged[turno] = normGov(atual[turno]);
            } else if (incoming[turno] !== undefined) {
              merged[turno] = normGov(incoming[turno]);
            }
          });
          const igual = [...chaves].every((turno) => mesmoGov(merged[turno], atual[turno]));
          return { valor: merged, gravar: !igual, resultado: merged };
        });
        return { ok: true, mensagem: 'Lideranças salvas no banco.' };
      }

      if (payload.action === 'salvar_config_frota') {
        assertPermission(session, () => isAdmin || isLeader, 'Apenas Liderança ou Admin podem editar a meta de viagens.');
        const targetTurn = normalizeShiftForSql(payload.turno || session.Turno || session.Turno_Vinculado);
        if (!targetTurn) {
          throw apiError('Selecione um turno específico (A, B ou C) para alterar a meta.', 'INVALID_INPUT');
        }
        if (isLeader && turnKey(targetTurn) !== turnKey(session.Turno_Vinculado)) {
          throw apiError('Você só pode alterar a meta de viagens do seu próprio turno.', 'FORBIDDEN');
        }

        const keySuffix = turnKey(targetTurn).toLowerCase();
        const sufixoValido = ['a', 'b', 'c'].includes(keySuffix);
        const agoraIso = new Date().toISOString();
        const salvarChave = (chave, valor) => restRequest('config_frota?on_conflict=chave', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: { chave, valor: String(valor), atualizado_em: agoraIso }
        });

        // Meta do dia/turno (progresso geral do relatório, padrão 56).
        if (payload.meta_viagens_dia !== undefined && payload.meta_viagens_dia !== null) {
          const metaDia = Math.max(1, Number(payload.meta_viagens_dia) || 56);
          await salvarChave(
            sufixoValido ? `meta_viagens_dia_${keySuffix}` : 'meta_viagens_dia',
            metaDia
          );
          return {
            ok: true,
            turno: targetTurn,
            meta_viagens_dia: metaDia,
            mensagem: `Meta de viagens do dia do ${targetTurn} atualizada para ${metaDia}.`
          };
        }

        const meta = Math.max(1, Number(payload.meta_viagens_turno) || 6);
        await salvarChave(
          sufixoValido ? `meta_viagens_turno_${keySuffix}` : 'meta_viagens_turno',
          meta
        );
        return {
          ok: true,
          turno: targetTurn,
          meta_viagens_turno: meta,
          mensagem: `Meta do ${targetTurn} atualizada para ${meta} viagens/turno.`
        };
      }

      // ---------------------------------------------------------------------
      // MÓDULO ORIGINAL: ENTREGA DE MATERIAIS (LOTES E PALETES)
      // ---------------------------------------------------------------------
      // Viagem/apontamento/lote (item 4): mesma régua de
      // registrar_entrada — perfil, turno do vínculo, quantidade
      // inteira positiva, lote ativo, componente do catálogo e teto
      // da meta. Upsert não ressuscita estornado nem sobrescreve
      // apontamento existente (ignore-duplicates + conferência prévia).
      const podeOperacao = isAdmin || isLeader || isSupport || isOperador;
      const assertApontamentoDoTurno = (row) => {
        if (!isAdmin && turnKey(row.turno) !== turnKey(session.Turno_Vinculado)) {
          throw apiError('Você só pode alterar lançamentos do seu próprio turno.', 'FORBIDDEN');
        }
      };
      const fetchApontamento = async (id) => {
        const rows = await restRequest(
          `apontamentos?select=*&id_apontamento=eq.${encodeURIComponent(id)}&limit=1`
        );
        return Array.isArray(rows) && rows.length ? rows[0] : null;
      };

      // Correção da conferência (Eric 14/12 16:26 + 16:37): ciclo
      // sem lançamento vira viagem na conta do motorista com UM
      // toque, sem material. O banco REJEITA apontamento qtd 0
      // (apontamentos_qtd_enviada_check), então a correção mora em
      // config_frota (chave correcoes_conferencia, JSON) — sem
      // migração. Na leitura vira registro sintético
      // (registrosComCorrecoes): conferência/relatório/meta/
      // gráfico enxergam igual, 0 paletes, sem lote/estoque.
      // ID determinístico por ciclo: toque duplo/replay da fila
      // (inclusive correção antiga marcada com erro) não duplica.
      // Correções sob CAS (pacote 5): a mutação roda sobre a lista
      // fresca a cada tentativa; erro de leitura aborta (antes lia
      // [] numa falha e gravava por cima, apagando as correções).
      const podarCorrecoes = (lista) => {
        // Retenção: 14 dias pela data operacional (mesma régua dos
        // apontamentos) + teto de 500 — config não vira arquivo.
        const corte = dateDaysAgoStr(14);
        return window.Util.normalizarCorrecoes(lista)
          .filter((c) => !c.dataRef || c.dataRef >= corte)
          .slice(-500);
      };
      const atualizarCorrecoesConfig = (mutator) =>
        atualizarConfigFrota('correcoes_conferencia', [], (atualBruto) => {
          const atual = window.Util.normalizarCorrecoes(
            Array.isArray(atualBruto) ? atualBruto : []);
          const decisao = mutator(atual);
          if (!decisao || decisao.gravar === false) return decisao;
          return { ...decisao, valor: podarCorrecoes(decisao.valor) };
        });
      if (payload.action === 'corrigir_viagem_conferencia') {
        assertPermission(
          session, () => isLeader || isSupport || isAdmin,
          'Correção de viagem é só para Suporte, Liderança ou Admin Geral.'
        );
        // Ciclo real obrigatorio (Pacote 1 graves): antes bastava
        // ID CORR-* + frota/motorista em texto livre e duas
        // correcoes com IDs diferentes para ciclo inexistente
        // gravavam 2 viagens fantasmas na meta/ranking. Agora o
        // ciclo e buscado no banco, TODOS os dados derivam dele
        // (payload divergente nao manda) e o ID e deterministico
        // CORR-<ciclo> — replay/toque duplo/outro aparelho cai na
        // mesma correcao. Payload antigo sem Ciclo_Id deriva o
        // ciclo do proprio ID CORR-<ciclo> e passa pela mesma
        // conferencia.
        const idPayload = String(payload.ID_Apontamento || '').trim();
        let cicloId = String(payload.Ciclo_Id || payload.cicloId || '').trim();
        if (!cicloId && idPayload.startsWith('CORR-')) cicloId = idPayload.slice(5).trim();
        // Corrigir dupla sem material (Eric 15/12, Sidnei):
        // base+E2 concluidos sem lancamento contam 2 viagens,
        // 0 paletes, sem estoque, numa correcao so no ciclo base.
        const duplaSemMaterial = Boolean(
          payload.Dupla_Sem_Material || payload.duplaSemMaterial);
        if (duplaSemMaterial && cicloId.endsWith('-E2')) {
          cicloId = cicloId.slice(0, -3);
        }
        if (!cicloId || /[\s\[\]:]/.test(cicloId)) {
          throw apiError('Correção sem ciclo do motorista identificado. Atualize os dados e confira a pendência.', 'INVALID_INPUT');
        }
        const cicloRows = await restRequest(
          `ciclos_viagens?select=id_viagem,frota,motorista,turno,data_ref,status,inicio_carregamento,saida_rota,chegada_descarga,fim_entrega,fim_retorno,origem,destino&id_viagem=eq.${encodeURIComponent(cicloId)}&limit=1`
        );
        const ciclo = Array.isArray(cicloRows) && cicloRows.length ? cicloRows[0] : null;
        if (!ciclo) {
          throw apiError('Ciclo do motorista não encontrado. Atualize os dados e confira a pendência — nenhuma viagem foi criada.', 'NOT_FOUND');
        }
        if (String(ciclo.destino || '').trim().toUpperCase() === 'APOIO') {
          throw apiError('Viagem de apoio já conta pelo ciclo do motorista e não recebe correção.', 'INVALID_INPUT');
        }
        if (String(ciclo.status || '').toUpperCase() !== 'CONCLUIDA') {
          throw apiError('Correção direta é só para ciclo concluído sem lançamento. Ciclo em curso: aguarde concluir ou lance pela fila de pendências.', 'INVALID_INPUT');
        }
        let ciclo2 = null;
        if (duplaSemMaterial) {
          const ciclo2Rows = await restRequest(
            `ciclos_viagens?select=id_viagem,frota,motorista,turno,data_ref,status,inicio_carregamento,saida_rota,chegada_descarga,fim_entrega,fim_retorno,origem,destino&id_viagem=eq.${encodeURIComponent(`${cicloId}-E2`)}&limit=1`
          );
          ciclo2 = Array.isArray(ciclo2Rows) && ciclo2Rows.length ? ciclo2Rows[0] : null;
          if (!ciclo2) {
            throw apiError('Entrega 2 da dupla não encontrada. Atualize os dados e confira a pendência — nenhuma viagem foi criada.', 'NOT_FOUND');
          }
          if (String(ciclo2.status || '').toUpperCase() !== 'CONCLUIDA') {
            throw apiError('Correção da dupla é só com as 2 entregas concluídas. Aguarde a entrega 2 concluir.', 'INVALID_INPUT');
          }
          if (String(ciclo2.destino || '').trim().toUpperCase() === 'APOIO' ||
              String(ciclo2.frota || '').trim().toUpperCase() !==
                String(ciclo.frota || '').trim().toUpperCase() ||
              String(ciclo2.data_ref || '') !== String(ciclo.data_ref || '') ||
              turnKey(ciclo2.turno) !== turnKey(ciclo.turno) ||
              !window.Util.motoristaCompativelVinculo(ciclo.motorista, ciclo2.motorista)) {
            throw apiError('Entrega 2 diverge da entrega 1 (frota/motorista/turno/data). Não foi corrigida para não creditar errado.', 'INVALID_INPUT');
          }
        }
        const turno = assertTurnoDaSessao(session, ciclo.turno);
        const dataRef = assertDataOperacionalJanela(
          assertTextoObrigatorio(ciclo.data_ref, 'A data do ciclo'), 'Data da correção');
        const fimBase = ciclo.fim_entrega || ciclo.fim_retorno ||
          ciclo.chegada_descarga || ciclo.saida_rota || ciclo.inicio_carregamento;
        const fimE2 = ciclo2
          ? (ciclo2.fim_entrega || ciclo2.fim_retorno ||
             ciclo2.chegada_descarga || ciclo2.saida_rota || ciclo2.inicio_carregamento)
          : null;
        const fimCiclo = fimE2 &&
          new Date(fimE2).getTime() > new Date(fimBase).getTime()
          ? fimE2 : fimBase;
        const dataHora = assertTimestampValido(
          assertTextoObrigatorio(fimCiclo, 'O horário do ciclo'), 'Horário do ciclo');
        const partesFim = window.Util.partesDataHora(new Date(dataHora));
        const pad2 = (n) => String(n).padStart(2, '0');
        const correcao = {
          id: window.Util.idCorrecaoDeterministico(cicloId),
          cicloId,
          ...(duplaSemMaterial
            ? { duplaSemMaterial: true, ciclo2Id: `${cicloId}-E2` }
            : {}),
          frota: assertTextoObrigatorio(ciclo.frota, 'A frota do ciclo').toUpperCase(),
          motorista: assertTextoObrigatorio(ciclo.motorista, 'O motorista do ciclo').toUpperCase(),
          turno,
          dataRef,
          dataHora,
          horaRef: `${pad2(partesFim.hour)}:${pad2(partesFim.minute)}:${pad2(partesFim.second)}`,
          status: 'ENTREGUE',
          corrigidoPor: String(session.Nome || '').trim(),
          matriculaCorrigidoPor: String(session.Matricula || ''),
          corrigidoEm: new Date().toISOString()
        };
        // Ja lancado pelo operador (normal ou marcador [CICLO:]) ou
        // ja corrigido: nao cria segunda viagem. A conferencia
        // decide com a mesma regua da fila; correcao existente do
        // mesmo ciclo e replay idempotente (mesclar abaixo).
        const apontRows = await restRequest(
          `apontamentos?select=id_apontamento,id_viagem,data_hora,data_ref,hora_ref,turno,nome_lote,modelo_base,componente,qtd_enviada,motorista,frota,status,observacao_auditoria&data_ref=eq.${encodeURIComponent(dataRef)}&turno=eq.${encodeURIComponent(turno)}&frota=eq.${encodeURIComponent(correcao.frota)}&limit=1000`
        );
        const apontamentos = Array.isArray(apontRows) ? apontRows : [];
        // Replay/toque duplo com correcao ja gravada em
        // apontamento [CICLO:id] e sucesso idempotente, nao erro:
        // a viagem ja conta uma vez e nada novo e criado
        // (Eric 15/12, Frota 17 — pendencia nao fechava e o
        // toque caia em erro de duplicidade).
        if (apontamentos.some((r) =>
          String(r.status || '').toUpperCase() !== 'ESTORNADO' &&
          window.Util.parseMarcadorCiclo(r) === cicloId)) {
          return {
            ok: true, jaGravada: true,
            mensagem: 'Viagem já estava corrigida — nenhuma viagem nova foi criada.'
          };
        }
        const registrosConf = apontamentos.map((r) => ({
          ID_Apontamento: r.id_apontamento, ID_Viagem: r.id_viagem,
          DataHora: r.data_hora, Data_Ref: r.data_ref, Hora_Ref: r.hora_ref,
          Turno: r.turno, Nome_Lote: r.nome_lote, Modelo_Base: r.modelo_base,
          Componente: r.componente, Qtd_Enviada: r.qtd_enviada,
          Motorista: r.motorista, Frota: r.frota, Status: r.status,
          Observacao_Auditoria: r.observacao_auditoria
        }));
        const [leituraVinculosCorr, leituraConfCorr, leituraCorrecoesCorr] = await Promise.all([
          lerConfigFrotaChave('vinculos_ciclo_lancamento'),
          lerConfigFrotaChave('confirmacoes_sem_ciclo'),
          lerConfigFrotaChave('correcoes_conferencia')
        ]);
        const registrosConfComCorrecoes = window.Util.registrosComCorrecoes(
          registrosConf,
          window.Util.normalizarCorrecoes(
            parseConfigFrotaValor('correcoes_conferencia', leituraCorrecoesCorr.valorRaw, [])));
        const conf = window.Util.conferirViagens(
          registrosConfComCorrecoes, ciclo2 ? [ciclo, ciclo2] : [ciclo], {
          targetDate: dataRef, targetShift: turno, toleranciaCicloEmCursoMs: 0,
          vinculosCicloLancamento: window.Util.normalizarVinculosCicloLancamento(
            parseConfigFrotaValor('vinculos_ciclo_lancamento', leituraVinculosCorr.valorRaw, [])),
          confirmacoesSemCiclo: window.Util.normalizarConfirmacoesSemCiclo(
            parseConfigFrotaValor('confirmacoes_sem_ciclo', leituraConfCorr.valorRaw, []))
        });
        const pendente = (conf.pendencias || []).some((pend) =>
          pend.tipo === 'ciclo_sem_lancamento' &&
          (pend.cicloId === cicloId ||
            (duplaSemMaterial && pend.ciclo2Id === `${cicloId}-E2`)));
        const ambiguo = (conf.pendencias || []).some((pend) =>
          pend.tipo === 'ambiguo' && pend.cicloId === cicloId);
        const jaAmarrado = (conf.pares || []).some((par) =>
            par.ciclo && par.ciclo.id === cicloId) ||
          (conf.aguardando || []).some((a) => a.ciclo && a.ciclo.id === cicloId);
        const resultadoCorrecao = await atualizarCorrecoesConfig((atual) => {
          const { lista, existente, adicionada, atualizada } =
            window.Util.mesclarCorrecao(atual, correcao);
          if (existente && String(existente.status || '').toUpperCase() === 'ESTORNADO') {
            throw apiError('Esta correção já foi estornada e não pode ser recriada.', 'INVALID_INPUT');
          }
          if (!existente && !pendente) {
            // Ja amarrado a lancamento/correcao: replay de tela
            // velha e sucesso sem gravar segunda viagem. Ambiguo
            // continua exigindo escolha manual (casar antecipado).
            if (jaAmarrado) {
              return {
                gravar: false,
                resultado: {
                  jaGravada: true,
                  mensagem: 'Viagem já estava corrigida — nenhuma viagem nova foi criada.'
                }
              };
            }
            if (ambiguo) {
              throw apiError('Este ciclo tem lançamentos candidatos quase no mesmo horário. Case com o lançamento antecipado certo para não duplicar a viagem.', 'DUPLICATE_CYCLE_LAUNCH');
            }
            throw apiError('Este ciclo não está pendente de correção. Atualize os dados e confira a fila.', 'DUPLICATE_CYCLE_LAUNCH');
          }
          return {
            valor: lista,
            gravar: adicionada || atualizada,
            resultado: {
              jaGravada: !adicionada && !atualizada,
              correcao: existente || correcao,
              mensagem: adicionada || atualizada
                ? (duplaSemMaterial
                    ? 'Dupla corrigida sem material — conta 2 viagens, 0 paletes, estoque intacto.'
                    : 'Viagem corrigida sem material — estoque intacto.')
                : 'Viagem já estava corrigida — nenhuma viagem nova foi criada.'
            }
          };
        });
        return { ok: true, ...resultadoCorrecao };
      }

      // Vincular ciclo x lancamento antecipado (Eric 15/12): a
      // correcao da viagem do motorista casa com o lancamento que
      // o operador ja fez — NAO cria apontamento, entao material,
      // paletes e viagem contam uma vez so (pelo lancamento).
      // So Lideranca/Suporte/Admin, escolha manual; o banco
      // revalida os dois lados ainda pendentes na mesma
      // data/turno/frota e motorista compativel (homonimo com
      // sobrenome divergente nao casa). Idempotente por ciclo e
      // por viagem sob CAS; conflito vira erro, nunca sobrescreve.
      if (payload.action === 'vincular_ciclo_lancamento') {
        assertPermission(
          session, () => isLeader || isSupport || isAdmin,
          'Casar ciclo com lançamento antecipado é só para Suporte, Liderança ou Admin Geral.'
        );
        const cicloId = assertTextoObrigatorio(payload.Ciclo_Id || payload.cicloId, 'O ciclo do motorista');
        const viagemId = assertTextoObrigatorio(payload.ID_Viagem || payload.viagemId, 'O lançamento antecipado');
        if (/[\s\[\]:]/.test(cicloId) || cicloId.endsWith('-E2')) {
          throw apiError('Ciclo inválido para vínculo com lançamento antecipado.', 'INVALID_INPUT');
        }
        const cicloRows = await restRequest(
          `ciclos_viagens?select=id_viagem,frota,motorista,turno,data_ref,status,inicio_carregamento,saida_rota,chegada_descarga,fim_entrega,fim_retorno,origem,destino&id_viagem=eq.${encodeURIComponent(cicloId)}&limit=1`
        );
        const ciclo = Array.isArray(cicloRows) && cicloRows.length ? cicloRows[0] : null;
        if (!ciclo) throw apiError('Ciclo do motorista não encontrado. Atualize os dados e confira.', 'NOT_FOUND');
        if (String(ciclo.destino || '').trim().toUpperCase() === 'APOIO') {
          throw apiError('Viagem de apoio já conta pelo ciclo e não recebe vínculo.', 'INVALID_INPUT');
        }
        if (!['EM_CURSO', 'CONCLUIDA'].includes(String(ciclo.status || '').toUpperCase())) {
          throw apiError('Só ciclo em curso ou concluído casa com lançamento antecipado.', 'INVALID_INPUT');
        }
        const turno = assertTurnoDaSessao(session, ciclo.turno);
        const dataRef = assertDataOperacionalJanela(
          assertTextoObrigatorio(ciclo.data_ref, 'A data do ciclo'), 'Data do vínculo');
        const frota = assertTextoObrigatorio(ciclo.frota, 'A frota do ciclo').toUpperCase();
        const motoristaCiclo = assertTextoObrigatorio(ciclo.motorista, 'O motorista do ciclo').toUpperCase();
        const lancRows = await restRequest(
          `apontamentos?select=id_apontamento,id_viagem,data_hora,data_ref,hora_ref,turno,nome_lote,modelo_base,componente,qtd_enviada,motorista,frota,status,observacao_auditoria&id_viagem=eq.${encodeURIComponent(viagemId)}&limit=50`
        );
        const lancamentos = (Array.isArray(lancRows) ? lancRows : [])
          .filter((r) => String(r.status || '').toUpperCase() !== 'ESTORNADO');
        if (!lancamentos.length) {
          throw apiError('Lançamento antecipado não encontrado. Atualize os dados e confira.', 'NOT_FOUND');
        }
        if (lancamentos.some((r) => turnKey(r.turno) !== turnKey(turno) ||
            String(r.data_ref || '') !== dataRef ||
            String(r.frota || '').trim().toUpperCase() !== frota)) {
          throw apiError('Lançamento antecipado diverge de turno/data/frota do ciclo. Não foi casado.', 'INVALID_INPUT');
        }
        const motoristaLanc = String(lancamentos[0].motorista || '').trim().toUpperCase();
        if (!window.Util.motoristaCompativelVinculo(motoristaCiclo, motoristaLanc)) {
          throw apiError('Motorista do lançamento diverge do motorista do ciclo. Não foi casado para não creditar a pessoa errada.', 'INVALID_INPUT');
        }
        if (lancamentos.some((r) => window.Util.parseMarcadorCiclo(r) ||
            window.Util.parseMarcador2Entregas(r) ||
            window.Util.isCorrecaoConferencia({
              ID_Apontamento: r.id_apontamento, ID_Viagem: r.id_viagem,
              Observacao_Auditoria: r.observacao_auditoria
            }))) {
          throw apiError('Este lançamento já é correção/dupla e não casa como antecipado simples.', 'INVALID_INPUT');
        }
        const horarioLancMs = Math.min(...lancamentos
          .map((r) => new Date(r.data_hora).getTime()).filter(Number.isFinite));
        const [apontRows, ciclosRows, leituraVinculos, leituraConf, leituraDupla,
          leituraCorrecoesVinc] =
          await Promise.all([
            restRequest(`apontamentos?select=id_apontamento,id_viagem,data_hora,data_ref,hora_ref,turno,nome_lote,modelo_base,componente,qtd_enviada,motorista,frota,status,observacao_auditoria&data_ref=eq.${encodeURIComponent(dataRef)}&turno=eq.${encodeURIComponent(turno)}&frota=eq.${encodeURIComponent(frota)}&limit=1000`),
            restRequest(`ciclos_viagens?select=id_viagem,frota,motorista,turno,data_ref,status,inicio_carregamento,saida_rota,chegada_descarga,fim_entrega,fim_retorno,origem,destino&data_ref=eq.${encodeURIComponent(dataRef)}&turno=eq.${encodeURIComponent(turno)}&frota=eq.${encodeURIComponent(frota)}&limit=1000`),
            lerConfigFrotaChave('vinculos_ciclo_lancamento'),
            lerConfigFrotaChave('confirmacoes_sem_ciclo'),
            lerConfigFrotaChave('confirmacoes_dupla_sem_ciclo'),
            lerConfigFrotaChave('correcoes_conferencia')
          ]);
        // Dupla: limite e o fim da entrega 2. Lancamento tardio
        // apos correcao da dupla tambem casa manualmente: o
        // vinculo vence a correcao e nada dobra.
        const ciclo2Vinc = (Array.isArray(ciclosRows) ? ciclosRows : [])
          .find((c) => String(c.id_viagem || '') === `${cicloId}-E2`) || null;
        const correcoesVinc = window.Util.normalizarCorrecoes(
          parseConfigFrotaValor('correcoes_conferencia', leituraCorrecoesVinc.valorRaw, []));
        const correcaoDuplaExistente = correcoesVinc.some((c) =>
          String(c.cicloId || '') === cicloId && c.duplaSemMaterial &&
          String(c.status || '').toUpperCase() !== 'ESTORNADO');
        const fimMsDe = (c) => new Date(c.fim_entrega || c.fim_retorno ||
          c.chegada_descarga || c.saida_rota || c.inicio_carregamento).getTime();
        const fimCicloMs = Math.max(fimMsDe(ciclo),
          ciclo2Vinc ? fimMsDe(ciclo2Vinc) : -Infinity);
        if (!Number.isFinite(horarioLancMs) || !Number.isFinite(fimCicloMs) ||
            (!correcaoDuplaExistente &&
              horarioLancMs > fimCicloMs + 60 * 60000)) {
          throw apiError('Lançamento é posterior ao ciclo: não é o antecipado desta viagem.', 'INVALID_INPUT');
        }
        const vinculosAtuais = window.Util.normalizarVinculosCicloLancamento(
          parseConfigFrotaValor('vinculos_ciclo_lancamento', leituraVinculos.valorRaw, []));
        const jaVinculado = vinculosAtuais.find((v) => v.cicloId === cicloId);
        if (jaVinculado && jaVinculado.viagemId === viagemId) {
          return { ok: true, jaGravada: true, vinculo: jaVinculado,
            mensagem: 'Ciclo já estava casado com este lançamento antecipado.' };
        }
        if (jaVinculado || vinculosAtuais.some((v) => v.viagemId === viagemId)) {
          throw apiError('Este ciclo ou lançamento já está casado com outro par. Atualize os dados.', 'DUPLICATE_CYCLE_LAUNCH');
        }
        const registrosConf = (Array.isArray(apontRows) ? apontRows : []).map((r) => ({
          ID_Apontamento: r.id_apontamento, ID_Viagem: r.id_viagem,
          DataHora: r.data_hora, Data_Ref: r.data_ref, Hora_Ref: r.hora_ref,
          Turno: r.turno, Nome_Lote: r.nome_lote, Modelo_Base: r.modelo_base,
          Componente: r.componente, Qtd_Enviada: r.qtd_enviada,
          Motorista: r.motorista, Frota: r.frota, Status: r.status,
          Observacao_Auditoria: r.observacao_auditoria
        }));
        const conf = window.Util.conferirViagens(
          window.Util.registrosComCorrecoes(registrosConf, correcoesVinc),
          Array.isArray(ciclosRows) ? ciclosRows : [], {
            targetDate: dataRef, targetShift: turno, toleranciaCicloEmCursoMs: 0,
            vinculosCicloLancamento: vinculosAtuais,
            confirmacoesSemCiclo: window.Util.normalizarConfirmacoesSemCiclo(
              parseConfigFrotaValor('confirmacoes_sem_ciclo', leituraConf.valorRaw, [])),
            confirmacoesDuplaSemCiclo: window.Util.normalizarConfirmacoesDuplaSemCiclo(
              parseConfigFrotaValor('confirmacoes_dupla_sem_ciclo', leituraDupla.valorRaw, []))
          });
        const jaConferido = (conf.pares || []).some((p) =>
          p.ciclo && p.ciclo.id === cicloId && p.viagem && p.viagem.id === viagemId);
        if (jaConferido) {
          return { ok: true, jaGravada: true,
            mensagem: 'Ciclo e lançamento já estavam conferidos — nada foi duplicado.' };
        }
        const cicloPendente = (conf.pendencias || []).some((pend) =>
          (pend.tipo === 'ciclo_sem_lancamento' || pend.tipo === 'ambiguo') &&
          pend.cicloId === cicloId);
        const lancPendente = (conf.pendencias || []).some((pend) =>
          (pend.tipo === 'lancamento_sem_ciclo' && pend.viagemId === viagemId) ||
          (pend.tipo === 'ambiguo' && pend.cicloId === cicloId &&
            (pend.candidatos || []).some((v) => v.id === viagemId)));
        if ((!cicloPendente && !correcaoDuplaExistente) || !lancPendente) {
          throw apiError('Ciclo ou lançamento já conferiu com outro par. Atualize os dados para não duplicar.', 'DUPLICATE_CYCLE_LAUNCH');
        }
        const vinculo = {
          id: `VINC-${cicloId}`,
          cicloId,
          viagemId,
          frota,
          motorista: motoristaCiclo,
          turno,
          dataRef,
          vinculadoPor: String(session.Nome || '').trim(),
          matriculaVinculadoPor: String(session.Matricula || ''),
          vinculadoEm: new Date().toISOString(),
          motivo: String(payload.Motivo ||
            'Correção casada com o lançamento antecipado do operador, sem novo material.').slice(0, 240)
        };
        const resultado = await atualizarConfigFrota('vinculos_ciclo_lancamento', [], (atualBruto) => {
          const atual = window.Util.normalizarVinculosCicloLancamento(
            Array.isArray(atualBruto) ? atualBruto : [])
            .filter((v) => !v.dataRef || v.dataRef >= dateDaysAgoStr(14))
            .slice(-500);
          const { lista, existente, adicionada, conflito } =
            window.Util.mesclarVinculoCicloLancamento(atual, vinculo);
          if (conflito) {
            throw apiError('Este ciclo ou lançamento já foi casado com outro par em outro aparelho.', 'DUPLICATE_CYCLE_LAUNCH');
          }
          return {
            valor: lista.slice(-500),
            gravar: adicionada,
            resultado: { jaGravada: !adicionada, vinculo: existente || vinculo }
          };
        });
        return {
          ok: true, ...resultado,
          mensagem: resultado.jaGravada
            ? 'Ciclo já estava casado com este lançamento antecipado.'
            : 'Ciclo casado com o lançamento antecipado — nenhum material novo foi lançado.'
        };
      }

      // Confirmar execucao sem ciclo (Eric 15/12): lideranca confirma
      // que a viagem lancada foi executada mesmo sem o motorista ter
      // iniciado o ciclo. Nao cria ciclo nem inventa tempos; grava
      // auditoria em config_frota sob CAS, idempotente por viagem.
      if (payload.action === 'confirmar_viagem_sem_ciclo') {
        assertPermission(
          session, () => isLeader || isSupport || isAdmin,
          'Confirmar viagem sem ciclo é só para Suporte, Liderança ou Admin Geral.'
        );
        const viagemId = assertTextoObrigatorio(payload.ID_Viagem, 'O ID da viagem');
        const turno = assertTurnoDaSessao(session, payload.Turno);
        const dataRef = assertDataOperacionalJanela(
          assertTextoObrigatorio(payload.Data_Ref, 'A data da viagem'), 'Data da viagem');
        const frota = assertTextoObrigatorio(payload.Frota, 'A frota').toUpperCase();
        const motorista = assertTextoObrigatorio(payload.Motorista, 'O motorista').toUpperCase();
        // Confere o lancamento real: confirmar viagem inexistente ou
        // de outro turno/frota nao entra na lista.
        const lancRows = await restRequest(
          `apontamentos?select=id_viagem,frota,motorista,turno,data_ref,status&id_viagem=eq.${encodeURIComponent(viagemId)}&limit=20`
        );
        const lancamentos = (Array.isArray(lancRows) ? lancRows : [])
          .filter((r) => String(r.status || '').toUpperCase() !== 'ESTORNADO');
        if (!lancamentos.length) {
          throw apiError('Lançamento da viagem não encontrado. Atualize os dados e confira.', 'NOT_FOUND');
        }
        const lanc = lancamentos[0];
        if (turnKey(lanc.turno) !== turnKey(turno) || String(lanc.data_ref || '') !== dataRef
          || String(lanc.frota || '').trim().toUpperCase() !== frota) {
          throw apiError('Lançamento diverge do turno/data/frota informados. Atualize os dados e confira.', 'INVALID_INPUT');
        }
        const confirmacao = {
          id: `CONF-SEMCICLO-${viagemId}`,
          viagemId,
          frota,
          motorista: String(lanc.motorista || motorista).trim().toUpperCase(),
          turno,
          dataRef,
          confirmadoPor: String(session.Nome || '').trim(),
          matriculaConfirmadoPor: String(session.Matricula || ''),
          confirmadoEm: new Date().toISOString(),
          motivo: String(payload.Motivo || 'Execução confirmada pela liderança sem ciclo registrado.').slice(0, 240)
        };
        const resultado = await atualizarConfigFrota('confirmacoes_sem_ciclo', [], (atualBruto) => {
          const atual = window.Util.normalizarConfirmacoesSemCiclo(
            Array.isArray(atualBruto) ? atualBruto : [])
            .filter((c) => !c.dataRef || c.dataRef >= dateDaysAgoStr(14))
            .slice(-500);
          const { lista, existente, adicionada } =
            window.Util.mesclarConfirmacaoSemCiclo(atual, confirmacao);
          return {
            valor: lista.slice(-500),
            gravar: adicionada,
            resultado: { jaGravada: !adicionada, confirmacao: existente || confirmacao }
          };
        });
        return {
          ok: true, ...resultado,
          mensagem: resultado.jaGravada
            ? 'Viagem já estava confirmada sem ciclo.'
            : 'Execução confirmada sem ciclo registrado (sem inventar horários).'
        };
      }

      // Confirmar dupla sem ciclo E2 (pacote 2 auditoria): operador
      // marcou 2 entregas, motorista nao marcou a segunda. So
      // Lideranca/Suporte/Admin fecha a fila; nao cria ciclo E2 nem
      // inventa tempos. Idempotente por grupo em config_frota/CAS.
      if (payload.action === 'confirmar_dupla_sem_ciclo') {
        assertPermission(
          session, () => isLeader || isSupport || isAdmin,
          'Confirmar dupla sem ciclo é só para Liderança, Suporte ou Admin Geral.'
        );
        const grupo = assertTextoObrigatorio(payload.Grupo_Dupla, 'O grupo da dupla');
        if (/[\s\[\]:]/.test(grupo)) {
          throw apiError('Grupo da dupla inválido.', 'INVALID_INPUT');
        }
        const turno = assertTurnoDaSessao(session, payload.Turno);
        const dataRef = assertDataOperacionalJanela(
          assertTextoObrigatorio(payload.Data_Ref, 'A data da dupla'), 'Data da dupla');
        const frota = assertTextoObrigatorio(payload.Frota, 'A frota').toUpperCase();
        const motorista = assertTextoObrigatorio(payload.Motorista, 'O motorista').toUpperCase();
        const leituraExistente = await lerConfigFrotaChave('confirmacoes_dupla_sem_ciclo');
        const existentesDupla = window.Util.normalizarConfirmacoesDuplaSemCiclo(
          parseConfigFrotaValor('confirmacoes_dupla_sem_ciclo', leituraExistente.valorRaw, []));
        const jaConfirmada = existentesDupla.find((c) => c.grupo === grupo);
        if (jaConfirmada) {
          return { ok: true, jaGravada: true, confirmacao: jaConfirmada,
            mensagem: 'Dupla já estava confirmada sem ciclo E2.' };
        }
        const idsViagens = [`${grupo}-E1`, `${grupo}-E2`];
        const lancRows = await restRequest(
          `apontamentos?select=id_apontamento,id_viagem,data_hora,frota,motorista,turno,data_ref,status,observacao_auditoria&id_viagem=in.(${idsViagens.map(encodeURIComponent).join(',')})&limit=100`
        );
        const lancamentos = (Array.isArray(lancRows) ? lancRows : [])
          .filter((r) => String(r.status || '').toUpperCase() !== 'ESTORNADO');
        const ordens = new Set(lancamentos.map((r) => {
          const m = window.Util.parseMarcador2Entregas(r);
          return m && m.grupo === grupo ? m.ordem : 0;
        }));
        if (!ordens.has(1) || !ordens.has(2)) {
          throw apiError('Lançamento das 2 entregas não encontrado completo. Atualize os dados e confira.', 'NOT_FOUND');
        }
        if (lancamentos.some((r) => turnKey(r.turno) !== turnKey(turno) ||
            String(r.data_ref || '') !== dataRef ||
            String(r.frota || '').trim().toUpperCase() !== frota)) {
          throw apiError('Dupla diverge do turno/data/frota informados. Atualize os dados e confira.', 'INVALID_INPUT');
        }
        const ciclosRows = assertLeituraCompleta(await restRequestPaginado(
          `ciclos_viagens?select=id_viagem,frota,motorista,turno,data_ref,status,inicio_carregamento,fim_entrega,destino&frota=eq.${encodeURIComponent(frota)}&data_ref=eq.${encodeURIComponent(dataRef)}&turno=eq.${encodeURIComponent(turno)}&order=id_viagem.asc`,
          { pagina: 500, teto: 5000 }
        ), 'Ciclos da frota');
        const horarioLancamentoMs = Math.min(...lancamentos
          .map((r) => new Date(r.data_hora).getTime()).filter(Number.isFinite));
        const primeiroMotorista = window.Util.normNomeChave(motorista).split(' ')[0];
        const temE2 = (Array.isArray(ciclosRows) ? ciclosRows : []).some((c) => {
          if (!/-E2$/.test(String(c.id_viagem || '')) ||
              !['EM_CURSO', 'CONCLUIDA', 'AGUARDANDO_ENTREGA2'].includes(String(c.status || '').toUpperCase())) return false;
          if (window.Util.normNomeChave(c.motorista).split(' ')[0] !== primeiroMotorista) return false;
          const inicioE2Ms = new Date(c.inicio_carregamento).getTime();
          return Number.isFinite(horarioLancamentoMs) && Number.isFinite(inicioE2Ms) &&
            inicioE2Ms >= horarioLancamentoMs - 30 * 60000 &&
            inicioE2Ms <= horarioLancamentoMs + 4 * 60 * 60000;
        });
        if (temE2) {
          throw apiError('Já existe ciclo da entrega 2 para esta frota/turno. Atualize os dados: a dupla deve conferir pelo ciclo E2.', 'INVALID_INPUT');
        }
        const confirmacao = {
          id: `CONF-DUPLA-${grupo}`,
          grupo,
          viagemIds: idsViagens,
          frota,
          motorista: String(lancamentos[0].motorista || motorista).trim().toUpperCase(),
          turno,
          dataRef,
          confirmadoPor: String(session.Nome || '').trim(),
          matriculaConfirmadoPor: String(session.Matricula || ''),
          confirmadoEm: new Date().toISOString(),
          motivo: String(payload.Motivo || 'Dupla confirmada pela liderança sem ciclo E2 do motorista.').slice(0, 240)
        };
        const resultado = await atualizarConfigFrota('confirmacoes_dupla_sem_ciclo', [], (atualBruto) => {
          const atual = window.Util.normalizarConfirmacoesDuplaSemCiclo(
            Array.isArray(atualBruto) ? atualBruto : [])
            .filter((c) => !c.dataRef || c.dataRef >= dateDaysAgoStr(14))
            .slice(-500);
          const { lista, existente, adicionada } =
            window.Util.mesclarConfirmacaoDuplaSemCiclo(atual, confirmacao);
          return {
            valor: lista.slice(-500),
            gravar: adicionada,
            resultado: { jaGravada: !adicionada, confirmacao: existente || confirmacao }
          };
        });
        return {
          ok: true, ...resultado,
          mensagem: resultado.jaGravada
            ? 'Dupla já estava confirmada sem ciclo E2.'
            : 'Dupla confirmada sem ciclo E2 (sem inventar horários).'
        };
      }

      if (['criar_viagem', 'criar_apontamento'].includes(payload.action)) {
        assertPermission(
          session, () => podeOperacao,
          'Apenas Operador, Liderança, Suporte ou Admin Geral podem lançar viagem.'
        );
        const sourceItems = Array.isArray(payload.itens) ? payload.itens : [payload];
        if (!sourceItems.length) {
          throw apiError('Adicione ao menos um material à viagem.', 'INVALID_INPUT');
        }
        const turno = assertTurnoDaSessao(
          session, sourceItems[0]?.Turno || payload.Turno
        );
        // Lancamento a partir do ciclo (marcador [CICLO:...]) e
        // correcao da fila: somente Lideranca/Suporte/Admin Geral
        // (Eric 15/12). Operador segue com o lancamento normal,
        // sem [CICLO]; replay offline antigo de operador e
        // recusado aqui em vez de gravar a correcao.
        if (sourceItems.some((item) =>
          /\[CICLO:[A-Za-z0-9_-]+\]/.test(String(item?.Observacao_Auditoria || '')))) {
          assertPermission(
            session, () => isLeader || isSupport || isAdmin,
            'Correção de viagem pendente é só para Liderança, Suporte ou Admin Geral.'
          );
        }
        // Identidade do motorista [MOTORISTA_ID:matricula|Turno X]:
        // quando presente, formato/turno precisam ser compatíveis
        // com o lançamento e iguais em todos os itens — marcador
        // malformado, de outro turno ou parcial é recusado em vez
        // de gravado/creditado errado. Sem marcador, payload
        // legado segue como antes (o app novo sempre grava).
        const validacoesMotoristaId = sourceItems.map((item) =>
          window.Util.validarMarcadorMotoristaId(item?.Observacao_Auditoria, turno));
        const marcadorMotoristaId = validacoesMotoristaId.find((v) => v.presente) || null;
        if (marcadorMotoristaId) {
          const invalida = validacoesMotoristaId.find((v) => v.presente && !v.valido);
          if (invalida) {
            throw apiError(invalida.erro || 'Identidade do motorista inválida. Confira o cadastro antes de gravar.', 'INVALID_INPUT');
          }
          if (validacoesMotoristaId.some((v) => !v.presente ||
              v.matricula !== marcadorMotoristaId.matricula ||
              v.turnoChave !== marcadorMotoristaId.turnoChave)) {
            throw apiError('Identidade do motorista inconsistente entre os itens da viagem. Atualize os dados e lance de novo.', 'INVALID_INPUT');
          }
        }
        await assertShiftOpenForOperator(session, turno, true);

        const idsVistos = new Set();
        const itens = sourceItems.map((item) => {
          const idApontamento = assertTextoObrigatorio(item.ID_Apontamento, 'O ID do apontamento');
          if (idsVistos.has(idApontamento)) {
            throw apiError('A viagem tem itens duplicados. Revise e lance de novo.', 'INVALID_INPUT');
          }
          idsVistos.add(idApontamento);
          assertTurnoDaSessao(session, item.Turno || turno);
          const dataRef = assertDataIsoValida(
            assertTextoObrigatorio(item.Data_Ref, 'A data do lançamento'), 'Data do lançamento');
          const dataHora = assertTimestampValido(
            item.DataHora || new Date().toISOString(), 'Data/hora do lançamento');
          return {
            id_apontamento: idApontamento,
            id_viagem: String(item.ID_Viagem || payload.ID_Viagem || ''),
            data_hora: dataHora,
            data_ref: dataRef,
            hora_ref: assertTextoObrigatorio(item.Hora_Ref, 'A hora do lançamento'),
            operador: String(session.Nome || '').trim(),
            matricula_operador: String(session.Matricula || ''),
            turno,
            nome_lote: assertTextoObrigatorio(item.Nome_Lote, 'O lote'),
            modelo_base: window.Util.normalizarModeloBase(assertTextoObrigatorio(item.Modelo_Base, 'O modelo')),
            componente: assertTextoObrigatorio(item.Componente, 'O componente'),
            qtd_enviada: assertQuantidadeInteiraPositiva(item.Qtd_Enviada, 'A quantidade enviada'),
            motorista: assertTextoObrigatorio(item.Motorista, 'O motorista').toUpperCase(),
            frota: assertTextoObrigatorio(item.Frota, 'A frota').toUpperCase(),
            status: 'ENTREGUE',
            motivo_estorno: '',
            // Só marcadores conhecidos são gravados, na ordem
            // [CICLO] [MOTORISTA_ID] [2ENTREGAS] + texto que os
            // acompanhava; texto livre solto do payload nunca
            // vira auditoria e marcador nunca é cortado.
            observacao_auditoria: window.Util.normalizarObservacaoAuditoriaLancamento(
              item.Observacao_Auditoria)
          };
        });
        // Dupla consistente: grupo único, ordens 1 e 2 presentes,
        // ID_Viagem = grupo-E<ordem>, mesmo motorista/frota. Sem
        // isso a conferência não amarra e a meta contaria errado.
        const marcadores = itens.map((item) => {
          const m = window.Util.parseMarcador2Entregas(item.observacao_auditoria);
          return m ? { grupo: m.grupo, ordem: m.ordem, item } : null;
        }).filter(Boolean);
        if (marcadores.length) {
          const grupo = marcadores[0].grupo;
          const ordens = new Set(marcadores.map((m) => m.ordem));
          const consistente = marcadores.length === itens.length
            && marcadores.every((m) => m.grupo === grupo
              && m.item.id_viagem === `${grupo}-E${m.ordem}`
              && m.item.motorista === itens[0].motorista
              && m.item.frota === itens[0].frota)
            && ordens.has(1) && ordens.has(2);
          if (!consistente) {
            throw apiError('Lançamento de 2 entregas inconsistente: confira entrega 1 e entrega 2 e lance de novo.', 'INVALID_INPUT');
          }
        }

        // Idempotencia do marcador [CICLO:id]: correcao da fila nao
        // pode lancar duas vezes para o mesmo ciclo (lideranca pela
        // fila + replay/outro aparelho), nem lancar se o operador ja
        // lancou normal e a conferencia ja amarrou/segurou o ciclo.
        const marcadoresCiclo = itens.map((item) =>
          window.Util.parseMarcadorCiclo(item.observacao_auditoria)).filter(Boolean);
        if (marcadoresCiclo.length) {
          const cicloIdMarcado = marcadoresCiclo[0];
          if (marcadoresCiclo.length !== itens.length ||
              marcadoresCiclo.some((id) => id !== cicloIdMarcado) || marcadores.length) {
            throw apiError('Lançamento a partir do ciclo inconsistente: todos os itens precisam do mesmo marcador [CICLO:...].', 'INVALID_INPUT');
          }
          const cicloRows = await restRequest(
            `ciclos_viagens?select=id_viagem,frota,motorista,turno,data_ref,status,inicio_carregamento,saida_rota,chegada_descarga,fim_entrega,fim_retorno,origem,destino&id_viagem=eq.${encodeURIComponent(cicloIdMarcado)}&limit=1`
          );
          const cicloMarcado = Array.isArray(cicloRows) && cicloRows.length ? cicloRows[0] : null;
          if (!cicloMarcado) {
            throw apiError('Ciclo do motorista não encontrado. Atualize os dados e confira a pendência.', 'NOT_FOUND');
          }
          if (String(cicloMarcado.frota || '').trim().toUpperCase() !== itens[0].frota ||
              turnKey(cicloMarcado.turno) !== turnKey(turno) ||
              String(cicloMarcado.data_ref || '') !== itens[0].data_ref) {
            throw apiError('Ciclo diverge da frota/turno/data do lançamento. Atualize os dados e confira.', 'INVALID_INPUT');
          }
          const apontRows = await restRequest(
            `apontamentos?select=id_apontamento,id_viagem,data_hora,data_ref,hora_ref,turno,nome_lote,modelo_base,componente,qtd_enviada,motorista,frota,status,observacao_auditoria&data_ref=eq.${encodeURIComponent(itens[0].data_ref)}&turno=eq.${encodeURIComponent(turno)}&frota=eq.${encodeURIComponent(itens[0].frota)}&limit=1000`
          );
          const apontamentos = Array.isArray(apontRows) ? apontRows : [];
          const idsPayload = new Set(itens.map((i) => i.id_apontamento));
          const jaLancadosCiclo = apontamentos.filter((r) =>
            String(r.status || '').toUpperCase() !== 'ESTORNADO' &&
            window.Util.parseMarcadorCiclo(r) === cicloIdMarcado);
          const replayIdentico = jaLancadosCiclo.length === itens.length &&
            jaLancadosCiclo.every((r) => idsPayload.has(String(r.id_apontamento)));
          if (jaLancadosCiclo.length && !replayIdentico) {
            // Replay com IDs novos do mesmo ciclo: sucesso
            // idempotente sem lancar material de novo.
            return {
              ok: true, jaGravada: true,
              mensagem: 'Viagem já estava corrigida — nenhuma viagem nova foi criada.'
            };
          }
          if (!replayIdentico) {
            const registrosConf = apontamentos.map((r) => ({
              ID_Apontamento: r.id_apontamento, ID_Viagem: r.id_viagem,
              DataHora: r.data_hora, Data_Ref: r.data_ref, Hora_Ref: r.hora_ref,
              Turno: r.turno, Nome_Lote: r.nome_lote, Modelo_Base: r.modelo_base,
              Componente: r.componente, Qtd_Enviada: r.qtd_enviada,
              Motorista: r.motorista, Frota: r.frota, Status: r.status,
              Observacao_Auditoria: r.observacao_auditoria
            }));
            const leituraCorrecoesMarcado = await lerConfigFrotaChave('correcoes_conferencia');
            const registrosConfComCorrecoes = window.Util.registrosComCorrecoes(
              registrosConf,
              window.Util.normalizarCorrecoes(
                parseConfigFrotaValor('correcoes_conferencia', leituraCorrecoesMarcado.valorRaw, [])));
            const conf = window.Util.conferirViagens(registrosConfComCorrecoes, [cicloMarcado], {
              targetDate: itens[0].data_ref, targetShift: turno,
              toleranciaCicloEmCursoMs: 0
            });
            const pendente = (conf.pendencias || []).some((pend) =>
              pend.tipo === 'ciclo_sem_lancamento' && pend.cicloId === cicloIdMarcado);
            if (!pendente) {
              const jaAmarrado = (conf.pares || []).some((par) =>
                  par.ciclo && par.ciclo.id === cicloIdMarcado) ||
                (conf.aguardando || []).some((a) => a.ciclo && a.ciclo.id === cicloIdMarcado);
              if (jaAmarrado) {
                return {
                  ok: true, jaGravada: true,
                  mensagem: 'Viagem já estava corrigida — nenhuma viagem nova foi criada.'
                };
              }
              throw apiError('Este ciclo não está pendente de correção. Atualize os dados e confira a fila.', 'DUPLICATE_CYCLE_LAUNCH');
            }
          }
        }

        // Existência prévia: estornado não ressuscita; já gravado
        // idêntico é replay idempotente (fila/rede), não sobrescrita.
        const existentesRows = await restRequest(
          `apontamentos?select=id_apontamento,status,nome_lote,modelo_base,componente,qtd_enviada,motorista,observacao_auditoria&id_apontamento=in.(${itens.map((i) => encodeURIComponent(i.id_apontamento)).join(',')})`
        );
        const existentes = new Map(
          (Array.isArray(existentesRows) ? existentesRows : []).map((r) => [String(r.id_apontamento), r])
        );
        const novos = [];
        for (const item of itens) {
          const existente = existentes.get(item.id_apontamento);
          if (!existente) { novos.push(item); continue; }
          if (String(existente.status || '').toUpperCase() === 'ESTORNADO') {
            throw apiError(
              'Este lançamento já foi estornado e não pode ser recriado. Lance uma nova viagem.',
              'INVALID_INPUT'
            );
          }
          const marcadorExistente = window.Util.parseMarcadorMotoristaId(existente);
          const identidadeIdentica = (!marcadorExistente && !marcadorMotoristaId) ||
            (marcadorExistente && marcadorMotoristaId &&
              marcadorExistente.matricula === marcadorMotoristaId.matricula &&
              marcadorExistente.turnoChave === marcadorMotoristaId.turnoChave &&
              window.Util.normNomeChave(existente.motorista) ===
                window.Util.normNomeChave(item.motorista));
          const identico = identidadeIdentica && window.Util.mesmoLoteCanonico(
              existente.modelo_base, existente.nome_lote, item.modelo_base, item.nome_lote)
            && window.Util.normNomeChave(existente.componente) === window.Util.normNomeChave(item.componente)
            && Number(existente.qtd_enviada) === item.qtd_enviada;
          if (!identico) {
            throw apiError('ID de apontamento já utilizado com outros dados. Lance uma nova viagem.', 'INVALID_INPUT');
          }
        }
        if (!novos.length) {
          return { ok: true, jaGravada: true, mensagem: 'Viagem já estava gravada.' };
        }

        // Marcador presente também confere com o cadastro real:
        // matrícula precisa ser de um usuário MOTORISTA ativo, do
        // turno do lançamento (ou TODOS), com o mesmo nome completo
        // gravado. Replay idêntico já gravado retornou acima, sem
        // depender do cadastro atual. Divergência não grava nem
        // troca o motorista — gestão corrige em Cadastros.
        if (marcadorMotoristaId) {
          const usuarioRows = await restRequest(
            `usuarios?select=${USUARIO_SELECT_SEM_PIN}&matricula=eq.${encodeURIComponent(marcadorMotoristaId.matricula)}&limit=2`
          );
          const usuariosMarcador = Array.isArray(usuarioRows) ? usuarioRows : [];
          if (usuariosMarcador.length !== 1) {
            throw apiError(
              `Cadastro do motorista divergente: matrícula ${marcadorMotoristaId.matricula} não encontrada como usuário único. Peça à liderança para corrigir em Cadastros antes de gravar.`,
              'INVALID_INPUT'
            );
          }
          const usuarioMotorista = mapUserRow(usuariosMarcador[0]);
          const turnoUsuario = turnKey(usuarioMotorista.Turno_Vinculado);
          if (String(usuarioMotorista.Perfil).toUpperCase() !== 'MOTORISTA' ||
              String(usuarioMotorista.Ativo).toUpperCase() !== 'SIM' ||
              (turnoUsuario !== 'TODOS' && turnoUsuario !== 'ALL' &&
                turnoUsuario !== marcadorMotoristaId.turnoChave)) {
            throw apiError(
              `Cadastro do motorista divergente: matrícula ${marcadorMotoristaId.matricula} não é de motorista ativo do ${turno}. Peça à liderança para corrigir em Cadastros antes de gravar.`,
              'INVALID_INPUT'
            );
          }
          if (novos.some((item) =>
              window.Util.normNomeChave(item.motorista) !==
                window.Util.normNomeChave(usuarioMotorista.Nome))) {
            throw apiError(
              `Cadastro do motorista divergente: nome gravado não confere com o usuário da matrícula ${marcadorMotoristaId.matricula} (${usuarioMotorista.Nome}). Peça à liderança para corrigir em Cadastros antes de gravar.`,
              'INVALID_INPUT'
            );
          }
        }

        // Lote ativo + catálogo/meta por (lote, modelo, componente),
        // somando os itens novos da própria viagem.
        const grupos = new Map();
        for (const item of novos) {
          if (item.modelo_base === 'SA2/SA6') {
            throw apiError('Modelo legado SA2/SA6 não recebe lançamento novo: escolha SA2 ou SA6.', 'INVALID_INPUT');
          }
          // Grupo pela chave canônica: itens do mesmo lote em
          // grafias diferentes somam no mesmo teto (pacote 4).
          const key = window.Util.chaveComponenteLote(item.modelo_base, item.nome_lote, item.componente);
          if (!grupos.has(key)) grupos.set(key, { item, total: 0 });
          grupos.get(key).total += item.qtd_enviada;
        }
        for (const { item, total } of grupos.values()) {
          const lote = await fetchLoteAtivo(item.nome_lote, item.modelo_base);
          if (!lote) {
            throw apiError(
              `Lote "${item.nome_lote}" (${item.modelo_base}) não está ativo ou não foi encontrado.`,
              'NOT_FOUND'
            );
          }
          item.nome_lote = String(lote.nome_lote || item.nome_lote).trim();
          await assertLoteExpedicao(item.modelo_base, item.nome_lote);
          const { componente: compCatalog } = await fetchComponenteCatalogo(item.modelo_base, item.componente);
          item.componente = compCatalog.Nome;
          await assertLoteNaoFinalizado(item.modelo_base, item.nome_lote);
          await assertMaterialNaoFinalizado(item.modelo_base, item.nome_lote, compCatalog.Nome);
          const meta = Number(compCatalog.Meta) || 0;
          if (meta > 0) {
            const enviadoAtual = await fetchEnviadoTotal(item.nome_lote, item.modelo_base, compCatalog.Nome);
            if (enviadoAtual + total > meta) {
              throw apiError(
                `Quantidade (${enviadoAtual + total}) ultrapassa a meta do lote ${item.nome_lote} · ${compCatalog.Nome} (${meta} paletes). Saldo pendente: ${Math.max(0, meta - enviadoAtual)}.`,
                'INVALID_INPUT'
              );
            }
          }
        }
        // Nome/componente oficiais do catálogo em todos os itens novos.
        for (const item of novos) {
          const grupo = [...grupos.values()].find(({ item: ref }) =>
            window.Util.chaveComponenteLote(ref.modelo_base, ref.nome_lote, ref.componente)
              === window.Util.chaveComponenteLote(item.modelo_base, item.nome_lote, item.componente));
          if (grupo) {
            item.nome_lote = grupo.item.nome_lote;
            item.componente = grupo.item.componente;
          }
        }

        await restRequest('apontamentos?on_conflict=id_apontamento', {
          method: 'POST',
          headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
          body: novos
        });
        mirrorToSheets(payload);
        return { ok: true };
      }

      if (payload.action === 'editar_apontamento') {
        assertPermission(
          session, () => podeOperacao,
          'Apenas Operador, Liderança, Suporte ou Admin Geral podem editar lançamento.'
        );
        const idApontamento = assertTextoObrigatorio(payload.ID_Apontamento, 'O ID do apontamento');
        const existente = await fetchApontamento(idApontamento);
        if (!existente) throw apiError('Lançamento não encontrado.', 'NOT_FOUND');
        assertApontamentoDoTurno(existente);
        if (window.Util.isCorrecaoConferencia(existente)) {
          throw apiError('Correção de viagem não é editável: ela não tem material. Para desfazer, estorne a correção.', 'INVALID_INPUT');
        }
        if (String(existente.status || '').toUpperCase() === 'ESTORNADO') {
          throw apiError('Lançamento estornado não pode ser editado. Lance uma nova viagem.', 'INVALID_INPUT');
        }
        if (window.Util.parseMarcadorCiclo(existente)) {
          assertPermission(
            session, () => isLeader || isSupport || isAdmin,
            'Editar lançamento de correção da fila é só para Liderança, Suporte ou Admin Geral.'
          );
        }
        const nomeLote = assertTextoObrigatorio(payload.Nome_Lote, 'O lote');
        const modeloBase = window.Util.normalizarModeloBase(
          assertTextoObrigatorio(payload.Modelo_Base, 'O modelo'));
        if (modeloBase === 'SA2/SA6') {
          throw apiError('Modelo legado SA2/SA6 não recebe lançamento: escolha SA2 ou SA6.', 'INVALID_INPUT');
        }
        const componente = assertTextoObrigatorio(payload.Componente, 'O componente');
        const qtd = assertQuantidadeInteiraPositiva(payload.Qtd_Enviada, 'A quantidade enviada');
        const motorista = assertTextoObrigatorio(payload.Motorista, 'O motorista').toUpperCase();
        const frota = assertTextoObrigatorio(payload.Frota, 'A frota').toUpperCase();
        // Marcador de identidade preservado na edição: trocar o
        // nome mantendo a matrícula antiga creditaria a pessoa
        // errada. Troca de motorista é estornar + lançar nova.
        if (window.Util.parseMarcadorMotoristaId(existente) &&
            window.Util.normNomeChave(motorista) !==
              window.Util.normNomeChave(existente.motorista)) {
          throw apiError(
            'Este lançamento já tem identidade do motorista gravada. Para trocar de motorista, estorne e lance uma nova viagem.',
            'INVALID_INPUT'
          );
        }

        const lote = await fetchLoteAtivo(nomeLote, modeloBase);
        if (!lote) {
          throw apiError(`Lote "${nomeLote}" (${modeloBase}) não está ativo ou não foi encontrado.`, 'NOT_FOUND');
        }
        await assertLoteExpedicao(modeloBase, String(lote.nome_lote || nomeLote));
        const { componente: compCatalog } = await fetchComponenteCatalogo(modeloBase, componente);
        await assertLoteNaoFinalizado(modeloBase, String(lote.nome_lote || nomeLote));
        await assertMaterialNaoFinalizado(modeloBase, String(lote.nome_lote || nomeLote), compCatalog.Nome);
        const meta = Number(compCatalog.Meta) || 0;
        if (meta > 0) {
          const enviadoOutros = await fetchEnviadoTotal(
            String(lote.nome_lote || nomeLote), modeloBase, compCatalog.Nome, idApontamento
          );
          // Teto = meta; só no MESMO lote+componente o total já
          // enviado acima da meta não trava edição para baixo.
          // Mover para outro lote/componente respeita a meta do
          // destino (antes a qtd antiga inflava o teto do destino).
          const mesmoDestino = window.Util.chaveComponenteLote(
              existente.modelo_base, existente.nome_lote, existente.componente)
            === window.Util.chaveComponenteLote(modeloBase, lote.nome_lote || nomeLote, compCatalog.Nome);
          const teto = mesmoDestino
            ? Math.max(meta, enviadoOutros + (Number(existente.qtd_enviada) || 0))
            : meta;
          if (enviadoOutros + qtd > teto) {
            throw apiError(
              `Quantidade (${enviadoOutros + qtd}) ultrapassa a meta do lote (${meta} paletes).`,
              'INVALID_INPUT'
            );
          }
        }

        const updated = await restRequest(
          `apontamentos?id_apontamento=eq.${encodeURIComponent(idApontamento)}&status=neq.ESTORNADO`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: {
              nome_lote: String(lote.nome_lote || nomeLote).trim(),
              modelo_base: modeloBase,
              componente: compCatalog.Nome,
              qtd_enviada: qtd,
              motorista,
              frota,
              observacao_auditoria: window.Util.preservarMarcadoresAuditoria(existente.observacao_auditoria, `Editado por ${session.Nome} (${session.Matricula}) em ${window.Util.formatarDataHora(new Date())}`)
            }
          }
        );
        assertLinhasAfetadas(updated, 'Lançamento estornado ou não encontrado. Lance uma nova viagem.');
        mirrorToSheets(payload);
        return { ok: true };
      }

      if (['reverse', 'estornar_apontamento'].includes(payload.action)) {
        assertPermission(
          session, () => podeOperacao,
          'Apenas Operador, Liderança, Suporte ou Admin Geral podem estornar lançamento.'
        );
        const idApontamento = assertTextoObrigatorio(payload.ID_Apontamento, 'O ID do apontamento');
        const motivo = assertTextoObrigatorio(payload.Motivo_Estorno, 'O motivo do estorno');
        // Correção de conferência mora em config_frota, não em
        // apontamentos: estornar marca a correção, sem tocar banco
        // de material. Só Suporte/Liderança/Admin.
        if (idApontamento.startsWith('CORR-')) {
          assertPermission(
            session, () => isLeader || isSupport || isAdmin,
            'Estornar correção de viagem é só para Suporte, Liderança ou Admin Geral.'
          );
          const resultadoEstorno = await atualizarCorrecoesConfig((atual) => {
            const alvo = atual.find((c) => String(c.id) === idApontamento);
            if (!alvo) throw apiError('Correção não encontrada.', 'NOT_FOUND');
            if (!isAdmin && turnKey(alvo.turno) !== turnKey(session.Turno_Vinculado)) {
              throw apiError('Você só pode estornar correção do seu próprio turno.', 'FORBIDDEN');
            }
            if (String(alvo.status || '').toUpperCase() === 'ESTORNADO') {
              return {
                gravar: false,
                resultado: { jaEstornado: true, mensagem: 'Correção já estava estornada.' }
              };
            }
            const lista = atual.map((c) => (String(c.id) === idApontamento ? {
              ...c,
              status: 'ESTORNADO',
              motivoEstorno: motivo,
              estornadoPor: String(session.Nome || '').trim(),
              estornadoEm: window.Util.formatarDataHora(new Date())
            } : c));
            return { valor: lista, resultado: { mensagem: 'Correção estornada.' } };
          });
          return { ok: true, ...resultadoEstorno };
        }
        const existente = await fetchApontamento(idApontamento);
        if (!existente) throw apiError('Lançamento não encontrado.', 'NOT_FOUND');
        assertApontamentoDoTurno(existente);
        if (String(existente.status || '').toUpperCase() === 'ESTORNADO') {
          return { ok: true, jaEstornado: true, mensagem: 'Lançamento já estava estornado.' };
        }
        const updated = await restRequest(
          `apontamentos?id_apontamento=eq.${encodeURIComponent(idApontamento)}&status=neq.ESTORNADO`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: {
              status: 'ESTORNADO',
              motivo_estorno: motivo,
              observacao_auditoria: window.Util.preservarMarcadoresAuditoria(existente.observacao_auditoria, `Estornado por ${session.Nome} (${session.Matricula}) em ${window.Util.formatarDataHora(new Date())}`)
            }
          }
        );
        if (!Array.isArray(updated) || !updated.length) {
          return { ok: true, jaEstornado: true, mensagem: 'Lançamento já estava estornado.' };
        }
        mirrorToSheets(payload);
        return { ok: true };
      }

      // Finalizar/reabrir lote (Eric 14/12 18:47): config_frota
      // chave lotes_finalizados, sem migracao e sem criar viagem/
      // palete. So Lideranca/Suporte/Admin; idempotente (toque
      // duplo/replay da fila nao duplica nem erra).
      if (['finalizar_lote', 'reabrir_lote'].includes(payload.action)) {
        assertPermission(
          session, () => isLeader || isSupport || isAdmin,
          'Finalizar lote e so para Lideranca, Suporte ou Admin Geral.'
        );
        const canonico = window.Util.normalizarLote(
          payload.Modelo_Base, assertTextoObrigatorio(payload.Nome_Lote, 'O lote')
        );
        if (!canonico) throw apiError('Informe o modelo e o codigo do lote.', 'INVALID_INPUT');
        const turnoFinalizarLote = assertTurnoDaSessao(session, payload.Turno);
        // CAS (pacote 5): finalizar/reabrir reaplica sobre a lista
        // fresca; leitura com erro aborta em vez de gravar [].
        const resultado = await atualizarConfigFrota('lotes_finalizados', [], (atualBruto) => {
          const listaFin = window.Util.normalizarLotesFinalizados(
            Array.isArray(atualBruto) ? atualBruto : []);
          const r = payload.action === 'finalizar_lote'
            ? window.Util.mesclarLoteFinalizado(listaFin, {
              modelo: canonico.modeloBase,
              nome: canonico.nome,
              turno: turnoFinalizarLote,
              finalizadoPor: String(session.Nome || ''),
              matriculaFinalizadoPor: String(session.Matricula || ''),
              finalizadoEm: new Date().toISOString(),
              saldoRestante: Math.max(0, Number(payload.Saldo_Restante) || 0)
            })
            : (() => {
              const existenteFin = listaFin.find((f) =>
                window.Util.chaveLote(f.modelo, f.nome) ===
                window.Util.chaveLote(canonico.modeloBase, canonico.nome));
              if (existenteFin && !isAdmin && turnKey(existenteFin.turno) &&
                  turnKey(existenteFin.turno) !== turnKey(session.Turno_Vinculado)) {
                throw apiError('Você só pode reabrir lote finalizado do seu próprio turno.', 'FORBIDDEN');
              }
              return window.Util.removerLoteFinalizado(listaFin, canonico.modeloBase, canonico.nome);
            })();
          const mudou = payload.action === 'finalizar_lote' ? r.adicionado : r.removido;
          return {
            valor: r.lista.slice(-500),
            gravar: Boolean(mudou),
            resultado: r
          };
        });
        return {
          ok: true,
          lotes_finalizados: resultado.lista,
          mensagem: payload.action === 'finalizar_lote'
            ? `Lote ${canonico.nome} finalizado. Saldo restante nao vira viagem.`
            : `Lote ${canonico.nome} reaberto.`
        };
      }

      // Finalizar material por componente (Eric 15/12 18:43):
      // qualquer lote/componente, sem finalizar o lote inteiro.
      // CAS, sem apagar dado: grava materiais_finalizados e a
      // leitura completa so esse componente ate a meta, fora de
      // cobranca/divergencia, sem viagem/palete KPI. Reabrir desfaz.
      if (['finalizar_material', 'reabrir_material'].includes(payload.action)) {
        assertPermission(
          session, () => isLeader || isSupport || isAdmin || isEstoquista,
          'Finalizar material e so para Lideranca, Suporte, Admin Geral ou Estoquista.'
        );
        const canonicoMat = window.Util.normalizarLote(
          payload.Modelo_Base, assertTextoObrigatorio(payload.Nome_Lote, 'O lote')
        );
        if (!canonicoMat) throw apiError('Informe o modelo e o codigo do lote.', 'INVALID_INPUT');
        const componenteMat = assertTextoObrigatorio(payload.Componente, 'O material');
        const turnoAtualMat = assertTurnoDaSessao(session, payload.Turno);
        const turnoOrigemMat = normalizeShiftForSql(payload.Turno_Origem) || turnoAtualMat;
        const resultadoMat = await atualizarConfigFrota('materiais_finalizados', [], (atualBruto) => {
          const listaMat = window.Util.normalizarMateriaisFinalizados(
            Array.isArray(atualBruto) ? atualBruto : []);
          const existenteMat = listaMat.find((f) =>
            window.Util.chaveComponenteLote(f.modelo, f.nome, f.componente) ===
            window.Util.chaveComponenteLote(canonicoMat.modeloBase, canonicoMat.nome, componenteMat));
          const r = payload.action === 'finalizar_material'
            ? window.Util.mesclarMaterialFinalizado(listaMat, {
              modelo: canonicoMat.modeloBase,
              nome: canonicoMat.nome,
              componente: componenteMat,
              turno: turnoAtualMat,
              turnoOrigem: turnoOrigemMat,
              finalizadoPor: String(session.Nome || ''),
              matriculaFinalizadoPor: String(session.Matricula || ''),
              finalizadoEm: new Date().toISOString(),
              saldoRestante: Math.max(0, Number(payload.Saldo_Restante) || 0),
              emEstoque: Number(payload.Em_Estoque) || 0
            })
            : window.Util.removerMaterialFinalizado(
              listaMat, canonicoMat.modeloBase, canonicoMat.nome, componenteMat);
          const mudou = payload.action === 'finalizar_material' ? r.adicionado : r.removido;
          return { valor: r.lista.slice(-1000), gravar: Boolean(mudou), resultado: r };
        });
        return {
          ok: true,
          materiais_finalizados: resultadoMat.lista,
          mensagem: payload.action === 'finalizar_material'
            ? `Material finalizado: ${canonicoMat.nome} · ${componenteMat}. Lote segue aberto; nao gera viagem nem cobranca.`
            : `Material reaberto: ${canonicoMat.nome} · ${componenteMat}.`
        };
      }

      if (['salvar_lote', 'criar_lote'].includes(payload.action)) {
        // Separacao estoque x expedicao (Eric 16/12): Tipo_Lote
        // ESTOQUE = lote unico do estoque (fora de Operacao/
        // relatorio); sem tipo/legado = EXPEDICAO (piso). Estoquista
        // so gera lote do estoque; operador so expedicao; gestao
        // gera os dois. Codigo modelo+numero unico entre os tipos
        // (apontamento/entrada/saldo nao tem coluna de tipo).
        const tipoLote = String(payload.Tipo_Lote || payload.Origem_Lote || 'EXPEDICAO')
          .trim().toUpperCase() === 'ESTOQUE' ? 'ESTOQUE' : 'EXPEDICAO';
        assertPermission(
          session,
          () => tipoLote === 'ESTOQUE'
            ? (isAdmin || isLeader || isSupport || isEstoquista)
            : podeOperacao,
          tipoLote === 'ESTOQUE'
            ? 'Apenas Estoquista, Liderança, Suporte ou Admin Geral podem gerar lote do estoque.'
            : 'Apenas Operador, Liderança, Suporte ou Admin Geral podem criar lote.'
        );
        const idLote = assertTextoObrigatorio(payload.ID_Lote, 'O ID do lote');
        const canonico = window.Util.normalizarLote(
          payload.Modelo_Base, assertTextoObrigatorio(payload.Nome_Lote, 'O código do lote')
        );
        if (!canonico) {
          throw apiError('Informe o modelo e o código do lote (ex.: EQE 540).', 'INVALID_INPUT');
        }
        const nomeLote = canonico.nome;
        const modeloBase = canonico.modeloBase;
        const turnoVinculado = assertTurnoDaSessao(session, payload.Turno_Vinculado);
        await assertShiftOpenForOperator(session, turnoVinculado, true);

        const modelRows = await restRequest(
          `modelos?select=modelo_base&modelo_base=ilike.${encodeURIComponent(modeloBase)}&limit=1`
        );
        if (!Array.isArray(modelRows) || !modelRows.length) {
          throw apiError(`Modelo "${modeloBase}" não encontrado no catálogo oficial do banco.`, 'NOT_FOUND');
        }

        // Marca estoque lida do banco (fail-closed): sem ela nao da
        // para saber o tipo do codigo e criar as cegas misturaria.
        const leituraEstoque = await lerConfigFrotaChave('lotes_estoque');
        const lotesEstoque = window.Util.normalizarLotesEstoque(
          parseConfigFrotaValor('lotes_estoque', leituraEstoque.valorRaw, []));
        const marcaEstoque = lotesEstoque.find((f) =>
          window.Util.chaveLote(f.modelo, f.nome) ===
          window.Util.chaveLote(modeloBase, nomeLote)) || null;

        const porIdRows = await restRequest(
          `lotes?select=*&id_lote=eq.${encodeURIComponent(idLote)}&limit=1`
        );
        const porId = Array.isArray(porIdRows) && porIdRows.length ? porIdRows[0] : null;
        if (porId) {
          const mesmoLote = window.Util.mesmoLoteCanonico(
            porId.modelo_base, porId.nome_lote, modeloBase, nomeLote
          );
          if (!mesmoLote) {
            throw apiError('ID de lote já utilizado com outros dados.', 'INVALID_INPUT');
          }
          if (String(porId.ativo || 'SIM').toUpperCase() !== 'SIM') {
            throw apiError('Este lote foi excluído/inativado e não pode ser recriado com o mesmo ID.', 'INVALID_INPUT');
          }
          if ((tipoLote === 'ESTOQUE') !== Boolean(marcaEstoque)) {
            throw apiError(tipoLote === 'ESTOQUE'
              ? `Lote ${window.Util.rotuloLote(modeloBase, nomeLote)} já existe como expedição da operação — use outro código para o estoque.`
              : `Lote ${window.Util.rotuloLote(modeloBase, nomeLote)} é lote único do estoque — use outro código para a expedição.`,
            'INVALID_INPUT');
          }
          return { ok: true, jaGravado: true, tipoLote, mensagem: 'Lote já estava gravado.' };
        }
        const duplicado = await fetchLoteAtivo(nomeLote, modeloBase);
        if (duplicado) {
          if ((tipoLote === 'ESTOQUE') !== Boolean(marcaEstoque)) {
            throw apiError(tipoLote === 'ESTOQUE'
              ? `Lote ${window.Util.rotuloLote(modeloBase, nomeLote)} já existe como expedição da operação — use outro código para o estoque.`
              : `Lote ${window.Util.rotuloLote(modeloBase, nomeLote)} é lote único do estoque — use outro código para a expedição.`,
            'INVALID_INPUT');
          }
          // Mesmo MODELO+CÓDIGO já ativo (inclusive grafia antiga):
          // reaproveita o existente, nunca cria o segundo.
          return {
            ok: true, jaGravado: true, duplicado: true, tipoLote,
            lote: mapLotRow(duplicado),
            mensagem: `Lote ${window.Util.rotuloLote(modeloBase, nomeLote)} já estava ativo — reaproveitado.`
          };
        }
        if (tipoLote === 'EXPEDICAO' && marcaEstoque) {
          // Marca sem linha em lotes: geracao do estoque em curso/
          // interrompida. Fail-closed: expedicao nao toma o codigo.
          throw apiError(
            `Lote ${window.Util.rotuloLote(modeloBase, nomeLote)} está reservado como lote único do estoque — use outro código para a expedição.`,
            'INVALID_INPUT');
        }
        if (tipoLote === 'ESTOQUE' && !marcaEstoque) {
          // Marca ANTES da linha: se cair entre marca e insert, o
          // replay com o mesmo ID completa; nunca nasce lote do
          // estoque sem marca vazando para Operacao/relatorio.
          await atualizarConfigFrota('lotes_estoque', [], (atualBruto) => {
            const r = window.Util.mesclarLoteEstoque(
              Array.isArray(atualBruto) ? atualBruto : [], {
                modelo: modeloBase,
                nome: nomeLote,
                idLote,
                turno: turnoVinculado,
                criadoPor: String(session.Nome || ''),
                matriculaCriadoPor: String(session.Matricula || ''),
                criadoEm: new Date().toISOString()
              });
            return { valor: r.lista.slice(-1000), gravar: r.adicionado, resultado: r };
          });
        }

        await restRequest('lotes', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: {
            id_lote: idLote,
            nome_lote: nomeLote,
            modelo_base: modeloBase,
            turno_vinculado: turnoVinculado,
            ativo: 'SIM',
            data_criacao: assertTimestampValido(payload.Data_Criacao || new Date().toISOString(), 'A data de criação do lote')
          }
        });
        mirrorToSheets(payload);
        return { ok: true, tipoLote };
      }

      if (['excluir_lote', 'deletar_lote'].includes(payload.action)) {
        assertPermission(
          session, () => podeOperacao,
          'Apenas Operador, Liderança, Suporte ou Admin Geral podem excluir lote.'
        );
        await assertShiftOpenForOperator(session, session.Turno_Vinculado || session.Turno, true);
        let lote = null;
        if (payload.ID_Lote) {
          const rows = await restRequest(
            `lotes?select=*&id_lote=eq.${encodeURIComponent(String(payload.ID_Lote))}&limit=1`
          );
          lote = Array.isArray(rows) && rows.length ? rows[0] : null;
        } else {
          const nomeLote = assertTextoObrigatorio(payload.Nome_Lote, 'O nome do lote');
          const modeloBase = assertTextoObrigatorio(payload.Modelo_Base, 'O modelo do lote');
          lote = await fetchLoteAtivo(nomeLote, modeloBase);
        }
        if (!lote) throw apiError('Lote não encontrado.', 'NOT_FOUND');
        // Identidade canônica (pacote 6 auditoria): grafia variante
        // ("560" × "EQE 560") é o MESMO lote — excluir só a linha do
        // ID deixava a variante viva e os registros dela órfãos.
        // Busca todas as linhas do modelo (paginado, fail-closed) e
        // trata o conjunto canônico como um lote só.
        const modeloLote = window.Util.normalizarModeloBase(lote.modelo_base);
        const linhasModelo = assertLeituraCompleta(await restRequestPaginado(
          `lotes?select=*&modelo_base=ilike.${encodeURIComponent(modeloLote)}&order=id_lote.asc`,
          { pagina: 500, teto: 5000 }
        ), 'Lotes do modelo');
        const variantes = (Array.isArray(linhasModelo) ? linhasModelo : []).filter((row) =>
          window.Util.mesmoLoteCanonico(row.modelo_base, row.nome_lote, lote.modelo_base, lote.nome_lote));
        const conjunto = variantes.length ? variantes : [lote];
        if (!isAdmin && conjunto.some(
          (row) => turnKey(row.turno_vinculado) !== turnKey(session.Turno_Vinculado))) {
          throw apiError('Você só pode excluir lotes do seu próprio turno.', 'FORBIDDEN');
        }
        const mesmoLote = (row) => window.Util.mesmoLoteCanonico(
          row.modelo_base, row.nome_lote, lote.modelo_base, lote.nome_lote);
        // Lançamentos ativos em QUALQUER grafia bloqueiam (antes a
        // consulta era pela grafia exata e a variante passava).
        const apontamentosModelo = assertLeituraCompleta(await restRequestPaginado(
          `apontamentos?select=id_apontamento,nome_lote,modelo_base,status&modelo_base=ilike.${encodeURIComponent(modeloLote)}&order=id_apontamento.asc`,
          { pagina: 1000, teto: 20000 }
        ), 'Apontamentos do modelo');
        const temApontamentoAtivo = (Array.isArray(apontamentosModelo) ? apontamentosModelo : [])
          .some((r) => mesmoLote(r) && String(r.status || '').toUpperCase() !== 'ESTORNADO');
        if (temApontamentoAtivo) {
          throw apiError('Este lote possui lançamentos ativos. Estorne-os antes de excluir o lote.', 'LOT_HAS_RECORDS');
        }
        // Entradas de estoque ativas também bloqueiam: excluir o lote
        // com material recebido deixava saldo órfão no pátio.
        const entradasModelo = assertLeituraCompleta(await restRequestPaginado(
          `entradas_estoque?select=id_entrada,nome_lote,modelo_base,status&modelo_base=ilike.${encodeURIComponent(modeloLote)}&order=id_entrada.asc`,
          { pagina: 1000, teto: 20000 }
        ), 'Entradas do modelo');
        const temEntradaAtiva = (Array.isArray(entradasModelo) ? entradasModelo : [])
          .some((r) => mesmoLote(r) && String(r.status || '').toUpperCase() !== 'ESTORNADO');
        if (temEntradaAtiva) {
          throw apiError('Este lote possui entradas de estoque ativas. Estorne-as antes de excluir o lote.', 'LOT_HAS_RECORDS');
        }
        // Saldo residual (recebido/enviado/estoque) em qualquer grafia
        // também bloqueia, mesmo sem entrada ativa localizada.
        const saldoModelo = assertLeituraCompleta(await restRequestPaginado(
          `estoque_saldo?select=*&modelo_base=ilike.${encodeURIComponent(modeloLote)}&order=id.asc`,
          { pagina: 1000, teto: 10000 }
        ), 'Saldo do modelo');
        const temSaldo = (Array.isArray(saldoModelo) ? saldoModelo : [])
          .filter(mesmoLote)
          .some((r) => (Number(r.entrado_total) || 0) > 0
            || (Number(r.enviado_total) || 0) > 0
            || (Number(r.em_estoque) || 0) > 0);
        if (temSaldo) {
          throw apiError('Este lote ainda tem saldo de estoque. Zere/estorne o material antes de excluir o lote.', 'LOT_HAS_RECORDS');
        }
        for (const row of conjunto) {
          const deleted = await restRequest(
            `lotes?id_lote=eq.${encodeURIComponent(String(row.id_lote))}`,
            { method: 'DELETE', headers: { Prefer: 'return=representation' } }
          );
          assertLinhasAfetadas(deleted, 'Lote não encontrado.');
        }
        // Lote do estoque excluido libera a marca, senao o codigo
        // ficaria reservado para sempre sem lote nenhum.
        await atualizarConfigFrota('lotes_estoque', [], (atualBruto) => {
          const r = window.Util.removerLoteEstoque(
            Array.isArray(atualBruto) ? atualBruto : [],
            lote.modelo_base, lote.nome_lote);
          return { valor: r.lista.slice(-1000), gravar: r.removido, resultado: r };
        });
        mirrorToSheets(payload);
        return { ok: true };
      }

      if (payload.action === 'salvar_modelo') {
        // Cadastro aberto (Eric 14/12 17:12): ADMIN_GERAL e
        // LIDER_TURNO criam modelo novo e editam componentes/metas.
        assertPermission(session, () => isAdmin || isLeader, 'Somente Admin Geral e Liderança podem cadastrar modelos e metas.');
        const existentesRows = assertLeituraCompleta(await restRequestPaginado('modelos?select=modelo_base&order=modelo_base.asc', { pagina: 200, teto: 2000 }), 'Modelos cadastrados');
        const validacao = window.Util.validarCadastroModelo(
          payload.Modelo_Base,
          payload.Componentes || [],
          Array.isArray(existentesRows) ? existentesRows : [],
          Boolean(payload.Novo)
        );
        if (!validacao.ok) throw apiError(validacao.erro, 'INVALID_INPUT');
        const c = validacao.Componentes;
        const row = {
          modelo_base: validacao.Modelo_Base,
          componente1: c[0]?.Nome || '',
          meta1: Number(c[0]?.Meta) || 0,
          componente2: c[1]?.Nome || '',
          meta2: Number(c[1]?.Meta) || 0,
          componente3: c[2]?.Nome || '',
          meta3: Number(c[2]?.Meta) || 0,
          componente4: c[3]?.Nome || '',
          meta4: Number(c[3]?.Meta) || 0,
          total_meta: validacao.Total_Meta,
          updated_at: new Date().toISOString()
        };
        await restRequest('modelos?on_conflict=modelo_base', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: row
        });
        mirrorToSheets(payload);
        return { ok: true };
      }

      if (payload.action === 'salvar_usuario') {
        assertPermission(session, () => isAdmin || isLeader);
        const original = String(payload.Matricula_Original || '').trim();
        const targetMatricula = String(payload.Matricula || '').trim();
        const targetPerfil = String(payload.Perfil || 'OPERADOR').toUpperCase();
        const targetTurno = ['ADMIN_GERAL', 'COORDENADOR'].includes(targetPerfil) ? 'TODOS' : normalizeShiftForSql(payload.Turno_Vinculado);
        const targetAtivo = String(payload.Ativo || 'SIM').toUpperCase();

        if (!ALLOWED_ROLES.includes(targetPerfil)) {
          throw apiError('Perfil de acesso inválido.', 'INVALID_INPUT');
        }
        if (!targetTurno) {
          throw apiError('Selecione o turno vinculado (A, B ou C) do cadastro.', 'INVALID_INPUT');
        }
        if (!/^[A-Za-z0-9._-]{3,30}$/.test(targetMatricula)) {
          throw apiError('Matrícula inválida.', 'INVALID_INPUT');
        }
        if (!String(payload.Nome || '').trim()) {
          throw apiError('O nome do funcionário é obrigatório.', 'INVALID_INPUT');
        }
        if (!['SIM', 'NAO'].includes(targetAtivo)) {
          throw apiError('Status do cadastro inválido.', 'INVALID_INPUT');
        }
        // PIN (item 7): a tela não recebe mais o PIN atual. PIN vazio
        // em edição = manter o atual; cadastro novo exige 4 dígitos.
        const pinInformado = String(payload.PIN === null || payload.PIN === undefined ? '' : payload.PIN).trim();
        if (pinInformado && !/^\d{4}$/.test(pinInformado)) {
          throw apiError('O PIN deve ter exatamente 4 dígitos.', 'INVALID_INPUT');
        }

        // Só ADMIN_GERAL cadastra/edita COORDENADOR (e ADMIN_GERAL).
        if (['COORDENADOR', 'ADMIN_GERAL'].includes(targetPerfil) && !isAdmin) {
          throw apiError('Somente ADMIN_GERAL pode cadastrar ou editar Coordenador.', 'FORBIDDEN');
        }
        // Cadastro existente (original na edicao/troca, alvo no cadastro
        // novo): e ele que manda na permissao, nao so o payload.
        const existingMatricula = original || targetMatricula;
        const existingRows = await restRequest(
          `usuarios?select=matricula,perfil,turno_vinculado,ativo,pin&matricula=eq.${encodeURIComponent(existingMatricula)}&limit=1`
        );
        const existingUser = Array.isArray(existingRows) && existingRows.length ? existingRows[0] : null;
        if (original && !existingUser) {
          throw apiError('Cadastro original não encontrado.', 'NOT_FOUND');
        }
        if (isLeader) {
          if (!['OPERADOR', 'SUPORTE_TURNO', 'MOTORISTA', 'ESTOQUISTA'].includes(targetPerfil) || turnKey(targetTurno) !== turnKey(session.Turno_Vinculado)) {
            throw apiError('Líder de turno só pode cadastrar ou editar OPERADOR, SUPORTE_TURNO, MOTORISTA ou ESTOQUISTA do seu próprio turno.', 'FORBIDDEN');
          }
          // Nao edita nem MOVE cadastro de outro turno (nem sequestra
          // perfil de gestao transformando em operador do seu turno).
          if (existingUser && (!['OPERADOR', 'SUPORTE_TURNO', 'MOTORISTA', 'ESTOQUISTA'].includes(String(existingUser.perfil || '').toUpperCase())
            || turnKey(existingUser.turno_vinculado) !== turnKey(session.Turno_Vinculado))) {
            throw apiError('Líder de turno só pode editar cadastros do seu próprio turno.', 'FORBIDDEN');
          }
        }
        // Ultimo ADMIN_GERAL ativo protegido: nao rebaixa nem desativa.
        if (existingUser
          && String(existingUser.perfil || '').toUpperCase() === 'ADMIN_GERAL'
          && String(existingUser.ativo || 'SIM').toUpperCase() === 'SIM'
          && (targetPerfil !== 'ADMIN_GERAL' || targetAtivo !== 'SIM')) {
          const admins = await restRequest('usuarios?select=matricula&perfil=eq.ADMIN_GERAL&ativo=eq.SIM');
          if (!Array.isArray(admins) || admins.length <= 1) {
            throw apiError('Não é possível rebaixar ou desativar o último Admin Geral ativo.', 'LAST_ADMIN');
          }
        }

        let pinFinal = pinInformado;
        if (!pinFinal) {
          const existingPin = existingUser ? String(existingUser.pin || '').trim() : '';
          if (!existingPin) {
            throw apiError('Informe um PIN de 4 dígitos para o novo cadastro.', 'INVALID_INPUT');
          }
          pinFinal = existingPin;
        }

        const row = {
          matricula: targetMatricula,
          nome: String(payload.Nome || '').trim(),
          pin: pinFinal,
          perfil: targetPerfil,
          turno_vinculado: targetTurno,
          ativo: targetAtivo
        };
        if (original && original !== targetMatricula) {
          const conflicts = await restRequest(`usuarios?select=matricula&matricula=eq.${encodeURIComponent(targetMatricula)}&limit=1`);
          if (Array.isArray(conflicts) && conflicts.length) {
            throw apiError('Matrícula já cadastrada para outro funcionário.', 'DUPLICATE_MATRICULA');
          }
          // Troca de matricula segura: PATCH na linha original (sem
          // DELETE antes do INSERT). Se o banco recusar, o cadastro
          // original continua intacto — nada se perde no meio.
          const updated = await restRequest(`usuarios?matricula=eq.${encodeURIComponent(original)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: row
          });
          assertLinhasAfetadas(updated, 'Cadastro original não encontrado.');
        } else {
          await restRequest('usuarios?on_conflict=matricula', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: row
          });
        }

        mirrorToSheets(payload);
        const allUsers = await restRequest(`usuarios?select=${USUARIO_SELECT_SEM_PIN}&order=nome.asc`);
        const mappedUsers = Array.isArray(allUsers) ? allUsers.map((row) => mapUserRow(row)) : [];
        localStorage.setItem(USER_CACHE_KEY, JSON.stringify(mappedUsers));

        return {
          ok: true,
          mensagem: 'Funcionário salvo e sincronizado.',
          users: mappedUsers,
          sessionRevoked: targetMatricula === session.Matricula && targetAtivo !== 'SIM'
        };
      }

      if (['excluir_usuario', 'deletar_usuario'].includes(payload.action)) {
        assertPermission(
          session,
          () => isAdmin || isLeader,
          'Apenas Liderança e Admin Geral podem excluir cadastros de usuários.'
        );

        const targetMatricula = String(payload.Matricula || '').trim();
        if (!targetMatricula) {
          throw apiError('Matrícula não informada para exclusão.', 'INVALID_INPUT');
        }
        if (targetMatricula === String(session.Matricula || '').trim()) {
          throw apiError('Não é permitido excluir o usuário atualmente logado.', 'FORBIDDEN');
        }

        const existingRows = await restRequest(
          `usuarios?select=matricula,perfil,turno_vinculado&matricula=eq.${encodeURIComponent(targetMatricula)}&limit=1`
        );
        const targetUser = Array.isArray(existingRows) && existingRows.length ? existingRows[0] : null;
        if (!targetUser) {
          throw apiError('Cadastro não encontrado.', 'NOT_FOUND');
        }

        if (String(targetUser.perfil || '').toUpperCase() === 'COORDENADOR' && !isAdmin) {
          throw apiError('Somente ADMIN_GERAL pode excluir cadastro de Coordenador.', 'FORBIDDEN');
        }
        if (String(targetUser.perfil || '').toUpperCase() === 'ADMIN_GERAL') {
          throw apiError(
            'Usuários com perfil ADMIN_GERAL não podem ser excluídos pelo sistema. Remoção permitida apenas direto no banco de dados.',
            'FORBIDDEN'
          );
        }

        if (isLeader && (!['OPERADOR', 'SUPORTE_TURNO', 'MOTORISTA', 'ESTOQUISTA'].includes(String(targetUser.perfil || '').toUpperCase())
          || turnKey(targetUser.turno_vinculado) !== turnKey(session.Turno_Vinculado))) {
          throw apiError('Líder de turno só pode excluir Operador, Suporte, Motorista ou Estoquista do seu próprio turno.', 'FORBIDDEN');
        }

        const deletedUser = await restRequest(`usuarios?matricula=eq.${encodeURIComponent(targetMatricula)}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=representation' }
        });
        assertLinhasAfetadas(deletedUser, 'Cadastro não encontrado.');

        const allUsers = await restRequest(`usuarios?select=${USUARIO_SELECT_SEM_PIN}&order=nome.asc`);
        const mappedUsers = Array.isArray(allUsers) ? allUsers.map((row) => mapUserRow(row)) : [];
        localStorage.setItem(USER_CACHE_KEY, JSON.stringify(mappedUsers));
        return { ok: true, mensagem: 'Cadastro excluído com sucesso.', users: mappedUsers };
      }

      if (payload.action === 'salvar_recurso') {
        assertPermission(session, () => isAdmin || isLeader);
        const tipo = String(payload.Tipo || 'MOTORISTA').toUpperCase();
        const nome = String(payload.Nome || '').normalize('NFC').trim().toUpperCase().replace(/\s+/g, ' ');
        const ativo = String(payload.Ativo || 'SIM').toUpperCase();
        const rawTurno = isLeader ? session.Turno_Vinculado : String(payload.Turno_Vinculado || '');
        const turno = turnKey(rawTurno) === 'TODOS' ? 'TODOS' : normalizeShiftForSql(rawTurno);

        if (!nome || !['MOTORISTA', 'FROTA'].includes(tipo) || !['SIM', 'NAO'].includes(ativo)) {
          throw apiError('Informe um tipo, nome e status válidos.', 'INVALID_INPUT');
        }
        if (!turno) {
          throw apiError('Selecione o turno vinculado (A, B ou C) do cadastro.', 'INVALID_INPUT');
        }

        if (payload.ID_Recurso && !String(payload.ID_Recurso).startsWith('seed-')) {
          if (isLeader) {
            const existing = await restRequest(`recursos_turno?select=turno_vinculado&id=eq.${encodeURIComponent(payload.ID_Recurso)}&limit=1`);
            if (!Array.isArray(existing) || !existing[0]
              || turnKey(existing[0].turno_vinculado) !== turnKey(session.Turno_Vinculado)) {
              throw apiError('Você só pode editar motoristas e frotas do seu próprio turno.', 'FORBIDDEN');
            }
          }
          const updatedRecurso = await restRequest(`recursos_turno?id=eq.${encodeURIComponent(payload.ID_Recurso)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: { tipo, nome, turno_vinculado: turno, ativo }
          });
          assertLinhasAfetadas(updatedRecurso, 'Cadastro de motorista/frota não encontrado.');
        } else {
          // Duplicidade pela identidade sem acento/espaco duplo:
          // 'JOÃO SILVA' nao nasce de novo como 'JOAO SILVA'.
          const candidatosDup = assertLeituraCompleta(await restRequestPaginado(
            `recursos_turno?select=id,nome&tipo=eq.${encodeURIComponent(tipo)}&turno_vinculado=eq.${encodeURIComponent(turno)}&order=id.asc`,
            { pagina: 500, teto: 5000 }
          ), 'Recursos do turno');
          const dup = (Array.isArray(candidatosDup) ? candidatosDup : [])
            .filter((r) => window.Util.normNomeChave(r.nome) === window.Util.normNomeChave(nome));
          if (dup.length) {
            await restRequest(`recursos_turno?id=eq.${encodeURIComponent(dup[0].id)}`, {
              method: 'PATCH',
              headers: { Prefer: 'return=minimal' },
              body: { ativo, nome }
            });
          } else {
            await restRequest('recursos_turno', {
              method: 'POST',
              headers: { Prefer: 'return=minimal' },
              body: { tipo, nome, turno_vinculado: turno, ativo, criado_por: String(session.Matricula || '') }
            });
          }
        }

        const allResources = await restRequest('recursos_turno?select=*&order=nome.asc');
        const mapped = Array.isArray(allResources) ? allResources.map(mapResourceRow) : [];
        localStorage.setItem(RESOURCE_CACHE_KEY, JSON.stringify(mapped));
        return { ok: true, mensagem: 'Cadastro atualizado e sincronizado.', resources: mapped };
      }

      if (payload.action === 'excluir_recurso') {
        assertPermission(session, () => isAdmin || isLeader);
        if (isLeader) {
          const existing = await restRequest(`recursos_turno?select=turno_vinculado&id=eq.${encodeURIComponent(payload.ID_Recurso)}&limit=1`);
          if (!Array.isArray(existing) || !existing[0]
            || turnKey(existing[0].turno_vinculado) !== turnKey(session.Turno_Vinculado)) {
            throw apiError('Você só pode remover cadastros do seu próprio turno.', 'FORBIDDEN');
          }
        }
        const deletedRecurso = await restRequest(`recursos_turno?id=eq.${encodeURIComponent(String(payload.ID_Recurso))}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=representation' }
        });
        assertLinhasAfetadas(deletedRecurso, 'Cadastro de motorista/frota não encontrado.');
        const allResources = await restRequest('recursos_turno?select=*&order=nome.asc');
        const mapped = Array.isArray(allResources) ? allResources.map(mapResourceRow) : [];
        localStorage.setItem(RESOURCE_CACHE_KEY, JSON.stringify(mapped));
        return { ok: true, resources: mapped };
      }

      // ---------------------------------------------------------------------
      // A3 — PASSAGEM DE TURNO REGISTRADA NO BANCO (passagens_turno)
      // A passagem sai do localStorage do aparelho e passa a viver no banco,
      // com confirmação da liderança do turno destino. Status derivado:
      // confirmado_em vazio = pendente; preenchido = concluída.
      // ---------------------------------------------------------------------
      if (payload.action === 'gerar_passagem_turno') {
        // Botão único de passagem (11/12/2026): só a liderança gera —
        // suporte, líderes e admin geral. O estoquista não gera mais.
        assertPermission(
          session,
          () => isAdmin || isLeader || isSupport,
          'Apenas Liderança, Suporte ou Admin Geral podem passar o turno.'
        );
        const dataOperacional = String(payload.Data_Operacional || '').trim();
        const turnoOrigem = normalizeShiftForSql(payload.Turno_Origem || session.Turno);
        const turnoDestino = normalizeShiftForSql(payload.Turno_Destino || '');
        const lotes = Array.isArray(payload.Lotes) ? payload.Lotes : [];
        const pendencias = Array.isArray(payload.Pendencias) ? payload.Pendencias : [];
        assertDataOperacionalJanela(dataOperacional, 'Data operacional da passagem');
        if (!turnoOrigem || !turnoDestino) {
          throw apiError('Turno de origem e de destino devem ser específicos (A, B ou C).', 'INVALID_INPUT');
        }
        if (turnKey(turnoOrigem) === turnKey(turnoDestino)) {
          throw apiError('O turno destino deve ser diferente do turno de origem.', 'INVALID_INPUT');
        }
        if (!isAdmin && turnKey(turnoOrigem) !== turnKey(session.Turno_Vinculado)) {
          throw apiError('Você só pode passar o seu próprio turno.', 'FORBIDDEN');
        }
        const actor = `${session.Nome} (${session.Matricula})`;
        if ((payload.Lotes !== undefined && !Array.isArray(payload.Lotes)) ||
            (payload.Pendencias !== undefined && !Array.isArray(payload.Pendencias)) ||
            lotes.length > 500 || pendencias.length > 500) {
          throw apiError('Foto da passagem invalida ou grande demais.', 'INVALID_INPUT');
        }
        // Uma passagem ativa por (data_operacional, turno_origem): gerar de
        // novo enquanto ha uma pendente ATUALIZA a foto (mesmo numero).
        // CAS (pacote 5 auditoria): PATCH so na linha ainda pendente e
        // com o gerado_em lido; confirmar/atualizar em outro aparelho
        // no meio nao e sobrescrito — rele e reaplica ou cria nova.
        for (let tentativa = 0; tentativa < 4; tentativa += 1) {
          const existing = await restRequest(
            `passagens_turno?select=*&data_operacional=eq.${encodeURIComponent(dataOperacional)}&turno_origem=eq.${encodeURIComponent(turnoOrigem)}&confirmado_em=is.null&order=gerado_em.desc&limit=1`
          );
          const pendente = Array.isArray(existing) && existing.length ? existing[0] : null;
          if (pendente) {
            const filtroGerado = pendente.gerado_em
              ? `&gerado_em=eq.${encodeURIComponent(String(pendente.gerado_em))}` : '';
            const updated = await restRequest(
              `passagens_turno?id=eq.${encodeURIComponent(String(pendente.id))}&confirmado_em=is.null${filtroGerado}`, {
                method: 'PATCH',
                headers: { Prefer: 'return=representation' },
                body: {
                  turno_destino: turnoDestino,
                  lotes,
                  pendencias,
                  gerado_por: actor,
                  gerado_em: new Date().toISOString()
                }
              });
            const row = Array.isArray(updated) && updated.length ? updated[0] : null;
            if (row) {
              return { ok: true, updated: true, mensagem: 'Passagem atualizada no banco.', passagem: mapPassagemTurnoRow(row) };
            }
            continue; // perdeu a corrida: rele (confirmada -> cria nova)
          }
          try {
            const created = await restRequest('passagens_turno', {
              method: 'POST',
              headers: { Prefer: 'return=representation' },
              body: {
                data_operacional: dataOperacional,
                turno_origem: turnoOrigem,
                turno_destino: turnoDestino,
                lotes,
                pendencias,
                gerado_por: actor,
                gerado_em: new Date().toISOString()
              }
            });
            const row = Array.isArray(created) && created.length ? created[0] : null;
            return { ok: true, mensagem: 'Passagem registrada no banco.', passagem: row ? mapPassagemTurnoRow(row) : null };
          } catch (err) {
            // Unique de pendente (se existir) / corrida: rele e atualiza.
            if (tentativa < 3 && /duplicate|unique/i.test(String(err.message || ''))) continue;
            throw err;
          }
        }
        const conflito = apiError('Outra pessoa esta atualizando a passagem ao mesmo tempo. Tente de novo.', 'SERVER_ERROR');
        conflito.status = 503;
        throw conflito;
      }

      if (payload.action === 'confirmar_passagem_turno') {
        assertPermission(
          session,
          () => isAdmin || isLeader || isSupport,
          'Apenas a liderança do turno destino pode confirmar o recebimento.'
        );
        const passagemId = Number(payload.ID_Passagem || payload.id);
        if (!Number.isInteger(passagemId) || passagemId <= 0) {
          throw apiError('Passagem inválida para confirmação.', 'INVALID_INPUT');
        }
        const found = await restRequest(`passagens_turno?select=*&id=eq.${passagemId}&limit=1`);
        const current = Array.isArray(found) && found.length ? found[0] : null;
        if (!current) throw apiError('Passagem não encontrada.', 'NOT_FOUND');
        if (!isAdmin && turnKey(current.turno_destino) !== turnKey(session.Turno_Vinculado)) {
          throw apiError('Você só pode confirmar passagens do seu próprio turno.', 'FORBIDDEN');
        }
        if (current.confirmado_em) {
          return { ok: true, jaConfirmada: true, mensagem: 'Recebimento ja estava confirmado.', passagem_id: passagemId };
        }
        const actor = `${session.Nome} (${session.Matricula})`;
        // CAS: so confirma se continuar pendente e com a foto lida
        // (gerado_em). Dois aparelhos confirmando: um grava, o outro
        // recebe jaConfirmada sem sobrescrever confirmado_por/em.
        const filtroGerado = current.gerado_em
          ? `&gerado_em=eq.${encodeURIComponent(String(current.gerado_em))}` : '';
        const updated = await restRequest(
          `passagens_turno?id=eq.${passagemId}&confirmado_em=is.null${filtroGerado}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: { confirmado_por: actor, confirmado_em: new Date().toISOString() }
          });
        if (Array.isArray(updated) && updated.length) {
          return { ok: true, mensagem: 'Recebimento confirmado.', passagem_id: passagemId };
        }
        const againRows = await restRequest(`passagens_turno?select=*&id=eq.${passagemId}&limit=1`);
        const again = Array.isArray(againRows) && againRows.length ? againRows[0] : null;
        if (again && again.confirmado_em) {
          return { ok: true, jaConfirmada: true, mensagem: 'Recebimento ja estava confirmado.', passagem_id: passagemId };
        }
        const conflito = apiError('A passagem foi atualizada em outro aparelho. Confira a foto nova antes de confirmar.', 'SERVER_ERROR');
        conflito.status = 503;
        throw conflito;
      }

      if (payload.action === 'gravar_relatorio_turno') {
        // A4 — relatório final gravado (relatorios_turno). Um dia operacional
        // + um turno = um relatório final; gerar de novo mostra o gravado.
        // Auditoria 11/12/2026: era `action` (indefinido) e assertPermission
        // fora da assinatura — o fechamento sempre quebrava aqui.
        assertPermission(session, () => isAdmin || isLeader || isSupport, 'Apenas Liderança, Suporte ou Admin Geral podem finalizar o turno.');
        const dataOperacional = String(payload.Data_Operacional || payload.data_operacional || '').trim();
        const chaveTurnoRelatorio = turnKey(payload.Turno || payload.turno || '');
        const resumo = String(payload.Resumo || payload.resumo || '').trim();
        assertDataOperacionalJanela(dataOperacional, 'Data operacional');
        if (!['A', 'B', 'C'].includes(chaveTurnoRelatorio)) {
          throw apiError('Selecione um turno específico antes de finalizar.', 'INVALID_INPUT');
        }
        if (!resumo) {
          throw apiError('Resumo do relatório vazio.', 'INVALID_INPUT');
        }
        const turno = assertTurnoDaSessao(session, payload.Turno || payload.turno);
        const actor = `${session.Nome} (${session.Matricula})`; // auditoria 11/12: getCurrentActor não existia
        const query = `relatorios_turno?select=*&data_operacional=eq.${encodeURIComponent(dataOperacional)}&turno=eq.${encodeURIComponent(turno)}&limit=1`;
        const existing = await restRequest(query);
        if (Array.isArray(existing) && existing.length) {
          return { ok: true, existed: true, relatorio: mapRelatorioTurnoRow(existing[0]) };
        }
        try {
          const created = await restRequest('relatorios_turno', {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: { data_operacional: dataOperacional, turno, resumo, gerado_por: actor }
          });
          const row = Array.isArray(created) && created.length ? created[0] : created;
          return { ok: true, existed: false, relatorio: mapRelatorioTurnoRow(row) };
        } catch (err) {
          // Corrida: outro aparelho gravou o mesmo (data, turno) no meio do
          // caminho — a unique do banco barrou; devolve o gravado.
          const again = await restRequest(query).catch(() => []);
          if (Array.isArray(again) && again.length) {
            return { ok: true, existed: true, relatorio: mapRelatorioTurnoRow(again[0]) };
          }
          throw err;
        }
      }

      throw apiError(`Ação desconhecida: ${payload.action}`, 'INVALID_ACTION');
    } catch (error) {
      if (isAuthorizationError(error)) throw error;
      throw translateSupabaseError(error);
    }
  }

  // ---- Fila offline (item 5, revisão 11/12/2026) ----
  // Falha definitiva (validação/permissão/não encontrado) NÃO some
  // em silêncio e NÃO fica presa desligando o payload direto:
  // o item fica na fila marcado com _queueError/_queueErrorCode/
  // _queueErrorEm, sai do caminho de retry e do payload direto
  // (refreshTableSlice só considera itens sem erro), e cada falha
  // emite CustomEvent 'byd:fila-offline-erro' no window com detail:
  // { action, code, message, itemId, queuedBy, em, bestEffort,
  //   descartado, mantidoNaFila, totalErros }
  // A UI lê com DB.getQueueErrors() e dispensa com
  // DB.clearQueueErrors() depois de avisar o usuário.
  const QUEUE_DEFINITIVE_CODES = [
    'INVALID_ACTION', 'NOT_FOUND', 'INVALID_INPUT', 'DUPLICATE_MATRICULA',
    'SHIFT_CLOSED', 'FORBIDDEN', 'LOT_HAS_RECORDS', 'DUPLICATE_CYCLE_LAUNCH',
    'LAST_ADMIN'
  ];

  // Transitório = vale tentar de novo depois, na mesma ordem: rede,
  // timeout, 429 (rate limit) e 5xx do servidor. O resto ou é
  // definitivo (marca e avisa) ou autorização (para e propaga).
  function isTransientQueueError(error) {
    if (!error) return false;
    if (error.code === 'NETWORK_ERROR') return true;
    const status = Number(error.status) || 0;
    return status === 429 || status >= 500;
  }

  // Item veneno (pacote 3 auditoria): 4xx de validação/payload
  // (400/404/409/422...) nunca passa no retry — marca definitivo,
  // avisa e a fila segue nos independentes, em vez de travar tudo
  // atrás dele. 401/403 (sessão/permissão do aparelho) e 408/429
  // param o lote: podem se resolver com login/rede.
  function isDefinitiveQueueError(error) {
    if (!error) return false;
    if (QUEUE_DEFINITIVE_CODES.includes(error.code)) return true;
    const status = Number(error.status) || 0;
    return status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);
  }

  function queueDependencies(item) {
    return Array.isArray(item?._queueDependsOn)
      ? item._queueDependsOn.map((uid) => String(uid || '')).filter(Boolean)
      : [];
  }

  // Mapa uid+aliases -> item: dedupe pode manter um item já
  // enfileirado com outro uid; o alias faz a dependência apontar
  // para ele mesmo assim.
  function queueByUid(queue) {
    const map = new Map();
    (queue || []).forEach((item) => {
      if (!item || typeof item !== 'object') return;
      if (item._queueUid) map.set(String(item._queueUid), item);
      (Array.isArray(item._queueAliases) ? item._queueAliases : [])
        .forEach((uid) => { if (uid) map.set(String(uid), item); });
    });
    return map;
  }

  // Identidade estável de cada item da fila: é o que permite mesclar
  // no fim do sync os itens enfileirados DURANTE o sync (sem o
  // setQueue final apagá-los) e respeitar remoções feitas no meio.
  function newQueueUid() {
    return `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function queueItemId(item) {
    if (!item) return '';
    const primeiroItem = Array.isArray(item.itens) && item.itens.length ? item.itens[0] : {};
    return String(
      item.ID_Apontamento || primeiroItem.ID_Apontamento || item.ID_Lote || item.ID_Viagem
      || primeiroItem.ID_Viagem || item.ID_Recurso || item.id_viagem
      || item.ID_Entrada || item.ID_Avaria || item.evento?.id_evento || item.id_passagem_automatica || item.Grupo_Dupla || item.Matricula || ''
    );
  }

  function getQueueErrors() {
    const session = getSession();
    const minhaMatricula = String(session?.Matricula || '');
    const isAdmin = String(session?.Perfil || '').toUpperCase() === 'ADMIN_GERAL';
    return getQueue()
      .filter((item) => item && item._queueError)
      // Erro de outro usuario do aparelho nao vaza para quem logou
      // depois (fila em si fica para o dono enviar).
      .filter((item) => isAdmin || !item._queuedBy || String(item._queuedBy) === minhaMatricula)
      .map((item) => ({
        action: item.action || '',
        code: item._queueErrorCode || 'SERVER_ERROR',
        message: item._queueError,
        itemId: queueItemId(item),
        queuedBy: item._queuedBy || '',
        em: item._queueErrorEm || '',
        tentativas: Number(item._queueAttempts) || 0
      }));
  }

  // Remove só os itens com erro definitivo já avisados ao usuário.
  // Devolve quantos saíram. Itens pendentes normais ficam.
  function clearQueueErrors() {
    const queue = getQueue();
    const session = getSession();
    const minhaMatricula = String(session?.Matricula || '');
    const isAdmin = String(session?.Perfil || '').toUpperCase() === 'ADMIN_GERAL';
    const remaining = queue.filter((item) => !(item && item._queueError &&
      (isAdmin || !item._queuedBy || String(item._queuedBy) === minhaMatricula)));
    setQueue(remaining);
    return queue.length - remaining.length;
  }

  function hasPendingQueueWork() {
    return getQueue().some((item) => item && !item._queueError);
  }

  function emitQueueError(detail) {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    try {
      window.dispatchEvent(new CustomEvent(QUEUE_ERROR_EVENT, { detail }));
      // Compatibilidade: evento antigo do estoque continua saindo.
      if (['registrar_entrada', 'estornar_entrada'].includes(detail.action)) {
        window.dispatchEvent(new CustomEvent('byd:stock-queue-error', { detail }));
      }
    } catch (_) {}
  }

  function enqueue(payload) {
    const session = getSession();
    const queueItem = { ...payload };
    delete queueItem._sessionToken;
    // PIN nunca fica gravado na fila (localStorage). Cadastro novo
    // enfileirado offline volta como erro definitivo visível pedindo
    // o PIN de novo; edição mantém o PIN atual no banco.
    delete queueItem.PIN;
    delete queueItem.pin;
    delete queueItem._queueError;
    delete queueItem._queueErrorCode;
    delete queueItem._queueErrorEm;
    if (!queueItem._queuedBy && session && session.Matricula) {
      queueItem._queuedBy = String(session.Matricula);
    }
    // Identidade de quem enfileirou (sem PIN): ao sincronizar, a
    // escrita roda como esse usuário, não como quem estiver logado
    // depois no mesmo aparelho.
    if (!queueItem._queuedSession && session && session.Matricula) {
      queueItem._queuedSession = {
        Matricula: String(session.Matricula),
        Nome: String(session.Nome || ''),
        Perfil: String(session.Perfil || '').toUpperCase(),
        Turno: session.Turno || session.Turno_Vinculado || '',
        Turno_Vinculado: session.Turno_Vinculado || session.Turno || ''
      };
    }
    if (!queueItem._queuedAt) queueItem._queuedAt = new Date().toISOString();
    if (!queueItem._queueUid) queueItem._queueUid = newQueueUid();
    let queue = getQueue();
    const id = queueItemId(queueItem);
    if (id && !['editar_apontamento', 'reverse', 'estornar_apontamento', 'estornar_entrada', 'salvar_recurso', 'avancar_etapa_frota'].includes(queueItem.action)) {
      // Reenvio corrigido substitui o item com erro definitivo do
      // mesmo ID/ação — antes o dedupe engolia a correção.
      queue = queue.filter((item) => !(
        item._queueError && queueItemId(item) === id && item.action === queueItem.action
      ));
      const sameItem = queue.find((item) =>
        queueItemId(item) === id && item.action === queueItem.action && !item._queueError
      );
      if (sameItem) {
        // Dependente pode apontar para o uid pré-atribuído deste
        // envio: registra alias no item mantido para a dependência
        // enxergar o destino real da fila.
        if (queueItem._queueUid && sameItem._queueUid !== queueItem._queueUid) {
          sameItem._queueAliases = [...new Set([
            ...(Array.isArray(sameItem._queueAliases) ? sameItem._queueAliases : []),
            queueItem._queueUid
          ])];
        }
        setQueue(queue);
        return;
      }
    }
    // Etapa de frota repetida offline (mesma acao/etapa/frota/
    // motorista/turno) nao entra de novo: o toque repetido com a
    // tela parada gerava VG novo e duplicava na sincronizacao.
    const etapaFrota = ['assumir_frota', 'sair_entrega_frota', 'iniciar_carregamento_frota',
      'avancar_etapa_frota', 'concluir_descarga_herdada', 'passar_turno_frota'];
    if (etapaFrota.includes(queueItem.action)) {
      // So a repeticao CONSECUTIVA (ultima etapa da frota na fila):
      // sequencia offline legitima concluir->sair->concluir passa.
      const daFrota = queue.filter((item) => !item._queueError
        && etapaFrota.includes(item.action)
        && String(item.frota || '') === String(queueItem.frota || '')
        && String(item._queuedBy || '') === String(queueItem._queuedBy || ''));
      const ultima = daFrota[daFrota.length - 1];
      const repetido = Boolean(ultima
        && ultima.action === queueItem.action
        && String(ultima.etapa || '') === String(queueItem.etapa || '')
        && turnKey(ultima.turno || ultima._queuedSession?.Turno_Vinculado)
          === turnKey(queueItem.turno || queueItem._queuedSession?.Turno_Vinculado));
      if (repetido) return;
    }
    queue.push(queueItem);
    setQueue(queue);
  }

  // Evento do motorista embutido no assumir/passagem: carimba o horário
  // original para o registro best-effort não perder o marco se a ação
  // cair na fila offline (o evento entra na fila com o horário certo e a
  // ação principal é marcada para não duplicar ao sincronizar).
  // Identidade sempre da sessão, nunca do payload.
  function stampDriverEvent(payload, session) {
    if (!['assumir_frota', 'passar_turno_frota'].includes(payload.action)) return null;
    if (!payload._eventoEm) payload._eventoEm = new Date().toISOString();
    const isGestaoForcando = payload.action === 'passar_turno_frota' && payload.forcar_gestao
      && String(session.Perfil || '').toUpperCase() !== 'MOTORISTA';
    // Sem titular no payload, nao carimba a identidade da gestao como
    // se fosse o motorista: a acao principal grava o evento certo
    // (ultimoMotorista) ao executar/replay, com _eventoEm original.
    if (isGestaoForcando && (!payload.motorista || !payload.matricula)) return null;
    return buildMotoristaEvento({
      tipo: payload.action === 'assumir_frota' ? 'INICIO' : 'PASSAGEM',
      motorista: isGestaoForcando ? (payload.motorista || session.Nome) : session.Nome,
      matricula: isGestaoForcando ? (payload.matricula || session.Matricula) : session.Matricula,
      frota: payload.frota,
      turno: payload.turno || session.Turno_Vinculado || session.Turno,
      registradoEm: payload._eventoEm
    });
  }

  function queueDriverEvent(payload, session) {
    const evento = stampDriverEvent(payload, session);
    if (!evento || payload._eventoRegistrado) return;
    cacheMotoristaEvento(evento);
    enqueue({ action: 'registrar_evento_motorista', evento, _bestEffort: true });
    payload._eventoRegistrado = true;
  }

  async function sendOrQueue(payload) {
    const activeSession = getSession();
    if (!activeSession) throw apiError('Faça login para continuar.', 'AUTH_REQUIRED');
    // COORDENADOR somente leitura: nega antes da fila offline também.
    if (String(activeSession.Perfil || '').toUpperCase() === 'COORDENADOR') {
      throw apiError('Perfil Coordenador é somente leitura: Cockpit, Relatórios e Frotas para acompanhar, sem alterar a operação.', 'FORBIDDEN');
    }
    stampDriverEvent(payload, activeSession);
    // Carimba a hora da AÇÃO nas etapas de frota: se cair na fila
    // offline, o replay usa a hora real do toque, não a da reconexão.
    if (payload.action === 'iniciar_carregamento_frota' && !payload.inicio_carregamento) {
      payload.inicio_carregamento = new Date().toISOString();
    }
    if (payload.action === 'avancar_etapa_frota' && !payload.timestamp) {
      payload.timestamp = new Date().toISOString();
    }
    if (payload.action === 'sair_entrega_frota' && !payload.timestamp) {
      payload.timestamp = new Date().toISOString();
    }
    if (payload.action === 'passagem_automatica_frotas' && !payload.executar_em) {
      payload.executar_em = new Date().toISOString();
    }
    if (payload.action === 'concluir_descarga_herdada' && !payload.timestamp) {
      payload.timestamp = new Date().toISOString();
    }

    // Nota D7: registrar_entrada e estornar_entrada NÃO entram na trava de turno fechado
    if (['criar_viagem', 'criar_apontamento', 'salvar_lote', 'criar_lote', 'excluir_lote', 'deletar_lote', 'iniciar_carregamento_frota', 'sair_entrega_frota'].includes(payload.action)) {
      const targetTurn = payload.Turno_Vinculado || payload.turno || (Array.isArray(payload.itens) && payload.itens[0]?.Turno) || activeSession.Turno;
      await assertShiftOpenForOperator(activeSession, targetTurn, false);
    }

    if (!navigator.onLine) {
      queueDriverEvent(payload, activeSession);
      enqueue(payload);
      throw apiError('Sem internet. Salvo na fila offline para envio automático ao reconectar.', 'NETWORK_ERROR');
    }

    // Dependência ainda na fila (ex.: destino da alocação AVULSO
    // enfileirado e a rede voltou no meio): o dependente NÃO
    // executa antes do destino — entra na fila atrás dele.
    const dependencias = queueDependencies(payload);
    if (dependencias.length) {
      const naFila = queueByUid(getQueue());
      const pendente = dependencias.some((uid) => naFila.has(uid));
      if (pendente) {
        enqueue(payload);
        throw apiError('Aguardando o passo anterior da fila offline. Salvo na ordem para envio automático.', 'NETWORK_ERROR');
      }
    }

    try {
      const resultadoEscrita = await executeSupabaseWrite(payload, activeSession);
      // Escrita gravada invalida leitura que comecou antes dela
      // (Pacote 1 graves): o snapshot velho em andamento e
      // descartado em vez de apagar o lancamento novo da tela.
      if (payload.action !== 'test_connection') snapshotGeneration += 1;
      return resultadoEscrita;
    } catch (error) {
      // Rede, 429 e 5xx enfileiram para replay na ordem; erro de
      // validação/permissão continua voltando direto para a UI.
      if (isTransientQueueError(error)) {
        queueDriverEvent(payload, activeSession);
        enqueue(payload);
      }
      throw error;
    }
  }

  // Mutex: quem chamar syncQueue com um sync já rodando espera o
  // MESMO sync (não executa item em dobro nem sobrescreve a fila).
  // Item enfileirado durante o sync é mesclado no fim, na ordem, e
  // fica para o próximo sync — nunca é apagado pelo setQueue final.
  function syncQueue() {
    if (queueSyncInFlight) return queueSyncInFlight;
    queueSyncInFlight = (async () => {
      try {
        return await syncQueueOnce();
      } finally {
        queueSyncInFlight = null;
      }
    })();
    return queueSyncInFlight;
  }

  async function syncQueueOnce() {
    // Correção enfileirada pela versão antiga (apontamento qtd 0)
    // pode estar marcada com erro definitivo do check constraint:
    // o caminho novo (config_frota) aceita o mesmo payload, então
    // desmarca para tentar de novo em vez de ficar travada.
    // Item malformado (não-objeto/sem action) ganha uid para poder
    // ser marcado veneno e dispensado, sem travar a fila.
    const queue = getQueue().map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return { _queuePoison: item ?? null, _queueUid: newQueueUid() };
      }
      const comUid = item._queueUid ? item : { ...item, _queueUid: newQueueUid() };
      if (comUid.action === 'corrigir_viagem_conferencia' && comUid._queueError) {
        const { _queueError, _queueErrorCode, _queueErrorEm, ...limpo } = comUid;
        return limpo;
      }
      // Item marcado definitivo pelo token CAS antigo em cache
      // (time zone "..." not recognized): a versão nova grava
      // token válido, então desmarca e tenta de novo em vez de
      // deixar a ação morta na fila do aparelho.
      if (comUid._queueError
        && /time zone .* not recognized|invalid input syntax for type timestamp/i.test(String(comUid._queueError))) {
        const { _queueError, _queueErrorCode, _queueErrorEm, ...limpo } = comUid;
        return limpo;
      }
      return comUid;
    });
    const session = getSession();
    if (!queue.length || !session || !navigator.onLine) return 0;
    // COORDENADOR (cadastrado ou convidado pelo link) é somente leitura:
    // a sincronização de leitura NÃO esvazia a fila offline de quem usou
    // o aparelho antes — a fila fica intacta para o dono dela enviar.
    if (String(session.Perfil || '').toUpperCase() === 'COORDENADOR') return 0;
    if (!queue.some((item) => item && !item._queueError)) return 0;
    // Persiste os uids dos itens legados antes de processar: é a
    // referência para mesclar/remover certo no fim.
    setQueue(queue);
    const originalUids = new Set(queue.map((item) => item && item._queueUid).filter(Boolean));

    // Grava o resultado mesclando com a fila atual do aparelho:
    // - itens que sobraram (remaining + não processados) só voltam se
    //   ainda estiverem na fila atual (remoção no meio é respeitada);
    // - itens novos enfileirados durante o sync entram no fim, na
    //   ordem em que foram enfileirados.
    const persistMerged = (sobraram) => {
      const atual = getQueue();
      const uidsAtuais = new Set(atual.map((item) => item && item._queueUid).filter(Boolean));
      const mantidos = sobraram.filter((item) => item && uidsAtuais.has(item._queueUid));
      const novos = atual.filter((item) => item && (!item._queueUid || !originalUids.has(item._queueUid)));
      setQueue(mantidos.concat(novos));
    };

    const remaining = [];
    let sent = 0;
    const errosDefinitivos = [];
    const emitErros = () => {
      const totalErros = getQueueErrors().length;
      errosDefinitivos.forEach((detail) => emitQueueError({ ...detail, totalErros }));
    };
    // Dependências (pacote 3 auditoria): grupo AVULSO destino ->
    // estornos -> sobra. Se um passo falha definitivo, o dependente
    // NÃO executa (estornar o pool sem destino perdia palete):
    // fica marcado bloqueado, visível, e a fila segue nos
    // independentes. Dependência ausente da fila = já gravou.
    const porUid = queueByUid(queue);
    const falhados = new Set(
      queue.filter((item) => item && item._queueError && item._queueUid)
        .flatMap((item) => [String(item._queueUid),
          ...(Array.isArray(item._queueAliases) ? item._queueAliases.map(String) : [])])
    );
    const marcarDefinitivo = (payload, code, message) => {
      const marcado = {
        ...payload,
        _queueError: message,
        _queueErrorCode: code,
        _queueErrorEm: new Date().toISOString(),
        _queueAttempts: (Number(payload._queueAttempts) || 0) + 1
      };
      remaining.push(marcado);
      if (payload._queueUid) falhados.add(String(payload._queueUid));
      errosDefinitivos.push({
        action: payload.action || '',
        code,
        message,
        itemId: queueItemId(payload),
        queuedBy: payload._queuedBy || '',
        em: marcado._queueErrorEm,
        bestEffort: false,
        descartado: false,
        mantidoNaFila: true
      });
      return marcado;
    };

    for (let index = 0; index < queue.length; index++) {
      const payload = queue[index];
      if (!payload || payload._queueError) {
        if (payload) remaining.push(payload);
        continue;
      }
      // Item veneno malformado: marca e segue, sem travar a fila.
      if (!payload.action || typeof payload.action !== 'string') {
        marcarDefinitivo(payload, 'INVALID_ACTION',
          'Item inválido na fila offline (sem ação). Dispensado do envio; confira o lançamento e refaça se precisar.');
        continue;
      }
      const dependencias = queueDependencies(payload);
      const dependenciaFalhou = dependencias.some((uid) =>
        falhados.has(uid) || Boolean(porUid.get(uid)?._queueError));
      if (dependenciaFalhou) {
        marcarDefinitivo(payload, 'QUEUE_DEPENDENCY_FAILED',
          'Passo anterior desta operação falhou na fila offline; este passo não foi executado para não perder/duplicar palete. Confira a operação e refaça se precisar.');
        continue;
      }
      // Roda como quem enfileirou; item antigo sem snapshot de sessão
      // roda como a sessão atual (comportamento anterior).
      const itemSession = payload._queuedSession && payload._queuedSession.Matricula
        ? normalizeSession(payload._queuedSession)
        : session;
      try {
        await executeSupabaseWrite(payload, itemSession || session);
        if (payload.action !== 'test_connection') snapshotGeneration += 1;
        sent++;
      } catch (error) {
        const bestEffort = Boolean(payload._bestEffort || payload.action === 'registrar_evento_motorista');
        if (bestEffort) {
          // Best-effort descarta, mas avisa pelo mesmo canal
          // (detail.bestEffort=true; a UI pode ignorar o toast).
          errosDefinitivos.push({
            action: payload.action || '',
            code: error.code || 'SERVER_ERROR',
            message: error.message || 'Evento do motorista não registrado.',
            itemId: queueItemId(payload),
            queuedBy: payload._queuedBy || '',
            em: new Date().toISOString(),
            bestEffort: true,
            descartado: true,
            mantidoNaFila: false
          });
          continue;
        }
        if (isDefinitiveQueueError(error)) {
          // Definitivo/veneno 4xx: marcado e visível, fora do
          // retry, dependentes bloqueados, independentes seguem.
          marcarDefinitivo(payload, error.code || 'INVALID_INPUT',
            error.message || 'Erro de validação na fila offline.');
          continue;
        }
        if (isTransientQueueError(error) || isAuthorizationError(error)) {
          // PARA no primeiro transitório/autorização: executar o
          // próximo fora de ordem perdia etapa (iniciar falhava por
          // rede, avançar executava e caía em erro definitivo).
          // Este item e todos os seguintes ficam na fila, na ordem,
          // para a próxima tentativa.
          const pendente = {
            ...payload,
            _queueAttempts: (Number(payload._queueAttempts) || 0) + 1,
            _lastQueueError: error.message || ''
          };
          persistMerged(remaining.concat([pendente], queue.slice(index + 1)));
          emitErros();
          if (isAuthorizationError(error) && !isTransientQueueError(error)) throw error;
          return sent;
        }
        // Erro desconhecido: para o lote sem quebrar a ordem, mas
        // com teto — na 3ª tentativa vira veneno definitivo e a
        // fila destrava para os independentes.
        const tentativas = (Number(payload._queueAttempts) || 0) + 1;
        if (tentativas >= 3) {
          marcarDefinitivo(payload, error.code || 'SERVER_ERROR',
            `${error.message || 'Erro desconhecido na fila offline.'} (3 tentativas sem sucesso; item retirado do envio automático)`);
          continue;
        }
        const pendente = {
          ...payload,
          _queueAttempts: tentativas,
          _lastQueueError: error.message || ''
        };
        persistMerged(remaining.concat([pendente], queue.slice(index + 1)));
        emitErros();
        return sent;
      }
    }
    persistMerged(remaining);
    emitErros();
    return sent;
  }

  // =========================================================================
  // 6. LEITURA SINCRONIZADA DO SUPABASE + REALTIME / POLLING SILENCIOSO
  // =========================================================================
  function normalizeLotRowLocal(lot) {
    const source = lot || {};
    return {
      ...source,
      ID_Lote: String(source.ID_Lote || source.id || ''),
      Nome_Lote: String(source.Nome_Lote || source.name || '').trim(),
      Modelo_Base: String(source.Modelo_Base || source.model || '').trim(),
      Turno_Vinculado: source.Turno_Vinculado || source.shift || '',
      Ativo: String(source.Ativo || 'SIM').trim().toUpperCase(),
      Data_Criacao: source.Data_Criacao || source.createdAt || ''
    };
  }

  function sameLot(left, right) {
    if (left.ID_Lote && right.ID_Lote && left.ID_Lote === right.ID_Lote) return true;
    return window.Util.mesmoLoteCanonico(
      left.Modelo_Base, left.Nome_Lote, right.Modelo_Base, right.Nome_Lote);
  }

  function removeLotFromLocal(lot) {
    const target = normalizeLotRowLocal(lot);
    const filterList = (list) => list.filter((item) => !sameLot(normalizeLotRowLocal(item), target));
    localStorage.setItem(LOT_CACHE_KEY, JSON.stringify(filterList(readArray(LOT_CACHE_KEY, []))));
    localStorage.setItem(LOCAL_LOTS_KEY, JSON.stringify(filterList(readArray(LOCAL_LOTS_KEY, []))));
    localStorage.setItem(LEGACY_LOTS_KEY, JSON.stringify(filterList(readArray(LEGACY_LOTS_KEY, []))));
    localStorage.setItem(LOT_PROGRESS_KEY, JSON.stringify(filterList(readArray(LOT_PROGRESS_KEY, []))));
    setQueue(getQueue().filter((item) => {
      if (!['criar_lote', 'salvar_lote'].includes(item.action)) return true;
      return !sameLot(normalizeLotRowLocal(item), target);
    }));
  }

  // A3 — passagem de turno registrada no banco (passagens_turno).
  // Status derivado: Confirmado_Em vazio = pendente; preenchido = concluída.
  function mapPassagemTurnoRow(row) {
    const r = row || {};
    return {
      id: r.id ?? r.ID ?? null,
      Data_Operacional: r.data_operacional || r.Data_Operacional || '',
      Turno_Origem: r.turno_origem || r.Turno_Origem || '',
      Turno_Destino: r.turno_destino || r.Turno_Destino || '',
      Lotes: Array.isArray(r.lotes) ? r.lotes : (Array.isArray(r.Lotes) ? r.Lotes : []),
      Pendencias: Array.isArray(r.pendencias) ? r.pendencias : (Array.isArray(r.Pendencias) ? r.Pendencias : []),
      Gerado_Por: r.gerado_por || r.Gerado_Por || '',
      Gerado_Em: r.gerado_em || r.Gerado_Em || '',
      Confirmado_Por: r.confirmado_por || r.Confirmado_Por || '',
      Confirmado_Em: r.confirmado_em || r.Confirmado_Em || ''
    };
  }

  function getCachedPassagens() {
    return readArray(PASSAGENS_TURNO_CACHE_KEY, []);
  }

  // A4 — relatório final gravado (relatorios_turno). Um dia operacional +
  // um turno = um relatório final (unique no banco); gerar de novo mostra
  // o gravado, nunca cria um segundo.
  function mapRelatorioTurnoRow(row) {
    const r = row || {};
    return {
      id: r.id ?? r.ID ?? null,
      Data_Operacional: r.data_operacional || r.Data_Operacional || '',
      Turno: r.turno || r.Turno || '',
      Resumo: r.resumo || r.Resumo || '',
      Gerado_Por: r.gerado_por || r.Gerado_Por || '',
      Gerado_Em: r.gerado_em || r.Gerado_Em || ''
    };
  }

  function getCachedRelatorios() {
    return readArray(RELATORIOS_TURNO_CACHE_KEY, []);
  }

  // A5 — progresso dos lotes a partir do banco. O snapshot online passa a
  // carregar Progresso_Lotes calculado de apontamentos + estoque_saldo;
  // o localStorage vira só cache (o app já usa snapshot.Progresso_Lotes
  // quando ele existe — mergeSnapshotProgress — e o offlineSnapshot o
  // devolve do cache quando sem rede). Sem tabela nova.
  function progressLotKey(modelo, nomeLote) {
    // Identidade canônica modelo+código: "560" e "EQE 560" são o
    // mesmo lote (divergência Cockpit x Estoque, 14/12/2026).
    return window.Util.chaveLote(modelo, nomeLote);
  }

  function recordDateStr(record) {
    const match = String(record.Data_Ref || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}-${match[3]}`;
    const d = new Date(record.DataHora || '');
    if (Number.isNaN(d.getTime())) return '';
    const pad = (v) => String(v).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function buildProgressoLotes(models, lots, records, estoqueSaldo) {
    const pad = (v) => String(v).padStart(2, '0');
    const now = new Date();
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const modelByKey = new Map((models || []).map((m) => [window.Util.normalizarModeloBase(m.Modelo_Base), m]));
    // Saldo fundido por chave canônica: linhas em grafias
    // diferentes somam recebido/enviado uma vez por registro,
    // nunca sobrescrevem (antes a última grafia vencia).
    const saldoByKey = new Map(Object.entries(
      window.Util.agruparSaldosPorComponente(estoqueSaldo || [])));
    const sentByKey = new Map();
    (records || []).forEach((r) => {
      if (String(r.Status || '').toUpperCase() === 'ESTORNADO') return;
      if (window.Util.isCorrecaoConferencia(r)) return;
      const key = window.Util.chaveComponenteLote(r.Modelo_Base, r.Nome_Lote, r.Componente);
      sentByKey.set(key, (sentByKey.get(key) || 0) + (Number(r.Qtd_Enviada) || 0));
    });
    const groups = new Map();
    function ensure(nome, modelo, lot) {
      const key = progressLotKey(modelo, nome);
      if (!groups.has(key)) {
        const definition = modelByKey.get(window.Util.normalizarModeloBase(modelo));
        const components = Array.isArray(definition?.Componentes) ? definition.Componentes : [];
        groups.set(key, {
          ID_Lote: (lot && lot.ID_Lote) || '',
          Nome_Lote: String(nome || '').trim(),
          Modelo_Base: String(modelo || '').trim(),
          Turno_Vinculado: (lot && lot.Turno_Vinculado) || '',
          Data_Criacao: (lot && lot.Data_Criacao) || '',
          Itens: components.map((c) => ({
            Componente: String(c.Nome || '').trim(),
            Meta: Number(c.Meta) || 0,
            Enviado: 0,
            Saldo: Number(c.Meta) || 0
          })),
          MovidoHoje: false
        });
      }
      const group = groups.get(key);
      if (lot) {
        if (!group.ID_Lote && lot.ID_Lote) group.ID_Lote = lot.ID_Lote;
        if (!group.Turno_Vinculado && lot.Turno_Vinculado) group.Turno_Vinculado = lot.Turno_Vinculado;
        if (!group.Data_Criacao && lot.Data_Criacao) group.Data_Criacao = lot.Data_Criacao;
      }
      return group;
    }
    (lots || []).forEach((lot) => ensure(lot.Nome_Lote, lot.Modelo_Base, lot));
    (records || []).forEach((r) => {
      if (window.Util.isCorrecaoConferencia(r)) return;
      const progress = ensure(r.Nome_Lote, r.Modelo_Base, null);
      if (recordDateStr(r) === today) progress.MovidoHoje = true;
    });
    return [...groups.values()].map((progress) => {
      progress.Itens.forEach((item) => {
        const key = window.Util.chaveComponenteLote(progress.Modelo_Base, progress.Nome_Lote, item.Componente);
        const saldo = saldoByKey.get(key);
        // Enviado_Total do saldo é cumulativo (o trigger recalcula do
        // zero); a soma dos apontamentos do snapshot é só a janela
        // (3 dias gestão / 2 dias motorista) e subcontaria lotes
        // antigos. Sem linha de saldo, soma os apontamentos.
        const fromSaldo = saldo ? (Number(saldo.Enviado_Total) || 0) : 0;
        const fromRecords = sentByKey.get(key) || 0;
        item.Enviado = Math.max(fromSaldo, fromRecords);
        item.Saldo = Math.max(0, (Number(item.Meta) || 0) - item.Enviado);
      });
      progress.Total_Meta = progress.Itens.reduce((s, i) => s + (Number(i.Meta) || 0), 0);
      progress.Total_Enviado = progress.Itens.reduce((s, i) => s + (Number(i.Enviado) || 0), 0);
      progress.Total_Saldo = progress.Itens.reduce((s, i) => s + (Number(i.Saldo) || 0), 0);
      progress.Concluido = progress.Total_Meta > 0 && progress.Total_Enviado >= progress.Total_Meta;
      return progress;
    });
  }

  function offlineSnapshot() {
    return {
      Config_Usuarios: getCachedUsers(),
      Cadastro_Recursos_Turno: getCachedResources(),
      Cadastro_Modelos: readArray(MODEL_CACHE_KEY, []),
      Cadastro_Lista_Lotes: readArray(LOT_CACHE_KEY, []),
      Progresso_Lotes: readArray(LOT_PROGRESS_KEY, []),
      TB_Apontamentos: window.Util.registrosComCorrecoes(getCache(), getCachedConfigFrota().correcoes_conferencia),
      Controle_Turnos: getCachedShiftControls(),
      Frotas_Patio: readArray(FROTAS_PATIO_CACHE_KEY, []),
      Ciclos_Viagens: readArray(CICLOS_VIAGENS_CACHE_KEY, []),
      Config_Frota: getCachedConfigFrota(),
      Entradas_Estoque: getCachedEntradas(),
      Estoque_Saldo: getCachedEstoqueSaldo(),
      Passagens_Turno: getCachedPassagens(),
      Relatorios_Turno: getCachedRelatorios(),
      Motorista_Turno_Eventos: getCachedMotoristaEventos(),
      Avarias_Turno: getCachedAvarias(),
      offline: true,
      partial: false,
      partialTables: [],
      _syncGeneration: snapshotGeneration
    };
  }

  async function sincronizarLeitura() {
    if (syncInFlight) return syncInFlight;

    syncInFlight = (async () => {
      if (!navigator.onLine || !hasValidSupabaseConfig()) {
        return offlineSnapshot();
      }
      // Geração na largada: se uma fatia realtime/estoque mais nova
      // aplicar durante este sync completo, o resultado daqui (lido
      // antes) é descartado em vez de sobrescrever o dado novo.
      // Recapturada apos drenar a fila offline: as fatias sao
      // lidas depois das escritas da fila, entao sao frescas.
      let geracaoInicio = snapshotGeneration;

      try {
        // Sync parcial (revisão 14/12/2026): cada tabela falha
        // sozinha. Erro NÃO vira lista vazia — a fatia usa o cache
        // bom do aparelho, o cache NÃO é sobrescrito e o snapshot
        // sai marcado partial/partialTables para a UI não tratar
        // como leitura completa/autoritativa.
        const partialTables = [];
        const fetchSlice = async (table, shouldFetch, request) => {
          if (!shouldFetch) return { ok: false, skipped: true, data: null };
          try {
            const data = await request;
            if (!Array.isArray(data)) throw new Error(`Resposta inválida de ${table}`);
            // Truncado no teto de paginação = fatia parcial (usa o
            // dado, mas a UI não trata como leitura completa).
            if (data.truncado) partialTables.push(table);
            return { ok: true, skipped: false, data };
          } catch (_) {
            partialTables.push(table);
            return { ok: false, skipped: false, data: null };
          }
        };

        const shiftControlsSlice = await fetchSlice(
          'controle_turnos', true,
          restRequest('controle_turnos?select=*&order=turno.asc')
        );
        const shiftControls = shiftControlsSlice.ok
          ? mergeShiftControls(shiftControlsSlice.data)
          : getCachedShiftControls();
        if (shiftControlsSlice.ok && snapshotGeneration === geracaoInicio) {
          localStorage.setItem(SHIFT_CONTROL_CACHE_KEY, JSON.stringify(shiftControls));
        }

        if (hasPendingQueueWork()) {
          await syncQueue().catch(() => 0);
        }
        geracaoInicio = snapshotGeneration;

        const session = getSession();
        const role = String(session?.Perfil || '').toUpperCase();
        const isDriver = role === 'MOTORISTA';
        const isEstoquista = role === 'ESTOQUISTA';
        const skipHeavyRecords = isDriver || isEstoquista;
        const minDate = dateDaysAgoStr(isDriver ? DATA_WINDOW_DAYS_MOTORISTA : DATA_WINDOW_DAYS_GESTAO);

        const [
          usersSlice,
          resourcesSlice,
          modelsSlice,
          lotsSlice,
          recordsSlice,
          frotasPatioSlice,
          ciclosViagensSlice,
          configFrotaSlice,
          entradasEstoqueSlice,
          estoqueSaldoSlice,
          passagensTurnoSlice,
          relatoriosTurnoSlice,
          motoristaEventosSlice,
          avariasSlice
        ] = await Promise.all([
          fetchSlice('usuarios', !skipHeavyRecords,
            skipHeavyRecords ? null : restRequestPaginado(`usuarios?select=${USUARIO_SELECT_SEM_PIN}&order=nome.asc,matricula.asc`, { pagina: 500, teto: 5000 })),
          fetchSlice('recursos_turno', !isEstoquista,
            isEstoquista ? null : restRequestPaginado('recursos_turno?select=*&order=nome.asc,id.asc', { pagina: 500, teto: 5000 })),
          fetchSlice('modelos', !isDriver,
            isDriver ? null : restRequestPaginado('modelos?select=*&order=modelo_base.asc', { pagina: 200, teto: 2000 })),
          fetchSlice('lotes', !isDriver,
            isDriver ? null : restRequestPaginado('lotes?select=*&ativo=eq.SIM&order=data_criacao.asc,id_lote.asc', { pagina: 500, teto: 5000 })),
          fetchSlice('apontamentos', !isEstoquista,
            isEstoquista ? null : restRequestPaginado(`apontamentos?select=${isDriver ? APONTAMENTOS_SELECT_MOTORISTA : '*'}&data_ref=gte.${encodeURIComponent(minDate)}&order=data_hora.desc,id_apontamento.desc`, { pagina: 500, teto: 5000 })),
          fetchSlice('frotas_patio', !isEstoquista,
            isEstoquista ? null : restRequestPaginado('frotas_patio?select=*&order=frota.asc', { pagina: 200, teto: 2000 })),
          fetchSlice('ciclos_viagens', !isEstoquista,
            isEstoquista ? null : restRequestPaginado(`ciclos_viagens?select=*&data_ref=gte.${encodeURIComponent(minDate)}&order=inicio_carregamento.desc,id_viagem.desc`, { pagina: 300, teto: 3000 })),
          fetchSlice('config_frota', true,
            restRequest(isEstoquista ? CONFIG_FROTA_ESTOQUISTA_QUERY : 'config_frota?select=*')),
          fetchSlice('entradas_estoque', !isDriver,
            isDriver ? null : restRequestPaginado('entradas_estoque?select=*&order=data_hora.desc,id_entrada.desc', { pagina: 500, teto: 5000 })),
          fetchSlice('estoque_saldo', !isDriver,
            isDriver ? null : restRequestPaginado('estoque_saldo?select=*&order=nome_lote.asc,id.asc', { pagina: 1000, teto: 10000 })),
          fetchSlice('passagens_turno', !isDriver,
            isDriver ? null : restRequestPaginado('passagens_turno?select=*&order=gerado_em.desc,id.desc', { pagina: 100, teto: 200 })),
          fetchSlice('relatorios_turno', !isDriver,
            isDriver ? null : restRequestPaginado('relatorios_turno?select=*&order=data_operacional.desc,gerado_em.desc,id.desc', { pagina: 100, teto: 200 })),
          fetchSlice('motorista_turno_eventos', !isEstoquista,
            isEstoquista ? null : restRequestPaginado(`motorista_turno_eventos?select=*&data_operacional=gte.${encodeURIComponent(minDate)}&order=registrado_em.asc,id_evento.asc`, { pagina: 500, teto: 5000 })),
          fetchSlice('avarias', !isDriver,
            isDriver ? null : restRequestPaginado(`avarias?select=*&data_ref=gte.${encodeURIComponent(minDate)}&order=criado_em.desc,id.desc`, { pagina: 500, teto: 5000 }))
        ]);

        // Fatia que falhou ou foi pulada pelo perfil: cache bom.
        const users = usersSlice.ok ? usersSlice.data.map((row) => mapUserRow(row)) : getCachedUsers();
        const resources = resourcesSlice.ok ? resourcesSlice.data.map(mapResourceRow) : getCachedResources();
        const models = modelsSlice.ok ? modelsSlice.data.map(mapModelRow) : readArray(MODEL_CACHE_KEY, []);
        const lots = lotsSlice.ok ? lotsSlice.data.map(mapLotRow) : readArray(LOT_CACHE_KEY, []);
        const recordsBrutos = recordsSlice.ok ? recordsSlice.data.map(mapRecordRow) : getCache();
        const frotasPatio = frotasPatioSlice.ok ? frotasPatioSlice.data.map(mapFrotaPatioRow) : readArray(FROTAS_PATIO_CACHE_KEY, []);
        const ciclosViagens = ciclosViagensSlice.ok ? ciclosViagensSlice.data.map(mapCicloViagemRow) : readArray(CICLOS_VIAGENS_CACHE_KEY, []);
        const configFrota = configFrotaSlice.ok ? parseConfigFrotaRows(configFrotaSlice.data) : getCachedConfigFrota();
        // Correções (config_frota) entram como registro sintético
        // só na leitura — cache de apontamentos guarda o cru.
        const records = window.Util.registrosComCorrecoes(recordsBrutos, configFrota.correcoes_conferencia);
        const entradasEstoque = entradasEstoqueSlice.ok ? entradasEstoqueSlice.data.map(mapEntradaEstoqueRow) : getCachedEntradas();
        const estoqueSaldo = estoqueSaldoSlice.ok ? estoqueSaldoSlice.data.map(mapEstoqueSaldoRow) : getCachedEstoqueSaldo();
        const passagensTurno = passagensTurnoSlice.ok ? passagensTurnoSlice.data.map(mapPassagemTurnoRow) : getCachedPassagens();
        const relatoriosTurno = relatoriosTurnoSlice.ok ? relatoriosTurnoSlice.data.map(mapRelatorioTurnoRow) : getCachedRelatorios();
        const motoristaEventos = motoristaEventosSlice.ok
          ? mergeMotoristaEventos(motoristaEventosSlice.data)
          : getCachedMotoristaEventos();
        const avarias = avariasSlice.ok ? avariasSlice.data.map(mapAvariaRow) : getCachedAvarias();
        // A5: progresso calculado no sync, do banco — vira a fonte no app.
        const progressoLotes = buildProgressoLotes(models, lots, records, estoqueSaldo);

        if (snapshotGeneration !== geracaoInicio && lastFullSnapshot) {
          return lastFullSnapshot;
        }
        // Cache só é sobrescrito por leitura que deu certo.
        if (usersSlice.ok) localStorage.setItem(USER_CACHE_KEY, JSON.stringify(users));
        if (recordsSlice.ok) setCache(recordsBrutos);
        if (modelsSlice.ok) localStorage.setItem(MODEL_CACHE_KEY, JSON.stringify(models));
        if (lotsSlice.ok) {
          localStorage.setItem(LOT_CACHE_KEY, JSON.stringify(lots));
          localStorage.setItem(LOCAL_LOTS_KEY, JSON.stringify(lots));
        }
        if (entradasEstoqueSlice.ok) localStorage.setItem(ENTRADAS_ESTOQUE_CACHE_KEY, JSON.stringify(entradasEstoque));
        if (estoqueSaldoSlice.ok) localStorage.setItem(ESTOQUE_SALDO_CACHE_KEY, JSON.stringify(estoqueSaldo));
        if (passagensTurnoSlice.ok) localStorage.setItem(PASSAGENS_TURNO_CACHE_KEY, JSON.stringify(passagensTurno));
        if (relatoriosTurnoSlice.ok) localStorage.setItem(RELATORIOS_TURNO_CACHE_KEY, JSON.stringify(relatoriosTurno));
        if (avariasSlice.ok) localStorage.setItem(AVARIAS_CACHE_KEY, JSON.stringify(avarias));
        if (resourcesSlice.ok) localStorage.setItem(RESOURCE_CACHE_KEY, JSON.stringify(resources));
        if (frotasPatioSlice.ok) localStorage.setItem(FROTAS_PATIO_CACHE_KEY, JSON.stringify(frotasPatio));
        if (ciclosViagensSlice.ok) localStorage.setItem(CICLOS_VIAGENS_CACHE_KEY, JSON.stringify(ciclosViagens));
        if (configFrotaSlice.ok) localStorage.setItem(CONFIG_FROTA_CACHE_KEY, JSON.stringify(configFrota));
        if (motoristaEventosSlice.ok) localStorage.setItem(MOTORISTA_EVENTOS_CACHE_KEY, JSON.stringify(motoristaEventos));

        const snapshot = {
          Config_Usuarios: users,
          Cadastro_Recursos_Turno: resources,
          Cadastro_Modelos: models,
          Cadastro_Lista_Lotes: lots,
          TB_Apontamentos: records,
          Controle_Turnos: shiftControls,
          Frotas_Patio: frotasPatio,
          Ciclos_Viagens: ciclosViagens,
          Config_Frota: configFrota,
          Entradas_Estoque: entradasEstoque,
          Estoque_Saldo: estoqueSaldo,
          Passagens_Turno: passagensTurno,
          Relatorios_Turno: relatoriosTurno,
          Motorista_Turno_Eventos: motoristaEventos,
          Avarias_Turno: avarias,
          Progresso_Lotes: progressoLotes,
          offline: false,
          partial: partialTables.length > 0,
          partialTables: [...partialTables].sort()
        };
        // A6: guarda o último snapshot — base da sync por tabela.
        return aplicarSnapshot(snapshot);
      } catch (err) {
        if (isAuthorizationError(err)) throw err;
        return offlineSnapshot();
      } finally {
        syncInFlight = null;
      }
    })();

    return syncInFlight;
  }

  function bindLifecycleListeners() {
    if (lifecycleListenersBound) return;
    lifecycleListenersBound = true;

    const refreshNow = async () => {
      if (!getSession() || !navigator.onLine || document.hidden) return;
      try {
        const snapshot = await sincronizarLeitura();
        if (typeof lastRealtimeHandlers.onSnapshotUpdate === 'function') {
          lastRealtimeHandlers.onSnapshotUpdate(snapshot);
        }
      } catch (_) {}
    };

    // Voltar a rede reinscreve o realtime (antes só o polling
    // cobria, e o canal morto nunca voltava sem recarregar o app).
    const ensureRealtime = () => {
      if (!getSession() || realtimeConnected) return;
      if (realtimeChannel && !realtimeChannelDead) return; // ainda conectando
      const handlers = lastRealtimeHandlers;
      if (typeof handlers.onSnapshotUpdate !== 'function') return;
      subscribeRealtime(handlers.onSnapshotUpdate, handlers.onStatusChange);
    };

    window.addEventListener('online', () => {
      realtimeFailures = 0;
      realtimeBlockedByNetwork = false;
      ensureRealtime();
      refreshNow();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        ensureRealtime();
        refreshNow();
      }
    });
  }

  function teardownRealtimeSocketOnly() {
    // Zera a referência ANTES de desinscrever: o CLOSED do canal
    // antigo chega depois e não pode derrubar um canal novo.
    const channel = realtimeChannel;
    realtimeChannel = null;
    realtimeChannelDead = false;
    realtimeConnected = false;
    clearTimeout(realtimeDebounceTimer);
    clearTimeout(realtimeEstoqueDebounceTimer);
    pendingRealtimeTables.clear();
    pendingRealtimePayloads.clear();
    pendingFullSync = false;
    if (channel && supabaseClient) {
      try {
        channel.unsubscribe();
        supabaseClient.removeChannel(channel);
      } catch (_) {}
    }
  }

  // A6 — sync por tabela / pelo payload do evento. O sync completo
  // continua existindo (abrir o app, reconectar, puxar para atualizar,
  // polling com backoff do app.js quando o realtime cai) e é o fallback de qualquer
  // falha aqui. Item 5 do plano (select só com as colunas usadas) NÃO
  // foi aplicado: as linhas mapeadas usam quase todas as colunas —
  // o ganho seria marginal e o risco de quebrar uma tela, alto.
  let lastFullSnapshot = null;
  // Toda aplicação de snapshot/fatia sobe a geração; quem começou
  // numa geração anterior descarta o resultado velho.
  function aplicarSnapshot(snapshot) {
    snapshotGeneration += 1;
    snapshot._syncGeneration = snapshotGeneration;
    lastFullSnapshot = snapshot;
    return snapshot;
  }
  const REALTIME_SYNC_DEBOUNCE_MS = 1000;
  // Estoque é a tela que o estoquista olha ao gravar: payload direto
  // (sem refetch) permite debounce curto sem custo de egress relevante.
  const REALTIME_ESTOQUE_DEBOUNCE_MS = 250;
  const REALTIME_ESTOQUE_TABLES = new Set(['entradas_estoque', 'estoque_saldo']);
  let realtimeEstoqueDebounceTimer = null;
  const pendingRealtimeTables = new Set();
  // Todos os payloads recebidos durante o debounce, por tabela, em
  // ordem de chegada — aplicar só o último perderia insert/delete
  // intermediários (otimização de egress, 11/12/2026).
  const pendingRealtimePayloads = new Map();
  let pendingFullSync = false;

  function roleSyncContext() {
    const session = getSession();
    const role = String(session?.Perfil || '').toUpperCase();
    const isDriver = role === 'MOTORISTA';
    const isEstoquista = role === 'ESTOQUISTA';
    return {
      isDriver,
      isEstoquista,
      skipHeavyRecords: isDriver || isEstoquista,
      minDate: dateDaysAgoStr(isDriver ? DATA_WINDOW_DAYS_MOTORISTA : DATA_WINDOW_DAYS_GESTAO)
    };
  }

  function withReplacedSlice(snapshot, sliceKey, rows) {
    return { ...snapshot, [sliceKey]: rows };
  }

  function withRecomputedProgress(snapshot) {
    const progressoLotes = buildProgressoLotes(
      snapshot.Cadastro_Modelos,
      snapshot.Cadastro_Lista_Lotes,
      snapshot.TB_Apontamentos,
      snapshot.Estoque_Saldo
    );
    return { ...snapshot, Progresso_Lotes: progressoLotes };
  }

  // Aplica o payload do realtime de apontamentos direto na lista, sem
  // rebaixar a tabela. Devolve null quando o payload não serve — aí
  // quem chama rebaixa a tabela inteira.
  function applyApontamentoPayload(records, payload, minDate) {
    if (!payload || typeof payload !== 'object') return null;
    const type = String(payload.eventType || '').toUpperCase();
    if (type === 'DELETE') {
      const oldRow = payload.old ? mapRecordRow(payload.old) : null;
      const id = oldRow && oldRow.ID_Apontamento;
      if (!id) return null;
      return records.filter((r) => String(r.ID_Apontamento) !== String(id));
    }
    if (type !== 'INSERT' && type !== 'UPDATE') return null;
    const row = payload.new ? mapRecordRow(payload.new) : null;
    if (!row || !row.ID_Apontamento) return null;
    const list = records.filter((r) => String(r.ID_Apontamento) !== String(row.ID_Apontamento));
    // Fora da janela do sync: o sync completo também não traria a linha.
    if (!row.Data_Ref || row.Data_Ref < minDate) return list;
    // Insere ordenado por DataHora desc (mesma ordem do sync completo).
    const idx = list.findIndex((r) => String(r.DataHora || '') < String(row.DataHora || ''));
    if (idx === -1) list.push(row);
    else list.splice(idx, 0, row);
    return list.slice(0, 5000);
  }

  // Payload direto genérico (otimização de egress, 11/12/2026): aplica
  // a linha do evento realtime na lista já carregada, sem rebaixar a
  // tabela — mesmo padrão de applyApontamentoPayload. Devolve null
  // quando o payload não serve (sem tipo válido ou sem chave) — aí
  // quem chama cai para o refetch da tabela.
  // opts: { mapRow, keyOf, compare(a,b), limit, keepLast, inWindow(row) }
  function applyPayloadToList(rows, payload, opts) {
    if (!Array.isArray(rows) || !payload || typeof payload !== 'object') return null;
    const type = String(payload.eventType || '').toUpperCase();
    const trim = (list) => {
      if (!opts.limit) return list;
      return opts.keepLast ? list.slice(-opts.limit) : list.slice(0, opts.limit);
    };
    if (type === 'DELETE') {
      const oldRow = payload.old ? opts.mapRow(payload.old) : null;
      const id = oldRow && opts.keyOf(oldRow);
      if (!id) return null;
      return trim(rows.filter((r) => String(opts.keyOf(r)) !== String(id)));
    }
    if (type !== 'INSERT' && type !== 'UPDATE') return null;
    const row = payload.new ? opts.mapRow(payload.new) : null;
    const id = row && opts.keyOf(row);
    if (!id) return null;
    const list = rows.filter((r) => String(opts.keyOf(r)) !== String(id));
    // Fora da janela do sync: o sync completo também não traria a linha.
    if (opts.inWindow && !opts.inWindow(row)) return trim(list);
    const idx = list.findIndex((r) => opts.compare(r, row) > 0);
    if (idx === -1) list.push(row);
    else list.splice(idx, 0, row);
    return trim(list);
  }

  // Aplica todos os payloads acumulados da tabela, em ordem. Qualquer
  // payload inválido invalida o lote inteiro (null) → refetch.
  function applyPayloadsToList(rows, payloads, opts) {
    if (!Array.isArray(payloads) || !payloads.length) return null;
    let list = rows;
    for (const payload of payloads) {
      list = applyPayloadToList(list, payload, opts);
      if (!list) return null;
    }
    return list;
  }

  const cmpStr = (a, b) => String(a || '').localeCompare(String(b || ''));

  // Rebaixa só uma tabela e devolve o snapshot atualizado. Qualquer
  // problema (sem base, fila offline pendente, offline, erro de rede)
  // lança — quem chama cai para o sync completo.
  async function refreshTableSlice(table, payloads) {
    // Sync completo em andamento termina primeiro e vira a base:
    // a fatia não parte de snapshot velho nem compete com ele.
    if (syncInFlight) {
      try { await syncInFlight; } catch (_) {}
    }
    if (!lastFullSnapshot) throw new Error('A6: sem snapshot base');
    // Item com erro definitivo não desliga o payload direto (item 5).
    if (hasPendingQueueWork()) throw new Error('A6: fila offline pendente');
    if (!navigator.onLine || !hasValidSupabaseConfig()) throw new Error('A6: offline');
    const ctx = roleSyncContext();
    const snap = lastFullSnapshot;
    const geracaoInicio = snapshotGeneration;
    // Cache da fatia só grava se a base continua sendo a atual.
    const cacheSeAtual = (key, value) => {
      if (lastFullSnapshot === snap) localStorage.setItem(key, value);
    };
    let next = snap;
    let fatiaTruncada = false;

    switch (table) {
      case 'controle_turnos': {
        const raw = await restRequest('controle_turnos?select=*&order=turno.asc');
        if (!Array.isArray(raw)) throw new Error('A6: controle_turnos inválido');
        const controls = mergeShiftControls(raw);
        cacheSeAtual(SHIFT_CONTROL_CACHE_KEY, JSON.stringify(controls));
        next = withReplacedSlice(snap, 'Controle_Turnos', controls);
        break;
      }
      case 'usuarios': {
        if (ctx.skipHeavyRecords) return snap;
        const rows = (await restRequest(`usuarios?select=${USUARIO_SELECT_SEM_PIN}&order=nome.asc`)).map((row) => mapUserRow(row));
        cacheSeAtual(USER_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Config_Usuarios', rows);
        break;
      }
      case 'recursos_turno': {
        if (ctx.isEstoquista) return snap;
        const rows = (await restRequest('recursos_turno?select=*&order=nome.asc')).map(mapResourceRow);
        cacheSeAtual(RESOURCE_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Cadastro_Recursos_Turno', rows);
        break;
      }
      case 'modelos': {
        if (ctx.isDriver) return snap;
        const rows = (await restRequest('modelos?select=*&order=modelo_base.asc')).map(mapModelRow);
        cacheSeAtual(MODEL_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Cadastro_Modelos', rows);
        next = withRecomputedProgress(next);
        break;
      }
      case 'lotes': {
        if (ctx.isDriver) return snap;
        const rows = (await restRequest('lotes?select=*&ativo=eq.SIM&order=data_criacao.asc')).map(mapLotRow);
        cacheSeAtual(LOT_CACHE_KEY, JSON.stringify(rows));
        cacheSeAtual(LOCAL_LOTS_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Cadastro_Lista_Lotes', rows);
        next = withRecomputedProgress(next);
        break;
      }
      case 'apontamentos': {
        if (ctx.isEstoquista) return snap;
        let rows = snap.TB_Apontamentos;
        for (const payload of payloads || []) {
          rows = rows && applyApontamentoPayload(rows, payload, ctx.minDate);
        }
        if (!rows || !(payloads || []).length) {
          const data = await restRequestPaginado(`apontamentos?select=${ctx.isDriver ? APONTAMENTOS_SELECT_MOTORISTA : '*'}&data_ref=gte.${encodeURIComponent(ctx.minDate)}&order=data_hora.desc,id_apontamento.desc`, { pagina: 500, teto: 5000 });
          fatiaTruncada = Boolean(data.truncado);
          rows = data.map(mapRecordRow);
        }
        if (rows.length >= 5000) fatiaTruncada = true;
        if (lastFullSnapshot === snap) setCache(rows.filter((r) => !(r && r.Correcao_Config)));
        next = withReplacedSlice(snap, 'TB_Apontamentos',
          window.Util.registrosComCorrecoes(rows, snap.Config_Frota?.correcoes_conferencia));
        next = withRecomputedProgress(next);
        break;
      }
      case 'frotas_patio': {
        if (ctx.isEstoquista) return snap;
        let rows = applyPayloadsToList(snap.Frotas_Patio, payloads, {
          mapRow: mapFrotaPatioRow,
          keyOf: (r) => r.frota,
          compare: (a, b) => cmpStr(a.frota, b.frota)
        });
        if (!rows) {
          const data = await restRequest('frotas_patio?select=*&order=frota.asc');
          rows = data.map(mapFrotaPatioRow);
        }
        cacheSeAtual(FROTAS_PATIO_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Frotas_Patio', rows);
        break;
      }
      case 'ciclos_viagens': {
        if (ctx.isEstoquista) return snap;
        let rows = applyPayloadsToList(snap.Ciclos_Viagens, payloads, {
          mapRow: mapCicloViagemRow,
          keyOf: (r) => r.id_viagem,
          compare: (a, b) => cmpStr(b.inicio_carregamento, a.inicio_carregamento),
          limit: 3000,
          inWindow: (r) => Boolean(r.data_ref) && r.data_ref >= ctx.minDate
        });
        if (!rows) {
          const data = await restRequestPaginado(`ciclos_viagens?select=*&data_ref=gte.${encodeURIComponent(ctx.minDate)}&order=inicio_carregamento.desc,id_viagem.desc`, { pagina: 300, teto: 3000 });
          fatiaTruncada = Boolean(data.truncado);
          rows = data.map(mapCicloViagemRow);
        }
        if (rows.length >= 3000) fatiaTruncada = true;
        cacheSeAtual(CICLOS_VIAGENS_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Ciclos_Viagens', rows);
        break;
      }
      case 'config_frota': {
        const data = await restRequest(
          ctx.isEstoquista ? CONFIG_FROTA_ESTOQUISTA_QUERY : 'config_frota?select=*');
        if (!Array.isArray(data)) throw new Error('A6: config_frota inválida');
        const rows = parseConfigFrotaRows(data);
        cacheSeAtual(CONFIG_FROTA_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Config_Frota', rows);
        next = withReplacedSlice(next, 'TB_Apontamentos',
          window.Util.registrosComCorrecoes(snap.TB_Apontamentos, rows.correcoes_conferencia));
        break;
      }
      case 'entradas_estoque': {
        if (ctx.isDriver) return snap;
        let rows = applyPayloadsToList(snap.Entradas_Estoque, payloads, {
          mapRow: mapEntradaEstoqueRow,
          keyOf: (r) => r.ID_Entrada,
          compare: (a, b) => cmpStr(b.DataHora, a.DataHora),
          limit: 5000
        });
        if (!rows) {
          const data = await restRequestPaginado('entradas_estoque?select=*&order=data_hora.desc,id_entrada.desc', { pagina: 500, teto: 5000 });
          fatiaTruncada = Boolean(data.truncado);
          rows = data.map(mapEntradaEstoqueRow);
        }
        if (rows.length >= 5000) fatiaTruncada = true;
        cacheSeAtual(ENTRADAS_ESTOQUE_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Entradas_Estoque', rows);
        break;
      }
      case 'estoque_saldo': {
        if (ctx.isDriver) return snap;
        let rows = applyPayloadsToList(snap.Estoque_Saldo, payloads, {
          mapRow: mapEstoqueSaldoRow,
          keyOf: (r) => r.id,
          compare: (a, b) => cmpStr(a.Nome_Lote, b.Nome_Lote)
        });
        if (!rows) {
          const data = await restRequestPaginado('estoque_saldo?select=*&order=nome_lote.asc,id.asc', { pagina: 1000, teto: 10000 });
          fatiaTruncada = Boolean(data.truncado);
          rows = data.map(mapEstoqueSaldoRow);
        }
        cacheSeAtual(ESTOQUE_SALDO_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Estoque_Saldo', rows);
        next = withRecomputedProgress(next);
        break;
      }
      case 'passagens_turno': {
        if (ctx.isDriver) return snap;
        const data = await restRequestPaginado('passagens_turno?select=*&order=gerado_em.desc,id.desc', { pagina: 100, teto: 200 });
        fatiaTruncada = Boolean(data.truncado);
        const rows = data.map(mapPassagemTurnoRow);
        cacheSeAtual(PASSAGENS_TURNO_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Passagens_Turno', rows);
        break;
      }
      case 'relatorios_turno': {
        if (ctx.isDriver) return snap;
        const data = await restRequestPaginado('relatorios_turno?select=*&order=data_operacional.desc,gerado_em.desc,id.desc', { pagina: 100, teto: 200 });
        fatiaTruncada = Boolean(data.truncado);
        const rows = data.map(mapRelatorioTurnoRow);
        cacheSeAtual(RELATORIOS_TURNO_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Relatorios_Turno', rows);
        break;
      }
      case 'motorista_turno_eventos': {
        if (ctx.isEstoquista) return snap;
        let rows = applyPayloadsToList(snap.Motorista_Turno_Eventos, payloads, {
          mapRow: mapMotoristaEventoRow,
          keyOf: (r) => r.id_evento,
          compare: (a, b) => cmpStr(a.registrado_em, b.registrado_em),
          limit: 5000,
          keepLast: true,
          inWindow: (r) => Boolean(r.data_operacional) && r.data_operacional >= ctx.minDate
        });
        if (!rows) {
          const data = await restRequestPaginado(`motorista_turno_eventos?select=*&data_operacional=gte.${encodeURIComponent(ctx.minDate)}&order=registrado_em.asc,id_evento.asc`, { pagina: 500, teto: 5000 });
          fatiaTruncada = Boolean(data.truncado);
          rows = mergeMotoristaEventos(data);
        }
        if (rows.length >= 5000) fatiaTruncada = true;
        cacheSeAtual(MOTORISTA_EVENTOS_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Motorista_Turno_Eventos', rows);
        break;
      }
      case 'avarias': {
        if (ctx.isDriver) return snap;
        let rows = applyPayloadsToList(snap.Avarias_Turno || [], payloads, {
          mapRow: mapAvariaRow,
          keyOf: (r) => r.id,
          compare: (a, b) => cmpStr(b.criado_em, a.criado_em),
          limit: 5000,
          inWindow: (r) => Boolean(r.data_ref) && r.data_ref >= ctx.minDate
        });
        if (!rows) {
          const data = await restRequestPaginado(`avarias?select=*&data_ref=gte.${encodeURIComponent(ctx.minDate)}&order=criado_em.desc,id.desc`, { pagina: 500, teto: 5000 });
          fatiaTruncada = Boolean(data.truncado);
          rows = data.map(mapAvariaRow);
        }
        if (rows.length >= 5000) fatiaTruncada = true;
        cacheSeAtual(AVARIAS_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Avarias_Turno', rows);
        break;
      }
      default:
        throw new Error('A6: tabela sem sync por tabela: ' + table);
    }

    // Fatia relida com sucesso sai da lista parcial do snapshot;
    // truncada no teto de paginação continua parcial (pacote 6).
    const restantes = (Array.isArray(snap.partialTables) ? snap.partialTables : [])
      .filter((t) => t !== table);
    if (fatiaTruncada) restantes.push(table);
    next = { ...next, partial: restantes.length > 0, partialTables: restantes };
    if (snapshotGeneration !== geracaoInicio || lastFullSnapshot !== snap) {
      // Outra atualização mais nova aplicou no meio: descarta a
      // fatia velha; quem chama cai para o sync completo fresco.
      throw new Error('A6: geração do snapshot mudou durante a fatia');
    }
    return aplicarSnapshot(next);
  }

  function handleRealtimeEvent(payload) {
    const table = payload && payload.table;
    if (!table) {
      pendingFullSync = true;
      clearTimeout(realtimeDebounceTimer);
      realtimeDebounceTimer = setTimeout(() => runPendingTableSync(false), REALTIME_SYNC_DEBOUNCE_MS);
      return;
    }
    pendingRealtimeTables.add(table);
    if (!pendingRealtimePayloads.has(table)) pendingRealtimePayloads.set(table, []);
    pendingRealtimePayloads.get(table).push(payload);
    if (REALTIME_ESTOQUE_TABLES.has(table)) {
      clearTimeout(realtimeEstoqueDebounceTimer);
      realtimeEstoqueDebounceTimer = setTimeout(() => runPendingTableSync(true), REALTIME_ESTOQUE_DEBOUNCE_MS);
    } else {
      clearTimeout(realtimeDebounceTimer);
      realtimeDebounceTimer = setTimeout(() => runPendingTableSync(false), REALTIME_SYNC_DEBOUNCE_MS);
    }
  }

  // onlyEstoque=true: processa só entradas_estoque/estoque_saldo (timer
  // curto) e deixa as demais tabelas para o timer normal — um evento de
  // outra tabela não atrasa o estoque, e vice-versa.
  // Serializa os syncs por tabela: o timer curto do estoque e o
  // timer geral rodando juntos partiam do mesmo snapshot e um
  // sobrescrevia a fatia do outro no lastFullSnapshot.
  let realtimeSyncChain = Promise.resolve();
  function runPendingTableSync(onlyEstoque = false) {
    realtimeSyncChain = realtimeSyncChain
      .catch(() => {})
      .then(() => runPendingTableSyncOnce(onlyEstoque));
    return realtimeSyncChain;
  }

  async function runPendingTableSyncOnce(onlyEstoque = false) {
    const allTables = [...pendingRealtimeTables];
    const tables = onlyEstoque
      ? allTables.filter((t) => REALTIME_ESTOQUE_TABLES.has(t))
      : allTables;
    if (!tables.length && !pendingFullSync) return;
    tables.forEach((t) => pendingRealtimeTables.delete(t));
    const payloadsByTable = new Map();
    tables.forEach((t) => {
      payloadsByTable.set(t, pendingRealtimePayloads.get(t) || []);
      pendingRealtimePayloads.delete(t);
    });
    const needFull = pendingFullSync;
    pendingFullSync = false;
    // Aba oculta: não sincroniza — o listener de visibilidade faz o
    // sync completo quando a aba voltar (comportamento existente).
    if (document.hidden || !getSession() || !navigator.onLine) return;
    try {
      if (needFull) throw new Error('A6: evento sem tabela');
      let snapshot = lastFullSnapshot;
      for (const table of tables) {
        snapshot = await refreshTableSlice(table, payloadsByTable.get(table) || []);
      }
      if (typeof lastRealtimeHandlers.onSnapshotUpdate === 'function') {
        lastRealtimeHandlers.onSnapshotUpdate(snapshot);
      }
    } catch (_) {
      // Fallback: o sync completo antigo.
      try {
        const snapshot = await sincronizarLeitura();
        if (typeof lastRealtimeHandlers.onSnapshotUpdate === 'function') {
          lastRealtimeHandlers.onSnapshotUpdate(snapshot);
        }
      } catch (_) {}
    }
  }

  // Refresh direcionado do Estoque (11/12/2026): só entradas_estoque +
  // estoque_saldo (2 consultas em paralelo) sobre o último snapshot
  // completo, em vez das ~13 do snapshot inteiro após gravar/estornar.
  // Sem base/offline/motorista: cai para o comportamento anterior.
  async function sincronizarEstoque() {
    const ctx = roleSyncContext();
    if (!lastFullSnapshot || ctx.isDriver || !navigator.onLine || !hasValidSupabaseConfig()) {
      return sincronizarLeitura();
    }
    // Não compete com um sync completo em andamento (o snapshot
    // dele é mais novo que a base daqui).
    if (syncInFlight) {
      try { await syncInFlight; } catch (_) {}
      if (!lastFullSnapshot) return sincronizarLeitura();
    }
    const geracaoInicio = snapshotGeneration;
    const baseSnapshot = lastFullSnapshot;
    // Cada fatia falha sozinha: erro mantém snapshot/cache bons e
    // marca parcial, em vez de descartar a outra fatia que deu certo.
    const [entradasSlice, saldoSlice, configSlice] = await Promise.all([
      restRequestPaginado('entradas_estoque?select=*&order=data_hora.desc,id_entrada.desc', { pagina: 500, teto: 5000 })
        .then((data) => ({ ok: Array.isArray(data), data, truncado: Boolean(data && data.truncado) }))
        .catch(() => ({ ok: false, data: null })),
      restRequestPaginado('estoque_saldo?select=*&order=nome_lote.asc,id.asc', { pagina: 1000, teto: 10000 })
        .then((data) => ({ ok: Array.isArray(data), data, truncado: Boolean(data && data.truncado) }))
        .catch(() => ({ ok: false, data: null })),
      restRequest(ctx.isEstoquista ? CONFIG_FROTA_ESTOQUISTA_QUERY : 'config_frota?select=*')
        .then((data) => ({ ok: Array.isArray(data), data }))
        .catch(() => ({ ok: false, data: null }))
    ]);
    if (snapshotGeneration !== geracaoInicio && lastFullSnapshot) {
      return lastFullSnapshot;
    }
    let next = baseSnapshot;
    const partial = new Set(Array.isArray(next.partialTables) ? next.partialTables : []);
    if (entradasSlice.ok) {
      const entradas = entradasSlice.data.map(mapEntradaEstoqueRow);
      localStorage.setItem(ENTRADAS_ESTOQUE_CACHE_KEY, JSON.stringify(entradas));
      next = withReplacedSlice(next, 'Entradas_Estoque', entradas);
      if (entradasSlice.truncado) partial.add('entradas_estoque');
      else partial.delete('entradas_estoque');
    } else {
      partial.add('entradas_estoque');
    }
    if (saldoSlice.ok) {
      const saldo = saldoSlice.data.map(mapEstoqueSaldoRow);
      localStorage.setItem(ESTOQUE_SALDO_CACHE_KEY, JSON.stringify(saldo));
      next = withReplacedSlice(next, 'Estoque_Saldo', saldo);
      if (saldoSlice.truncado) partial.add('estoque_saldo');
      else partial.delete('estoque_saldo');
    } else {
      partial.add('estoque_saldo');
    }
    if (configSlice.ok) {
      const configFrota = parseConfigFrotaRows(configSlice.data);
      localStorage.setItem(CONFIG_FROTA_CACHE_KEY, JSON.stringify(configFrota));
      next = withReplacedSlice(next, 'Config_Frota', configFrota);
      partial.delete('config_frota');
    } else {
      partial.add('config_frota');
    }
    next = withRecomputedProgress(next);
    const partialTables = [...partial].sort();
    next = { ...next, partial: partialTables.length > 0, partialTables };
    return aplicarSnapshot(next);
  }

  async function subscribeRealtime(onSnapshotUpdate, onStatusChange) {
    // Só o socket: handlers/bloqueio são tratados aqui (stopRealtime
    // público, do logout, limpa handlers e reseta o bloqueio).
    teardownRealtimeSocketOnly();
    lastRealtimeHandlers = { onSnapshotUpdate, onStatusChange };
    bindLifecycleListeners();

    if (realtimeBlockedByNetwork) return;

    const sb = getSupabase();
    if (!sb) return;

    try {
      const channel = sb
        .channel(`byd-entrega-live-${Date.now()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'controle_turnos' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'apontamentos' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'lotes' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'recursos_turno' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'usuarios' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'modelos' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'frotas_patio' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'ciclos_viagens' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'config_frota' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'estoque_saldo' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'entradas_estoque' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'motorista_turno_eventos' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'passagens_turno' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'relatorios_turno' }, handleRealtimeEvent)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'avarias' }, handleRealtimeEvent);
      realtimeChannel = channel;
      realtimeChannelDead = false;
      channel.subscribe((status) => {
        // Status de canal antigo (CLOSED tardio) não derruba o novo.
        if (realtimeChannel !== channel) return;
        realtimeConnected = status === 'SUBSCRIBED';
        if (realtimeConnected) {
          realtimeFailures = 0;
          realtimeBlockedByNetwork = false;
        } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
          realtimeChannelDead = true;
          realtimeFailures += 1;
          if (realtimeFailures >= MAX_REALTIME_FAILURES) {
            realtimeBlockedByNetwork = true;
            teardownRealtimeSocketOnly();
          }
        }
        if (typeof lastRealtimeHandlers.onStatusChange === 'function') {
          lastRealtimeHandlers.onStatusChange(status, realtimeConnected);
        }
        });
    } catch (_) {
      // Sem polling de reserva aqui: quem cobre a queda do realtime
      // é o polling com backoff do app.js (item 1).
    }
  }

  function stopRealtime() {
    teardownRealtimeSocketOnly();
    // Logout/parada explícita: sem handlers velhos para o listener
    // de rede chamar, e o próximo login tenta o realtime do zero.
    lastRealtimeHandlers = { onSnapshotUpdate: null, onStatusChange: null };
    realtimeFailures = 0;
    realtimeBlockedByNetwork = false;
  }

  async function testConnection() {
    return sendOrQueue({ action: 'test_connection' });
  }

  async function syncAll() {
    const sent = await syncQueue();
    let snapshot;
    try {
      snapshot = await sincronizarLeitura();
    } catch (error) {
      if (isAuthorizationError(error)) throw error;
      snapshot = offlineSnapshot();
    }
    return { sent, records: getCache(), snapshot };
  }

  // Boot: cache de versao antiga sem dono, ou de outro usuario,
  // nao entra na primeira tela. Sessao salva do mesmo dono mantem
  // o cache (offline continua funcionando para ele).
  try {
    const savedSession = getSession();
    if (savedSession && savedSession.Matricula) reconcileCacheOwner(savedSession);
    else clearOperationalCaches();
  } catch (_) { try { clearOperationalCaches(); } catch (_) {} }

  return {
    getApiUrl,
    setApiUrl,
    getCache,
    setCache,
    getQueue,
    getQueueErrors,
    clearQueueErrors,
    sendOrQueue,
    syncQueue,
    syncAll,
    authenticate,
    getSession,
    setSession,
    clearSession,
    startGuestCoordinatorSession,
    isGuestSession,
    getAdminCache,
    setAdminCache,
    testConnection,
    getCachedUsers,
    getCachedResources,
    getCachedShiftControls,
    isShiftClosedForOperator,
    getCachedEntradas,
    getCachedEntradasEstoque: getCachedEntradas,
    getSnapshot: () => lastFullSnapshot,
    getCachedEstoqueSaldo,
    getCachedPassagens,
    getCachedRelatorios,
    sincronizarLeitura,
    sincronizarEstoque,
    subscribeRealtime,
    stopRealtime,
    isRealtimeConnected,
    removeLotFromLocal,
    getLotProgress: () => readArray(LOT_PROGRESS_KEY, []),
    getCachedFrotasPatio: () => readArray(FROTAS_PATIO_CACHE_KEY, []),
    getCachedCiclosViagens: () => readArray(CICLOS_VIAGENS_CACHE_KEY, []),
    getCachedApontamentos: () => window.Util.registrosComCorrecoes(getCache(), getCachedConfigFrota().correcoes_conferencia),
    getCachedConfigFrota,
    getCachedMotoristaEventos,
    getCachedAvarias
  };
})();