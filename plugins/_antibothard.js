/**
 * ╔═╗ ╔═╗ ╔╦╗ ╦ ╔═╗ ╔═╗      ╔╗  ╔═╗ ╔╦╗
 * ║ ╦ ║ ║  ║  ║ ║   ╠═╣      ╠╩╗ ║ ║  ║
 * ╚═╝ ╚═╝  ╩  ╩ ╚═╝ ╩ ╩      ╚═╝ ╚═╝  ╩
 * @author ༄ Đev Šoberano ×͜×
 * @project Gotica Bot — ANTI-BOT HARD (detecção por aparelhos vinculados)
 *
 * DIFERENÇA PRO _antibot.js: ele só pega bot que MANDA mensagem com
 * assinatura BAE5/3EB0/ILSYM. Este módulo consulta a QUANTIDADE de
 * aparelhos vinculados da conta (USync devices) — quem está com
 * WhatsApp Web, desktop ou sessão de bot ativa tem 2+ aparelhos, e é
 * banido na ENTRADA, antes de conseguir fazer qualquer coisa.
 *
 * Lógica de detecção: AntiBot Max — Sharllys | ColumbinaBot
 * (https://columbinabot.com.br) — uso livre mantendo os créditos.
 *
 * Regras:
 *  - só roda onde cfg.antibothard === true (JSON do grupo)
 *  - admins, dono (global.owner) e o próprio bot são ISENTOS
 *  - resposta inconclusiva do USync → NUNCA remove (não chuta)
 *  - rate limit: 1 consulta por membro/60s e ~10 por minuto no total
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { WAMessageStubType } from '@whiskeysockets/baileys'

const DB_DIR = path.join(process.cwd(), 'src', 'database', 'grupos')

const limpar = jid => String(jid || '').split(':')[0].split('@')[0].replace(/[^0-9]/g, '')
const ehAdmin = p => p.admin === 'admin' || p.admin === 'superadmin' || p.admin === true
const idsDe = p => [p.id, p.jid, p.lid, p.phoneNumber].filter(Boolean).map(limpar)

function readGroupConfig(groupJid) {
    if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true })
    const cleanFrom = String(groupJid).split('@')[0] + '@g.us'
    const p = path.join(DB_DIR, `${cleanFrom}.json`)
    if (fs.existsSync(p)) {
        try {
            const raw = fs.readFileSync(p, 'utf-8')
            const parsed = raw ? JSON.parse(raw) : []
            const arr = Array.isArray(parsed) ? parsed : [parsed]
            return arr[0] || {}
        } catch (e) { return {} }
    }
    return {}
}

// ─────────────────────────────────────────────────────────────
//  USYNC — quantos aparelhos a conta tem vinculados
// ─────────────────────────────────────────────────────────────

const pessoa = v => (typeof v === 'string' && /^\d{1,32}(?::\d{1,5})?@(s\.whatsapp\.net|lid)$/.test(v)) ? v.replace(/:\d+@/, '@') : ''

function criarConsultaDispositivos(alvo) {
    const jid = pessoa(alvo)
    if (!jid) throw new Error('Consulta de dispositivos inválida')
    return {
        tag: 'iq', attrs: { to: 's.whatsapp.net', type: 'get', xmlns: 'usync' }, content: [
            {
                tag: 'usync', attrs: { context: 'message', mode: 'query', sid: crypto.randomUUID(), last: 'true', index: '0' }, content: [
                    { tag: 'query', attrs: {}, content: [{ tag: 'devices', attrs: { version: '2' } }] },
                    { tag: 'list', attrs: {}, content: [{ tag: 'user', attrs: { jid }, content: [] }] }
                ]
            }
        ]
    }
}

const filhos = n => Array.isArray(n?.content) ? n.content : []
const unico = (n, tag) => { const l = filhos(n).filter(f => f.tag === tag); return l.length === 1 ? l[0] : undefined }

/**
 * Port fiel de contarDispositivosNaEntrada (AntiBot Max).
 * null = inconclusivo → NÃO remove ninguém.
 * O aparelho principal tem ID 0 e precisa estar na lista.
 */
function contarDispositivos(no, aliases) {
    if (!no || no.tag !== 'iq' || no.attrs?.type !== 'result' || filhos(no).some(n => n.tag === 'error')) return null
    const usync = unico(no, 'usync')
    if (!usync || (usync.attrs.last !== undefined && usync.attrs.last !== 'true') || (usync.attrs.index !== undefined && usync.attrs.index !== '0')) return null
    const resultado = unico(usync, 'result')
    if (filhos(usync).filter(n => n.tag === 'result').length > 1) return null
    if (filhos(usync).some(n => n.tag === 'error') || (resultado && filhos(resultado).some(n => n.tag === 'error' || filhos(n).some(f => f.tag === 'error') || n.attrs.type === 'error'))) return null
    const lista = unico(usync, 'list')
    const usuarios = lista && filhos(lista)
    if (!usuarios || usuarios.length !== 1 || usuarios[0].tag !== 'user') return null
    const usuario = usuarios[0]
    const alvos = new Set(aliases.map(pessoa).filter(Boolean))
    if (!alvos.has(pessoa(usuario.attrs.jid)) || filhos(usuario).some(n => n.tag === 'error')) return null
    const devices = unico(usuario, 'devices')
    if (!devices || filhos(devices).some(n => !['device-list', 'key-index-list'].includes(n.tag))) return null
    const deviceList = unico(devices, 'device-list')
    if (!deviceList || !Array.isArray(deviceList.content) || !deviceList.content.length || deviceList.content.length > 128) return null
    const ids = new Set()
    for (const d of deviceList.content) {
        if (d.tag !== 'device' || !/^\d{1,5}$/.test(d.attrs.id || '') || Number(d.attrs.id) > 65535 || ids.has(Number(d.attrs.id))) return null
        if (d.content !== undefined && (!Array.isArray(d.content) || d.content.length)) return null
        if (d.attrs['key-index'] !== undefined && (!/^\d{1,10}$/.test(d.attrs['key-index']) || Number(d.attrs['key-index']) > 0xffffffff)) return null
        ids.add(Number(d.attrs.id))
    }
    return ids.has(0) ? ids.size : null
}

// ─────────────────────────────────────────────────────────────
//  RATE LIMIT (nunca flooda o USync — isso derruba a sessão)
// ─────────────────────────────────────────────────────────────
const rate = { globalProx: 0, porMembro: new Map() }

function podeConsultar(chaveMembro) {
    const agora = Date.now()
    if (agora < rate.globalProx) return false
    if ((rate.porMembro.get(chaveMembro) || 0) > agora) return false
    rate.porMembro.set(chaveMembro, agora + 60_000)
    if (rate.porMembro.size > 4096) rate.porMembro.delete(rate.porMembro.keys().next().value)
    rate.globalProx = agora + 6_000 // ~10 por minuto
    return true
}

/**
 * Espera a janela global liberar ANTES de verificar (scan/entrada).
 * Sem isso o rate limit PULAVA os membros: o loop avançava em 700ms e
 * todo mundo além do primeiro era descartado em silêncio.
 */
async function esperarSlotGlobal() {
    while (Date.now() < rate.globalProx) {
        await new Promise((r) => setTimeout(r, 250))
    }
}

// ─────────────────────────────────────────────────────────────
//  EXCEÇÕES: dono, bot próprio e admins do grupo
// ─────────────────────────────────────────────────────────────
function numerosDoDono() {
    return (global.owner || []).map(v => limpar(Array.isArray(v) ? v[0] : v)).filter(Boolean)
}

function isento(alvoLimpo, groupMetadata, conn, participants) {
    if (!alvoLimpo) return true
    const donos = numerosDoDono()
    if (donos.includes(alvoLimpo)) return true
    const botNum = limpar(conn?.user?.id || '')
    const botLid = limpar(conn?.user?.lid || '')
    if (alvoLimpo === botNum || (botLid && alvoLimpo === botLid)) return true
    const lista = participants || groupMetadata?.participants || []
    if (lista.some(p => idsDe(p).includes(alvoLimpo) && ehAdmin(p))) return true
    return false
}

/** Resolve o JID (@lid ou @s.whatsapp.net) pro número real (PN) do membro. */
async function resolverPN(conn, sender, participants) {
    const s = String(sender || '')
    if (s.endsWith('@s.whatsapp.net')) return pessoa(s)
    const lista = participants || []
    const alvo = lista.find(p => idsDe(p).includes(limpar(s)))
    if (alvo) {
        const pn = pessoa(alvo.phoneNumber) || pessoa(alvo.jid || alvo.id)
        if (pn && pn.endsWith('@s.whatsapp.net')) return pn
    }
    try {
        const pn = await conn?.signalRepository?.lidMapping?.getPNForLID?.(s)
        if (pn) {
            const real = String(pn).includes('@') ? pn : `${limpar(pn)}@s.whatsapp.net`
            if (real.endsWith('@s.whatsapp.net')) return pessoa(real)
        }
    } catch (e) { }
    // Último recurso: o próprio LID. O WhatsApp entrega quem acabou de
    // entrar como @lid e o USync aceita consultar pelo lid direto — sem
    // isso a entrada nunca era verificada ("sem número resolvido").
    if (s.endsWith('@lid')) return pessoa(s)
    return ''
}

// ─────────────────────────────────────────────────────────────
//  VERIFICAÇÃO PRINCIPAL
// ─────────────────────────────────────────────────────────────
async function verificarMembro(conn, grupo, sender, groupMetadata, participants, msg) {
    const alvoLimpo = limpar(sender)
    if (!alvoLimpo) return
    if (isento(alvoLimpo, groupMetadata, conn, participants)) return

    const chave = `${grupo}:${alvoLimpo}`
    // espera a janela global (em vez de pular o membro) e respeita o
    // cooldown de 60s por membro
    await esperarSlotGlobal()
    if ((rate.porMembro.get(chave) || 0) > Date.now()) {
        console.log(`[ANTIBOT-HARD] ${alvoLimpo} em cooldown de 60s — pulando`)
        return
    }
    rate.porMembro.set(chave, Date.now() + 60_000)
    if (rate.porMembro.size > 4096) rate.porMembro.delete(rate.porMembro.keys().next().value)
    rate.globalProx = Date.now() + 6_000

    const pn = await resolverPN(conn, sender, participants)
    if (!pn) {
        console.log(`[ANTIBOT-HARD] sem número resolvido pra ${sender} em ${grupo} — pulando`)
        return
    }

    const aliases = [pn, String(sender || ''), pessoa(sender || '')].filter(Boolean)
    let total = null
    try {
        const no = await conn.query(criarConsultaDispositivos(pn), 15_000)
        total = contarDispositivos(no, aliases)
    } catch (e) {
        console.log(`[ANTIBOT-HARD] USync falhou pra ${pn}: ${e.message}`)
        return
    }

    if (total === null) {
        console.log(`[ANTIBOT-HARD] ${pn} em ${grupo}: USync inconclusivo — não remove`)
        return
    }
    if (total <= 1) {
        console.log(`[ANTIBOT-HARD] ${pn} em ${grupo}: ${total} aparelho(s) — ok`)
        return
    }

    // RE-CONFIRMA no servidor antes de remover (cargo/id podem ter mudado)
    let meta = null
    try { meta = await conn.groupMetadata(grupo) } catch (e) { return }
    if (!meta) return
    const membros = meta.participants || []
    const membro = membros.find(p => idsDe(p).includes(alvoLimpo)) ||
        membros.find(p => idsDe(p).includes(limpar(pn)))
    if (!membro) return              // já saiu
    if (ehAdmin(membro)) return      // virou admin no meio da consulta

    const botNum = limpar(conn.user?.id || '')
    const botLid = limpar(conn.user?.lid || '')
    const botEhAdmin = membros.some(p => (idsDe(p).includes(botNum) || (botLid && idsDe(p).includes(botLid))) && ehAdmin(p))
    if (!botEhAdmin) return          // precisa ser admin pra remover

    console.log(`[ANTIBOT-HARD] Removendo ${pn} de ${grupo} — ${total} aparelhos vinculados`)

    const removido = await conn.groupParticipantsUpdate(grupo, [membro.id || pn], 'remove')
        .then(r => r?.[0]?.status === '200' || r?.[0]?.status === 'ok')
        .catch(e => { console.error('[ANTIBOT-HARD] falha ao remover:', e.message); return false })
    if (!removido) return

    // Apaga a mensagem do alvo (se veio de mensagem; na entrada não tem key.id)
    if (msg?.key?.id) {
        await conn.sendMessage(grupo, {
            delete: { remoteJid: grupo, fromMe: false, id: msg.key.id, participant: msg.key.participant || sender }
        }).catch(() => { })
    }

    const alvoJid = membro.id || pn
    const texto =
        `*🛡️ 𝐀𝐍𝐓𝐈-𝐁𝐎𝐓 𝐇𝐀𝐑𝐃*\n\n` +
        `> @${alvoLimpo} foi removido por ter *${total} aparelhos vinculados* (bot / WhatsApp Web). 💀`
    await conn.sendMessage(grupo, { text: texto, mentions: [alvoJid] }).catch(() => { })
}

/**
 * Varre TODOS os membros do grupo (comando !antibothard scan).
 * Respeita o mesmo rate limit e as mesmas exceções.
 */
export async function varrerGrupo(conn, groupJid, avisar = () => { }) {
    const cfg = readGroupConfig(groupJid)
    if (cfg.antibothard !== true) return { verificados: 0, removidos: 0 }

    let meta = null
    try { meta = await conn.groupMetadata(groupJid) } catch (e) {
        console.log(`[ANTIBOT-HARD] groupMetadata falhou em ${groupJid}: ${e.message}`)
        return { verificados: 0, removidos: 0 }
    }
    if (!meta?.participants?.length) {
        console.log(`[ANTIBOT-HARD] ${groupJid}: sem participantes visíveis — pulando scan`)
        return { verificados: 0, removidos: 0 }
    }

    const membros = meta.participants.filter(p => !ehAdmin(p))
    let verificados = 0

    for (const p of membros) {
        const alvo = p.phoneNumber || p.id || p.jid
        if (isento(limpar(alvo), meta, conn, meta.participants)) continue
        try {
            await verificarMembro(conn, groupJid, alvo, meta, meta.participants, null)
            verificados++
        } catch (e) {
            console.error('[ANTIBOT-HARD] erro no scan:', e.message)
        }
        await new Promise(r => setTimeout(r, 700)).catch(() => { })
    }

    // Conta os removidos de verdade: quem sumiu da lista de não-admins
    let removidos = 0
    try {
        const depois = await conn.groupMetadata(groupJid)
        const restantes = (depois.participants || []).filter(p => !ehAdmin(p)).length
        removidos = Math.max(0, membros.length - restantes)
    } catch (e) { }

    avisar(`*🛡️ 𝐀𝐍𝐓𝐈-𝐁𝐎𝐓 𝐇𝐀𝐑𝐃 — SCAN*\n\n` +
        `> Membros verificados: *${verificados}*\n` +
        `> Removidos (2+ aparelhos): *${removidos}*`)
    return { verificados, removidos }
}

// ─────────────────────────────────────────────────────────────
//  SCAN AUTOMÁTICO — varre os grupos com antibothard ligado de tempos
//  em tempos. Pega quem já estava no grupo e quem CONECTOU A BOT
//  depois de entrar (sem evento de entrada novo).
//  Guard em global pra não acumular timers quando o plugin recarrega.
// ─────────────────────────────────────────────────────────────
export const INTERVALO_SCAN_MS = 60 * 1000 // 1 minuto

let scanEmAndamento = false

function listarGruposAtivos() {
    try {
        if (!fs.existsSync(DB_DIR)) return []
        return fs.readdirSync(DB_DIR)
            .filter(f => f.endsWith('.json'))
            .map(f => f.slice(0, -'.json'.length))
            .filter(gid => gid.endsWith('@g.us'))
            .filter(gid => readGroupConfig(gid).antibothard === true)
    } catch (e) {
        return []
    }
}

function iniciarScanAutomatico() {
    if (global.__antibotHardScan) return // já está rodando (plugin recarregado)
    global.__antibotHardScan = setInterval(async () => {
        if (scanEmAndamento) return // rodada anterior ainda rolando
        const conn = global.conn
        if (!conn?.user) return // ainda não conectou
        const grupos = listarGruposAtivos()
        if (!grupos.length) return

        scanEmAndamento = true
        console.log(`[ANTIBOT-HARD] scan automático: ${grupos.length} grupo(s) ativo(s)`)
        try {
            for (const gid of grupos) {
                await varrerGrupo(conn, gid)
                await new Promise(r => setTimeout(r, 2000)) // respiro entre grupos
            }
        } catch (e) {
            console.error('[ANTIBOT-HARD] erro no scan automático:', e.message)
        } finally {
            scanEmAndamento = false
        }
    }, INTERVALO_SCAN_MS)
    console.log(`[ANTIBOT-HARD] scan automático agendado (a cada ${INTERVALO_SCAN_MS / 60000} min)`)
}

// Liga no carregamento do plugin (o boot do bot já importa tudo)
iniciarScanAutomatico()

// ─────────────────────────────────────────────────────────────
//  GATILHO DE ENTRADA — o participantsUpdate do index.js NÃO
//  despacha pro handler.js (o ramo de participantes lá é código
//  morto), então o plugin registra o próprio listener direto no
//  evento do Baileys. Guard em global pra recarregar sem duplicar.
// ─────────────────────────────────────────────────────────────
function registrarListenerEntrada() {
    const conn = global.conn
    if (!conn?.ev?.on) return

    // remove QUALQUER listener antigo deste plugin (hot-reload ou
    // módulo carregado 2x) — senão a entrada dispara em duplicidade
    try {
        const atuais = conn.ev.listeners?.('group-participants.update') || []
        for (const h of atuais) {
            if (h?.__antibotHard) {
                try { conn.ev.off('group-participants.update', h) } catch (e) { }
            }
        }
    } catch (e) { }
    if (global.__antibotHardHandler) {
        try { conn.ev.off?.('group-participants.update', global.__antibotHardHandler) } catch (e) { }
    }

    const handler = (up) => {
        try {
            if (up?.action !== 'add') return
            const grupo = up.id
            if (!grupo?.endsWith?.('@g.us')) return
            const cfg = readGroupConfig(grupo)
            if (cfg.antibothard !== true) return

            void (async () => {
                let meta = null
                let membros = null
                try {
                    meta = await conn.groupMetadata(grupo)
                    membros = meta?.participants || null
                } catch (e) { /* sem metadata ainda — tenta sem ela */ }

                for (const p of (up.participants || [])) {
                    console.log(`[ANTIBOT-HARD] entrada detectada: ${p} em ${grupo}`)
                    try {
                        await verificarMembro(conn, grupo, p, meta, membros, null)
                    } catch (e) {
                        console.error('[ANTIBOT-HARD ERROR] entrada:', e.message)
                    }
                }
            })()
        } catch (e) {
            console.error('[ANTIBOT-HARD ERROR] listener:', e.message)
        }
    }

    handler.__antibotHard = true
    global.__antibotHardHandler = handler
    conn.ev.on('group-participants.update', handler)
    console.log('[ANTIBOT-HARD] listener de entrada registrado (group-participants.update)')
}

registrarListenerEntrada()

/**
 * Hook chamado pelo handler:
 *  - ENTRADA de membro (fakeM com messageStubType ADD)
 *  - e em mensagens comuns como fallback (mesmo rate limit)
 */
export async function before(m, args = {}) {
    try {
        const { conn, groupMetadata, participants } = args
        if (!m || !m.isGroup || !m.chat || !conn) return

        const cfg = readGroupConfig(m.chat)
        if (cfg.antibothard !== true) return

        const ehEntrada = m.messageStubType === WAMessageStubType.GROUP_PARTICIPANT_ADD
        const ehSaida = m.messageStubType === WAMessageStubType.GROUP_PARTICIPANT_LEAVE
        if (ehSaida) return

        // Só verifica na ENTRADA (banir antes do ataque) — em mensagem comum
        // o _antibot.js já cobre quem manda com assinatura de bot.
        if (!ehEntrada) return

        // Dispara em background: não segura o loop do handler
        void verificarMembro(conn, m.chat, m.sender, groupMetadata, participants, m)
            .catch(e => console.error('[ANTIBOT-HARD ERROR]', e))
    } catch (e) {
        console.error('[ANTIBOT-HARD ERROR]', e)
    }
}
