(() => {
  'use strict';

  const APP_NAME = 'AIのひとりごと';
  const MODEL = 'gpt-6-luna';
  const STORAGE_KEY = 'ai-no-hitorigoto.openai-key';
  const DB_NAME = 'ai-no-hitorigoto-store';
  const DB_STORE = 'settings';
  const USE_PROXY_FIRST = true;

  const $ = (id) => document.getElementById(id);

  const els = {
    setupScreen: $('setupScreen'),
    cameraScreen: $('cameraScreen'),
    apiKeyInput: $('apiKeyInput'),
    saveKeyCheck: $('saveKeyCheck'),
    toggleKeyBtn: $('toggleKeyBtn'),
    startBtn: $('startBtn'),
    clearKeyBtn: $('clearKeyBtn'),
    backBtn: $('backBtn'),
    switchCameraBtn: $('switchCameraBtn'),
    reloadBtn: $('reloadBtn'),
    pickBtn: $('pickBtn'),
    fileInput: $('fileInput'),
    video: $('video'),
    stillImage: $('stillImage'),
    subtitleLayer: $('subtitleLayer'),
    subtitleEn: $('subtitleEn'),
    subtitleJa: $('subtitleJa'),
    loadingLayer: $('loadingLayer'),
    loadingText: $('loadingText'),
    errorBox: $('errorBox'),
    retakeBtn: $('retakeBtn'),
    shutterBtn: $('shutterBtn'),
    saveBtn: $('saveBtn'),
    captureCanvas: $('captureCanvas'),
    exportCanvas: $('exportCanvas')
  };

  let apiKey = '';
  let stream = null;
  let facingMode = 'environment';
  let capturedDataUrl = '';
  let lastSubtitle = null;
  let busy = false;
  let currentMode = 'live'; // live | still

  // Avoid racing an asynchronous legacy key migration with the user's edits.
  const keyControls=[els.apiKeyInput,els.saveKeyCheck,els.clearKeyBtn,els.startBtn];
  keyControls.forEach(el=>el.disabled=true);
  void loadStoredApiKey().finally(()=>keyControls.forEach(el=>el.disabled=false));

  els.apiKeyInput.addEventListener('input', () => {
    apiKey = els.apiKeyInput.value.trim();
    // Do not persist partial API keys while the user types.
  });

  els.saveKeyCheck.addEventListener('change', async () => {
    if (els.saveKeyCheck.checked) {
      const ok = await saveApiKeyNow(true);
      if (ok) showSetupMessage('APIキーを保存しました。');
    } else {
      const ok=await removeStoredApiKey();
      showSetupMessage(ok?'APIキー保存をOFFにしました。':'旧保存領域の削除を確認できません。');
    }
  });

  els.toggleKeyBtn.addEventListener('click', () => {
    const isPassword = els.apiKeyInput.type === 'password';
    els.apiKeyInput.type = isPassword ? 'text' : 'password';
    els.toggleKeyBtn.textContent = isPassword ? 'HIDE' : 'SHOW';
  });

  els.clearKeyBtn.addEventListener('click', async () => {
    apiKey = '';
    els.apiKeyInput.value = '';
    els.saveKeyCheck.checked = false;
    const ok=await removeStoredApiKey();
    showSetupMessage(ok?'保存されたAPIキーを削除しました。':'保存領域の削除を確認できません。');
  });

  els.startBtn.addEventListener('click', async () => {
    const key = els.apiKeyInput.value.trim();
    if (!key) {
      showSetupMessage('OpenAI API Key を入力してください。');
      return;
    }
    apiKey = key;
    if (els.saveKeyCheck.checked) {
      if (!(await saveApiKeyNow(true))) return;
    } else {
      await removeStoredApiKey();
    }
    await openCameraScreen();
  });

  els.backBtn.addEventListener('click', async () => {
    await stopCamera();
    els.cameraScreen.classList.add('hidden');
    els.setupScreen.classList.remove('hidden');
  });

  els.switchCameraBtn.addEventListener('click', async () => {
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    await startCamera();
  });

  els.reloadBtn.addEventListener('click', async () => {
    if (busy) return;
    await reloadSubtitle();
  });

  els.pickBtn.addEventListener('click', () => {
    if (busy) return;
    els.fileInput.click();
  });

  els.fileInput.addEventListener('change', async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if(file.size>32*1024*1024){showError('画像は32MB以下を選んでください。');els.fileInput.value='';return;}
    try {
      await pickAndThink(file);
    } finally {
      els.fileInput.value = '';
    }
  });

  els.retakeBtn.addEventListener('click', () => {
    clearCaptureState();
  });

  els.shutterBtn.addEventListener('click', async () => {
    if (busy) return;
    await captureAndThink();
  });

  els.saveBtn.addEventListener('click', async () => {
    if (!capturedDataUrl || !lastSubtitle) return;
    await exportImage();
  });

  window.addEventListener('pagehide', stopCamera);
  if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js?v=2',{updateViaCache:'none'}).catch(()=>{});

  async function openCameraScreen() {
    els.setupScreen.classList.add('hidden');
    els.cameraScreen.classList.remove('hidden');
    clearError();
    clearCaptureState();
    await startCamera();
  }

  async function startCamera() {
    clearError();
    await stopCamera();
    try {
      const constraints = {
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        },
        audio: false
      };
      stream = await navigator.mediaDevices.getUserMedia(constraints);
      els.video.srcObject = stream;
      await els.video.play();
    } catch (err) {
      showError('カメラを起動できませんでした。ブラウザのカメラ許可、またはHTTPSで開いているか確認してください。');
      console.warn('Operation failed.');
    }
  }

  async function stopCamera() {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    if (els.video) els.video.srcObject = null;
  }

  function clearCaptureState() {
    currentMode = 'live';
    capturedDataUrl = '';
    lastSubtitle = null;
    els.stillImage.removeAttribute('src');
    els.stillImage.classList.add('hidden');
    els.subtitleLayer.classList.add('hidden');
    els.subtitleEn.textContent = '';
    els.subtitleJa.textContent = '';
    els.saveBtn.disabled = true;
    els.reloadBtn.disabled = true;
    clearError();
  }

  async function captureAndThink() {
    if (!els.video.videoWidth || !els.video.videoHeight) {
      showError('カメラ映像の準備がまだできていません。少し待ってからもう一度押してください。');
      return;
    }

    clearError();
    setBusy(true, 'AIがひとりごとを探しています');

    try {
      capturedDataUrl = captureVideoFrameSquare(1280, 0.84);
      currentMode = 'still';
      els.stillImage.src = capturedDataUrl;
      els.stillImage.classList.remove('hidden');
      els.saveBtn.disabled = true;

      const subtitle = await requestSubtitle(capturedDataUrl);
      lastSubtitle = normalizeSubtitle(subtitle);
      showSubtitle(lastSubtitle);
      els.reloadBtn.disabled = false;
      els.saveBtn.disabled = false;
    } catch (err) {
      console.warn('Operation failed.');
      clearCaptureState();
      showError(humanizeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function pickAndThink(file) {
    clearError();
    setBusy(true, '画像を読み込んでいます');

    try {
      const dataUrl = await readFileAsDataURL(file);
      capturedDataUrl = await imageToSquareDataUrl(dataUrl, 1280, 0.84);
      currentMode = 'still';
      els.stillImage.src = capturedDataUrl;
      els.stillImage.classList.remove('hidden');
      els.saveBtn.disabled = true;
      setBusy(true, 'AIがひとりごとを探しています');

      const subtitle = await requestSubtitle(capturedDataUrl);
      lastSubtitle = normalizeSubtitle(subtitle);
      showSubtitle(lastSubtitle);
      els.reloadBtn.disabled = false;
      els.saveBtn.disabled = false;
    } catch (err) {
      console.warn('Operation failed.');
      clearCaptureState();
      showError(humanizeError(err));
    } finally {
      setBusy(false);
    }
  }

  function captureVideoFrameSquare(size = 1280, quality = 0.84) {
    const video = els.video;
    const srcW = video.videoWidth;
    const srcH = video.videoHeight;
    const side = Math.min(srcW, srcH);
    const sx = Math.round((srcW - side) / 2);
    const sy = Math.round((srcH - side) / 2);
    const canvas = els.captureCanvas;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', quality);
  }

  async function imageToSquareDataUrl(src, size = 1280, quality = 0.84) {
    const img = await loadImage(src);
    const side = Math.min(img.width, img.height);
    const sx = Math.round((img.width - side) / 2);
    const sy = Math.round((img.height - side) / 2);
    const canvas = els.captureCanvas;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', quality);
  }

  async function reloadSubtitle() {
    if (!capturedDataUrl) {
      showError('先に撮影、または画像選択してください。');
      return;
    }

    clearError();
    setBusy(true, '別のひとりごとを探しています');

    try {
      const subtitle = await requestSubtitle(capturedDataUrl);
      lastSubtitle = normalizeSubtitle(subtitle);
      showSubtitle(lastSubtitle);
      els.reloadBtn.disabled = false;
      els.saveBtn.disabled = false;
    } catch (err) {
      console.warn('Operation failed.');
      showError(humanizeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function requestSubtitle(imageDataUrl) {
    if (!apiKey) throw new Error('NO_API_KEY');

    if (USE_PROXY_FIRST) {
      try {
        return await requestViaProxy(imageDataUrl);
      } catch (proxyError) {
        if (!shouldFallbackDirect(proxyError)) throw proxyError;
        return await requestDirect(imageDataUrl);
      }
    }
    return requestDirect(imageDataUrl);
  }

  async function requestViaProxy(imageDataUrl) {
    const res = await fetch(new URL('./api/intuition', location.href).href, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(90000),
      headers: {
        'Content-Type': 'application/json',
        'X-OpenAI-API-Key': apiKey
      },
      body: JSON.stringify({ image: imageDataUrl, model: MODEL })
    });
    if (!res.ok) {
      const err = new Error(`Proxy request failed: ${res.status}`);
      err.status = res.status;
      err.source = 'proxy';
      throw err;
    }
    return parseOpenAIResponse(await res.text());
  }

  async function requestDirect(imageDataUrl) {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(90000),
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify(buildOpenAIBody(imageDataUrl, MODEL))
    });
    if (!res.ok) {
      const err = new Error(`OpenAI request failed: ${res.status}`);
      err.status = res.status;
      err.source = 'direct';
      throw err;
    }
    return parseOpenAIResponse(await res.text());
  }

  function shouldFallbackDirect(err) {
    return err && err.source === 'proxy' && (err.status === 404 || err.status === 405 || err.status === 501);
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
              text: `この画像に対して、アプリ「${APP_NAME}」の字幕を1組だけ作ってください。必ずJSONだけで返してください。`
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
      store: false,
      reasoning: { effort: 'none' },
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

  function parseOpenAIResponse(rawText) {
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      return parseSubtitleJson(rawText);
    }

    if (data.error) {
      throw new Error('EMPTY_RESPONSE');
    }

    const outputText = data.output_text || extractOutputText(data);
    return parseSubtitleJson(outputText);
  }

  function extractOutputText(data) {
    const parts = [];
    if (Array.isArray(data.output)) {
      for (const item of data.output) {
        if (Array.isArray(item.content)) {
          for (const content of item.content) {
            if (typeof content.text === 'string') parts.push(content.text);
            if (typeof content.output_text === 'string') parts.push(content.output_text);
          }
        }
      }
    }
    return parts.join('\n').trim();
  }

  function parseSubtitleJson(text) {
    if (!text) throw new Error('EMPTY_RESPONSE');
    const cleaned = String(text)
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/i, '')
      .trim();

    let jsonText = cleaned;
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) jsonText = match[0];

    try {
      return JSON.parse(jsonText);
    } catch {
      const lines = cleaned.split(/\n+/).map((s) => s.trim()).filter(Boolean);
      if (lines.length >= 2) return { en: lines[0], ja: lines[1] };
      throw new Error('PARSE_FAILED');
    }
  }

  function normalizeSubtitle(value) {
    const en = cleanLine(value && value.en, 'something noticed the room');
    const ja = cleanLine(value && value.ja, '部屋が少しだけ気づいた');
    return { en, ja };
  }

  function cleanLine(value, fallback) {
    return String(value || fallback)
      .replace(/[\r\n]+/g, ' ')
      .replace(/^[-–—•\s]+/, '')
      .replace(/^['"]|['"]$/g, '')
      .trim()
      .slice(0, 80);
  }

  function showSubtitle(subtitle) {
    els.subtitleEn.textContent = subtitle.en;
    els.subtitleJa.textContent = subtitle.ja;
    els.subtitleLayer.classList.remove('hidden');
  }

  function setBusy(state, text = '') {
    busy = state;
    els.shutterBtn.disabled = state;
    els.retakeBtn.disabled = state;
    els.pickBtn.disabled = state;
    els.switchCameraBtn.disabled = state;
    els.reloadBtn.disabled = state || !capturedDataUrl;
    els.saveBtn.disabled = state || !lastSubtitle;
    els.loadingText.textContent = text;
    els.loadingLayer.classList.toggle('hidden', !state);
  }

  function showError(message) {
    els.errorBox.textContent = message;
    els.errorBox.classList.remove('hidden');
  }

  function clearError() {
    els.errorBox.textContent = '';
    els.errorBox.classList.add('hidden');
  }

  // BYOK session storage: keep existing opted-in key for this tab, then remove
  // its old persistent copies only after verifying that the session write worked.
  function readSessionKey(){try{return sessionStorage.getItem(STORAGE_KEY)||'';}catch{return '';}}
  function readLegacyKey(){try{return localStorage.getItem(STORAGE_KEY)||'';}catch{return '';}}
  function writeSessionKey(key){
    try{if(key)sessionStorage.setItem(STORAGE_KEY,key);else sessionStorage.removeItem(STORAGE_KEY);return readSessionKey()===key;}
    catch{return false;}
  }
  async function removeLegacyKeys(){
    let localOk=false;
    try{localStorage.removeItem(STORAGE_KEY);localOk=localStorage.getItem(STORAGE_KEY)===null;}catch{}
    const idbOk=await idbDelete(STORAGE_KEY);
    return localOk&&idbOk;
  }
  async function loadStoredApiKey(){
    const session=readSessionKey(),local=readLegacyKey(),legacyDb=await idbGet(STORAGE_KEY);
    const saved=session||local||legacyDb;
    if(!saved)return;
    els.apiKeyInput.value=saved;els.saveKeyCheck.checked=true;apiKey=saved;
    if(writeSessionKey(saved)){
      if((local||legacyDb)&&!(await removeLegacyKeys()))showSetupMessage('旧保存領域の削除を確認できません。');
    }else{showSetupMessage('APIキーは使用できますが、タブに保持できません。');}
  }
  async function saveApiKeyNow(showFailureMessage){
    const key=els.apiKeyInput.value.trim();
    if(!key){if(showFailureMessage)showSetupMessage('APIキーを入力してください。');return false;}
    const ok=writeSessionKey(key);
    if(!ok){if(showFailureMessage)showSetupMessage('このブラウザではタブに保持できません。');return false;}
    if(!(await removeLegacyKeys())&&showFailureMessage)showSetupMessage('旧保存領域の削除を確認できません。');
    return true;
  }
  async function removeStoredApiKey(){
    const sessionOk=writeSessionKey('');
    return (await removeLegacyKeys())&&sessionOk;
  }

  function openSettingsDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB is not available'));
        return;
      }

      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
      req.onblocked = () => reject(new Error('IndexedDB open blocked'));
    });
  }

  async function idbGet(key) {
    try {
      const db = await openSettingsDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readonly');
        const store = tx.objectStore(DB_STORE);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result || '');
        req.onerror = () => reject(req.error || new Error('IndexedDB get failed'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      });
    } catch {
      return '';
    }
  }

  async function idbDelete(key) {
    try {
      const db = await openSettingsDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        const store = tx.objectStore(DB_STORE);
        store.delete(key);
        tx.oncomplete = () => {
          db.close();
          resolve(true);
        };
        tx.onerror = () => {
          db.close();
          resolve(false);
        };
        tx.onabort = () => {
          db.close();
          resolve(false);
        };
      });
    } catch {
      return false;
    }
  }

  function showSetupMessage(message) {
    const original = els.clearKeyBtn.textContent;
    els.clearKeyBtn.textContent = message;
    window.setTimeout(() => { els.clearKeyBtn.textContent = original; }, 1800);
  }

  function humanizeError(err) {
    const text = String(err && err.message ? err.message : err);
    if (text.includes('NO_API_KEY')) return 'APIキーを入力してください。';
    if (text.includes('401') || text.includes('invalid_api_key')) return 'APIキーが正しくない可能性があります。確認してもう一度試してください。';
    if (text.includes('429')) return 'APIの利用上限に達している可能性があります。少し時間を置いてください。';
    if (text.includes('PARSE_FAILED') || text.includes('EMPTY_RESPONSE')) return 'AIの返答を読み取れませんでした。もう一度試してください。';
    if (text.includes('Failed to fetch')) return '通信に失敗しました。Cloudflare Pagesでデプロイするか、ネットワークを確認してください。';
    return 'AIのひとりごとの生成に失敗しました。もう一度試してください。';
  }

  async function exportImage() {
    const img = await loadImage(capturedDataUrl);
    const canvas = els.exportCanvas;
    const ctx = canvas.getContext('2d', { alpha: false });

    const out = 1440;
    canvas.width = out;
    canvas.height = out;

    ctx.drawImage(img, 0, 0, out, out);

    const gradTop = ctx.createLinearGradient(0, 0, 0, out * 0.22);
    gradTop.addColorStop(0, 'rgba(0,0,0,0.42)');
    gradTop.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradTop;
    ctx.fillRect(0, 0, out, out * 0.24);

    const gradBottom = ctx.createLinearGradient(0, out * 0.60, 0, out);
    gradBottom.addColorStop(0, 'rgba(0,0,0,0)');
    gradBottom.addColorStop(1, 'rgba(0,0,0,0.56)');
    ctx.fillStyle = gradBottom;
    ctx.fillRect(0, out * 0.54, out, out * 0.46);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.shadowColor = 'rgba(0,0,0,0.48)';
    ctx.shadowBlur = 22;
    ctx.font = '500 38px -apple-system, BlinkMacSystemFont, Helvetica Neue, sans-serif';
    ctx.fillText(APP_NAME, out / 2, 52);

    drawWrappedText(ctx, lastSubtitle.en, out / 2, out - 112, out - 160, 36, '400 32px -apple-system, BlinkMacSystemFont, Helvetica Neue, sans-serif', 'rgba(255,255,255,0.88)');
    drawWrappedText(ctx, lastSubtitle.ja, out / 2, out - 58, out - 140, 52, '500 50px -apple-system, BlinkMacSystemFont, Helvetica Neue, Hiragino Kaku Gothic ProN, Yu Gothic, sans-serif', '#ffffff');

    ctx.shadowBlur = 0;

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ai-no-hitorigoto-${timestamp()}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, font, fillStyle) {
    ctx.font = font;
    ctx.fillStyle = fillStyle;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const lines = wrapText(ctx, text, maxWidth);
    const startY = y - ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, index) => {
      ctx.fillText(line, x, startY + index * lineHeight);
    });
  }

  function wrapText(ctx, text, maxWidth) {
    const source = String(text || '').trim();
    if (!source) return [''];
    if (/^[ -]+$/.test(source)) {
      const words = source.split(/\s+/);
      const lines = [];
      let line = '';
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && line) {
          lines.push(line);
          line = word;
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
      return lines.slice(0, 3);
    }

    const chars = Array.from(source);
    const lines = [];
    let line = '';
    for (const char of chars) {
      const test = line + char;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = char;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    return lines.slice(0, 3);
  }

  function timestamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }
})();
