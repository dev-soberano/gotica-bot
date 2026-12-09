/**
 * ╔═╗ ╔═╗ ╔╦╗ ╦ ╔═╗ ╔═╗      ╔╗  ╔═╗ ╔╦╗
 * ║ ╦ ║ ║  ║  ║ ║   ╠═╣      ╠╩╗ ║ ║  ║ 
 * ╚═╝ ╚═╝  ╩  ╩ ╚═╝ ╩ ╩      ╚═╝ ╚═╝  ╩
 * @author ༄ Đev Šoberano ×͜×
 * @project Gotica Bot — Responde "ola" na palavra gatilho "prefixo"
 *
 * Réplica do recurso do L Bot (msgprefix): quando alguém digita a
 * palavra "prefixo", o bot responde mostrando o prefixo atual.
 *
 * Anti-loop (por isso o gatilho é a PALAVRA "prefixo" e não o símbolo
 * do prefixo):
 *  - comparação EXATA no texto inteiro → a resposta do bot
 *    ("Ola, meu prefix é !") nunca é igual ao gatilho
 *  - ignora mensagens do próprio bot (fromMe)
 *  - status/broadcast já são filtrados antes, no handler
 */

export async function before(m, { conn }) {
    try {
        if (!m || m.fromMe) return
        const texto = String(m.text || '').trim().toLowerCase()
        if (texto !== 'prefixo') return
        const prefixo = global.prefix || '!'
        await conn.sendMessage(m.chat, { text: `*Ola, meu prefix é ${prefixo}*` })
    } catch (e) {
        console.error('[PREFIXO] erro:', e.message)
    }
}
