// Publica no Instagram os stories vencidos de agenda.csv, pela API oficial da Meta (API do Instagram, login unificado).
// Uso: node publicar.mjs            publica o que venceu (sem IG_TOKEN, só mostra o que faria)
//      node publicar.mjs --teste    confere a leitura da agenda e a regra de vencimento
//      node publicar.mjs --checar   confere o token e a conta, sem publicar
import fs from "fs";
import assert from "assert";

const API = "https://graph.facebook.com/v27.0"; // app com "login unificado": token de usuário do sistema, que não expira
const JANELA_H = 6; // atraso máximo aceito; passou disso o story é pulado, para não sair coisa velha
const FUSO_H = 3; // a agenda está no horário de Brasília/Recife (UTC-3, sem horário de verão)

export const ler = (csv) => csv.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#") && !/^data;/i.test(l)).map((l) => {
  const m = l.match(/^(\d{2})\/(\d{2})\/(\d{4});(\d{2}):(\d{2});([\w.-]+\.(jpe?g|mp4))$/i);
  if (!m) throw new Error(`linha inválida na agenda (use dd/mm/aaaa;hh:mm;arquivo.jpg): ${l}`);
  const [, dd, mm, aa, H, M, arquivo] = m;
  return { id: `${dd}/${mm}/${aa} ${H}:${M} ${arquivo}`, quando: Date.UTC(+aa, +mm - 1, +dd, +H + FUSO_H, +M), arquivo };
});
export const vencidos = (itens, feitos, agora) => itens.filter((i) => !feitos.includes(i.id) && i.quando <= agora && agora - i.quando < JANELA_H * 3600e3);

if (process.argv[2] === "--teste") {
  const a = ler("data;hora;arquivo\n# comentário\n05/01/2027;19:00;s05.jpg\n06/01/2027;08:30;v06.mp4\n");
  assert.equal(a.length, 2);
  assert.equal(a[0].quando, Date.UTC(2027, 0, 5, 22, 0)); // 19h em Recife = 22h UTC
  const t = a[0].quando;
  assert.equal(vencidos(a, [], t - 1).length, 0); // antes da hora
  assert.equal(vencidos(a, [], t + 60e3).length, 1); // na hora
  assert.equal(vencidos(a, [a[0].id], t + 60e3).length, 0); // já publicado
  assert.equal(vencidos(a, [], t + 7 * 3600e3).length, 0); // atrasou mais que a janela
  assert.throws(() => ler("5/1/2027;19h;x.png"));
  console.log("teste ok");
  process.exit(0);
}

const token = process.env.IG_TOKEN;
// o token vai só no cabeçalho e nunca é impresso; erros mostram só a mensagem da Meta
const api = async (path, params = {}, method = "POST") => {
  const url = new URL(API + path); const opt = { method, headers: { Authorization: `Bearer ${token}` } };
  if (method === "GET") for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  else { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(params); }
  const r = await fetch(url, opt); const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error?.message || `HTTP ${r.status}`);
  return j;
};

const conta = async () => { // a conta do Instagram que o token enxerga; tem de ser exatamente uma
  const { data } = await api("/me/assigned_instagram_accounts", { fields: "id,username" }, "GET");
  if (data.length !== 1) throw new Error(`o token enxerga ${data.length} contas do Instagram; era para ser 1`);
  return data[0];
};
if (process.argv[2] === "--checar") { // confere o token sem publicar nada; nunca imprime o token
  if (!token) { console.log("sem IG_TOKEN"); process.exit(1); }
  const c = await conta(); const { data } = await api("/me/permissions", {}, "GET");
  console.log(`conta: @${c.username} (${c.id}) | pode publicar: ${data.some((p) => p.permission === "instagram_content_publish" && p.status === "granted")}`);
  process.exit(0);
}

const feitosArq = "publicados.json";
const feitos = fs.existsSync(feitosArq) ? JSON.parse(fs.readFileSync(feitosArq, "utf8")) : [];
const fila = vencidos(ler(fs.readFileSync("agenda.csv", "utf8")), feitos, Date.now());
if (!fila.length) { console.log("nada a publicar agora"); process.exit(0); }
for (const i of fila) if (!fs.existsSync(`stories/${i.arquivo}`)) throw new Error(`arquivo não está em stories/: ${i.arquivo}`);
if (!token) { console.log("SEM IG_TOKEN (ensaio). Publicaria:", fila.map((i) => i.id).join(" | ")); process.exit(0); }

// a Meta baixa a mídia de um endereço público: o próprio repositório
const base = `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY}/${process.env.GITHUB_REF_NAME || "main"}/stories/`;
const { id: user_id } = await conta();
let falhas = 0;
for (const i of fila) {
  try {
    const video = /\.mp4$/i.test(i.arquivo);
    const c = await api(`/${user_id}/media`, { media_type: "STORIES", [video ? "video_url" : "image_url"]: base + i.arquivo });
    for (let n = 0; ; n++) { // espera a Meta processar a mídia (vídeo demora mais)
      const s = await api(`/${c.id}`, { fields: "status_code" }, "GET");
      if (s.status_code === "FINISHED") break;
      if (s.status_code === "ERROR" || n > 30) throw new Error(`a Meta não processou a mídia (${s.status_code})`);
      await new Promise((r) => setTimeout(r, 5000));
    }
    await api(`/${user_id}/media_publish`, { creation_id: c.id });
    feitos.push(i.id); fs.writeFileSync(feitosArq, JSON.stringify(feitos, null, 1) + "\n"); // grava na hora: se o próximo falhar, este não repete
    console.log("publicado:", i.id);
  } catch (e) { falhas++; console.error("FALHOU:", i.id, "-", e.message); }
}
process.exit(falhas ? 1 : 0);
