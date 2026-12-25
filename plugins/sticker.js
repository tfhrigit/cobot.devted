module.exports = {
  name: "sticker",
  commands: ["!sticker", "!s"],
  description: "Konversi gambar/video menjadi stiker.",
  match: "exact",
  async run({ client, msg, config }) {
    try {
      if (msg.hasMedia) {
        const media = await msg.downloadMedia();
        await client.sendMessage(msg.from, media, {
          sendMediaAsSticker: true,
          stickerName: config.stickerName,
          stickerAuthor: config.stickerAuthor,
        });
      } else if (msg.hasQuotedMsg) {
        const quotedMsg = await msg.getQuotedMessage();
        if (quotedMsg.hasMedia) {
          const media = await quotedMsg.downloadMedia();
          await client.sendMessage(msg.from, media, {
            sendMediaAsSticker: true,
            stickerName: config.stickerName,
            stickerAuthor: config.stickerAuthor,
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
  },
};
