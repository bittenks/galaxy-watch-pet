# Galaxy Watch Pet

Um bichinho virtual no estilo Tamagotchi para o Galaxy Watch (e outros relógios Wear OS).
Você escolhe a espécie, o nome e as cores no PC, e o app instala no relógio pelo Wi-Fi.
Sem root e sem Play Store. Segue a mesma lógica do [Galaxy Watch Live Wallpaper](https://github.com/bittenks/galaxy-watch-live-wallpaper):
conexão ADB Wi-Fi, montagem e assinatura do APK no seu computador e instalação direta.

![Aplicativo](docs/app.png)

| No relógio (Galaxy Watch8, Wear OS 6) | Status |
|---|---|
| ![Bichinho no relógio](docs/watch-1.png) | ![Barras de status](docs/watch-2.png) |

## O bichinho

- **Nasce de um ovo** e cresce sozinho: bebê no primeiro dia, jovem até o terceiro, adulto depois.
- **Três espécies** em pixel art: Gotinha, Gatinho e Dininho, com cores personalizáveis.
- **Necessidades**: barriga, alegria, energia, higiene e saúde. Ele faz cocô, fica doente se ficar sujo
  ou com fome, dorme à noite e tira soneca quando cansa.
- **Ações** no arco de botões da tela: 🍙 comida, 🍬 doce, 🎾 brincar (jogo “Pra que lado?”),
  🧽 limpar, 💊 remédio, 💤 soneca. Toque no bichinho para fazer carinho e no nome para ver as barras.
- **A vida continua com o app fechado**: o estado é recalculado minuto a minuto desde a última visita,
  e um alarme a cada ~30 min manda **notificação** quando ele precisa de algo (nunca durante o sono).
- **Pode virar estrelinha** se ficar 8 horas seguidas com a saúde zerada (opcional).
- **Atualizar pelo PC mantém o bichinho** (mudar cores, nome ou regras não apaga o progresso).
  A opção **Recomeçar do ovo** apaga e começa de novo.

## Usar

1. Baixe `GalaxyWatchPet-<versão>-win-x64.zip` em [**Releases**](../../releases/latest), extraia e abra **`Galaxy Watch Pet.exe`**
   (se o Windows avisar, clique em **Mais informações › Executar assim mesmo**).
2. Prepare o relógio como no Live Wallpaper: **Opções do desenvolvedor › Depuração ADB** e **Depuração sem fio**.
3. Pareie e conecte no painel **Conexão** (tutorial detalhado no [Live Wallpaper](https://github.com/bittenks/galaxy-watch-live-wallpaper#3-pareie-e-conecte-s%C3%B3-na-primeira-vez)).
4. Personalize na aba **Bichinho** e ajuste dificuldade, horário de sono e avisos em **Regras**.
5. Clique em **Instalar no relógio**. O app abre sozinho no relógio e fica na lista de apps com o ícone do bichinho.

Na primeira geração o app baixa o que faltar (Android build-tools, plataforma Android e Java).
A pasta de ferramentas é a mesma do Live Wallpaper (`%LOCALAPPDATA%\GalaxyWatchLiveWallpaper\tools`), então quem
já usou o outro app não baixa nada de novo. Os APKs ficam em `Documentos\Galaxy Watch Pet`.

> A chave de assinatura fica no seu PC (senha protegida pelo Windows). Instalar a partir de outro computador
> exige **Recomeçar do ovo**, porque o Android só aceita atualizações assinadas pela mesma chave.

## Como funciona

O app do relógio (`watch-app/`) é Java puro sobre o framework Android, sem bibliotecas nem Gradle: uma `View`
desenhada em `Canvas`, um `BroadcastReceiver` para alarmes e notificações e `SharedPreferences` para o estado.
Ele não conhece nenhuma espécie: lê sprites, paleta, layout e regras de `assets/pet.json`.

1. `src/shared/pet.js` define sprites (grades 16×16), rostos, paleta, layout e regras. A prévia do PC e o relógio usam esses mesmos dados.
2. O desktop gera `pet.json`, o ícone PNG e o nome do app; o `aapt2` monta o APK de recursos.
3. O `classes.dex` pré-compilado (`assets/watch/classes.dex`) é inserido no APK, que passa por `zipalign` e `apksigner`.
4. `adb install -r` atualiza preservando os dados; a permissão de notificação é concedida por `pm grant` e o app é aberto.

## Desenvolvimento

Requer [Node.js 22+](https://nodejs.org). Para recompilar o app do relógio, também um JDK 17+
(o do Android Studio é detectado automaticamente).

```bat
npm install
npm start
```

| Comando | O que faz |
|---|---|
| `npm start` | Abre o app |
| `npm run build:watch` | Compila `watch-app/src` para `assets/watch/classes.dex` (javac + d8) |
| `npm run smoke` | Confere sprites, se o dex está atualizado e gera um APK por espécie |
| `node scripts/device-test.js [espécie]` | Instala no dispositivo conectado e confere que a atualização mantém os dados |
| `npm run dist` | Gera o zip do Windows em `release/` |

Ao mudar qualquer arquivo em `watch-app/src`, rode `npm run build:watch` e faça commit do novo `classes.dex`.

Estrutura:

- `watch-app/src/.../Pet.java`: estado, simulação e ações. `PetView.java`: desenho e toques. `PetReceiver.java`: alarmes e avisos.
- `src/main/builder.js`: montagem e assinatura do APK. `zip.js`: insere o dex. `icon.js`: ícone PNG.
- `src/main/adb.js`, `tools.js`, `util.js`, `store.js`: vindos do Live Wallpaper (conexão e ferramentas).
- `src/renderer/`: interface e prévia.

Testado num **Galaxy Watch8 44 mm (SM-L330), Wear OS 6 / One UI 8 Watch** e no emulador Android (API 36) com tela de 480×480.
Deve funcionar em qualquer relógio com Wear OS 3 ou mais novo (Galaxy Watch4 em diante, Pixel Watch etc.).

## Licença

[MIT](LICENSE). Projeto independente, sem vínculo com a Samsung, o Google ou a Bandai. “Galaxy Watch” é marca da
Samsung Electronics e “Tamagotchi” é marca da Bandai.
