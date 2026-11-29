/* Browser Demo Call Controller: Mic permissions, Web Speech STT/TTS, optional Sarvam TTS, audio level visualization, and DTMF keypad tones. */

const safeSetTimeout = typeof setTimeout !== 'undefined' ? setTimeout : (fn, ms) => null;
const safeClearTimeout = typeof clearTimeout !== 'undefined' ? clearTimeout : (id) => null;
const safeRequestAnimationFrame = typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame : (fn) => null;
const safeCancelAnimationFrame = typeof cancelAnimationFrame !== 'undefined' ? cancelAnimationFrame : (id) => null;

class BrowserCallController {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.callId = null;
    this.active = false;
    this.speakerEnabled = true;
    this.slowerVoice = false;
    this.autoListen = true;
    this.language = 'en-IN';
    this.micPermission = 'unknown';
    this.recognition = null;
    this.audioCtx = null;
    this.micStream = null;
    this.analyser = null;
    this.analyserRaf = null;
    this.isListening = false;
    this.isSpeaking = false;
    this.isTestingMic = false;
    this.currentAudio = null;
    this.listenTimeout = null;
  }

  getDetectedSpeechCapabilities() {
    const SpeechRecognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
    const hasSpeechRecognition = Boolean(SpeechRecognition);
    const hasSpeechSynthesis = typeof window !== 'undefined' && Boolean(window.speechSynthesis);

    // Keep all supported Indian languages in canonical catalog order so keypad digits 1..8 are 100% stable
    const candidateCodes = ['en-IN', 'hi-IN', 'ta-IN', 'te-IN', 'mr-IN', 'bn-IN', 'kn-IN', 'gu-IN'];

    return {
      hasSpeechRecognition,
      hasSpeechSynthesis,
      supportedLanguages: candidateCodes,
    };
  }

  playDtmfTone(key) {
    try {
      const AudioCtx = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
      if (!AudioCtx) return;
      if (!this.audioCtx) this.audioCtx = new AudioCtx();
      const map = {
        '1': [697, 1209], '2': [697, 1336], '3': [697, 1477],
        '4': [770, 1209], '5': [770, 1336], '6': [770, 1477],
        '7': [852, 1209], '8': [852, 1336], '9': [852, 1477],
        '*': [941, 1209], '0': [941, 1336], '#': [941, 1477],
      };
      const freqs = map[key];
      if (!freqs) return;
      const now = this.audioCtx.currentTime;
      const gain = this.audioCtx.createGain();
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      gain.connect(this.audioCtx.destination);
      for (const f of freqs) {
        const osc = this.audioCtx.createOscillator();
        osc.frequency.value = f;
        osc.connect(gain);
        osc.start(now);
        osc.stop(now + 0.14);
      }
    } catch {
      // Ignore Web Audio errors on restricted browsers
    }
  }

  stopSpeaking() {
    this.isSpeaking = false;
    safeClearTimeout(this.listenTimeout);
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
      } catch {}
      this.currentAudio = null;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    this.callbacks.onAgentSpeaking?.(false);
  }

  async speakPrompt(text) {
    safeClearTimeout(this.listenTimeout);
    if (!this.speakerEnabled || !text) {
      this.maybeAutoListen();
      return;
    }

    // Prevent mic/speaker acoustic feedback loop
    this.stopListening();
    this.stopSpeaking();
    this.isSpeaking = true;
    this.callbacks.onAgentSpeaking?.(true);

    let ended = false;
    let fallbackTimer = null;
    const onPlaybackEnd = () => {
      if (ended) return;
      ended = true;
      if (fallbackTimer) safeClearTimeout(fallbackTimer);
      this.isSpeaking = false;
      this.callbacks.onAgentSpeaking?.(false);
      this.maybeAutoListen();
    };

    // Safety timeout in case browser TTS hangs without firing onend/onerror
    fallbackTimer = safeSetTimeout(onPlaybackEnd, 12000);

    // If server has Sarvam configured, try server-side TTS first
    if (this.callbacks.sarvamConfigured) {
      try {
        const res = await fetch('/api/speech/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, language: this.language, slower: this.slowerVoice }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.audioBase64) {
            const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
            this.currentAudio = audio;
            audio.onended = onPlaybackEnd;
            audio.onerror = onPlaybackEnd;
            audio.play().catch(() => onPlaybackEnd());
            return;
          }
        }
      } catch {
        // Fallback to browser SpeechSynthesis below
      }
    }

    if (typeof window === 'undefined' || !window.speechSynthesis) {
      onPlaybackEnd();
      return;
    }

    try {
      // Phonetically normalize spoken text so speech engines articulate clear, natural words for common shopkeepers
      let speechText = String(text || '');
      const currentLang = (this.language || 'en-IN').toLowerCase();
      const langPrefix = currentLang.split('-')[0];

      // Replace currency symbols and numbers with clear phonetic words
      if (langPrefix === 'te') {
        const teNumbers = {
          '0': 'సున్నా', '1': 'ఒకటి', '2': 'రెండు', '3': 'మూడు', '4': 'నాలుగు',
          '5': 'ఐదు', '6': 'ఆరు', '7': 'ఏడు', '8': 'ఎనిమిది', '9': 'తొమ్మిది',
          '10': 'పది', '15': 'పదిహేను', '20': 'ఇరవై', '25': 'ఇరవై ఐదు',
          '30': 'ముప్పై', '35': 'ముప్పై ఐదు', '40': 'నలభై', '50': 'యాభై',
          '60': 'అరవై', '70': 'డెబ్బై', '80': 'ఎనభై', '90': 'తొంభై',
          '100': 'వంద', '120': 'నూట ఇరవై', '140': 'నూట నలభై', '150': 'నూట యాభై',
          '200': 'రెండు వందలు', '500': 'ఐదు వందలు', '1000': 'వెయ్యి'
        };
        speechText = speechText.replace(/₹\s*(\d+(?:\.\d+)?)/g, (_, amt) => {
          const spelled = teNumbers[amt];
          return spelled ? `${spelled} రూపాయలు` : `${amt} రూపాయలు`;
        });
        speechText = speechText.replace(/\b([0-9])\s*(?=నొక్కండి|కోసం|అనండి)/g, (_, d) => `${teNumbers[d] || d} `);
      } else if (langPrefix === 'hi' || langPrefix === 'mr') {
        const hiNumbers = {
          '0': 'शून्य', '1': 'एक', '2': 'दो', '3': 'तीन', '4': 'चार',
          '5': 'पाँच', '6': 'छह', '7': 'सात', '8': 'आठ', '9': 'नौ',
          '10': 'दस', '15': 'पंद्रह', '20': 'बीस', '25': 'पच्चीस',
          '30': 'तीस', '35': 'पैंतीस', '40': 'चालीस', '50': 'पचास',
          '60': 'साठ', '70': 'सत्तर', '80': 'अस्सी', '90': 'नब्बे',
          '100': 'सौ', '120': 'एक सौ बीс', '140': 'एक सौ चालीस', '150': 'डेढ़ सौ',
          '200': 'दो सौ', '500': 'पाँच सौ', '1000': 'एक हज़ार'
        };
        speechText = speechText.replace(/₹\s*(\d+(?:\.\d+)?)/g, (_, amt) => {
          const spelled = hiNumbers[amt];
          return spelled ? `${spelled} रुपये` : `${amt} रुपये`;
        });
        speechText = speechText.replace(/\b([0-9])\s*(?=दबाएं|दबाओ|बोलें)/g, (_, d) => `${hiNumbers[d] || d} `);
      } else if (langPrefix === 'ta') {
        speechText = speechText.replace(/₹\s*(\d+(?:\.\d+)?)/g, '$1 ரூபாய்');
      } else {
        speechText = speechText.replace(/₹\s*(\d+(?:\.\d+)?)/g, '$1 rupees');
      }

      // Smooth out technical abbreviations for speech
      speechText = speechText.replace(/\bUPI\b/g, 'U.P.I.');

      const voices = window.speechSynthesis.getVoices();
      const targetLang = (this.language || 'en-IN').toLowerCase();

      // 1. Natural/Neural voice match for target language
      let bestVoice = voices.find((v) => {
        const vLang = (v.lang || '').toLowerCase().replace('_', '-');
        const vName = (v.name || '').toLowerCase();
        return vLang === targetLang && (vName.includes('natural') || vName.includes('online') || vName.includes('neural') || vName.includes('google'));
      });

      // 2. Exact match any voice
      if (!bestVoice) {
        bestVoice = voices.find((v) => (v.lang || '').toLowerCase().replace('_', '-') === targetLang);
      }

      // 3. Language family prefix match (e.g. te, hi, ta, mr, kn) with natural preference
      if (!bestVoice) {
        bestVoice = voices.find((v) => {
          const vLang = (v.lang || '').toLowerCase().replace('_', '-');
          const vName = (v.name || '').toLowerCase();
          return vLang.startsWith(langPrefix) && (vName.includes('natural') || vName.includes('neural') || vName.includes('google'));
        });
      }

      // 4. Any language family prefix match
      if (!bestVoice) {
        bestVoice = voices.find((v) => (v.lang || '').toLowerCase().replace('_', '-').startsWith(langPrefix));
      }

      // If browser has NO installed voice for regional script (common on Windows without language packs),
      // fallback to clear Indian English voice so the user hears understandable spoken words instead of garbled noise.
      if (!bestVoice && langPrefix !== 'en') {
        const indianEnglishVoice = voices.find((v) => {
          const vLang = (v.lang || '').toLowerCase();
          const vName = (v.name || '').toLowerCase();
          return vLang === 'en-in' || vName.includes('india') || vName.includes('ravi') || vName.includes('heera');
        });
        if (indianEnglishVoice) {
          bestVoice = indianEnglishVoice;
          // Clean transliteration for Telugu/Hindi to clear spoken English if host has no regional TTS
          if (langPrefix === 'te') {
            speechText = speechText
              .replace(/బోలి లెడ్జర్‌కి స్వాగతం[^.]*\./, 'Welcome to Boli Ledger. Choose your language: 1 for English, 2 for Hindi, 3 for Tamil, 4 for Telugu.')
              .replace(/నమోదయింది\.\s*ఈరోజు మొత్తం అమ్మకాలు\s*([^\.]+)\./, 'Saved. Today total sales are $1.')
              .replace(/మరొక ఎంట్రీని జోడించాలా[^?]*\?/, 'Add another entry or end the call?')
              .replace(/వివరాలు చెప్పండి లేదా 0 నొక్కండి\./, 'Speak your next entry or press 0 to end call.')
              .replace(/సేవ్ చేయడానికి 1 నొక్కండి[^.]*\./, 'Press 1 or say save to confirm, or press 2 to change.')
              .replace(/వద్దు/, 'cancelled')
              .replace(/సరే/, 'okay');
          } else if (langPrefix === 'hi') {
            speechText = speechText
              .replace(/बोली लेजर में आपका स्वागत है[^.]*।/, 'Welcome to Boli Ledger. Choose your language: 1 for English, 2 for Hindi, 3 for Tamil, 4 for Telugu.')
              .replace(/और एंट्री जोड़ें[^?]*\?/, 'Add another entry or hear summary?')
              .replace(/सेव करने के लिए 1 दबाएं[^.]*।/, 'Press 1 or say save to confirm, or press 2 to change.');
          }
        }
      }

      const utter = new SpeechSynthesisUtterance(speechText);
      utter.lang = (bestVoice && bestVoice.lang) || this.language || 'en-IN';
      // Clear, patient cadence: 0.85x speed for easy comprehension (0.70x in slower voice mode)
      utter.rate = this.slowerVoice ? 0.70 : 0.85;
      utter.pitch = 1.0;

      if (bestVoice) {
        utter.voice = bestVoice;
      }

      utter.onend = onPlaybackEnd;
      utter.onerror = onPlaybackEnd;
      window.speechSynthesis.speak(utter);
    } catch {
      onPlaybackEnd();
    }
  }

  maybeAutoListen() {
    if (!this.active || !this.autoListen || this.isListening || this.isSpeaking) return;
    safeClearTimeout(this.listenTimeout);
    this.listenTimeout = safeSetTimeout(() => {
      if (this.active && this.autoListen && !this.isListening && !this.isSpeaking) {
        this.listenOnce();
      }
    }, 420);
  }

  async checkAndRequestMic() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.micPermission = 'unavailable';
      this.callbacks.onMicStatus(
        'unavailable',
        'Browser microphone capture is unavailable here. You can still test every feature using the typed speech box, sample phrases, and keypad.'
      );
      return false;
    }
    try {
      // 5-second timeout on getUserMedia in case user ignores or delays browser permission prompt
      const stream = await Promise.race([
        navigator.mediaDevices.getUserMedia({ audio: true }),
        new Promise((_, reject) => safeSetTimeout(() => reject(new Error('PermissionPromptTimeout')), 5000)),
      ]);
      for (const track of stream.getTracks()) track.stop();
      this.micPermission = 'granted';
      this.callbacks.onMicStatus('granted', 'Microphone ready. Tap "Tap to Speak" or speak when ready.');
      return true;
    } catch (err) {
      this.micPermission = 'denied';
      this.callbacks.onMicStatus(
        'denied',
        `Microphone access was not granted (${err.name || err.message || 'PermissionDenied'}). No audio is recorded. You can still complete the call using the keypad, sample phrases, or typed input.`
      );
      return false;
    }
  }

  async startAudioVisualizer() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    try {
      const AudioCtx = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
      if (!AudioCtx) return;
      if (!this.audioCtx) this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume().catch(() => {});
      }
      if (!this.micStream) {
        this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      if (!this.analyser && this.micStream) {
        const source = this.audioCtx.createMediaStreamSource(this.micStream);
        const analyser = this.audioCtx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        this.analyser = analyser;
      }
      if (!this.analyser) return;

      const dataArray = new Uint8Array(this.analyser.frequencyBinCount);
      const updateVolume = () => {
        if (!this.isListening && !this.isTestingMic) {
          this.callbacks.onAudioLevel?.(0);
          return;
        }
        this.analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avg = sum / dataArray.length;
        const levelPercent = Math.min(100, Math.round((avg / 128) * 100));
        this.callbacks.onAudioLevel?.(levelPercent);
        this.analyserRaf = safeRequestAnimationFrame(updateVolume);
      };
      if (this.analyserRaf) safeCancelAnimationFrame(this.analyserRaf);
      updateVolume();
    } catch {
      // Audio level visualizer is an optional UX enhancement
    }
  }

  stopAudioVisualizer() {
    if (this.analyserRaf) {
      safeCancelAnimationFrame(this.analyserRaf);
      this.analyserRaf = null;
    }
    this.callbacks.onAudioLevel?.(0);
  }

  cleanupMicStream() {
    this.stopAudioVisualizer();
    if (this.micStream) {
      try {
        for (const track of this.micStream.getTracks()) track.stop();
      } catch {}
      this.micStream = null;
      this.analyser = null;
    }
  }

  async testMicHardware() {
    const SpeechRecognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
    const hasSTT = Boolean(SpeechRecognition);
    const hasMedia = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

    if (!hasMedia) {
      return {
        ok: false,
        code: 'MEDIA_DEVICES_UNAVAILABLE',
        title: 'Microphone hardware API unavailable',
        details: 'This browser or context does not expose navigator.mediaDevices.getUserMedia (check if site is loaded over non-localhost HTTP or inside a restricted frame).',
      };
    }

    this.isTestingMic = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      let devices = [];
      try {
        if (navigator.mediaDevices.enumerateDevices) {
          const allDevs = await navigator.mediaDevices.enumerateDevices();
          devices = allDevs.filter((d) => d.kind === 'audioinput').map((d) => d.label || 'Default Microphone');
        }
      } catch {}

      const track = stream.getAudioTracks()[0];
      const deviceLabel = (track && track.label) || devices[0] || 'Default Microphone';

      let maxLevel = 0;
      const AudioCtx = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
      if (AudioCtx) {
        try {
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') await ctx.resume();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const start = Date.now();
          while (Date.now() - start < 1800) {
            analyser.getByteFrequencyData(data);
            const sum = data.reduce((a, b) => a + b, 0);
            const cur = Math.round((sum / data.length / 128) * 100);
            if (cur > maxLevel) maxLevel = cur;
            this.callbacks.onAudioLevel?.(cur);
            await new Promise((r) => safeSetTimeout(r, 60));
          }
          this.callbacks.onAudioLevel?.(0);
          ctx.close().catch(() => {});
        } catch {}
      }

      for (const t of stream.getTracks()) t.stop();
      this.isTestingMic = false;
      this.micPermission = 'granted';

      return {
        ok: true,
        deviceLabel,
        devicesCount: devices.length || 1,
        maxLevel,
        hasSpeechRecognition: hasSTT,
        speechEngine: hasSTT ? 'Web Speech API (SpeechRecognition)' : 'Text & DTMF keypad fallback only',
      };
    } catch (err) {
      this.isTestingMic = false;
      this.micPermission = 'denied';
      return {
        ok: false,
        code: err.name || 'PermissionDenied',
        title: 'Microphone access denied or blocked',
        details: err.message || 'Permission was denied by user or browser security policy.',
      };
    }
  }

  async startCall({ vendorId, initialLanguage }) {
    const caps = this.getDetectedSpeechCapabilities();
    const res = await fetch('/api/call/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vendorId,
        supportedLanguages: caps.supportedLanguages,
        initialLanguage,
      }),
    });
    const session = await res.json();
    if (!res.ok) throw new Error(session.error || 'Could not start demo call');

    this.callId = session.callId;
    this.active = true;
    this.language = session.language;
    this.slowerVoice = Boolean(session.slowerVoice);
    
    // Display call console and transcript immediately
    this.callbacks.onSessionUpdate(session);

    // Check mic permission with error safety
    try {
      await this.checkAndRequestMic();
    } catch {}

    // Speak prompt safely without blocking UI
    try {
      this.speakPrompt(session.reply);
    } catch {}

    return session;
  }

  async sendTurn({ text = '', dtmf = '', confidence = 1 }) {
    if (!this.callId || !this.active) return null;
    safeClearTimeout(this.listenTimeout);
    this.stopSpeaking();
    this.stopListening();
    if (dtmf && dtmf.length === 1) this.playDtmfTone(dtmf);

    const res = await fetch('/api/call/turn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callId: this.callId,
        text,
        dtmf,
        confidence,
      }),
    });
    const session = await res.json();
    if (!res.ok) throw new Error(session.error || 'Call turn failed');

    this.language = session.language;
    this.slowerVoice = Boolean(session.slowerVoice);
    if (session.state === 'ENDED') {
      this.active = false;
      this.stopListening();
      this.cleanupMicStream();
    }
    this.callbacks.onSessionUpdate(session);
    this.speakPrompt(session.reply);
    if (session.saved || session.state === 'POST_ACTION') {
      this.callbacks.onLedgerMaybeChanged();
    }
    return session;
  }

  async endCall() {
    safeClearTimeout(this.listenTimeout);
    this.stopSpeaking();
    this.stopListening();
    this.cleanupMicStream();
    if (!this.callId) return;
    const res = await fetch('/api/call/end', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callId: this.callId }),
    });
    const session = await res.json();
    this.active = false;
    this.callbacks.onSessionUpdate(session);
    this.speakPrompt(session.reply);
  }

  stopListening() {
    safeClearTimeout(this.listenTimeout);
    this.isListening = false;
    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
    this.stopAudioVisualizer();
    this.callbacks.onMicListening?.(false);
    this.callbacks.onLiveTranscript?.('');
  }

  async listenOnce() {
    if (!this.active) return;

    // Barge-in: if agent is currently speaking, stop TTS immediately
    if (this.isSpeaking) {
      this.stopSpeaking();
    }

    // Toggle off if currently listening
    if (this.isListening) {
      this.stopListening();
      this.callbacks.onMicStatus('info', 'Microphone paused. Tap "Tap to Speak" or use keypad when ready.');
      return;
    }

    const SpeechRecognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
    if (!SpeechRecognition) {
      this.callbacks.onMicStatus(
        'unavailable',
        'Live SpeechRecognition is not built into this browser. Use the typed phrase box, sample phrase buttons, or keypad below.'
      );
      return;
    }

    if (this.micPermission === 'denied') {
      this.callbacks.onMicStatus(
        'denied',
        'Microphone permission was previously blocked. Click the lock/tune icon in your browser address bar to allow mic access, or use the keypad.'
      );
      return;
    }

    this.stopListening();

    let rec;
    try {
      rec = new SpeechRecognition();
    } catch (e) {
      this.callbacks.onMicStatus('warn', `Could not initialize speech recognition: ${e.message}`);
      return;
    }

    this.recognition = rec;
    rec.lang = this.language || 'en-IN';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = false;

    rec.onstart = () => {
      this.isListening = true;
      this.startAudioVisualizer();
      this.callbacks.onMicListening?.(true);
      this.callbacks.onMicStatus('listening', `Listening in ${rec.lang}... Speak your entry now.`);
    };

    rec.onresult = async (event) => {
      let interim = '';
      let finalTranscript = '';
      let confidence = 0.88;

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const item = event.results[i];
        if (item.isFinal) {
          finalTranscript += item[0].transcript;
          if (typeof item[0].confidence === 'number' && item[0].confidence > 0) {
            confidence = item[0].confidence;
          }
        } else {
          interim += item[0].transcript;
        }
      }

      if (interim) {
        this.callbacks.onLiveTranscript?.(interim);
      }

      if (finalTranscript.trim()) {
        const text = finalTranscript.trim();
        this.callbacks.onLiveTranscript?.(text);
        this.callbacks.onMicStatus('granted', `Heard: "${text}"`);
        this.stopListening();
        await this.sendTurn({ text, confidence });
      }
    };

    rec.onerror = (event) => {
      const err = event.error;
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        this.micPermission = 'denied';
        this.callbacks.onMicStatus(
          'denied',
          'Microphone permission was denied. Listening stopped. Click the lock icon in the address bar to allow mic, or use the keypad to continue.'
        );
      } else if (err === 'no-speech') {
        this.callbacks.onMicStatus(
          'warn',
          'No speech detected. Tap "Tap to Speak" again or use the keypad.'
        );
      } else if (err === 'network') {
        this.callbacks.onMicStatus(
          'warn',
          'Speech recognition network error (Google Speech service unreachable). Check internet connection or use keypad/typed phrases.'
        );
      } else if (err === 'audio-capture') {
        this.callbacks.onMicStatus(
          'warn',
          'No microphone hardware detected or mic is muted/in-use by another app.'
        );
      } else if (err === 'aborted') {
        // Normal cancellation, quiet
      } else {
        this.callbacks.onMicStatus(
          'warn',
          `Speech capture ended (${err}). Try speaking again or use the keypad.`
        );
      }
    };

    rec.onend = () => {
      this.isListening = false;
      this.stopAudioVisualizer();
      this.callbacks.onMicListening?.(false);
      this.callbacks.onLiveTranscript?.('');
      this.recognition = null;
    };

    try {
      rec.start();
    } catch (startErr) {
      this.stopListening();
      this.callbacks.onMicStatus('warn', `Microphone start failed (${startErr.message}). Tap to try again.`);
    }
  }
}

if (typeof window !== 'undefined') {
  window.BrowserCallController = BrowserCallController;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { BrowserCallController };
}
