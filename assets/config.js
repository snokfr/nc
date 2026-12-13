/*
 * nc — one place to connect the page to your Cloudflare Worker.
 *
 * After you deploy the Worker, paste its address between the quotes below.
 * Example: workerUrl: "https://nc.your-name.workers.dev"
 * No trailing slash. Leave it empty and the page saves only in the browser.
 */
window.NC_CONFIG = {
  workerUrl: "https://nc.imsnokfr.workers.dev",
  modelLabel: "groq · gpt-oss-120b"
};
