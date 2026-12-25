const axios = require("axios");

module.exports = {
  name: "joke",
  commands: ["!joke", "!jokes"],
  description: "Mengambil candaan acak khas Indonesia.",
  match: "exact",
  async run({ msg, config }) {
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
  },
};
