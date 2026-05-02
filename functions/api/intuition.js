const MAX_IMAGE_CHARS = 7_500_000;
const DEFAULT_MODEL = 'gpt-4.1-mini';

export async function onRequestPost(context) {
  const { request } = context;

  try {
    const apiKey = readApiKey(request);
    if (!apiKey) {
      return json({ error: { message: 'OpenAI API key is required.' } }, 400);
    }

    const payload = await request.json();
    const image = typeof payload.image === 'string' ? payload.image : '';
    const model = typeof payload.model === 'string' && payload.model.trim() ? payload.model.trim() : DEFAULT_MODEL;

    if (!/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(image)) {
      return json({ error: { message: 'A valid image data URL is required.' } }, 400);
    }
    if (image.length > MAX_IMAGE_CHARS) {
      return json({ error: { message: 'Image is too large. Please use a smaller frame.' } }, 413);
    }

    const upstream = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(buildOpenAIBody(image, model))
    });

    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      }
    });
  } catch (error) {
    return json({ error: { message: error && error.message ? error.message : 'Server error.' } }, 500);
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204 });
}

function readApiKey(request) {
  const direct = request.headers.get('X-OpenAI-API-Key');
  if (direct) return direct.trim();
  const auth = request.headers.get('Authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return '';
}

function buildOpenAIBody(imageDataUrl, model) {
  return {
    model,
    input: [
      {
        role: 'user',
        content: [
          {
            type: 'input_text',
            text: 'この画像に対して、アプリ「AIのひとりごと」の字幕を1組だけ作ってください。必ずJSONだけで返してください。'
          },
          {
            type: 'input_image',
            image_url: imageDataUrl,
            detail: 'low'
          }
        ]
      }
    ],
    instructions: getSubtitleInstructions(),
    temperature: 0.92,
    max_output_tokens: 220
  };
}

function getSubtitleInstructions() {
  return [
    'あなたは実験的カメラアプリ「AIのひとりごと」の字幕作家です。',
    '画像に写っているものをそのまま説明するのではなく、その瞬間の気配、ズレ、小さな事件、少し気になる関係を拾ってください。',
    'トーンは「ちょっとユニークで詩的」。ただし難解にしすぎない。普通の出来事を少しだけ変な角度から見る。',
    'きれいな詩や単なる名詞句に寄りすぎない。少しだけ変な判断、制度、契約、方針、警告、違和感を混ぜるとよい。',
    '対象の説明で終わらせず、「何かが起きた」「何かが少しずれている」という内語にする。',
    '英語は3〜8語程度の短い思考断片。できれば小文字中心。',
    '日本語は英語の直訳ではなく、柔らかい伴走字幕。短く、読める日本語にする。',
    'たまに、法的・政治的・システム警告的な少し大げさな言い方を、小さな私的場面に当ててもよい。ただし毎回やりすぎない。',
    '人物の身元、年齢、職業、人種、宗教、健康状態などのセンシティブな推測や断定は避ける。必要なら「誰か」「人影」程度にする。',
    '恐怖・暴力・性的な方向へ過度に寄せない。',
    '出力はJSONのみ。説明文、Markdown、コードブロックは禁止。',
    '形式: {"en":"...","ja":"..."}'
  ].join('\n');
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}
