# AIのひとりごと

カメラで撮った瞬間に、AIが画像を説明するのではなく、  
少しだけ変な「内側の字幕」を重ねるPWAです。

日常の写真に、AIのひとりごとのような短い英語と日本語の字幕を付けます。

## Live Demo

https://ai-no-hitorigoto.pages.dev

## Concept

普通の画像認識アプリは、写真に写っているものを説明します。

**AIのひとりごと** は、説明ではなく、  
その場に漂っている気配、違和感、小さな事件、少し変な関係性を拾います。

たとえば、ただ「猫が椅子に座っている」と言う代わりに、

> the chair was not meant for royalty  
> 椅子は王様用ではないはずなのに

のような、AIの内側から漏れたような字幕を生成します。

## Features

- カメラ撮影に対応
- 画像選択に対応
- シャッターを押した時だけAIに送信
- 英語 + 日本語の字幕を生成
- `RELOAD` で同じ画像のまま字幕だけ再生成
- 正方形プレビュー
- 正方形JPEG保存
- 保存画像に「AIのひとりごと」のタイトルを合成
- PWA対応
- パスワード不要
- 各ユーザーが自分の OpenAI API Key を入力して使う方式

## API Key

このアプリは、利用者自身の OpenAI API Key を入力して使います。

初期状態ではAPIキーは保存されません。  
「この端末にAPIキーを保存する」をONにした場合のみ、ブラウザ内に保存します。

## How to Use

1. アプリを開く
2. OpenAI API Key を入力
3. 必要なら「この端末にAPIキーを保存する」をON
4. `START`
5. カメラで撮影、または `PICK` で画像を選択
6. 字幕が生成される
7. 気に入らなければ `RELOAD`
8. `SAVE` で画像保存

```md
![screenshot1](./screenshot1.png)
![screenshot2](./screenshot2.png)
![screenshot3](./screenshot3.png)

```
