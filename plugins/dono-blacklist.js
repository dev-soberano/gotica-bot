/**
 * ╔═╗ ╔═╗ ╔╦╗ ╦ ╔═╗ ╔═╗      ╔╗  ╔═╗ ╔╦╗
 * ║ ╦ ║ ║  ║  ║ ║   ╠═╣     ╠╩╗ ║ ║  ║ 
 * ╚═╝ ╚═╝  ╩  ╩ ╚═╝ ╩ ╩     ╚═╝ ╚═╝  ╩ 
 * @author Leandro Rocha
 * @link https://github.com/leandromemes
 * @project Gotica Bot - BLACKLIST GLOBAL (padrão L Bot)
 *
 *   !addblacklist @user [motivo]   - bloqueia o usuário (não usa comandos)
 *   !delblacklist  @user           - remove da blacklist
 *   !listblacklist                 - lista os bloqueados
 *   Aliases: addblackglobal / rmblackglobal / listblackglobal
 */

import { lerDado, gravarDado } from '../lib/grupo.js'

const ARQUIVO = 'blacklist.json'

function lerBlacklist() {
    const dados = lerDado(ARQUIVO, { usuarios: {} })
    if (!dados || typeof dados !== 'object' || !dados.usuarios || typeof dados.usuarios !== 'object') {
        return { usuarios: {} }
    }
    return dados
}

/**
 * Resolve o alvo da ação: menção (@), resposta (quote) ou número digitado.
 * Retorna { jid, chaves[], motivo } — chaves guarda todas as formas de
 * identificar o usuário (telefone e LID) pra bater em qualquer formato
 * que o WhatsApp entregar o sender na hora do bloqueio.
 */
function resolverAlvo(m, text, groupMetadata) {
    let jid = null
    let motivo = ''

    if (m.mentionedJid && m.mentionedJid[0]) {
        jid = m.mentionedJid[0]
        motivo = String(text || '').replace(/@\d+/g, '').trim()
    } else if (m.quoted && m.quoted.sender) {
        jid = m.quoted.sender
        motivo = String(text || '').trim()
    } else if (text) {
        const partes = String(text).trim().split(/\s+/)
        const num = partes[0].replace(/[^0-9]/g, '')
        if (num.length >= 10) {
            jid = num + '@s.whatsapp.net'
            motivo = partes.slice(1).join(' ')
        }
    }

    if (!jid) return null

    const chaves = new Set()
    const bruto = jid.split('@')[0].replace(/[^0-9]/g, '')
    if (bruto) chaves.add(bruto)

    // LID (identidade nova do WhatsApp): tenta achar o telefone real
    // na lista de participantes do grupo
    if (jid.endsWith('@lid') && groupMetadata && Array.isArray(groupMetadata.participants)) {
        const p = groupMetadata.participants.find(u => u && (u.lid === jid || u.id === jid))
        const real = (p && (p.id || p.lid)) || ''
        const dig = String(real).split('@')[0].replace(/[^0-9]/g, '')
        if (dig) chaves.add(dig)
    }

    return { jid, chaves: [...chaves], motivo: motivo || 'Não especificado' }
}

let handler = async (m, { conn, command, text, usedPrefix, groupMetadata }) => {
    const cmd = (command || '').toLowerCase()

    // ══════════════ ADD ══════════════
    if (cmd === 'addblacklist' || cmd === 'addblackglobal') {
        const alvo = resolverAlvo(m, text, groupMetadata)
        if (!alvo) {
            return m.reply(`🚫 *Blacklist Global*\n\nMarque o usuário, responda uma mensagem ou digite o número:\n\n*${usedPrefix}addblacklist 5511999998888 motivo*`)
        }

        const dados = lerBlacklist()
        if (alvo.chaves.some(k => dados.usuarios[k])) {
            return m.reply('⚠️ *Este usuário já está na blacklist global.*')
        }

        const por = m.pushName || (m.sender || '').split('@')[0] || 'Desconhecido'
        const entrada = {
            motivo: alvo.motivo,
            adicionadoPor: por,
            adicionadoEm: Date.now(),
            jid: alvo.jid
        }
        alvo.chaves.forEach(k => { dados.usuarios[k] = entrada })

        if (!gravarDado(ARQUIVO, dados)) {
            return m.reply('❌ Erro ao salvar a blacklist. Tente novamente.')
        }

        return m.reply(`🚫 *Usuário adicionado à blacklist global*\n\n👤 @${alvo.chaves[0]}\n📝 Motivo: ${alvo.motivo}`, null, { mentions: [alvo.jid] })
    }

    // ══════════════ DEL ══════════════
    if (cmd === 'delblacklist' || cmd === 'rmblackglobal' || cmd === 'rmblacklist') {
        const alvo = resolverAlvo(m, text, groupMetadata)
        if (!alvo) {
            return m.reply(`🚫 *Blacklist Global*\n\nMarque o usuário ou digite o número:\n\n*${usedPrefix}delblacklist 5511999998888*`)
        }

        const dados = lerBlacklist()
        const tinha = alvo.chaves.filter(k => dados.usuarios[k])
        if (!tinha.length) {
            return m.reply('❌ *Este usuário não está na blacklist global.*')
        }
        tinha.forEach(k => { delete dados.usuarios[k] })
        gravarDado(ARQUIVO, dados)

        return m.reply(`✅ *Usuário removido da blacklist global*\n\n👤 @${alvo.chaves[0]}`, null, { mentions: [alvo.jid] })
    }

    // ══════════════ LIST ══════════════
    if (cmd === 'listblacklist' || cmd === 'listblackglobal') {
        const dados = lerBlacklist()
        const chaves = Object.keys(dados.usuarios)
        if (!chaves.length) {
            return m.reply('📋 *A blacklist global está vazia.*')
        }

        let txt = '🛑 *BLACKLIST GLOBAL* 🛑'
        const mentions = []
        const vistos = new Set()

        for (const k of chaves) {
            const e = dados.usuarios[k] || {}
            // Mesmo usuário pode estar salvo em 2 chaves (telefone + LID)
            const id = e.jid || k
            if (vistos.has(id)) continue
            vistos.add(id)

            const quando = e.adicionadoEm
                ? new Date(e.adicionadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
                : '?'
            txt += `\n\n➤ @${k}\n   Motivo: ${e.motivo || 'Não especificado'}\n   Adicionado por: ${e.adicionadoPor || 'Desconhecido'}\n   Data: ${quando}`
            mentions.push(id)
        }

        return m.reply(txt, null, { mentions })
    }
}

handler.help = ['addblacklist @user motivo', 'delblacklist @user', 'listblacklist']
handler.tags = ['owner']
handler.command = ['addblacklist', 'addblackglobal', 'delblacklist', 'rmblacklist', 'rmblackglobal', 'listblacklist', 'listblackglobal']
handler.owner = true

export default handler