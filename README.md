# つむぐ Tsumugu — AI Companion MVP

「ユーザーがAIに何かを教え、AIがそれを覚え、成長し、ユーザーを必要とする」体験（Need to be Needed）を検証するためのプロトタイプです。
キャラクターはすべてAIが演じる架空の人物であり、罪悪感で再訪を促すような設計は行っていません。

## 製作者
[Hirokikuwata](https://github.com/Hirokikuwata)
[kosho-jiang](https://github.com/kosho-jiang)
[aratakahara](https://github.com/aratakahara)
## 起動方法

Node.js 20 以上を想定しています。

```bash
npm install            # postinstall で prisma generate が走ります
cp .env.example .env   # 初回のみ。APIキーを入れない場合は Demo Mode で起動
npm run db:setup       # SQLite を作成し、キャラクターを投入
npm run dev            # http://localhost:3000
```

| コマンド | 内容 |
| --- | --- |
| `npm run dev` | 開発サーバー |
| `npm run build` / `npm start` | 本番ビルド / 起動 |
| `npm run typecheck` | TypeScript 型チェック |
| `npm test` | Vitest（単体テスト＋SQLite を使った統合テスト。`prisma/test.db` を自動作成） |
| `npm run db:setup` | `prisma db push` + seed |
| `npm run db:reset` | DB を作り直して seed（全データ消去） |
| `npm run voices:catalog` | 家族キャラ用に、Gemini の既製の声30種の見本を作る（最初に1回。下記「家族キャラを使ってみる」） |

## 環境変数（`.env`）

AIは **Gemini** です。OpenAI 互換の `POST {BASE_URL}/chat/completions` をサーバー側から呼び出し、APIキーはブラウザへ送信しません。

| 変数 | 既定値 | 説明 |
| --- | --- | --- |
| `LLM_PROVIDER` | （空） | `demo` にすると、キーがあっても **Demo Mode**（用意した返答）で動く。`GEMINI_API_KEY` がないときも Demo Mode |
| `GEMINI_API_KEY` | （空） | Gemini（Google AI Studio）の APIキー |
| `GEMINI_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta/openai` | Gemini の OpenAI 互換エンドポイント |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | |
| `GEMINI_REASONING_EFFORT` | `minimal` | 思考の量。Gemini 3 系は無効にできないため最小の `minimal`。2.5 系なら `none` で無効化 |
| `DATABASE_URL` | `file:./dev.db` | SQLite（`prisma/` からの相対パス） |

低遅延を優先するため、`reasoning_effort` で思考を最小にしています。会話はストリーミング（SSE）、記憶抽出は JSON モード（`response_format: json_object`）です。JSON モードが 400 で拒否された場合は、指定なしで1回だけ再試行します（出力は zod で検証）。

Gemini で動かす例：

```
GEMINI_API_KEY=xxxxxxxx
```

設定画面と `/api/status` で、接続中のプロバイダーとモデルを確認できます。

`.env` を書き換えずに、起動するときに切り替えることもできます（指定した値が `.env` より優先されます）。

```
npm run dev -- --gemini              # Gemini（会話・家族キャラの声・写真の読み取り）
npm run dev -- --demo                # APIを一切呼ばない（Demo Mode とモック）
npm run dev -- --gemini --mock-family  # 会話は Gemini、家族キャラの声の合成・写真の読み取りはモック（費用を抑える）
npm run dev -- --gemini --family     # 家族キャラ（架け橋型）も有効にする
npm run dev -- --voice-mode replicate  # 家族キャラの声を、近い既製の声ではなく複製でつくる
```

`--provider gemini` や `--gemini true` の書き方も使えます。それ以外の引数は `next dev` に渡ります（例：`-p 3001`）。起動時に、どの設定で動くかを表示します。

## 友人と共有する（公開用の設定）

`ACCESS_CODES` を設定すると「合言葉モード」になり、合言葉を入力した人だけが使えます。設定しない場合は、これまでどおりログインなしの1人用です。

- 合言葉は1人に1つ。`名前=合言葉` をカンマ区切りで並べます（合言葉は8文字以上）。
- 同じ合言葉なら別の端末でも同じ記録を使えます。人ごとに会話・記憶・成長の記録は完全に分かれます。
- 合言葉を `ACCESS_CODES` から消すと、その人のログインはすぐ無効になります（記録はDBに残ります）。
- ログインは署名付きの Cookie（`SESSION_SECRET` で署名、httpOnly）で管理します。APIキーはサーバーの環境変数にだけ置かれ、利用者のブラウザには送られません。
- API利用料を守るため、1人あたり24時間で `DAILY_MESSAGE_LIMIT` 件（既定150件）まで送れます。APIの管理画面でも月の利用上限を設定しておくことをおすすめします。

| 変数 | 説明 |
| --- | --- |
| `ACCESS_CODES` | 例：`たろう=tsumugu-xxxx,はなこ=tsumugu-yyyy` |
| `SESSION_SECRET` | 32文字以上のランダムな文字列（`openssl rand -hex 32`） |
| `DAILY_MESSAGE_LIMIT` | 1人あたり24時間の上限。`0` で無制限 |
| `GUEST_MODE` | `true` にすると合言葉なしで、ブラウザごとに別のゲストとして使える（`SESSION_SECRET` が必要） |
| `DAILY_API_CALL_LIMIT` | アプリ全体で24時間に Gemini を呼ぶ回数の上限。達するとデモモードに切り替わる。空か `0` で無制限 |

### サーバーに置く（Docker）

`Dockerfile` は SQLite を `/data/tsumugu.db` に保存します。**`/data` に永続ボリュームを付けてください**（付けないと再起動のたびにデータが消えます）。起動時にスキーマ反映（データを消さない `prisma db push`）とキャラクターの投入を自動で行います。

```bash
docker build -t tsumugu .
docker run -p 3000:3000 -v tsumugu-data:/data --env-file .env.production tsumugu
```

設定例は `.env.production.example` にあります。Railway / Fly.io / Render など Docker が動き永続ボリュームを付けられるサービスで、そのまま動かせます。

- **Railway の例**：GitHub リポジトリを接続 → Volume を `/data` にマウント → Variables に上の環境変数と APIキーを設定 → Networking で公開URLを発行。
- Vercel などのサーバーレス環境は、SQLite のファイルが保存されないためそのままでは使えません（Postgres への切り替えが必要）。

## Demo Mode

Gemini の APIキーが未設定だと、画面上部と各メッセージに「デモモード」「デモ応答」と表示され、返答は用意された文章になります。記憶抽出も簡易なキーワード判定（記憶画面では「デモ抽出」と表示）に切り替わるため、APIキーなしで「教える → 覚える → 成長画面 → 再訪」の流れを一通り確認できます。

## チャット画面（音声主体）

- 画面中央にキャラクターが立ち、セリフはゲームのような吹き出しに1文ずつ表示されます（タップで次へ）。
- 大きな「話す」ボタンで音声入力 → 聞き取った言葉を確認して「送る」。設定の「話し終わったらすぐ送る」で確認を省略できます。
- キャラクターの声（`speechSynthesis`）は既定でオン。吹き出し1ページずつ読み上げ、読み終わると自動で次のページへ進みます。
- 動きは控えめ：待機中の小さな揺れとまばたき、聞いている時の首かしげ、考え中の「…」、話している時の口パク。`prefers-reduced-motion` では停止します。
- 文字入力は「文字で書く」、これまでのやり取りはヘッダーの「記録」から見られます。

## 体験の流れと確認方法

1. 受付に「ユウタと話したい」と伝え、取り次ぎのあとユウタに話しかける（Scenario 1）
2. 「肉じゃがは煮崩れしないように触りすぎない方がいいんだよ」のように教える → 返答の下に「ユウタが覚えました」と表示（Scenario 2）
3. 「これまでの歩み」に教わったこと・タイムライン・次に整理する予定が表示される（Scenario 3）
4. 1日後（`FOLLOW_UP_DELAY_DAYS`）にチャットを開くと、料理ノートが更新され、ユウタから話しかけてくる（Scenario 4）
   - 待たずに確認する場合：**設定 → 開発用ツール →「予定中の出来事を今すぐ有効にする」**（開発環境のみ）
5. 誠さんと話しても、ユウタとの履歴・記憶は混ざらない（Scenario 5）
6. ユウタの「歩み」で記憶を削除すると、以後の会話のプロンプトに使われない（Scenario 6）

Scenario 2〜6 は `src/lib/scenario.test.ts` で自動テストしています。

## 家族キャラ（架け橋型）

`FAMILY_BRIDGE_ENABLED=true` のときだけ有効です。オフのときは家族用のページ・API はすべて 404 になり、既存の動作は変わりません。家族の声・見た目・人となりをもとに「村の○○」というAIのキャラクターをつくります。本物の家族の代わりではなく、本人と本物の家族をつなぐための機能です。

- **入口**：設定 →「家族のキャラクター（家族の方向け）」（`/family`）。いまは本人の端末で家族が操作する前提です。
- **セットアップ（約10分）**：説明と同意（18歳以上、声・見た目・人となりを個別に）→ AIの聞き手とのインタビュー（同意文の読み上げ → 写真2枚 → 質問）→ 確認・試聴 →「公開」。インタビューで取れなかったもの（声の素材が足りない、写真をあとにした など）だけ、インタビューのあとに個別の手順（同意文の録音・声の収録・写真）で集めます。公開するまで本人には見えません。
- **インタビュー**：AIの聞き手が端末の標準の声で質問し、家族は声で答えます（聞き取った文字は送る前に直せます。文字入力も可）。答えは家族の言葉のまま保存し、モデルは短い相槌と、1項目につき1回までの深掘りだけを作ります。「飛ばして」などはキーワードで判定し、呼び方の2問は飛ばせません。APIキーがないときは固定の相槌で進みます。答えは1問ごとに保存するので、途中から再開できます。
- **キャラの声（既定：近い既製の声を選ぶ）**：インタビューの答えの声を端末の中で測り（高さ・抑揚の幅・明るさ・話す速さ）、その数値だけをサーバーに送ります。Gemini TTS の既製の声30種から近い3つを出し、家族が見本を聞いて1つ選びます。以後、そのキャラはずっとその声で話します。録音は送らず保存もしないので、同意文の読み上げも要りません。本人の声そのものではありません。見本は `public/voice-samples/` に入っています（作り直すときは `npm run voices:catalog`）。`FAMILY_VOICE_MODE=replicate`（または `npm run dev -- --voice-mode replicate`）にすると、従来の Gemini の声の複製になります。
- **見た目**：村のキャラと家族キャラは、どちらも [Avataaars](https://avataaars.com/)（Pablo Stanley、個人・商用とも無料）を [DiceBear](https://www.dicebear.com/)（MIT）で描きます。部品は髪型・帽子・髪の色・肌・目・まゆ・口・眼鏡・ひげ・服・服の色・帽子の色です。まばたきと口の動きは、同じ顔の「目を閉じた絵」「口を開け閉めした絵」を重ねて切り替えます。写真からはこの部品の選択だけを推定し、顔の画像は作りません。推定のときは、部品ごとの絵を並べた一覧画像（`src/lib/family/avatar-sheets.ts` がその場で作る PNG）も Gemini に送り、名前ではなく絵と写真を見比べて選ばせます。家族は確認画面で直せます。最初の自作パーツで保存したアバターは、読み込み時に近い部品へ変換します。
- **インタビュー中の声と写真**：同意の範囲だけを集めます。声は、match のときは上のとおり端末の中で測るだけです。replicate のときは、最初に同意文を読んでもらい、答えている間の声も端末内で録音します。話している部分をつなげた10〜30秒を最後に聞き直してもらい、「使う」を選んだときだけ送ります（使わない・足りない・ブラウザがマイクを音声認識と共有できず無音になった場合は、あとで短い文を読んで録ります）。見た目に同意したときは、聞き手の声かけでカメラから正面と少し横向きの2枚を撮り、確かめてから送ります。カメラは撮る間だけ使います。
- **会話**：返答は1文ずつガードレールを通します（約束の表現・罪悪感の表現は作り直すか「本物の○○に伝えようか？」に言い換える）。「本物？」と聞かれたら、モデルを通さず固定の文で「AIの○○だよ」と答えます。
- **声**：選んだ既製の声（replicate のときは複製した声）で1文ずつ合成し、順番どおりに再生します（`cascade` 方式）。合成するのはサーバーが生成した文だけで、任意の文を家族の声で読ませる API はありません。声がない・モックのときは端末の標準の声で話します。
- **伝言**：家族キャラが教わったことを覚えたら、「『…』って、本物の○○にも伝えていい？」と聞きます。本人が声かボタンで許可したときだけ家族向けページに届きます。断った下書きはすぐ削除し、同じ話は二度と持ち出しません。家族の返事（肉声の録音）は合成せずそのまま再生し、「本人の声」と色・アイコンで区別します。
- **家族向けページ**：伝言への返事、近況アップデート（更新案を確認してから反映）、設定の修正、お休み、声・見た目の同意の撤回、全削除。全削除では Gemini 側に保存された声も API で削除し、監査ログには「いつ・誰が」だけを残します。本人には「村から引っ越した」とだけ一度伝えます。
- **計測**：家族キャラの1ターンごとに、最初の音までの時間・全体の時間・合成した秒数をログ（`[voice-turn]`）と `VoiceTurnMetric` に記録します。今月の集計は `GET /api/family/metrics` で見られます。

### 家族キャラを使ってみる

**1. 準備（最初に1回）**

```bash
npm install
npm run db:setup                 # 既存の DB にもデータを消さずにテーブルを追加
```

`.env` に Gemini のキーを入れます（`GEMINI_API_KEY=...`）。キャラの声の候補になる既製の声30種の見本は `public/voice-samples/` に入っています。作り直すときは次を実行します。

```bash
npm run voices:catalog
```

- `public/voice-samples/` に `<声の名前>.wav` と `catalog.json` ができます（リポジトリに含めています）。
- 1分あたりの回数制限（Tier 1 では TTS が 10回/分）に合わせて間隔を空けて呼び、429 が返ったら指示された秒数だけ待って再試行します。30種で4分ほどかかります。
- 途中で失敗しても、もう一度実行すれば足りない声だけを作ります。`-- --only Kore,Puck` で指定した声だけ、`-- --force` で全部作り直し、`VOICE_CATALOG_RPM=5` で間隔を広げられます。

**2. 起動**

```bash
npm run dev -- --gemini --family                 # 本番どおり（Gemini を使う）
npm run dev -- --gemini --mock-family --family   # 画面の流れだけ確認（声の合成・写真の読み取りはしない）
```

起動時に「声の方式」が表示されます。「※見本なし」と出たら 1. の `npm run voices:catalog` を実行してください。マイクとカメラを使うので、パソコンの Chrome で `http://localhost:3000` を開きます（スマホで試すときは https が必要です。ngrok などのトンネルを使ってください）。

**3. セットアップ（家族が操作）**

1. `/family` で家族を追加する
2. 説明を読み、声・見た目・人となりのうち使ってよいものを選んで同意する
3. 「インタビューを始める」：聞き手（AI）の声かけで写真を2枚撮り（「写真はあとにする」も可）、質問に声で答える。聞き取った文字は送る前に直せる
4. 質問のあと、答えの声に近い声が3つ出るので、見本を聞いて「この声にする」を選ぶ。選ばずに進むこともできる
5. インタビューで足りなかったもの（声・写真）だけ、個別の手順が出る。声は「声は使わずに進む」で飛ばせる（端末の標準の声で話す）
6. 確認画面で、設定・見た目（部品ごとに変更できる）を直し、試聴してから「公開」

**4. 本人の画面で話す**

公開すると、本人の村に「村の○○」が現れ、選んだ声と見た目で話します。家族向けページ（`/family`）では、伝言への返事・近況アップデート・お休み・同意の撤回・削除ができます。

**うまくいかないとき**

| 症状 | 対処 |
| --- | --- |
| 「声の見本がまだ用意されていません」 | `npm run voices:catalog` を実行（足りない声だけ作り直します） |
| 「答えの声をうまく測れなかった」 | 答えが短いか、ブラウザがマイクを音声認識と同時に使えていません。あとの「短い文を読む」画面で選べます |
| 見た目が全員同じ | `--mock-family` で起動していると写真を読み取りません |
| 会話の途中で声が端末の声に変わる | TTS の回数制限（Tier 1 で 10回/分）。1文ずつ合成するため、続けて話すと上限に達します。AI Studio で Tier を上げてください |
| マイク・カメラが使えない | アドレスバーの鍵マークから許可。`localhost` か https で開いているか確認 |

| 変数 | 既定値 | 説明 |
| --- | --- | --- |
| `FAMILY_BRIDGE_ENABLED` | `false` | 機能の有効化 |
| `STORAGE_DIR` | `storage` | 録音・写真の保存先（Docker では `/data/storage`）。Git の管理外 |
| `FAMILY_VOICE_PROVIDER` / `FAMILY_AVATAR_PROVIDER` | （空） | `gemini` または `mock`。空なら `GEMINI_API_KEY` があれば gemini |
| `GEMINI_TTS_MODEL` / `GEMINI_TTS_MODEL_FLASH` | `gemini-3.8-flash-lite-tts` / `gemini-3.8-flash-tts` | 既定は Lite。キャラごとに Flash へ切り替え可能 |
| `GEMINI_PERSONA_MODEL` | （空） | キャラ設定の構造化に使う Gemini のモデル（空なら `GEMINI_MODEL`） |
| `GEMINI_VISION_MODEL` | （空） | 写真からパーツを推定するモデル（空なら `GEMINI_MODEL`） |
| `FAMILY_VOICE_MODE` | `match` | `match`：近い既製の声を選ぶ（録音は送らない）。`replicate`：Gemini で声を複製する |
| `VOICE_CATALOG_RPM` | `9` | `npm run voices:catalog` が1分あたりに呼ぶ回数の上限 |
| `VOICE_STORE_MODE` | `stored` | `stored`：Google 側に1年保存し、手元の録音は即削除。`stateless`：7日で失効する鍵を使い、録音は手元に残す |
| `PHOTO_RETENTION_HOURS` | `0` | 特徴を推定したあと写真を残す時間（0 は即削除） |
| `CONVERSATION_ENGINE` | `cascade` | `live` は未対応で、指定しても `cascade` で動きます（下記） |
| `FAMILY_UPDATE_PROMPT_DAYS` | `7` | 家族向けページで近況をやさしく促す間隔（0 で促さない） |

Gemini の Voices API と Interactions API の形式は、2026-11-18 に公式ドキュメント（voice-replication / api-reference/voices）で確認しました。同意文は `src/config/family/consent.ts`、インタビューの質問は `src/config/family/interview.ts` にあります。

**`live` モードについて**：公式ドキュメントでは、複製した声が Live API で使えるかを確認できませんでした（Vertex AI では許可リストへの登録が必要との報告もあります）。そのため `ConversationEngine` の切り替え口（`src/lib/family/adapters/engine.ts`）だけを用意し、実装は許可リストに登録できてから行います。

既存の DB に新しいテーブルを追加するには、`npm run db:setup`（データを消さない `prisma db push`）を実行してください。

## フォルダ構成

```
tsumugu
├── prisma/
│   ├── schema.prisma        # User / Character / Conversation / Message / Memory / Relationship
│   │                        # CharacterKnowledge / CharacterEvent / ApiUsageLog
│   └── seed.ts              # ローカルユーザーと3キャラクターを投入
└── src/
    ├── app/
    │   ├── page.tsx                      # 受付
    │   ├── history/                      # 最近話した相手
    │   ├── chat/[characterId]/           # チャット
    │   ├── characters/[characterId]/     # これまでの歩み・記憶の管理
    │   ├── settings/                     # 音声・データ管理・開発用ツール
    │   └── api/
    │       ├── chat/route.ts             # 会話（SSEストリーミング）＋記憶抽出
    │       ├── chat/open/route.ts        # チャットを開いた時の期限イベント配信
    │       ├── conversations/[id]/       # 履歴取得 / finalize（離脱時の記憶抽出）
    │       ├── memories/                 # 記憶の一覧・追加・編集・削除
    │       ├── export, data              # エクスポート / 削除
    │       └── status, dev/fast-forward
    ├── components/                       # UI（shadcn/ui 形式の ui/ を含む）
    ├── hooks/                            # Web Speech API, localStorage 設定
    └── lib/
        ├── personas.ts      # Persona Engine：キャラクター定義（seed 元）
        ├── prompt.ts        # System prompt の動的構築
        ├── context.ts       # 1リクエスト分のコンテキスト組み立て
        ├── llm.ts           # LLM クライアント（Gemini、server-only、タイムアウト・エラー処理）
        ├── memory/          # Memory Engine：抽出(zod検証) / 検索 / 抽出タイミング
        ├── learning.ts      # 抽出結果 → 記憶・知識・タイムライン・フォローアップ
        ├── relationship.ts  # Relationship Engine
        ├── events.ts        # Event Engine（期限到来イベントの配信）
        └── demo.ts          # Demo Mode の応答・簡易抽出
```

## 設計メモ

- **毎リクエストのコンテキスト**：Persona → 関係性の状態 → 教わった知識 → 関連する長期記憶（最大8件）→ 直近12件の履歴 → 現在のメッセージ。全履歴は送りません。
- **記憶抽出**：教えている発言・長めの発言があった時、未抽出ターンが3回たまった時、チャット離脱時（`sendBeacon`）に実行。出力は zod で項目ごとに検証し、不正な項目は破棄します。
- **事実と推測の区別**：`source: "ai_inference"` の記憶は `isConfirmed=false` で保存され、ユーザーが「歩み」の記憶欄で「正しい」を押すまで会話に使われません。
- **記憶検索**：漢字・カタカナのバイグラム＋キーワード一致＋重要度＋新しさのスコア。`MemoryRetriever` インターフェースでベクトル検索に差し替え可能です。
- **関係性**：会話回数だけでは段階が上がらず、教えた知識・共有した出来事・日をまたいだ継続が必要です。UIでは数値を出さず「先生として頼りにしている」などの言葉で表示します。
- **誠実さ**：「料理ノート」はアプリ内の知識記録そのものなので、整理したことは事実として話せます。現実の行動（料理した、出かけた等）は事実として語らないようプロンプトで制約し、物語内の出来事には「物語の中の出来事」と表示します。
- **プライバシー**：データはローカルの SQLite のみに保存。返答生成時に必要な部分だけ Gemini の API に送信されます。設定画面から JSON エクスポートと削除ができます。
- **トークン使用量**：`ApiUsageLog` テーブルに用途（chat / extraction / opening）別に記録します。

## 制限事項

- 認証は合言葉方式のみ（パスワード再設定やアカウント登録画面はなし）。合言葉の追加・削除はサーバーの環境変数で行います。
- SQLite を1台のサーバーで使う前提のため、複数台への水平スケールには Postgres への切り替えが必要です。
- 音声入力は Web Speech API 対応ブラウザ（Chrome、Safari など）のみ。読み上げの自然さはブラウザ依存です。
- フォローアップイベントは「ノートに整理」の1種類のみ。バックグラウンドジョブはなく、チャットを開いた時に判定します。
- 記憶の重複判定は単純な類似度で、言い換えは別の記憶として残ることがあります。
- アバターは仮のプレースホルダーです。
