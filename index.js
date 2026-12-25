const { Client, LocalAuth, MessageMedia } = require("whatsapp-web.js");
const express = require("express");
const { Server } = require("socket.io");
const http = require("http");
const fs = require("fs");
const path = require("path");
const axios = require("axios");
const { execSync } = require("child_process");

const VALID_MATCH_MODES = new Set(["exact", "prefix", "prefix_space"]);
const PLUGINS_DIR = path.join(__dirname, "plugins");
const ENV_PATH = path.join(__dirname, ".env");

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

function buildConfig(env = process.env) {
  return {
    port: Number(env.PORT) || 3000,
    stickerName: env.STICKER_NAME || "tedi dev",
    stickerAuthor: env.STICKER_AUTHOR || "tedi dev",
    stickerNameBrat: env.STICKER_NAME_BRAT || "tedi dev",
    waWebVersionUrl:
      env.WA_WEB_VERSION_URL ||
      "https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.2412.54.html",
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

async function createTextStickerImage(text) {
  const url = `${config.bratApiUrl}?text=${encodeURIComponent(text)}`;
  const response = await axios.get(url, { responseType: "arraybuffer" });
  return Buffer.from(response.data).toString("base64");
}

function getChromiumPath() {
  const candidates = [
    "/data/data/com.termux/files/usr/bin/chromium-browser",
    "/data/data/com.termux/files/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ];
  for (const p of candidates) {
    try {
      execSync(`test -f ${p}`);
      return p;
    } catch {}
  }
  return null;
}

function getFfmpegPath() {
  try {
    return execSync("which ffmpeg").toString().trim();
  } catch {
    return null;
  }
}

loadEnv();
const config = buildConfig();
const SERVER_PORT = config.port;

const stickerAuthor = config.stickerAuthor;
const stickerName = config.stickerName;
const stickerNameBratBot = config.stickerNameBrat;

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const chromiumPath = getChromiumPath();
const ffmpegPath = getFfmpegPath();

const puppeteerConfig = {
  headless: true,
  args: [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--no-first-run",
    "--no-zygote",
    "--disable-gpu",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-sync",
    "--disable-translate",
    "--hide-scrollbars",
    "--mute-audio",
    "--disable-software-rasterizer",
    "--disable-dbus",
    "--disable-features=site-per-process",
    "--js-flags=--max-old-space-size=512",
    "--memory-pressure-off",
    "--disable-web-security",
    "--disable-crash-reporter",
    "--disable-breakpad",
  ],
};

if (chromiumPath) {
  puppeteerConfig.executablePath = chromiumPath;
}

const client = new Client({
  authStrategy: new LocalAuth(),
  ffmpegPath: ffmpegPath,
  puppeteer: puppeteerConfig,
  webVersionCache: {
    type: "remote",
    remotePath: config.waWebVersionUrl,
  },
});

const plugins = loadPlugins();

io.on("connection", (socket) => {
  socket.emit("message", "Lagi nyiapin bot tedidevv1 nih...");
});

client.on("loading_screen", (percent, message) => {
  console.log(`Loading: ${percent}% - ${message}`);
  io.emit("message", `Lagi loading WhatsApp nih (${percent}%)... Sabar ya`);
});

client.on("qr", (qr) => {
  console.log("QR Code generated");
  io.emit("qr", qr);
  io.emit("message", "Yuk, scan QR Code di bawah pakai WhatsApp kamu");
});

client.on("authenticated", () => {
  console.log("Wabot terautentikasi!");
  io.emit("message", "Suksess! Menunggu sinkronisasi WA...");
});

client.on("auth_failure", (msg) => {
  console.error("Authentication failure:", msg);
  io.emit("message", "Waduh, gagal autentikasi. Coba restart start.bat nya ya.");
});

client.on("ready", () => {
  console.log("Client is ready!");
  io.emit("ready", "Sip, tersambung!");
  io.emit("message", "Botnya udah siap tempur nih.");
});

client.on("message_create", async (msg) => {
  if (msg.body === "!menu") {
    try {
      await msg.reply(formatMenu(plugins));
    } catch (error) {
      console.error("Error saat menampilkan menu:", error);
    }
    return;
  }

  for (const plugin of plugins) {
    if (!matchesPlugin(msg.body, plugin)) continue;
    try {
      await plugin.run({ client, msg, config, MessageMedia });
    } catch (error) {
      console.error(`Error saat menjalankan plugin "${plugin.name}":`, error);
    }
  }

  // --- EXISTING FEATURES ---
  if (msg.body === "!sticker" || msg.body === "!s") {
    try {
      if (msg.hasMedia) {
        const media = await msg.downloadMedia();
        await client.sendMessage(msg.from, media, {
          sendMediaAsSticker: true,
          stickerName: stickerName,
          stickerAuthor: stickerAuthor,
        });
      } else if (msg.hasQuotedMsg) {
        const quotedMsg = await msg.getQuotedMessage();
        if (quotedMsg.hasMedia) {
          const media = await quotedMsg.downloadMedia();
          await client.sendMessage(msg.from, media, {
            sendMediaAsSticker: true,
            stickerName: stickerName,
            stickerAuthor: stickerAuthor,
          });
        } else {
          await msg.reply("Ealah, pesan yang kamu bales ngga ada gambar/videonya tuh.");
        }
      } else {
        await msg.reply("Kirim gambar/video terus kasih caption *!sticker*, atau balas aja medianya pake *!sticker* ya.");
      }
    } catch (error) {
      console.error("Error saat membuat stiker:", error);
      await msg.reply("Yah, ada error waktu bikin stikernya :( Coba lagi ya!");
    }
  }

  if (
    msg.body.startsWith("!tts") ||
    msg.body.startsWith("!ttp") ||
    msg.body.startsWith("!brat")
  ) {
    const prefixMatch = msg.body.match(/^!(tts|ttp|brat)/i);
    if (!prefixMatch) return;

    const text = msg.body.slice(prefixMatch[0].length).trim();
    if (!text) {
      return await msg.reply("Silakan masukkan teksnya! Contoh: *!brat Halo semuanya*");
    }

    try {
      const base64Data = await createTextStickerImage(text);
      const media = new MessageMedia("image/png", base64Data, "sticker.png");
      await client.sendMessage(msg.from, media, {
        sendMediaAsSticker: true,
        stickerName: stickerNameBratBot,
        stickerAuthor: stickerAuthor,
      });
    } catch (error) {
      console.error("Error saat membuat teks ke stiker:", error);
      await msg.reply("Yah, gagal bikin stiker teksnya :( Coba lagi nanti ya (Mungkin server apinya lagi sibuk).");
    }
  }

  // --- NEW FEATURES ---

  // 1. Ping Latency
  if (msg.body === "!ping") {
    const timestamp = msg.timestamp * 1000;
    const latency = Date.now() - timestamp;
    await msg.reply(`🏓 *Pong!*\nRespon: *${latency} ms*`);
  }

  // 2. Sticker to Image
  if (msg.body === "!toimg") {
    try {
      if (msg.hasQuotedMsg) {
        const quotedMsg = await msg.getQuotedMessage();
        if (quotedMsg.hasMedia && quotedMsg.type === "sticker") {
          const media = await quotedMsg.downloadMedia();
          await client.sendMessage(msg.from, media, {
            caption: "Ini gambar dari stiker di atas!",
          });
        } else {
          await msg.reply("Silakan balas stiker yang ingin diubah menjadi gambar.");
        }
      } else {
        await msg.reply("Balas stiker dengan perintah *!toimg* untuk menjadikannya gambar.");
      }
    } catch (error) {
      console.error("Error toimg:", error);
      await msg.reply("Gagal mengubah stiker ke gambar.");
    }
  }

  // 4. Jokes Lucu (Candaan API)
  if (msg.body === "!joke" || msg.body === "!jokes") {
    try {
      const response = await axios.get(config.jokeApiUrl);
      if (response.data && response.data.data) {
        await msg.reply(response.data.data);
      } else {
        await msg.reply("Gagal mengambil jokes, coba lagi.");
      }
    } catch (error) {
      console.error("Error joke:", error);
      await msg.reply("Aduh, gagal mengambil jokes bapak-bapak.");
    }
  }

  // 5. Cuaca (wttr.in)
  if (msg.body.startsWith("!cuaca")) {
    const city = msg.body.slice(6).trim();
    if (!city) {
      return await msg.reply("Silakan masukkan nama kota. Contoh: *!cuaca Jakarta*");
    }
    try {
      const response = await axios.get(
        `${config.weatherApiUrl.replace(/\/+$/, "")}/${encodeURIComponent(city)}?format=3`
      );
      await msg.reply(`*Informasi Cuaca:* \n\n${response.data.trim()}`);
    } catch (error) {
      console.error("Error cuaca:", error);
      await msg.reply(`Gagal mengambil data cuaca untuk kota *${city}*.`);
    }
  }

  // 6. AI Chat (Pollinations Text AI)
  if (msg.body.startsWith("!ai ")) {
    const query = msg.body.slice(4).trim();
    if (!query) {
      return await msg.reply("Silakan masukkan pertanyaan kamu. Contoh: *!ai cara membuat kopi*");
    }
    try {
      const response = await axios.get(
        `${config.aiApiUrl.replace(/\/+$/, "")}/${encodeURIComponent(query)}?system=${encodeURIComponent(config.aiSystemPrompt)}`
      );
      await msg.reply(response.data);
    } catch (error) {
      console.error("Error AI:", error);
      await msg.reply("Aduh, asisten AI sedang sibuk. Coba lagi nanti ya!");
    }
  }
});

if (require.main === module) {
  client.initialize();

  server.listen(SERVER_PORT, () => {
    console.log(`Server tedidev1 berjalan pada http://localhost:${SERVER_PORT}`);
  });
}

module.exports = {
  loadEnv,
  buildConfig,
  loadPlugins,
  matchesPlugin,
  formatMenu,
};
