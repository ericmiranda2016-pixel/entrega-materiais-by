#!/usr/bin/env node
// =====================================================================
// restaurar-backup.mjs — restaura/sincroniza o banco STANDBY a partir
// de uma pasta de backup do export-backup.mjs (JSON por tabela +
// manifest.json). Entrega de Materiais BYD.
//
// Uso:
//   SUPABASE_URL="https://<standby>.supabase.co" \
//   SUPABASE_ANON_KEY="<chave anon do STANDBY>" \
//   node supabase/restaurar-backup.mjs <pasta-do-backup> [--dry-run]
//
// --dry-run: valida a pasta (manifest, contagens, hashes) e mostra o
// plano SEM rede e SEM precisar das variáveis de ambiente.
//
// Segurança: a chave vem só do ambiente, nunca é impressa; nenhuma
// linha de dado (PIN incluído) é impressa. Nunca use service_role.
// A estrutura (tabelas/RLS/grants/realtime) precisa já existir no
// alvo: rode supabase/standby-schema.sql no projeto standby antes.
//
// Ordem segura (README-backup.md): cadastros → movimento →
// histórico → estoque_saldo por último. Upsert idempotente
// (on_conflict na PK/unique): rodar de novo não duplica.
// Tabelas com id identity (recursos_turno, passagens_turno,
// relatorios_turno, log_limpeza): o id NÃO é enviado (o banco gera);
// relatorios usa a unique (data_operacional, turno) e escala a
// unique (turno, tipo_dia). passagens/log_limpeza sem chave natural:
// só insere se a tabela alvo estiver vazia ou com menos linhas que
// o backup — senão pula e avisa (evita duplicar histórico).
// =====================================================================
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const ORDEM = [
  // cadastros e config
  'usuarios', 'recursos_turno', 'modelos', 'config_frota',
  'controle_turnos', 'escala_turnos', 'lotes',
  // movimento
  'entradas_estoque', 'apontamentos', 'ciclos_viagens', 'frotas_patio',
  // histórico de turno
  'passagens_turno', 'relatorios_turno', 'motorista_turno_eventos', 'avarias',
  'log_limpeza',
  // saldo por último
  'estoque_saldo',
];
const ON_CONFLICT = {
  usuarios: 'matricula', modelos: 'modelo_base', config_frota: 'chave',
  controle_turnos: 'turno', escala_turnos: 'turno,tipo_dia',
  lotes: 'id_lote', entradas_estoque: 'id_entrada',
  apontamentos: 'id_apontamento', ciclos_viagens: 'id_viagem',
  frotas_patio: 'frota', relatorios_turno: 'data_operacional,turno',
  motorista_turno_eventos: 'id_evento', avarias: 'id', estoque_saldo: 'id',
};
const SEM_ID = new Set(['recursos_turno', 'escala_turnos',
  'passagens_turno', 'relatorios_turno', 'log_limpeza']);
const SO_SE_VAZIA_OU_MENOR = new Set(['passagens_turno', 'log_limpeza',
  'recursos_turno']); // sem chave natural: não duplicar em re-sync

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const pasta = args.find((a) => !a.startsWith('--'));
if (!pasta || args.includes('--help')) {
  console.log('Uso: node supabase/restaurar-backup.mjs <pasta-do-backup> [--dry-run]');
  process.exit(pasta ? 0 : 1);
}
if (!existsSync(join(pasta, 'manifest.json'))) {
  console.error(`ERRO: ${pasta}/manifest.json não encontrado.`);
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(join(pasta, 'manifest.json'), 'utf8'));
console.log(`Backup de ${manifest.gerado_em || '?'} (origem: ${manifest.projeto || '?'})`);
if (manifest.sem_pin) {
  console.log('AVISO: backup gerado com --sem-pin: logins NÃO serão restaurados.');
}

// Valida arquivos, contagens e hashes antes de qualquer rede.
const dados = {};
let problemas = 0;
for (const tabela of ORDEM) {
  const arq = join(pasta, `${tabela}.json`);
  if (!existsSync(arq)) { console.error(`ERRO: falta ${tabela}.json`); problemas++; continue; }
  const bruto = readFileSync(arq);
  const hashEsperado = manifest.tabelas?.[tabela]?.arquivos?.[`${tabela}.json`];
  if (hashEsperado && createHash('sha256').update(bruto).digest('hex') !== hashEsperado) {
    console.error(`ERRO: hash de ${tabela}.json não bate com o manifest.`); problemas++;
  }
  const linhas = JSON.parse(bruto.toString('utf8'));
  const esperado = manifest.tabelas?.[tabela]?.linhas_exportadas;
  if (esperado !== undefined && esperado !== linhas.length) {
    console.error(`ERRO: ${tabela} tem ${linhas.length} linhas, manifest diz ${esperado}.`);
    problemas++;
  }
  dados[tabela] = linhas;
}
if (problemas) { console.error(`Backup inválido: ${problemas} problema(s). Nada enviado.`); process.exit(1); }

const total = ORDEM.reduce((s, t) => s + dados[t].length, 0);
console.log(`Plano: ${ORDEM.length} tabelas, ${total} linhas, ordem cadastros → movimento → histórico → estoque_saldo.`);
for (const t of ORDEM) console.log(`  ${t}: ${dados[t].length} linha(s)`);
if (dryRun) { console.log('Dry-run: nenhuma rede acessada, nada enviado.'); process.exit(0); }

const baseUrl = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const key = String(process.env.SUPABASE_ANON_KEY || '').trim();
if (!baseUrl || !key) {
  console.error('ERRO: defina SUPABASE_URL e SUPABASE_ANON_KEY do projeto STANDBY (nunca o de produção sem intenção).');
  process.exit(1);
}
console.log(`Alvo: ${new URL(baseUrl).host}`);
const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

async function contar(tabela) {
  const r = await fetch(`${baseUrl}/rest/v1/${tabela}?select=*`, {
    method: 'HEAD', headers: { ...headers, Prefer: 'count=exact' },
  });
  if (!r.ok) throw new Error(`contagem de ${tabela}: HTTP ${r.status}`);
  return Number((r.headers.get('content-range') || '/0').split('/')[1]);
}

let falhas = 0;
for (const tabela of ORDEM) {
  let linhas = dados[tabela];
  if (!linhas.length) { console.log(`  ${tabela}: vazia no backup, pulando.`); continue; }
  try {
    if (SO_SE_VAZIA_OU_MENOR.has(tabela)) {
      const atual = await contar(tabela);
      if (atual >= linhas.length) {
        console.log(`  ${tabela}: alvo já tem ${atual} linha(s) >= backup (${linhas.length}), pulando para não duplicar.`);
        continue;
      }
      if (atual > 0) linhas = linhas.slice(atual); // completa só o que falta (ordem do export)
    }
    const payload = SEM_ID.has(tabela)
      ? linhas.map(({ id, ...resto }) => resto) : linhas;
    const conflito = ON_CONFLICT[tabela];
    const url = `${baseUrl}/rest/v1/${tabela}` + (conflito ? `?on_conflict=${conflito}` : '');
    for (let i = 0; i < payload.length; i += 200) {
      const r = await fetch(url, {
        method: 'POST',
        headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(payload.slice(i, i + 200)),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status} em ${tabela}`);
    }
    console.log(`  ${tabela}: ${payload.length} linha(s) enviadas.`);
  } catch (e) {
    falhas++;
    console.error(`  ${tabela}: ERRO — ${e.message}`);
  }
}

console.log('Conferência final (linhas no alvo × backup):');
for (const tabela of ORDEM) {
  try {
    const atual = await contar(tabela);
    const ok = atual >= dados[tabela].length;
    if (!ok) falhas++;
    console.log(`  ${tabela}: alvo ${atual} × backup ${dados[tabela].length} ${ok ? 'OK' : 'FALTANDO'}`);
  } catch (e) { falhas++; console.error(`  ${tabela}: ERRO — ${e.message}`); }
}
console.log(falhas ? `Restauração com ${falhas} problema(s) — veja acima.` : 'Restauração completa e conferida.');
process.exit(falhas ? 1 : 0);
