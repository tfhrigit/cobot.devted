const axios = require("axios");

module.exports = {
  name: "cuaca",
  commands: ["!cuaca"],
  description: "Cek informasi cuaca kota secara real-time.",
  match: "prefix",
  async run({ msg, config }) {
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
  },
};
