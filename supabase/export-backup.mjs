#!/usr/bin/env node
/*
 * export-backup.mjs — Backup das 16 tabelas do Entrega de Materiais BYD
 * =====================================================================
 * PENDENTE DE APROVAÇÃO DO ERIC (11/12/2026). Não executado contra
 * produção na criação deste arquivo.
 *
 * O plano Free do Supabase não tem backup/PITR: se uma tabela for
 * apagada ou corrompida, não há como voltar. Este script exporta as
 * 16 tabelas públicas via REST (PostgREST) usando a chave anon — a
 * mesma chave pública que já roda no app (db.js) — sem precisar da
 * service_role nem da senha do banco. Como as policies atuais são
 * permissivas (ALL para anon), a chave anon lê tudo; se um dia as
 * policies apertarem, este caminho para de funcionar e o plano B é
 * pg_dump com a connection string (ver README-backup.md).
 *
 * NENHUM segredo fica neste arquivo: URL e chave vêm de variável de
 * ambiente (ou argumento). A chave nunca é impressa no terminal.
 *
 * ATENÇÃO: o backup contém a tabela usuarios, que guarda o PIN em
 * texto claro. Trate a pasta gerada como segredo: nunca commitar no
 * GitHub, nunca mandar por WhatsApp/e-mail sem criptografia.
 * A opção --sem-pin mascara o PIN na exportação (backup de consulta,
 * incompleto para restauração total).
 *
 * Uso:
 *   SUPABASE_URL=https://<projeto>.supabase.co \
 *   SUPABASE_ANON_KEY=<chave anon/publishable> \
 *   node supabase/export-backup.mjs [--out pasta] [--format json|csv|both]
 *                                  [--sem-pin] [--tabelas a,b,c]
 *
 * Requer Node >= 18 (fetch nativo). Sem dependências.
 * Guia completo: supabase/README-backup.md
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import process from 'node:process';

// As 16 tabelas públicas (revisão 11/12/2026) + coluna de ordenação
// estável para paginar sem repetir/pular linhas (PK ou unique que o
// app usa no on_conflict — conferido no db.js).
const TABELAS = [
  { nome: 'usuarios', ordem: 'matricula' },
  { nome: 'recursos_turno', ordem: 'id' },
  { nome: 'modelos', ordem: 'modelo_base' },
  { nome: 'lotes', ordem: 'id_lote' },
  { nome: 'apontamentos', ordem: 'id_apontamento' },
  { nome: 'entradas_estoque', ordem: 'id_entrada' },
  { nome: 'estoque_saldo', ordem: 'id' },
  { nome: 'frotas_patio', ordem: 'frota' },
  { nome: 'ciclos_viagens', ordem: 'id_viagem' },
  { nome: 'config_frota', ordem: 'chave' },
  { nome: 'controle_turnos', ordem: 'turno' },
  { nome: 'escala_turnos', ordem: 'id' },
  { nome: 'passagens_turno', ordem: 'id' },
  { nome: 'relatorios_turno', ordem: 'id' },
  { nome: 'log_limpeza', ordem: 'id' },
  { nome: 'motorista_turno_eventos', ordem: 'id' },
  { nome: 'avarias', ordem: 'id' },
];

const PAGE_SIZE = 1000; // teto padrão do PostgREST por resposta

function parseArgs(argv) {
  const args = { format: 'both', semPin: false, out: null, tabelas: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--sem-pin') args.semPin = true;
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--format') args.format = argv[++i];
    else if (a === '--tabelas') args.tabelas = String(argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
    else throw new Error(`Argumento desconhecido: ${a} (use --help)`);
  }
  if (!['json', 'csv', 'both'].includes(args.format)) {
    throw new Error(`--format inválido: ${args.format} (json, csv ou both)`);
  }
  return args;
}

const HELP = `export-backup.mjs — backup das 16 tabelas (REST + chave anon)

Variáveis de ambiente obrigatórias:
  SUPABASE_URL        ex.: https://<projeto>.supabase.co
  SUPABASE_ANON_KEY   chave anon/publishable (a mesma do app; nunca
                      cole a service_role aqui)

Opções:
  --out <pasta>       pasta de destino (padrão: ./backup-AAAA-MM-DD-HHMM)
  --format <fmt>      json | csv | both   (padrão: both)
  --sem-pin           mascara usuarios.pin (backup incompleto p/ restaurar)
  --tabelas a,b,c     exporta só estas tabelas (padrão: as 16)
  --help              esta ajuda

Exemplo (PowerShell):
  $env:SUPABASE_URL = "https://<projeto>.supabase.co"
  $env:SUPABASE_ANON_KEY = "<chave anon>"
  node supabase/export-backup.mjs

Guia completo: supabase/README-backup.md`;

function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const s = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows) {
  if (!rows.length) return '';
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const lines = [cols.join(',')];
  for (const row of rows) lines.push(cols.map((c) => csvEscape(row[c])).join(','));
  return lines.join('\n') + '\n';
}

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

async function fetchPage(baseUrl, key, tabela, ordem, offset) {
  const url = `${baseUrl}/rest/v1/${tabela}?select=*&order=${encodeURIComponent(ordem)}.asc`;
  const res = await fetch(url, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Prefer: 'count=exact',
      Range: `${offset}-${offset + PAGE_SIZE - 1}`,
      'Range-Unit': 'items',
    },
  });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 300);
    throw new Error(`HTTP ${res.status} em ${tabela}: ${body}`);
  }
  const rows = await res.json();
  // Content-Range: "0-999/1234" (total exato) ou "*/0" (vazia)
  const range = res.headers.get('content-range') || '';
  const total = Number(range.split('/')[1]);
  return { rows, total: Number.isFinite(total) ? total : null };
}

async function exportTabela(baseUrl, key, { nome, ordem }, semPin) {
  const rows = [];
  let total = null;
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await fetchPage(baseUrl, key, nome, ordem, offset);
    if (total === null) total = page.total;
    rows.push(...page.rows);
    if (page.rows.length < PAGE_SIZE) break;
    if (total !== null && rows.length >= total) break;
  }
  if (semPin && nome === 'usuarios') {
    for (const r of rows) if ('pin' in r) r.pin = '***';
  }
  return { rows, total };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    return;
  }

  const baseUrl = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(process.env.SUPABASE_ANON_KEY || '').trim();
  if (!baseUrl.startsWith('https://') || !key) {
    console.error('Faltam SUPABASE_URL e/ou SUPABASE_ANON_KEY no ambiente. Use --help.');
    process.exitCode = 2;
    return;
  }

  let tabelas = TABELAS;
  if (args.tabelas) {
    const conhecidas = new Set(TABELAS.map((t) => t.nome));
    const invalidas = args.tabelas.filter((t) => !conhecidas.has(t));
    if (invalidas.length) {
      console.error(`Tabela(s) desconhecida(s): ${invalidas.join(', ')}`);
      process.exitCode = 2;
      return;
    }
    tabelas = TABELAS.filter((t) => args.tabelas.includes(t.nome));
  }

  const agora = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const carimbo = `${agora.getFullYear()}-${pad(agora.getMonth() + 1)}-${pad(agora.getDate())}`
    + `-${pad(agora.getHours())}${pad(agora.getMinutes())}`;
  const outDir = args.out || path.join(process.cwd(), `backup-${carimbo}`);
  await mkdir(outDir, { recursive: true });

  console.log(`Backup de ${tabelas.length} tabela(s) -> ${outDir}`);
  if (!args.semPin) {
    console.log('AVISO: o backup inclui usuarios.pin em texto claro. '
      + 'Guarde fora do GitHub e trate como segredo (ou use --sem-pin).');
  }

  const manifest = {
    gerado_em: agora.toISOString(),
    projeto: new URL(baseUrl).host,
    formato: args.format,
    sem_pin: args.semPin,
    tabelas: {},
    erros: {},
  };

  for (const tabela of tabelas) {
    try {
      const { rows, total } = await exportTabela(baseUrl, key, tabela, args.semPin);
      const arquivos = {};
      if (args.format === 'json' || args.format === 'both') {
        const nome = `${tabela.nome}.json`;
        const conteudo = JSON.stringify(rows, null, 2) + '\n';
        await writeFile(path.join(outDir, nome), conteudo, 'utf8');
        arquivos[nome] = sha256(conteudo);
      }
      if (args.format === 'csv' || args.format === 'both') {
        const nome = `${tabela.nome}.csv`;
        const conteudo = toCsv(rows);
        await writeFile(path.join(outDir, nome), conteudo, 'utf8');
        arquivos[nome] = sha256(conteudo);
      }
      const divergiu = total !== null && total !== rows.length;
      manifest.tabelas[tabela.nome] = {
        linhas_exportadas: rows.length,
        total_no_banco: total,
        arquivos,
      };
      console.log(`  ${tabela.nome}: ${rows.length} linha(s)`
        + (divergiu ? `  <-- ATENÇÃO: banco reportou ${total} (escrita durante o backup?)` : ''));
    } catch (err) {
      manifest.erros[tabela.nome] = String(err.message || err);
      console.error(`  ${tabela.nome}: ERRO — ${err.message || err}`);
    }
  }

  await writeFile(
    path.join(outDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8',
  );

  const falhas = Object.keys(manifest.erros).length;
  if (falhas) {
    console.error(`Backup INCOMPLETO: ${falhas} tabela(s) com erro. Veja manifest.json.`);
    process.exitCode = 1;
  } else {
    console.log('Backup completo. Confira manifest.json e guarde a pasta fora do Supabase.');
  }
}

main().catch((err) => {
  console.error(`Falha inesperada: ${err.message || err}`);
  process.exitCode = 1;
});
