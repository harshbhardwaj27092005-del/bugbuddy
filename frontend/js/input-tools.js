/**
 * BugBuddy Photo (Screenshot OCR) & Voice Input Module
 * - Photo OCR: Lazily loads Tesseract.js only when user selects/pastes a screenshot (0 KB on startup).
 * - Voice Input: Uses browser-native Web Speech API (SpeechRecognition / webkitSpeechRecognition).
 */
(function (global) {
  'use strict';

  const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
  let tesseractLoadPromise = null;

  function loadTesseract() {
    if (global.Tesseract && typeof global.Tesseract.recognize === 'function') {
      return Promise.resolve(global.Tesseract);
    }
    if (tesseractLoadPromise) return tesseractLoadPromise;

    tesseractLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = TESSERACT_CDN;
      script.async = true;
      script.onload = () => {
        if (global.Tesseract && typeof global.Tesseract.recognize === 'function') {
          resolve(global.Tesseract);
        } else {
          tesseractLoadPromise = null;
          reject(new Error('Tesseract failed to initialize.'));
        }
      };
      script.onerror = () => {
        tesseractLoadPromise = null;
        reject(new Error('Could not load OCR library. Check your internet connection.'));
      };
      document.head.appendChild(script);
    });

    return tesseractLoadPromise;
  }

  function init(options) {
    const opts = options || {};
    const textarea = opts.textarea;
    const maxLen = opts.maxLen || 10000;
    const getTone = opts.getTone || (() => 'hinglish');
    const onFeedback = opts.onFeedback || (() => {});
    const onTextUpdated = opts.onTextUpdated || (() => {});
    const onMethodActive = opts.onMethodActive || (() => {});

    const photoBtn = document.querySelector('[data-input-method="photo"]');
    const voiceBtns = document.querySelectorAll('[data-input-method="voice"], #kb-voice-btn');
    const fileInput = document.getElementById('ocr-file-input');

    if (!textarea) return null;

    let isOcrRunning = false;
    let recognition = null;
    let isListening = false;

    function setVoiceUiState(listening) {
      isListening = listening;
      voiceBtns.forEach((btn) => {
        btn.classList.toggle('method-btn--listening', listening);
        btn.setAttribute('aria-pressed', String(listening));
        const tag = btn.querySelector('.method-btn__tag');
        if (tag) tag.textContent = listening ? 'Stop' : 'Mic';
      });
    }

    function appendTranscriptToTextarea(spokenText) {
      const clean = String(spokenText || '').trim();
      if (!clean) return;
      const existing = textarea.value;
      const spacer = existing && !/\s$/.test(existing) ? ' ' : '';
      const combined = (existing + spacer + clean).slice(0, maxLen);
      textarea.value = combined;
      onTextUpdated();
    }

    async function runOcrOnFile(file) {
      if (!file || isOcrRunning) return;
      const tone = getTone();

      if (file.type && !file.type.startsWith('image/')) {
        onFeedback(
          tone === 'english'
            ? 'Please choose a valid image/screenshot file (PNG, JPG, WebP).'
            : 'Please ek valid screenshot ya image file (PNG, JPG) select karo.',
          'error'
        );
        return;
      }

      isOcrRunning = true;
      onMethodActive('photo');
      if (photoBtn) photoBtn.disabled = true;

      onFeedback(
        tone === 'english' ? 'Loading OCR & reading screenshot...' : 'Screenshot padh rahe hain... thoda wait karo.',
        'info'
      );

      try {
        const Tesseract = await loadTesseract();
        const result = await Tesseract.recognize(file, 'eng', {
          logger: (info) => {
            if (info && info.status === 'recognizing text' && typeof info.progress === 'number') {
              const pct = Math.round(info.progress * 100);
              onFeedback(
                tone === 'english'
                  ? `Reading screenshot text... ${pct}%`
                  : `Screenshot padh rahe hain... ${pct}%`,
                'info'
              );
            }
          }
        });

        const rawText = (result && result.data && result.data.text ? result.data.text : '').trim();
        if (!rawText) {
          onFeedback(
            tone === 'english'
              ? 'No readable text found in this screenshot. Try a clearer crop.'
              : 'Is screenshot mein clear text nahi mila. Thoda clear crop try karo.',
            'info'
          );
          return;
        }

        textarea.value = rawText.slice(0, maxLen);
        onTextUpdated();
        onFeedback(
          tone === 'english'
            ? 'Screenshot text extracted! Review and tap Explain Error.'
            : 'Screenshot se code/error nikal liya! Ab check karke Explain Error dabao.',
          'success'
        );
        textarea.focus();
      } catch (_err) {
        onFeedback(
          tone === 'english'
            ? 'OCR needs internet on first use (or text copy-paste is faster offline).'
            : 'Screenshot OCR ke liye internet chahiye, ya text copy-paste karo.',
          'error'
        );
      } finally {
        isOcrRunning = false;
        if (photoBtn) photoBtn.disabled = false;
        if (fileInput) fileInput.value = '';
      }
    }

    function toggleVoice() {
      const tone = getTone();
      const SpeechRec = global.SpeechRecognition || global.webkitSpeechRecognition;

      if (!SpeechRec) {
        onFeedback(
          tone === 'english'
            ? 'Voice input is supported in Chrome/Edge browsers. Please type or paste your error.'
            : 'Voice input Chrome/Edge browser mein chalta hai. Abhi type ya paste karo.',
          'info'
        );
        return;
      }

      if (isListening && recognition) {
        recognition.stop();
        setVoiceUiState(false);
        return;
      }

      onMethodActive('voice');
      recognition = new SpeechRec();
      recognition.lang = tone === 'english' ? 'en-US' : 'en-IN';
      recognition.interimResults = false;
      recognition.continuous = false;

      recognition.onstart = () => {
        setVoiceUiState(true);
        onFeedback(
          tone === 'english'
            ? 'Listening... Speak your error or coding question (tap Voice again to stop).'
            : 'Sun rahe hain... Apna error ya problem bolo (band karne ke liye Voice dobara dabao).',
          'info'
        );
      };

      recognition.onresult = (event) => {
        const res = event && event.results && event.results[0] && event.results[0][0];
        const transcript = res && res.transcript ? res.transcript : '';
        if (transcript) {
          appendTranscriptToTextarea(transcript);
          onFeedback(
            tone === 'english'
              ? 'Voice captured! Edit if needed and tap Explain Error.'
              : 'Awaaz text mein aa gayi! Zaroorat ho toh edit karke Explain Error dabao.',
            'success'
          );
        }
      };

      recognition.onerror = (event) => {
        setVoiceUiState(false);
        const errCode = (event && event.error) || '';
        const msg =
          errCode === 'not-allowed'
            ? (tone === 'english' ? 'Microphone permission denied.' : 'Mic permission allow nahi hai.')
            : (tone === 'english' ? 'Could not hear clearly. Try speaking again.' : 'Sahi se sunai nahi diya. Dobara try karo.');
        onFeedback(msg, 'error');
      };

      recognition.onend = () => {
        setVoiceUiState(false);
      };

      try {
        recognition.start();
      } catch (_err) {
        setVoiceUiState(false);
      }
    }

    if (photoBtn && fileInput) {
      photoBtn.addEventListener('click', () => {
        fileInput.click();
      });
      fileInput.addEventListener('change', () => {
        const file = fileInput.files && fileInput.files[0];
        if (file) runOcrOnFile(file);
      });
    }

    // Bonus: Pasting an image screenshot directly into textarea runs OCR automatically
    textarea.addEventListener('paste', (event) => {
      const items = event.clipboardData && event.clipboardData.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.startsWith('image/')) {
          const imgFile = items[i].getAsFile();
          if (imgFile) {
            event.preventDefault();
            runOcrOnFile(imgFile);
            break;
          }
        }
      }
    });

    voiceBtns.forEach((btn) => {
      btn.addEventListener('pointerdown', (event) => {
        if (btn.id === 'kb-voice-btn') {
          event.preventDefault();
        }
      });
      btn.addEventListener('click', toggleVoice);
    });

    return {
      runOcrOnFile,
      toggleVoice,
      loadTesseract
    };
  }

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.inputTools = {
    init,
    loadTesseract
  };
})(window);
