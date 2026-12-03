/**
 * ╔═╗ ╔═╗ ╔╦╗ ╦ ╔═╗ ╔═╗      ╔╗  ╔═╗ ╔╦╗
 * ║ ╦ ║ ║  ║  ║ ║   ╠═╣      ╠╩╗ ║ ║  ║ 
 * ╚═╝ ╚═╝  ╩  ╩ ╚═╝ ╩ ╩      ╚═╝ ╚═╝  ╩ 
 * @author Leandro Rocha
 * @link https://github.com/leandromemes
 * @project Gotica Bot
 */

import { addExif } from '../lib/sticker.js';

// Áudio original da figurinha respondida: o WhatsApp não copia o som na
// resposta (campo 134), então tenta o quoted cru e depois o cache global
// preenchido pelo figsom-canal quando a figurinha passa pelo bot.
function audioOriginal(m) {
  try {
    const msg = m?.message || {}
    for (const k of Object.keys(msg)) {
      const st = msg[k]?.contextInfo?.quotedMessage?.stickerMessage
      if (st?.audioMessage) return st.audioMessage
    }
  } catch {}
  try {
    const id = m?.quoted?.id
    const hit = id && globalThis.__somCache?.get(id)
    if (hit?.audio) return hit.audio
  } catch {}
  return null
}

let handler = async (m, { conn, usedPrefix, command }) => {
  const nomeUser = m.pushName || 'Explorador'

  // sem cooldown: pode renomear quantas figurinhas quiser, direto

  if (!m.quoted) return m.reply(`*Responda a uma figurinha para colocar seus créditos nela!* \n\n> Exemplo: Responda a um sticker com *${usedPrefix + command}*`);

  await m.react('⏳')

  try {
    const stikerBuffer = await m.quoted.download();
    if (!stikerBuffer) return m.reply(`*❌ Erro:* Não foi possível baixar a figurinha.`);

    // CONFIGURAÇÃO AUTOMÁTICA SOLICITADA PELO SOBERANO
    let packname = nomeUser; // Nome de quem enviou o comando
    let author = 'Gotica Bot💋'; // Nome fixo do bot

    const exif = await addExif(stikerBuffer, packname, author);

    // Mantém o som: anexa o audioMessage original do WhatsApp (mesma mídia,
    // sem re-upload). Se o quoted não tiver, recupera pelo cache (figsom-canal).
    const content = { sticker: exif }
    const emb = audioOriginal(m)
    if (emb) content.stickerAudioRaw = emb
    console.log(
      `[take] audio=${!!emb} src=${emb ? 'encontrado' : 'NAO-ENCONTRADO'}` +
      ` | quotedId=${m.quoted?.id || '-'} | cacheSize=${globalThis.__somCache?.size ?? 0}`
    )

    await conn.sendMessage(m.chat, content, { quoted: m });
    await m.react('✅')

  } catch (e) {
    console.error(e)
    m.reply('*❌ ERRO:* Não consegui processar esta figurinha.')
  }
};

handler.help = ['take'];
handler.tags = ['sticker'];
handler.command = ['take', 'wm'];
handler.group = true;

export default handler;