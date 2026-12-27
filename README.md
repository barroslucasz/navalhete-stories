# Robô de stories do Navalhete

Publica stories no Instagram @navalhete.app na data e hora marcadas, pela API oficial da Meta.
Roda sozinho no GitHub a cada 15 minutos.

## Como programar um story
1. Coloque a imagem (JPG, 1080×1920) ou o vídeo (MP4) na pasta `stories/`.
2. Acrescente uma linha em `agenda.csv`: `dd/mm/aaaa;hh:mm;arquivo.jpg` (horário de Brasília).
3. Envie para o GitHub (`git add . && git commit -m "stories" && git push`).

O que já saiu fica anotado em `publicados.json`, para nunca publicar duas vezes.

## Limites
- A Meta só aceita imagem em **JPEG** (PNG não).
- Pela API o story sai **sem figurinha** (link, enquete, música).
- O GitHub pode atrasar alguns minutos. Se atrasar mais de 6 horas, o story é pulado.
- O token é de "usuário do sistema" do app Navalhete Publicador e não expira. Se um dia parar de funcionar, gere outro no painel do app e troque o secret.
- O GitHub desliga rotinas agendadas de repositórios parados há 60 dias: se ficar muito tempo sem story, reative em Actions.

## Token
Fica só em Settings > Secrets and variables > Actions, com o nome `IG_TOKEN`. Nunca em arquivo, nunca em chat.
Sem o token, o robô só mostra o que publicaria (ensaio).

## Conferir
`node publicar.mjs --teste` confere a leitura da agenda e a regra de horário.
A rotina "Checar token" (em Actions) confere o token e a conta sem publicar nada.
