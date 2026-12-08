/**
 * ╔═╗ ╔═╗ ╔╦╗ ╦ ╔═╗ ╔═╗      ╔╗  ╔═╗ ╔╦╗
 * ║ ╦ ║ ║  ║  ║ ║   ╠═╣      ╠╩╗ ║ ║  ║
 * ╚═╝ ╚═╝  ╩  ╩ ╚═╝ ╩ ╩      ╚═╝ ╚═╝  ╩
 * @author ༄ Đev Šoberano ×͜×
 * @project Gotica Bot — Comando !antibothard on/off/scan
 *
 * O !antibot comum só expulsa bot que MANDA mensagem (assinatura
 * BAE5/3EB0). Este é o HARD: quem tem aparelho vinculado a bot /
 * WhatsApp Web é banido na ENTRADA, pelo hook plugins/_antibothard.js.
 *
 * Uso:
 *   !antibothard          → status
 *   !antibothard on       → liga
 *   !antibothard off      → desliga
 *   !antibothard scan     → varre todos os membros do grupo agora
 */
import fs from 'fs'
import path from 'path'
import { generateWAMessageFromContent } from '@whiskeysockets/baileys'

const DB_DIR = path.join(process.cwd(), 'src', 'database', 'grupos')

function buildInteractiveNodes(chatId) {
    const nodes = [
        {
            tag: 'biz',
            attrs: {},
            content: [
                {
                    tag: 'interactive',
                    attrs: { type: 'native_flow', v: '1' },
                    content: [
                        { tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }
                    ]
                }
            ]
        }
    ]

    if (!chatId.endsWith('@g.us')) {
        nodes.push({ tag: 'bot', attrs: { biz_bot: '1' } })
    }

    return nodes
}

async function sendComBotao(conn, chatId, texto, quoted) {
    const interactiveMessage = {
        header: { hasMediaAttachment: false },
        body: { text: texto },
        nativeFlowMessage: {
            buttons: [
                {
                    name: "cta_url",
                    buttonParamsJson: JSON.stringify({
                        display_text: "✦ 💋 𝗖𝗔𝗡𝗔𝗟 𝗚𝗢𝗧𝗜𝗖𝗔 ✦",
                        url: global.canal || "https://whatsapp.com/channel/0029Vb8SRN5CcW4sYg65Tp2K"
                    })
                }
            ]
        }
    }

    try {
        const msgi = generateWAMessageFromContent(chatId, { interactiveMessage }, { userJid: conn.user.id, quoted })
        await conn.relayMessage(chatId, msgi.message, {
            messageId: msgi.key.id,
            additionalNodes: buildInteractiveNodes(chatId)
        })
    } catch (e) {
        await conn.sendMessage(chatId, { text: texto }, { quoted }).catch(() => { })
    }
}

function getConfigPath(groupJid) {
    if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true })
    const cleanFrom = groupJid.split('@')[0] + '@g.us'
    return path.join(DB_DIR, `${cleanFrom}.json`)
}

function readGroupConfig(groupJid) {
    const p = getConfigPath(groupJid)
    if (fs.existsSync(p)) {
        try {
            const raw = fs.readFileSync(p, 'utf-8')
            const parsed = raw ? JSON.parse(raw) : []
            const arr = Array.isArray(parsed) ? parsed : [parsed]
            return arr[0] || {}
        } catch (e) {
            return {}
        }
    }
    return {}
}

function writeGroupConfig(groupJid, data) {
    const p = getConfigPath(groupJid)
    fs.writeFileSync(p, JSON.stringify([data], null, 2))
}

let handler = async (m, { conn, args, isAdmin, isOwner }) => {
    if (!m.isGroup) return m.reply('❌ Esse comando só funciona em grupos!')
    if (!isAdmin && !isOwner) return m.reply('❌ Apenas administradores podem configurar o anti-bot hard!')

    const cfg = readGroupConfig(m.chat)
    const ativoAtual = cfg.antibothard === true

    if (!args[0]) {
        const texto =
            `*🛡️ ANTI-BOT HARD*\n\n` +
            `_Status atual:_ ${ativoAtual ? '*ATIVADO* ✅' : '*DESATIVADO* ❌'}\n\n` +
            `_O que ele faz:_\n> Bane na ENTRADA quem tiver aparelho vinculado a bot/WhatsApp Web. Admins, dono e o próprio bot ficam isentos.\n\n` +
            `_Scan automático:_ a cada *10 minutos* (pega quem conectou a bot depois de entrar).\n\n` +
            `_Pra usar:_\n> *!antibothard on*\n> *!antibothard off*\n> *!antibothard scan* (varre agora)`
        return sendComBotao(conn, m.chat, texto, m)
    }

    if (/^on$/i.test(args[0])) {
        if (ativoAtual) {
            return sendComBotao(conn, m.chat, `*🛡️ ANTI-BOT HARD*\n\n> _Opa!_ Essa função *já está ATIVADA* ✅`, m)
        }
        cfg.antibothard = true
        writeGroupConfig(m.chat, cfg)
        return sendComBotao(conn, m.chat, `*🛡️ ANTI-BOT HARD*\n\n> ✅ Função *ATIVADA* com sucesso!\n\n_Membros com aparelho vinculado a bot/Web serão removidos na entrada._`, m)
    }

    if (/^off$/i.test(args[0])) {
        if (!ativoAtual) {
            return sendComBotao(conn, m.chat, `*🛡️ ANTI-BOT HARD*\n\n> _Opa!_ Essa função *já está DESATIVADA* ❌`, m)
        }
        cfg.antibothard = false
        writeGroupConfig(m.chat, cfg)
        return sendComBotao(conn, m.chat, `*🛡️ ANTI-BOT HARD*\n\n> 🔕 Função *DESATIVADA* com sucesso!`, m)
    }

    if (/^scan$/i.test(args[0])) {
        if (!ativoAtual) {
            return sendComBotao(conn, m.chat, `*🛡️ ANTI-BOT HARD*\n\n> _Ligue antes:_ *!antibothard on*`, m)
        }
        await sendComBotao(conn, m.chat, `*🛡️ ANTI-BOT HARD*\n\n> 🔎 Varrendo os membros do grupo... (pode demorar um pouco)`, m)
        try {
            const { varrerGrupo } = await import('./_antibothard.js')
            await varrerGrupo(conn, m.chat, (texto) => sendComBotao(conn, m.chat, texto, m))
        } catch (e) {
            console.error('[ANTIBOT-HARD] erro no scan:', e)
            return sendComBotao(conn, m.chat, `*🛡️ ANTI-BOT HARD*\n\n> ❌ Erro no scan: ${e.message}`, m)
        }
        return
    }

    return sendComBotao(conn, m.chat, `❌ _Use:_ *!antibothard on* | *!antibothard off* | *!antibothard scan*`, m)
}

handler.help = ['antibothard']
handler.tags = ['admin']
handler.command = /^antibothard$/i
handler.group = true
handler.admin = true

export default handler
