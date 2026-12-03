/**
 * ╔═╗ ╔═╗ ╔╦╗ ╦ ╔═╗ ╔═╗      ╔╗  ╔═╗ ╔╦╗
 * ║ ╦ ║ ║  ║  ║ ║   ╠═╣      ╠╩╗ ║ ║  ║ 
 * ╚═╝ ╚═╝  ╩  ╩ ╚═╝ ╩ ╩      ╚═╝ ╚═╝  ╩ 
 * @author Leandro Rocha
 * @link https://github.com/leandromemes
 * @project Gotica Bot
 */

// Desmuta TODOS os usuários do grupo atual de uma vez (só donos).
// Escopo: apenas o grupo onde o comando foi dado (mute é por grupo).
// (o !limparmuto antigo continua sendo a limpeza GLOBAL de todo o banco)

let handler = async (m, { conn }) => {
    const users = global.db.data?.users || {}
    let contagem = 0

    Object.keys(users).forEach(jid => {
        const u = users[jid]
        if (u?.mutoGrupos && u.mutoGrupos[m.chat]) {
            delete u.mutoGrupos[m.chat]
            if (Object.keys(u.mutoGrupos).length === 0) u.muto = false
            contagem++
        }
    })

    await global.db.write()
    await m.react('🔊').catch(() => {})
    m.reply(`*✨ LIMPEZA DO GRUPO ✨*\n\n🤫 Foram desmutados *${contagem}* usuário(s) *neste grupo*.\n\nA voz de todos foi devolvida! 💋`)
}

handler.help = ['limparmute']
handler.tags = ['owner']
handler.command = ['limparmute', 'limparmutegrupo', 'desmutargrupo', 'unmutegrupo']
handler.owner = true // só donos
handler.group = true

export default handler
