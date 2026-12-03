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

let cooldowns = {}
const TARGET_JID_DONO = '240041947357401@lid'
const DONO_PHONE = '556391330669'

let handler = async (m, { conn, usedPrefix, command }) => {
  const nomeUser = m.pushName || 'Explorador'
  const eDono = (m.sender.includes(DONO_PHONE) || m.sender === TARGET_JID_DONO)

  // REGRA SOBERANA: Leandro sem tempo de espera
  if (!eDono) {
    const tempoEspera = 60 * 1000
    if (cooldowns[m.sender] && Date.now() - cooldowns[m.sender] < tempoEspera) {
      let restante = Math.ceil((cooldowns[m.sender] + tempoEspera - Date.now()) / 1000)
      return m.reply(`*⚠️ AGUARDE:* Olá ${nomeUser}, aguarde ${restante}s para usar o take novamente.`)
    }
    cooldowns[m.sender] = Date.now()
  }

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