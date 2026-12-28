const express = require("express");
const { Server } = require("socket.io");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const readline = require("readline");
const crypto = require("crypto");
const { execSync, execFile } = require("child_process");
const { promisify } = require("util");
const pino = require("pino");
const qrcodeTerminal = require("qrcode-terminal");

const execFileAsync = promisify(execFile);

const VALID_MATCH_MODES = new Set(["exact", "prefix", "prefix_space"]);
const PLUGINS_DIR = path.join(__dirname, "plugins");
const ENV_PATH = path.join(__dirname, ".env");

let botStatus = {
  state: "connecting",
  message: "Lagi nyiapin bot tedidevv1 nih...",
};

class MessageMedia {
  constructor(mimetype, data, filename = "file") {
    this.mimetype = mimetype;
    this.data = data;
    this.filename = filename;
  }

  get buffer() {
    return Buffer.from(this.data || "", "base64");
  }
}

function createMessageMedia(mimetype, data, filename) {
  return new MessageMedia(mimetype, data, filename);
}

function loadEnv(envPath = ENV_PATH) {
  if (!fs.existsSync(envPath)) return;

  try {
    const content = fs.readFileSync(envPath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;

      const eqIndex = line.indexOf("=");
      if (eqIndex === -1) continue;

      const key = line.slice(0, eqIndex).trim();
      if (!key || Object.prototype.hasOwnProperty.call(process.env, key)) continue;

      let value = line.slice(eqIndex + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      process.env[key] = value;
    }
  } catch (error) {
    console.error("Gagal membaca file .env:", error.message);
  }
}

function normalizePhone(input) {
  if (!input) return "";
  const raw = String(input).trim();
  const withoutDomain = raw.includes("@") ? raw.split("@")[0] : raw;
  const withoutDevice = withoutDomain.includes(":")
    ? withoutDomain.split(":")[0]
    : withoutDomain;
  return withoutDevice.replace(/[^0-9]/g, "");
}

function buildConfig(env = process.env) {
  const rawLogin = (env.LOGIN_METHOD || "pairing").trim().toLowerCase();
  const loginMethod = rawLogin === "qr" ? "qr" : "pairing";
  const ownerNumbers = String(env.OWNER_NUMBER || "")
    .split(",")
    .map((n) => normalizePhone(n))
    .filter(Boolean);

  return {
    port: Number(env.SERVER_PORT || env.PORT) || 3000,
    loginMethod,
    phoneNumber: normalizePhone(env.PHONE_NUMBER || ""),
    authDir: path.resolve(env.AUTH_DIR || "auth_info"),
    ownerNumbers: [...new Set(ownerNumbers)],
    ownerNumber: ownerNumbers[0] || "",
    whitelistFile: path.resolve(env.WHITELIST_FILE || "whitelist.json"),
    stickerName: env.STICKER_NAME || "tedi dev",
    stickerAuthor: env.STICKER_AUTHOR || "tedi dev",
    stickerNameBrat: env.STICKER_NAME_BRAT || "tedi dev",
    bratApiUrl: env.BRAT_API_URL || "https://aqul-brat.hf.space/api/brat",
    jokeApiUrl: env.JOKE_API_URL || "https://candaan-api.vercel.app/api/text/random",
    weatherApiUrl: env.WEATHER_API_URL || "https://wttr.in",
    aiApiUrl: env.AI_API_URL || "https://text.pollinations.ai",
    aiSystemPrompt:
      env.AI_SYSTEM_PROMPT ||
      "Kamu adalah asisten WhatsApp ramah bernama tedidev1-bot. Gunakan bahasa Indonesia yang santai dan akrab.",
  };
}

function loadPlugins(pluginsDir = PLUGINS_DIR) {
  if (!fs.existsSync(pluginsDir)) {
    console.warn(`Folder plugin tidak ditemukan: ${pluginsDir}`);
    return [];
  }

  let files;
  try {
    files = fs
      .readdirSync(pluginsDir)
      .filter((file) => file.endsWith(".js") && !file.startsWith("_"))
      .sort();
  } catch (error) {
    console.error("Gagal membaca folder plugins:", error.message);
    return [];
  }

  const loaded = [];
  for (const file of files) {
    const fullPath = path.join(pluginsDir, file);
    try {
      const plugin = require(fullPath);

      if (
        !plugin ||
        typeof plugin.name !== "string" ||
        !plugin.name.trim() ||
        !Array.isArray(plugin.commands) ||
        plugin.commands.length === 0 ||
        !plugin.commands.every((cmd) => typeof cmd === "string" && cmd.trim()) ||
        typeof plugin.description !== "string" ||
        !plugin.description.trim() ||
        typeof plugin.run !== "function"
      ) {
        console.warn(`Plugin "${file}" dilewati: ekspor tidak sesuai kontrak.`);
        continue;
      }

      const matchMode = plugin.match || "exact";
      if (!VALID_MATCH_MODES.has(matchMode)) {
        console.warn(
          `Plugin "${file}" dilewati: mode match "${matchMode}" tidak valid.`
        );
        continue;
      }

      loaded.push({
        name: plugin.name.trim(),
        commands: plugin.commands.map((cmd) => cmd.trim()),
        description: plugin.description.trim(),
        match: matchMode,
        run: plugin.run,
      });
      console.log(`Plugin dimuat: ${plugin.name} (${file})`);
    } catch (error) {
      console.error(`Gagal memuat plugin "${file}":`, error.message);
    }
  }

  return loaded;
}

function matchesPlugin(body, plugin) {
  if (typeof body !== "string") return false;
  if (plugin.match === "prefix") {
    return plugin.commands.some((cmd) => body.startsWith(cmd));
  }
  if (plugin.match === "prefix_space") {
    return plugin.commands.some((cmd) => body.startsWith(`${cmd} `));
  }
  return plugin.commands.some((cmd) => body === cmd);
}

function formatMenu(plugins) {
  if (!plugins.length) {
    return "*Menu Perintah Bot*\n\nBelum ada plugin yang aktif saat ini.";
  }

  const lines = plugins.map(
    (plugin) => `• *${plugin.commands.join(" / ")}* — ${plugin.description}`
  );
  return `*Menu Perintah Bot*\n\n${lines.join("\n")}`;
}

function getFfmpegPath() {
  const lookupCmd = process.platform === "win32" ? "where ffmpeg" : "which ffmpeg";
  try {
    const found = execSync(lookupCmd, { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .split(/\r?\n/)[0]
      .trim();
    if (found) return found;
  } catch {}

  try {
    const staticPath = require("ffmpeg-static");
    if (staticPath && fs.existsSync(staticPath)) {
      return staticPath;
    }
  } catch {}

  return null;
}

function buildStickerExif(packName = "tedi dev", author = "tedi dev") {
  const json = JSON.stringify({
    "sticker-pack-id": crypto.randomBytes(16).toString("hex"),
    "sticker-pack-name": packName,
    "sticker-pack-publisher": author,
    emojis: [""],
  });

  const exifAttr = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
    0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  const jsonBuffer = Buffer.from(json, "utf8");
  const exif = Buffer.concat([exifAttr, jsonBuffer]);
  exif.writeUIntLE(jsonBuffer.length, 14, 4);
  return exif;
}

async function addStickerMetadata(webpBuffer, packName, author) {
  try {
    const webp = require("node-webpmux");
    const img = new webp.Image();
    await img.load(webpBuffer);
    img.exif = buildStickerExif(packName, author);
    return await img.save(null);
  } catch (error) {
    console.warn("Metadata stiker dilewati:", error.message);
    return webpBuffer;
  }
}

async function createStickerBuffer(
  inputBuffer,
  { mimetype = "image/png", packName = "tedi dev", author = "tedi dev" } = {}
) {
  const ffmpegPath = getFfmpegPath();
  if (!ffmpegPath) {
    throw new Error("ffmpeg tidak tersedia. Pastikan paket ffmpeg-static atau ffmpeg sistem terpasang.");
  }

  const isVideo = mimetype.startsWith("video/") || mimetype === "image/gif";
  const ext = isVideo ? (mimetype === "image/gif" ? ".gif" : ".mp4") : ".img";
  const id = crypto.randomBytes(8).toString("hex");
  const inputPath = path.join(os.tmpdir(), `cobot-in-${id}${ext}`);
  const outputPath = path.join(os.tmpdir(), `cobot-out-${id}.webp`);

  try {
    fs.writeFileSync(inputPath, inputBuffer);

    const args = isVideo
      ? [
          "-y",
          "-i",
          inputPath,
          "-vcodec",
          "libwebp",
          "-vf",
          "scale=512:512:force_original_aspect_ratio=decrease,fps=15,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000",
          "-loop",
          "0",
          "-ss",
          "00:00:00",
          "-t",
          "00:00:10",
          "-preset",
          "default",
          "-an",
          "-vsync",
          "0",
          "-q:v",
          "60",
          outputPath,
        ]
      : [
          "-y",
          "-i",
          inputPath,
          "-vcodec",
          "libwebp",
          "-vf",
          "scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000",
          "-loop",
          "0",
          "-preset",
          "default",
          "-an",
          "-vsync",
          "0",
          "-q:v",
          "75",
          outputPath,
        ];

    await execFileAsync(ffmpegPath, args);
    const webpBuffer = fs.readFileSync(outputPath);
    return await addStickerMetadata(webpBuffer, packName, author);
  } finally {
    if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
    if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
  }
}

async function stickerToImageBuffer(stickerBuffer) {
  const ffmpegPath = getFfmpegPath();
  if (!ffmpegPath) {
    throw new Error("ffmpeg tidak tersedia. Pastikan paket ffmpeg-static atau ffmpeg sistem terpasang.");
  }

  const id = crypto.randomBytes(8).toString("hex");
  const inputPath = path.join(os.tmpdir(), `cobot-st-${id}.webp`);
  const outputPath = path.join(os.tmpdir(), `cobot-img-${id}.png`);

  try {
    fs.writeFileSync(inputPath, stickerBuffer);
    await execFileAsync(ffmpegPath, ["-y", "-i", inputPath, outputPath]);
    return fs.readFileSync(outputPath);
  } finally {
    if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
    if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
  }
}

function unwrapMessage(message) {
  let current = message;
  while (current) {
    if (current.ephemeralMessage?.message) {
      current = current.ephemeralMessage.message;
    } else if (current.viewOnceMessage?.message) {
      current = current.viewOnceMessage.message;
    } else if (current.viewOnceMessageV2?.message) {
      current = current.viewOnceMessageV2.message;
    } else if (current.viewOnceMessageV2Extension?.message) {
      current = current.viewOnceMessageV2Extension.message;
    } else if (current.documentWithCaptionMessage?.message) {
      current = current.documentWithCaptionMessage.message;
    } else {
      break;
    }
  }
  return current || {};
}

function extractMessageBody(message) {
  const content = unwrapMessage(message);
  return (
    content.conversation ||
    content.extendedTextMessage?.text ||
    content.imageMessage?.caption ||
    content.videoMessage?.caption ||
    content.documentMessage?.caption ||
    ""
  );
}

function getMediaInfo(message) {
  const content = unwrapMessage(message);
  if (content.imageMessage) {
    return {
      hasMedia: true,
      type: "image",
      mimetype: content.imageMessage.mimetype || "image/jpeg",
    };
  }
  if (content.videoMessage) {
    return {
      hasMedia: true,
      type: "video",
      mimetype: content.videoMessage.mimetype || "video/mp4",
    };
  }
  if (content.stickerMessage) {
    return {
      hasMedia: true,
      type: "sticker",
      mimetype: content.stickerMessage.mimetype || "image/webp",
    };
  }
  return {
    hasMedia: false,
    type: "text",
    mimetype: null,
  };
}

function getContextInfo(message) {
  const content = unwrapMessage(message);
  return (
    content.extendedTextMessage?.contextInfo ||
    content.imageMessage?.contextInfo ||
    content.videoMessage?.contextInfo ||
    content.stickerMessage?.contextInfo ||
    content.documentMessage?.contextInfo ||
    null
  );
}

function normalizeTimestamp(ts) {
  if (typeof ts === "number" && Number.isFinite(ts)) return ts;
  if (ts && typeof ts.toNumber === "function") return ts.toNumber();
  const parsed = Number(ts);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return Math.floor(Date.now() / 1000);
}

function createMsgAdapter(rawMsg, sock, downloadMediaFn) {
  const from = rawMsg.key?.remoteJid || "";
  const body = extractMessageBody(rawMsg.message);
  const mediaInfo = getMediaInfo(rawMsg.message);
  const contextInfo = getContextInfo(rawMsg.message);
  const quotedContent = contextInfo?.quotedMessage || null;

  return {
    raw: rawMsg,
    from,
    body,
    timestamp: normalizeTimestamp(rawMsg.messageTimestamp),
    hasMedia: mediaInfo.hasMedia,
    type: mediaInfo.type,
    mimetype: mediaInfo.mimetype,
    hasQuotedMsg: Boolean(quotedContent),
    async reply(text) {
      return await sock.sendMessage(from, { text: String(text) }, { quoted: rawMsg });
    },
    async downloadMedia() {
      if (!mediaInfo.hasMedia) return null;
      const buffer = await downloadMediaFn(rawMsg, "buffer", {});
      return new MessageMedia(mediaInfo.mimetype, buffer.toString("base64"));
    },
    async getQuotedMessage() {
      if (!quotedContent) return null;
      const quotedRaw = {
        key: {
          remoteJid: contextInfo.remoteJid || from,
          fromMe: false,
          id: contextInfo.stanzaId,
          participant: contextInfo.participant,
        },
        message: quotedContent,
        messageTimestamp: rawMsg.messageTimestamp,
      };
      return createMsgAdapter(quotedRaw, sock, downloadMediaFn);
    },
  };
}

function createClientAdapter(sock, appConfig) {
  return {
    sock,
    async sendMessage(to, content, options = {}) {
      if (typeof content === "string") {
        return await sock.sendMessage(to, { text: content });
      }

      const buffer = Buffer.isBuffer(content)
        ? content
        : content && content.buffer
        ? content.buffer
        : Buffer.from(content?.data || "", "base64");
      const mimetype = content?.mimetype || "image/png";

      if (options.sendMediaAsSticker) {
        const stickerBuffer = await createStickerBuffer(buffer, {
          mimetype,
          packName: options.stickerName || appConfig.stickerName,
          author: options.stickerAuthor || appConfig.stickerAuthor,
        });
        return await sock.sendMessage(to, { sticker: stickerBuffer });
      }

      if (options.asImage || mimetype === "image/webp") {
        const imgBuffer =
          mimetype === "image/webp" ? await stickerToImageBuffer(buffer) : buffer;
        return await sock.sendMessage(to, {
          image: imgBuffer,
          caption: options.caption,
        });
      }

      if (mimetype.startsWith("video/")) {
        return await sock.sendMessage(to, {
          video: buffer,
          caption: options.caption,
        });
      }

      return await sock.sendMessage(to, {
        image: buffer,
        caption: options.caption,
      });
    },
  };
}

function formatPairingCode(code) {
  const clean = String(code || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return clean.match(/.{1,4}/g)?.join("-") || clean;
}

function askPhoneNumber() {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(
      "Masukkan nomor WhatsApp bot (contoh: 6281234567890): ",
      (answer) => {
        rl.close();
        resolve((answer || "").replace(/[^0-9]/g, ""));
      }
    );
  });
}

const GROUP_CACHE_TTL_MS = 5 * 60 * 1000;
const lidToPnCache = new Map();
const groupMetadataCache = new Map();

function stripJidDevice(jid) {
  if (!jid || typeof jid !== "string") return "";
  const [userPart, domain] = jid.trim().split("@");
  if (!domain) return userPart.split(":")[0];
  return `${userPart.split(":")[0]}@${domain}`;
}

function isLidJid(jid) {
  return typeof jid === "string" && jid.endsWith("@lid");
}

function isPhoneJid(jid) {
  return (
    typeof jid === "string" &&
    (jid.endsWith("@s.whatsapp.net") || jid.endsWith("@c.us"))
  );
}

function cacheLidMapping(lidJid, pnJidOrNumber) {
  const cleanLid = stripJidDevice(lidJid);
  const pn = normalizePhone(pnJidOrNumber);
  if (cleanLid && isLidJid(cleanLid) && pn) {
    lidToPnCache.set(cleanLid, pn);
    lidToPnCache.set(cleanLid.split("@")[0], pn);
  }
}

function loadWhitelist(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return new Set();

  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      console.warn(`Format whitelist "${path.basename(filePath)}" bukan array, memulai kosong.`);
      return new Set();
    }
    return new Set(parsed.map((item) => normalizePhone(item)).filter(Boolean));
  } catch (error) {
    console.warn(`Gagal membaca whitelist "${path.basename(filePath)}":`, error.message);
    return new Set();
  }
}

function saveWhitelist(filePath, whitelistSet) {
  const sorted = [...whitelistSet].filter(Boolean).sort();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(sorted, null, 2) + "\n", "utf8");
}

function ingestContacts(contacts) {
  if (!Array.isArray(contacts)) return;
  for (const contact of contacts) {
    if (!contact) continue;
    if (contact.lid && (contact.phoneNumber || isPhoneJid(contact.id))) {
      cacheLidMapping(contact.lid, contact.phoneNumber || contact.id);
    }
    if (isLidJid(contact.id) && contact.phoneNumber) {
      cacheLidMapping(contact.id, contact.phoneNumber);
    }
  }
}

async function getGroupMetadataCached(sock, groupJid) {
  const cached = groupMetadataCache.get(groupJid);
  if (cached && Date.now() - cached.fetchedAt < GROUP_CACHE_TTL_MS) {
    return cached.metadata;
  }
  const metadata = await sock.groupMetadata(groupJid);
  groupMetadataCache.set(groupJid, { metadata, fetchedAt: Date.now() });
  if (Array.isArray(metadata?.participants)) {
    for (const p of metadata.participants) {
      if (p.lid && (p.phoneNumber || isPhoneJid(p.id))) {
        cacheLidMapping(p.lid, p.phoneNumber || p.id);
      } else if (isLidJid(p.id) && (p.phoneNumber || isPhoneJid(p.jid))) {
        cacheLidMapping(p.id, p.phoneNumber || p.jid);
      }
    }
  }
  return metadata;
}

async function resolveSenderInfo(rawMsg, sock) {
  const key = rawMsg?.key || {};
  const remoteJid = key.remoteJid || "";
  const isGroup = remoteJid.endsWith("@g.us");
  const isFromMe = Boolean(key.fromMe);

  const candidates = isFromMe
    ? [sock?.user?.id, sock?.user?.lid]
    : isGroup
    ? [key.participant, key.participantAlt]
    : [remoteJid, key.remoteJidAlt];

  let senderNumber = "";
  let senderLid = "";
  let senderLidJid = "";

  for (const rawJid of candidates) {
    const clean = stripJidDevice(rawJid);
    if (!clean) continue;
    if (!senderNumber && isPhoneJid(clean)) {
      senderNumber = normalizePhone(clean);
    } else if (!senderLidJid && isLidJid(clean)) {
      senderLidJid = clean;
      senderLid = clean.split("@")[0];
    }
  }

  // Record mapping when both PN and LID appear on the same message key
  if (senderLidJid && senderNumber) {
    cacheLidMapping(senderLidJid, senderNumber);
  }

  // If we only received a LID, attempt to resolve it to a phone number
  if (!senderNumber && senderLidJid) {
    if (lidToPnCache.has(senderLidJid)) {
      senderNumber = lidToPnCache.get(senderLidJid);
    } else if (lidToPnCache.has(senderLid)) {
      senderNumber = lidToPnCache.get(senderLid);
    }

    // Match against the bot's own user LID if known
    if (!senderNumber && sock?.user?.lid && sock?.user?.id) {
      if (stripJidDevice(sock.user.lid) === senderLidJid) {
        senderNumber = normalizePhone(sock.user.id);
        cacheLidMapping(senderLidJid, senderNumber);
      }
    }

    // Baileys v7 built-in LID -> PN repository mapping
    if (!senderNumber && sock?.signalRepository?.lidMapping?.getPNForLID) {
      try {
        const mappedPn = await sock.signalRepository.lidMapping.getPNForLID(senderLidJid);
        const normalized = normalizePhone(mappedPn);
        if (normalized) {
          senderNumber = normalized;
          cacheLidMapping(senderLidJid, normalized);
        }
      } catch {}
    }

    // Fallback: inspect group metadata participants for matching LID
    if (!senderNumber && isGroup && typeof sock?.groupMetadata === "function") {
      try {
        const metadata = await getGroupMetadataCached(sock, remoteJid);
        if (Array.isArray(metadata?.participants)) {
          for (const p of metadata.participants) {
            const pId = stripJidDevice(p.id);
            const pLid = stripJidDevice(p.lid);
            if (pId === senderLidJid || pLid === senderLidJid) {
              const candidatePn = p.phoneNumber || (isPhoneJid(p.jid) ? p.jid : isPhoneJid(pId) ? pId : "");
              const normalized = normalizePhone(candidatePn);
              if (normalized) {
                senderNumber = normalized;
                cacheLidMapping(senderLidJid, normalized);
                break;
              }
            }
          }
        }
      } catch {}
    }
  }

  return {
    senderNumber,
    senderLid,
    senderLidJid,
    senderJid: senderNumber ? `${senderNumber}@s.whatsapp.net` : senderLidJid || remoteJid,
    isGroup,
    isFromMe,
  };
}

function isOwnerSender(senderInfo, appConfig) {
  if (!senderInfo?.senderNumber || !Array.isArray(appConfig?.ownerNumbers)) {
    return false;
  }
  return appConfig.ownerNumbers.includes(senderInfo.senderNumber);
}

function isWhitelistedSender(senderInfo, whitelistSet, appConfig) {
  if (isOwnerSender(senderInfo, appConfig)) return true;
  if (senderInfo?.senderNumber && whitelistSet.has(senderInfo.senderNumber)) {
    return true;
  }
  if (senderInfo?.senderLid && whitelistSet.has(senderInfo.senderLid)) {
    return true;
  }
  return false;
}

async function handleWhitelistCommand(msg, whitelistSet, appConfig) {
  const body = msg.body.trim();

  if (body === "!listwl") {
    const owners = appConfig.ownerNumbers.length
      ? appConfig.ownerNumbers.map((n) => `• ${n} (Owner)`).join("\n")
      : "• *(OWNER_NUMBER belum diatur)*";
    const items = [...whitelistSet].sort();
    const wlText = items.length
      ? items.map((n) => `• ${n}`).join("\n")
      : "Belum ada nomor tambahan di whitelist.";

    await msg.reply(`*Daftar Whitelist Bot*\n\n*Owner:*\n${owners}\n\n*Whitelist:*\n${wlText}`);
    return true;
  }

  const addMatch = body.match(/^!addwl(?:\s+(.*))?$/);
  if (addMatch) {
    const target = normalizePhone(addMatch[1] || "");
    if (!target || target.length < 6) {
      await msg.reply("Format salah. Contoh: *!addwl 6281234567890*");
      return true;
    }
    if (whitelistSet.has(target)) {
      await msg.reply(`Nomor *${target}* sudah ada di whitelist.`);
      return true;
    }
    whitelistSet.add(target);
    saveWhitelist(appConfig.whitelistFile, whitelistSet);
    await msg.reply(`Nomor *${target}* berhasil ditambahkan ke whitelist.`);
    return true;
  }

  const delMatch = body.match(/^!delwl(?:\s+(.*))?$/);
  if (delMatch) {
    const target = normalizePhone(delMatch[1] || "");
    if (!target || target.length < 6) {
      await msg.reply("Format salah. Contoh: *!delwl 6281234567890*");
      return true;
    }
    if (!whitelistSet.has(target)) {
      await msg.reply(`Nomor *${target}* tidak ada di whitelist.`);
      return true;
    }
    whitelistSet.delete(target);
    saveWhitelist(appConfig.whitelistFile, whitelistSet);
    await msg.reply(`Nomor *${target}* berhasil dihapus dari whitelist.`);
    return true;
  }

  return false;
}

function getStatusSnapshot() {
  return { ...botStatus };
}

async function loadBaileys() {
  try {
    return require("baileys");
  } catch (error) {
    if (error.code === "ERR_REQUIRE_ESM") {
      return await import("baileys");
    }
    throw error;
  }
}

loadEnv();
const config = buildConfig();
const SERVER_PORT = config.port;

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

function emitStatus(state, message) {
  botStatus = { state, message };
  io.emit("status", getStatusSnapshot());
}

io.on("connection", (socket) => {
  socket.emit("status", getStatusSnapshot());
});

const plugins = loadPlugins();
let reconnectAttempts = 0;
let pairingRequested = false;

async function startBot() {
  const baileys = await loadBaileys();
  const makeWASocket = baileys.default || baileys.makeWASocket;
  const {
    DisconnectReason,
    useMultiFileAuthState,
    fetchLatestBaileysVersion,
    downloadMediaMessage,
  } = baileys;

  fs.mkdirSync(config.authDir, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(config.authDir);

  let version;
  try {
    const latest = await fetchLatestBaileysVersion();
    version = latest.version;
  } catch (error) {
    console.warn("Gagal mengambil versi WA terbaru, memakai default Baileys:", error.message);
  }

  const logger = pino({ level: "silent" });
  const sock = makeWASocket({
    version,
    logger,
    auth: state,
    printQRInTerminal: false,
    browser: ["tedidevv1-bot", "Chrome", "1.0.0"],
  });

  const client = createClientAdapter(sock, config);

  sock.ev.on("creds.update", saveCreds);

  if (config.loginMethod === "pairing" && !state.creds.registered && !pairingRequested) {
    pairingRequested = true;
    setTimeout(async () => {
      try {
        let phone = config.phoneNumber;
        if (!phone) {
          emitStatus("waiting_auth", "Menunggu nomor WhatsApp di terminal...");
          phone = await askPhoneNumber();
        }
        if (!phone) {
          console.error("Nomor WhatsApp kosong. Isi PHONE_NUMBER di .env atau masukkan di terminal.");
          emitStatus("disconnected", "Login dibatalkan: nomor WhatsApp kosong.");
          pairingRequested = false;
          return;
        }
        const code = await sock.requestPairingCode(phone);
        console.log("========================================");
        console.log(`KODE PAIRING WHATSAPP: ${formatPairingCode(code)}`);
        console.log("Buka WhatsApp > Perangkat Tertaut > Tautkan dengan nomor telepon.");
        console.log("========================================");
        emitStatus("waiting_auth", "Menunggu login WhatsApp melalui kode pairing di terminal.");
      } catch (error) {
        pairingRequested = false;
        console.error("Gagal meminta kode pairing:", error.message);
        emitStatus("disconnected", "Gagal meminta kode pairing. Cek console server.");
      }
    }, 1500);
  }

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr && config.loginMethod === "qr") {
      console.log("Scan QR Code di bawah ini dengan WhatsApp kamu:");
      qrcodeTerminal.generate(qr, { small: true });
      emitStatus("waiting_auth", "Menunggu login WhatsApp melalui QR Code di terminal.");
    }

    if (connection === "open") {
      reconnectAttempts = 0;
      pairingRequested = false;
      console.log("Bot tersambung ke WhatsApp!");
      emitStatus("connected", "Bot aktif dan tersambung ke WhatsApp!");
    }

    if (connection === "close") {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const isLoggedOut = statusCode === DisconnectReason.loggedOut;

      if (isLoggedOut) {
        pairingRequested = false;
        console.error(
          `Sesi WhatsApp telah logout. Hapus folder "${path.basename(config.authDir)}" lalu jalankan ulang bot untuk login kembali.`
        );
        emitStatus("disconnected", "Sesi WhatsApp logout. Silakan login ulang lewat terminal.");
        return;
      }

      reconnectAttempts += 1;
      const delayMs = Math.min(3000 * reconnectAttempts, 30000);
      console.warn(
        `Koneksi terputus (kode: ${statusCode ?? "unknown"}). Menyambung ulang dalam ${delayMs / 1000} detik...`
      );
      emitStatus("connecting", "Koneksi terputus, mencoba menyambung ulang...");
      setTimeout(() => {
        startBot().catch((err) => {
          console.error("Gagal menyambung ulang:", err.message);
        });
      }, delayMs);
    }
  });

  sock.ev.on("contacts.upsert", ingestContacts);
  sock.ev.on("contacts.update", ingestContacts);

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify" || !Array.isArray(messages)) return;

    for (const rawMsg of messages) {
      if (!rawMsg || !rawMsg.message || rawMsg.key?.remoteJid === "status@broadcast") {
        continue;
      }

      const msg = createMsgAdapter(rawMsg, sock, downloadMediaMessage);
      if (!msg.body) continue;

      const senderInfo = await resolveSenderInfo(rawMsg, sock);
      if (!isWhitelistedSender(senderInfo, whitelist, config)) {
        continue;
      }

      const owner = isOwnerSender(senderInfo, config);
      msg.senderNumber = senderInfo.senderNumber;
      msg.senderLid = senderInfo.senderLid;
      msg.senderJid = senderInfo.senderJid;
      msg.isGroup = senderInfo.isGroup;
      msg.isOwner = owner;

      const trimmedBody = msg.body.trim();
      const isWhitelistCmd =
        trimmedBody === "!listwl" ||
        /^!addwl(\s|$)/.test(trimmedBody) ||
        /^!delwl(\s|$)/.test(trimmedBody);

      if (isWhitelistCmd) {
        if (!owner) continue;
        try {
          await handleWhitelistCommand(msg, whitelist, config);
        } catch (error) {
          console.error("Error saat mengelola whitelist:", error);
        }
        continue;
      }

      if (msg.body === "!menu") {
        try {
          await msg.reply(formatMenu(plugins));
        } catch (error) {
          console.error("Error saat menampilkan menu:", error);
        }
        continue;
      }

      for (const plugin of plugins) {
        if (!matchesPlugin(msg.body, plugin)) continue;
        try {
          await plugin.run({ client, msg, config, MessageMedia, sock });
        } catch (error) {
          console.error(`Error saat menjalankan plugin "${plugin.name}":`, error);
        }
      }
    }
  });
}

if (require.main === module) {
  server.listen(SERVER_PORT, () => {
    console.log(`Server dashboard tedidev1 berjalan pada port ${SERVER_PORT}`);
  });

  emitStatus("connecting", "Lagi nyiapin bot tedidevv1 nih...");
  startBot().catch((error) => {
    console.error("Gagal menjalankan bot Baileys:", error);
    emitStatus("disconnected", "Gagal menjalankan bot. Cek console server.");
  });
}

module.exports = {
  loadEnv,
  buildConfig,
  loadPlugins,
  matchesPlugin,
  formatMenu,
  getFfmpegPath,
  buildStickerExif,
  createStickerBuffer,
  stickerToImageBuffer,
  MessageMedia,
  createMessageMedia,
  unwrapMessage,
  extractMessageBody,
  createMsgAdapter,
  createClientAdapter,
  formatPairingCode,
  getStatusSnapshot,
  normalizePhone,
  loadWhitelist,
  saveWhitelist,
  cacheLidMapping,
  ingestContacts,
  resolveSenderInfo,
  isOwnerSender,
  isWhitelistedSender,
  handleWhitelistCommand,
};
