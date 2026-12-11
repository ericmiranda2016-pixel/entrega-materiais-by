/*
 * Entrega de Materiais — sistema de operação do pátio.
 * © 2026 Eric Miranda — responsável pela criação do sistema,
 * desenvolvido para a operação da BYD Auto Brasil.
 */
const DB = (() => {
  'use strict';

  // =========================================================================
  // 1. CONFIGURAÇÃO DO SUPABASE (TEMPO REAL + REST DIRETO)
  // =========================================================================
  const SUPABASE_URL = 'https://nsyrvgmdkdhznexbsqwz.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_5RdyvbPoKKpDgBMJEiNgcQ_bGxQ7yIz';
  const DEFAULT_API_URL = '';
  const LEGACY_DEAD_SCRIPT_ID = 'AKfycbxhdG44T6jX-f7_iH1xH28Q0lT-q0y8P1B-3l2gR9s2wK60';

  // Economia de Egress (Plano Free 5GB/mês): janela de leitura operacional em dias
  const DATA_WINDOW_DAYS_GESTAO = 3;
  const DATA_WINDOW_DAYS_MOTORISTA = 2;
  const FALLBACK_POLL_INTERVAL_MS = 45000;
  const MAX_REALTIME_FAILURES = 2;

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

  const ALLOWED_ROLES = ['ADMIN_GERAL', 'COORDENADOR', 'LIDER_TURNO', 'SUPORTE_TURNO', 'OPERADOR', 'MOTORISTA', 'ESTOQUISTA'];

  const FALLBACK_SHIFT_CONTROLS = [
    { Turno: 'Turno A', Status: 'ABERTO', Atualizado_Por: 'Sistema', Atualizado_Em: '' },
    { Turno: 'Turno B', Status: 'ABERTO', Atualizado_Por: 'Sistema', Atualizado_Em: '' },
    { Turno: 'Turno C', Status: 'ABERTO', Atualizado_Por: 'Sistema', Atualizado_Em: '' }
  ];

  const FALLBACK_USERS = [
    { Matricula: '9165', Nome: 'Eric Miranda', PIN: '9165', Perfil: 'ADMIN_GERAL', Turno_Vinculado: 'TODOS', Ativo: 'SIM' },
    { Matricula: '1001', Nome: 'Admin Reserva', PIN: '1234', Perfil: 'ADMIN_GERAL', Turno_Vinculado: 'TODOS', Ativo: 'SIM' },
    { Matricula: '1002', Nome: 'Daniela Menezes', PIN: '2026', Perfil: 'LIDER_TURNO', Turno_Vinculado: 'Turno B', Ativo: 'SIM' },
    { Matricula: '1003', Nome: 'Operador Pátio', PIN: '0000', Perfil: 'OPERADOR', Turno_Vinculado: 'Turno B', Ativo: 'SIM' }
  ];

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
  let realtimeFailures = 0;
  let realtimeBlockedByNetwork = false;
  let realtimeDebounceTimer = null;
  let realtimePollingTimer = null;
  let lifecycleListenersBound = false;
  let lastRealtimeHandlers = { onSnapshotUpdate: null, onStatusChange: null };
  let syncInFlight = null;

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
        throw new Error(msg);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function isRealtimeConnected() {
    return realtimeConnected;
  }

  function getApiUrl() {
    const savedUrl = String(localStorage.getItem(CONFIG_KEY) || '').trim();
    if (savedUrl && savedUrl.includes(LEGACY_DEAD_SCRIPT_ID)) {
      localStorage.removeItem(CONFIG_KEY);
      return DEFAULT_API_URL;
    }
    return savedUrl || DEFAULT_API_URL;
  }

  function setApiUrl(url) {
    const value = String(url || '').trim();
    if (!value) {
      localStorage.removeItem(CONFIG_KEY);
      return;
    }
    localStorage.setItem(CONFIG_KEY, value);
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
    return apiError(msg || 'Erro no banco de dados Supabase.', 'SERVER_ERROR');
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
  function mapUserRow(row) {
    return {
      Matricula: String(row.matricula || row.Matricula || '').trim(),
      Nome: String(row.nome || row.Nome || '').trim(),
      PIN: String(row.pin || row.PIN || '').padStart(4, '0'),
      Perfil: String(row.perfil || row.Perfil || 'OPERADOR').toUpperCase(),
      Turno_Vinculado: String(row.turno_vinculado || row.Turno_Vinculado || 'Turno B'),
      Ativo: String(row.ativo || row.Ativo || 'SIM').toUpperCase()
    };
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
    const d = new Date(when.getTime());
    const key = String(turno || '').replace(/^Turno\s+/i, '').trim().toUpperCase();
    const limite = tipo === 'PASSAGEM' ? 12 : 9;
    if (key === 'C' && d.getHours() < limite) d.setDate(d.getDate() - 1);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function buildMotoristaEvento({ tipo, motorista, matricula, frota, turno, registradoEm }) {
    const when = registradoEm ? new Date(registradoEm) : new Date();
    const validWhen = Number.isNaN(when.getTime()) ? new Date() : when;
    const turnoNorm = ['A', 'B', 'C'].includes(String(turno || '').replace(/^Turno\s+/i, '').trim().toUpperCase())
      ? `Turno ${String(turno).replace(/^Turno\s+/i, '').trim().toUpperCase()}`
      : 'Turno B';
    return {
      id_evento: `EV-${validWhen.getTime()}-${Math.random().toString(36).slice(2, 9)}`,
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
      restRequest('motorista_turno_eventos', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: evento
      }).catch(() => {});
    } catch (_) {}
  }


  function mapShiftControlRow(row) {
    const rawTurn = String(row.turno || row.Turno || '').trim();
    const key = rawTurn.replace(/^Turno\s+/i, '').trim().toUpperCase();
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
      'Dia Turno C': 56
    };
  }

  function parseConfigFrotaRows(rows) {
    const base = defaultConfigFrota();
    (Array.isArray(rows) ? rows : []).forEach((item) => {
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
      return {
        ...defaultConfigFrota(),
        ...(saved && typeof saved === 'object' ? saved : {})
      };
    } catch (_) {
      return defaultConfigFrota();
    }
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
      if (/^TODOS$/i.test(turnValue)) return 'TODOS';
      if (/^GERAL$/i.test(turnValue)) return 'Geral';
      if (/^Turno\s+[ABC]$/i.test(turnValue)) return `Turno ${turnValue.slice(-1).toUpperCase()}`;
      if (/^[ABC]$/i.test(turnValue)) return `Turno ${turnValue.toUpperCase()}`;
      return turnValue || 'Turno B';
    };
    // COORDENADOR (somente leitura): sem turno vinculado, enxerga A/B/C
    // e Geral — vínculo forçado TODOS mesmo se o cadastro vier com turno.
    const linkedTurn = perfil === 'COORDENADOR'
      ? 'TODOS'
      : normalizeTurn(source.Turno_Vinculado || user.Turno_Vinculado || source.Turno);
    const turn = normalizeTurn(source.Turno || (perfil === 'ADMIN_GERAL' ? 'Turno B' : perfil === 'COORDENADOR' ? 'Geral' : linkedTurn));
    return {
      ...source,
      Matricula: matricula,
      Nome: nome,
      Perfil: perfil,
      Turno: turn,
      Turno_Vinculado: linkedTurn,
      user: {
        ...user,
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
    localStorage.setItem(SESSION_KEY, JSON.stringify(normalized));
    sessionStorage.removeItem(LEGACY_SESSION_KEY);
    return normalized;
  }

  function clearSession() {
    stopRealtime();
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(LEGACY_SESSION_KEY);
  }

  function getAdminCache() {
    try { return JSON.parse(localStorage.getItem(ADMIN_CACHE_KEY) || 'null'); }
    catch (_) { return null; }
  }

  function setAdminCache(data) {
    localStorage.setItem(ADMIN_CACHE_KEY, JSON.stringify(data || {}));
  }

  function getCachedUsers() {
    const cached = readArray(USER_CACHE_KEY, []);
    const source = cached.length ? cached : FALLBACK_USERS;
    return source.map(mapUserRow);
  }

  function getCachedResources() {
    const cached = readArray(RESOURCE_CACHE_KEY, []);
    const source = cached.length ? cached : FALLBACK_RESOURCES;
    return source.map(mapResourceRow);
  }

  async function refreshGasTokenSilently(matricula, pin, turno) {
    const url = getApiUrl();
    if (!url || !navigator.onLine) return '';
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'login', Matricula: matricula, PIN: pin, Turno: turno }),
        redirect: 'follow'
      });
      if (!response.ok) return '';
      const result = await response.json();
      if (result && result.token) {
        const current = getSession();
        if (current && current.Matricula === matricula) {
          setSession({ ...current, gasToken: result.token });
        }
        return result.token;
      }
    } catch (_) {}
    return '';
  }

  function authenticateLocal(matricula, pin, turno) {
    const local = getCachedUsers().find((u) => {
      if (u.Ativo !== 'SIM' || u.PIN !== pin) return false;
      if (matricula) return u.Matricula === matricula;
      return u.Perfil === 'MOTORISTA';
    });
    if (!local) throw apiError('Matrícula, PIN ou status inválido.', 'INVALID_CREDENTIALS');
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
            sb.from('usuarios').select('*').eq('matricula', matricula).maybeSingle(),
            6000
          );
          if (error) throw error;
          return data;
        }
        if (pin) {
          const { data, error } = await withTimeout(
            sb.from('usuarios').select('*').eq('pin', pin).eq('perfil', 'MOTORISTA').eq('ativo', 'SIM').limit(2),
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
      const rows = await restRequest(`usuarios?select=*&matricula=eq.${encodeURIComponent(matricula)}&limit=1`);
      return Array.isArray(rows) && rows.length ? rows[0] : null;
    }
    if (pin) {
      const rows = await restRequest(
        `usuarios?select=*&pin=eq.${encodeURIComponent(pin)}&perfil=eq.MOTORISTA&ativo=eq.SIM&limit=2`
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

      const user = mapUserRow(data);
      if (user.PIN !== pin || user.Ativo !== 'SIM') {
        throw apiError('Matrícula, PIN ou status inválido.', 'INVALID_CREDENTIALS');
      }
      if (!ALLOWED_ROLES.includes(user.Perfil)) {
        throw apiError('Perfil sem permissão de acesso.', 'FORBIDDEN');
      }
      const selectedTurn = ['ADMIN_GERAL', 'COORDENADOR'].includes(user.Perfil) ? turno : user.Turno_Vinculado;
      if (getApiUrl()) {
        refreshGasTokenSilently(user.Matricula, pin, selectedTurn);
      }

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

  // =========================================================================
  // 4. ESPELHO OPCIONAL PARA GOOGLE SHEETS (SOMENTE SE CONFIGURADO)
  // =========================================================================
  async function mirrorToSheets(payload) {
    const url = getApiUrl();
    if (!url || !navigator.onLine) return false;
    const session = getSession();
    if (!session) return false;

    let gasToken = session.gasToken || '';
    if (!gasToken) {
      const cachedUser = getCachedUsers().find((u) => u.Matricula === session.Matricula);
      if (cachedUser && cachedUser.PIN) {
        gasToken = await refreshGasTokenSilently(session.Matricula, cachedUser.PIN, session.Turno);
      }
    }
    if (!gasToken) return false;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ ...payload, _sessionToken: gasToken, _queuedBy: session.Matricula }),
        redirect: 'follow'
      });
      if (!response.ok) return false;
      const result = await response.json();
      if (result && result.ok !== false && result.status !== 'error') {
        markSheetsSyncedInSupabase(payload);
        return true;
      }
    } catch (_) {}
    return false;
  }

  async function markSheetsSyncedInSupabase(payload) {
    try {
      if (['criar_viagem', 'criar_apontamento'].includes(payload.action) && Array.isArray(payload.itens)) {
        const ids = payload.itens.map((i) => i.ID_Apontamento).filter(Boolean);
        if (ids.length) {
          await restRequest(`apontamentos?id_apontamento=in.(${ids.map(encodeURIComponent).join(',')})`, {
            method: 'PATCH',
            body: { sheets_synced: true }
          });
        }
      } else if (['editar_apontamento', 'reverse', 'estornar_apontamento'].includes(payload.action) && payload.ID_Apontamento) {
        await restRequest(`apontamentos?id_apontamento=eq.${encodeURIComponent(payload.ID_Apontamento)}`, {
          method: 'PATCH',
          body: { sheets_synced: true }
        });
      } else if (['salvar_lote', 'criar_lote'].includes(payload.action) && payload.ID_Lote) {
        await restRequest(`lotes?id_lote=eq.${encodeURIComponent(payload.ID_Lote)}`, {
          method: 'PATCH',
          body: { sheets_synced: true }
        });
      } else if (['registrar_entrada', 'estornar_entrada'].includes(payload.action) && payload.ID_Entrada) {
        await restRequest(`entradas_estoque?id_entrada=eq.${encodeURIComponent(payload.ID_Entrada)}`, {
          method: 'PATCH',
          body: { sheets_synced: true }
        });
      }
    } catch (_) {}
  }

  // =========================================================================
  // 5. OPERAÇÕES DE ESCRITA NO SUPABASE (REST DIRETO) + FILA OFFLINE
  // =========================================================================
  function assertPermission(session, checkFn, message = 'Seu perfil não tem permissão para esta ação.') {
    if (!session) throw apiError('Faça login para continuar.', 'AUTH_REQUIRED');
    if (!checkFn()) throw apiError(message, 'FORBIDDEN');
  }

  function turnKey(value) {
    return String(value || '').replace(/^Turno\s+/i, '').trim().toUpperCase();
  }

  function normalizeShiftForSql(value) {
    const key = turnKey(value);
    if (key === 'A') return 'Turno A';
    if (key === 'B') return 'Turno B';
    if (key === 'C') return 'Turno C';
    return 'Turno B';
  }

  function buildStockKeyId(modelo, lote, componente) {
    return `${String(modelo || '').trim().toUpperCase()}|${String(lote || '').trim().toLocaleLowerCase('pt-BR')}|${String(componente || '').trim().toLocaleLowerCase('pt-BR')}`;
  }

  function diffMinutes(startIso, endIso) {
    const s = new Date(startIso || '').getTime();
    const e = new Date(endIso || '').getTime();
    if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return 0;
    return Math.round((e - s) / 60000);
  }

  function isSameDriverRecord(frotaRow, motoristaNome, matricula) {
    if (!frotaRow) return false;
    const rowMat = String(frotaRow.matricula_atual || '').trim();
    const rowNome = String(frotaRow.motorista_atual || '').trim().toUpperCase();
    const mat = String(matricula || '').trim();
    const nome = String(motoristaNome || '').trim().toUpperCase();
    if (mat && rowMat && mat === rowMat) return true;
    if (nome && rowNome && nome === rowNome) return true;
    return false;
  }

  function isFrotaOccupiedByOther(frotaRow, motoristaNome, matricula) {
    if (!frotaRow) return false;
    const status = String(frotaRow.status || 'AGUARDANDO_TURNO').trim().toUpperCase();
    if (status === 'AGUARDANDO_TURNO' || status === 'MANUTENCAO') return false;
    const hasHolder = Boolean(String(frotaRow.motorista_atual || '').trim() || String(frotaRow.matricula_atual || '').trim());
    if (!hasHolder) return false;
    return !isSameDriverRecord(frotaRow, motoristaNome, matricula);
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

    // COORDENADOR é somente leitura de verdade: nenhuma ação de escrita
    // passa pela camada de dados, mesmo chamada direto (sem botão na UI).
    if (role === 'COORDENADOR') {
      throw apiError('Perfil Coordenador é somente leitura: Cockpit, Relatórios e Frotas para acompanhar, sem alterar a operação.', 'FORBIDDEN');
    }

    try {
      if (payload.action === 'test_connection') {
        await restRequest('usuarios?select=matricula&limit=1');
        const mirrored = await mirrorToSheets({ action: 'test_connection' });
        return {
          ok: true,
          message: mirrored
            ? 'Supabase + Espelho Google Sheets conectados com sucesso!'
            : 'Supabase conectado e sincronizado com sucesso!'
        };
      }

      if (payload.action === 'alterar_status_turno') {
        assertPermission(
          session,
          () => isAdmin || isLeader || isSupport,
          'Apenas Liderança, Suporte ou Admin Geral podem abrir ou encerrar turnos.'
        );
        const targetTurn = normalizeShiftForSql(payload.Turno || session.Turno);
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

        const allControls = await restRequest('controle_turnos?select=*&order=turno.asc');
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
          () => isEstoquista || isAdmin || isLeader || isSupport,
          'Apenas Estoquista, Liderança ou Admin podem registrar entradas no estoque.'
        );

        const qtd = Math.trunc(Number(payload.Qtd_Recebida));
        const nomeLote = String(payload.Nome_Lote || '').trim();
        const modeloBase = String(payload.Modelo_Base || '').trim().toUpperCase();
        const componente = String(payload.Componente || '').trim();
        const turno = normalizeShiftForSql(payload.Turno || session.Turno);
        const isAvulso = nomeLote.toUpperCase() === 'AVULSO';

        if (!Number.isInteger(qtd) || qtd <= 0) {
          throw apiError('A quantidade recebida deve ser um número inteiro maior que zero.', 'INVALID_INPUT');
        }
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
          (c) => c.Nome.toLocaleLowerCase('pt-BR') === componente.toLocaleLowerCase('pt-BR')
        );
        if (!compCatalog) {
          throw apiError(`Componente "${componente}" não pertence ao modelo ${modeloBase}.`, 'INVALID_INPUT');
        }

        // Valida lote ativo (exceto pool AVULSO) e teto Entrado + qtd <= Meta (D5)
        if (!isAvulso) {
          const lotRows = await restRequest(
            `lotes?select=id_lote&nome_lote=ilike.${encodeURIComponent(nomeLote)}&modelo_base=ilike.${encodeURIComponent(modeloBase)}&ativo=eq.SIM&limit=1`
          );
          if (!Array.isArray(lotRows) || !lotRows.length) {
            throw apiError(`Lote "${nomeLote}" (${modeloBase}) não está ativo ou não foi encontrado.`, 'NOT_FOUND');
          }

          const stockId = buildStockKeyId(modeloBase, nomeLote, compCatalog.Nome);
          const saldoRows = await restRequest(`estoque_saldo?select=entrado_total,enviado_total,meta&id=eq.${encodeURIComponent(stockId)}&limit=1`);
          const currentSaldo = Array.isArray(saldoRows) && saldoRows.length ? saldoRows[0] : null;
          const entradoAtual = Number(currentSaldo?.entrado_total) || 0;
          const metaOficial = Number(compCatalog.Meta) || 0;

          // Teto de entrada: meta, ou o total já enviado ao piso se ele
          // passou da meta (acerto de divergência "Piso sem Entrada" —
          // sem isso o acerto era cortado/bloqueado e o furo nunca baixava).
          let tetoEntrada = metaOficial;
          if (entradoAtual + qtd > metaOficial) {
            let enviadoAtual = Number(currentSaldo?.enviado_total) || 0;
            try {
              const apRows = await restRequest(
                `apontamentos?select=qtd_enviada,status&modelo_base=ilike.${encodeURIComponent(modeloBase)}&nome_lote=ilike.${encodeURIComponent(nomeLote)}&componente=ilike.${encodeURIComponent(compCatalog.Nome)}&limit=1000`
              );
              const enviadoApont = (Array.isArray(apRows) ? apRows : [])
                .filter((r) => String(r.status || '').toUpperCase() !== 'ESTORNADO')
                .reduce((sum, r) => sum + (Number(r.qtd_enviada) || 0), 0);
              enviadoAtual = Math.max(enviadoAtual, enviadoApont);
            } catch (_) {}
            tetoEntrada = Math.max(metaOficial, enviadoAtual);
          }
          if (entradoAtual + qtd > tetoEntrada && !(payload.forcar_excedente && (isAdmin || isLeader))) {
            throw apiError(
              `Quantidade (${entradoAtual + qtd}) ultrapassa a meta do lote (${metaOficial} paletes). Falta receber: ${Math.max(0, tetoEntrada - entradoAtual)}.`,
              'INVALID_INPUT'
            );
          }
        }

        const nowIso = payload.DataHora || new Date().toISOString();
        const idEntrada = String(payload.ID_Entrada || `EN-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`);
        const row = {
          id_entrada: idEntrada,
          data_hora: nowIso,
          data_ref: String(payload.Data_Ref || nowIso.slice(0, 10)),
          hora_ref: String(payload.Hora_Ref || new Date().toTimeString().slice(0, 8)),
          estoquista: String(payload.Estoquista || session.Nome).trim(),
          matricula_estoquista: String(payload.Matricula_Estoquista || session.Matricula).trim(),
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

        await restRequest('entradas_estoque?on_conflict=id_entrada', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: row
        });

        mirrorToSheets({ ...payload, ...row, ID_Entrada: idEntrada });

        // Lê o saldo atualizado pelo trigger para feedback imediato
        const updatedSaldoRows = await restRequest(
          `estoque_saldo?select=*&id=eq.${encodeURIComponent(buildStockKeyId(modeloBase, row.nome_lote, compCatalog.Nome))}&limit=1`
        ).catch(() => []);
        const updatedSaldo = Array.isArray(updatedSaldoRows) && updatedSaldoRows.length
          ? mapEstoqueSaldoRow(updatedSaldoRows[0])
          : null;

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
          () => isEstoquista || isAdmin || isLeader || isSupport,
          'Apenas Estoquista, Liderança ou Admin podem estornar entradas de estoque.'
        );

        const idEntrada = String(payload.ID_Entrada || '').trim();
        const motivo = String(payload.Motivo_Estorno || '').trim();
        if (!idEntrada) throw apiError('ID da entrada não informado.', 'INVALID_INPUT');
        if (!motivo) throw apiError('O motivo do estorno é obrigatório.', 'INVALID_INPUT');

        const horaAgora = new Date().toLocaleTimeString('pt-BR');
        const auditoria = `Estornado por ${session.Nome} (${session.Matricula}) às ${horaAgora}: ${motivo}`;

        await restRequest(`entradas_estoque?id_entrada=eq.${encodeURIComponent(idEntrada)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: {
            status: 'ESTORNADO',
            motivo_estorno: motivo,
            observacao_auditoria: auditoria
          }
        });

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
      if (payload.action === 'assumir_frota') {
        const frota = String(payload.frota || '').trim().toUpperCase();
        if (!frota) throw apiError('Selecione uma frota válida.', 'INVALID_INPUT');

        const motorista = String(payload.motorista || session.Nome).trim().toUpperCase();
        const matricula = String(payload.matricula || session.Matricula).trim();
        const turno = normalizeShiftForSql(payload.turno || session.Turno);

        const allPatio = await restRequest('frotas_patio?select=*');
        const otherActive = (Array.isArray(allPatio) ? allPatio : []).find(
          (row) => row.frota !== frota && isSameDriverRecord(row, motorista, matricula) &&
            !['AGUARDANDO_TURNO', 'MANUTENCAO'].includes(String(row.status || '').toUpperCase())
        );
        if (otherActive) {
          throw apiError(
            `Você já está conduzindo a frota ${otherActive.frota}. Faça a passagem de turno dela antes de assumir outra.`,
            'FORBIDDEN'
          );
        }

        const current = (Array.isArray(allPatio) ? allPatio : []).find((row) => row.frota === frota) || null;
        if (current && current.status === 'MANUTENCAO' && !payload.forcar) {
          throw apiError(`A frota ${frota} está sinalizada em MANUTENÇÃO.`, 'FORBIDDEN');
        }
        if (isFrotaOccupiedByOther(current, motorista, matricula)) {
          throw apiError(
            `Frota bloqueada! Em condução por ${current.motorista_atual} (${current.turno_atual || 'outro turno'}). Aguarde a passagem de turno.`,
            'FORBIDDEN'
          );
        }

        const nowIso = new Date().toISOString();
        const localAtual = String(payload.local_atual || current?.local_atual || 'Tenda 10').trim();
        const pontoRef = payload.ponto_referencia !== undefined
          ? String(payload.ponto_referencia).trim()
          : String(current?.ponto_referencia || '').trim();

        const updateBody = {
          local_atual: localAtual,
          ponto_referencia: pontoRef,
          status: 'DISPONIVEL',
          motorista_atual: motorista,
          matricula_atual: matricula,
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
            const latestRows = await restRequest(`frotas_patio?select=*&frota=eq.${encodeURIComponent(frota)}&limit=1`);
            const holder = Array.isArray(latestRows) && latestRows[0]?.motorista_atual
              ? latestRows[0].motorista_atual
              : 'outro motorista';
            throw apiError(
              `Frota bloqueada! Acabou de ser assumida por ${holder}.`,
              'FORBIDDEN'
            );
          }
        } else {
          await restRequest('frotas_patio?on_conflict=frota', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: { frota, ...updateBody }
          });
        }

        if (!payload._eventoRegistrado) {
          recordMotoristaEventoBestEffort(buildMotoristaEvento({
            tipo: 'INICIO', motorista, matricula, frota, turno,
            registradoEm: payload._eventoEm || nowIso
          }));
        }
        return { ok: true, mensagem: `${frota} assumida em ${localAtual}!` };
      }

      if (payload.action === 'passar_turno_frota') {
        const frota = String(payload.frota || '').trim().toUpperCase();
        if (!frota) throw apiError('Frota não informada.', 'INVALID_INPUT');

        const canForceRelease = (isAdmin || isLeader || isSupport) && Boolean(payload.forcar_gestao);
        const existingRows = await restRequest(`frotas_patio?select=*&frota=eq.${encodeURIComponent(frota)}&limit=1`);
        const current = Array.isArray(existingRows) && existingRows.length ? existingRows[0] : null;

        if (current && !canForceRelease && isFrotaOccupiedByOther(current, session.Nome, session.Matricula)) {
          throw apiError(
            `Apenas ${current.motorista_atual} ou a liderança pode encerrar o turno desta frota.`,
            'FORBIDDEN'
          );
        }

        const nowIso = new Date().toISOString();
        const ultimoMotorista = canForceRelease
          ? String(current?.motorista_atual || payload.motorista || session.Nome).trim().toUpperCase()
          : String(payload.motorista || session.Nome).trim().toUpperCase();
        const ultimoTurno = canForceRelease
          ? normalizeShiftForSql(current?.turno_atual || payload.turno || session.Turno)
          : normalizeShiftForSql(payload.turno || session.Turno);

        await restRequest('frotas_patio?on_conflict=frota', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: {
            frota,
            local_atual: String(payload.local_atual || current?.local_atual || 'Tenda 10').trim(),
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
          }
        });
        if (!payload._eventoRegistrado) {
          recordMotoristaEventoBestEffort(buildMotoristaEvento({
            tipo: 'PASSAGEM', motorista: ultimoMotorista, matricula: session.Matricula,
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

      if (payload.action === 'manutencao_frota') {
        const frota = String(payload.frota || '').trim().toUpperCase();
        const emManutencao = payload.ativo !== false;
        const nowIso = new Date().toISOString();

        await restRequest('frotas_patio?on_conflict=frota', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: {
            frota,
            local_atual: String(payload.local_atual || 'Oficina / Pátio').trim(),
            ponto_referencia: String(payload.ponto_referencia || '').trim(),
            status: emManutencao ? 'MANUTENCAO' : 'AGUARDANDO_TURNO',
            motorista_atual: '',
            matricula_atual: '',
            turno_atual: '',
            ultimo_motorista: String(payload.motorista || session.Nome).trim().toUpperCase(),
            ultimo_turno: normalizeShiftForSql(payload.turno || session.Turno),
            etapa_inicio: nowIso,
            observacao: emManutencao ? String(payload.observacao || 'Problemas técnicos com a frota.').trim() : '',
            atualizado_em: nowIso
          }
        });
        return {
          ok: true,
          mensagem: emManutencao
            ? `${frota} sinalizada em MANUTENÇÃO.`
            : `${frota} liberada da manutenção para o pátio.`
        };
      }

      if (payload.action === 'iniciar_carregamento_frota') {
        await assertShiftOpenForOperator(session, payload.turno || session.Turno, true);
        const nowIso = payload.inicio_carregamento || new Date().toISOString();
        const frota = String(payload.frota || '').trim().toUpperCase();
        const origem = String(payload.origem || 'Tenda 10').trim();
        const idViagem = String(payload.id_viagem || `VG-${Date.now()}`).trim();
        const turno = normalizeShiftForSql(payload.turno || session.Turno);
        const motorista = String(payload.motorista || session.Nome).trim().toUpperCase();
        const matricula = String(payload.matricula || session.Matricula).trim();

        const existingRows = await restRequest(`frotas_patio?select=*&frota=eq.${encodeURIComponent(frota)}&limit=1`);
        const current = Array.isArray(existingRows) && existingRows.length ? existingRows[0] : null;
        if (isFrotaOccupiedByOther(current, motorista, matricula)) {
          throw apiError(
            `Frota bloqueada! Em condução por ${current.motorista_atual}.`,
            'FORBIDDEN'
          );
        }

        await restRequest('ciclos_viagens?on_conflict=id_viagem', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: {
            id_viagem: idViagem,
            data_ref: String(payload.data_ref || nowIso.slice(0, 10)),
            turno,
            matricula,
            motorista,
            frota,
            origem,
            destino: '',
            inicio_carregamento: nowIso,
            status: 'EM_CURSO',
            atualizado_em: nowIso
          }
        });

        await restRequest('frotas_patio?on_conflict=frota', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: {
            frota,
            local_atual: origem,
            ponto_referencia: '',
            status: 'CARREGANDO',
            motorista_atual: motorista,
            matricula_atual: matricula,
            turno_atual: turno,
            destino: '',
            viagem_atual_id: idViagem,
            etapa_inicio: nowIso,
            atualizado_em: nowIso
          }
        });

        return { ok: true, id_viagem: idViagem };
      }

      if (payload.action === 'avancar_etapa_frota') {
        const etapa = String(payload.etapa || '').toUpperCase();
        const nowIso = payload.timestamp || new Date().toISOString();
        const frota = String(payload.frota || '').trim().toUpperCase();
        const idViagem = String(payload.id_viagem || '').trim();
        const motorista = String(payload.motorista || session.Nome).trim().toUpperCase();
        const matricula = String(payload.matricula || session.Matricula).trim();
        const turno = normalizeShiftForSql(payload.turno || session.Turno);

        let ciclo = null;
        if (idViagem) {
          const rows = await restRequest(`ciclos_viagens?select=*&id_viagem=eq.${encodeURIComponent(idViagem)}&limit=1`);
          ciclo = Array.isArray(rows) && rows.length ? rows[0] : null;
        }

        if (etapa === 'SAIDA_ROTA') {
          const destino = String(payload.destino || '').trim();
          const minCarreg = ciclo ? diffMinutes(ciclo.inicio_carregamento, nowIso) : 0;
          if (idViagem) {
            await restRequest(`ciclos_viagens?id_viagem=eq.${encodeURIComponent(idViagem)}`, {
              method: 'PATCH',
              headers: { Prefer: 'return=minimal' },
              body: {
                destino,
                saida_rota: nowIso,
                min_carregamento: minCarreg,
                atualizado_em: nowIso
              }
            });
          }
          await restRequest('frotas_patio?on_conflict=frota', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: {
              frota,
              local_atual: ciclo?.origem || payload.origem || '',
              status: 'EM_ROTA',
              motorista_atual: motorista,
              matricula_atual: matricula,
              turno_atual: turno,
              destino,
              viagem_atual_id: idViagem,
              etapa_inicio: nowIso,
              atualizado_em: nowIso
            }
          });
          return { ok: true };
        }

        if (etapa === 'CHEGADA_DESCARGA') {
          const destino = String(payload.destino || ciclo?.destino || '').trim();
          const minTransito = ciclo && ciclo.saida_rota ? diffMinutes(ciclo.saida_rota, nowIso) : 0;
          if (idViagem) {
            await restRequest(`ciclos_viagens?id_viagem=eq.${encodeURIComponent(idViagem)}`, {
              method: 'PATCH',
              headers: { Prefer: 'return=minimal' },
              body: {
                destino,
                chegada_descarga: nowIso,
                min_transito: minTransito,
                atualizado_em: nowIso
              }
            });
          }
          await restRequest('frotas_patio?on_conflict=frota', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: {
              frota,
              local_atual: destino,
              status: 'DESCARREGANDO',
              motorista_atual: motorista,
              matricula_atual: matricula,
              turno_atual: turno,
              destino,
              viagem_atual_id: idViagem,
              etapa_inicio: nowIso,
              atualizado_em: nowIso
            }
          });
          return { ok: true };
        }

        if (etapa === 'FINALIZAR_ENTREGA') {
          const destino = String(payload.destino || ciclo?.destino || payload.local_atual || '').trim();
          const retornoPara = String(payload.retorno_para || '').trim();
          const minDescarga = ciclo && ciclo.chegada_descarga ? diffMinutes(ciclo.chegada_descarga, nowIso) : 0;
          const minTotal = ciclo && ciclo.inicio_carregamento ? diffMinutes(ciclo.inicio_carregamento, nowIso) : 0;

          if (idViagem) {
            await restRequest(`ciclos_viagens?id_viagem=eq.${encodeURIComponent(idViagem)}`, {
              method: 'PATCH',
              headers: { Prefer: 'return=minimal' },
              body: {
                fim_entrega: nowIso,
                retorno_para: retornoPara,
                min_descarga: minDescarga,
                min_total: minTotal,
                status: 'CONCLUIDA',
                atualizado_em: nowIso
              }
            });
          }

          await restRequest('frotas_patio?on_conflict=frota', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: {
              frota,
              local_atual: destino,
              status: retornoPara ? 'RETORNANDO' : 'DISPONIVEL',
              motorista_atual: motorista,
              matricula_atual: matricula,
              turno_atual: turno,
              destino: retornoPara,
              viagem_atual_id: retornoPara ? idViagem : '',
              etapa_inicio: nowIso,
              atualizado_em: nowIso
            }
          });

          mirrorToSheets({
            action: 'registrar_ciclo_frota',
            id_viagem: idViagem,
            motorista,
            frota,
            turno,
            origem: ciclo?.origem || '',
            destino,
            min_total: minTotal,
            ocorrencia: ciclo?.ocorrencia || 'Não'
          });

          return { ok: true };
        }

        if (etapa === 'CONCLUIR_RETORNO') {
          const baseChegada = String(payload.local_atual || ciclo?.retorno_para || 'Tenda 10').trim();
          const minRetorno = ciclo && ciclo.fim_entrega ? diffMinutes(ciclo.fim_entrega, nowIso) : 0;
          if (idViagem) {
            await restRequest(`ciclos_viagens?id_viagem=eq.${encodeURIComponent(idViagem)}`, {
              method: 'PATCH',
              headers: { Prefer: 'return=minimal' },
              body: {
                fim_retorno: nowIso,
                min_retorno: minRetorno,
                atualizado_em: nowIso
              }
            });
          }
          await restRequest('frotas_patio?on_conflict=frota', {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: {
              frota,
              local_atual: baseChegada,
              status: 'DISPONIVEL',
              motorista_atual: motorista,
              matricula_atual: matricula,
              turno_atual: turno,
              destino: '',
              viagem_atual_id: '',
              etapa_inicio: nowIso,
              atualizado_em: nowIso
            }
          });
          return { ok: true };
        }

        // Etapa desconhecida não pode "passar" em silêncio (teste E2E
        // 11/12/2026): retornava undefined e a UI seguia como sucesso.
        throw apiError(`Etapa de frota inválida: ${etapa || '(vazia)'}`, 'INVALID_INPUT');
      }

      if (payload.action === 'reportar_ocorrencia_frota') {
        const nowIso = new Date().toISOString();
        const frota = String(payload.frota || '').trim().toUpperCase();
        const idViagem = String(payload.id_viagem || '').trim();
        const ocorrencia = String(payload.ocorrencia || '').trim();

        if (idViagem) {
          await restRequest(`ciclos_viagens?id_viagem=eq.${encodeURIComponent(idViagem)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: {
              houve_ocorrencia: 'Sim',
              ocorrencia,
              atualizado_em: nowIso
            }
          });
        }
        if (frota) {
          await restRequest(`frotas_patio?frota=eq.${encodeURIComponent(frota)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: {
              observacao: ocorrencia,
              atualizado_em: nowIso
            }
          });
        }
        return { ok: true, mensagem: 'Ocorrência registrada no painel da gestão!' };
      }

      if (payload.action === 'registrar_evento_motorista') {
        const evento = mapMotoristaEventoRow(payload.evento || {});
        cacheMotoristaEvento(evento);
        await restRequest('motorista_turno_eventos', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: evento
        });
        return { ok: true };
      }

      if (payload.action === 'salvar_config_frota') {
        assertPermission(session, () => isAdmin || isLeader, 'Apenas Liderança ou Admin podem editar a meta de viagens.');
        const targetTurn = normalizeShiftForSql(payload.turno || session.Turno || session.Turno_Vinculado);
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
      if (['criar_viagem', 'criar_apontamento'].includes(payload.action)) {
        const sourceItems = Array.isArray(payload.itens) ? payload.itens : [payload];
        const firstTurn = sourceItems[0]?.Turno || session.Turno;
        await assertShiftOpenForOperator(session, firstTurn, true);

        const rows = sourceItems.map((item) => ({
          id_apontamento: String(item.ID_Apontamento),
          id_viagem: String(item.ID_Viagem || payload.ID_Viagem || ''),
          data_hora: item.DataHora || new Date().toISOString(),
          data_ref: String(item.Data_Ref),
          hora_ref: String(item.Hora_Ref),
          operador: String(item.Operador || session.Nome),
          matricula_operador: String(session.Matricula || ''),
          turno: normalizeShiftForSql(item.Turno),
          nome_lote: String(item.Nome_Lote),
          modelo_base: String(item.Modelo_Base),
          componente: String(item.Componente),
          qtd_enviada: Number(item.Qtd_Enviada),
          motorista: String(item.Motorista).trim().toUpperCase(),
          frota: String(item.Frota).trim().toUpperCase(),
          status: 'ENTREGUE',
          motivo_estorno: '',
          observacao_auditoria: ''
        }));
        await restRequest('apontamentos?on_conflict=id_apontamento', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: rows
        });
        mirrorToSheets(payload);
        return { ok: true };
      }

      if (payload.action === 'editar_apontamento') {
        await restRequest(`apontamentos?id_apontamento=eq.${encodeURIComponent(String(payload.ID_Apontamento))}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: {
            nome_lote: String(payload.Nome_Lote),
            modelo_base: String(payload.Modelo_Base),
            componente: String(payload.Componente),
            qtd_enviada: Number(payload.Qtd_Enviada),
            motorista: String(payload.Motorista).trim().toUpperCase(),
            frota: String(payload.Frota).trim().toUpperCase(),
            observacao_auditoria: `Editado por ${session.Nome} (${session.Matricula}) em ${new Date().toLocaleString('pt-BR')}`
          }
        });
        mirrorToSheets(payload);
        return { ok: true };
      }

      if (['reverse', 'estornar_apontamento'].includes(payload.action)) {
        await restRequest(`apontamentos?id_apontamento=eq.${encodeURIComponent(String(payload.ID_Apontamento))}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: {
            status: 'ESTORNADO',
            motivo_estorno: String(payload.Motivo_Estorno),
            observacao_auditoria: `Estornado por ${session.Nome} (${session.Matricula}) em ${new Date().toLocaleString('pt-BR')}`
          }
        });
        mirrorToSheets(payload);
        return { ok: true };
      }

      if (['salvar_lote', 'criar_lote'].includes(payload.action)) {
        await assertShiftOpenForOperator(session, payload.Turno_Vinculado || session.Turno, true);
        const row = {
          id_lote: String(payload.ID_Lote),
          nome_lote: String(payload.Nome_Lote).trim(),
          modelo_base: String(payload.Modelo_Base).trim(),
          turno_vinculado: normalizeShiftForSql(payload.Turno_Vinculado),
          ativo: 'SIM',
          data_criacao: payload.Data_Criacao || new Date().toISOString()
        };
        await restRequest('lotes?on_conflict=id_lote', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: row
        });
        mirrorToSheets(payload);
        return { ok: true };
      }

      if (['excluir_lote', 'deletar_lote'].includes(payload.action)) {
        await assertShiftOpenForOperator(session, session.Turno, true);
        const query = payload.ID_Lote
          ? `lotes?id_lote=eq.${encodeURIComponent(String(payload.ID_Lote))}`
          : `lotes?nome_lote=eq.${encodeURIComponent(String(payload.Nome_Lote))}&modelo_base=eq.${encodeURIComponent(String(payload.Modelo_Base))}`;
        await restRequest(query, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
        mirrorToSheets(payload);
        return { ok: true };
      }

      if (payload.action === 'salvar_modelo') {
        assertPermission(session, () => isAdmin, 'Somente ADMIN_GERAL pode alterar modelos e metas.');
        const c = payload.Componentes || [];
        const row = {
          modelo_base: String(payload.Modelo_Base).trim(),
          componente1: c[0]?.Nome || '',
          meta1: Number(c[0]?.Meta) || 0,
          componente2: c[1]?.Nome || '',
          meta2: Number(c[1]?.Meta) || 0,
          componente3: c[2]?.Nome || '',
          meta3: Number(c[2]?.Meta) || 0,
          componente4: c[3]?.Nome || '',
          meta4: Number(c[3]?.Meta) || 0,
          total_meta: Number(payload.Total_Meta) || 0,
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

        // Só ADMIN_GERAL cadastra/edita COORDENADOR (e ADMIN_GERAL).
        if (['COORDENADOR', 'ADMIN_GERAL'].includes(targetPerfil) && !isAdmin) {
          throw apiError('Somente ADMIN_GERAL pode cadastrar ou editar Coordenador.', 'FORBIDDEN');
        }
        if (isLeader) {
          if (!['OPERADOR', 'SUPORTE_TURNO', 'MOTORISTA', 'ESTOQUISTA'].includes(targetPerfil) || turnKey(targetTurno) !== turnKey(session.Turno_Vinculado)) {
            throw apiError('Líder de turno só pode cadastrar ou editar OPERADOR, SUPORTE_TURNO, MOTORISTA ou ESTOQUISTA do seu próprio turno.', 'FORBIDDEN');
          }
          // Não pode sequestrar cadastro existente de perfil de gestão
          // (ex.: transformar um COORDENADOR em OPERADOR do seu turno).
          const existingMatricula = original || targetMatricula;
          const existingRows = await restRequest(`usuarios?select=matricula,perfil&matricula=eq.${encodeURIComponent(existingMatricula)}&limit=1`);
          const existingUser = Array.isArray(existingRows) && existingRows.length ? existingRows[0] : null;
          if (existingUser && !['OPERADOR', 'SUPORTE_TURNO', 'MOTORISTA', 'ESTOQUISTA'].includes(String(existingUser.perfil || '').toUpperCase())) {
            throw apiError('Líder de turno não pode editar cadastro de Coordenador, Liderança ou Admin Geral.', 'FORBIDDEN');
          }
        }

        if (original && original !== targetMatricula) {
          const conflicts = await restRequest(`usuarios?select=matricula&matricula=eq.${encodeURIComponent(targetMatricula)}&limit=1`);
          if (Array.isArray(conflicts) && conflicts.length) {
            throw apiError('Matrícula já cadastrada para outro funcionário.', 'DUPLICATE_MATRICULA');
          }
          await restRequest(`usuarios?matricula=eq.${encodeURIComponent(original)}`, { method: 'DELETE' });
        }

        const row = {
          matricula: targetMatricula,
          nome: String(payload.Nome || '').trim(),
          pin: String(payload.PIN || '').trim(),
          perfil: targetPerfil,
          turno_vinculado: targetTurno,
          ativo: targetAtivo
        };
        await restRequest('usuarios?on_conflict=matricula', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: row
        });

        mirrorToSheets(payload);
        const allUsers = await restRequest('usuarios?select=*&order=nome.asc');
        const mappedUsers = Array.isArray(allUsers) ? allUsers.map(mapUserRow) : [];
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

        if (isLeader && turnKey(targetUser.turno_vinculado) !== turnKey(session.Turno_Vinculado)) {
          throw apiError('Líder de turno só pode excluir cadastros do seu próprio turno.', 'FORBIDDEN');
        }

        await restRequest(`usuarios?matricula=eq.${encodeURIComponent(targetMatricula)}`, {
          method: 'DELETE',
          headers: { Prefer: 'return=minimal' }
        });

        const allUsers = await restRequest('usuarios?select=*&order=nome.asc');
        const mappedUsers = Array.isArray(allUsers) ? allUsers.map(mapUserRow) : [];
        localStorage.setItem(USER_CACHE_KEY, JSON.stringify(mappedUsers));
        return { ok: true, mensagem: 'Cadastro excluído com sucesso.', users: mappedUsers };
      }

      if (payload.action === 'salvar_recurso') {
        assertPermission(session, () => isAdmin || isLeader);
        const tipo = String(payload.Tipo || 'MOTORISTA').toUpperCase();
        const nome = String(payload.Nome || '').trim().toUpperCase();
        const ativo = String(payload.Ativo || 'SIM').toUpperCase();
        const rawTurno = isLeader ? session.Turno_Vinculado : String(payload.Turno_Vinculado || 'Turno B');
        const turno = turnKey(rawTurno) === 'TODOS' ? 'TODOS' : normalizeShiftForSql(rawTurno);

        if (!nome || !['MOTORISTA', 'FROTA'].includes(tipo)) {
          throw apiError('Informe um tipo e nome válidos.', 'INVALID_INPUT');
        }

        if (payload.ID_Recurso && !String(payload.ID_Recurso).startsWith('seed-')) {
          if (isLeader) {
            const existing = await restRequest(`recursos_turno?select=turno_vinculado&id=eq.${encodeURIComponent(payload.ID_Recurso)}&limit=1`);
            if (Array.isArray(existing) && existing[0] && turnKey(existing[0].turno_vinculado) !== turnKey(session.Turno_Vinculado)) {
              throw apiError('Você só pode editar motoristas e frotas do seu próprio turno.', 'FORBIDDEN');
            }
          }
          await restRequest(`recursos_turno?id=eq.${encodeURIComponent(payload.ID_Recurso)}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=minimal' },
            body: { tipo, nome, turno_vinculado: turno, ativo }
          });
        } else {
          const dup = await restRequest(
            `recursos_turno?select=id&tipo=eq.${encodeURIComponent(tipo)}&nome=ilike.${encodeURIComponent(nome)}&turno_vinculado=eq.${encodeURIComponent(turno)}&limit=1`
          );
          if (Array.isArray(dup) && dup.length) {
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
          if (Array.isArray(existing) && existing[0] && turnKey(existing[0].turno_vinculado) !== turnKey(session.Turno_Vinculado)) {
            throw apiError('Você só pode remover cadastros do seu próprio turno.', 'FORBIDDEN');
          }
        }
        await restRequest(`recursos_turno?id=eq.${encodeURIComponent(String(payload.ID_Recurso))}`, { method: 'DELETE' });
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
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dataOperacional)) {
          throw apiError('Data operacional inválida para a passagem.', 'INVALID_INPUT');
        }
        if (turnKey(turnoOrigem) === turnKey(turnoDestino)) {
          throw apiError('O turno destino deve ser diferente do turno de origem.', 'INVALID_INPUT');
        }
        if (!isAdmin && turnKey(turnoOrigem) !== turnKey(session.Turno_Vinculado)) {
          throw apiError('Você só pode passar o seu próprio turno.', 'FORBIDDEN');
        }
        const actor = `${session.Nome} (${session.Matricula})`;
        // Uma passagem ativa por (data_operacional, turno_origem): gerar de
        // novo enquanto há uma pendente ATUALIZA a foto (mesmo número) em
        // vez de duplicar ou bloquear — apertar cedo não trava o fechamento.
        const existing = await restRequest(
          `passagens_turno?select=id,gerado_em&data_operacional=eq.${encodeURIComponent(dataOperacional)}&turno_origem=eq.${encodeURIComponent(turnoOrigem)}&confirmado_em=is.null&order=gerado_em.desc&limit=1`
        );
        if (Array.isArray(existing) && existing.length) {
          const updated = await restRequest(`passagens_turno?id=eq.${existing[0].id}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: {
              turno_destino: turnoDestino,
              lotes,
              pendencias,
              gerado_por: actor
            }
          });
          const row = Array.isArray(updated) && updated.length ? updated[0] : null;
          return { ok: true, updated: true, mensagem: 'Passagem atualizada no banco.', passagem: row ? mapPassagemTurnoRow(row) : null };
        }
        const created = await restRequest('passagens_turno', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: {
            data_operacional: dataOperacional,
            turno_origem: turnoOrigem,
            turno_destino: turnoDestino,
            lotes,
            pendencias,
            gerado_por: actor
          }
        });
        const row = Array.isArray(created) && created.length ? created[0] : null;
        return { ok: true, mensagem: 'Passagem registrada no banco.', passagem: row ? mapPassagemTurnoRow(row) : null };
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
        if (current.confirmado_em) {
          throw apiError('Esta passagem já foi confirmada.', 'INVALID_INPUT');
        }
        if (!isAdmin && turnKey(current.turno_destino) !== turnKey(session.Turno_Vinculado)) {
          throw apiError('Você só pode confirmar passagens do seu próprio turno.', 'FORBIDDEN');
        }
        const actor = `${session.Nome} (${session.Matricula})`;
        await restRequest(`passagens_turno?id=eq.${passagemId}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: { confirmado_por: actor, confirmado_em: new Date().toISOString() }
        });
        return { ok: true, mensagem: 'Recebimento confirmado.', passagem_id: passagemId };
      }

      if (payload.action === 'gravar_relatorio_turno') {
        // A4 — relatório final gravado (relatorios_turno). Um dia operacional
        // + um turno = um relatório final; gerar de novo mostra o gravado.
        // Auditoria 11/12/2026: era `action` (indefinido) e assertPermission
        // fora da assinatura — o fechamento sempre quebrava aqui.
        assertPermission(session, () => isAdmin || isLeader || isSupport, 'Apenas Liderança, Suporte ou Admin Geral podem finalizar o turno.');
        const dataOperacional = String(payload.Data_Operacional || payload.data_operacional || '').trim();
        const turnoKey = turnKey(payload.Turno || payload.turno || '');
        const resumo = String(payload.Resumo || payload.resumo || '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dataOperacional)) {
          throw new Error('Data operacional inválida.');
        }
        if (turnoKey === 'ALL' || turnoKey === 'TODOS' || !turnoKey) {
          throw new Error('Selecione um turno específico antes de finalizar.');
        }
        if (!resumo) {
          throw new Error('Resumo do relatório vazio.');
        }
        const turno = normalizeShiftForSql(payload.Turno || payload.turno);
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

  function enqueue(payload) {
    const session = getSession();
    const queueItem = { ...payload };
    delete queueItem._sessionToken;
    if (!queueItem._queuedBy && session && session.Matricula) {
      queueItem._queuedBy = String(session.Matricula);
    }
    const queue = getQueue();
    const id = queueItem.ID_Apontamento || queueItem.ID_Lote || queueItem.ID_Viagem || queueItem.ID_Recurso || queueItem.id_viagem || queueItem.ID_Entrada;
    if (id && !['editar_apontamento', 'reverse', 'estornar_apontamento', 'estornar_entrada', 'salvar_recurso', 'avancar_etapa_frota'].includes(queueItem.action)) {
      const sameItem = queue.some((item) =>
        (item.ID_Apontamento || item.ID_Lote || item.ID_Viagem || item.ID_Recurso || item.id_viagem || item.ID_Entrada) === id && item.action === queueItem.action
      );
      if (sameItem) return;
    }
    queue.push(queueItem);
    setQueue(queue);
  }

  // Evento do motorista embutido no assumir/passagem: carimba o horário
  // original para o registro best-effort não perder o marco se a ação
  // cair na fila offline (o evento entra na fila com o horário certo e a
  // ação principal é marcada para não duplicar ao sincronizar).
  function stampDriverEvent(payload, session) {
    if (!['assumir_frota', 'passar_turno_frota'].includes(payload.action)) return null;
    if (!payload._eventoEm) payload._eventoEm = new Date().toISOString();
    return buildMotoristaEvento({
      tipo: payload.action === 'assumir_frota' ? 'INICIO' : 'PASSAGEM',
      motorista: payload.motorista || session.Nome,
      matricula: payload.matricula || session.Matricula,
      frota: payload.frota,
      turno: payload.turno || session.Turno,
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

    // Nota D7: registrar_entrada e estornar_entrada NÃO entram na trava de turno fechado
    if (['criar_viagem', 'criar_apontamento', 'salvar_lote', 'criar_lote', 'excluir_lote', 'deletar_lote', 'iniciar_carregamento_frota'].includes(payload.action)) {
      const targetTurn = payload.Turno_Vinculado || payload.turno || (Array.isArray(payload.itens) && payload.itens[0]?.Turno) || activeSession.Turno;
      await assertShiftOpenForOperator(activeSession, targetTurn, false);
    }

    if (!navigator.onLine) {
      queueDriverEvent(payload, activeSession);
      enqueue(payload);
      throw apiError('Sem internet. Salvo na fila offline para envio automático ao reconectar.', 'NETWORK_ERROR');
    }

    try {
      return await executeSupabaseWrite(payload, activeSession);
    } catch (error) {
      if (error.code === 'NETWORK_ERROR') {
        queueDriverEvent(payload, activeSession);
        enqueue(payload);
      }
      throw error;
    }
  }

  async function syncQueue() {
    const queue = getQueue();
    const session = getSession();
    if (!queue.length || !session || !navigator.onLine) return 0;

    const remaining = [];
    let sent = 0;
    let stockQueueAlert = '';

    for (let index = 0; index < queue.length; index++) {
      const payload = queue[index];
      if (payload._queueError) {
        remaining.push(payload);
        continue;
      }
      try {
        await executeSupabaseWrite(payload, session);
        sent++;
      } catch (error) {
        // Evento do motorista é best-effort: tabela ausente/erro qualquer
        // descarta o item sem travar nem poluir a fila.
        if (payload._bestEffort || payload.action === 'registrar_evento_motorista') {
          continue;
        }
        const isStockAction = ['registrar_entrada', 'estornar_entrada'].includes(payload.action);
        if (['INVALID_ACTION', 'NOT_FOUND', 'INVALID_INPUT', 'DUPLICATE_MATRICULA', 'DUPLICATE_PASSAGEM', 'SHIFT_CLOSED', 'FORBIDDEN'].includes(error.code)) {
          if (isStockAction) {
            // Não descarta silenciosamente ações de estoque: marca com erro visível
            remaining.push({ ...payload, _queueError: error.message || 'Erro de validação na fila.' });
            stockQueueAlert = error.message || 'Falha ao sincronizar lançamento de estoque pendente.';
          }
          continue;
        }
        if (isAuthorizationError(error)) {
          setQueue(remaining.concat(queue.slice(index)));
          throw error;
        }
        remaining.push(payload);
      }
    }
    setQueue(remaining);
    if (stockQueueAlert && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('byd:stock-queue-error', { detail: { message: stockQueueAlert } }));
    }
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
    return left.Nome_Lote.toLocaleLowerCase('pt-BR') === right.Nome_Lote.toLocaleLowerCase('pt-BR') &&
      left.Modelo_Base.toUpperCase() === right.Modelo_Base.toUpperCase();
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
    return `${String(modelo || '').trim().toUpperCase()}|${String(nomeLote || '').trim().toLocaleLowerCase('pt-BR')}`;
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
    const modelByKey = new Map((models || []).map((m) => [String(m.Modelo_Base || '').trim().toUpperCase(), m]));
    const saldoByKey = new Map();
    (estoqueSaldo || []).forEach((s) => {
      const key = `${String(s.Modelo_Base || '').trim().toUpperCase()}|${String(s.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR')}|${String(s.Componente || '').trim().toLocaleLowerCase('pt-BR')}`;
      saldoByKey.set(key, s);
    });
    const sentByKey = new Map();
    (records || []).forEach((r) => {
      if (String(r.Status || '').toUpperCase() === 'ESTORNADO') return;
      const key = `${String(r.Modelo_Base || '').trim().toUpperCase()}|${String(r.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR')}|${String(r.Componente || '').trim().toLocaleLowerCase('pt-BR')}`;
      sentByKey.set(key, (sentByKey.get(key) || 0) + (Number(r.Qtd_Enviada) || 0));
    });
    const groups = new Map();
    function ensure(nome, modelo, lot) {
      const key = progressLotKey(modelo, nome);
      if (!groups.has(key)) {
        const definition = modelByKey.get(String(modelo || '').trim().toUpperCase());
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
      return groups.get(key);
    }
    (lots || []).forEach((lot) => ensure(lot.Nome_Lote, lot.Modelo_Base, lot));
    (records || []).forEach((r) => {
      const progress = ensure(r.Nome_Lote, r.Modelo_Base, null);
      if (recordDateStr(r) === today) progress.MovidoHoje = true;
    });
    return [...groups.values()].map((progress) => {
      progress.Itens.forEach((item) => {
        const key = `${String(progress.Modelo_Base || '').trim().toUpperCase()}|${String(progress.Nome_Lote || '').trim().toLocaleLowerCase('pt-BR')}|${String(item.Componente || '').trim().toLocaleLowerCase('pt-BR')}`;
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
      TB_Apontamentos: getCache(),
      Controle_Turnos: getCachedShiftControls(),
      Frotas_Patio: readArray(FROTAS_PATIO_CACHE_KEY, []),
      Ciclos_Viagens: readArray(CICLOS_VIAGENS_CACHE_KEY, []),
      Config_Frota: getCachedConfigFrota(),
      Entradas_Estoque: getCachedEntradas(),
      Estoque_Saldo: getCachedEstoqueSaldo(),
      Passagens_Turno: getCachedPassagens(),
      Relatorios_Turno: getCachedRelatorios(),
      Motorista_Turno_Eventos: getCachedMotoristaEventos(),
      offline: true
    };
  }

  async function sincronizarLeitura() {
    if (syncInFlight) return syncInFlight;

    syncInFlight = (async () => {
      if (!navigator.onLine || !hasValidSupabaseConfig()) {
        return offlineSnapshot();
      }

      try {
        const shiftControlsPromise = restRequest('controle_turnos?select=*&order=turno.asc').catch(() => null);
        const shiftControlsRaw = await shiftControlsPromise;
        const shiftControls = shiftControlsRaw
          ? mergeShiftControls(shiftControlsRaw)
          : getCachedShiftControls();
        localStorage.setItem(SHIFT_CONTROL_CACHE_KEY, JSON.stringify(shiftControls));

        if (getQueue().length) {
          await syncQueue().catch(() => 0);
        }

        const session = getSession();
        const role = String(session?.Perfil || '').toUpperCase();
        const isDriver = role === 'MOTORISTA';
        const isEstoquista = role === 'ESTOQUISTA';
        const skipHeavyRecords = isDriver || isEstoquista;
        const minDate = dateDaysAgoStr(isDriver ? DATA_WINDOW_DAYS_MOTORISTA : DATA_WINDOW_DAYS_GESTAO);

        const [
          usersData,
          resourcesData,
          modelsData,
          lotsData,
          recordsData,
          frotasPatioData,
          ciclosViagensData,
          configFrotaData,
          entradasEstoqueData,
          estoqueSaldoData,
          passagensTurnoData,
          relatoriosTurnoData,
          motoristaEventosData
        ] = await Promise.all([
          skipHeavyRecords
            ? Promise.resolve(getCachedUsers())
            : restRequest('usuarios?select=*&order=nome.asc'),
          isEstoquista
            ? Promise.resolve(getCachedResources())
            : restRequest('recursos_turno?select=*&order=nome.asc'),
          isDriver
            ? Promise.resolve([])
            : restRequest('modelos?select=*&order=modelo_base.asc'),
          isDriver
            ? Promise.resolve([])
            : restRequest('lotes?select=*&ativo=eq.SIM&order=data_criacao.asc'),
          skipHeavyRecords
            ? Promise.resolve([])
            : restRequest(`apontamentos?select=*&data_ref=gte.${encodeURIComponent(minDate)}&order=data_hora.desc&limit=500`),
          isEstoquista
            ? Promise.resolve([])
            : restRequest('frotas_patio?select=*&order=frota.asc').catch(() => []),
          isEstoquista
            ? Promise.resolve([])
            : restRequest(`ciclos_viagens?select=*&data_ref=gte.${encodeURIComponent(minDate)}&order=inicio_carregamento.desc&limit=300`).catch(() => []),
          isEstoquista
            ? Promise.resolve([])
            : restRequest('config_frota?select=*').catch(() => []),
          isDriver
            ? Promise.resolve([])
            : restRequest('entradas_estoque?select=*&order=data_hora.desc&limit=200').catch(() => []),
          isDriver
            ? Promise.resolve([])
            : restRequest('estoque_saldo?select=*&order=nome_lote.asc').catch(() => []),
          isDriver
            ? Promise.resolve([])
            : restRequest('passagens_turno?select=*&order=gerado_em.desc&limit=20').catch(() => []),
          isDriver
            ? Promise.resolve([])
            : restRequest('relatorios_turno?select=*&order=data_operacional.desc,gerado_em.desc&limit=30').catch(() => []),
          // Tabela ainda pendente de aprovação: ausência = só cache local.
          isEstoquista
            ? Promise.resolve(null)
            : restRequest(`motorista_turno_eventos?select=*&data_operacional=gte.${encodeURIComponent(minDate)}&order=registrado_em.asc&limit=500`).catch(() => null)
        ]);

        const users = skipHeavyRecords ? getCachedUsers() : (usersData || []).map(mapUserRow);
        const resources = isEstoquista ? getCachedResources() : (resourcesData || []).map(mapResourceRow);
        const models = isDriver ? readArray(MODEL_CACHE_KEY, []) : (modelsData || []).map(mapModelRow);
        const lots = isDriver ? readArray(LOT_CACHE_KEY, []) : (lotsData || []).map(mapLotRow);
        const records = skipHeavyRecords ? getCache() : (recordsData || []).map(mapRecordRow);
        const frotasPatio = isEstoquista ? readArray(FROTAS_PATIO_CACHE_KEY, []) : (frotasPatioData || []).map(mapFrotaPatioRow);
        const ciclosViagens = isEstoquista ? readArray(CICLOS_VIAGENS_CACHE_KEY, []) : (ciclosViagensData || []).map(mapCicloViagemRow);
        const configFrota = isEstoquista ? getCachedConfigFrota() : parseConfigFrotaRows(configFrotaData);
        const entradasEstoque = isDriver ? getCachedEntradas() : (entradasEstoqueData || []).map(mapEntradaEstoqueRow);
        const estoqueSaldo = isDriver ? getCachedEstoqueSaldo() : (estoqueSaldoData || []).map(mapEstoqueSaldoRow);
        const passagensTurno = isDriver ? getCachedPassagens() : (passagensTurnoData || []).map(mapPassagemTurnoRow);
        const relatoriosTurno = isDriver ? getCachedRelatorios() : (relatoriosTurnoData || []).map(mapRelatorioTurnoRow);
        const motoristaEventos = mergeMotoristaEventos(motoristaEventosData);
        // A5: progresso calculado no sync, do banco — vira a fonte no app.
        const progressoLotes = buildProgressoLotes(models, lots, records, estoqueSaldo);

        if (!skipHeavyRecords) {
          localStorage.setItem(USER_CACHE_KEY, JSON.stringify(users));
          setCache(records);
        }
        if (!isDriver) {
          localStorage.setItem(MODEL_CACHE_KEY, JSON.stringify(models));
          localStorage.setItem(LOT_CACHE_KEY, JSON.stringify(lots));
          localStorage.setItem(LOCAL_LOTS_KEY, JSON.stringify(lots));
          localStorage.setItem(ENTRADAS_ESTOQUE_CACHE_KEY, JSON.stringify(entradasEstoque));
          localStorage.setItem(ESTOQUE_SALDO_CACHE_KEY, JSON.stringify(estoqueSaldo));
          localStorage.setItem(PASSAGENS_TURNO_CACHE_KEY, JSON.stringify(passagensTurno));
          localStorage.setItem(RELATORIOS_TURNO_CACHE_KEY, JSON.stringify(relatoriosTurno));
        }
        if (!isEstoquista) {
          localStorage.setItem(RESOURCE_CACHE_KEY, JSON.stringify(resources));
          localStorage.setItem(FROTAS_PATIO_CACHE_KEY, JSON.stringify(frotasPatio));
          localStorage.setItem(CICLOS_VIAGENS_CACHE_KEY, JSON.stringify(ciclosViagens));
          localStorage.setItem(CONFIG_FROTA_CACHE_KEY, JSON.stringify(configFrota));
          localStorage.setItem(MOTORISTA_EVENTOS_CACHE_KEY, JSON.stringify(motoristaEventos));
        }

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
          Progresso_Lotes: progressoLotes,
          offline: false
        };
        // A6: guarda o último snapshot completo — base da sync por tabela.
        lastFullSnapshot = snapshot;
        return snapshot;
      } catch (err) {
        if (isAuthorizationError(err)) throw err;
        return offlineSnapshot();
      } finally {
        syncInFlight = null;
      }
    })();

    return syncInFlight;
  }

  function startFallbackPolling() {
    if (realtimePollingTimer) return;
    realtimePollingTimer = setInterval(async () => {
      if (!getSession() || !navigator.onLine || realtimeConnected || document.hidden) return;
      try {
        const snapshot = await sincronizarLeitura();
        if (typeof lastRealtimeHandlers.onSnapshotUpdate === 'function') {
          lastRealtimeHandlers.onSnapshotUpdate(snapshot);
        }
      } catch (_) {}
    }, FALLBACK_POLL_INTERVAL_MS);
  }

  function stopFallbackPolling() {
    if (realtimePollingTimer) {
      clearInterval(realtimePollingTimer);
      realtimePollingTimer = null;
    }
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

    window.addEventListener('online', () => {
      realtimeFailures = 0;
      realtimeBlockedByNetwork = false;
      refreshNow();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refreshNow();
    });
  }

  function teardownRealtimeSocketOnly() {
    realtimeConnected = false;
    clearTimeout(realtimeDebounceTimer);
    clearTimeout(realtimeEstoqueDebounceTimer);
    pendingRealtimeTables.clear();
    pendingRealtimePayloads.clear();
    pendingFullSync = false;
    if (realtimeChannel && supabaseClient) {
      try {
        realtimeChannel.unsubscribe();
        supabaseClient.removeChannel(realtimeChannel);
      } catch (_) {}
    }
    realtimeChannel = null;
  }

  // A6 — sync por tabela / pelo payload do evento. O sync completo
  // continua existindo (abrir o app, reconectar, puxar para atualizar,
  // polling de 45 s quando o realtime cai) e é o fallback de qualquer
  // falha aqui. Item 5 do plano (select só com as colunas usadas) NÃO
  // foi aplicado: as linhas mapeadas usam quase todas as colunas —
  // o ganho seria marginal e o risco de quebrar uma tela, alto.
  let lastFullSnapshot = null;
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
    return list.slice(0, 500);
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
    if (!lastFullSnapshot) throw new Error('A6: sem snapshot base');
    if (getQueue().length) throw new Error('A6: fila offline pendente');
    if (!navigator.onLine || !hasValidSupabaseConfig()) throw new Error('A6: offline');
    const ctx = roleSyncContext();
    const snap = lastFullSnapshot;
    let next = snap;

    switch (table) {
      case 'controle_turnos': {
        const raw = await restRequest('controle_turnos?select=*&order=turno.asc').catch(() => null);
        const controls = raw ? mergeShiftControls(raw) : getCachedShiftControls();
        localStorage.setItem(SHIFT_CONTROL_CACHE_KEY, JSON.stringify(controls));
        next = withReplacedSlice(snap, 'Controle_Turnos', controls);
        break;
      }
      case 'usuarios': {
        if (ctx.skipHeavyRecords) return snap;
        const rows = (await restRequest('usuarios?select=*&order=nome.asc')).map(mapUserRow);
        localStorage.setItem(USER_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Config_Usuarios', rows);
        break;
      }
      case 'recursos_turno': {
        if (ctx.isEstoquista) return snap;
        const rows = (await restRequest('recursos_turno?select=*&order=nome.asc')).map(mapResourceRow);
        localStorage.setItem(RESOURCE_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Cadastro_Recursos_Turno', rows);
        break;
      }
      case 'modelos': {
        if (ctx.isDriver) return snap;
        const rows = (await restRequest('modelos?select=*&order=modelo_base.asc')).map(mapModelRow);
        localStorage.setItem(MODEL_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Cadastro_Modelos', rows);
        next = withRecomputedProgress(next);
        break;
      }
      case 'lotes': {
        if (ctx.isDriver) return snap;
        const rows = (await restRequest('lotes?select=*&ativo=eq.SIM&order=data_criacao.asc')).map(mapLotRow);
        localStorage.setItem(LOT_CACHE_KEY, JSON.stringify(rows));
        localStorage.setItem(LOCAL_LOTS_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Cadastro_Lista_Lotes', rows);
        next = withRecomputedProgress(next);
        break;
      }
      case 'apontamentos': {
        if (ctx.skipHeavyRecords) return snap;
        let rows = snap.TB_Apontamentos;
        for (const payload of payloads || []) {
          rows = rows && applyApontamentoPayload(rows, payload, ctx.minDate);
        }
        if (!rows || !(payloads || []).length) {
          const data = await restRequest(`apontamentos?select=*&data_ref=gte.${encodeURIComponent(ctx.minDate)}&order=data_hora.desc&limit=500`);
          rows = (data || []).map(mapRecordRow);
        }
        setCache(rows);
        next = withReplacedSlice(snap, 'TB_Apontamentos', rows);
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
          const data = await restRequest('frotas_patio?select=*&order=frota.asc').catch(() => []);
          rows = (data || []).map(mapFrotaPatioRow);
        }
        localStorage.setItem(FROTAS_PATIO_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Frotas_Patio', rows);
        break;
      }
      case 'ciclos_viagens': {
        if (ctx.isEstoquista) return snap;
        let rows = applyPayloadsToList(snap.Ciclos_Viagens, payloads, {
          mapRow: mapCicloViagemRow,
          keyOf: (r) => r.id_viagem,
          compare: (a, b) => cmpStr(b.inicio_carregamento, a.inicio_carregamento),
          limit: 300,
          inWindow: (r) => Boolean(r.data_ref) && r.data_ref >= ctx.minDate
        });
        if (!rows) {
          const data = await restRequest(`ciclos_viagens?select=*&data_ref=gte.${encodeURIComponent(ctx.minDate)}&order=inicio_carregamento.desc&limit=300`).catch(() => []);
          rows = (data || []).map(mapCicloViagemRow);
        }
        localStorage.setItem(CICLOS_VIAGENS_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Ciclos_Viagens', rows);
        break;
      }
      case 'config_frota': {
        if (ctx.isEstoquista) return snap;
        const data = await restRequest('config_frota?select=*').catch(() => []);
        const rows = parseConfigFrotaRows(data);
        localStorage.setItem(CONFIG_FROTA_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Config_Frota', rows);
        break;
      }
      case 'entradas_estoque': {
        if (ctx.isDriver) return snap;
        let rows = applyPayloadsToList(snap.Entradas_Estoque, payloads, {
          mapRow: mapEntradaEstoqueRow,
          keyOf: (r) => r.ID_Entrada,
          compare: (a, b) => cmpStr(b.DataHora, a.DataHora),
          limit: 200
        });
        if (!rows) {
          const data = await restRequest('entradas_estoque?select=*&order=data_hora.desc&limit=200').catch(() => []);
          rows = (data || []).map(mapEntradaEstoqueRow);
        }
        localStorage.setItem(ENTRADAS_ESTOQUE_CACHE_KEY, JSON.stringify(rows));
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
          const data = await restRequest('estoque_saldo?select=*&order=nome_lote.asc').catch(() => []);
          rows = (data || []).map(mapEstoqueSaldoRow);
        }
        localStorage.setItem(ESTOQUE_SALDO_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Estoque_Saldo', rows);
        next = withRecomputedProgress(next);
        break;
      }
      case 'passagens_turno': {
        if (ctx.isDriver) return snap;
        const data = await restRequest('passagens_turno?select=*&order=gerado_em.desc&limit=20').catch(() => []);
        const rows = (data || []).map(mapPassagemTurnoRow);
        localStorage.setItem(PASSAGENS_TURNO_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Passagens_Turno', rows);
        break;
      }
      case 'relatorios_turno': {
        if (ctx.isDriver) return snap;
        const data = await restRequest('relatorios_turno?select=*&order=data_operacional.desc,gerado_em.desc&limit=30').catch(() => []);
        const rows = (data || []).map(mapRelatorioTurnoRow);
        localStorage.setItem(RELATORIOS_TURNO_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Relatorios_Turno', rows);
        break;
      }
      case 'motorista_turno_eventos': {
        if (ctx.isEstoquista) return snap;
        let rows = applyPayloadsToList(snap.Motorista_Turno_Eventos, payloads, {
          mapRow: mapMotoristaEventoRow,
          keyOf: (r) => r.id_evento,
          compare: (a, b) => cmpStr(a.registrado_em, b.registrado_em),
          limit: 500,
          keepLast: true,
          inWindow: (r) => Boolean(r.data_operacional) && r.data_operacional >= ctx.minDate
        });
        if (!rows) {
          const data = await restRequest(`motorista_turno_eventos?select=*&data_operacional=gte.${encodeURIComponent(ctx.minDate)}&order=registrado_em.asc&limit=500`).catch(() => null);
          rows = mergeMotoristaEventos(data);
        }
        localStorage.setItem(MOTORISTA_EVENTOS_CACHE_KEY, JSON.stringify(rows));
        next = withReplacedSlice(snap, 'Motorista_Turno_Eventos', rows);
        break;
      }
      default:
        throw new Error('A6: tabela sem sync por tabela: ' + table);
    }

    lastFullSnapshot = next;
    return next;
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
  async function runPendingTableSync(onlyEstoque = false) {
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
    const [entradasData, saldoData] = await Promise.all([
      restRequest('entradas_estoque?select=*&order=data_hora.desc&limit=200'),
      restRequest('estoque_saldo?select=*&order=nome_lote.asc')
    ]);
    const entradas = (entradasData || []).map(mapEntradaEstoqueRow);
    const saldo = (saldoData || []).map(mapEstoqueSaldoRow);
    localStorage.setItem(ENTRADAS_ESTOQUE_CACHE_KEY, JSON.stringify(entradas));
    localStorage.setItem(ESTOQUE_SALDO_CACHE_KEY, JSON.stringify(saldo));
    let next = withReplacedSlice(lastFullSnapshot, 'Entradas_Estoque', entradas);
    next = withReplacedSlice(next, 'Estoque_Saldo', saldo);
    next = withRecomputedProgress(next);
    lastFullSnapshot = next;
    return next;
  }

  async function subscribeRealtime(onSnapshotUpdate, onStatusChange) {
    stopRealtime();
    lastRealtimeHandlers = { onSnapshotUpdate, onStatusChange };
    bindLifecycleListeners();
    startFallbackPolling();

    if (realtimeBlockedByNetwork) return;

    const sb = getSupabase();
    if (!sb) return;

    try {
      realtimeChannel = sb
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
        .subscribe((status) => {
          realtimeConnected = status === 'SUBSCRIBED';
          if (realtimeConnected) {
            realtimeFailures = 0;
            realtimeBlockedByNetwork = false;
            stopFallbackPolling();
          } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
            realtimeFailures += 1;
            startFallbackPolling();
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
      startFallbackPolling();
    }
  }

  function stopRealtime() {
    stopFallbackPolling();
    teardownRealtimeSocketOnly();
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

  return {
    getApiUrl,
    setApiUrl,
    getCache,
    setCache,
    getQueue,
    sendOrQueue,
    syncQueue,
    syncAll,
    authenticate,
    getSession,
    setSession,
    clearSession,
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
    getCachedConfigFrota,
    getCachedMotoristaEventos
  };
})();