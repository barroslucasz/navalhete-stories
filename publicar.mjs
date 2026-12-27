// Publica no Instagram os stories vencidos de agenda.csv, pela API oficial (Instagram com Login do Instagram).
// Uso: node publicar.mjs            publica o que venceu (sem IG_TOKEN, só mostra o que faria)
//      node publicar.mjs --teste    confere a leitura da agenda e a regra de vencimento
//      node publicar.mjs --renovar  renova o token e diz quantos dias ele ainda vale
import fs from "fs";
import assert from "assert";

const API = "https://graph.instagram.com/v27.0";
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

if (process.argv[2] === "--checar") { // mostra o que o token enxerga (permissões e conta do Instagram); nunca imprime o token
  if (!token) { console.log("sem IG_TOKEN"); process.exit(1); }
  for (const p of ["me?fields=id,name", "me/permissions", "me/accounts?fields=name,instagram_business_account{id,username}", "me/instagram_accounts?fields=id,username", "me/assigned_instagram_accounts?fields=id,username",
    "1460039988809306/instagram_accounts?fields=id,username", "1460039988809306/owned_instagram_accounts?fields=id,username", "1460039988809306/instagram_business_accounts?fields=id,username"]) {
    const r = await fetch(`https://graph.facebook.com/v27.0/${p}`, { headers: { Authorization: `Bearer ${token}` } });
    const j = await r.json().catch(() => ({}));
    console.log("CHK", p.split("?")[0], r.status, j.error ? "ERRO: " + j.error.message : JSON.stringify(j).slice(0, 600));
  }
  process.exit(0);
}

if (process.argv[2] === "--renovar") {
  if (!token) { console.log("sem IG_TOKEN: nada a renovar"); process.exit(0); }
  const r = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { console.error("não renovou:", j.error?.message || r.status); process.exit(1); }
  console.log(`token renovado: vale mais ${Math.round(j.expires_in / 86400)} dias`);
  // shortcut: o GitHub não deixa o robô regravar o próprio secret; se a Meta devolver um token diferente, alguém precisa trocar o secret à mão
  if (j.access_token !== token) { console.error("A Meta devolveu um token NOVO. Gere outro no painel do app e atualize o secret IG_TOKEN."); process.exit(1); }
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
const { user_id } = await api("/me", { fields: "user_id" }, "GET");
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
