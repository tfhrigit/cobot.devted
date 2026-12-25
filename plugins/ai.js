const axios = require("axios");

module.exports = {
  name: "ai",
  commands: ["!ai"],
  description: "Tanya jawab dengan asisten pintar AI.",
  match: "prefix_space",
  async run({ msg, config }) {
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
  },
};
