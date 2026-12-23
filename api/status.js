const { providers } = require("./analyze.js");

/* Tells the app which AI services are set up, so the consent text can name them. Sends no secrets and receives no conversation. */
module.exports = function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "Use GET." }); }
  const list = providers(req.headers["x-vercel-ip-country"]).map(({ name, label, trains }) => ({ name, label, trains }));
  return res.status(200).json({ available: list.length > 0, providers: list });
};
