/**
 * ╔═╗ ╔═╗ ╔╦╗ ╦ ╔═╗ ╔═╗      ╔╗  ╔═╗ ╔╦╗
 * ║ ╦ ║ ║  ║  ║ ║   ╠═╣      ╠╩╗ ║ ║  ║ 
 * ╚═╝ ╚═╝  ╩  ╩ ╚═╝ ╩ ╩      ╚═╝ ╚═╝  ╩ ╩
 * @author Leandro Rocha / Dev Soberano
 * @project Gotica Bot — Canais × Figurinha com áudio
 *
 *  !listacanal            lista numerada dos canais onde o bot é admin
 *  !figsom< N >           responde uma figurinha com som → envia pro canal N
 *  !setcanalfig <link>    adiciona um canal ao registro manualmente
 */

import fs from 'fs'
import path from 'path'
import axios from 'axios'
import { downloadContentFromMessage } from '@whiskeysockets/baileys'
import { sticker, addExif } from '../lib/sticker.js'
import {
    toSoundStickerAudio,
    toAnimatedWebP,
    needsAnimation,
    extrairAudioDoVideo
} from './figsom.js'

const DATA_FILE = path.join(process.cwd(), 'src', 'dados', 'canais.json')
const MAX_AUDIO_SECONDS = 10
const MAX_VIDEO_SECONDS = 10

// Cache de figurinhas com som já recebidas (id da mensagem -> áudio cru)
// O WhatsApp não repassa o áudio na mensagem de resposta (campo 134 some do
// quotedMessage), então guardamos o original visto para recuperar o som.
// Fica no globalThis (hot-reload) E é persistido em disco (sobrevive a restart).
const somCache = globalThis.__somCache = globalThis.__somCache || new Map()
const MAX_SOM_CACHE = 500
const SOM_CACHE_FILE = path.join(process.cwd(), 'src', 'dados', 'som-cache.json')
const SOM_CACHE_TTL = 30 * 24 * 60 * 60 * 1000 // 30 dias

function carregarSomCache() {
    if (somCache.size || !fs.existsSync(SOM_CACHE_FILE)) return
    try {
        const arr = JSON.parse(fs.readFileSync(SOM_CACHE_FILE, 'utf-8'))
        const agora = Date.now()
        for (const e of Array.isArray(arr) ? arr : []) {
            if (e?.id && e?.audio && (!e.t || agora - e.t < SOM_CACHE_TTL)) somCache.set(e.id, e)
        }
        if (somCache.size) console.log(`[figsom-canal] som-cache carregado: ${somCache.size} entradas`)
    } catch (err) {
        console.error('[figsom-canal] som-cache load:', err.message)
    }
}

function salvarSomCache() {
    try {
        const arr = [...somCache].map(([id, v]) => ({ id, audio: v.audio, t: v.t || Date.now() }))
        fs.writeFileSync(SOM_CACHE_FILE, JSON.stringify(arr), 'utf-8')
    } catch (err) {
        console.error('[figsom-canal] som-cache save:', err.message)
    }
}

carregarSomCache()

// Fluxo em 2 passos: !figsomN pediu -> usuário manda a figurinha direto
const pendentes = globalThis.__somPendentes = globalThis.__somPendentes || new Map() // sender -> { num, until }
const PENDENTE_MS = 5 * 60 * 1000

// Sementes: canais que o bot já recebeu mensagem (vistos nos logs)
const SEEDS = [
    '120363200367779016@newsletter',
    '120363381438639109@newsletter',
    '120363385575732237@newsletter',
    '120363410475733004@newsletter',
    '120363412087740925@newsletter',
    '120363412547537541@newsletter',
    '120363416840323210@newsletter',
    '120363421675831119@newsletter',
    '120363423102383946@newsletter',
    '120363426241392511@newsletter',
    '120363427720825084@newsletter',
    '120363430111471964@newsletter',
    '120363430360988092@newsletter'
]

// ---------- registro em disco ----------

function readData() {
    try {
        if (!fs.existsSync(DATA_FILE)) return { canais: [], lista: [] }
        const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'))
        return {
            canais: Array.isArray(d.canais) ? d.canais : [],
            lista: Array.isArray(d.lista) ? d.lista : [],
            listaEm: d.listaEm || null
        }
    } catch {
        return { canais: [], lista: [] }
    }
}

function writeData(d) {
    try {
        const dir = path.dirname(DATA_FILE)
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(DATA_FILE, JSON.stringify(d, null, 2), 'utf-8')
        return true
    } catch (e) {
        console.error('[canais] write:', e.message)
        return false
    }
}

let conhecidos = null
function conhecidosSet() {
    if (!conhecidos) conhecidos = new Set((readData().canais || []).map(c => c.jid))
    return conhecidos
}

function addCanal(jid, fonte, nome) {
    if (!jid || !String(jid).endsWith('@newsletter')) return false
    const set = conhecidosSet()
    if (set.has(jid)) return false
    set.add(jid)
    try {
        const d = readData() // lê fresco para não perder outras escritas
        d.canais = d.canais || []
        d.canais.push({ jid: String(jid), nome: nome || '', fonte: fonte || 'tracker', vistoEm: new Date().toISOString() })
        return writeData(d)
    } catch (e) {
        console.error('[canais] add:', e.message)
        return false
    }
}

// ---------- tracker: canais que o bot recebe ----------

function asegurarTracker(conn) {
    try {
        if (!conn || !conn.ev || conn._canalTracker) return
        conn._canalTracker = true
        conn.ev.on('messages.upsert', ({ messages, type }) => {
            if (type !== 'notify' || !Array.isArray(messages)) return
            for (const msg of messages) {
                try {
                    // guarda figurinha com som recebida (para recuperar o áudio
                    // depois, quando o usuário responder com !figsomN)
                    const st = msg?.message?.stickerMessage
                    if (st?.audioMessage && msg?.key?.id) {
                        somCache.set(msg.key.id, { audio: { ...st.audioMessage }, t: Date.now() })
                        while (somCache.size > MAX_SOM_CACHE) somCache.delete(somCache.keys().next().value)
                        salvarSomCache()
                    }
                    const jid = msg?.key?.remoteJid
                    if (jid && String(jid).endsWith('@newsletter')) addCanal(jid, 'tracker')
                    const c =
                        msg?.message?.extendedTextMessage?.contextInfo ||
                        msg?.message?.imageMessage?.contextInfo ||
                        msg?.message?.videoMessage?.contextInfo ||
                        msg?.message?.stickerMessage?.contextInfo ||
                        msg?.message?.audioMessage?.contextInfo
                    const fwd = c?.forwardedNewsletterMessageInfo?.newsletterJid
                    if (fwd && String(fwd).endsWith('@newsletter')) addCanal(fwd, 'forward')
                } catch {}
            }
        })
    } catch (e) {
        console.error('[canais] tracker:', e.message)
    }
}

// ---------- metadados ----------

async function fetchMeta(conn, jid) {
    try {
        let r = await conn.newsletterMetadata('jid', jid)
        if (r) return r
    } catch {}
    try {
        return await conn.newsletterMetadata('jid', String(jid).split('@')[0])
    } catch {
        return null
    }
}

async function resolverCanal(conn, input) {
    const raw = String(input || '').trim()
    if (!raw) return null
    if (raw.endsWith('@newsletter')) {
        return { jid: raw, meta: await fetchMeta(conn, raw) }
    }
    const match = raw.match(/channel\/([A-Za-z0-9_-]+)/i)
    const code = match ? match[1] : raw
    try {
        const meta = await conn.newsletterMetadata('invite', code)
        if (meta?.id) return { jid: meta.id, meta }
    } catch {}
    return null
}

function papelDe(meta) {
    return String(meta?.viewer_metadata?.role || '').toUpperCase()
}

function nomeTxt(n) {
    if (!n) return ''
    if (typeof n === 'string') return n
    return n.text || n.value || n.title || ''
}

function nomeDe(meta) {
    return nomeTxt(meta?.name ?? meta?.thread_metadata?.name)
}

// Conteúdo cru do quoted (objetos originais, sem JSON copy) — preserva os
// bytes do mediaKey para poder baixar o áudio embutido da figurinha.
function quotedRaw(m) {
    try {
        const msg = m?.message || {}
        for (const k of Object.keys(msg)) {
            const ci = msg[k]?.contextInfo?.quotedMessage
            if (ci) return ci
        }
    } catch {}
    return null
}

function inscritosDe(meta) {
    return meta?.subscribers ?? meta?.thread_metadata?.subscribers_count ?? null
}

async function mapLimit(items, limit, fn) {
    const out = new Array(items.length)
    let i = 0
    const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
        while (i < items.length) {
            const idx = i++
            out[idx] = await fn(items[idx], idx)
        }
    })
    await Promise.all(workers)
    return out
}

// ---------- mídia ----------

function mediaInfo(msg) {
    const m = msg?.msg || msg || {}
    const mime = String(m.mimetype || msg?.mediaType || '').toLowerCase()
    const tipo = String(msg?.mediaType || msg?.mtype || '').toLowerCase()
    return {
        mime,
        isImage: /webp|image|video|gif|sticker/.test(mime) || /image|video|sticker/.test(tipo),
        isAudio: (/audio|ptt|voice|ogg|mpeg|webm|wav/.test(mime) || /audio/.test(tipo)) && !/video/.test(mime)
    }
}

async function downloadUrl(url) {
    const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000 })
    return Buffer.from(res.data)
}

async function baixarAudio(msg) {
    const stream = await downloadContentFromMessage(msg, 'audio')
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    return Buffer.concat(chunks)
}

// Take automático antes de enviar ao canal (igual ao !take): packname =
// nome do dono que usou o comando, author = nome do bot. O addExif substitui
// o EXIF existente (webpmux não duplica), então vale pra qualquer figurinha.
async function takeAutomatico(buf, pushName) {
    try {
        return await addExif(buf, pushName || 'Explorador', 'Gotica Bot💋')
    } catch (e) {
        console.error('[figsom-canal] take:', e.message)
        return buf // sem rename é melhor do que não enviar
    }
}

// ---------- comandos ----------

async function cmdListar(m, conn, usedPrefix) {
    await m.react('⏳')
    asegurarTracker(conn)

    const data = readData()
    const candidatos = [...new Set([...SEEDS, ...(data.canais || []).map(c => c.jid)])]
    let primeirasKeys = null

    const resultados = await mapLimit(candidatos, 4, async jid => {
        try {
            const meta = await fetchMeta(conn, jid)
            if (!meta?.id) return { jid, status: 'sem-meta' }
            if (!primeirasKeys) primeirasKeys = Object.keys(meta).join(',')
            return {
                jid: meta.id,
                nome: nomeDe(meta) || 'Sem nome',
                inscritos: inscritosDe(meta),
                papel: papelDe(meta)
            }
        } catch (e) {
            return { jid, status: 'erro', erro: e.message }
        }
    })

    const falhas = resultados.filter(r => r.status)
    const visiveis = resultados.filter(r => !r.status)
    // ADMIN/OWNER confirmados + sem dado de papel (exibidos com ⚠️)
    const admins = visiveis.filter(r => r.papel !== 'SUBSCRIBER' && r.papel !== 'GUEST')
    const ignorados = visiveis.length - admins.length

    console.log(`[listacanal] ${admins.length}/${candidatos.length} admin | falhas=${falhas.length} | metaKeys: ${primeirasKeys || 'n/d'}`)

    const d = readData()
    d.lista = admins.map(({ jid, nome, inscritos, papel }) => ({ jid, nome, inscritos, papel }))
    d.listaEm = new Date().toISOString()
    writeData(d)

    await m.react(admins.length ? '✅' : '❌')

    if (!admins.length) {
        return m.reply(
            `📺 *CANAIS*\n\n❌ Nenhum canal encontrado onde o bot é admin.\n\n` +
            `💡 Adicione um canal: ${usedPrefix}setcanalfig <link>\n` +
            `_Registrados: ${candidatos.length}_`
        )
    }

    let txt = `📺 *CANAIS — BOT É ADMIN* (${admins.length})\n\n`
    admins.forEach((c, i) => {
        const icone = c.papel === 'ADMIN' ? '✅' : c.papel === 'OWNER' ? '👑' : '⚠️'
        const grupo = c.inscritos != null ? ` — 👥 ${c.inscritos}` : ''
        txt += `${i + 1}. *${c.nome}*${grupo} ${icone}\n   \`${c.jid}\`\n`
    })
    txt += `\n💡 Responda uma *figurinha com som* com *${usedPrefix}figsom1* para enviar ao canal 1`
    if (ignorados) txt += `\n_(${ignorados} canal(is) ignorado(s): não é admin)_`
    if (falhas.length) txt += `\n_(${falhas.length} inacessível(is))_`
    return m.reply(txt)
}

async function cmdAdd(m, conn, args, usedPrefix) {
    if (!args[0]) {
        const d = readData()
        const total = new Set([...SEEDS, ...(d.canais || []).map(c => c.jid)]).size
        return m.reply(
            `📺 *REGISTRO DE CANAIS*\n\n` +
            `📊 Conhecidos: ${total}\n📊 Na última lista: ${(d.lista || []).length}\n\n` +
            `💡 *Uso:* ${usedPrefix}setcanalfig <link do canal>\n` +
            `Depois: ${usedPrefix}listacanal`
        )
    }

    await m.react('⏳')
    const res = await resolverCanal(conn, args.join(' '))
    if (!res) {
        await m.react('❌')
        return m.reply('❌ *Link/JID de canal inválido ou não encontrado.*')
    }

    const nome = nomeDe(res.meta)
    const papel = papelDe(res.meta)
    const novo = addCanal(res.jid, 'manual', nome)

    await m.react('✅')
    return m.reply(
        `✅ *Canal ${novo ? 'adicionado' : 'já estava no registro'}!*\n\n` +
        `📛 Nome: ${nome || '—'}\n🆔 \`${res.jid}\`\n` +
        (res.meta ? `👥 Inscritos: ${inscritosDe(res.meta) ?? '—'}\n` : '') +
        (papel ? `👮 Papel do bot: ${papel}\n` : '') +
        `\n💡 ${usedPrefix}listacanal para ver a lista numerada`
    )
}

async function cmdEnviar(m, conn, args, usedPrefix, command, num) {
    await m.react('⏳')
    asegurarTracker(conn)

    try {
        const data = readData()
        const lista = data.lista || []
        const alvo = lista[num - 1]

        if (!alvo) {
            await m.react('❌')
            if (!lista.length) {
                return m.reply(`⚠️ *Sem lista de canais!*\n\nRode primeiro: ${usedPrefix}listacanal`)
            }
            return m.reply(`❌ *Canal ${num} não existe.* A lista tem ${lista.length} canal(is). ${usedPrefix}listacanal para atualizar.`)
        }

        // Revalida o papel antes de enviar (best-effort)
        try {
            const meta = await fetchMeta(conn, alvo.jid)
            if (meta) {
                const papel = papelDe(meta)
                if (papel === 'SUBSCRIBER' || papel === 'GUEST') {
                    await m.react('❌')
                    return m.reply(`❌ *O bot não é mais admin de "${nomeTxt(alvo.nome) || alvo.jid}"* (papel: ${papel}).\nRode ${usedPrefix}listacanal.`)
                }
            }
        } catch {}

        const q = m.quoted
        const qInfo = q ? mediaInfo(q) : { mime: '', isImage: false, isAudio: false }
        const mInfo = mediaInfo(m)

        let stickerBuf = null
        let audioBuf = null
        let embRaw = null // audioMessage original recebido (mídia do próprio WA)
        let isAnim = false

        // 1) figurinha respondida — o WhatsApp NÃO copia o áudio na resposta
        // (campo 134 some do quotedMessage): tenta o próprio quoted → cache do
        // original (mesmo stanzaId) → senão pede o envio direto (2º passo)
        if (q && (/webp/.test(qInfo.mime) || q.mtype === 'stickerMessage')) {
            stickerBuf = await q.download()
            isAnim = !!q.isAnimated
            const rq = quotedRaw(m)
            const embDireto =
                rq?.stickerMessage?.audioMessage ||
                q.mediaMessage?.stickerMessage?.audioMessage ||
                null
            const cacheHit = !embDireto && q.id ? somCache.get(q.id) : null
            const emb = embDireto || (cacheHit ? cacheHit.audio : null)
            console.log(
                `[figsom-canal][dbg] quoted sticker | mtype=${q.mtype} | audioRaw=${!!embDireto}` +
                ` | cache=${!!cacheHit} | isAnim=${isAnim}`
            )
            // reutiliza a mídia original do WhatsApp (sem re-upload — o
            // re-upload nosso não reproduzia no destinatário)
            if (emb) embRaw = emb
            if (!embRaw) {
                // sem fonte de áudio: não envia agora — espera a figurinha direto
                pendentes.set(m.sender, { num, until: Date.now() + PENDENTE_MS })
                await m.react('⏳').catch(() => {})
                return m.reply(
                    `🎧 *FIGURINHA COM SOM → CANAL ${num}*\n\n` +
                    `Essa figurinha chegou *sem áudio* na resposta — o WhatsApp não repassa o som quando você responde.\n\n` +
                    `👉 *Manda a figurinha com som direto pra mim* (sem responder nada) em até 5 min que eu envio pro canal ${num}.\n\n` +
                    `📺 Canal: *${nomeTxt(alvo.nome) || alvo.jid}*`
                )
            }
        } else {
            // 2) fluxo igual ao !figsom (vídeo na legenda, áudio respondido + imagem, URLs)
            let imageBuffer = null
            let imageMime = ''
            let audioMime = 'audio/ogg'

            if (qInfo.isImage) {
                imageBuffer = await q.download()
                imageMime = qInfo.mime
            } else if (qInfo.isAudio) {
                audioBuf = await q.download()
                audioMime = qInfo.mime
            }

            if (!imageBuffer && mInfo.isImage) {
                imageBuffer = await m.download()
                imageMime = mInfo.mime
            }
            if (!audioBuf && mInfo.isAudio) {
                audioBuf = await m.download()
                audioMime = mInfo.mime
            }

            const urls = args.filter(a => /^https?:\/\//i.test(a))
            if (urls.length >= 2) {
                if (!imageBuffer) {
                    imageBuffer = await downloadUrl(urls[0])
                    imageMime = /\.(mp4|m4v)($|\?)/i.test(urls[0]) ? 'video/mp4' : /\.(webm)($|\?)/i.test(urls[0]) ? 'video/webm' : ''
                }
                if (!audioBuf) {
                    audioBuf = await downloadUrl(urls[1])
                    audioMime = /\.mp3($|\?)/i.test(urls[1]) ? 'audio/mpeg' : 'audio/ogg'
                }
            } else if (urls.length === 1) {
                const fetched = await downloadUrl(urls[0])
                if (!imageBuffer) {
                    imageBuffer = fetched
                    imageMime = /\.(mp4|m4v)($|\?)/i.test(urls[0]) ? 'video/mp4' : /\.(webm)($|\?)/i.test(urls[0]) ? 'video/webm' : ''
                } else if (!audioBuf) {
                    audioBuf = fetched
                    audioMime = /\.mp3($|\?)/i.test(urls[0]) ? 'audio/mpeg' : 'audio/ogg'
                }
            }

            if (imageBuffer && !audioBuf) {
                audioBuf = await extrairAudioDoVideo(imageBuffer, imageMime)
                if (audioBuf) audioMime = 'audio/ogg'
            }

            if (!imageBuffer || !audioBuf) {
                await m.react('❌')
                return m.reply(
                    `🎵 *FIGURINHA COM SOM → CANAL ${num}*\n\n` +
                    `> Responda uma *figurinha com som* com *${usedPrefix + command}*\n` +
                    `> Ou envie um *vídeo com som* com a legenda *${usedPrefix + command}*\n` +
                    `> Ou responda a um *áudio/PTT* com uma *imagem/vídeo/GIF*\n\n` +
                    `📺 Canal: *${nomeTxt(alvo.nome) || alvo.jid}*\n` +
                    `Vídeo/GIF: até ${MAX_VIDEO_SECONDS}s. Áudio: até ${MAX_AUDIO_SECONDS}s.`
                )
            }

            const packname = m.pushName || 'Soberano'
            const author = 'Gótica Bot 💋'
            isAnim = needsAnimation(imageBuffer)
            stickerBuf = isAnim
                ? await toAnimatedWebP(imageBuffer, packname, author)
                : await sticker(imageBuffer, false, packname, author)
            // normaliza o áudio para opus/ogg (mesmo caminho do !figsom)
            audioBuf = await toSoundStickerAudio(audioBuf, audioMime)
        }

        if (!stickerBuf) {
            await m.react('❌')
            return m.reply(`❌ Não consegui baixar a figurinha. Responda uma figurinha com som com *${usedPrefix + command}*.`)
        }

        // Rename estilo !take: chega no canal já com os créditos do dono
        stickerBuf = await takeAutomatico(stickerBuf, m.pushName)

        const isNews = String(alvo.jid).endsWith('@newsletter')
        const content = { sticker: stickerBuf, isAnimated: isAnim }
        let temSom = !!(embRaw || audioBuf)

        if (isNews) {
            // Canal: o WhatsApp só reproduz áudio enviado como mídia própria
            // do post (estilo newsletter). A referência da mídia original de
            // outro chat toca só pra quem já tem ela salva no aparelho —
            // os demais recebem "não foi possível reproduzir".
            if (embRaw && !audioBuf) {
                try {
                    const raw = await baixarAudio(embRaw)
                    if (raw?.length) audioBuf = await toSoundStickerAudio(raw, embRaw.mimetype || 'audio/ogg')
                } catch (eDl) {
                    console.error('[figsom-canal] download do audio original:', eDl.message)
                }
            }
            if (audioBuf) content.stickerAudio = audioBuf
            temSom = !!audioBuf
        } else if (embRaw) {
            content.stickerAudioRaw = embRaw
        } else if (audioBuf) {
            content.stickerAudio = audioBuf
        }

        try {
            await conn.sendMessage(alvo.jid, content)
        } catch (eSend) {
            console.error('[figsom-canal] envio falhou, tenta alternativa:', eSend.message)
            if (!embRaw) throw eSend
            if (isNews && !content.stickerAudioRaw) {
                // mídia própria falhou → último recurso: referência original
                content.stickerAudioRaw = embRaw
                temSom = true
                await conn.sendMessage(alvo.jid, content)
            } else if (!isNews && content.stickerAudioRaw) {
                delete content.stickerAudioRaw
                const raw = await baixarAudio(embRaw)
                const som = raw?.length ? await toSoundStickerAudio(raw, embRaw.mimetype || 'audio/ogg') : null
                if (!som?.length) throw eSend
                content.stickerAudio = som
                await conn.sendMessage(alvo.jid, content)
            } else throw eSend
        }

        await m.react('✅')
        if (m.chat !== alvo.jid) {
            m.reply(
                `✅ *Figurinha${temSom ? ' com som' : ''} enviada ao canal ${num}!*\n\n` +
                `📛 ${nomeTxt(alvo.nome) || 'Sem nome'}\n🆔 \`${alvo.jid}\`` +
                (temSom ? '' : '\n⚠️ _Figurinha sem áudio (a original não tinha som)_')
            )
        }
    } catch (e) {
        console.error('[figsom-canal]', e)
        await m.react('❌')
        m.reply(`*❌ ERRO:* não consegui enviar ao canal ${num}.\n_${e.message}_`)
    }
}

// ---------- handler ----------

let handler = async (m, { conn, args, usedPrefix, command }) => {
    const cmd = String(command || '').toLowerCase()

    try {
        if (cmd === 'listacanal' || cmd === 'listcanal') {
            return await cmdListar(m, conn, usedPrefix)
        }

        if (cmd === 'setcanalfig' || cmd === 'addcanal') {
            return await cmdAdd(m, conn, args, usedPrefix)
        }

        const match = cmd.match(/^(?:figsom|fsom)(\d+)$/)
        if (match) {
            const num = parseInt(match[1], 10)
            if (!num || num < 1) {
                return m.reply(`❌ Número de canal inválido. Use ${usedPrefix}listacanal.`)
            }
            return await cmdEnviar(m, conn, args, usedPrefix, command, num)
        }
    } catch (e) {
        console.error('[figsom-canal]', e)
        await m.react('❌').catch(() => {})
        m.reply(`*❌ ERRO:* ${e.message}`)
    }
}

// tracker cedo (caso o global.conn já exista no load do plugin)
if (global.conn) asegurarTracker(global.conn)

// Observa figurinhas recebidas DIRETO (sem ser em resposta) e consome o
// fluxo em 2 passos: !figsomN pediu -> figurinha direto chega -> envia
handler.before = async function (m, ctx) {
    try {
        if (m?.mtype !== 'stickerMessage' || !m.msg) return
        const allKeys = m.message ? Object.keys(m.message).join(',') : '-'
        console.log(
            `[figsom-canal][stk-direto] audio=${!!m.msg.audioMessage} mim=${m.msg.mimetype}` +
            ` | msgKeys=${allKeys} | stkKeys=${Object.keys(m.msg).join(',')}`
        )

        // cacheia o áudio de TODA figurinha com som recebida — o before() roda
        // em toda mensagem (não depende do tracker upsert) e agora persiste
        // em disco (sobrevive a restart)
        if (m.msg.audioMessage && m.id) {
            somCache.set(m.id, { audio: { ...m.msg.audioMessage }, t: Date.now() })
            while (somCache.size > MAX_SOM_CACHE) somCache.delete(somCache.keys().next().value)
            salvarSomCache()
        }

        const p = pendentes.get(m.sender)
        if (!p) return
        if (Date.now() >= p.until) {
            pendentes.delete(m.sender)
            return
        }
        pendentes.delete(m.sender)

        const conn = ctx?.conn || m.conn
        const data = readData()
        const alvo = (data.lista || [])[p.num - 1]
        if (!alvo) {
            return m.reply(`❌ Canal ${p.num} não existe na lista. Rode !listacanal.`).catch(() => {})
        }
        const stickerBuf = await m.download()
        if (!stickerBuf) return

        // mídia própria do post (canal) ou referência original (fora de canal)
        const emb = m.msg.audioMessage
        const isNews = String(alvo.jid).endsWith('@newsletter')
        // Take automático (igual ao !take) — mesmo no 2º passo
        const stkBuf = await takeAutomatico(stickerBuf, m.pushName)
        const content = { sticker: stkBuf, isAnimated: !!m.msg.isAnimated }
        let temSom = false
        if (isNews && emb) {
            // canal: precisa de mídia própria do post — baixa e re-encoda
            try {
                const raw = await baixarAudio(emb)
                if (raw?.length) content.stickerAudio = await toSoundStickerAudio(raw, emb.mimetype || 'audio/ogg')
            } catch (eDl) {
                console.error('[figsom-canal] download do audio (2o passo):', eDl.message)
            }
            temSom = !!content.stickerAudio
        } else if (emb) {
            content.stickerAudioRaw = emb
            temSom = true
        }
        try {
            await conn.sendMessage(alvo.jid, content)
        } catch (eSend) {
            if (!emb) throw eSend
            console.error('[figsom-canal] envio (2o passo) falhou, alternativa:', eSend.message)
            if (isNews && !content.stickerAudioRaw) {
                content.stickerAudioRaw = emb
                temSom = true
                await conn.sendMessage(alvo.jid, content)
            } else if (!isNews && content.stickerAudioRaw) {
                delete content.stickerAudioRaw
                const raw = await baixarAudio(emb)
                const som = raw?.length ? await toSoundStickerAudio(raw, emb.mimetype || 'audio/ogg') : null
                if (!som?.length) throw eSend
                content.stickerAudio = som
                temSom = true
                await conn.sendMessage(alvo.jid, content)
            } else throw eSend
        }

        await m.react('✅').catch(() => {})
        m.reply(
            `✅ *Figurinha${temSom ? ' com som' : ''} enviada ao canal ${p.num}!*\n\n` +
            `📛 ${nomeTxt(alvo.nome) || 'Sem nome'}\n🆔 \`${alvo.jid}\`` +
            (temSom ? '' : '\n⚠️ _Essa não tinha áudio_')
        ).catch(() => {})
        console.log(`[figsom-canal] enviado via 2o passo → canal ${p.num} (audio=${temSom})`)
    } catch (e) {
        console.error('[figsom-canal][before]', e)
    }
}

handler.help = ['listacanal', 'figsom1', 'setcanalfig']
handler.tags = ['sticker']
handler.command = /^(listacanal|listcanal|setcanalfig|addcanal|(?:figsom|fsom)\d+)$/i
handler.rowner = true

export default handler
