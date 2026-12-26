module.exports = {
  name: "toimg",
  commands: ["!toimg"],
  description: "Mengubah stiker menjadi gambar biasa.",
  match: "exact",
  async run({ client, msg }) {
    try {
      if (msg.hasQuotedMsg) {
        const quotedMsg = await msg.getQuotedMessage();
        if (quotedMsg.hasMedia && quotedMsg.type === "sticker") {
          const media = await quotedMsg.downloadMedia();
          await client.sendMessage(msg.from, media, {
            asImage: true,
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
  },
};
