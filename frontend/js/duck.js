/**
 * BugBuddy Rubber Duck Chat Mode
 * Interactive guided debugging mentor powered by POST /api/duck
 * with a smart offline Socratic mentor fallback when offline.
 */
(function (global) {
  'use strict';

  function offlineDuckMentor({ code, message, lang_mode }) {
    const isEn = lang_mode === 'english';
    const q = String(message || '').toLowerCase();
    const src = String(code || '').toLowerCase();

    if (/for\s*\(|while\s*\(|while\s+/.test(src) || /loop|band|ruk|dry run/.test(q)) {
      return isEn
        ? 'Quack! Let us trace your loop step-by-step: what is the starting value of your counter, when does the condition become false, and does the counter update inside every iteration?'
        : 'Quack! Chalo loop ka dry-run karte hain: step 1 par counter ki value kya hai, kis condition par loop rukega, aur kya har round mein counter update ho raha hai?';
    }
    if (/if\s*\([^)]*=[^=][^)]*\)/.test(src)) {
      return isEn
        ? 'Look closely at your if(...) condition — did you write a single "=" (assignment) where "==" or "===" (comparison) belongs?'
        : 'Apni if(...) condition dhyan se dekho — kahin comparison "==" ki jagah single "=" toh nahi lag gaya?';
    }
    if (/null|undefined|khali|referenceerror|typeerror/.test(src + ' ' + q)) {
      return isEn
        ? 'Which variable right before the error line might be empty, undefined, or spelled slightly differently? Try printing its value one line earlier!'
        : 'Error line se ek line upar kaunsa variable empty (null/undefined) ho sakta hai? Ek line pehle console.log/print lagake check karo!';
    }
    if (/<=.*\.length|out of range|out of bounds|index/.test(src + ' ' + q)) {
      return isEn
        ? 'Remember indexes start at 0! Check if your loop uses "<=" instead of "<" on the array/list length.'
        : 'Yaad rakho index 0 se start hota hai! Check karo kahin loop mein "<" ki jagah "<=" toh nahi lag gaya.';
    }
    if (q.includes('hint')) {
      return isEn
        ? 'Hint: Read the exact line number in the error first, then check the line right above it for missing symbols (: ; }), wrong variable names, or empty values.'
        : 'Hint: Sabse pehle error wali line se ek line upar check karo — kahin ":", ";", bracket miss toh nahi, ya koi variable khali hai?';
    }
    if (q.includes('line') || q.includes('samjhao')) {
      return isEn
        ? 'Explain aloud what each line expects as input and produces as output. Which exact line behaves differently from what you assumed?'
        : 'Har line ko ek-ek karke dekho: line 1 mein input kya aaya aur agli line ko kya mila? Kis exact line par tumhari umeed aur output alag ho raha hai?';
    }

    return isEn
      ? 'Quack! Tell me in simple words what you expected this code to output, and what happened instead — let us narrow down the exact line together.'
      : 'Quack! Simple shabdon mein batao ki tum is code se kya output chahte the, aur abhi kya ho raha hai — saath mein exact line pakadte hain!';
  }

  function init() {
    const { state } = global.BugBuddy;

    const modal = document.getElementById('duck-modal');
    const backdrop = document.getElementById('duck-modal-backdrop');
    const closeBtn = document.getElementById('duck-modal-close');
    const clearBtn = document.getElementById('duck-clear-btn');
    const listenBtn = document.getElementById('duck-listen-btn');
    const messagesEl = document.getElementById('duck-messages');
    const form = document.getElementById('duck-form');
    const inputEl = document.getElementById('duck-input');
    const sendBtn = document.getElementById('duck-send-btn');
    const promptChips = document.querySelectorAll('.duck-chip');
    const homeDuckBtn = document.getElementById('home-duck-btn');

    if (!modal || !messagesEl || !form || !inputEl) return null;

    let activeCode = '';
    let history = [];
    let isSending = false;
    let isSpeakingDuck = false;

    function getTone() {
      const t = state && state.get('tone');
      return (t === 'english' || t === 'hindi') ? t : 'hinglish';
    }

    function syncDuckListenUi() {
      if (!listenBtn) return;
      const speech = global.BugBuddy.speech;
      listenBtn.hidden = !(speech && speech.isSupported());
      listenBtn.textContent = isSpeakingDuck ? 'Stop' : 'Listen';
      listenBtn.setAttribute('aria-pressed', String(isSpeakingDuck));
    }

    function appendBubble(role, text) {
      history.push({ role, text: String(text || '') });
      if (history.length > 20) history = history.slice(-20);

      const bubble = document.createElement('div');
      bubble.className = `duck-msg duck-msg--${role}`;

      const badge = document.createElement('span');
      badge.className = 'duck-msg__who';
      badge.textContent = role === 'duck' ? 'Duck' : 'You';

      const body = document.createElement('p');
      body.className = 'duck-msg__text';
      body.textContent = text;

      bubble.appendChild(badge);
      bubble.appendChild(body);
      messagesEl.appendChild(bubble);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function resetConversation(contextError) {
      history = [];
      messagesEl.textContent = '';
      const tone = getTone();
      const greeting = contextError
        ? (tone === 'english'
          ? `Quack! I see "${contextError}". Ask me for a dry run, a hint, or walk me through your logic!`
          : `Quack! Maine dekha "${contextError}". Mujhse dry-run, hint, ya line-by-line explanation pooch sakte ho!`)
        : (tone === 'english'
          ? 'Quack! Explain your bug to me in simple words. What did you expect your code to do?'
          : 'Quack! Mujhe simple shabdon mein batao code mein kya dikkat aa rahi hai — saath milke solve karte hain!');
      appendBubble('duck', greeting);
    }

    function open(ctx) {
      const info = ctx || {};
      const homeTextarea = document.getElementById('error-input');
      activeCode =
        typeof info.code === 'string'
          ? info.code
          : (homeTextarea ? homeTextarea.value : '');

      resetConversation(info.contextError || '');
      modal.hidden = false;
      inputEl.focus();
    }

    function close() {
      if (global.BugBuddy.speech) global.BugBuddy.speech.stop();
      isSpeakingDuck = false;
      syncDuckListenUi();
      if (!modal.hidden) {
        modal.hidden = true;
      }
    }

    if (listenBtn) {
      listenBtn.addEventListener('click', () => {
        const speech = global.BugBuddy.speech;
        if (!speech) return;
        if (isSpeakingDuck) {
          speech.stop();
          isSpeakingDuck = false;
          syncDuckListenUi();
          return;
        }
        const lastDuck = [...history].reverse().find((h) => h.role === 'duck');
        if (lastDuck && speech.speak(lastDuck.text, getTone(), () => { isSpeakingDuck = false; syncDuckListenUi(); })) {
          isSpeakingDuck = true;
          syncDuckListenUi();
        }
      });
    }
    syncDuckListenUi();

    async function sendMessage(rawText) {
      const msg = String(rawText || '').trim();
      if (!msg || isSending) return;

      const tone = getTone();
      const level = (state && state.get('level')) || 'beginner';

      appendBubble('user', msg);
      inputEl.value = '';
      isSending = true;
      if (sendBtn) sendBtn.disabled = true;

      let replyText = '';
      try {
        if (global.BugBuddy.api && typeof global.BugBuddy.api.duckChat === 'function') {
          const data = await global.BugBuddy.api.duckChat({
            code: activeCode,
            message: msg,
            history: history.slice(0, -1),
            lang_mode: tone,
            level
          });
          replyText = (data && data.reply) || '';
        }
      } catch (_err) {
        replyText = '';
      }

      if (!replyText) {
        replyText = offlineDuckMentor({ code: activeCode, message: msg, lang_mode: tone });
      }

      appendBubble('duck', replyText);
      isSending = false;
      if (sendBtn) sendBtn.disabled = false;
      inputEl.focus();
    }

    if (homeDuckBtn) {
      homeDuckBtn.addEventListener('click', () => open({}));
    }
    if (closeBtn) closeBtn.addEventListener('click', close);
    if (backdrop) backdrop.addEventListener('click', close);
    if (clearBtn) clearBtn.addEventListener('click', () => resetConversation(''));

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      sendMessage(inputEl.value);
    });

    promptChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        const promptText = chip.getAttribute('data-duck-prompt') || chip.textContent;
        sendMessage(promptText);
      });
    });

    global.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !modal.hidden) {
        close();
      }
    });

    return {
      open,
      close,
      sendMessage
    };
  }

  let controller = null;

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.duck = {
    init() {
      controller = init();
      return controller;
    },
    open(ctx) {
      if (!controller) controller = init();
      if (controller) controller.open(ctx);
    },
    close() {
      if (controller) controller.close();
    },
    offlineDuckMentor
  };
})(window);
