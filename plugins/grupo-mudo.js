/**
 * ╔═╗ ╔═╗ ╔╦╗ ╦ ╔═╗ ╔═╗      ╔╗  ╔═╗ ╔╦╗
 * ║ ╦ ║ ║  ║  ║ ║   ╠═╣      ╠╩╗ ║ ║  ║ 
 * ╚═╝ ╚═╝  ╩  ╩ ╚═╝ ╩ ╩      ╚═╝ ╚═╝  ╩ 
 * @author Leandro Rocha
 * @link https://github.com/leandromemes
 * @project Gotica Bot
 */

// Mute POR GRUPO: estado em db.users[jid].mutoGrupos = { [groupJid]: { count, warned } }
// Mutado num grupo não afeta os outros (lá a pessoa fala normal).
// O flag antigo .muto (global) virou só legado — quem já estava mutado antes
// deste update precisa ser mutado de novo.
const AVISO_APOS = 5 // mensagens apagadas antes do aviso de ban

let handler = async (m, { conn, command, text }) => {
    // 1. Identifica o alvo
    let who = m.mentionedJid[0] ? m.mentionedJid[0] : m.quoted ? m.quoted.sender : text.replace(/[^0-9]/g, '') + '@s.whatsapp.net'

    if (!who || who.length < 10) return m.reply('⭐ *Hey!* Mencione ou responda alguém para mutar/desmutar. 💋')

    // 2. Garante que o usuário existe no banco de dados
    if (!global.db.data.users[who]) {
        global.db.data.users[who] = {
            exp: 0, coin: 0, bank: 0, level: 0, registered: false, muto: false
        }
    }
    const u = global.db.data.users[who]
    if (!u.mutoGrupos || typeof u.mutoGrupos !== 'object') u.mutoGrupos = {}

    // 3. Proteções (Dono, Bot e Admins)
    const groupMetadata = await conn.groupMetadata(m.chat)
    const groupOwner = groupMetadata.owner || m.chat.split`-`[0] + '@s.whatsapp.net'
    const botNumber = conn.user.jid
    const isTargetAdmin = groupMetadata.participants.find(p => p.id === who)?.admin

    if (who === botNumber) return m.reply('⭐ *Erro:* Eu não posso me mutar. 💋')
    if (who === groupOwner) return m.reply('⭐ *Erro:* Não posso mutar o dono do grupo. 💋')
    if (isTargetAdmin && (command === 'mute' || command === 'mutar')) return m.reply('⭐ *Erro:* Admins não podem ser mutados. 💋')

    // 4. Lógica de Mute/Unmute (por grupo!)
    if (command === 'mute' || command === 'mutar') {
        if (u.mutoGrupos[m.chat]) return m.reply('⭐ Este usuário já está mutado *neste grupo*. 💋')
        u.mutoGrupos[m.chat] = { count: 0, warned: false }
        u.muto = true // legado (comandos antigos / limparmuto global)
        await m.react("🤫")
        await conn.reply(m.chat, `*𝗨𝘀𝘂𝗮́𝗿𝗶𝗼 𝗠𝘂𝘁𝗮𝗱𝗼* ⭐\n\nAs mensagens de @${who.split('@')[0]} serão apagadas *neste grupo*. 💋`, m, { mentions: [who] })
    }

    if (command === 'unmute' || command === 'desmutar') {
        if (!u.mutoGrupos[m.chat] && !u.muto) return m.reply('⭐ Este usuário não está mutado neste grupo. 💋')
        if (u.mutoGrupos[m.chat]) delete u.mutoGrupos[m.chat]
        if (Object.keys(u.mutoGrupos).length === 0) u.muto = false
        await m.react("🔊")
        await conn.reply(m.chat, `*𝗨𝘀𝘂𝗮́𝗿𝗶𝗼 𝗗𝗲𝘀𝗺𝘂𝘁𝗮𝗱𝗼* ⭐\n\nA voz de @${who.split('@')[0]} foi devolvida. 💋`, m, { mentions: [who] })
    }
}

// Apaga as mensagens de quem está mutado NO GRUPO ONDE a mensagem chegou.
// Aviso aos 5 apagados; ban (remove do grupo) se continuar depois do aviso.
handler.before = async function (m, ctx) {
    try {
        if (!m?.isGroup || m.fromMe) return
        const u = global.db.data?.users?.[m.sender]
        const st = u?.mutoGrupos?.[m.chat]
        if (!st) return

        const conn = ctx?.conn || this

        // se virou admin/dono do grupo, desmuta automaticamente
        const meta = ctx?.groupMetadata?.participants
            ? ctx.groupMetadata
            : await conn.groupMetadata(m.chat).catch(() => null)
        const part = meta?.participants?.find(p => p.id === m.sender)
        if (part?.admin || (meta?.owner && meta.owner === m.sender)) {
            delete u.mutoGrupos[m.chat]
            if (Object.keys(u.mutoGrupos).length === 0) u.muto = false
            return
        }

        try {
            await conn.sendMessage(m.chat, { delete: m.key })
        } catch (eDel) {
            console.error('[mute] não apagou (bot é admin?):', eDel.message)
            return
        }

        st.count = (st.count || 0) + 1
        const tag = '@' + String(m.sender).split('@')[0]

        if (!st.warned && st.count >= AVISO_APOS) {
            st.warned = true
            await conn.reply(
                m.chat,
                `⚠️ ${tag} você está *MUTADO(A)* neste grupo — já apaguei *${st.count}* suas mensagens.\n\nSe continuar falando, você será *BANIDO(A)* do grupo! 🚫`,
                m,
                { mentions: [m.sender] }
            ).catch(() => {})
        } else if (st.warned) {
            // continua falando depois do aviso → ban
            try {
                await conn.groupParticipantsUpdate(m.chat, [m.sender], 'remove')
            } catch (eBan) {
                console.error('[mute] ban falhou (bot é admin?):', eBan.message)
                return // mantém o mute e tenta de novo na próxima mensagem
            }
            delete u.mutoGrupos[m.chat]
            if (Object.keys(u.mutoGrupos).length === 0) u.muto = false
            await conn.reply(
                m.chat,
                `🚫 ${tag} foi *BANIDO(A)* do grupo por ignorar o mute.`,
                m,
                { mentions: [m.sender] }
            ).catch(() => {})
        }
    } catch (e) {
        console.error('[mute][before]', e)
    }
}

handler.help = ['mutar', 'desmutar']
handler.tags = ['admin']
handler.command = ['mute', 'unmute', 'mutar', 'desmutar']
handler.group = true
handler.admin = true
handler.botAdmin = true

export default handler
