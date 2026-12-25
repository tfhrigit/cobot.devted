const axios = require("axios");

async function createTextStickerImage(text, apiUrl) {
  const url = `${apiUrl}?text=${encodeURIComponent(text)}`;
  const response = await axios.get(url, { responseType: "arraybuffer" });
  return Buffer.from(response.data).toString("base64");
}

module.exports = {
  name: "brat",
  commands: ["!brat", "!tts", "!ttp"],
  description: "Buat stiker teks dengan style brat.",
  match: "prefix",
  async run({ client, msg, config, MessageMedia }) {
    const prefixMatch = msg.body.match(/^!(tts|ttp|brat)/i);
    if (!prefixMatch) return;

    const text = msg.body.slice(prefixMatch[0].length).trim();
    if (!text) {
      return await msg.reply("Silakan masukkan teksnya! Contoh: *!brat Halo semuanya*");
    }

    try {
      const base64Data = await createTextStickerImage(text, config.bratApiUrl);
      const media = new MessageMedia("image/png", base64Data, "sticker.png");
      await client.sendMessage(msg.from, media, {
        sendMediaAsSticker: true,
        stickerName: config.stickerNameBrat,
        stickerAuthor: config.stickerAuthor,
      });
    } catch (error) {
      console.error("Error saat membuat teks ke stiker:", error);
      await msg.reply("Yah, gagal bikin stiker teksnya :( Coba lagi nanti ya (Mungkin server apinya lagi sibuk).");
    }
  },
};
