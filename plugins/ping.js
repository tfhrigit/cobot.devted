module.exports = {
  name: "ping",
  commands: ["!ping"],
  description: "Cek kecepatan respon bot.",
  match: "exact",
  async run({ msg }) {
    const timestamp = msg.timestamp * 1000;
    const latency = Date.now() - timestamp;
    await msg.reply(`🏓 *Pong!*\nRespon: *${latency} ms*`);
  },
};
