# KamabeSpace

配布物の公開、コメント、マイページを備えた静的サイトです。[公開サイト](https://kamanbeeee.github.io/KamabeSpace/)は GitHub Pages で配信しています。アカウント、コメント、ファイル、ダウンロード数は Supabase に保存します。

## できること

- サイト管理者だけが配布物を追加・編集・削除し、ファイル、一覧用サムネイル、説明用画像・動画をアップロードできます。説明用の画像と動画は Markdown の好きな位置へ挿入できます。
- 訪問者はカード全体を押して配布物の詳細を開き、説明や画像を確認してダウンロードできます。詳細を開くと配布物ごとのURLになり、URLから直接詳細を開けます。閲覧数は同じブラウザでは配布物ごとに初回だけ増えます。ブラウザの保存データを消した場合や別のブラウザ・端末から開いた場合は、新しい閲覧として数えます。ダウンロード数はボタンを押した回数を表示します。
- メールアドレスとパスワードで登録した人は、名前、アイコン、Discord・GitHub・X・YouTube のリンクをマイページに設定できます。
- ログインした人はコメントを投稿・編集・削除できます。管理者はすべてのコメントを編集・削除できます。
- ログインなしのコメントでは名前を省略できます。その場合は「匿名さん」と表示します。ゲストコメントの編集用の鍵は投稿したブラウザに保存されます。ブラウザのデータを消すと編集・削除はできなくなります。
- 配布物とコメントには、ログインなしでも絵文字リアクションを付けられます。同じ絵文字をもう一度押すと取り消せます。ゲストの識別子はブラウザに保存されるため、保存データを消した場合や別の端末では別の訪問者として扱われます。

## Supabase の設定

1. [Supabase](https://supabase.com/dashboard) でプロジェクトを作成します。
2. **SQL Editor** で [supabase-setup.sql](./supabase-setup.sql) の内容を一度実行します。テーブル、権限設定、公開用ファイル保存先が作られます。
3. **Project Settings → API Keys** から Project URL と **publishable key** を確認し、[supabase-config.js](./supabase-config.js) に設定します。`secret key` または `service_role` key はサイトのファイルに入れないでください。
4. **Authentication → URL Configuration** で公開予定のサイトURLを **Site URL** と **Redirect URLs** に登録します。ローカル確認には `http://localhost:8000` も Redirect URLs に追加します。
5. サイトの「新規登録」から自分のメールアドレスで登録します。確認メールが届く設定なら、メール内のリンクを開きます。
6. **Authentication → Users** で自分のユーザーID（UID）を確認します。**SQL Editor** で次を実行して管理者に設定します。`UID` は実際の値に置き換えます。

```sql
insert into public.site_admin (user_id) values ('UID');
```

`site_admin` は1行しか登録できません。ほかのアカウントが配布物を追加・編集することは、画面だけでなくデータベースの権限設定でも禁止されています。

既存のデータベースにダウンロード数を追加する場合は、[supabase-download-count.sql](./supabase-download-count.sql) を SQL Editor で一度実行します。
既存のデータベースに紹介画像と Markdown 説明を追加する場合は、[supabase-images-markdown.sql](./supabase-images-markdown.sql) を SQL Editor で一度実行します。サムネイルを分けて画像の枚数制限を解除する場合は、[supabase-separate-images.sql](./supabase-separate-images.sql) を一度実行します。
既存のデータベースに閲覧数を追加する場合は、[supabase-view-count.sql](./supabase-view-count.sql) を SQL Editor で一度実行します。説明用動画を追加する場合は、[supabase-videos.sql](./supabase-videos.sql) を一度実行します。絵文字リアクションを使うには、[supabase-reactions.sql](./supabase-reactions.sql) を SQL Editor で一度実行します。

## 配布物の追加

管理者でログインすると、ページに「配布物の管理」が表示されます。名前とカテゴリを入力し、ファイルを選んで保存します。一覧用のサムネイルは専用の欄で設定します。説明の途中に画像や動画を入れるには、説明欄で挿入したい位置を選び、画像か動画を選んで「説明に挿入」を押します。画像は `![画像](URL)`、動画は `![動画](URL)` として挿入され、プレビューで位置を確認できます。どちらも何度か選んで追加できます。リンクは `[表示名](https://example.com)` と書くと、URLを隠して表示できます。外部のダウンロードURLを登録することもできます。編集ボタンから名前や説明、ファイルを変更できます。削除すると、その配布物のコメントとサイトにアップロードしたファイルも削除されます。

Supabase の無料枠では、保存容量は 1 GB、1ファイルの最大サイズは 50 MB です。大きなファイルには GitHub Releases などの外部URLを使えます。

## ローカルで確認

このフォルダで `python -m http.server 8000` を実行し、`http://localhost:8000` を開きます。Supabase の設定前でも画面の見た目は確認できますが、ログイン・コメント・アップロードは設定後に動作します。

## GitHub Pages で公開

GitHub にこのフォルダをリポジトリとして登録し、**Settings → Pages** で **Deploy from a branch** を選び、対象ブランチの **/(root)** を指定します。公開URLを Supabase の **Authentication → URL Configuration** に登録してください。

`data.js` は Supabase 接続前の表示用データです。Supabase を設定すると、配布物はデータベースから読み込まれ、管理画面で更新できます。

`404.html` は、配布物のURLへ直接アクセスしたときに一覧ページへ渡し、同じ詳細画面を開くために使います。GitHub Pages の公開ルートに `index.html` と一緒に置いてください。
